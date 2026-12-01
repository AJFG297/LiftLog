import { OffsetDateTime } from '@js-joda/core';
import { RecordedWeightedExercise, Session } from '@/models/session-models';
import { adaptiveBaselineIds } from '@/models/session-models/carry-over';
import { nextSessionExercises } from '@/models/session-models/next-exercise';
import type { WorkoutRepository } from '@/services/workout-repository';

async function openNext(repository: WorkoutRepository, template: Session) {
  const routine = template.blueprint;
  const adaptiveHistory = await repository.adaptiveHistory(adaptiveBaselineIds(routine.exercises));
  return template.with({ recordedExercises: nextSessionExercises(routine, {}, 'kilograms', { adaptiveHistory }) });
}

export async function startAdaptiveFixture(repository: WorkoutRepository, template: Session) {
  const previous = await openNext(
    repository,
    template.with({ id: 'adaptive-previous', date: template.date.minusDays(7) }),
  );
  const bench = previous.recordedExercises[0];
  if (!(bench instanceof RecordedWeightedExercise) || !bench.adaptiveAssignment)
    throw new Error('Expected adaptive bench');
  const time = OffsetDateTime.parse(previous.date.toString() + 'T09:00:00Z');
  await repository.put(previous.withExercise(0, bench.withRepCount(0, 5, time).withRepCount(1, 3, time)));
  await repository.setActive(await openNext(repository, template));
}

export async function finishAdaptiveFixture(repository: WorkoutRepository) {
  const workout = await repository.active();
  if (!workout?.isComplete) throw new Error('Log the planned sets before finishing');
  await repository.setActive(undefined);
  const history = await repository.finishedBetween(workout.date.minusDays(7), workout.date);
  return { history: history.reverse().map((s) => s.toJSON()), next: (await openNext(repository, workout)).toJSON() };
}

export async function beginNextAdaptiveFixture(repository: WorkoutRepository) {
  const previous = await repository.latestPlanned();
  if (!previous || previous.blueprint.id !== 'adaptive-routine' || (await repository.active())) {
    throw new Error('Finish the adaptive fixture before opening the next workout');
  }
  const date = previous.date.plusDays(7);
  const template = previous.with({ id: 'browser-workout-' + date.toString(), date });
  await repository.setActive(await openNext(repository, template));
}
