# Live workout

The workout in progress (`app/src/app/(tabs)/(session)/session/index.tsx`) shows one exercise, or one
superset, at a time. It is PM-23 of the [redesign plan](./plans/redesign.md); PM-29 added the set table
and the number pad, and PM-30 moved rest into the header.

## What is on screen

- **Header** (`LiveWorkoutHeader`): minimise (back to Home; the workout keeps running, and the
  [workout-in-progress bar](./Home.md#the-workout-in-progress-bar) brings it back from any tab), the workout name
  (tap it to edit the name and notes), the elapsed time since the first set, the rest pill, and Finish.
  While resting, a thin line along the header's bottom edge shows the share of the rest still to go.
- **Exercise strip** (`ExerciseStrip`): one tile per exercise with its label, name, sets done out of
  planned and a progress bar. The tiles of the page on screen are drawn inverted, and the strip scrolls to
  keep them in view. The last tile adds exercises from the [exercise picker](./ExercisePicker.md), and the
  screen moves to the first one added. Hold any tile for 350ms to lift its exercise group, then drag
  left or right to reorder. A superset moves together, even when held by its second member. Holding near
  either edge scrolls the strip continuously. Taps still focus an exercise and short swipes scroll normally.
- **Focus page**: a card per exercise (`LiveExerciseCard`) with a meta line (equipment, its place in a
  superset, and how many working sets), the History, Rest, Warm-up, Note and Swap shortcuts, the Today
  target card, and the set table (see below). Its menu (⋯) has Edit, View progress (a weighted exercise's
  [progress page](./Progress.md#the-exercise-page); a menu item rather than a tap on the name, so a tap
  mid-set never leaves the workout), Remove and the exercise's link. Warm-up opens the warm-up sheet
  (`app/exercise-warmups.tsx`, the one the edit exercise sheet's Warm-ups row opens), which edits today's
  planned warm-ups and applies them when it closes, so the finish screen offers to keep them in the routine.
  A superset page starts with a banner. Cardio exercises still
  use the older set tiles.
- **Up next bar** (`UpNextBar`): the next unfinished page. It fills with the accent once the page on
  screen is done, and turns into Finish when nothing after it is left. A running cardio clock docks above
  it. While a weight or reps is being typed, the number pad takes the dock's place.
- **All exercises sheet** (`session/exercises`, a `formSheet`): every exercise with its status, sets and
  target. Tap to jump there; drag a handle to reorder. Add exercise and Make superset sit above the list,
  so they are in reach at the sheet's first detent. Add exercise closes the sheet and opens the exercise
  picker. The Workout summary row
  at the top of the list opens the post-workout summary for the workout so far.

## Rest

The rest pill (`RestPill`, wired up in `components/smart/live-rest.tsx`) has three looks:

- **Resting**: dark, with a Geist Mono countdown of the first phase of the rest, rounded up to the second.
- **Rest over**: the accent, reading "Go · Set 3" (the next set on the page, or "Next" once the page is
  done) until the next set is logged and restarts the timer.
- **Idle**: outlined, with the rest of the exercise whose set is next on the page.

With rest timers turned off in the settings, the pill is hidden. It buzzes (`haptics.restOver`) when the
countdown runs out, unless the moment passed while the app was in the background, where the notification
has it covered.

Tapping the pill opens the **rest sheet** (`session/rest`, a `formSheet`, `components/smart/rest-sheet.tsx`):
the countdown, what is up next and a progress bar; -15, Skip rest and +15 while resting; presets from 0:30
to 3:00; and "Use 2:00 for Bench Press from now on" when the length picked differs from the exercise's rest.
Skip rest clears the timer and closes the sheet, so the pill goes idle.

All of it is `models/session-models/rest.ts`:

- `Session.restTimer` is a `RestTimer`: when the rest started and, optionally, a `length` picked in the
  sheet. Without one it runs for the rest the latest set earned: the exercise's rest, or its failed-set rest
  (the same as the rest unless set) after a missed set, and only the rest after a warm-up.
- `restWindowOf(session)` turns that into instants: `readyAt`, where the pill turns to Go and the
  countdown ends. A picked length replaces the earned rest. The pill, the sheet, `Session.restTimerEndTime` (the "rest over" notification) and the workout
  worker all read it, so the app and the notification count down together.
- `withRestStepped` is -15 and +15. -15 moves the start back but stops one second short of the end, so the
  countdown still runs out on its own. +15 moves the start forward, or in the first 15 seconds lengthens the
  rest instead, so the timer never starts in the future. Both leave anything but a running countdown alone.
- `withRestStarted` is a preset: a new timer from now at that length, whether or not one was running.

"Use … from now on" writes the new rest (`withRest` in `models/rest-default.ts`; a failed-set rest of the
exercise's own is left alone) to two places at once: the routine's exercise, found the way the finish diff finds
it (`routineExerciseLocation`: the routine the workout was started from, then one of its name, exercises matched by name), and the
running workout's exercise. The finish sheet compares the two, so it doesn't list the same rest change
again. The row turns into "Bench Press now rests 2:00" with Undo, which puts both rests back. It is only
offered for a weighted exercise that is in the workout's routine; a freeform workout or an exercise added
today has no routine exercise to save into.

The **Rest shortcut** ("Rest 2:30") on a weighted exercise's card changes that exercise's rest for this
workout only. It is hidden with rest timers off, and in a superset, which rests after each round instead. It
opens the exercise rest sheet (`session/exercise-rest`, `components/smart/exercise-rest-sheet.tsx`): minutes
and seconds wheels (`restPickOf` rounds the rest to the nearest 5 seconds, 0:00 to 10:55) and a "Rest 1:45"
button, disabled at 0:00, that writes the rest with `restWithPick` and `sessionWithExerciseRest` (left as it was if no wheel moved, so an unrounded rest like 2:22 survives a save). The
sheet is one detent, sized to its content (`useExerciseRestSheetDetent`, which clears the Android tab bar),
short enough that the sets stay in view above it; a tap there closes it. Nothing is written to the routine:
the finish sheet lists the change as a rest row, so keeping it is asked there.

The timer isn't part of a stored workout, so it is also kept in its own key (`ActiveRestTimer`, see
[Storage.md](./Storage.md#direct-keyvaluestore-use)) and put back once workouts are loaded, so a relaunch
picks the rest up where it was.

## How it is worked out

Nothing on the screen is stored except which exercise is in focus. The rest comes from the session:

- **Pages** are `exerciseGroupsOf` in `models/session-models/exercise-groups.ts`. It uses the same chain
  rule as `Session.nextExercise`: a weighted exercise with `supersetWithNext` joins the one after it, and
  the flag on the last exercise joins nothing. Supersets are lettered A, B, C in workout order, and their
  members labelled A1, A2.
- **The next set** on a page is `nextExerciseInGroup`. It takes `Session.nextExercise` when that points
  into the page, since that already alternates a superset's rounds, recomputes after an undo, and is what
  the notification shows. Otherwise the member with the fewest sets logged goes next.
- **Focus** is `app.liveWorkoutFocus` (`{ sessionId, exerciseIndex }`) in the app slice, read through
  `useLiveWorkoutFocus`. It lives in the store so it survives minimising and so the sheet, a route of its
  own, can move it. An effect mirrors it to the `LiveWorkoutFocus` key and puts it back once workouts load
  (`store/app/live-workout-focus-storage.ts`), so a relaunch reopens the page left open. When nothing is stored the screen opens on the page of the next set and pins it, so
  finishing a page never moves the screen before the user taps Up next.
- **Reordering** is `withGroupMoved`: whole groups move, so a superset travels as one unit, and the
  session's exercises and blueprint move together. Both reorder entry points call `moveLiveWorkoutGroup`,
  which also remaps focus and unlogged set drafts through the same permutation. The number pad commits
  before a strip hold begins. Cancelling the hold leaves the order unchanged. A `supersetWithNext` left on the last exercise is
  cleared once something follows it, because it would join that exercise. While a row is held within
  80pt of the sheet list's top or bottom edge, the list scrolls that way, faster the closer the finger is
  (`autoScrollSpeed` in `reorder-target.ts`); a Reanimated frame callback in `ReorderableList` scrolls it
  and adds the scrolled distance to the held row, so it stays under the finger.
- **Today's target** is `todaysTarget` in `models/session-models/todays-target.ts`. Progression runs once,
  at session start, and keeps no record of what it did, so the card compares today's top set with the
  best set of the performance it was carried from (`carriedFrom`: the latest of the lineage the exercise
  opened from, whatever its set count). That is the lineage the routine gives it, or, for an exercise
  added or swapped in, the lineage of its place in the workout, as the add or swap opened it. A routine can plan a movement twice, so
  `plannedExerciseFor` pairs each with the routine exercise at the same place among that movement's, and
  `plannedLineageFor` gives each place its own lineage (see [Progression.md](./Progression.md)). The
  comparison reads: heavier, lighter, more reps, the same after a success, or the same after a miss
  (naming the set that fell short). With nothing to compare against it says it's the first time, or,
  when last time had only drop or myo sets, that the scheme is new. See [Progression.md](./Progression.md).

The workout worker's notification reads `Session.nextExercise` and the rest window above (see
[WorkoutWorker.md](./WorkoutWorker.md)).

## Logging a set

A weighted exercise's sets are a table (`SetTable` in `presentation/live-workout/`, wired up by
`LiveSetTable`): the set badge, Previous, the weight (`kg`, `kg each` for dumbbells, `lb` in imperial),
the reps, and a check. Warm-ups come first, then the working list. Previous is the same set of the
performance Today's target compares against, by position, so a set past last time's count has none.

- **Placeholders.** An untouched weight and reps show today's target, `PotentialSet.weight` and the top of
  `PotentialSet.target`, in the `placeholder` grey. Typed or logged values are ink and bold. Tapping Previous
  on an unlogged set copies the previous full reps and any recorded weight into that row. The set stays
  unlogged and rest keeps running as before. The check logs the set as the row shows it, so logging a set as
  planned is one tap. The next set is outlined.
- **Typing.** Tapping a field opens the [number pad](./NumberPad.md) with the field empty and its value as
  the placeholder. The pad takes the Up next dock's place, the page shrinks above it, and the screen
  scrolls the row into view if it is underneath. On weight the arrow moves to reps; on reps the check logs
  the set. Hiding the pad, tapping another field or leaving the page keeps what was typed.
- **Where typed values go.** A typed weight goes straight onto the slot, and later unlogged sets of the same
  kind that were on the same weight (and weren't typed themselves) follow it. Typed reps have no place on
  the slot until the set is logged, so they wait in a draft (`SetDraft`), which also records that a weight
  was typed. Drafts live in the app slice (`app.liveWorkoutDrafts`), keyed by session and by the
  exercise's index and name: they survive minimising and the set-type sheet, and aren't persisted.
- **Undo.** The check on a logged set undoes it and keeps its values: the draft still holds what was typed,
  and reps that missed the target are kept even without one. Logging or undoing restarts rest from the
  latest set, as the old set tiles did, and logging plays `haptics.setLogged()`.
- **Partial reps.** The reps pad's **P** key opens a separate partial count beside full reps. Logged and
  previous sets show both, such as `10+2P`. Partials persist with the slot and survive undo, set-type
  changes, and delete Undo. They do not count toward full-rep targets, progression, volume, PRs, or
  estimated 1RM, and are not copied into added sets or the next workout.
- **RPE.** With Log RPE on, the reps pad of a working set has the RPE chips; they set `PotentialSet.rpe`
  straight away, and tapping the picked chip clears it. The reps show it as a small `@9`. Warm-ups have
  none.
- **Add set** adds one after the last with its weight, target, reps and type; a warm-up or a set to failure
  is followed by a working set. Reps that aren't the target (typed, or logged short of it) carry over as
  the new row's draft, so the target stays the plan's. It goes into the session's plan too, so finishing offers to keep it.
- **Set type.** Tapping the badge opens `session/set-type`, a `formSheet` with Working, Warm-up, Drop,
  Myo-reps and To failure. Marking an assigned adaptive working set To failure records effort for this workout only.
  Other changes to the planned set type are offered as routine changes when you finish.
  Warm-ups have their own list, so a set that becomes one moves to the end of the warm-ups, and a warm-up
  that stops being one becomes the first working set. The last working set can't become a warm-up.
- **Deleting a set.** Swipe a row left (`SwipeToDelete`): a short swipe shows Delete, and a long swipe or a
  hard fling deletes it on release. Logged sets can go too. Later sets move up with their drafts, and the
  session's plan loses the set, so finishing offers the lower count as a routine change. Percentage
  warm-ups follow the working weight that is left. A toast offers Undo, which puts the set back with what
  was logged and typed. Deleting doesn't restart rest, and whatever was being typed into the set goes with
  it. The last working set can't be deleted. Screen readers get a delete action on the set's badge. When
  **Scale warm-ups with working weight** is on in Settings (or on a fresh exercise whose percentage warm-ups
  start at zero), unlogged percentage warm-ups follow working-weight changes; otherwise already-seeded
  warm-ups keep their weight.

The rules are pure functions in `models/session-models/set-entry.ts` (`setRowsOf`, `withTypedValue`,
`withSetToggled`, `withAddedSet`, `withSetKind`, `withSetRemoved`, `withSetRestored`); `useLiveSetEntry` holds what the pad is typing into and
applies them to the session and its drafts together.
