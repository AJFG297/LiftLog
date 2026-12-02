# Progression - how your numbers move week to week

The routine determines where the next workout gets its targets. With [adaptive training](#adaptive-training-in-a-routine),
each exercise in a routine progresses from its own assigned load and logged sets. By default, Forza carries
the latest performance of the movement into the workout. Custom progressive overload rules can adjust those
targets when you meet their conditions.

## Carry over

When you start a workout, Forza looks for the last time you did the same exercise and loads those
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
- **Weight carries over from your best set.** The best set is your hardest working or failure set.
  For assisted exercises, that's the set with the least assistance. Other exercises use the heaviest set.
  On a tie on weight, the one with more reps wins. If your best set was at 35 kg, you open on 35 kg.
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
that case the plan's reps are just the first rung of a ladder, so Forza keeps whatever the rule has
won for you and stops re-reading the plan. Changing the plan's starting reps then will not throw away
progress you have already made.

Why reps behave differently by default: the only way to change a rep target is to edit the plan. A rep
target changed in the middle of a workout is for that workout only: the "Update your routine?" sheet you
see when you finish lists structural changes (exercises, set counts, set types, warm-ups, rest,
supersets, order) and leaves weights and reps to progression. To change a routine's reps for good, edit
the routine.

## Progressive overload

In the routine editor and the edit exercise **Progression** sheet, choose **Adaptive**,
**Add weight**, **Reps then weight**, or **Off**. Adaptive is available for eligible exercises.
The other presets set manual rules for you (see [Routines.md](./Routines.md#progression-presets)).
**Advanced** in the routine editor and **Rules** in the sheet open the full rule editor.
Rules that no longer match a preset read as **Custom**.

The selected manual preset in the sheet offers chips for the weight step and, for Reps then weight,
the rep limit. **If you hit every target** starts with the numbers the next workout opens on, including
progression earned last time. Add weight and custom rules show three sessions ahead. Reps then weight
shows the ladder until the weight goes up, with the middle rungs left out when the ladder is long.
The sheet edits the exercise through the same draft as the Load sheet. **Done** closes it.
**Save** in the routine editor commits the routine draft.

**Rules only fire after a successful session**, and what counts as successful depends on the rule:

- A **weight rule** needs your **best set** logged at or above its target. The other sets do not have to
  make it. A heavier set that fell short holds the weight, even when a lighter one hit its reps.
- A **reps rule** needs **every set** logged, each at or above its target, because the reps climb on
  every set together.

Miss it and nothing moves; you repeat the same numbers next time.

**Rules run in order, and only one runs per session.** Forza takes the first rule that still has room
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

## Assisted exercises

Choose **Assisted** in the Load sheet for counterweight or band assistance. Enter how much help you
use as a positive number. With 20 kg of assistance, the app displays **BW -20 kg**. Zero assistance
displays as **BW**. Warm-up presets set reps only. You can enter an absolute assistance amount
for a warm-up.

Choose **Reduce assistance** to drop the configured step when your best set hits its rep target.
**Reps, then reduce assistance** builds reps first. Advanced load rules also reduce assistance.
A 2.5 kg step takes 20 kg to 17.5 kg. When less than one step remains, the load rule drops only the
remaining assistance and stops at **BW**. Assistance carries forward from a previous assisted
performance. Changing between assisted and another load type starts fresh for load.

## Adaptive training in a routine

Choose **Adaptive** in an eligible exercise’s Progression settings. External, bodyweight, and assisted
exercises qualify when they have at least one planned working or failure set and those sets all share
one full-rep target or range. You can also plan drop and myo sets with their own rep targets. Adaptive
ignores them. Each carries its own weight from the matching set of the same kind in the latest attempt
for that routine slot, or from the movement’s latest performance if the slot has no match.
Bodyweight loads read as **BW** at zero added weight and **BW +2.5 kg** when you add weight. Assisted
exercises store the amount of assistance you use. Progression reduces that amount toward **BW**, and a
deload increases it.

Tap a step chip under **Add** or **Drop**. Choose **Custom** to enter a different step. Pick an
effort goal with the **Reps in reserve** chips (**Off**, **0** through **4**). Starting load is optional.
If the last workout for the same routine has one matching exercise, its best set can supply a
suggestion. Tap **Use** to accept it or **Clear** to establish the load in the first workout. Apply typed
loads once you have entered the full number. To establish the load, log all planned working and failure
sets at the same weight. The Progression sheet previews the next target and three following sessions at
the rep ceiling and any selected effort goal. With an unknown external load, it shows **Start** and
relative increases. With unknown starting assistance, it shows **Start** and relative reductions
such as **−2.5 kg** and **−5 kg**. Once the assistance is known, the preview shows the actual
counterweight for each session and caps the reduction at **BW**.

A reps-in-reserve goal shows the RPE control for that exercise even if general RPE logging is off.
RPE 8 records two reps in reserve. Marking a working set as failure during the workout records zero
reserve once you log it. For a set already prescribed to failure, log how hard it actually felt.
Today keeps the assigned target visible when you lift a different load. A heavier override can become
the new target if you log all planned working and failure sets at the same heavier load and meet the
rep floor on each.
Hitting the rep ceiling and the effort goal can earn an increase from that heavier load. Lighter,
mixed-weight, or short overrides keep the assigned load. On an assisted lift, using less assistance is
the harder override. The same rep and effort requirements apply, and an earned reduction starts from
the lower assistance you actually used. Once you reach **BW**, Adaptive can keep that target while
you build reps. After a break of at least 21 days, the next
target holds the current load for one complete attempt before another increase.

Set your bar and plates in Settings → Bar and plates to check whether the next weight is loadable.
If the displayed setup already matches your gym, tap **Use these plates for adaptive training**.
After two full-size increases where the first complete attempt fell below the rep range, Adaptive can
try a smaller loadable increase near half the usual step. The next earned increase returns to the
usual size. Changing the starting load, effort goal, or planned working and failure sets starts a new
baseline. Editing only the increase or planned drop and myo sets keeps the existing baseline.

The workout summary shows the assignment, logged full reps, and the next target for that routine.
A reopened summary shows a next target while that workout is still the source of the prescription.
Exercise progress compares complete attempts in the same routine slot at the same load and rep
scheme. Tap either date to see its sets. After two complete attempts below the rep floor, select
**Deload to** the suggested load in Exercise progress or the workout summary. The deload starts a
new baseline. On an assisted lift, choose **Increase assistance to** the suggested load. For example,
after repeated misses at **BW -20 kg**, a deload to **BW -22.5 kg** gives you more help. If the routine
has an open draft, save it to use the new load. Exercise progress also offers **Edit starting load**
(or **Edit starting assistance**) and **Not now**.

In the Progress tab, **Training review** opens automatically when a lift needs a recovery check.
If you collapse it, the review button shows the number of lifts that need attention.
