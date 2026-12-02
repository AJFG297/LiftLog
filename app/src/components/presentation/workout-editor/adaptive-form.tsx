import { ActionButton } from '@/components/presentation/foundation/action-button';
import { Chip } from '@/components/presentation/foundation/chip';
import { SurfaceText } from '@/components/presentation/foundation/surface-text';
import { MIN_TOUCH_TARGET } from '@/components/presentation/foundation/touch-target';
import { formatWeightText } from '@/components/presentation/foundation/weight-format';
import { spacing, useAppTheme } from '@/hooks/useAppTheme';
import type { AdaptiveProgression, Resistance, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { validAdaptiveLoad } from '@/models/session-models/adaptive-progression';
import { shortFormatWeightUnit, Weight, type WeightUnit } from '@/models/weight';
import { useTranslate } from '@tolgee/react';
import BigNumber from 'bignumber.js';
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { stepChoices } from './routine-progression';

export interface AdaptiveEditorProps {
  exercise: WeightedExerciseBlueprint;
  unit: WeightUnit;
  fallbackStep: BigNumber;
  suggestionRoutine?: { id?: string; name: string };
  onAdaptiveChange: (config: AdaptiveProgression | undefined) => void;
  formatStep: (step: BigNumber) => string;
}

type ControlsProps = Pick<AdaptiveEditorProps, 'unit' | 'formatStep'> & {
  config: AdaptiveProgression;
  resistance: Resistance;
  suggestedWeight?: Weight;
  onInputFocus?: () => void;
  onChange: (config: AdaptiveProgression) => void;
};

export function AdaptiveControls({
  config,
  unit,
  resistance,
  suggestedWeight,
  formatStep,
  onChange,
  onInputFocus,
}: ControlsProps) {
  const { t } = useTranslate();
  const { tokens } = useAppTheme();
  const assisted = resistance === 'assisted';
  const allowZero = assisted || resistance === 'bodyweight';
  const stepUnit = config.increment.unit === 'nil' ? unit : config.increment.unit;
  const startUnit =
    config.startingWeight?.unit && config.startingWeight.unit !== 'nil' ? config.startingWeight.unit : unit;
  const [custom, setCustom] = useState(false);
  const [stepText, setStepText] = useState<string>();
  const [startText, setStartText] = useState<string>();
  const step = config.increment.value;
  const start = config.startingWeight?.value.toString() ?? '';
  const increment = new Weight(decimalValue(stepText ?? step.toString()), stepUnit);
  const enteredStart = startText ?? start;
  const startingWeight = enteredStart.trim() === '' ? undefined : new Weight(decimalValue(enteredStart), startUnit);
  const stepValid = validAdaptiveLoad(increment, unit);
  const startValid = !startingWeight || validAdaptiveLoad(startingWeight, unit, { allowZero });
  const suggestedInUnit = suggestedWeight?.convertTo(unit);
  const suggestion =
    suggestedWeight && validAdaptiveLoad(suggestedWeight, unit, { allowZero })
      ? suggestedInUnit?.with({ value: suggestedInUnit.value.decimalPlaces(2) })
      : undefined;
  const offerSuggestion =
    suggestion &&
    (!config.startingWeight || !suggestion.value.eq(config.startingWeight.convertTo(unit).value.decimalPlaces(2)));
  const weightText = (weight: Weight) => formatWeightText(weight, resistance, t('exercise.short_bodyweight.label'));

  function setIncrement(value: Weight) {
    setStepText(undefined);
    setCustom(false);
    if (!value.equals(config.increment)) onChange({ ...config, increment: value });
  }

  function setStartingWeight(weight: Weight | undefined) {
    setStartText(undefined);
    if (weight ? !config.startingWeight?.equals(weight) : config.startingWeight) {
      onChange({ ...config, startingWeight: weight });
    }
  }

  const fieldLabel = { color: tokens.muted };
  const chipRow = { flexDirection: 'row', flexWrap: 'wrap' } as const;
  const startLabel = t(assisted ? 'adaptive.start.assisted.label' : 'adaptive.start.label', {
    unit: shortFormatWeightUnit(startUnit),
  });
  const apply = t('adaptive.apply_field.button');

  return (
    <View style={{ gap: spacing[2] }}>
      <View>
        <SurfaceText font="text-sm" style={fieldLabel}>
          {t(assisted ? 'progression_sheet.step.assisted.label' : 'progression_sheet.step.label')}
        </SurfaceText>
        <View style={chipRow}>
          {stepChoices(step).map((value) => (
            <Chip
              key={value.toString()}
              testID={`adaptive-step-${value.toString()}`}
              label={stepUnit === unit ? formatStep(value) : formatWeightText(new Weight(value, stepUnit))}
              selected={!custom && value.eq(step)}
              onPress={() => setIncrement(new Weight(value, stepUnit))}
            />
          ))}
          <Chip
            testID="adaptive-step-custom"
            label={t('routine_editor.progression.custom.label')}
            selected={custom}
            onPress={() => {
              if (custom) setStepText(undefined);
              setCustom(!custom);
            }}
          />
        </View>
        {custom && (
          <View style={{ gap: spacing[1] }}>
            <AdaptiveInput
              testID="adaptive-step"
              label={t(assisted ? 'adaptive.step.assisted.label' : 'adaptive.step.label', {
                unit: shortFormatWeightUnit(stepUnit),
              })}
              value={stepText ?? step.toString()}
              onChangeText={setStepText}
              onFocus={onInputFocus}
              action={
                stepText !== undefined
                  ? { label: apply, disabled: !stepValid, onPress: () => setIncrement(increment) }
                  : undefined
              }
            />
            {!stepValid && (
              <SurfaceText font="text-sm" accessibilityLiveRegion="polite">
                {t('adaptive.step.invalid.body')}
              </SurfaceText>
            )}
          </View>
        )}
      </View>
      <View>
        <SurfaceText font="text-sm" style={fieldLabel}>
          {t('adaptive.rir.label')}
        </SurfaceText>
        <View style={chipRow}>
          {[undefined, 0, 1, 2, 3, 4].map((rir) => (
            <Chip
              key={rir ?? 'off'}
              testID={`adaptive-rir-${rir ?? 'off'}`}
              label={rir?.toString() ?? t('routine_editor.progression.off.label')}
              accessibilityLabel={t(rir === undefined ? 'adaptive.rir.off.label' : 'adaptive.rir.value.label', { rir })}
              contentStyle={{ paddingHorizontal: spacing[1] }}
              numeric={rir !== undefined}
              selected={rir === config.targetRir}
              onPress={() => {
                if (rir !== config.targetRir) onChange({ ...config, targetRir: rir });
              }}
            />
          ))}
        </View>
        {config.targetRir !== undefined && (
          <SurfaceText font="text-sm" style={fieldLabel}>
            {t('adaptive.rir.body')}
          </SurfaceText>
        )}
      </View>
      <View style={{ gap: spacing[1] }}>
        <SurfaceText font="text-sm" style={fieldLabel}>
          {startLabel}
        </SurfaceText>
        <AdaptiveInput
          testID="adaptive-start"
          label={startLabel}
          placeholder={t('adaptive.start.placeholder')}
          value={enteredStart}
          onChangeText={setStartText}
          onFocus={onInputFocus}
          action={
            startText !== undefined && start !== startText
              ? { label: apply, disabled: !startValid, onPress: () => setStartingWeight(startingWeight) }
              : undefined
          }
        />
        {!startValid && (
          <SurfaceText font="text-sm" accessibilityLiveRegion="polite">
            {t(
              assisted
                ? 'adaptive.start.invalid_assisted.body'
                : allowZero
                  ? 'adaptive.start.invalid_bodyweight.body'
                  : 'adaptive.start.invalid.body',
            )}
          </SurfaceText>
        )}
        {(offerSuggestion || config.startingWeight || enteredStart !== '') && (
          <View style={chipRow}>
            {offerSuggestion && (
              <Chip
                testID="adaptive-start-suggestion"
                label={t('adaptive.start.suggestion.button', { weight: weightText(suggestion) })}
                selected={false}
                onPress={() => setStartingWeight(suggestion)}
              />
            )}
            {(config.startingWeight || enteredStart !== '') && (
              <Chip
                testID="adaptive-start-clear"
                label={t('adaptive.start.clear.button')}
                selected={false}
                onPress={() => setStartingWeight(undefined)}
              />
            )}
          </View>
        )}
      </View>
    </View>
  );
}

function AdaptiveInput({
  testID,
  label,
  value,
  placeholder,
  onChangeText,
  onFocus,
  action,
}: {
  testID: string;
  label: string;
  value: string;
  placeholder?: string;
  onChangeText: (text: string) => void;
  onFocus?: () => void;
  action?: { label: string; disabled: boolean; onPress: () => void };
}) {
  const { tokens } = useAppTheme();
  return (
    <View style={{ flexDirection: 'row', gap: spacing[1] }}>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        value={value}
        placeholder={placeholder}
        placeholderTextColor={tokens.muted}
        onChangeText={onChangeText}
        onFocus={onFocus}
        onSubmitEditing={action && !action.disabled ? action.onPress : undefined}
        keyboardType="decimal-pad"
        selectTextOnFocus
        style={{
          flex: 1,
          minHeight: MIN_TOUCH_TARGET,
          paddingHorizontal: spacing[2],
          color: tokens.ink,
          backgroundColor: tokens.wash,
          borderColor: tokens.line,
          borderWidth: 1,
          borderRadius: 12,
        }}
      />
      {action && <ActionButton {...action} testID={`${testID}-apply`} variant="secondary" />}
    </View>
  );
}

function decimalValue(text: string): BigNumber {
  const decimal = text.trim().replace(',', '.');
  return new BigNumber(/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(decimal) ? decimal : NaN);
}
