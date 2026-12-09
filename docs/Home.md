# Home and the tabs

The tab bar and the Home screen, PM-24 of the [redesign plan](./plans/redesign.md) (decision D4).

## The tabs

Home · Routines · Progress · You, in `app/src/app/(tabs)/_layout.tsx` (native tabs). The route folders
kept their names. What PM-26 moved out of `settings/` into `routines/` (a program's page, the routine editor and
the plan import) opens in the Routines tab instead of switching to You:

| Tab | Folder | What it holds |
| --- | --- | --- |
| Home | `(session)/` | Home, the workout screen and its sheets, and `history/`: All history (`/history`, the month list that used to be the History tab) and the workout editor (`/history/edit`). |
| Routines | `routines/` | The Routines screen; `manage-workouts/`, a program's page and the routine editor; `import-plan-info` and `import-plan`, the plan import; and `ai/planner` (see [Routines.md](./Routines.md)). |
| Progress | `stats/` | Strength, Training and Body over a chosen range, plus Records and All exercises ([Progress.md](./Progress.md)). |
| You | `settings/` | A profile card, then the settings, then Feed when `showFeed` is on. |

The feed isn't a tab any more. It lives in `app/src/app/feed/`, on the root stack over the tabs, so
Links such as `forza://feed/shared-item/...` open even with the feed switched off. The root layout's `initialRouteName` puts the tabs under a deep link.
History and the feed moved out of the tab bar rather than being hidden tabs, because a hidden native tab
can't be the focused one (expo-router throws in development and shows the first tab in production).

## Home

`components/smart/home.tsx`, drawn from `components/presentation/home/`.

- **Header.** Today's date, "Your training", and the streak chip: `useStreakStats`' completed weeks, plus
  this week once it's met the target, as the old streak card counted it. No streak, no chip.
- **Up next.** The first of `program.upcomingSessions`: the active plan's next workout as progression built
  it. It says which day of the plan it is, its first two exercises, a time estimate and when it was last
  done. Start opens it straight away, so it's one tap. Other opens a sheet (`/other-workout`,
  `components/smart/other-workout-sheet.tsx`) listing the plan's other workouts, each started with one tap,
  and All routines; with a one-workout plan it goes straight to Routines. The canvas links Other to
  Routines, but Routines can't start a workout until PM-26, and this keeps every plan day one tap away.
  Freeform workout sits under the card. While a workout is in progress the card and Freeform workout are hidden and the bar below
  takes over. With no workouts in the plan, the card offers Choose a routine and Freeform workout.
- **Last 7 days / Last 30 days.** A summary of workouts, volume (tonnes, or thousands of pounds in
  imperial) and time. Under it, 7 days is a strip of day circles and 30 days a five-by-seven calendar with
  a legend. Each column of the calendar is one weekday and its last row is the strip, so both views end on
  today, which is ringed with a dashed accent line. A day with a workout is filled in its routine colour.
  Tapping a filled day opens its workout (`homeWorkoutHref`); a day with several opens History on that
  day (`historyDayHref`, `/history?date=`), which lists just that day's workouts.
- **History.** A card per workout in the range, newest first: date, routine colour, name, a PR badge when
  it set a personal record (`usePersonalRecords`), length, volume, sets and its first three
  exercises. The 7-day view adds a thin row for each day without one. A card opens
  `homeWorkoutHref(sessionId)`, the workout editor for now; the workout detail screen (PM-25) swaps in
  there. All history opens `/history`.
- What's New and the welcome wizard render at the top as they did on the old Home. On standalone Android
  preview builds whose native runtime is explicitly listed as eligible in the preview release manifest,
  a dismissible **New Forza version** banner (`components/smart/android-preview-update-banner.tsx`)
  also appears there independently of What's New so older installs can download the newer signed APK.

### Where the numbers come from

Nothing new is stored. The ranges read the last 30 days of finished workouts from the workout tables
(`useWorkoutQuery` over `WorkoutRepository.finishedBetween`, see [Storage.md](./Storage.md)) and keep the
ones where something counted was logged, grouped by the day they were done, as the activity calendar does.
A test (`models/home/history-range.spec.ts`) holds the 30-day view to `selectActivityMonth`'s day counts.
Volume is `sessionVolume`, the calendar's own measure, which is also what `workout.volume_kg` holds. A
workout's length is from its first set to its last, so a workout with one logged set has none and is left
out of the time and the average. The Up next detail reads the last ten runs of that workout
(`latestNamed`), not the whole history.

The time estimate (`estimatedMinutesOf`) is the median of the last five times the workout was done, which
already reflects how long this person rests. A workout never done is estimated from its plan: each set at
40 seconds plus its rest. Both round to 5 minutes.

Home stays mounted under the workout screen, so it reads the tables through `useWorkoutQuery`, which
re-queries only once Home is focused again, and the workout in progress only as "is there one", and a
logged set doesn't make it recompute. Home's Other sheet reads the last ten runs of each of its workouts the
same way (`latestNamed`).

### Routine colours

Routines have no colour of their own yet, so `routineColorOf` derives one: the active plan's workouts take
`ROUTINE_COLORS` in plan order, and anything else (an older plan, a freeform workout) is coloured by a hash
of its name, so a name keeps its colour. The colours are fills under white day numbers, so each goes through
`accentFill`, which keeps white text on it at 4.5:1. They never follow the accent.

## The workout-in-progress bar

While a workout is minimised, `WithWorkoutInProgressBar` (`components/smart/workout-in-progress.tsx`) puts a
bar under every tab's stack, just above the tab bar. It takes its own space rather than floating, so it
never covers a screen's content or its bottom buttons. It hides while its tab shows the workout screen or one
of its sheets, which it reads from navigation state rather than the URL (`showsWorkoutInProgressBar`), so it stays
hidden while a screen over the tabs, such as the exercise picker, opens or closes on top of the workout.

It shows the workout's name, the time since the first set, the next set and, while resting, the countdown
from `restWindowOf(session)`, which turns to Go when the rest is over (nothing with rest timers off).
`workoutInProgressNextOf` reads the next set the way the rest pill does, from the page on screen
(`app.liveWorkoutFocus`), and adds the working-set count: "Bench Press · set 3 of 5 next". Tapping the bar
opens the workout on that same page, which is kept across a relaunch too. Its menu has Resume and Clear current workout, which discards the
workout after a confirmation.

## Code

- `models/home/history-range.ts`: the days, summary, history entries and 30-day grid of a range, and a
  workout's card facts.
- `models/home/up-next.ts`: the time estimate, last done, and name previews.
- `models/home/routine-colors.ts`: `ROUTINE_COLORS` and `routineColorOf`.
- `models/home/workout-in-progress.ts`: what the bar says is next.
- `components/smart/home-workout-href.ts`: where a history card goes.
- `components/smart/up-next-text.ts`: the Up next line, shared by the card and the Other sheet.
