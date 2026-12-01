import { describe, expect, it } from 'vitest';
import { LocalDate, OffsetDateTime } from '@js-joda/core';
import BigNumber from 'bignumber.js';
import { ProgressionRule, SessionBlueprint } from '@/models/blueprint-models';
import { PotentialSet, RecordedSet, RecordedWeightedExercise, Session } from '@/models/session-models';
import type { SetKind, WorkingListKind } from '@/models/session-models/set-kind';
import { makeSession, makeWeightedBlueprint } from '@/models/session-models/__test__/helpers';
import { Weight } from '@/models/weight';
import { SessionService } from '@/services/session-service';
import { sessionVolume } from '@/store/activity/volume';
import { findPersonalRecords } from '@/store/stats/personal-records';
import type { RootState } from '@/store';

const at = (minute: number) => OffsetDateTime.parse(`2025-04-05T10:${String(minute).padStart(2, '0')}:00Z`);

function slot(kind: SetKind, weight: number, reps: number | undefined, target = 10, minute = 0) {
  return PotentialSet.of({
    weight: new Weight(weight, 'kilograms'),
    target: { min: target, max: target },
    kind,
    set: reps === undefined ? undefined : RecordedSet.of({ repsCompleted: reps, completionDateTime: at(minute) }),
  });
}

/**
 * Two working sets of 10 x 100 kg, then `extra` - a set of the kind under test. A warm-up goes in its
 * own list, the way the app keeps it; every other kind is the third set of the working list.
 */
function exerciseWith(extra: PotentialSet) {
  const working = [slot('working', 100, 10, 10, 1), slot('working', 100, 10, 10, 2)];
  const kinds: WorkingListKind[] =
    extra.kind === 'warmup' ? ['working', 'working'] : ['working', 'working', extra.kind];
  const blueprint = makeWeightedBlueprint({
    plannedSets: kinds.map((kind) => ({ reps: { min: 10, max: 10 }, kind })),
  });
  return extra.kind === 'warmup'
    ? new RecordedWeightedExercise(blueprint, working, undefined, [extra])
    : new RecordedWeightedExercise(blueprint, [...working, extra], undefined);
}

function sessionOf(exercise: RecordedWeightedExercise, date = LocalDate.of(2025, 4, 5)) {
  return makeSession([exercise.blueprint], date).withExercise(0, exercise);
}

describe('what each set kind counts towards', () => {
  it.each([
    ['working', 2500],
    ['warmup', 2000],
    ['failure', 2500],
    ['drop', 2500],
    ['myo', 2500],
  ] as const)('volume: a %s set of 10 x 50 kg makes the session %d kg', (kind, volume) => {
    const session = sessionOf(exerciseWith(slot(kind, 50, 10, 10, 3)));

    expect(sessionVolume(session)).toBe(volume);
    expect(session.totalWeightLifted.value.toNumber()).toBe(volume);
  });

  it.each([
    ['working', ['Squat']],
    ['warmup', []],
    ['failure', ['Squat']],
    ['drop', []],
    ['myo', []],
  ] as const)('records: a heavier %s set sets a record for %j', (kind, records) => {
    const before = sessionOf(exerciseWith(slot(kind, 50, 10, 10, 3)), LocalDate.of(2025, 4, 1));
    const after = sessionOf(exerciseWith(slot(kind, 140, 10, 10, 3)), LocalDate.of(2025, 4, 5));

    const found = findPersonalRecords([before, after]).get(after.id) ?? [];

    expect(found.map((record) => record.exerciseName)).toEqual(records);
  });

  it.each([
    ['working', false],
    ['warmup', true],
    ['failure', false],
    ['drop', true],
    ['myo', true],
  ] as const)('progression check: a %s set short of its target leaves the session a success: %s', (kind, success) => {
    expect(exerciseWith(slot(kind, 60, 4, 10, 3)).isSuccessForProgressiveOverload).toBe(success);
  });

  it('progression check: every checked set has to be logged, but an unlogged drop set does not', () => {
    expect(exerciseWith(slot('drop', 60, undefined)).isSuccessForProgressiveOverload).toBe(true);
    expect(exerciseWith(slot('failure', 60, undefined)).isSuccessForProgressiveOverload).toBe(false);
  });
});

