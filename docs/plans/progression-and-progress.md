# Why LiftLog progresses each routine exercise separately

Suppose you bench press on Monday and Friday. On Monday you train heavy. On Friday you use a lighter load for more reps. To choose next Monday’s weight, LiftLog needs to know how the last **heavy** bench session went. The exercise name alone cannot tell it that.

Adaptive training follows one exercise in one saved routine. You choose the starting load, the rep target, and the size of the increase. LiftLog keeps the assignment with the workout. The reps and weights you enter record what you actually did. The assignment tells you what to lift next. Your logged sets show how much progress you made.

## A gain can come before a weight increase

Take three working sets of 8–12 reps at 60 kg, with a 2.5 kg step. The example assumes you have the plates to make that step and have set no effort target.

| Workout | Full reps at 60 kg | What the workout earns |
| --- | --- | --- |
| First | 12, 11, 10 | 33 reps. Repeat 60 kg. |
| Second | 12, 12, 11 | Two more reps at the same load. Repeat 60 kg. |
| Third | 12, 12, 12 | All three sets reach 12. Open the next session at 62.5 kg. |

A rule based on the strongest set would increase the load after the first workout. That rule suits some programs. This routine prescribes three sets, so the last two sets also carry information about whether you can sustain the load. A single missing log leaves the answer uncertain. The next session repeats the assignment.

The workout keeps its opening target even if you type a different weight. Later, correcting a completed set can change a future recommendation. It cannot change the prescription in a workout you already opened. The SQLite replay exercises both cases. [Workout replay](../../app/src/services/adaptive-workout-loop.spec.ts)

## Two people can earn different recommendations

Suppose two lifters complete 12, 12, and 12 at the same weight. One wants to finish each set with two reps in reserve. The other only wants to reach the rep target. The first lifter records that the last set took everything. They repeat the load because the last set missed their effort goal. The second lifter earns the next step from the reps alone. A blank effort field supplies no evidence about effort.

Past increases matter too. Suppose someone usually adds 5 kg. After each of their last two increases, they fell below eight reps in the first workout they logged in full at the new weight. When they next earn an increase, LiftLog can offer 2.5 kg if their configured plates support it. An incomplete workout leaves the outcome open. Spending weeks building reps still lets those two jumps inform the decision. Once they attempt the smaller jump, the next earned increase goes back to 5 kg. The two-jump threshold is a coaching choice that a trial with lifters could test. [Decision and regression cases](../../app/src/models/session-models/adaptive-progression.spec.ts)

## A training change needs more evidence than a load change

A missed final set can follow a short rest, a hard previous exercise, or a difficult day. Reps alone cannot tell LiftLog which happened. The training review checks whether earlier sets reached the rep floor and the final set fell short on two comparable workouts. It shows those sets and asks how recovery felt. Someone who needed more recovery can preview a one-set reduction in the routine editor. Saving the routine is a separate choice. [Training review](../Progress.md)

RP and MacroFactor make different tradeoffs. RP adjusts set counts using feedback about pump, soreness, and workload. MacroFactor uses logged performance, rep ranges, and reps in reserve to recommend loads and reps. In LiftLog, ordinary logging covers the usual case. The recovery question appears where its answer can change an actual recommendation. [RP’s progression rules](https://help.rpstrength.com/hc/en-us/articles/43864744488599-Hypertrophy-App-Progressions) · [MacroFactor’s Smart Progression](https://help.macrofactorapp.com/en/articles/305-understanding-and-using-smart-progressions)

## What the tests can establish

In a ten-week trial, 37 new lifters trained one leg by increasing reps and the other by increasing load. Some gained more muscle with reps, others with load, and others had similar results. That is a reason to track each person's experience. It does not tell us which app rule will work best for their next workout. [Scarpelli and colleagues](https://pubmed.ncbi.nlm.nih.gov/40500534/)

The tests can prove which logs qualify, which weight LiftLog recommends, and whether a saved workout survives reload. They can also catch a rule that leaks Friday’s light sets into Monday’s heavy prescription. [Adaptive training setup and behavior](../Progression.md)

Finding which policy produces better training outcomes takes a comparison with lifters over time. One useful outcome is how often people finish the planned sets inside the range after an increase. Pair that with how often they earn an increase, override a target, or have to enter extra data. A system that always holds the load could look excellent on completion alone.
