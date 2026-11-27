plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.mxqos.launcher"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.mxqos.launcher"
        // Aparelho alvo: Android 7.1.2 (API 25), confirmado no diagnóstico da Fase 1.
        minSdk = 25
        targetSdk = 25
        versionCode = 4
        versionName = "0.4.0-espelhar"
    }

    signingConfigs {
        // Chave de TESTE pública (ver keystore/LEIA-ME.md): permite atualizar por cima sem desinstalar.
        getByName("debug") {
            storeFile = rootProject.file("keystore/mxq-debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }

    lint {
        // targetSdk 25 é intencional (aparelho é API 25); o APK é instalado manualmente, não pela Play Store.
        disable += "ExpiredTargetSdkVersion"
        abortOnError = true
    }
}

// Sem dependências além da biblioteca padrão do Kotlin (decisão da Fase 2).
