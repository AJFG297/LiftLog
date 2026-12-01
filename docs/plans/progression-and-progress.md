# Progression and progress

**Proposed.** LiftLog should open every planned lift at a target you can explain, then show what your
logged work earned. Start with one complete loop for externally loaded straight sets in a saved routine.

## Engine decision

Use an on-device, deterministic evaluator. Given a prescribed workout target and the relevant
finished attempts, it returns the next prescription and the evidence for its decision. Use an
all-sets rep milestone for the **Rep range** preset. Give the evaluator a policy for the
prescription at hand so a future designated top set can qualify under its own rule. The policy
comes from the saved plan. A fitted estimate of strength belongs in progress and review until it
proves that it can produce better workout targets.

The default needs three things lifters already log: which sets they completed, their full reps, and
the load. It gives immediate credit for a ceiling hit. Waiting for the last set to qualify can
make progress at the same load look slow. Show the reps the lifter gained and the set still
below the ceiling. For a program with an explicit reps-in-reserve goal, a future effort-aware
policy can make the original goal part of the decision.

### What the alternatives do

We replayed three representative policies on the same straight-set examples. Each assumes
three working sets of 8–12 reps at 60 kg and a 2.5 kg increment. RIR means reps in reserve.

| Logged work                                             | All-sets milestone | Effort-aware example       | Rolling estimate example |
| ------------------------------------------------------- | ------------------ | -------------------------- | ------------------------ |
| First 12/12/12, effort absent                           | Increase           | Hold for effort data       | Hold for more history    |
| 10/10/10, all at 3 RIR                                  | Hold               | Increase                   | Hold for more history    |
| 12/12/12, last set at 0 RIR                             | Increase           | Hold for the effort target | Hold for more history    |
| Latest 12/12/11, two earlier 12/12/12s at the same load | Hold               | Hold for effort data       | Increase                 |

The effort example requires every set to reach the rep floor at 2 or more RIR. The rolling
example uses the median of three comparable attempts to estimate reps at the next load from
each attempt's weakest set. Those choices illustrate where the policies disagree. Estimates
of RIR vary with the exercise and proximity to failure. A small trial of RPE-based loading
supports testing an effort policy for people who choose to use it. It does not answer which
rule works best with LiftLog's optional effort logs. [Remmert et al.](https://journals.sagepub.com/doi/10.1177/00315125231169868)
[Helms et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC5877330/)

All three independently written GPT-6.2 Sol candidates chose the milestone. Each passed all
18 shared contract cases, including slot and revision isolation, partial logging, historical
correction, a lighter scheduled workout, and repeatability. Use the first candidate as the
reference because it also rejects ambiguous duplicate planned set evidence. The second's
equipment cap belongs in the production contract. The third's repeated-miss signal belongs
in a later opt-in review experiment. Keep reason codes and evidence structured in production
so the workout and progress screens can localize the same decision.

## The workout loop

You set up bench press with three working sets of 8–12 reps and a 2.5 kg step. The routine editor uses
the existing **Progression** row. If you have logged the same routine before, LiftLog can suggest a
starting load for you to confirm. Otherwise you enter it once.

| Where                        | What you see                                                                                                                            |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Live workout                 | **Today · 60 kg × 8–12, 3 sets.** Last time you hit 12, 11, and 10 reps. The set table keeps the existing one-tap logging path.         |
| Workout summary              | You logged 12, 12, and 11. **2 more reps at 60 kg. Next Push day · Repeat 60 kg.**                                                      |
| Exercise progress            | **Push day · 33 → 35 reps at 60 kg.** The comparison opens the two workouts. **Next time** shows the named routine and its next target. |
| After you log 12, 12, and 12 | **Next Push day · 62.5 kg × 8–12. All 3 sets hit 12.** The next Push workout opens at that target.                                      |

The summary can show each slot's own next target. The exercise page opens on the next scheduled
routine that includes that movement and names it. Both give the same answer when they refer to the
same slot. If the plan changes later, the next preview reflects the current plan. The logged workout
continues to show the target it opened with and what you lifted.

Putting the explanation on Today, the summary, and the exercise page costs a line of space in each
place. It saves a trip to the rule editor and gives you a reason to trust the number before you lift it.
Tapping through for the set breakdown stays optional.

