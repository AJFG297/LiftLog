# Progression - how your numbers move week to week

The routine determines where the next workout gets its targets. With [adaptive training](#adaptive-training-in-a-routine),
each exercise in a routine progresses from its own assigned load and logged sets. By default, LiftLog carries
the latest performance of the movement into the workout. Custom progressive overload rules can adjust those
targets when you meet their conditions.

## Carry over

When you start a workout, LiftLog looks for the last time you did the same exercise and loads those
numbers in. Every way an exercise gets into a workout does the same: starting a routine, adding an
exercise mid-workout, swapping one in (from the workout or the exercise editor), and Do again on a past
workout, which repeats that workout's exercises and sets but opens them on your latest numbers, not that
day's. The workout you are in never counts as its own last time.

- It matches on the **exercise itself**, and nothing else: not how many sets it had, and not its rep
  scheme. The exercise is the one in your exercise list, not its name, so renaming it there keeps your
  numbers, and so does spelling it differently in a plan ("Squat", "squat" and "Squats" are the same
  exercise). Adding or removing a set, mid-workout or in the routine, keeps your progress. Swapping in a
  different exercise opens on that exercise's own last time; sets you already logged stay.
- **Your routine decides how many sets you get.** Last time's numbers are fitted onto today's sets, so a
  set you added once and did not keep in the routine is not carried as an extra set.
- **Weight always carries over, from your best set.** The best set is your heaviest working or failure
  set. On a tie on weight, the one with more reps wins. It does not matter whether that was your first,
  middle or last set, or whether you did it once or on every set: if you did 35 kg, you open on 35 kg.
- **Straight sets all open on the best weight.** When your routine asks for the same reps on every set
  (3 x 10, say), every set opens on the best weight, wherever you did it: 35, 40, 35 opens next time as
  40, 40, 40.
- **A pyramid or back-off keeps its shape.** When your routine asks for different reps on different sets
  (12, 10, 8, or a top set of 5 with back-off sets of 10), the heaviest set opens on the best weight and
  every other set keeps its gap below it. Last time's sets are matched to today's in order. So 60, 70, 80
  and an extra top set of 85 opens next time as 65, 75, 85; and 100, 80, 80 stays 100, 80, 80. A set with
  nothing to match (you added one to the routine) opens on the best weight. A set you never logged was
  not lifted, so it keeps the weight it was loaded with.
- **Reps you completed last time normally do not.** The target comes back from the plan each session.
- A workout you opened but never logged a set in is ignored, so an abandoned session cannot become the
  number you are stuck chasing. Logging only the warm-ups counts as not logging a set.
- **Warm-up, drop and myo sets are never the best set**, however heavy. By default, warm-ups carry last
  session's weight on unchanged warm-up slots (even if skipped once, as long as the slot had a weight) while
  reps come back from the plan; new or re-planned warm-ups resolve from the plan. With **Scale warm-ups with
  working weight** turned on in Settings, percentage warm-ups instead recalculate from today's working weight
  each session. Either way, progression rules ignore warm-ups: a skipped or short warm-up never fails a
  session, and a light one is never picked as the "lowest set". A drop or myo set opens on the weight of the
  same drop or myo set last time, and the rules never move it.
- **Across sessions, one exercise is one lineage.** If you run it heavy one day and light another (Squat
  5x5 on Monday, 3x8 on Friday), the next session carries from whichever you did last.
- **Within a session, each place is its own lineage.** If a routine has the same exercise twice (a heavy
  single, then back-off sets), each carries from the same place last time, so the single never opens on
  the back-off weight. The first time a routine has it twice, the second place starts from the first.

**Reps carry over too when reps are what you are progressing on** - either the exercise's Resistance is
set to None (there is nothing else to advance on), or you have given it a rule that increases reps. In
that case the plan's reps are just the first rung of a ladder, so LiftLog keeps whatever the rule has
won for you and stops re-reading the plan. Changing the plan's starting reps then will not throw away
progress you have already made.

Why reps behave differently by default: the only way to change a rep target is to edit the plan. A rep
target changed in the middle of a workout is for that workout only: the "Update your routine?" sheet you
see when you finish lists structural changes (exercises, set counts, set types, warm-ups, rest,
supersets, order) and leaves weights and reps to progression. To change a routine's reps for good, edit
the routine.

## Progressive overload

In the routine editor, **Progression** offers Add weight, Reps then weight, or Off, which set these rules for
you (see [Routines.md](./Routines.md#progression-presets)). **Advanced** there, and **Rules** on the edit
exercise sheet's Progression sheet, edit the rules themselves. A new exercise has no rules, so it stays
where you leave it until you add one.

The **Progression sheet** (the Progression row of the edit exercise sheet, `app/exercise-progression.tsx`)
shows the same three choices as radio cards, each explained with the exercise's numbers. The picked card
has chips for the weight step (1.25, 2.5, 5, plus the exercise's own step if it is something else) and,
for Reps then weight, the rep limit (14, 15, 16, 20, only those above the plan's reps). Under them, **If
you hit every target** plays the next sessions out through `nextRecordedExercise` with every set logged at
the top of its target (`progression-preview.ts`): three sessions for Add weight and custom rules, and for
Reps then weight every rung until the weight goes up, with the middle of a long ladder left out. It starts
from the next workout's carried weight and rep targets, including progression earned last time, or
counts up from nothing before the exercise has history. **Rules** opens the
full rule editor; rules that no longer match a preset read as **Custom**. The sheet edits the exercise
through `exercise-edit-draft.ts`, like the Load sheet.

**Rules only fire after a successful session**, and what counts as successful depends on the rule:

- A **weight rule** needs your **best set** logged at or above its target. The other sets do not have to
  make it. A heavier set that fell short holds the weight, even when a lighter one hit its reps.
- A **reps rule** needs **every set** logged, each at or above its target, because the reps climb on
  every set together.

Miss it and nothing moves; you repeat the same numbers next time.

**Rules run in order, and only one runs per session.** LiftLog takes the first rule that still has room
to move and stops there. This is what lets you chain them. If that rule's session was not successful,
nothing moves: a weight rule behind a reps rule that is still climbing waits for the reps.

Each rule has:

- **Increase** - Reps or Weight.
- **Reps to add** / **Amount to increase** - how much. For weight this is in whatever unit you lift in,
  so 2.5 is a pair of small plates in a kilo gym and in a pound gym alike.
- **Apply to** - every set, or just the lowest ones (all of them, or only the first, middle or last).
  "Lowest" means lowest on whatever that rule increases: a reps rule picks your smallest target, not
  your lightest set.
- **Stop at a limit** (reps only) - the rule stops once reps reach the limit, and the next rule takes
  over.
- **Start over after** (reps only) - when the next rule takes over, drop reps back to what the plan
  asks for.

**Rep ranges move as a block.** A target of 8-12 with "add 1 rep" becomes 9-13. If a limit is in the
way, both ends still move by the same amount, so the range keeps its width instead of squashing shut.

**A rule with no limit never stops**, so nothing after it can ever run. Weight rules have no limit at
all, so a weight rule always has to be last. The editor dims any rule that can never run and tells you
how to fix it, and **Add rule** arranges new rules so this does not happen - adding a rule to a
weight-only exercise puts the new reps rung _in front_ of the weight rule, not behind it.

In the routine editor's Advanced, tap **Example** to see four sessions of your actual exercise played out
under the rules you have set. The Progression sheet shows its preview instead.

## Double progression

Climbing reps to a limit, then adding weight and starting the reps again. There are two ways to set it
up, and you want one or the other, not both.

- **A rep range** like 8-12 with a weight rule. A set only counts as successful at the top of the range,
  so the weight only goes up once your best set hits 12. The counter shows "8-12" every week.
- **A fixed rep target** like 8, with two rules: `Reps +1, stop at a limit of 12, start over after`, then
  `Weight +2.5`. The counter shows the rung you are actually on - 8, 9, 10, 11, 12 - then the weight goes
  up and the reps drop back to 8.

If you set a rep range _and_ a reps rule whose limit is the top of that range, the reps rule can never
move and does nothing at all.

---

For the code behind this: `progressionKey()`, `lineageKeys` and `latestInLineage` (a repeat within a
session), `applyProgression`, `applyEarnedProgression` and `ProgressionRule.isEarnedBy` in
`app/src/models/blueprint-models/index.ts`; the store's `latestExercises`, keyed by lineage, in
`app/src/store/stored-sessions/index.ts`, loaded from `WorkoutRepository.latestPerLineage` (see
[Storage.md](./Storage.md)); the best set
(`bestSetIndex`, `bestSetMetTarget`) and fitting last time onto today's sets
(`RecordedWeightedExercise.carriedInto`) in `app/src/models/session-models/recorded-weighted-exercise.ts`;
what each set kind carries in `app/src/models/session-models/set-kind.ts`; one exercise opened on last
time (`nextRecordedExercise`, which routine start, add, swap and Do again all go through) and a swap
(`sessionWithExerciseReplaced`) in `app/src/models/session-models/carry-over.ts`; the cache minus the
workout's own entries for an add or swap, read from the tables when an entry is the workout's own, in pick
order (`ExerciseEntry`), in `app/src/store/stored-sessions/exercise-entry.ts`, instantiated once per store
in `createServices`; Do again's structure (`repeatBlueprint`) in
`app/src/models/workout-detail.ts`; session start and Do again (`repeatSession`, which reads the cache from
the store when tapped) in `app/src/services/session-service.ts`. Session start goes through
`nextSessionExercises` in `app/src/models/session-models/next-exercise.ts`, which opens each exercise through
`nextRecordedExercise`. The exercise page's Next time card uses that same carry-over function (`nextTimeOf`,
with `todaysTarget` for the reason), so it says what the next workout will open on; the editor in
`app/src/components/presentation/workout-editor/progressive-overload.tsx`. The stored
`workout_exercise.progression_key` column was rewritten to the new key by the
`REKEY_PROGRESSION_BY_EXERCISE` data migration (`app/src/services/data-migrations/rekey-progression.ts`).

## Adaptive training in a routine

Expand a weighted exercise in the routine editor and choose **Set up adaptive training**.
The Progression sheet under More options opens the same settings. Enter the starting load and
the increase your equipment supports. When the last workout in this routine contains one
matching exercise, the form can suggest its best set’s load. Correct it before tapping
**Apply adaptive training**. In the routine editor, **Save** commits the draft.

Adaptive training applies to straight sets with one shared full-rep target or range.
An optional reps-in-reserve goal makes effort part of the decision. Choosing a goal shows
the RPE control for this exercise, even if general RPE logging is off. RPE 8 records two
reps in reserve. Marking a working set as failure during the workout records zero reserve
once you log it. The set stays a working set in your routine. For a set already prescribed to failure, log how hard it actually felt.
Today keeps the assigned target visible even if you lift a different weight. Changing the
starting load, effort goal or planned sets in the routine starts a new baseline. Editing
only the increase keeps the existing baseline.

LiftLog uses the increment you enter. Once you configure the plates for your barbell in
Settings → Bar and plates, it also checks whether you can load the next weight. If the
displayed plates already match your gym, tap **Use these plates for adaptive training**. If your last
two full-size jumps each led to a set below the rep range, LiftLog can try a smaller plate
increment. It considers the first complete workout at each new load, even if you only logged
part of the workout on your first try. Once you attempt that smaller jump, the next earned
increase returns to the planned size. Two new difficult full-size jumps can earn another
smaller step.

The workout summary shows the assigned target, the full reps logged and the next target for
that routine, even when a different routine is scheduled next. A reopened summary shows a next
target only while that workout is still the source of the prescription. Exercise progress compares complete attempts in the same slot at the same
load and rep scheme. Tap either date to see its sets. After two complete attempts below the
rep floor, **Review starting load** opens that routine exercise. A change to the starting
load takes effect after you apply the edit. The original workout keeps its assignment.
