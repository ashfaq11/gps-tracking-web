# Release signing

Every APK must be signed with the same key, or Android refuses to install it
over the previous version. The key lives only in GitHub secrets; the build
stops if they are missing (the last APK in the repo stays).

## One-time setup (any computer with Java, e.g. Android Studio's terminal)

```bash
keytool -genkeypair -v -keystore release.jks -alias gps-tracking \
  -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 release.jks > release.jks.b64     # macOS: base64 -i release.jks -o release.jks.b64
```

Then in GitHub: the gps-tracking-web repository -> Settings -> Secrets and
variables -> Actions -> New repository secret:

- `ANDROID_KEYSTORE_BASE64`: the contents of `release.jks.b64`
- `ANDROID_KEYSTORE_PASSWORD`: the password you chose

Keep `release.jks` and its password somewhere safe (a password manager):
losing them means every user reinstalls again.

## Changing the key

Phones with an app signed by the old key cannot update to one signed by the
new key: uninstall the app once and install the new APK.
