# The `.liftlogplan` format

A `.liftlogplan` file is a single JSON object. `ProgramBlueprint.json` in this directory is the authoritative JSON Schema; this page explains it.

## Rules that catch everyone

Read these first. They are the reason most generated plans fail to import.

1. **Check the schema’s required fields.** Include `notes` and `link` even when empty. Use `""`. Leave `exerciseId` and session `id` out when creating a plan. The app links exercises by name and assigns routine IDs on import.
2. **`"version": 3`** goes on the root object, and **`"version": 12`** on every session. These are not the plan's own version number; they are the format's, and they differ from each other. Leave `id` off a session. The app assigns one on import, and that is what keeps a routine's history when it is renamed.
3. **Weights and steps are strings, not numbers.** `"step": "2.5"`, never `"step": 2.5`. Rep counts (`min`, `max`) are the exception: those are plain integers.
4. **Rests and times are ISO-8601 durations.** `"PT3M"` is three minutes, `"PT90S"` is ninety seconds, `"PT1M30S"` also works. A bare `"90"` or `90` is invalid.
5. **A weighted exercise has no set count.** One entry in `plannedSets` _is_ one set, so three sets of five means three identical entries. Cardio exercises use `sets`, an array, one entry per interval.
6. **`type` values are case-sensitive**, and the casing is not consistent across the format. Exercise types use PascalCase (`"WeightedExerciseBlueprint"`); everything else - cardio targets, progression scopes, resistance - is lowercase or camelCase (`"time"`, `"allSets"`, `"bodyweight"`, `"allSetsMetTarget"`). Copy them exactly as written below.

## Root

```json
{
  "version": 3,
  "name": "Push Pull Legs",
  "lastEdited": "2026-07-12",
  "sessions": [ ... ]
}
```

| Field        | Type   | Notes                                    |
| ------------ | ------ | ---------------------------------------- |
| `version`    | number | Always `3`.                              |
| `name`       | string | The plan name, as it appears in the app. |
| `lastEdited` | string | Date as `YYYY-MM-DD`. Use today's date.  |
| `sessions`   | array  | One per training day.                    |

## Session

```json
{
  "version": 12,
  "name": "Push",
  "notes": "Chest, shoulders and triceps.",
  "exercises": [ ... ]
}
```

| Field       | Type   | Notes                                              |
| ----------- | ------ | -------------------------------------------------- |
| `version`   | number | Always `11`. Not `3` - a session versions on its own. |
| `name`      | string | e.g. `"Push"`, `"Upper A"`, `"Leg Day"`.           |
| `notes`     | string | `""` if there's nothing to say.                    |
| `exercises` | array  | Weighted and cardio exercises can be mixed freely. |
| `color`     | string | Optional: `vermilion`, `green`, `blue`, `ochre`, `purple` or `stone`. Leave it out to let the app pick by the session's place. |
| `id`        | string | Optional. Leave it out: the app assigns one on import. |

## Weighted exercise

```json
{
  "type": "WeightedExerciseBlueprint",
  "name": "Barbell Bench Press",
  "plannedSets": [
    { "reps": { "min": 5, "max": 5 }, "kind": "working" },
    { "reps": { "min": 5, "max": 5 }, "kind": "working" },
    { "reps": { "min": 5, "max": 5 }, "kind": "working" }
  ],
  "restBetweenSets": { "minRest": "PT3M", "maxRest": "PT3M", "failureRest": "PT5M" },
  "supersetWithNext": false,
  "notes": "",
  "link": "",
  "resistance": "external",
  "progression": [
    {
      "axis": "load",
      "step": "2.5",
      "scope": { "type": "allSets" },
      "trigger": "allSetsMetTarget"
    }
  ],
  "warmupSets": []
}
```

| Field              | Type    | Notes                                                                                                                   |
| ------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------- |
| `type`             | string  | Exactly `"WeightedExerciseBlueprint"`.                                                                                  |
| `name`             | string  | The exercise name.                                                                                                      |
| `plannedSets`      | array   | One entry per set. See below.                                                                                           |
| `restBetweenSets`  | object  | See below.                                                                                                              |
| `supersetWithNext` | boolean | See supersets below.                                                                                                    |
| `notes`            | string  | Cues or instructions. `""` if none.                                                                                     |
| `link`             | string  | A URL explaining the movement. **Leave as `""` unless the user gave you a specific link** - do not invent or guess URLs. |
| `resistance`       | string  | Where the load comes from. See below.                                                                                   |
| `progression`      | array   | Automatic progression rules, possibly empty. See below.                                                                 |
| `warmupSets`       | array   | Warm-up sets done before the working sets, possibly empty. See below.                                                   |

### Adaptive training

When the lifter asks for adaptive progression, use it for an externally loaded exercise with straight sets at the same rep target. Use the lifter’s starting load and equipment increment. Both weights use a unit and a decimal string. Each exercise gets its own slot and baseline IDs. The app assigns fresh IDs to independently imported routines. An empty `progression` array leaves adaptive training in charge of the target.

