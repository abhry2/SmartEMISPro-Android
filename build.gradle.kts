plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
android {
    namespace = "com.smartemispro.app"
    compileSdk = 36
    defaultConfig { applicationId = "com.smartemispro.app"; minSdk = 29; targetSdk = 36; versionCode = 3; versionName = "0.3.0" }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
