import { adaptiveBaselineIds } from '@/models/session-models/carry-over';
import { LocalDate, OffsetDateTime } from '@js-joda/core';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseAsync } from 'expo-sqlite';
import { expect, it, vi } from 'vitest';
import { lineageKeys, SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { RecordedWeightedExercise, type Session } from '@/models/session-models';
import { createAdaptiveProgression, DETRAINING_DAYS } from '@/models/session-models/adaptive-progression';
import { nextTimeOf } from '@/models/session-models/next-exercise';
import { todaysTarget } from '@/models/session-models/todays-target';
import { adaptiveSummaryComparison, adaptiveSummaryTarget } from '@/models/workout-summary';
import { findRoutine } from '@/models/routine-identity';
import { Weight } from '@/models/weight';
import type { RootState } from '@/store';
import { buildProgressHistory, comparableAttempts } from '@/store/stats/progress-history';
import { storedSessionsReducer } from '@/store/stored-sessions';
import { DatabaseMigrationService } from './database-migration-service';
import { SessionService } from './session-service';
import { previousAdaptivePerformance, WorkoutRepository } from './workout-repository';

function firstLift(session: Session) {
  const exercise = session.recordedExercises[0];
  if (!(exercise instanceof RecordedWeightedExercise)) throw new Error('Expected the planned bench press');
  return exercise;
}

it('keeps the routine preview, rep progress and saved workout consistent through a history correction', async () => {
  const db = drizzle(await openDatabaseAsync(':memory:'));
  await new DatabaseMigrationService(db, { info: vi.fn() } as never, { importOldData: async () => {} }).migrate();
  const repository = new WorkoutRepository(db);
  const kg = (value: number) => new Weight(value, 'kilograms');
  const bench = WeightedExerciseBlueprint.of({
    name: 'Bench press',
    exerciseId: 'bench',
    repsConfig: { type: 'range', min: 8, max: 12 },
    adaptiveProgression: createAdaptiveProgression(kg(60), kg(2.5)),
  });
  const heavy = new SessionBlueprint('Heavy day', [bench], '');
  const light = new SessionBlueprint(
    'Light day',
    [bench.with({ adaptiveProgression: createAdaptiveProgression(kg(40), kg(2.5)) })],
    '',
  );
  const baselines = adaptiveBaselineIds([...heavy.exercises, ...light.exercises]);
  const start = LocalDate.of(2026, 8, 1);
  const serviceForHistory = async (now = start.plusDays(3)) => {
    const adaptiveHistory = await repository.adaptiveHistory(baselines);
    const state = {
      settings: { useImperialUnits: false },
      storedSessions: { ...storedSessionsReducer(undefined, { type: 'init' }), adaptiveHistory },
    } as RootState;
    const nowMs = OffsetDateTime.parse(now.toString() + 'T09:00:00Z')
      .toInstant()
      .toEpochMilli();
    return {
      service: new SessionService(
        repository,
        () => state,
        () => nowMs,
      ),
      adaptiveHistory,
    };
  };
  async function logRoutine(routine: SessionBlueprint, day: number, reps: number[]) {
    const date = start.plusDays(day);
    const { service } = await serviceForHistory(date);
    const time = OffsetDateTime.parse(date.toString() + 'T09:00:00Z');
    const session = service.hydrateSessionFromBlueprint(routine, {}).with({ date });
    const logged = reps.reduce((exercise, count, i) => exercise.withRepCount(i, count, time), firstLift(session));
    const finished = session.withExercise(0, logged);
    await repository.put(finished);
    return finished;
  }
  const first = await logRoutine(heavy, 0, [12, 11, 10]);
  await logRoutine(light, 1, [12, 12, 12]);
  const earlier = await logRoutine(heavy, 2, [12, 12, 11]);
  const history = buildProgressHistory((await repository.finishedBetween(start, start.plusDays(2))).reverse());
  const points = history.exercises.get(bench.movementKey())!.points;
  expect(comparableAttempts(points)).toMatchObject({ previous: { reps: 33 }, current: { reps: 35 } });

  const beforeFinish = await repository.adaptiveHistory(baselines);
  const earned = await logRoutine(heavy, 3, [12, 12, 12]);
  const { service, adaptiveHistory } = await serviceForHistory();
  const earnedAssignment = firstLift(earned).adaptiveAssignment!;
  expect(adaptiveSummaryComparison(beforeFinish, earnedAssignment, earned.id, true)).toEqual({
    previousReps: 35,
    historyMayBeTruncated: false,
  });
  expect(adaptiveSummaryComparison(adaptiveHistory, earnedAssignment, earned.id, false).previousReps).toBe(35);
  expect(
    adaptiveSummaryComparison(adaptiveHistory, firstLift(earlier).adaptiveAssignment!, earlier.id, false).previousReps,
  ).toBe(33);
  const preview = (routine: SessionBlueprint) =>
    nextTimeOf([routine], bench.movementKey(), {}, 'kilograms', { adaptiveHistory })!.target;
  expect(preview(light).weight).toEqual(kg(42.5));
  const active = service.hydrateSessionFromBlueprint(heavy, {});
  const rotation = [heavy, light];
  const scheduled = await service.getUpcomingSessions(rotation, {}).next();
  if (scheduled.done) throw new Error('Expected the next routine in the rotation');
  expect(scheduled.value.blueprint).toBe(light);
  const completedRoutine = findRoutine(rotation, earned.blueprint)!;
  const summaryPreview = service.hydrateSessionFromBlueprint(completedRoutine, {});
  const slot = bench.adaptiveProgression!.slotId;
  expect(adaptiveSummaryTarget(summaryPreview, slot, earned.id)).toEqual(preview(heavy));
  expect(adaptiveSummaryTarget(summaryPreview, slot, earlier.id)).toBeUndefined();
  const issued = todaysTarget(firstLift(active), undefined);
  expect(issued).toEqual(preview(heavy));
  expect(issued).toMatchObject({ weight: kg(62.5), reason: { assignment: { sourceWorkoutId: earned.id } } });
  await repository.setActive(active);

  async function previous(session: Session) {
    const exercise = firstLift(session);
    const source = exercise.adaptiveAssignment!.sourceWorkoutId;
    const refs = await repository.adaptivePrevious(source ? [source] : [], session.id);
    return previousAdaptivePerformance(exercise, refs);
  }
  expect((await previous(active))?.toJSON()).toEqual(firstLift(earned).toJSON());
  expect((await previous(earlier))?.toJSON()).toEqual(firstLift(first).toJSON());
  const target = firstLift(active);
  for (const mismatch of [{ slotId: 'other-slot' }, { baselineId: 'other-baseline' }]) {
    const changed = target.with({ adaptiveAssignment: { ...target.adaptiveAssignment!, ...mismatch } });
    expect(await previous(active.withExercise(0, changed))).toBeUndefined();
  }
  expect(await previous(first)).toBeUndefined();
  await repository.delete(first.id);
  expect(await previous(earlier)).toBeUndefined();

  const time = firstLift(earned).potentialSets[2]!.set!.completionDateTime;
  await repository.put(earned.withExercise(0, firstLift(earned).withRepCount(2, 10, time)));
  const reopened = await new WorkoutRepository(db).active();
  expect(todaysTarget(firstLift(reopened!), undefined)).toEqual(issued);
  const updatedHistory = await repository.adaptiveHistory(baselines);
  const corrected = nextTimeOf([heavy], bench.movementKey(), {}, 'kilograms', { adaptiveHistory: updatedHistory });
  expect(corrected?.target.weight).toEqual(kg(60));

  for (let day = 4; day < 17; day++) await logRoutine(heavy, day, [12, 12, 10]);
  const recent = await repository.adaptiveHistory(baselines);
  expect(adaptiveSummaryComparison(recent, earnedAssignment, earned.id, false)).toEqual({
    previousReps: undefined,
    historyMayBeTruncated: true,
  });
  const olderWorkouts = (await repository.finishedBetween(start, earned.date)).reverse();
  const olderPoints = buildProgressHistory(olderWorkouts).exercises.get(bench.movementKey())!.points;
  expect(comparableAttempts(olderPoints, earnedAssignment)).toMatchObject({
    previous: { workoutId: earlier.id, reps: 35 },
    current: { workoutId: earned.id, reps: 34 },
  });
});

it('carries a prior added load into an unset baseline and holds it on the live workout after a layoff', async () => {
  const db = drizzle(await openDatabaseAsync(':memory:'));
  await new DatabaseMigrationService(db, { info: vi.fn() } as never, { importOldData: async () => {} }).migrate();
  const repository = new WorkoutRepository(db);
  const kg = (value: number) => new Weight(value, 'kilograms');
  const at = OffsetDateTime.parse('2026-03-04T12:15:00Z');
  const prior = WeightedExerciseBlueprint.of({
    name: 'Pull-up',
    exerciseId: 'pull-up',
    resistance: 'bodyweight',
    repsConfig: { type: 'range', min: 8, max: 12 },
  });
  const exercise = prior.with({ adaptiveProgression: createAdaptiveProgression(undefined, kg(2.5)) });
  const routine = new SessionBlueprint('Pull day', [exercise], '');
  const lineage = lineageKeys(routine.exercises)[0]!;
  let nowMs = at.toInstant().toEpochMilli();
  let adaptiveHistory = await repository.adaptiveHistory(adaptiveBaselineIds(routine.exercises));
  const service = new SessionService(
    repository,
    () =>
      ({
        settings: { useImperialUnits: false },
        storedSessions: { ...storedSessionsReducer(undefined, { type: 'init' }), adaptiveHistory },
      }) as RootState,
    () => nowMs,
  );
  const casual = firstLift(service.hydrateSessionFromBlueprint(new SessionBlueprint('Pull-up', [prior], ''), {}))
    .withWeight(0, kg(10), 'thisSet')
    .withRepCount(0, 10, at.minusDays(1));
  const opened = service.hydrateSessionFromBlueprint(routine, { [lineage]: casual }).with({ date: at.toLocalDate() });
  expect(firstLift(opened).adaptiveAssignment).toMatchObject({ weight: kg(10), reason: 'establish' });
  const logged = [0, 1, 2].reduce((lift, i) => lift.withRepCount(i, 12, at), firstLift(opened));
  await repository.put(opened.withExercise(0, logged));
  adaptiveHistory = await repository.adaptiveHistory(adaptiveBaselineIds(routine.exercises));
  expect(firstLift(service.hydrateSessionFromBlueprint(routine, {})).adaptiveAssignment).toMatchObject({
    weight: kg(12.5),
    reason: 'increase',
  });
  nowMs += DETRAINING_DAYS * 86_400_000;
  expect(firstLift(service.hydrateSessionFromBlueprint(routine, {})).adaptiveAssignment).toMatchObject({
    weight: kg(10),
    reason: 'layoffHold',
    layoffDays: DETRAINING_DAYS,
    sourceWorkoutId: opened.id,
  });
  const upcoming = await service.getUpcomingSessions([routine], {}).next();
  if (upcoming.done) throw new Error('Expected the upcoming routine');
  expect(firstLift(upcoming.value).adaptiveAssignment?.reason).toBe('layoffHold');
});
