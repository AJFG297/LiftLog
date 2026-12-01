import { AdaptiveForm, type AdaptiveEditorProps } from './adaptive-form';
export type { AdaptiveEditorProps } from './adaptive-form';
import { ActionButton } from '@/components/presentation/foundation/action-button';
import { SurfaceText } from '@/components/presentation/foundation/surface-text';
import { spacing } from '@/hooks/useAppTheme';
import { useWorkoutQuery } from '@/hooks/useWorkoutQuery';
import { RecordedWeightedExercise, type Session } from '@/models/session-models';
import { adaptiveEligible } from '@/models/session-models/adaptive-progression';
import { useTranslate } from '@tolgee/react';
import { useState } from 'react';
import { View } from 'react-native';

export function AdaptiveEditor(props: AdaptiveEditorProps) {
  const { t } = useTranslate();
  const [editing, setEditing] = useState(false);
  const config = props.exercise.adaptiveProgression;
  if (!adaptiveEligible(props.exercise)) {
    return config ? <SurfaceText font="text-sm">{t('adaptive.ineligible.body')}</SurfaceText> : null;
  }
  if (editing) return <AdaptiveSuggestion {...props} close={() => setEditing(false)} />;
  return (
    <View style={{ gap: spacing[1] }}>
      <ActionButton
        variant="secondary"
        testID="adaptive-edit"
        label={t(config ? 'adaptive.edit.button' : 'adaptive.enable.button')}
        onPress={() => setEditing(true)}
      />
      {config ? (
        <SurfaceText font="text-sm">
          {t('adaptive.settings.body', {
            start: config.startingWeight.shortLocaleFormat(2),
            step: config.increment.shortLocaleFormat(2),
          })}
        </SurfaceText>
      ) : null}
    </View>
  );
}

function AdaptiveSuggestion(props: AdaptiveEditorProps & { close: () => void }) {
  const routine = props.suggestionRoutine;
  const suggestion = useWorkoutQuery(
    async (repo) => {
      if (!routine?.id || props.exercise.adaptiveProgression) return undefined;
      const [session] = await repo.latestNamed(routine.name, 1, { routineId: routine.id });
      return suggestedStartingLoad(session, routine.id, props.exercise);
    },
    [
      routine?.name,
      routine?.id,
      props.exercise.exerciseId,
      props.exercise.resistance,
      !!props.exercise.adaptiveProgression,
    ],
  );
  return <AdaptiveForm {...props} suggestedWeight={suggestion} />;
}

export function suggestedStartingLoad(
  session: Session | undefined,
  routineId: string,
  exercise: AdaptiveEditorProps['exercise'],
) {
  if (session?.blueprint.id !== routineId) return undefined;
  const matches = session.recordedExercises.filter((e) => e.blueprint.exerciseId === exercise.exerciseId);
  const match = matches[0];
  if (
    matches.length !== 1 ||
    !(match instanceof RecordedWeightedExercise) ||
    match.blueprint.resistance !== exercise.resistance
  )
    return undefined;
  const best = match.bestSet;
  return best?.set ? best.weight : undefined;
}
