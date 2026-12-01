import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Instant } from '@js-joda/core';
import {
  deleteRecordsByUuids,
  ExerciseSegmentType,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  insertRecords,
  requestPermission,
  SdkAvailabilityStatus,
} from 'react-native-health-connect';
import { Weight } from '@/models/weight';
import { RecordedCardioExercise, RecordedWeightedExercise } from '@/models/session-models';
import {
  filledPotentialSet,
  makeCardioBlueprint,
  makeSession,
  makeWeightedBlueprint,
  tickAt,
} from '@/models/session-models/__test__/helpers';
import { buildAndroidHealthRecords, HealthExportService } from './health-export-service.android';

const platform = vi.hoisted(() => ({ OS: 'android', Version: 28 }));
vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('react-native-health-connect', async () => {
  const constants = await vi.importActual<typeof import('react-native-health-connect/lib/typescript/constants')>(
    'react-native-health-connect/lib/commonjs/constants.js',
  );
  return {
    ...constants,
    deleteRecordsByUuids: vi.fn(),
    getGrantedPermissions: vi.fn(),
    getSdkStatus: vi.fn(),
    initialize: vi.fn(),
    insertRecords: vi.fn(),
    requestPermission: vi.fn(),
  };
});

const writePermissions = [
  { accessType: 'write', recordType: 'Weight' },
  { accessType: 'write', recordType: 'ExerciseSession' },
] satisfies Parameters<typeof requestPermission>[0];

const at = (second: number) => tickAt(10, 0, second);

function weightedWorkout(...exercises: [second: number, reps: number][][]) {
  const blueprints = exercises.map((sets, index) =>
    makeWeightedBlueprint({ name: `Exercise ${index}`, sets: sets.length }),
  );
  return makeSession(blueprints).with({
    recordedExercises: blueprints.map((blueprint, index) =>
      RecordedWeightedExercise.empty(blueprint, 'kilograms').with({
        potentialSets: exercises[index]!.map(([second, reps]) => filledPotentialSet(reps, at(second))),
      }),
    ),
  });
}

function expectValidSegments(record: NonNullable<ReturnType<typeof buildAndroidHealthRecords>>['exercise']) {
  const start = Instant.parse(record.startTime);
  const end = Instant.parse(record.endTime);
  expect(start.isBefore(end)).toBe(true);
  let previousEnd = start;
  for (const segment of record.segments ?? []) {
    const segmentStart = Instant.parse(segment.startTime);
    const segmentEnd = Instant.parse(segment.endTime);
    expect(segmentStart.isBefore(previousEnd)).toBe(false);
    expect(segmentStart.isBefore(segmentEnd)).toBe(true);
    expect(segmentEnd.isAfter(end)).toBe(false);
    previousEnd = segmentEnd;
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  platform.Version = 28;
  vi.mocked(getSdkStatus).mockResolvedValue(SdkAvailabilityStatus.SDK_AVAILABLE);
  vi.mocked(initialize).mockResolvedValue(true);
  vi.mocked(getGrantedPermissions).mockResolvedValue(writePermissions);
});

