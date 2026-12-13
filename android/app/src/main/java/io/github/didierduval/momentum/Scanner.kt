// Barcodes on packaged food (ARCHITECTURE §11.7, 1.5.0). Chrome reads them from the page's camera (js/ui/food-scan.js);
// the app gives no page the camera (MainActivity.onPermissionRequest). scan.code opens Google's code scanner instead: a
// full-screen camera of Google Play services, over Momentum, that hands back the number and nothing else. So Momentum
// asks for no camera permission and never sees a picture; Google reads it on the phone and keeps neither the picture
// nor the number (docs/health/food.md). Play services fetches the scanner once; a phone that does not have it yet
// starts that now and says so (loading), and the number can be typed meanwhile. Without Play services hello does not
// list 'scan', and the number is typed as before.
package io.github.didierduval.momentum

import android.util.Log
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import org.json.JSONObject

class Scanner(private val activity: MainActivity) {
    /** The barcodes of packaged food, the same as the page's own reader looks for. */
    private val scanner by lazy {
        GmsBarcodeScanning.getClient(activity, GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_EAN_13, Barcode.FORMAT_EAN_8, Barcode.FORMAT_UPC_A)
            .build())
    }

    fun supported() = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(activity) == ConnectionResult.SUCCESS

    /** scan.code → { code: the number, or null when the rider went back, loading: the scanner is still being fetched }. */
    fun handle(op: String, call: Call) {
        if (op != "scan.code") return call.fail("NotSupportedError", "Unknown operation $op")
        val modules = ModuleInstall.getClient(activity)
        modules.areModulesAvailable(scanner)
            .addOnSuccessListener { there ->
                if (there.areModulesAvailable()) {
                    scan(call)
                } else {
                    modules.installModules(ModuleInstallRequest.newBuilder().addApi(scanner).build())
                        .addOnSuccessListener { if (it.areModulesAlreadyInstalled()) scan(call) else answer(call, null, true) }
                        .addOnFailureListener { failed(call, it) }
                }
            }
            .addOnFailureListener { failed(call, it) }
    }

    private fun scan(call: Call) {
        scanner.startScan()
            .addOnSuccessListener { answer(call, it.rawValue) }
            .addOnCanceledListener { answer(call, null) }
            .addOnFailureListener {
                when ((it as? MlKitException)?.errorCode) {
                    // Android's Back ends Google's screen without a word, and its library then gives its default error;
                    // a camera or a scanner that does not work has numbers of its own (202 to 207)
                    MlKitException.INTERNAL -> answer(call, null)
                    MlKitException.CODE_SCANNER_UNAVAILABLE -> answer(call, null, true)   // Play services still fetches it
                    else -> failed(call, it)
                }
            }
    }

    private fun answer(call: Call, code: String?, loading: Boolean = false) =
        call.ok(JSONObject().put("code", code ?: JSONObject.NULL).put("loading", loading))

    private fun failed(call: Call, e: Exception) {
        Log.w(MainActivity.TAG, "The barcode scanner did not work", e)
        call.fail("NotReadableError", e.message ?: "The barcode scanner did not work.")
    }
}