describe('the next session', () => {
  function service(scaleWarmupsWithWorkingWeight = false) {
    const state = {
      settings: { useImperialUnits: false, scaleWarmupsWithWorkingWeight },
      storedSessions: { sessions: {} },
    } as unknown as RootState;
    return new SessionService(
      { latestPlanned: () => Promise.resolve(undefined), adaptiveHistory: async () => ({}) },
      () => state,
    );
  }

  function nextAfter(last: RecordedWeightedExercise, scaleWarmupsWithWorkingWeight = false) {
    const blueprint = last.blueprint.with({ progression: [] });
    const session: Session = service(scaleWarmupsWithWorkingWeight).hydrateSessionFromBlueprint(
      new SessionBlueprint('Legs', [blueprint], ''),
      {
        [blueprint.progressionKey()]: last.with({ blueprint }),
      },
    );
    return session.recordedExercises[0] as RecordedWeightedExercise;
  }

  it.each([
    // Straight sets all open on the best set, so only a kind that is never the best keeps its own weight.
    ['working', 100],
    ['failure', 100],
    ['drop', 80],
    ['myo', 80],
  ] as const)('carry-over: a %s set at 80 kg after two at 100 kg starts the next session at %d kg', (kind, weight) => {
    const next = nextAfter(exerciseWith(slot(kind, 80, 10, 10, 3)));

    expect(next.potentialSets.map((s) => [s.kind, s.weight.value.toNumber()])).toEqual([
      ['working', 100],
      ['working', 100],
      [kind, weight],
    ]);
  });

  it('carry-over: a warm-up keeps last session’s weight by default, and rebuilds from the plan when scaling is enabled', () => {
    const last = exerciseWith(slot('warmup', 70, 8, 8, 0));
    const withPlannedWarmup = last.with({
      blueprint: last.blueprint.with({
        warmupSets: [{ load: { type: 'absolute', weight: new Weight(20, 'kilograms') }, reps: 8 }],
      }),
    });

    expect(nextAfter(withPlannedWarmup).warmupSets.map((s) => [s.kind, s.weight.value.toNumber()])).toEqual([
      ['warmup', 70],
    ]);
    expect(nextAfter(withPlannedWarmup, true).warmupSets.map((s) => [s.kind, s.weight.value.toNumber()])).toEqual([
      ['warmup', 20],
    ]);
  });

  it('carry-over: a drop set keeps its weight but not a rep target a reps rule won', () => {
    const last = exerciseWith(slot('drop', 40, 12, 12, 3));
    const blueprint = last.blueprint.with({
      progression: [ProgressionRule.of({ axis: 'reps', step: new BigNumber(1), ceiling: new BigNumber(15) })],
    });

    const session = service().hydrateSessionFromBlueprint(new SessionBlueprint('Legs', [blueprint], ''), {
      [blueprint.progressionKey()]: last.with({ blueprint }),
    });

    const drop = (session.recordedExercises[0] as RecordedWeightedExercise).potentialSets[2]!;
    expect([drop.kind, drop.weight.value.toNumber(), drop.target]).toEqual(['drop', 40, { min: 10, max: 10 }]);
  });

  it('carry-over: a drop set that was a working set last time starts at no weight', () => {
    const last = exerciseWith(slot('working', 100, 10, 10, 3));
    const blueprint = last.blueprint.with({
      progression: [],
      plannedSets: [0, 1, 2].map((i) => ({ reps: { min: 10, max: 10 }, kind: i === 2 ? 'drop' : 'working' })),
    });

    const session = service().hydrateSessionFromBlueprint(new SessionBlueprint('Legs', [blueprint], ''), {
      [blueprint.progressionKey()]: last,
    });

    expect(
      (session.recordedExercises[0] as RecordedWeightedExercise).potentialSets.map((s) => s.weight.value.toNumber()),
    ).toEqual([100, 100, 0]);
  });

  it('carry-over: a working set that was a drop set last time opens on the best set, not the drop’s weight', () => {
    const last = exerciseWith(slot('drop', 40, 10, 10, 3));
    const blueprint = last.blueprint.with({
      progression: [],
      plannedSets: [0, 1, 2].map(() => ({ reps: { min: 10, max: 10 }, kind: 'working' })),
    });

    const session = service().hydrateSessionFromBlueprint(new SessionBlueprint('Legs', [blueprint], ''), {
      [blueprint.progressionKey()]: last,
    });

    expect(
      (session.recordedExercises[0] as RecordedWeightedExercise).potentialSets.map((s) => s.weight.value.toNumber()),
    ).toEqual([100, 100, 100]);
  });

  it('progression: a load rule moves only the sets the check reads', () => {
    const last = exerciseWith(slot('drop', 60, 4, 10, 3));
    const blueprint = last.blueprint;
    const session = service().hydrateSessionFromBlueprint(new SessionBlueprint('Legs', [blueprint], ''), {
      [blueprint.progressionKey()]: last,
    });

    expect(
      (session.recordedExercises[0] as RecordedWeightedExercise).potentialSets.map((s) => s.weight.value.toNumber()),
    ).toEqual([102.5, 102.5, 60]);
  });

  describe('progression: a drop set that becomes a working set progresses from the best set', () => {
    /** Last session: two working sets of 10 x 100 kg and a 40 kg drop set, all on target. */
    function nextWithThirdSetAs(kind: WorkingListKind, progression: ProgressionRule[]) {
      const last = exerciseWith(slot('drop', 40, 10, 10, 3));
      const blueprint = last.blueprint.with({
        progression,
        plannedSets: [0, 1, 2].map((i) => ({ reps: { min: 10, max: 10 }, kind: i === 2 ? kind : 'working' })),
      });
      const session = service().hydrateSessionFromBlueprint(new SessionBlueprint('Legs', [blueprint], ''), {
        [blueprint.progressionKey()]: last,
      });
      return (session.recordedExercises[0] as RecordedWeightedExercise).potentialSets;
    }

    it.each(['working', 'failure'] as const)('a load rule moves a drop set that is now %s with the rest', (kind) => {
      const sets = nextWithThirdSetAs(kind, [ProgressionRule.load(new BigNumber(2.5))]);

      expect(sets.map((s) => [s.kind, s.weight.value.toNumber()])).toEqual([
        ['working', 102.5],
        ['working', 102.5],
        [kind, 102.5],
      ]);
    });

    it('a reps rule climbs a drop set that is now working from the best set’s target', () => {
      const sets = nextWithThirdSetAs('working', [
        ProgressionRule.of({ axis: 'reps', step: new BigNumber(1), ceiling: new BigNumber(15) }),
      ]);

      expect(sets.map((s) => [s.weight.value.toNumber(), s.target])).toEqual([
        [100, { min: 11, max: 11 }],
        [100, { min: 11, max: 11 }],
        [100, { min: 11, max: 11 }],
      ]);
    });

    it('a lowest-sets load rule moves every working set when they all open on the best weight', () => {
      const sets = nextWithThirdSetAs('working', [
        ProgressionRule.load(new BigNumber(2.5), { type: 'lowestSets', pick: 'all' }),
      ]);

      expect(sets.map((s) => s.weight.value.toNumber())).toEqual([102.5, 102.5, 102.5]);
    });
  });
});
