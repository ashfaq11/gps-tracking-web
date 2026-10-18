plugins {
    id("com.android.application")
    kotlin("android")
    kotlin("plugin.serialization")
    id("org.jetbrains.kotlin.plugin.compose")
}

/** The FastAPI service: -PapiBaseUrl=..., or $API_BASE_URL, or production. */
val apiBaseUrl: String = (findProperty("apiBaseUrl") as String?)
    ?: System.getenv("API_BASE_URL")?.takeIf { it.isNotBlank() }
    ?: "http://13.205.155.148:8000"

/** The web dashboard, for share-location links (…/track/CODE). */
val webBaseUrl: String = (findProperty("webBaseUrl") as String?)
    ?: System.getenv("WEB_BASE_URL")?.takeIf { it.isNotBlank() }
    ?: "https://gps-tracking-web.ashfaqonly1.workers.dev"

android {
    namespace = "com.gpstracking.nativeapp"
    compileSdk = 35

    defaultConfig {
        // Not com.gpstracking.app (the Capacitor app), so both install side by side.
        applicationId = "com.gpstracking.nativeapp"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
        buildConfigField("String", "API_BASE_URL", "\"${apiBaseUrl.trimEnd('/')}\"")
        buildConfigField("String", "WEB_BASE_URL", "\"${webBaseUrl.trimEnd('/')}\"")
        // Phones only: MapLibre's native library is most of the APK, and
        // x86/x86_64 copies serve emulators alone.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    buildTypes {
        release {
            // R8 drops unused Compose/material-icons/OkHttp code and
            // resources; that and the ABI filter take the APK from ~55 MB
            // to well under 20 MB.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // Sideloaded, not published to a store: the debug key lets the
            // release build install without a keystore secret.
            signingConfig = signingConfigs.getByName("debug")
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
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-process:2.8.7")
    implementation("androidx.navigation:navigation-compose:2.8.5")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    // Free, open-source vector maps (OpenFreeMap styles) -- no API key.
    implementation("org.maplibre.gl:android-sdk:11.8.0")
}
