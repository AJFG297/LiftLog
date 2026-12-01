import { describe, expect, it, vi } from 'vitest';
import en from '@/i18n/en.json';
import type { TranslateFn } from '@/i18n/translate-fn';
import { makeSession, makeWeightedBlueprint, tick } from '@/models/session-models/__test__/helpers';
import { openAdaptiveExercise } from '@/models/session-models/adaptive-progression';
import { RecordedSet, type RecordedWeightedExercise } from '@/models/session-models';
import { todaysTarget } from '@/models/session-models/todays-target';
import { Weight } from '@/models/weight';
import { buildProgressHistory, comparableAttempts } from '@/store/stats/progress-history';
import { targetLabel, targetReasonText } from './target-text';

vi.mock('expo-localization', () => ({ getLocales: () => [{ decimalSeparator: '.' }] }));
vi.mock('@/components/presentation/foundation/weight-format', () => ({
  formatWeightText: (w: Weight) => w.value.toString() + (w.unit === 'kilograms' ? ' kg' : ' lbs'),
}));

const t = ((key: keyof typeof en, params?: Record<string, unknown>) =>
  en[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name]))) as TranslateFn;

const bench = makeWeightedBlueprint({
  name: 'Bench',
  sets: 3,
  repsConfig: { type: 'range', min: 8, max: 12 },
  adaptiveProgression: {
    slotId: 'bench',
    baselineId: 'push',
    startingWeight: new Weight(60, 'kilograms'),
    increment: new Weight(2.5, 'kilograms'),
  },
});
const open = (...prior: RecordedWeightedExercise[]) => openAdaptiveExercise(bench, prior, 'kilograms')!;
function logged(opened: RecordedWeightedExercise, reps: number[]) {
  return opened.with({
    potentialSets: opened.potentialSets.map((s, i) =>
      s.with({ set: RecordedSet.of({ repsCompleted: reps[i]!, completionDateTime: tick() }) }),
    ),
  });
}
function explain(exercise: RecordedWeightedExercise) {
  const target = todaysTarget(exercise, undefined)!;
  return { target: targetLabel(t, target, false), reason: targetReasonText(t, target.reason, 'short') };
}

describe('adaptive targets as shown to the lifter', () => {
  it('explains the assigned load, shows comparable reps at that load, and credits the last qualifying set', () => {
    const first = open();
    expect(explain(first)).toEqual({
      target: '60 kg × 8-12 · 3 sets',
      reason: 'Start with the load you chose for this routine.',
    });
    const day1 = logged(first, [12, 11, 10]);
    const day2 = logged(open(day1), [12, 12, 11]);
    const third = open(day2, day1);
    expect(explain(third).reason).toBe('Repeat the load. 2 of 3 sets reached 12 full reps.');
    const workouts = [day1, day2].map((e, i) => makeSession([bench]).with({ id: String(i), recordedExercises: [e] }));
    const progress = buildProgressHistory(workouts).exercises.get(bench.movementKey())!;
    expect(comparableAttempts(progress.points, third.adaptiveAssignment)).toMatchObject({
      previous: { workoutId: '0', reps: 33 },
      current: { workoutId: '1', reps: 35 },
    });
    const fourth = open(logged(third, [12, 12, 12]), day2, day1);
    expect(explain(fourth)).toEqual({
      target: '62.5 kg × 8-12 · 3 sets',
      reason: 'Add weight. All 3 planned sets reached 12 full reps.',
    });
    expect(
      explain(
        fourth.with({
          potentialSets: fourth.potentialSets.map((s) => s.with({ weight: new Weight(50, 'kilograms') })),
        }),
      ),
    ).toEqual(explain(fourth));
  });

  it('offers an edit after repeated complete misses', () => {
    const miss = logged(open(), [7, 7, 6]);
    expect(explain(open(logged(open(miss), [7, 7, 7]), miss)).reason).toContain('edit your starting load');
  });
});
