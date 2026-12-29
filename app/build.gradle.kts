plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val ciRunNumber = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull()
val computedVersionCode = if (ciRunNumber != null) 30 + ciRunNumber else 30
val computedVersionName = if (ciRunNumber != null) "1.4.$ciRunNumber" else "1.4.0"

android {
    namespace = "com.vniglass.keyboard"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.vniglass.keyboard"
        minSdk = 26
        targetSdk = 35
        versionCode = computedVersionCode
        versionName = computedVersionName
    }

    signingConfigs {
        getByName("debug") {
            storeFile = file("vni-glass.jks")
            storePassword = "vniglass2026"
            keyAlias = "vniglass"
            keyPassword = "vniglass2026"
        }
    }

    buildTypes {
        getByName("debug") {
            signingConfig = signingConfigs.getByName("debug")
        }
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debug")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
}
