import { ActionButton } from '@/components/presentation/foundation/action-button';
import { SurfaceText } from '@/components/presentation/foundation/surface-text';
import { spacing, useAppTheme } from '@/hooks/useAppTheme';
import type { WeightedExerciseBlueprint } from '@/models/blueprint-models';
import {
  adaptiveEligible,
  createAdaptiveProgression,
  validAdaptiveLoad,
} from '@/models/session-models/adaptive-progression';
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

export function AdaptiveForm(props: AdaptiveEditorProps & { suggestedWeight?: Weight; close: () => void }) {
  const { t } = useTranslate();
  const { tokens } = useAppTheme();
  const config = props.exercise.adaptiveProgression;
  const unit = config && config.startingWeight.unit !== 'nil' ? config.startingWeight.unit : props.unit;
  const stepUnit = config && config.increment.unit !== 'nil' ? config.increment.unit : unit;
  const [enteredStart, setStart] = useState<string>();
  const suggested =
    props.suggestedWeight && validAdaptiveLoad(props.suggestedWeight, unit) ? props.suggestedWeight : undefined;
  const start =
    enteredStart ??
    config?.startingWeight.value.toString() ??
    suggested?.convertTo(unit).value.decimalPlaces(2).toString() ??
    '';
  const [step, setStep] = useState(() => (config?.increment.value ?? props.fallbackStep).toString());
  const [rir, setRir] = useState(() => config?.targetRir?.toString() ?? '');
  const startValue = decimalValue(start);
  const stepValue = decimalValue(step);
  const startingWeight = new Weight(startValue, unit);
  const increment = new Weight(stepValue, stepUnit);
  const valid =
    validAdaptiveLoad(startingWeight, props.unit) &&
    validAdaptiveLoad(increment, props.unit) &&
    (rir === '' || /^[0-4]$/.test(rir)) &&
    adaptiveEligible(props.exercise);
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
      {suggested && !config ? <SurfaceText font="text-sm">{t('adaptive.suggestion.body')}</SurfaceText> : null}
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
