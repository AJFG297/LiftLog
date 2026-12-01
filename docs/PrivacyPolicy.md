# Forza privacy policy

Forza stores your workouts on your device by default. The app contains no ads and does not track you
for advertising. Forza is open source under the [AGPL-3.0](../LICENSE).

## Optional features

- **Social feed.** Forza encrypts shared workout content end to end. You and approved followers can
  read it. The feed server handles encrypted content and limited metadata, such as account
  identifiers and timestamps.
- **Remote backup.** If enabled, Forza uploads a compressed SQLite database to the server you
  configure. The backup includes your workout data, and that server can read its contents.
- **AI planner.** When you use the planner, your configured backend sends your messages and any
  workout context you include to Anthropic. Anthropic can read that input to generate replies.
  [Anthropic privacy policy](https://www.anthropic.com/legal/privacy)

## Diagnostics and platform services

Forza stores up to 500 lines of diagnostic logs in a local file named `app.log`. Tapping **Copy logs**
copies the logs to your clipboard so you can choose whether to share them. Forza does not upload
these logs automatically.

Forza checks `u.expo.dev` for over-the-air app updates through Expo EAS Update.
[Expo privacy policy](https://expo.dev/privacy)

Builds distributed through Google Play use Google Play Services.
[Google privacy policy](https://www.google.com/policies/privacy/)

## Health Connect and Apple Health

Health export is optional and off by default. You can turn it on or off during onboarding or in
Settings. When you enable export, Forza asks for write permission for both workouts and body weight.
Forza writes a body weight record only when you log body weight. Forza never reads health data from
Health Connect or Apple Health.

- **Android (Health Connect).** Forza writes `ExerciseSession` records with workout names, start and
  end times, and set rep counts. It writes logged body weight as `Weight` records.
- **iOS (Apple Health).** Forza writes workout samples with names, start and end times, and estimated
  active energy burned. It writes logged body weight as body mass samples.
- **Deletion.** When you delete a workout with health export enabled, Forza attempts to remove the
  matching records it created.
- **Storage and sharing.** Forza writes the records to the health platform on your device. The
  platform controls storage, backups, and sync after that point, including iCloud for Apple Health.
  Forza does not send records from Health Connect or Apple Health to external servers or advertisers.

Forza's use of information handled through Health Connect adheres to the Health Connect Permissions policy, including the Limited Use requirements.

## Feed account deletion

Go to **You → Feed → Profile → Delete account** and confirm. When deletion succeeds, the feed server
deletes your account, encrypted feed items, and associated follow links and relationships. Forza
clears local feed data and turns off the social feed. Your local workouts and routines stay on your
device. Manage separate backup copies on the device or server that holds them.

If you have already uninstalled Forza, see the [feed account deletion page](../site/delete-account.html)
for ways to request deletion.

## Privacy requests

For access, correction, deletion, or other privacy questions, ask the maintainers for a private way
to contact them. Keep personal information out of public posts.
[Forza discussions](https://github.com/AJFG297/LiftLog/discussions)
