import { adaptiveEligible, createAdaptiveProgression } from '@/models/session-models/adaptive-progression';
import { useAdaptiveSuggestion } from './adaptive-editor';
import { AdaptiveControls, type AdaptiveEditorProps } from './adaptive-form';
import { adaptiveOptionBody, progressionOptionBody } from './progression-sheet-copy';
import { Chip } from '@/components/presentation/foundation/chip';
import { Weight } from '@/models/weight';
import { MsIconSrc } from '@/components/presentation/foundation/ms-icon-source';
import { SegmentedControl, type SegmentedOption } from '@/components/presentation/foundation/segmented-control';
import { SurfaceText } from '@/components/presentation/foundation/surface-text';
import { MIN_TOUCH_TARGET } from '@/components/presentation/foundation/touch-target';
import { ProgressionRulesEditor } from '@/components/presentation/workout-editor/progressive-overload';
import { RoutineCardSectionLabel } from '@/components/presentation/workout-editor/routine-exercise-card';
import {
  ladderCeilingFor,
  offersProgressionPresets,
  type ProgressionChoice,
  progressionChoiceOf,
  rulesForPreset,
  sharedWorkingTopReps,
} from '@/components/presentation/workout-editor/routine-progression';
import { spacing, useAppTheme } from '@/hooks/useAppTheme';
import { ProgressionRule, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import BigNumber from 'bignumber.js';
import { useTranslate } from '@tolgee/react';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

interface RoutineProgressionEditorProps extends AdaptiveEditorProps {
  exercise: WeightedExerciseBlueprint;
  /** The step a preset adds when the exercise has none yet, such as the equipment's. */
  fallbackStep: BigNumber;
  /** A weight step with its unit, "2.5 kg", for the explanation. */
  formatStep: (step: BigNumber) => string;
  onChange: (progression: ProgressionRule[]) => void;
  onInputFocus?: () => void;
}

/**
 * The progression choice: Add weight, Reps then weight, or Off, each explained with the exercise's own
 * numbers, and the full rule editor under Advanced for anything else.
 */
export function RoutineProgressionEditor(props: RoutineProgressionEditorProps) {
  const { t } = useTranslate();
  const { tokens } = useAppTheme();
  const { exercise } = props;
  const manualChoice = progressionChoiceOf(exercise.progression);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const presets = offersProgressionPresets(exercise);
  const eligible = adaptiveEligible(exercise);
  const config = eligible ? exercise.adaptiveProgression : undefined;
  const choice = config ? 'adaptive' : manualChoice;
  const suggestedWeight = useAdaptiveSuggestion({
    ...props,
    suggestionRoutine: eligible ? props.suggestionRoutine : undefined,
  });

  const assisted = exercise.resistance === 'assisted';
  const adaptiveOption = { value: 'adaptive', label: t('adaptive.choice.label') } as const;
  const presetOptions = [
    {
      value: 'weight',
      label: t(assisted ? 'progression_sheet.assisted.weight.label' : 'routine_editor.progression.weight.label'),
    },
    {
      value: 'double',
      label: t(assisted ? 'progression_sheet.assisted.double.label' : 'routine_editor.progression.double.label'),
    },
    { value: 'off', label: t('routine_editor.progression.off.label') },
  ] as const satisfies readonly SegmentedOption<ProgressionChoice>[];
  const options =
    choice === 'custom'
      ? ([...presetOptions, { value: 'custom', label: t('routine_editor.progression.custom.label') }] as const)
      : eligible
        ? ([adaptiveOption, ...presetOptions] as const)
        : presetOptions;

  const fallback = new Weight(props.fallbackStep, props.unit);
  const pick = (next: ProgressionChoice | 'adaptive') => {
    if (next === 'adaptive') {
      if (!config) props.onAdaptiveChange(createAdaptiveProgression(suggestedWeight, fallback));
    } else if (next !== 'custom' && next !== choice) {
      if (exercise.adaptiveProgression) props.onAdaptiveChange(undefined);
      props.onChange(rulesForPreset(next, exercise, props.fallbackStep));
    }
  };

  return (
    <View style={{ gap: spacing[2] }}>
      <RoutineCardSectionLabel>{t('routine_editor.progression.title')}</RoutineCardSectionLabel>
      {exercise.adaptiveProgression && !eligible && (
        <SurfaceText font="text-sm">{t('adaptive.ineligible.body')}</SurfaceText>
      )}
      {presets && (
        <>
          <SegmentedControl
            options={options}
            value={choice}
            onChange={pick}
            accessibilityLabel={t('routine_editor.progression.title')}
            testID="routine-progression"
          />
          <SurfaceText font="text-sm" style={{ color: tokens.muted }}>
            {config
              ? adaptiveOptionBody(t, exercise, fallback, props.formatStep)
              : explanation(t, exercise, manualChoice, props)}
          </SurfaceText>
          {choice === 'custom' && eligible && (
            <Chip
              label={t('adaptive.choice.label')}
              selected={false}
              onPress={() => pick('adaptive')}
              style={{ alignSelf: 'flex-start' }}
            />
          )}
        </>
      )}
      {config ? (
        <AdaptiveControls
          {...props}
          config={config}
          resistance={exercise.resistance}
          suggestedWeight={suggestedWeight}
          onChange={props.onAdaptiveChange}
        />
      ) : (
        <>
          <Pressable
            onPress={() => setAdvancedOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityState={{ expanded: advancedOpen }}
            style={{ minHeight: MIN_TOUCH_TARGET, flexDirection: 'row', alignItems: 'center', gap: spacing[1] }}
          >
            <SurfaceText font="text-sm" weight="600" style={{ color: tokens.accentInk }}>
              {t('routine_editor.progression.advanced.button')}
            </SurfaceText>
            <View style={{ transform: [{ rotate: advancedOpen ? '180deg' : '0deg' }] }}>
              <MsIconSrc name="expandMore" size={18} color={tokens.accentInk} />
            </View>
          </Pressable>
          {advancedOpen || !presets ? <ProgressionRulesEditor exercise={exercise} onChange={props.onChange} /> : null}
        </>
      )}
    </View>
  );
}

type TranslateFn = ReturnType<typeof useTranslate>['t'];

function explanation(
  t: TranslateFn,
  exercise: WeightedExerciseBlueprint,
  choice: ProgressionChoice,
  props: RoutineProgressionEditorProps,
): string {
  if (exercise.resistance === 'assisted' && (choice === 'weight' || choice === 'double')) {
    return progressionOptionBody(t, choice, exercise, props.fallbackStep, props.formatStep);
  }
  const load = exercise.progression.find((rule) => rule.axis === 'load')?.step ?? props.fallbackStep;
  const step = props.formatStep(load);
  const reps = sharedWorkingTopReps(exercise);
  switch (choice) {
    case 'weight':
      return reps === undefined
        ? t('routine_editor.progression.weight.per_set_body', { step })
        : t('routine_editor.progression.weight.body', { reps, step });
    case 'double': {
      const to = ladderCeilingFor(exercise).toNumber();
      return reps === undefined
        ? t('routine_editor.progression.double.per_set_body', { to, step })
        : t('routine_editor.progression.double.body', { from: reps, to, step });
    }
    case 'off':
      return t('routine_editor.progression.off.body');
    case 'custom':
      return t('routine_editor.progression.custom.body');
  }
}

/** The short tag on a collapsed card, or undefined when progression is off. */
export function progressionTagOf(
  t: TranslateFn,
  exercise: WeightedExerciseBlueprint,
  formatStep: (step: BigNumber) => string,
  unitLabel: string,
): string | undefined {
  if (exercise.adaptiveProgression)
    return t(adaptiveEligible(exercise) ? 'adaptive.choice.label' : 'adaptive.ineligible.tag');
  const choice = progressionChoiceOf(exercise.progression);
  switch (choice) {
    case 'off':
      return undefined;
    case 'weight':
      return `${exercise.resistance === 'assisted' ? '−' : '+'}${formatStep(exercise.progression[0]!.step)}`;
    case 'double':
      return exercise.resistance === 'assisted'
        ? t('routine_editor.progression.assisted.double.tag', {
            step: formatStep(exercise.progression.find((r) => r.axis === 'load')!.step),
          })
        : t('routine_editor.progression.double.tag', { unit: unitLabel });
    case 'custom':
      return t('routine_editor.progression.custom.label');
  }
}