## What earns an increase

For the opt-in **Rep range** preset, keep the assigned load until every planned working set is logged
at that load with at least the top of the range in full reps. Then add one configured load step for
the next occurrence and keep the rep range. A complete workout inside the range is a valid workout
even while the load holds. A missing set, an extra set, a partial rep, or a working set at a different
load cannot fill a missing requirement. Warm-ups, drop sets, and myo-reps stay outside the check.

- Ordinary load edits in the workout apply today. **Change starting load** is a separate routine edit
  for a lasting change. It starts a fresh progression baseline. Today keeps the assigned target
  visible and the set rows show your edits.
- A workout with zero logged working sets leaves the prior decision available. If you log some of the
  planned sets, the next workout holds the assigned target and can say **2 of 3 sets logged**.
- If all sets are logged but one is below the range ceiling, the next workout holds and reports the
  count at the ceiling. If you changed load during the workout, it holds with **Different load today**.
- The step uses the equipment's load convention and a unit saved with the setting. The display unit
  can change without changing the load or its step. Compare the canonical loads at the equipment's
  saved precision. The user can edit the step when the next load is unavailable on their equipment.

Waiting for all planned straight sets means fewer jumps after a single good set. A top-set program
needs a different rule because its back-offs have a different job. Existing presets, custom rules,
unplanned exercise entry, and other exercise types continue through their current paths while the
first version is limited to this preset. An explicit top-set rule is a later extension.

Both reps and load are defensible ways to progress. A randomized eight-week trial in trained
lifters found both approaches viable. Requiring every straight set to hit the ceiling is a product
choice about when to raise the app's suggestion. [Plotkin et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC9528903/)

## Compare the work you actually did

- **Same routine slot and load.** Compare total full reps across the same number of planned sets
  with the same rep range. Require both attempts to have all those sets logged at the assigned load.
  Show the latest older qualifying workout at that load and its date. A lighter day can have its own
  comparison even when you trained the same movement on a heavy day in between.
- **All workouts for the movement.** Keep movement-wide history and records by stable exercise ID.
  Keep the existing estimated 1RM chart available with the set behind each point. A change in the
  estimate can follow from a different rep scheme or effort. Put the direct comparison first when
  the data supports one. [Nuzzo et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC10933212/)
- **First workout or changed plan.** Show the logged sets and the next target. Start a new comparison
  when there is another qualifying workout in the same slot with the same prescription and load.
  Keep historical performances accessible through the exercise page.

After the first version, extend direct comparisons to rep and load bests across the movement. Give
no-load movements a reps view and keep weighted or assisted bodyweight work in its own comparable
contexts. Add explicit top-set and back-off targets before supporting program blocks with scheduled
lighter weeks. Those weeks can carry their own targets and keep their place in the workout record.
Investigate repeated misses with a dismissible review prompt on the exercise page. Show the recent
attempts and offer an editable load or rep target. Test whether people keep the change before
considering automatic adjustments.

## How LiftLog can implement it

**Identity.** Keep the existing movement key for records and charts. Add a stable slot ID to each
opted-in routine exercise occurrence. Scope its progression history to the routine ID and slot ID.
Renaming or reordering preserves the ID. A copy or exercise replacement gets a fresh ID. Repeated
occurrences get distinct IDs. A meaningful change to the starting load, rep range, planned working
set count, or rule begins a new baseline for that slot. Legacy workouts can suggest an initial load
when a matching routine and occurrence are unambiguous. A user confirms the suggestion before it
affects the new baseline.

**What gets stored.** Save the assigned prescription with the workout exercise when it opens. It
includes the slot and baseline IDs, the assigned load and rep range, and which working sets were
planned at that point. Save the opening reason and its evidence with the assignment so it survives a
restart. A set added mid-workout has no planned-set identity. Deleting or retyping a planned set
leaves its requirement unfulfilled. Swapping the movement ends that slot's attempt for the workout.
Keep logged sets in the existing workout rows. Index finished exercises for the slot and baseline
lookup through `WorkoutRepository`. Use optional fields for old rows and backups. Preserve IDs and
prescriptions in the fork's backup round-trip and handle missing fields on restore. Regenerate any
affected schemas from their models.

