// Reapply on Expo prebuild. Signing is a separate, owner-approved release operation.
function secureGradle(source) {
  const marker = '// WorkOS release signing gate';
  if (source.includes(marker)) return source;
  const release = /(buildTypes\s*\{[\s\S]*?\brelease\s*\{[^{}]*?)signingConfig\s+signingConfigs\.debug/;
  if (!release.test(source)) throw new Error('Review Android release signing before regenerating');
  return source.replace(release, '$1signingConfig null') + '\n' + marker + '\n' +
    'tasks.configureEach { task ->\n' +
    '    if (task.name == "preReleaseBuild") {\n' +
    '        task.doFirst {\n' +
    '            def signing = android.buildTypes.release.signingConfig\n' +
    '            if (!signing || signing.name == "debug" || signing.storeFile?.name == "debug.keystore") {\n' +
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
