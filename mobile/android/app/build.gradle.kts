import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Release signing comes from keystore.properties (git-ignored): storeFile, storePassword, keyAlias,
// keyPassword. Without it the release build is left unsigned.
val signing = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "dev.zendr.companion"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.zendr.companion"
        minSdk = 26
        targetSdk = 35
        versionCode = 300
        versionName = "0.3.0"
        // iroh's library comes for these; the last is the emulator.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // Each on-device test starts the app fresh, in its own process with its data cleared.
        testInstrumentationRunnerArguments["clearPackageData"] = "true"
    }

    signingConfigs {
        if (signing.getProperty("storeFile") != null) {
            create("release") {
                storeFile = file(signing.getProperty("storeFile"))
                storePassword = signing.getProperty("storePassword")
                keyAlias = signing.getProperty("keyAlias")
                keyPassword = signing.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            // Not minified: the release runs exactly the code the on-device tests check (debug).
            isMinifyEnabled = false
            signingConfigs.findByName("release")?.let { signingConfig = it }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true }
    packaging {
        // Compressed in the APK: it's downloaded from the releases, so its size counts.
        jniLibs.useLegacyPackaging = true
        // iroh's libraries for computers.
        resources.excludes += listOf("win32-*/**", "linux-*/**", "darwin-*/**")
    }
    testOptions {
        execution = "ANDROIDX_TEST_ORCHESTRATOR"
        unitTests {
            // The screens, drawn on this computer (ScreensTest).
            isIncludeAndroidResources = true
            all {
                it.systemProperty("robolectric.pixelCopyRenderMode", "hardware")
                // Robolectric has no libraries for Windows on ARM: run Gradle on an x64 JDK there to include them.
                if (System.getProperty("os.name").startsWith("Windows") && System.getProperty("os.arch") == "aarch64") it.exclude("**/ScreensTest*")
            }
        }
    }
    // A pretend Zendr for both kinds of tests.
    sourceSets {
        getByName("test").java.srcDir("src/sharedTest/java")
        getByName("androidTest").java.srcDir("src/sharedTest/java")
    }
}

dependencies {
    val bom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(bom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    // Every icon (Glyphs.kt): Lucide, as vectors. ISC licence.
    implementation("com.composables:icons-lucide-android:1.1.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    // Reaching a computer from any network by its key (Anywhere.kt). Its JNA comes as a plain jar;
    // on Android it has to be the aar, which has the native half.
    implementation("computer.iroh:iroh-android:2.0.0") { exclude(group = "net.java.dev.jna", module = "jna") }
    implementation("net.java.dev.jna:jna:5.17.0@aar")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
}

dependencies {
    // android.jar's org.json is a stub off a device: the real one for unit tests.
    testImplementation("org.json:json:20240303")
    testImplementation("junit:junit:4.13.2")
    // LiveTest over iroh, on a computer it has a library for (not Windows on ARM).
    testImplementation("net.java.dev.jna:jna:5.17.0")
    // The app's own screens off a device, against the pretend Zendr.
    testImplementation(platform("androidx.compose:compose-bom:2024.12.01"))
    testImplementation("androidx.compose.ui:ui-test-junit4")
    testImplementation("androidx.test.ext:junit:1.2.1")
    testImplementation("androidx.test:core:1.6.1")
    testImplementation("org.robolectric:robolectric:4.14.1")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")

    // On-device tests (an emulator in CI): the real app against a fake Zendr.
    androidTestImplementation(platform("androidx.compose:compose-bom:2024.12.01"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test:rules:1.6.1")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.6.1")
    androidTestImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    androidTestUtil("androidx.test:orchestrator:1.5.1")
}
