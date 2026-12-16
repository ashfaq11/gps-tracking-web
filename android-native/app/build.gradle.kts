plugins {
    id("com.android.application")
    kotlin("android")
    kotlin("plugin.serialization")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.devtools.ksp")
    id("com.google.dagger.hilt.android")
}

/**
 * -Pe2e=true: the emulator smoke test's build (android-native-e2e.yml) -- the
 * same minified release, pointed at tools/mock_api.py on the host
 * (10.0.2.2), with cleartext allowed to that one address and an x86_64
 * library so it runs at full speed on the emulator. Never shipped.
 */
val e2e: Boolean = (findProperty("e2e") as String?) == "true"

/** The web dashboard, for share-location links (…/track/CODE). */
val webBaseUrl: String = (findProperty("webBaseUrl") as String?)
    ?: System.getenv("WEB_BASE_URL")?.takeIf { it.isNotBlank() }
    ?: "https://gps-tracking-web.ashfaqonly1.workers.dev"

/**
 * The FastAPI service: -PapiBaseUrl=..., or $NATIVE_API_BASE_URL, or the web
 * dashboard's own origin -- its Cloudflare worker forwards everything under /api (the live
 * WebSocket included) to the server, so the app gets HTTPS without the
 * server needing a certificate. The API itself answers plain HTTP on :8000.
 */
val apiBaseUrl: String = (findProperty("apiBaseUrl") as String?)
    ?: System.getenv("NATIVE_API_BASE_URL")?.takeIf { it.isNotBlank() }
    ?: if (e2e) "http://10.0.2.2:8765" else webBaseUrl

/** The web dashboard's version (package.json), so the two always match. */
val appVersion: String = Regex("\"version\"\\s*:\\s*\"([^\"]+)\"")
    .find(rootDir.resolve("../package.json").readText())?.groupValues?.get(1) ?: "1.0.0"

/**
 * versionCode from versionName: major * 1,000,000 + minor * 10,000 + patch, so 1.2.179 is 1020179.
 * It rises whenever the version does, and only then -- the same version always gives the same code
 * (the old code was the CI run number, which rose with unrelated runs and never with a web-only bump).
 */
val buildNumber: Int = appVersion.split('.').map { it.takeWhile(Char::isDigit).toIntOrNull() ?: 0 }
    .let { (it.getOrElse(0) { 0 } * 1_000_000) + (it.getOrElse(1) { 0 } * 10_000) + it.getOrElse(2) { 0 } }
    .also { require(it in 1..2_100_000_000) { "versionName $appVersion gives versionCode $it" } }

/**
 * The release signing key, from CI secrets (ANDROID_KEYSTORE_BASE64 decoded
 * to this path by the workflow). One key for every build is what lets an
 * update install over the previous version; without it, the release build
 * falls back to the debug key.
 */
val releaseKeystore: File? = System.getenv("ANDROID_KEYSTORE_PATH")?.let(::File)?.takeIf { it.isFile }


android {
    namespace = "com.gpstracking.nativeapp"
    compileSdk = 35

    defaultConfig {
        // Not com.gpstracking.app (the Capacitor app), so both install side by side.
        applicationId = "com.gpstracking.nativeapp"
        minSdk = 26
        targetSdk = 35
        versionCode = buildNumber
        versionName = appVersion
        buildConfigField("String", "API_BASE_URL", "\"${apiBaseUrl.trimEnd('/')}\"")
        buildConfigField("String", "WEB_BASE_URL", "\"${webBaseUrl.trimEnd('/')}\"")
        // Phones only: MapLibre's native library is most of the APK, and
        // x86/x86_64 copies serve emulators alone.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") + (if (e2e) listOf("x86_64") else emptyList()) }
        // Google Maps (native SDK) reads its key only from the manifest, so it is built in: the CI
        // secret GOOGLE_MAPS_API_KEY. Without it the app never offers Google Maps.
        val googleMapsKey = System.getenv("GOOGLE_MAPS_API_KEY")?.trim().orEmpty()
        manifestPlaceholders["googleMapsKey"] = googleMapsKey
        buildConfigField("boolean", "HAS_GOOGLE_MAPS", googleMapsKey.isNotEmpty().toString())
        manifestPlaceholders["networkSecurityConfig"] =
            if (e2e) "@xml/network_security_config_e2e" else "@xml/network_security_config"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    signingConfigs {
        create("release") {
            // Only the CI secret signs a release. The key that used to sit in the
            // repo (with its password) let anyone who could read the repository
            // sign as this app; it is gone. A local release build without the
            // secret falls back to the debug key, which is fine for trying it out.
            if (releaseKeystore != null) {
                storeFile = releaseKeystore
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                // An unset optional secret reaches the build as "", not as missing.
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")?.takeIf { it.isNotBlank() } ?: "gps-tracking"
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")?.takeIf { it.isNotBlank() }
                    ?: System.getenv("ANDROID_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            // R8 drops unused Compose/material-icons/OkHttp code and
            // resources; that and the ABI filter take the APK from ~55 MB
            // to well under 20 MB.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName(if (releaseKeystore != null) "release" else "debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
        // Compressed .so files in the APK (extracted on install): a much
        // smaller download for a sideloaded app.
        jniLibs.useLegacyPackaging = true
    }
}

dependencies {
    implementation(project(":core"))

    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-core")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    // The phone's fingerprint / screen-lock prompt (AppLock). BiometricPrompt needs a FragmentActivity,
    // and its own old fragment dependency must not pull in a copy older than activity-compose expects.
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("androidx.fragment:fragment-ktx:1.8.5")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-process:2.8.7")
    implementation("androidx.navigation:navigation-compose:2.8.5")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    // Installs src/main/baseline-prof.txt at install time (sideloaded APKs get no Play cloud profiles).
    implementation("androidx.profileinstaller:profileinstaller:1.4.1")
    // Offline store of opened history days (data/OfflineDb.kt).
    implementation("androidx.room:room-runtime:2.6.1")
    implementation("androidx.room:room-ktx:2.6.1")
    ksp("androidx.room:room-compiler:2.6.1")
    implementation("com.google.dagger:hilt-android:2.52")
    ksp("com.google.dagger:hilt-android-compiler:2.52")
    implementation("androidx.hilt:hilt-navigation-compose:1.2.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")

    // Free, open-source vector maps (OpenFreeMap styles) -- no API key.
    implementation("org.maplibre.gl:android-sdk:11.8.0")
    // Google Maps, offered only when the key is built in and an admin switched it on.
    implementation("com.google.android.gms:play-services-maps:19.0.0")
    // GoogleApiAvailability: Google's map only on a phone whose Play services can draw it.
    implementation("com.google.android.gms:play-services-base:18.5.0")
}
