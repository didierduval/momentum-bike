// Stage 3 (accounts and cloud sync, ARCHITECTURE §12, UX §7.67) in the Android app: Google sign-in through Android's
// own sheet, full screen, the Start ride shortcut; and the docs that describe them. Sign-in and sync themselves:
// cloud-auth.test.mjs, cloud-sync.test.mjs. The release (its number, What's new line, versions) is not pinned here:
// it is given when stage 3 is published.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const kt = (file) => read(`android/app/src/main/java/io/github/didierduval/momentum/${file}`);

test('stage 3: the docs describe accounts and sync', () => {
  assert.ok(read('docs/ARCHITECTURE.md').includes('\n## 12. Accounts and cloud sync (3.10)\n'));
  assert.ok(read('docs/UX_SPEC.md').includes('\n### 7.67 Account: sign in, sync, sign out, delete (3.10, ARCHITECTURE §12)\n'));
  assert.ok(read('docs/UX_SPEC.md').includes('\n### 9.61 Account (3.10)\n'));
});

test('the app: Google sign-in through Android\'s sheet, full screen, the Start ride shortcut', () => {
  assert.match(kt('NativeBridge.kt'), /op\.startsWith\("auth\."\) -> auth\.handle\(op, args, call\)/);
  assert.match(kt('NativeBridge.kt'), /"live", "auth"(?:, "\w+")*\) \+ phone\.features\(\)/, 'hello tells the page the app signs in itself');
  assert.match(kt('Auth.kt'), /GetSignInWithGoogleOption\.Builder\(clientId\)\.setNonce\(nonce\)/);
  assert.match(read('js/ui/account.js'), /native\.call\('auth\.google', \{ clientId: config\.googleClientId, nonce: nonce\.hashed \}\)/,
    'the page sends the web client id and the nonce\'s SHA-256');
  assert.match(kt('MainActivity.kt'), /override fun onShowCustomView\(view: View, callback: CustomViewCallback\)/);
  assert.match(kt('MainActivity.kt'), /override fun onHideCustomView\(\) = leaveFullScreen\(\)/);
  assert.match(read('android/app/src/main/AndroidManifest.xml'),
    /android:name="android\.app\.shortcuts"\s+android:resource="@xml\/shortcuts"/);
  assert.match(read('android/app/src/main/res/xml/shortcuts.xml'), /android:action="io\.github\.didierduval\.momentum\.RIDE"/);
  assert.match(kt('MainActivity.kt'), /const val ACTION_RIDE = "io\.github\.didierduval\.momentum\.RIDE"/);
  assert.match(kt('MainActivity.kt'), /"#\/ride\?go=1"/, 'a cold start opens the ride screen');
  // 1.4.0 (3.15): the widget's setup goes the same way, to Settings › General › Home-screen widget (PhoneExtras.urlFor)
  assert.match(kt('MainActivity.kt'), /val route = if \(intent\.action == ACTION_RIDE\) "#\/ride\?go=1"/);
  assert.match(kt('MainActivity.kt'), /evaluateJavascript\("location\.hash = \$\{JSONObject\.quote\(route\)\}", null\)/,
    'with the app open, only the hash changes: a page load would stop a live ride');
  assert.equal(JSON.parse(read('manifest.webmanifest')).shortcuts[0].url, './#/ride?go=1', 'where Chrome\'s goes');
  for (const lang of ['values', 'values-fr', 'values-de']) {
    assert.match(read(`android/app/src/main/res/${lang}/strings.xml`), /<string name="shortcut_ride">[^<]+<\/string>/);
  }
});

test('assetlinks.json is ready for a didierduval.github.io site: the app, its key, the links it verifies', () => {
  const [link] = JSON.parse(read('android/well-known/assetlinks.json'));
  assert.deepEqual(link.relation, ['delegate_permission/common.handle_all_urls']);
  assert.equal(link.target.namespace, 'android_app');
  assert.ok(read('android/app/build.gradle.kts').includes(`applicationId = "${link.target.package_name}"`), 'the app');
  assert.equal(link.target.sha256_cert_fingerprints.length, 1);
  assert.match(link.target.sha256_cert_fingerprints[0], /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  assert.match(read('android/app/src/main/AndroidManifest.xml'),
    /android:autoVerify="true">[\s\S]*?android:host="didierduval\.github\.io"\s+android:pathPrefix="\/momentum-bike"/);
});