For three sets of 8–12 reps starting at 60 kg with a 2.5 kg increase, set the three entries in `plannedSets` to the range and add this property to the weighted exercise.

```json
{
  "adaptiveProgression": {
    "slotId": "bench-heavy",
    "baselineId": "bench-heavy-start",
    "startingWeight": { "unit": "kilograms", "value": "60" },
    "increment": { "unit": "kilograms", "value": "2.5" }
  }
}
```

Set `targetRir` to a number from 0 to 4 when the lifter specifies an effort goal. Omit it to progress on logged reps and load alone.

### Planned sets

`plannedSets` is the whole set/rep scheme: one entry per set, each carrying that set's rep target.
Three sets of five is three identical entries. Reps are always a band, and `min === max` is a point
target:

```json
"plannedSets": [
  { "reps": { "min": 8, "max": 12 }, "kind": "working" },
  { "reps": { "min": 8, "max": 12 }, "kind": "working" },
  { "reps": { "min": 8, "max": 12 }, "kind": "working" }
]
```

Sets do not have to match each other - this is how you write a ramp or a back-off set:

```json
"plannedSets": [
  { "reps": { "min": 5, "max": 5 }, "kind": "working" },
  { "reps": { "min": 5, "max": 5 }, "kind": "working" },
  { "reps": { "min": 8, "max": 10 }, "kind": "working" }
]
```

A rep range only counts as a success at the **top** of the range, so `8-12` with a weight rule is
double progression: the weight goes up once every set hits 12.

Every planned set has a `kind`, which says what the set is for:

| Kind        | Use for                                                   | Counts towards                                            |
| ----------- | --------------------------------------------------------- | --------------------------------------------------------- |
| `"working"` | A plain set. Almost every set is one.                     | Volume, records and progression; its numbers carry over.  |
| `"failure"` | A set taken to failure.                                   | The same as `"working"`.                                  |
| `"drop"`    | A drop set: the weight comes down and you keep going.     | Volume only. Never a record, never gates progression.     |
| `"myo"`     | A myo-rep set: short rests between mini-sets.             | Volume only, like `"drop"`.                               |

A drop or myo set never holds progression back, and each session starts it at no weight rather than on
last session's. Warm-ups are not a kind: they go in `warmupSets`.

```json
"plannedSets": [
  { "reps": { "min": 12, "max": 12 }, "kind": "working" },
  { "reps": { "min": 12, "max": 12 }, "kind": "working" },
  { "reps": { "min": 15, "max": 15 }, "kind": "drop" }
]
```

### Warm-up sets

`warmupSets` are done before the working sets and never count: they don't affect progression, records
or stats, and adding or removing one keeps the lifter's progress. Use `[]` unless the user asks for
warm-ups, or the plan is for heavy compound lifts where a ramp is normal. Each entry has fixed `reps`
(a plain integer) and a `load`:

```json
"warmupSets": [
  { "load": { "type": "absolute", "weight": { "unit": "kilograms", "value": "20" } }, "reps": 8 },
  { "load": { "type": "percent", "percent": 50 }, "reps": 5 },
  { "load": { "type": "percent", "percent": 70 }, "reps": 3 }
]
```

- `{ "type": "percent", "percent": 50 }` is a share of the session's heaviest working set, out of 100.
  The app rounds it to the exercise's load step. Only for `"external"` resistance.
- `{ "type": "absolute", "weight": { "unit": "kilograms", "value": "20" } }` is a fixed weight, such as
  an empty bar. This is the one weight in a plan that carries a unit (`"kilograms"` or `"pounds"`), and
  the app converts it to the lifter's unit. For `"bodyweight"` resistance it is the added weight. For `"assisted"` resistance it is the assistance amount.
- Leave `load` out for `"none"` resistance, where a warm-up is reps only.

### Resistance

Where the load on the movement comes from. One of:

| Value          | Use for                              | Effect                                                                                   |
| -------------- | ------------------------------------ | ---------------------------------------------------------------------------------------- |
| `"external"`   | Barbells, dumbbells, machines.       | The default. The weight logged is the weight lifted.                                     |
| `"bodyweight"` | Pull ups, dips, push ups.            | The weight logged is what is _added_ to the lifter (belt weight, or negative for assistance). |
| `"assisted"`   | Assisted pull-ups and dips.          | The weight logged is non-negative assistance. Zero means unassisted bodyweight.               |
| `"none"`       | Crunches, planks, air squats.        | No weight at all. The app hides weight while logging and in stats; reps are the whole story. |

Use `"none"` whenever added weight is not part of the exercise - it is better than `"external"` with a
weight of zero, which pollutes the stats with a zero-weight line.

### Rest

All three are required ISO-8601 durations. Forza has one rest and an optional different rest after a failed set.

| Field         | Meaning                                                                                       |
| ------------- | --------------------------------------------------------------------------------------------- |
| `minRest`     | The rest between sets.                                                                        |
| `maxRest`     | No longer used. Write it equal to `minRest`.                                                  |
| `failureRest` | Rest after a set where they missed the target reps. Equal to `minRest` for the same rest. |

