import { useState } from 'react';
import { useTranslate } from '@tolgee/react';
import BigNumber from 'bignumber.js';
import { ProgressionSheetContent } from '@/components/presentation/workout-editor/progression-sheet';
import { ActionButton } from '@/components/presentation/foundation/action-button';
import { nextRecordedExercise } from '@/models/session-models/carry-over';
import { AdaptiveSummaryCard } from '@/components/presentation/summary/adaptive-summary-card';
import {
  TrainingReviewCard,
  TrainingReviewSection,
} from '@/components/presentation/stats/progress/training-review-card';
import { FocusExerciseCard } from '@/components/presentation/live-workout/focus-exercise-card';
import { targetLabel, targetReasonText } from '@/components/presentation/live-workout/target-text';
import { ProgramBlueprint } from '@/models/blueprint-models';
import { Session, RecordedWeightedExercise } from '@/models/session-models';
import { todaysTarget } from '@/models/session-models/todays-target';
import { adaptiveSummaryTarget } from '@/models/workout-summary';
import { buildProgressHistory, comparableAttempts } from '@/store/stats/progress-history';
import { trainingReview } from '@/store/stats/training-review';
import { parseSession } from './contract';

async function post(path: string, session?: Session): Promise<unknown> {
  const response = await fetch('/api/adaptive/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(session?.toJSON()),
  });
  if (!response.ok) throw new Error(await response.text());
  const data: unknown = await response.json();
  return data;
}

export function AdaptiveSurfaces({
  session,
  exercise,
  saved,
  children,
}: {
  session: Session;
  exercise: RecordedWeightedExercise;
  saved: boolean;
  children: React.ReactNode;
}) {
  const { t } = useTranslate();
  const [draft, setDraft] = useState(exercise.blueprint);
  const [result, setResult] = useState<{ history: Session[]; next: Session }>();
  const [failure, setFailure] = useState<string>();
  const failed = (error: unknown) => setFailure(String(error));
  async function finish() {
    const data = await post('finish');
    if (!data || typeof data !== 'object' || !('history' in data) || !Array.isArray(data.history) || !('next' in data))
      throw new Error('Invalid finished workout response');
    setResult({ history: data.history.map(parseSession), next: parseSession(data.next) });
  }
  if (failure) return <p role="alert">{failure}</p>;
  if (result) {
    const history = buildProgressHistory(result.history);
    const routine = session.blueprint;
    const issued = exercise.adaptiveAssignment!;
    const pair = comparableAttempts(history.exercises.get(exercise.movementKey())?.points ?? [], issued);
    const program = new ProgramBlueprint('Browser verification', [routine], session.date);
    const review = trainingReview(program, history.workouts, session.date.minusDays(7));
    return (
      <>
        <AdaptiveSummaryCard
          exerciseName={exercise.blueprint.name}
          routineName={routine.name}
          nextRoutineName={routine.name}
          issued={issued}
          resistance={exercise.blueprint.resistance}
          actual={exercise.potentialSets.flatMap((s) => (s.set ? [s.set.repsCompleted] : []))}
          currentReps={pair?.current.reps}
          previousReps={pair?.previous.reps}
          target={adaptiveSummaryTarget(result.next, issued.slotId, session.id)}
          unit="kilograms"
        />
        <TrainingReviewSection
          missCount={review.lifts.filter((lift) => lift.kind === 'miss').length}
          liftCount={review.lifts.length}
        >
          {review.lifts.map((lift) => (
            <TrainingReviewCard key={lift.edit.slotId} lift={lift} muscle={undefined} muscleLabel={(name) => name} />
          ))}
        </TrainingReviewSection>
        <button
          onClick={() =>
            void post('next')
              .then(() => location.reload())
              .catch(failed)
          }
        >
          Start next fixture workout
        </button>
      </>
    );
  }
  if (!exercise.adaptiveAssignment) {
    const unit = 'kilograms';
    const formatWeight = (weight: BigNumber) => weight.toString() + ' kg';
    return (
      <>
        <ProgressionSheetContent
          exercise={draft}
          unit={unit}
          fallbackStep={new BigNumber(2.5)}
          formatStep={formatWeight}
          formatWeight={formatWeight}
          nextExercise={nextRecordedExercise(draft, draft.progressionKey(), {}, unit)}
          weightKnown={false}
          onAdaptiveChange={(adaptiveProgression) => setDraft((current) => current.with({ adaptiveProgression }))}
          onChange={(progression) => setDraft((current) => current.with({ progression }))}
        />
        <ActionButton
          label={t('adaptive.apply.button')}
          disabled={!draft.adaptiveProgression}
          onPress={() => {
            const routine = session.blueprint.withExercise(0, draft);
            void post('start', Session.getEmptySession(routine, unit).with({ id: session.id, date: session.date }))
              .then(() => location.reload())
              .catch(failed);
          }}
        />
      </>
    );
  }
  const target = todaysTarget(exercise, undefined)!;
  return (
    <>
      <FocusExerciseCard
        name={exercise.blueprint.name}
        meta={'Barbell · ' + exercise.potentialSets.length + ' working sets'}
        compact={false}
        shortcuts={[]}
        target={{
          title: t('live_workout.target.title', { target: targetLabel(t, target, exercise.blueprint.resistance) }),
          body: targetReasonText(t, target.reason, 'sentence', exercise.blueprint.resistance),
        }}
      >
        {children}
      </FocusExerciseCard>
      {session.isComplete && (
        <button
          disabled={!saved}
          onClick={() => {
            void finish().catch(failed);
          }}
        >
          Finish workout
        </button>
      )}
    </>
  );
}

declare const location: { reload(): void };
