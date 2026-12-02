import type { LocalDateJSON, DurationJSON, BigNumberJSON } from '@/models/storage/versions/libs';
import type { WeightJSON } from '@/models/storage/versions/libs/weight';

export interface ProgramBlueprintJSON {
  version: 3;
  /**
   * Name of the workout program; typically matches the plan name.
   */
  name: string;
  sessions: SessionBlueprintJSON[];
  lastEdited: LocalDateJSON;
}

export interface SessionBlueprintJSON {
  version: 12;
  name: string;
  /**
   * Stable id of this routine. Everything the app saves has one. Leave it out of a hand-written plan:
   * the app assigns one on import. Workouts logged before routines had ids are linked by name until
   * that assignment can stamp them.
   */
  id?: string | undefined;
  exercises: ExerciseBlueprintJSON[];
  notes: string;
  /**
   * The routine's colour: one of vermilion, green, blue, ochre, purple or stone. Leave it out and the
   * routine takes a colour from its place in the program. A name the app doesn't know is ignored.
   */
  color?: string | undefined;
}

/**
 * @discriminator type
 */
export type ExerciseBlueprintJSON = WeightedExerciseBlueprintJSON | CardioExerciseBlueprintJSON;

export type DistanceUnitJSON = 'metre' | 'yard' | 'mile' | 'kilometre';

export type TimeCardioTargetJSON = {
  type: 'time';
  value: DurationJSON;
};

export type DistanceCardioTargetJSON = {
  type: 'distance';
  value: DistanceJSON;
};

export type DistanceJSON = {
  value: BigNumberJSON;
  unit: DistanceUnitJSON;
};

/**
 * @discriminator type
 */
export type CardioTargetJSON = TimeCardioTargetJSON | DistanceCardioTargetJSON;

export interface CardioExerciseSetBlueprintJSON {
  target: CardioTargetJSON;
  trackDuration: boolean;
  trackDistance: boolean;
  trackResistance: boolean;
  trackIncline: boolean;
  trackWeight: boolean;
  trackSteps: boolean;
  /** Absent when the set has no rest - steady-state cardio does not need one. */
  restBetweenSets?: RestJSON | undefined;
}

export interface CardioExerciseBlueprintJSON {
  type: 'CardioExerciseBlueprint';
  name: string;
  /**
   * The exercise this is: an id in the exercise list - a built-in's English catalog name, or a user
   * exercise's uuid. Everything the app writes has one. Leave it out when authoring a plan by hand:
   * the app links the exercise by `name` on import, to one of the user's own exercises or a built-in,
   * and only makes a new exercise when nothing matches. An id the importing device doesn't know is
   * treated the same way.
   */
  exerciseId?: string | undefined;
  sets: CardioExerciseSetBlueprintJSON[];
  notes: string;
  link: string;
}

export interface AdaptiveProgressionJSON {
  slotId: string;
  baselineId: string;
  startingWeight?: WeightJSON | undefined;
  increment: WeightJSON;
  /** @minimum 0
   * @maximum 4 */
  targetRir?: number | undefined;
}

export interface WeightedExerciseBlueprintJSON {
  adaptiveProgression?: AdaptiveProgressionJSON | undefined;
  type: 'WeightedExerciseBlueprint';
  name: string;
  /**
   * The exercise this is: an id in the exercise list - a built-in's English catalog name, or a user
   * exercise's uuid. Everything the app writes has one. Leave it out when authoring a plan by hand:
   * the app links the exercise by `name` on import, to one of the user's own exercises or a built-in,
   * and only makes a new exercise when nothing matches. An id the importing device doesn't know is
   * treated the same way.
   */
  exerciseId?: string | undefined;
  /** What the plan asks for, one entry per set. */
  plannedSets: PlannedSetJSON[];
  restBetweenSets: RestJSON;
  /**
   * When true, this exercise is performed back-to-back with the following one
   * (a superset), with no rest in between.
   */
  supersetWithNext: boolean;
  notes: string;
  /**
   * A url to some explanation of how to do this.
   * We should not fill this unless the user has explicitly given us a link to fill
   */
  link: string;
  /** Ordered; the first rule that can still move, moves. Empty means no automatic progression. */
  progression: ProgressionRuleJSON[];
  /**
   * Where this movement's load comes from: the whole stored weight (`external`), what is added on
   * top of the lifter (`bodyweight`), or nothing at all (`none`, e.g. crunches).
   */
  resistance: ResistanceJSON;
  /**
   * Sets done before the working sets that never count toward progression, records or stats. Kept
   * apart from `plannedSets` so everything reading working sets leaves them out without a filter.
   */
  warmupSets: PlannedWarmupSetJSON[];
}

