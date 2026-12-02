import type { BigNumberJSON, DurationJSON, LocalDateJSON, OffsetDateTimeJSON } from '@/models/storage/versions/libs';
import type {
  RepsTargetJSON,
  WeightedExerciseBlueprintJSON,
  CardioExerciseBlueprintJSON,
  DistanceJSON,
  CardioExerciseSetBlueprintJSON,
} from '@/models/storage/versions/latest/blueprint';
import type { WeightJSON } from '@/models/storage/versions/libs/weight';

export interface SessionJSON {
  version: 12;
  id: string;
  blueprint: { name: string; notes: string };
  recordedExercises: RecordedExerciseJSON[];
  date: LocalDateJSON;
  bodyweight: WeightJSON | undefined;
}

/**
 * @discriminator type
 */
export type RecordedExerciseJSON = RecordedCardioExerciseJSON | RecordedWeightedExerciseJSON;

export interface RecordedCardioExerciseSetJSON {
  blueprint: CardioExerciseSetBlueprintJSON;
  completionDateTime?: OffsetDateTimeJSON | undefined;
  duration?: DurationJSON | undefined;
  distance?: DistanceJSON | undefined;
  resistance?: BigNumberJSON | undefined;
  incline?: BigNumberJSON | undefined;
  weight?: WeightJSON | undefined;
  /**
   * @asType integer
   */
  steps?: number | undefined;
}

export interface RecordedCardioExerciseJSON {
  type: 'RecordedCardioExercise';
  blueprint: CardioExerciseBlueprintJSON;
  sets: RecordedCardioExerciseSetJSON[];
  notes?: string | undefined;
}

export interface AdaptiveAssignmentJSON {
  slotId: string;
  baselineId: string;
  weight: WeightJSON;
  reps: RepsTargetJSON;
  plannedSetIds: string[];
  /** Opening working slots, before the lifter could mark any as taken to failure. */
  plannedWorkingSetIds?: string[] | undefined;
  targetRir?: number | undefined;
  sourceWorkoutId?: string | undefined;
  reason:
    | 'starting'
    | 'establish'
    | 'partial'
    | 'differentLoad'
    | 'buildReps'
    | 'effortMissing'
    | 'effortConflict'
    | 'effortLow'
    | 'increase'
    | 'smallerIncrease'
    | 'overrideHold'
    | 'overrideIncrease'
    | 'layoffHold'
    | 'assistanceComplete'
    | 'equipmentLimit'
    | 'repeatedMiss';
  layoffDays?: number | undefined;
  logged: number;
  atCeiling: number;
  previousReps: number[];
  /** Magnitude of the load change from the source prescription, used to compare past jump outcomes. */
  appliedIncrement?: WeightJSON | undefined;
}

export interface RecordedWeightedExerciseJSON {
  adaptiveAssignment?: AdaptiveAssignmentJSON | undefined;
  type: 'RecordedWeightedExercise';
  blueprint: WeightedExerciseBlueprintJSON;
  /** Working sets only; warm-ups live in `warmupSets`. */
  potentialSets: PotentialSetJSON[];
  /** One slot per planned warm-up, rebuilt from the plan every session. Never carries an RPE. */
  warmupSets: PotentialSetJSON[];
  notes?: string | undefined;
}

export interface PotentialSetJSON {
  plannedSetId?: string | undefined;
  /**
   * @asType integer
   * @minimum 0
   * @maximum 9999
   */
  partialReps?: number | undefined;
  /** The target this session is chasing for the set, seeded from the blueprint and then its own. */
  target: SetTargetJSON;
  /** Always `warmup` in `warmupSets`. */
  kind: SetKindJSON;
  set?: RecordedSetJSON | undefined;
  weight: WeightJSON;
  /**
   * How hard the set felt, 6-10 in half steps. Lives on the slot rather than the recorded set so it can
   * be picked before the set is logged.
   */
  rpe?: number | undefined;
}

export interface SetTargetJSON {
  reps: RepsTargetJSON;
}

// Spelled out rather than `PlannedSetKindJSON | 'warmup'`: the worker's Kotlin codegen can't turn an anyOf of
// two enums into one class.
export type SetKindJSON = 'working' | 'warmup' | 'drop' | 'myo' | 'failure';

export interface RecordedSetJSON {
  /**
   * @asType integer
   */
  repsCompleted: number;
  completionDateTime: OffsetDateTimeJSON;
}
