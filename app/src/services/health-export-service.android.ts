import { Platform } from 'react-native';
import { Instant } from '@js-joda/core';
import { attemptHealthOperations, HealthExportService as HES } from './health-export-service-shared';
import { RecordedWeightedExercise, Session } from '@/models/session-models';
import {
  initialize,
  getSdkStatus,
  SdkAvailabilityStatus,
  getGrantedPermissions,
  requestPermission,
  ExerciseSegmentType,
  ExerciseSessionRecord,
  ExerciseType,
  WeightRecord,
  insertRecords,
  deleteRecordsByUuids,
} from 'react-native-health-connect';
import type { ExerciseSegment } from 'react-native-health-connect/lib/typescript/types/base.types';

const exportPermissions = [
  { accessType: 'write', recordType: 'Weight' },
  { accessType: 'write', recordType: 'ExerciseSession' },
] satisfies Parameters<typeof requestPermission>[0];

function canWrite(
  permissions: Awaited<ReturnType<typeof requestPermission>>,
  recordType: 'Weight' | 'ExerciseSession',
) {
  return permissions.some((permission) => permission.accessType === 'write' && permission.recordType === recordType);
}

export class HealthExportService implements HES {
  canExport() {
    return Platform.OS === 'android' && Platform.Version >= 28;
  }

  private async connect() {
    return this.canExport() && (await getSdkStatus()) === SdkAvailabilityStatus.SDK_AVAILABLE && (await initialize());
  }

  async requestPermission(): Promise<boolean> {
    try {
      if (!(await this.connect())) return false;
      const permissions = await requestPermission(exportPermissions);
      return canWrite(permissions, 'ExerciseSession') || canWrite(permissions, 'Weight');
    } catch {
      return false;
    }
  }

  async deleteWorkout(workoutId: string): Promise<void> {
    if (!(await this.connect())) return;
    const permissions = await getGrantedPermissions();

    await attemptHealthOperations(
      async () => {
        if (canWrite(permissions, 'ExerciseSession')) await deleteRecordsByUuids('ExerciseSession', [], [workoutId]);
      },
      async () => {
        if (canWrite(permissions, 'Weight')) await deleteRecordsByUuids('Weight', [], [workoutId]);
      },
    );
  }

  async exportWorkout(workout: Session): Promise<void> {
    const records = buildAndroidHealthRecords(workout);
    if (!records || !(await this.connect())) return;
    const permissions = await getGrantedPermissions();

    await attemptHealthOperations(
      async () => {
        if (canWrite(permissions, 'ExerciseSession')) await insertRecords([records.exercise]);
      },
      async () => {
        if (records.weight && canWrite(permissions, 'Weight')) await insertRecords([records.weight]);
      },
    );
  }
}

export function buildAndroidHealthRecords(
  workout: Session,
): { exercise: ExerciseSessionRecord; weight: WeightRecord | undefined } | undefined {
  const { startTime, endTime, bodyweight } = workout;
  if (!workout.hasLoggedAnySet || !startTime || !endTime) return undefined;

  const start = startTime.toInstant();
  const end = endTime.toInstant();
  let sessionEnd = end.isAfter(start) ? end : start.plusSeconds(1);
  const runs: {
    exerciseIndex: number;
    type: ExerciseSegment['segmentType'];
    start: Instant;
    end: Instant;
    repetitions: number;
  }[] = [];
  const events = workout.recordedExercises.flatMap((exercise, exerciseIndex) =>
    exercise instanceof RecordedWeightedExercise
      ? [...exercise.warmupSets, ...exercise.potentialSets].flatMap(({ set }) =>
          set
            ? [
                {
                  exerciseIndex,
                  type: ExerciseSegmentType.WEIGHTLIFTING,
                  time: set.completionDateTime.toInstant(),
                  reps: set.repsCompleted ?? 0,
                },
              ]
            : [],
        )
      : exercise.sets.flatMap(({ completionDateTime }) =>
          completionDateTime
            ? [
                {
                  exerciseIndex,
                  type: ExerciseSegmentType.OTHER_WORKOUT,
                  time: completionDateTime.toInstant(),
                  reps: 1,
                },
              ]
            : [],
        ),
  );
  events.sort((a, b) => a.time.compareTo(b.time));
  for (const event of events) {
    const current = runs.at(-1);
    if (current?.exerciseIndex === event.exerciseIndex) {
      current.end = event.time;
      current.repetitions += event.reps;
    } else {
      runs.push({
        exerciseIndex: event.exerciseIndex,
        type: event.type,
        start: event.time,
        end: event.time,
        repetitions: event.reps,
      });
    }
  }

  let previousEnd = start;
  const segments: ExerciseSegment[] = runs.map((run) => {
    const segmentStart = run.start.isAfter(previousEnd) ? run.start : previousEnd;
    // Reserve a positive interval for a single set or when adjacent runs share a timestamp.
    const segmentEnd = run.end.isAfter(segmentStart) ? run.end : segmentStart.plusMillis(1);
    previousEnd = segmentEnd;
    if (segmentEnd.isAfter(sessionEnd)) sessionEnd = segmentEnd;
    return {
      segmentType: run.type,
      startTime: segmentStart.toString(),
      endTime: segmentEnd.toString(),
      repetitions: run.repetitions,
    };
  });

  return {
    exercise: {
      metadata: { clientRecordId: workout.id },
      recordType: 'ExerciseSession',
      exerciseType: ExerciseType.WEIGHTLIFTING,
      segments,
      startTime: start.toString(),
      endTime: sessionEnd.toString(),
      title: workout.blueprint.name,
    },
    weight:
      bodyweight && bodyweight.unit !== 'nil'
        ? {
            metadata: { clientRecordId: workout.id },
            recordType: 'Weight',
            time: end.toString(),
            weight: { unit: bodyweight.unit, value: bodyweight.value.toNumber() },
          }
        : undefined,
  };
}
