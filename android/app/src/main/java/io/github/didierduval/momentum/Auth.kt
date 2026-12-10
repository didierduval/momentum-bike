// Google sign-in for Momentum's account (3.10, ARCHITECTURE §12): Android's own sign-in sheet (Credential Manager),
// because Google refuses its sign-in page inside an app's web view. The page asks with auth.google { clientId, nonce }:
// the web OAuth client's id (the audience of the token, which Supabase checks) and the SHA-256 of the page's raw nonce
// (Google puts it in the token). The answer is { idToken }; js/cloud/auth.js exchanges it with Supabase, so the token
// never stays here. Failures come back as the names the page knows: AbortError (closed), NotFoundError (no Google
// account on the phone), NetworkError, else UnknownError.
package io.github.didierduval.momentum

import android.os.CancellationSignal
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialInterruptedException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import org.json.JSONObject
import java.util.concurrent.Executor

class Auth(private val activity: MainActivity) {
    private val manager by lazy { CredentialManager.create(activity) }
    private val onMainThread = Executor { block -> onMain { block.run() } }
    private var pending: CancellationSignal? = null

    fun handle(op: String, args: JSONObject, call: Call) {
        when (op) {
            "auth.google" -> google(args, call)
            else -> call.fail("NotSupportedError", "Unknown operation $op")
        }
    }

    private fun google(args: JSONObject, call: Call) {
        val clientId = args.getString("clientId")
        val nonce = args.getString("nonce")
        if (!clientId.endsWith(".apps.googleusercontent.com") || !Regex("^[0-9a-f]{64}$").matches(nonce)) {
            call.fail("TypeError", "auth.google needs the web client id and the nonce's SHA-256")
            return
        }
        pending?.cancel()
        val signal = CancellationSignal()
        pending = signal
        val option = GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        manager.getCredentialAsync(activity, request, signal, onMainThread,
            object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                override fun onResult(result: GetCredentialResponse) {
                    if (pending === signal) pending = null
                    val credential = result.credential
                    if (credential !is CustomCredential ||
                        credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                        call.fail("NotSupportedError", "Not a Google sign-in")
                        return
                    }
                    try {
                        val token = GoogleIdTokenCredential.createFrom(credential.data)
                        call.ok(JSONObject().put("idToken", token.idToken))
                    } catch (e: GoogleIdTokenParsingException) {
                        call.fail("UnknownError", "Google's answer could not be read")
                    }
                }

                override fun onError(e: GetCredentialException) {
                    if (pending === signal) pending = null
                    when (e) {
                        is GetCredentialCancellationException -> call.fail("AbortError", "Sign-in closed")
                        is NoCredentialException -> call.fail("NotFoundError", "No Google account on this phone")
                        is GetCredentialInterruptedException -> call.fail("NetworkError", e.message ?: "Interrupted")
                        else -> call.fail(if (e.message?.contains("network", ignoreCase = true) == true) "NetworkError"
                            else "UnknownError", e.message ?: e.type)
                    }
                }
            })
    }

    /** A new page, or the app closing: a sign-in sheet still open answers no one. */
    fun reset() {
        pending?.cancel()
        pending = null
    }
}
