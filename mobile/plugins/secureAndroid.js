// Reapply on Expo prebuild. Signing is a separate, owner-approved release operation.
function secureGradle(source) {
  const marker = '// WorkOS release signing gate';
  if (source.includes(marker)) return source;
  const release = /(buildTypes\s*\{[\s\S]*?\brelease\s*\{[^{}]*?)signingConfig\s+signingConfigs\.debug/;
  if (!release.test(source)) throw new Error('Review Android release signing before regenerating');
  return source.replace(release, '$1signingConfig null') + '\n' + marker + '\n' +
    `
// Keep generated C++ paths below the Windows SDK Ninja limit. CMake needs
// enough space for the shortened directory hash plus the object basename.
if (System.getProperty("os.name").startsWith("Windows")) {
    android { defaultConfig { externalNativeBuild { cmake { arguments "-DCMAKE_OBJECT_PATH_MAX=250" } } } }
}
def workosStore = System.getenv("WORKOS_RELEASE_STORE")
if (workosStore) {
    def store = new File(workosStore)
    def repo = rootProject.projectDir.parentFile.parentFile.canonicalFile.toPath()
    if (!store.absolute || !store.isFile() || store.canonicalFile.toPath().startsWith(repo)) {
        throw new GradleException("Use an absolute keystore path outside this checkout")
    }
    def releaseIdentity = android.signingConfigs.create("workosRelease") {
        storeFile = store
        storePassword = System.getenv("WORKOS_STORE_PASSWORD")
        keyAlias = System.getenv("WORKOS_KEY_ALIAS")
        keyPassword = System.getenv("WORKOS_KEY_PASSWORD")
    }
    android.buildTypes.release.signingConfig = releaseIdentity
}
` +
    'tasks.configureEach { task ->\n' +
    '    if (task.name == "preReleaseBuild") {\n' +
    '        task.doFirst {\n' +
    '            def signing = android.buildTypes.release.signingConfig\n' +
    '            if (!signing || signing.name != "workosRelease" || !signing.storeFile?.isFile() ||\n' +
    '                signing.storeFile.name.equalsIgnoreCase("debug.keystore") || !signing.storePassword ||\n' +
    '                !signing.keyPassword || !signing.keyAlias || signing.keyAlias.equalsIgnoreCase("androiddebugkey")) {\n' +
    '                throw new GradleException("A dedicated WorkOS release signing configuration is required")\n' +
    '            }\n' +
    '        }\n' +
    '    }\n' +
    '}\n';
}

module.exports = function secureAndroid(config) {
  const { withAppBuildGradle, withAndroidManifest } = require('expo/config-plugins');
  withAndroidManifest(config, mod => {
    const app = mod.modResults.manifest.application[0].$;
    app['android:usesCleartextTraffic'] = 'false';
    app['android:allowBackup'] = 'false';
    delete app['android:networkSecurityConfig'];
    return mod;
  });
  return withAppBuildGradle(config, mod => {
    mod.modResults.contents = secureGradle(mod.modResults.contents);
    return mod;
  });
};
module.exports.secureGradle = secureGradle;