Pick rests from the effort of the lift: heavy compounds 3–5 minutes, accessories 60–90 seconds.

### Supersets

There is no superset group. `"supersetWithNext": true` means "do this exercise back to back with the **next one in the array**, with no rest between them". To superset A with B, set it on A and leave it `false` on B. For a three-exercise circuit, set it `true` on the first two.

### Progression

`progression` is an **ordered list of rules**. After a session where every set hit its target, the app
takes the **first rule that still has room to move** and applies only that one. An empty list - `[]` -
means the exercise never moves on its own; use it for bodyweight work you are not loading, or when the
user doesn't want automatic progression.

The usual rule, and the one most exercises want:

```json
{
  "axis": "load",
  "step": "2.5",
  "scope": { "type": "allSets" },
  "trigger": "allSetsMetTarget"
}
```

| Field       | Type   | Notes                                                                                                                         |
| ----------- | ------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `axis`      | string | `"load"` (weight) or `"reps"`.                                                                                                |
| `step`      | string | How much to add, as a decimal **string**. Unitless: `"2.5"` is a pair of small plates in a kilo gym and in a pound gym alike. |
| `scope`     | object | `{ "type": "allSets" }`, or `{ "type": "lowestSets", "pick": "first" \| "middle" \| "last" \| "all" }`.                        |
| `trigger`   | string | Always `"allSetsMetTarget"` - the only trigger there is.                                                                      |
| `ceiling`   | string | _Optional, reps only._ The rule stops once reps reach this, and the next rule takes over.                                     |
| `onCeiling` | string | _Optional, reps only._ `"reset"` drops the reps back to what the plan asks once a later rule takes over.                      |

`step` is unitless - it is plate increments, not a weight. Use `"2.5"` for most lifts and `"5"` for
squats and deadlifts if the user lifts in kilos; `"5"` and `"10"` if they lift in pounds.

`"lowestSets"` raises only the lowest sets, for lifts where a jump across the board is too much
(lateral raises, most shoulder and arm isolation). "Lowest" is judged on the rule's own axis, so a reps
rule picks the smallest rep target, not the lightest set.

**Ordering matters.** A rule with no `ceiling` never runs out of room, so nothing after it can ever
run - and only reps rules take a ceiling. That means a load rule always goes **last**. A list of two,
reps then load, is a rep ladder:

```json
"plannedSets": [
  { "reps": { "min": 6, "max": 6 }, "kind": "working" },
  { "reps": { "min": 6, "max": 6 }, "kind": "working" },
  { "reps": { "min": 6, "max": 6 }, "kind": "working" }
],
"progression": [
  {
    "axis": "reps",
    "step": "1",
    "scope": { "type": "allSets" },
    "ceiling": "8",
    "onCeiling": "reset",
    "trigger": "allSetsMetTarget"
  },
  {
    "axis": "load",
    "step": "2.5",
    "scope": { "type": "allSets" },
    "trigger": "allSetsMetTarget"
  }
]
```

Six reps climb one at a time to eight, then the weight goes up and the reps drop back to six.

Don't do this _and_ write a rep range - a reps rule whose ceiling is the top of the exercise's own rep
range can never move, and does nothing at all. Pick one: a range with a load rule, or a point target
with a reps rule ahead of the load rule.

An exercise with `"resistance": "none"` has nothing to load, so reps are the only axis worth giving it
a rule on.

## Cardio exercise

```json
{
  "type": "CardioExerciseBlueprint",
  "name": "Steady Run",
  "notes": "",
  "link": "",
  "sets": [
    {
      "target": { "type": "distance", "value": { "value": "5", "unit": "kilometre" } },
      "trackDuration": true,
      "trackDistance": true,
      "trackResistance": false,
      "trackIncline": false,
      "trackWeight": false,
      "trackSteps": false
    }
  ]
}
```

`sets` is an **array** here - one object per interval or round. There is no resistance or progression on cardio.

Every set needs a `target` plus all six `track*` booleans, which control the fields the app shows while logging. A set may also carry the same `restBetweenSets` object a weighted exercise takes; leave it out for steady-state work, where there is nothing to rest between. Turn on the ones that make sense for the movement (a bike: duration + resistance; a treadmill run: duration, distance, incline) and leave the rest `false`.

A target is one of:

```json
{ "type": "time", "value": "PT20M" }
{ "type": "distance", "value": { "value": "5", "unit": "kilometre" } }
```

Note the lowercase `type`. `unit` must be one of `"metre"`, `"yard"`, `"mile"`, `"kilometre"`, and `value.value` is a decimal **string**.

## Validate before you hand it over

```bash
node scripts/validate-plan.mjs "My Plan.liftlogplan"
```

No install, no network. It lists every problem with the path to the field, e.g.:

```
  plan/sessions/0/exercises/0/restBetweenSets/minRest must match format "duration"
  plan/sessions/1/exercises/0/progression/0/step must be string
```
