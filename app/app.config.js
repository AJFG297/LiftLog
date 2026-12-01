// Fork-only: lets EAS read this project's config.
//
// app.json carries native build-script expressions for the version fields (a Gradle expression for
// android.versionCode, Xcode $(VARS) for the iOS version/buildNumber) that GitHub Actions release
// builds fill in. EAS validates the config against the Expo schema and rejects them; instead those
// expressions are stripped outside GitHub Actions so EAS remote versioning (`appVersionSource: "remote"`
// in eas.json) manages monotonic versionCode/buildNumber values, while local prebuild defaults to 1.
// Config files are plain Node, outside the app's TypeScript project, so `process` is untyped here.
// oxlint-disable-next-line typescript/no-unsafe-member-access
const keepNativeVersionExpressions = process.env.GITHUB_ACTIONS === 'true';

const projectId = '9afe290c-7b5c-40d9-b867-72c891d69c88';

/** @param {{ config: import('expo/config').ExpoConfig }} context */
module.exports = ({ config }) => {
  const linked = {
    ...config,
    owner: 'ajfg297-org',
    // Bound to app.json's `slug: "liftlog"` on expo.dev until renamed on expo.dev.
    extra: {
      ...config.extra,
      eas: {
        .../** @type {Record<string, unknown> | undefined} */ (config.extra?.eas),
        projectId,
      },
    },
    // EAS Update. The fingerprint runtime changes whenever native code or config changes, so an update
    // only reaches builds that can run it.
    updates: { ...config.updates, url: `https://u.expo.dev/${projectId}` },
    runtimeVersion: { policy: 'fingerprint' },
  };
  if (keepNativeVersionExpressions) {
    return linked;
  }
  const { versionCode: _versionCode, version: _androidVersion, ...android } = linked.android ?? {};
  const { buildNumber: _buildNumber, version: _iosVersion, ...ios } = linked.ios ?? {};
  return {
    ...linked,
    android,
    ios,
  };
};
