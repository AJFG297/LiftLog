# Getting a change onto the phones

The app reaches the two Android phones in one of two ways. A **build** is a new APK, installed from a
link. An **update** is new JavaScript sent over the air with EAS Update, which a phone picks up on its own.
Most redesign changes are JavaScript only and go out as an update.

Run every command from `app/`, on an up-to-date `main`, after `npm ci`. The runtime version below is
worked out on the laptop from `node_modules`, so `node_modules` that don't match the lock file give an
update a runtime version no phone has, with no warning.

The phones only ever run **EAS builds** (`npx eas-cli build`). The APKs the GitHub Actions workflows
build keep the Gradle version expressions, so they get a different runtime version and no update
channel, and never receive updates.

## Decide: build or update

A phone runs an update only when the update's **runtime version** matches its build's. The runtime
version is a fingerprint of the native side of the app (`runtimeVersion: { policy: 'fingerprint' }` in
`app/app.config.js`). Prefer an update when the native runtime is compatible. The fingerprint includes:

- adding, removing or upgrading a dependency with native code in `package.json`;
- anything in the Expo config (`app.json`, `app.config.js`), including plugins, the app icon and the
  splash screen;
- anything under `app/modules/`, `app/plugins/` or `app/patches/`, and the `scripts` in `package.json`;
- `eas.json`;
- `docs/schemas/workout-worker/`, explicitly included by `app/fingerprint.config.js`, because Android
  generates its native message decoder from these files. A storage-version change in this decoder is a
  native change, even when no hand-written Kotlin changes.

Print the current fingerprint with:

```bash
npx expo-updates runtimeversion:resolve --platform android
```

Compare it with the runtime version of the build on the phones (on the build's page on expo.dev). If they
match, publish an update. If they differ, investigate the sources before deciding to make a build.

### Investigate a fingerprint mismatch

The fingerprint is conservative: development tooling can change it without changing the Android
runtime. For example, at revision `1b39679d`, the five new `verify:browser` commands changed only the
`packageJson:scripts` fingerprint source. Excluding those commands reproduced the installed preview's
exact fingerprint, allowing an update without a new APK.

1. Identify the installed preview runtime and the revision used by its last working build or update.
2. Compare every fingerprint source with that baseline. `@expo/fingerprint` exposes
   `createFingerprintAsync` and `diffFingerprints` for this; inspect the changed sources, not just the
   final hashes. Use dependencies matching each revision's lock file when reconstructing a baseline.
3. If every difference is verified non-native tooling, temporarily exclude only those inputs. For a
   scripts-only difference, preserve the current app code and dependencies and exclude only the added
   tooling commands. Keep native build and install scripts intact.
4. Resolve the fingerprint again. Publish only if it exactly matches the installed runtime. Keep the
   exclusions in place throughout publication so EAS computes the same fingerprint.
5. Restore temporarily changed files after publication, including on failure, and verify that the
   published update targets the intended runtime.

Never force an old runtime ID or broadly disable fingerprint checks to bypass a mismatch. Genuine
native changes, or differences whose compatibility cannot be established, require a new build. Explain
the concrete reason when asking users to install an APK. Publishing an update with a runtime no
installed build has will not reach those phones.

## Publish an update

For builds that use a built-in backend, set `EXPO_PUBLIC_BACKEND_URL` in the matching EAS environment
for both builds and updates. Without it, the production app leaves the built-in backend unconfigured.
See [Backends](./Backends.md).

```bash
npx eas-cli update --channel preview --environment preview --platform android --message "Live workout focus mode"
```

The phones check for an update each time the app starts, and download it in the background. The new code
runs from the next cold start: open the app, then close it fully (swipe it away) and open it again.

`npx eas-cli update:list` shows what has been published.

## Undo a bad update

`npx eas-cli update:rollback --platform android` republishes the update before the one you pick, or, if
there is none, sends the phones back to the code inside the build. Like any update, the phones download
the rollback on one launch and run it from the next cold start.

Don't roll back past an update that changed what the app stores (a storage migration or a Drizzle
migration in `app/src/drizzle/`). The phones' data has already moved forward, and the older code can't
read it. Publish a fix on top instead.

## Make a build

Cutting the Android application ID from `com.ajfg297.liftlog` to `com.ajfg297.forza` installs Forza
side by side with older `com.ajfg297.liftlog` preview builds. Move an existing phone over once
without losing history:

1. In the older `com.ajfg297.liftlog` app, open **You → Export, backup, and restore** and save a
   backup file.
2. Install the signed `com.ajfg297.forza` build side by side.
3. Open Forza, restore that backup file, and verify your workouts.
4. Uninstall the older `com.ajfg297.liftlog` app.

```bash
npx eas-cli build --platform android --profile preview
```

It takes 15 to 45 minutes and ends with an install link. Every subsequent `com.ajfg297.forza` build
keeps the EAS signing key and installs over the last Forza build. Never uninstall Forza first, because
that deletes on-device workouts. Builds from the `preview` profile listen on the `preview` channel
and target `arm64-v8a` only (for modern physical Android phones, keeping the APK much smaller than a
universal build; `development` builds keep emulator architectures like `x86_64`).

### Google Play Internal Testing

EAS is the sole publisher for routine Google Play releases and owns the remote `versionCode`.
The GitHub Actions release workflow leaves Play uploads off by default. Use EAS's `production`
profile to build the signed Android App Bundle (`.aab`) for `com.ajfg297.forza`.

```bash
npx eas-cli build --platform android --profile production
```

The `production` profile listens on the `production` channel, builds an `.aab` targeting `arm64-v8a`
and `armeabi-v7a`, and increments remote `versionCode` values automatically via
`appVersionSource: "remote"` and `autoIncrement: true` in `app/eas.json`. Upload the first `.aab`
manually in Google Play Console to create the listing. For later releases, submit directly to the
`internal` track:

```bash
npx eas-cli submit --platform android --profile production
```

### Play Console pre-submission checklist

- Complete the Health apps declaration for workout and body weight export. Verify that Health
  Connect opens the Forza privacy rationale screen from its permissions UI.
  [Health apps declaration](https://support.google.com/googleplay/android-developer/answer/14738291)
- Declare `FOREGROUND_SERVICE_SPECIAL_USE` for the workout worker. Supply a demo video that shows
  starting a workout, seeing its ongoing notification and rest timer, and ending the workout.
  [Foreground service declaration](https://support.google.com/googleplay/android-developer/answer/13392821)
- Complete Data safety and enter the public URL of Forza's `delete-account.html` in the Account
  Deletion URL field. Check that the page opens without signing in.
  [Account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111)
- Inspect the final `.aab` for merged permissions, the target SDK, and both `arm64-v8a` and
  `armeabi-v7a` native libraries. Check the bundle config reports `PAGE_ALIGNMENT_16K` and confirm
  16 KB ELF segment alignment in the shipped native libraries.
  [16 KB page size checks](https://developer.android.com/guide/practices/page-sizes)

### Prompt older preview installs in the app

EAS artifact links expire (typically after two weeks). Once a preview build finishes, mirror the
signed APK and update the public release manifest on the `android-preview` GitHub prerelease:

```bash
node ../scripts/publish-android-preview-release.mjs \
  --build-id <eas-build-id> \
  --eligible <older-runtime-1,older-runtime-2>
```

List only `com.ajfg297.forza` preview runtimes in `--eligible`. Never list a pre-cutover
`com.ajfg297.liftlog` runtime. Those installs require the backup, side-by-side installation, and
restore steps above.

The app checks `https://github.com/AJFG297/LiftLog/releases/download/android-preview/android-preview-release.json`
only on standalone Android `preview` builds (`Updates.isEnabled && Updates.channel === 'preview'`).
When the installed `Updates.runtimeVersion` is listed in `eligibleRuntimeVersions` (and does not
match `targetRuntimeVersion`), Home shows a dismissible **New Forza version** banner with a
**Download update** button that opens the validated HTTPS APK URL in the browser. Installing over
Forza replaces the binary while preserving workouts, and the banner disappears automatically once
the phone is on the new runtime. Expo credentials stay in `eas-cli` and are never embedded in the
app or the release manifest.

## Keep both phones on the same version

The phones exchange feed items and shared plans, and those formats are versioned. An older app drops
what a newer one sends (see [ADR-0001](./adr/0001-own-backend-no-upstream-compatibility.md)). Put both
phones on the same build or update, and cold-start both so neither keeps running the old code.

## Dev builds are separate

The emulator and `verify-liftlog` run a development build that loads JavaScript from Metro on the laptop.
EAS updates don't apply to it; it listens on the `development` channel, which nothing publishes to.