/** What the plan asks for on one warm-up set. */
export interface PlannedWarmupSetJSON {
  /**
   * Absent for an exercise with no resistance, where a warm-up is reps only. Bodyweight and assisted
   * exercises take an absolute load.
   */
  load?: WarmupLoadJSON | undefined;
  /**
   * @asType integer
   */
  reps: number;
}

/**
 * @discriminator type
 */
export type WarmupLoadJSON = PercentWarmupLoadJSON | AbsoluteWarmupLoadJSON;

/** A share of the session's heaviest working set, rounded to the exercise's weight increment. */
export interface PercentWarmupLoadJSON {
  type: 'percent';
  /** Out of 100, so `50` is half the working weight. */
  percent: number;
}

/**
 * A fixed weight, such as an empty bar. The one place a blueprint carries a unit: it is a real load,
 * not a plate increment, so it is converted into whatever unit the session is in.
 */
export interface AbsoluteWarmupLoadJSON {
  type: 'absolute';
  weight: WeightJSON;
}

export type ResistanceJSON = 'none' | 'external' | 'bodyweight' | 'assisted';

/** What the plan asks for on one set. */
export interface PlannedSetJSON {
  reps: RepsTargetJSON;
  kind: PlannedSetKindJSON;
}

/**
 * What a planned set is for. `working` is a plain set; `failure` is taken to failure and counts like a
 * working set; `drop` and `myo` add volume but never set a record, gate progression or carry their
 * numbers into the next session. Warm-ups are planned in `warmupSets`, not here.
 */
export type PlannedSetKindJSON = 'working' | 'drop' | 'myo' | 'failure';

/** Always a band; `min === max` is a point target. */
export interface RepsTargetJSON {
  /**
   * @asType integer
   */
  min: number;
  /**
   * @asType integer
   */
  max: number;
}

/**
 * The rest between sets. The app has one rest and an optional different rest after a failed set (plan
 * decision D5), but keeps writing the three fields older versions read, so plans, shared items and feed
 * events stay readable by them. Reading turns an old triple into the new rest (see `Rest.fromJSON`).
 */
export interface RestJSON {
  /** The rest. */
  minRest: DurationJSON;
  /** No longer used: written equal to `minRest`, ignored on read. */
  maxRest: DurationJSON;
  /**
   * Rest taken after a set where the user failed to hit their target reps. Equal to `minRest` means the
   * same rest as any other set.
   */
  failureRest: DurationJSON;
}

/** Which number a rule moves. */
export type ProgressionAxisJSON = 'reps' | 'load';

export interface AllSetsScopeJSON {
  readonly type: 'allSets';
}

/** Ranks by the rule's own axis, so a reps rule picks the smallest target rather than the smallest weight. */
export interface LowestSetsScopeJSON {
  readonly type: 'lowestSets';
  readonly pick: 'first' | 'middle' | 'last' | 'all';
}

/**
 * Which sets a rule moves.
 *
 * @discriminator type
 */
export type SetScopeJSON = AllSetsScopeJSON | LowestSetsScopeJSON;

/** What has to happen for a rule to fire. */
export type SuccessRuleJSON = 'allSetsMetTarget';

/**
 * One step of automatic progression. An exercise carries an ordered list of these, and the first
 * rule that can still move is the one that moves.
 *
 * `step` and `ceiling` are in the axis's own unit - whole reps, or plate increments in whatever unit
 * the lifter works in. Deliberately not a weight: 2.5 in a kilogram gym and 5 in a pound gym are the
 * same step, not conversions of one another, and a blueprint has no unit to be expressed in.
 */
export interface ProgressionRuleJSON {
  readonly axis: ProgressionAxisJSON;
  readonly step: BigNumberJSON;
  readonly scope: SetScopeJSON;
  /** Where the axis stops climbing. Above this the rule can no longer move, so the next one is tried. */
  readonly ceiling?: BigNumberJSON;
  /** Drop the axis back to what the plan asks for once a later rule fires. */
  readonly onCeiling?: 'reset';
  readonly trigger: SuccessRuleJSON;
}
