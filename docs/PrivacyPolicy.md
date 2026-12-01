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

Diagnostic information from app errors may include device details, IP address, and app configuration.
It does not include workout content or encryption keys. Third-party services have their own privacy
policies. [Google Play Services](https://www.google.com/policies/privacy/)

## Health Connect and Apple Health

Health export is opt-in and disabled by default. You can enable or disable it during onboarding or
in Settings. Forza only writes to Health Connect on Android and Apple Health on iOS. Forza never
reads data from either platform.

- **Android (Health Connect).** Forza requests write permission only for `ExerciseSession` (workout
  name, start and end times, and set rep counts) and `Weight` (only when you log body weight).
- **iOS (Apple Health).** Forza requests write permission only for workout samples
  (`HKWorkoutTypeIdentifier`, including workout name, start and end times, and estimated active
  energy burned) and body mass (`HKQuantityTypeIdentifierBodyMass`, only when you log body weight).
- **Deletion.** Deleting a synced workout in Forza deletes the matching records that Forza created.
- **Storage and sharing.** Data written to Health Connect or Apple Health stays on your device. It
  is never sent to external servers, used for advertising, or shared with third parties or data
  brokers.

Forza's use of information handled through Health Connect adheres to the Health Connect Permissions
policy, including the Limited Use requirements.

## Privacy requests

If you have a question or want to request access, correction, or deletion, ask the maintainers for a
private way to contact them. Keep personal information out of public posts.
[Forza discussions](https://github.com/AJFG297/LiftLog/discussions)
