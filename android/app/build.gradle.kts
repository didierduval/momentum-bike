import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The signing key lives outside the repository, in ~/.momentum-android/signing.properties (storeFile, storePassword,
// keyAlias, keyPassword). Every build uses that one key, so an update never needs an uninstall (which would delete the
// app's rides). Without the file, builds fall back to the machine's debug key.
val signing = Properties().apply {
    val file = File(System.getProperty("user.home"), ".momentum-android/signing.properties")
    if (file.isFile) file.inputStream().use { load(it) }
}

android {
    namespace = "io.github.didierduval.momentum"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.didierduval.momentum"
        minSdk = 26
        targetSdk = 35
        versionCode = 11
        versionName = "1.8.1"   // what is done does not ring again, the widgets know the planned thing, the new day and the goal (1.8.0: widgets with a setup screen, shortcuts, reminders with buttons, Later, quiet hours and the fast's timer; 1.7.0: a film from the camera)
        buildConfigField("String", "START_URL", "\"https://didierduval.github.io/momentum-bike/\"")
    }

    signingConfigs {
        if (signing.getProperty("storeFile") != null) {
            create("momentum") {
                storeFile = File(signing.getProperty("storeFile"))
                storePassword = signing.getProperty("storePassword")
                keyAlias = signing.getProperty("keyAlias")
                keyPassword = signing.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        val key = signingConfigs.findByName("momentum")
        getByName("debug") {
            if (key != null) signingConfig = key
            // the local dev server, reached on the phone through `adb reverse tcp:5173 tcp:5173`
            buildConfigField("String", "DEV_ORIGIN", "\"http://localhost:5173\"")
            buildConfigField("String", "HOME_URL", "\"http://localhost:5173/?sw=1\"")   // the test build always opens the PC's copy, from its icon too
        }
        getByName("release") {
            isMinifyEnabled = false
            if (key != null) signingConfig = key
            buildConfigField("String", "DEV_ORIGIN", "\"\"")
            buildConfigField("String", "HOME_URL", "\"https://didierduval.github.io/momentum-bike/\"")
        }
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    // WebViewCompat.addWebMessageListener: the bridge object exists only in pages of Momentum's own origin
    implementation("androidx.webkit:webkit:1.12.1")
    // FileProvider: hands shared pictures and files to other apps
    implementation("androidx.core:core:1.13.1")
    // 3.10: Android's sign-in sheet for the account's Google sign-in (Auth.kt)
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    // Phone extras (ARCHITECTURE §11.7): Health Connect. 1.1.0-beta01 is the newest that builds with compileSdk 35 and
    // this AGP (1.1.0 wants compileSdk 36 and AGP 8.9.1); its calls are suspend functions, hence coroutines.
    implementation("androidx.health.connect:connect-client:1.1.0-beta01")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.7.3")
    // 1.5.0: Google's barcode scanner, a screen of Play services with its own camera (Scanner.kt): no camera permission
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
    testImplementation("junit:junit:4.13.2")   // src/test, on the computer: when a reminder rings, Health Connect's records
}
