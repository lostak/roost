plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.lostak.roost"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.lostak.roost"
        minSdk = 29
        targetSdk = 35
        // CI sets the build number, so every published APK is a higher version than the last.
        versionCode = (System.getenv("ROOST_VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("ROOST_VERSION_NAME") ?: "dev"
        // Phone sync over Tailscale: Roost on the desktop, published to the tailnet by Tailscale Serve
        // (port 47813, path /roost). Only devices signed in to the owner's tailnet can reach it.
        buildConfigField("String", "DESKTOP_SYNC_URLS", "\"http://desktop-r6driit.tailcf3dfb.ts.net:47813/roost http://desktop-r6driit:47813/roost\"")
        buildConfigField("String", "UPDATE_URL", "\"https://github.com/lostak/roost/releases/download/android/version.json\"")
    }
    // One fixed signing key so every build installs over the last one (Android refuses an update
    // signed with a different key). See android/README.md.
    signingConfigs {
        create("roost") {
            storeFile = rootProject.file("roost.keystore")
            storePassword = "roost-android"
            keyAlias = "roost"
            keyPassword = "roost-android"
        }
    }
    buildTypes {
        // Phones get the release build: a debuggable app lets a computer it's plugged into read its files (client names),
        // and runs slower. Same key, so it installs over the debug builds from before Dec 26 2026. The debug build is for
        // .github/workflows/phone-check.yml, where "the desktop" is the computer the test phone hangs on.
        debug {
            signingConfig = signingConfigs.getByName("roost")
            System.getenv("ROOST_CHECK_SYNC_URL")?.let { buildConfigField("String", "DESKTOP_SYNC_URLS", "\"$it\"") }
        }
        release { isMinifyEnabled = false; signingConfig = signingConfigs.getByName("roost") }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }
    lint { checkReleaseBuilds = false }   // the repo's own tests check it; lint would only slow each build
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.appcompat:appcompat:1.7.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")   // the real one: android.jar only has its outline in a local test
}
