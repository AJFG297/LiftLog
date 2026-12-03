import {
  DurationJSON,
  InstantJSON,
  RecordedExerciseJSON,
  SessionJSON,
  WeightJSON,
} from '@/models/storage/versions/latest';

/**
 * @discriminator type
 */
export type WorkoutMessagePayload =
  | WorkoutStartedEvent
  | WorkoutUpdatedEvent
  | WorkoutEndedEvent
  | FinishWorkoutCommand;

export type WorkoutMessage = {
  translations: Translations;
  appConfiguration: AppConfiguration;
  payload: WorkoutMessagePayload;
};

export interface WorkoutStartedEvent {
  type: 'WorkoutStartedEvent';
}

export type WorkerWorkout = Omit<SessionJSON, 'version'> & { version: number };

/**
 * The version the notification gets, whatever the storage version. Android builds made before #68 reject any
 * workout whose version isn't exactly 10, and only an APK can replace them. The worker never reads the number.
 */
export const WORKER_WORKOUT_VERSION = 10;

export interface WorkoutUpdatedEvent {
  type: 'WorkoutUpdatedEvent';
  workout: WorkerWorkout;
  restTimerInfo: RestTimerInfo | undefined;
  cardioTimerInfo: CardioTimerInfo | undefined;

  currentExerciseDetails: CurrentExerciseDetails | undefined;
  totalWeightLifted: WeightJSON;
  workoutDuration: DurationJSON;
}

export interface CurrentExerciseDetails {
  exercise: RecordedExerciseJSON;
  /**
   * The kind of the set `setIndex` points at. A warm-up's index is into `warmupSets`, any other kind's
   * into `potentialSets`. Cardio sets are always `working`.
   */
  setKind: CurrentSetKind;
  /**
   * @asType integer
   */
  setIndex: number;
}

// The same union as the domain's SetKind, declared again because this file is the worker's wire
// contract: its schema and the generated Kotlin are built from it alone.
export type CurrentSetKind = 'working' | 'warmup' | 'drop' | 'myo' | 'failure';

export interface CardioTimerInfo {
  currentDuration: DurationJSON;
  currentBlockStartTime: InstantJSON | undefined;
  /**
   * @asType integer
   */
  exerciseIndex: number;
  /**
   * @asType integer
   */
  setIndex: number;
}

export interface RestTimerInfo {
  startedAt: InstantJSON;
  partiallyEndAt: InstantJSON;
  endAt: InstantJSON;
}

export interface WorkoutEndedEvent {
  type: 'WorkoutEndedEvent';
}

export interface FinishWorkoutCommand {
  type: 'FinishWorkoutCommand';
}

export interface Translations {
  workoutPersistentNotificationRestBreakMessage: string;
  workoutPersistentNotificationStartSoonMessage: string;
  workoutPersistentNotificationStartNowMessage: string;
  workoutPersistentNotificationMinRestOverMessage: string;
  workoutPersistentNotificationMaxRestOverMessage: string;
  workoutPersistentNotificationCurrentExerciseMessage: string;

  // Labels a warm-up as the current set, e.g. "Warm-up: 5 × 60kg". $SET$ is the reps and weight.
  workoutPersistentNotificationWarmupSetMessage: string;

  // Fired once when a cardio set reaches its target; the set keeps running afterwards.
  workoutPersistentNotificationCardioTargetReachedMessage: string;

  workoutPersistentNotificationFinishedMessage: string;

  // The initial content of the notification "Workout in progress"
  workoutPersistentNotificationInProgressMessage: string;

  // The text displayed on the action button to finish the workout
  workoutPersistentNotificationFinishWorkoutAction: string;
}

export interface AppConfiguration {
  notificationsEnabled: boolean;
  /**
   * The app's accent fill (`#RRGGBB`), which the Android notifications are tinted with. Optional so a
   * message without it still decodes; the notification then keeps its default colour.
   */
  accentColor?: string;
  /**
   * True when the user kept the default colour, which follows the wallpaper on Android 12+. The worker reads
   * the system accent itself there, since it can change while the app is closed.
   */
  accentFollowsWallpaper?: boolean;
}