describe('Android health export permissions', () => {
  const service = new HealthExportService();

  it('starts supporting export at API 28', async () => {
    platform.Version = 27;
    expect(service.canExport()).toBe(false);
    await expect(service.requestPermission()).resolves.toBe(false);
    await service.exportWorkout(weightedWorkout([[0, 5]]));
    await service.deleteWorkout('workout');
    expect(getSdkStatus).not.toHaveBeenCalled();

    platform.Version = 28;
    vi.mocked(requestPermission).mockResolvedValue([{ accessType: 'write', recordType: 'Weight' }]);
    expect(service.canExport()).toBe(true);
    await expect(service.requestPermission()).resolves.toBe(true);
    expect(requestPermission).toHaveBeenCalledWith(writePermissions);
  });

  it('skips all Health Connect operations when the SDK is unavailable', async () => {
    vi.mocked(getSdkStatus).mockResolvedValue(SdkAvailabilityStatus.SDK_UNAVAILABLE);
    await expect(service.requestPermission()).resolves.toBe(false);
    await service.exportWorkout(weightedWorkout([[0, 5]]));
    await service.deleteWorkout('workout');
    expect(initialize).not.toHaveBeenCalled();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(getGrantedPermissions).not.toHaveBeenCalled();
  });

  it('returns false when the Health Connect client fails to initialize', async () => {
    vi.mocked(initialize).mockResolvedValue(false);
    await expect(service.requestPermission()).resolves.toBe(false);
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('returns false when neither requested write permission is granted', async () => {
    vi.mocked(requestPermission)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ accessType: 'read', recordType: 'Weight' }]);
    await expect(service.requestPermission()).resolves.toBe(false);
    await expect(service.requestPermission()).resolves.toBe(false);
  });

  it('returns false when the permission request throws', async () => {
    vi.mocked(requestPermission).mockRejectedValue(new Error('Unavailable'));
    await expect(service.requestPermission()).resolves.toBe(false);
  });

  it('uses existing grants and still saves weight after an exercise insert fails', async () => {
    const failure = new Error('Exercise write failed');
    const workout = weightedWorkout([[0, 5]]).with({ bodyweight: new Weight(80, 'kilograms') });
    vi.mocked(insertRecords).mockRejectedValueOnce(failure).mockResolvedValueOnce(['weight']);
    await expect(service.exportWorkout(workout)).rejects.toBe(failure);
    expect(insertRecords).toHaveBeenNthCalledWith(1, [expect.objectContaining({ recordType: 'ExerciseSession' })]);
    expect(insertRecords).toHaveBeenNthCalledWith(2, [
      {
        recordType: 'Weight',
        metadata: { clientRecordId: workout.id },
        time: '2025-04-05T10:00:00Z',
        weight: { unit: 'kilograms', value: 80 },
      },
    ]);
    expect(getGrantedPermissions).toHaveBeenCalledOnce();
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('tries both deletes and throws the first error', async () => {
    const failure = new Error('Exercise deletion failed');
    vi.mocked(deleteRecordsByUuids)
      .mockRejectedValueOnce(failure)
      .mockRejectedValueOnce(new Error('Weight deletion failed'));
    await expect(service.deleteWorkout('workout')).rejects.toBe(failure);
    expect(deleteRecordsByUuids).toHaveBeenNthCalledWith(1, 'ExerciseSession', [], ['workout']);
    expect(deleteRecordsByUuids).toHaveBeenNthCalledWith(2, 'Weight', [], ['workout']);
    expect(requestPermission).not.toHaveBeenCalled();
  });
});

describe('Android health export records', () => {
  it('gives a zero-duration single-set session a full second and omits unlogged bodyweight', () => {
    const record = buildAndroidHealthRecords(weightedWorkout([[0, 5]]))!;
    expect(record.exercise.startTime).toBe('2025-04-05T10:00:00Z');
    expect(record.exercise.endTime).toBe('2025-04-05T10:00:01Z');
    expect(record.exercise.segments?.map((segment) => segment.repetitions)).toEqual([5]);
    expect(record.weight).toBeUndefined();
    expectValidSegments(record.exercise);
  });

  it('groups consecutive sets and counts each completed cardio set once', () => {
    const workout = weightedWorkout(
      [
        [0, 5],
        [5, 6],
      ],
      [
        [10, 4],
        [15, 8],
      ],
    );
    const cardio = RecordedCardioExercise.empty(makeCardioBlueprint(3));
    const withCardio = workout.withAddedExercise(
      cardio.with({
        sets: cardio.sets.map((set, index) =>
          index === 2 ? set : set.with({ completionDateTime: at(20 + index * 5) }),
        ),
      }),
    );
    const { exercise } = buildAndroidHealthRecords(withCardio)!;
    expect(exercise.segments?.map(({ segmentType, repetitions }) => [segmentType, repetitions])).toEqual([
      [ExerciseSegmentType.WEIGHTLIFTING, 11],
      [ExerciseSegmentType.WEIGHTLIFTING, 12],
      [ExerciseSegmentType.OTHER_WORKOUT, 2],
    ]);
    expect(exercise.endTime).toBe('2025-04-05T10:00:25Z');
    expectValidSegments(exercise);
  });

  it('exports interleaved supersets as separate runs and extends the final segment as needed', () => {
    const { exercise } = buildAndroidHealthRecords(
      weightedWorkout(
        [
          [0, 5],
          [10, 7],
        ],
        [
          [5, 6],
          [15, 8],
        ],
      ),
    )!;
    expect(exercise.segments?.map((segment) => segment.repetitions)).toEqual([5, 6, 7, 8]);
    expect(exercise.endTime).toBe('2025-04-05T10:00:15.001Z');
    expectValidSegments(exercise);
  });

  it('gives simultaneously logged sets deterministic, non-overlapping intervals', () => {
    const { exercise } = buildAndroidHealthRecords(
      weightedWorkout(
        [
          [0, 5],
          [10, 6],
        ],
        [[10, 4]],
        [[10, 7]],
      ),
    )!;
    expect(exercise.segments?.map((segment) => segment.repetitions)).toEqual([11, 4, 7]);
    expect(exercise.endTime).toBe('2025-04-05T10:00:10.002Z');
    expectValidSegments(exercise);
  });
});
