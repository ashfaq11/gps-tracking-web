# kotlinx.serialization ships its own R8 rules; these keep our @Serializable
# DTOs (core and the alert history) whole, so JSON field names never change
# under obfuscation.
-keep,includedescriptorclasses class com.gpstracking.core.**$$serializer { *; }
-keepclassmembers class com.gpstracking.core.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
-keep @kotlinx.serialization.Serializable class com.gpstracking.** { *; }

# OkHttp's optional TLS providers are not on Android.
-dontwarn org.bouncycastle.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