**What gets computed.** Extend the planned-workout path around `nextSessionExercises` and
`nextRecordedExercise` to resolve an assigned prescription and an explicit decision together.
Model the decision as a tagged union such as starting, holding, or increasing. Include the source
workout and the qualifying set counts when available. Pass the same result to session creation,
`nextTimeOf`, and the summary. Today reads the open workout's saved prescription and the Previous
column uses the same slot's prior attempt. The decision supplies the reason directly. Today
currently infers that reason from a change in the displayed top set.

An increase must resolve to a higher load the configured equipment can represent. Hold with a
specific reason if the configured increment exceeds the equipment's limit or cannot be loaded.
A step change alone keeps the same baseline. The next unopened workout can reconsider the latest
attempt with the updated increment. Changes to the starting target or what earns a step begin a new
baseline. When scheduled lighter workouts arrive, resolve the scheduled prescription before asking
the normal progression policy for a target. Save the lighter assignment and keep it out of the
normal track.

**What happens after edits.** The next unopened workout evaluates the latest finished attempt on the
same slot and baseline with at least one logged planned working set. Order attempts by workout
time with a stable tie break so importing an older workout cannot make it the latest. A partial
attempt at the assigned load holds that assignment, even if an older workout earned the increase
to it. An edited or deleted source can change the unopened target. A workout already open keeps its
assigned target through restarts and edits to earlier workouts. Keep the next decision derived
from committed history so previewing it twice, retrying a finish, or restoring the same backup
leaves the same answer. Reuse the finished-history invalidation path for progress views.

**Where AI helps.** Let the existing routine planner draft the rep range and a load step from a
pasted plan. If someone asks why a lift is stuck, an optional explanation can cite the exact sets
and draft a change in the routine editor. The same editor supports manual changes. The workout
decision runs locally and uses the recorded rule, prescription, and sets.

## Delivery and acceptance

1. **Prove the decision.** Test the current and proposed setup on the same fixtures. Cover heavy and
   light days, several misses at the same weight, a one-off heavier set, missing sets, added sets,
   and mixed units. The new preset issues one increase only after every assigned set qualifies.
2. **Prove the saved workout.** Connect routine start and the exercise preview. Reopen an active
   workout, rename and reorder duplicate movements, edit and delete finished workouts, and restore
   old and new backups. The unopened target updates from committed data. The open target survives.
   Use repository fixtures to verify the slot lookup without loading full history at startup.
3. **Prove the loop.** Enable the preset from a saved routine on Android. Log 33, then 35, then 36
   total reps at 60 kg across three sessions using the example above. Verify Today, the summary, the
   exercise page, and the next routine start. No extra confirmation is required during set logging.
   Compare how often lifters override a suggested load with the old and new rules in the same
   scripted workouts. Verify that an intentional override takes the same number of steps.
4. **Test alternatives with lifters.** First replay opted-in histories as they were known before
   each workout. Inspect where the effort and estimate policies disagree with the milestone,
   how often effort is missing, and how frequently each policy can make a recommendation.
   Then compare promising candidates prospectively with the same logging flow. Measure load
   overrides, planned sets completed at the assigned load and rep floor, completed increases,
   and extra input. Examine outcomes per lifter and compare equipment and rep ranges. Lower
   loads alone could improve completion while removing progression opportunities. A historical
   replay can identify disagreements. A prospective test is needed to evaluate outcomes at
   loads people did not actually lift.

The first phase uses two cases already replayed against the production `nextTimeOf` resolver. The
alternative results below come from a small policy sketch. The app does not implement those policies
yet.

| Scenario                                                        | Current  | Routine slot with the current best-set check | Routine slot with an all-sets check |
| --------------------------------------------------------------- | -------- | -------------------------------------------- | ----------------------------------- |
| Heavy day after 100 kg × 5/5/5, then light day at 75 kg × 8/8/8 | 77.5 kg  | 102.5 kg                                     | 102.5 kg                            |
| Heavy day after 100 kg × 5/4/3 against three sets of 5          | 102.5 kg | 102.5 kg                                     | 100 kg                              |

The current paths are documented in [Progression](../Progression.md), [Progress](../Progress.md),
and [Storage](../Storage.md).
