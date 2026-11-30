# Forza

<img src="./app/assets/brand/forza-icon.svg" width="96" alt="Forza icon">

Forza is an open-source workout tracker for Android and iOS. Log sets, build routines, and track
progress with data stored on your device. A configured backend can provide AI workout planning,
end-to-end encrypted feeds, and remote backups.

Forza is an independently maintained fork of LiamMorrow/LiftLog, licensed under AGPL-3.0.

## Get Forza

- [Android preview](https://github.com/AJFG297/LiftLog/releases/tag/android-preview)
- [Local builds for Android and iOS](./docs/PhoneBuilds.md)

## Run from source

Install Node.js 24. Install Android Studio for Android or Xcode on macOS for iOS.

```bash
cd app
npm ci
npm run android
npm run ios
```

The app uses React Native and Expo. The .NET server in [`backend/`](./backend/) is optional.
See the [self-hosting guide](./docs/SelfHosting.md) to run a server and connect the app to it.

## Documentation

- [Documentation index](./docs/index.md)
- [Configure a backend](./docs/Backends.md)
- [Import and export workout plans](./docs/PlanFileFormat.md)
- [Feed sharing and encryption](./docs/FeedProcess.md)
- [Set up automatic remote backups](./docs/RemoteBackup.md)
- [Export workout data to CSV or JSON](./docs/PlaintextExport.md)
- [Privacy policy](./site/privacy.html)

## Contributing

See the [contributing guide](./CONTRIBUTING.md) for code and AI usage guidelines.
App translations are kept in [`app/src/i18n/`](./app/src/i18n/).
Report [issues](https://github.com/AJFG297/LiftLog/issues) or use [discussions](https://github.com/AJFG297/LiftLog/discussions) for feature requests.
