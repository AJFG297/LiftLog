import { ActionButton } from '@/components/presentation/foundation/action-button';
import { SurfaceText } from '@/components/presentation/foundation/surface-text';
import { spacing, useAppTheme } from '@/hooks/useAppTheme';
import { useWorkoutQuery } from '@/hooks/useWorkoutQuery';
import { RecordedWeightedExercise } from '@/models/session-models';
import type { WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { adaptiveEligible, createAdaptiveProgression } from '@/models/session-models/adaptive-progression';
import { shortFormatWeightUnit, Weight, type WeightUnit } from '@/models/weight';
import { useTranslate } from '@tolgee/react';
import BigNumber from 'bignumber.js';
import { useState } from 'react';
import { TextInput, View } from 'react-native';

export interface AdaptiveEditorProps {
  exercise: WeightedExerciseBlueprint;
  unit: WeightUnit;
  fallbackStep: BigNumber;
  suggestionRoutine?: { id?: string; name: string };
  onAdaptiveChange: (config: WeightedExerciseBlueprint['adaptiveProgression']) => void;
}

export function AdaptiveEditor(props: AdaptiveEditorProps) {
  const { t } = useTranslate();
  const [editing, setEditing] = useState(false);
  const config = props.exercise.adaptiveProgression;
  if (!adaptiveEligible(props.exercise) && !config) return null;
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
      if (session?.blueprint.id !== routine.id) return undefined;
      const matches = session.recordedExercises.filter((e) => e.blueprint.exerciseId === props.exercise.exerciseId);
      return matches.length === 1 &&
        matches[0] instanceof RecordedWeightedExercise &&
        matches[0].blueprint.resistance === props.exercise.resistance
        ? matches[0].bestSet?.weight
        : undefined;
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

function AdaptiveForm(props: AdaptiveEditorProps & { suggestedWeight?: Weight; close: () => void }) {
  const { t } = useTranslate();
  const { tokens } = useAppTheme();
  const config = props.exercise.adaptiveProgression;
  const unit = config?.startingWeight.unit ?? props.unit;
  const stepUnit = config?.increment.unit ?? unit;
  const [enteredStart, setStart] = useState<string>();
  const start =
    enteredStart ??
    config?.startingWeight.value.toString() ??
    props.suggestedWeight?.convertTo(unit).value.decimalPlaces(2).toString() ??
    '';
  const [step, setStep] = useState(() => (config?.increment.value ?? props.fallbackStep).toString());
  const [rir, setRir] = useState(() => config?.targetRir?.toString() ?? '');
  const startValue = decimalValue(start);
  const stepValue = decimalValue(step);
  const valid =
    startValue.gt(0) && stepValue.gt(0) && (rir === '' || /^[0-4]$/.test(rir)) && adaptiveEligible(props.exercise);
  const field = (label: string, value: string, change: (text: string) => void, id: string) => (
    <View>
      <SurfaceText font="text-sm">{label}</SurfaceText>
      <TextInput
        testID={id}
        accessibilityLabel={label}
        value={value}
        onChangeText={change}
        keyboardType="decimal-pad"
        selectTextOnFocus
        style={{
          minHeight: 44,
          paddingHorizontal: spacing[2],
          color: tokens.ink,
          borderColor: tokens.line,
          borderWidth: 1,
          borderRadius: 8,
        }}
      />
    </View>
  );
  return (
    <View style={{ gap: spacing[2] }}>
      <SurfaceText font="text-sm">{t('adaptive.setup.body')}</SurfaceText>
      {props.suggestedWeight && !config ? (
        <SurfaceText font="text-sm">{t('adaptive.suggestion.body')}</SurfaceText>
      ) : null}
      {field(t('adaptive.start.label', { unit: shortFormatWeightUnit(unit) }), start, setStart, 'adaptive-start')}
      {field(t('adaptive.step.label', { unit: shortFormatWeightUnit(stepUnit) }), step, setStep, 'adaptive-step')}
      {field(t('adaptive.rir.label'), rir, setRir, 'adaptive-rir')}
      {rir !== '' ? <SurfaceText font="text-sm">{t('adaptive.rir.body')}</SurfaceText> : null}
      {!valid && (enteredStart !== undefined || start !== '') ? (
        <SurfaceText accessibilityLiveRegion="polite" font="text-sm">
          {t('adaptive.invalid.body')}
        </SurfaceText>
      ) : null}
      {config ? <SurfaceText font="text-sm">{t('adaptive.reset.body')}</SurfaceText> : null}
      <ActionButton
        testID="adaptive-apply"
        label={t('adaptive.apply.button')}
        disabled={!valid}
        onPress={() => {
          if (!valid) return;
          const startingWeight = new Weight(startValue, unit);
          const increment = new Weight(stepValue, stepUnit);
          const targetRir = rir === '' ? undefined : Number(rir);
          props.onAdaptiveChange(
            config
              ? { ...config, startingWeight, increment, targetRir }
              : createAdaptiveProgression(startingWeight, increment, targetRir),
          );
          props.close();
        }}
      />
      <ActionButton variant="secondary" label={t('generic.cancel.button')} onPress={props.close} />
      {config ? (
        <ActionButton
          testID="adaptive-disable"
          variant="secondary"
          label={t('adaptive.disable.button')}
          onPress={() => {
            props.onAdaptiveChange(undefined);
            props.close();
          }}
        />
      ) : null}
    </View>
  );
}

function decimalValue(text: string): BigNumber {
  const decimal = text.trim().replace(',', '.');
  return new BigNumber(/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(decimal) ? decimal : NaN);
}
