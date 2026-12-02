import { useAdaptiveSuggestion } from '@/components/presentation/workout-editor/adaptive-editor';
import { adaptivePreviewWeightKnown } from '@/components/presentation/workout-editor/progression-preview';
import { topSetIndex } from '@/models/session-models/todays-target';
import { resistanceLoadText, Weight } from '@/models/weight';
import { adaptiveDraftHistory } from './routine-draft';
import { HeaderPillButton } from '@/components/presentation/foundation/header-pill-button';
import { SurfaceText } from '@/components/presentation/foundation/surface-text';
import { ProgressionSheetContent } from '@/components/presentation/workout-editor/progression-sheet';
import { plannedTargetsOf } from '@/components/presentation/workout-editor/progression-sheet-copy';
import { updateExerciseEdit, useExerciseEdit } from '@/components/smart/exercise-edit-draft';
import { useBackWhenGone } from '@/hooks/useBackWhenGone';
import { usePreferredWeightFormat } from '@/hooks/usePreferredWeightUnit';
import { spacing, useAppTheme } from '@/hooks/useAppTheme';
import { WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { equipmentClassOf, weightStepFor } from '@/models/equipment';
import { RecordedWeightedExercise } from '@/models/session-models';
import { adaptiveEquipmentFor, nextRecordedExercise } from '@/models/session-models/carry-over';
import { useAppSelector } from '@/store';
import { selectAdaptiveOptions, selectExercises, selectLatestExercises } from '@/store/stored-sessions';
import { useTranslate } from '@tolgee/react';
import { Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** The Progression sheet over the edit exercise sheet, editing the exercise open there. */
export function getExerciseProgressionHref(
  editId: string,
  routine = false,
  suggestion?: { id?: string; name: string },
): Href {
  return {
    pathname: '/exercise-progression',
    params: { editId, routine: routine ? '1' : undefined, routineId: suggestion?.id, routineName: suggestion?.name },
  } as unknown as Href;
}

/**
 * How the exercise open in the edit exercise sheet progresses (PM-48). Opened from its Progression row;
 * each change lands in the edit at once, so Done, like a swipe, only closes.
 */
export function ExerciseProgressionSheet() {
  const { editId, routine, routineId, routineName } = useLocalSearchParams<{
    editId?: string;
    routine?: string;
    routineId?: string;
    routineName?: string;
  }>();
  const { t } = useTranslate();
  const { tokens } = useAppTheme();
  const { back } = useRouter();
  const insets = useSafeAreaInsets();
  const { unit, formatWeight } = usePreferredWeightFormat();
  const catalog = useAppSelector(selectExercises);
  const adaptiveOptions = useAppSelector(selectAdaptiveOptions);
  const programs = useAppSelector((state) => state.program.savedPrograms);
  const latest = useAppSelector(selectLatestExercises);
  const exercise = useExerciseEdit(editId ?? '');
  const weighted = exercise instanceof WeightedExerciseBlueprint ? exercise : undefined;
  const suggestedWeight = useAdaptiveSuggestion({
    exercise: weighted,
    unit,
    suggestionRoutine: routine === '1' && routineName ? { id: routineId, name: routineName } : undefined,
  });
  // A second tap on Done while the sheet animates away would go back past the editor.
  const [closing, setClosing] = useState(false);
  useBackWhenGone(!weighted && !closing);

  if (!weighted) {
    return null;
  }

  const last = latest[weighted.progressionKey()];
  const config = weighted.adaptiveProgression;
  let options = adaptiveOptions;
  if (routine === '1' && config && Object.hasOwn(adaptiveOptions.adaptiveHistory, config.baselineId)) {
    const savedRoutine = Object.values(programs)
      .flatMap((program) => program.sessions)
      .find((session) =>
        session.exercises.some(
          (e) => e instanceof WeightedExerciseBlueprint && e.adaptiveProgression?.slotId === config.slotId,
        ),
      );
    options = {
      ...adaptiveOptions,
      adaptiveHistory: adaptiveDraftHistory(adaptiveOptions.adaptiveHistory, [weighted], savedRoutine?.exercises ?? []),
    };
  }
  const nextExercise = nextRecordedExercise(weighted, weighted.progressionKey(), latest, unit, options);
  const weightKnown =
    weighted.resistance !== 'none' &&
    last instanceof RecordedWeightedExercise &&
    !!last.bestSet &&
    (weighted.resistance === last.blueprint.resistance ||
      (weighted.resistance !== 'assisted' && last.blueprint.resistance !== 'assisted'));
  const startWeight = nextExercise.adaptiveAssignment
    ? adaptivePreviewWeightKnown(nextExercise, weightKnown)
      ? nextExercise.adaptiveAssignment.weight.convertTo(unit).value
      : undefined
    : weightKnown
      ? nextExercise.potentialSets[topSetIndex(nextExercise)]?.weight.convertTo(unit).value
      : undefined;
  const targets = plannedTargetsOf(weighted);
  const formattedStart =
    startWeight &&
    resistanceLoadText(
      new Weight(startWeight, unit),
      weighted.resistance,
      t('exercise.short_bodyweight.label'),
      formatWeight(startWeight),
    );
  const subtitle = formattedStart
    ? t('progression_sheet.subtitle_with_weight', { name: weighted.name, targets, weight: formattedStart })
    : t('progression_sheet.subtitle', { name: weighted.name, targets });

  return (
    <View style={{ flex: 1, backgroundColor: tokens.card }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing[3],
          paddingTop: spacing[5],
          paddingBottom: spacing[3],
          paddingHorizontal: spacing.pageHorizontalMargin,
        }}
      >
        <View accessible accessibilityRole="header" style={{ flex: 1, gap: 2 }}>
          <SurfaceText font="text-xl" weight="700" style={{ color: tokens.ink }}>
            {t('progression_sheet.title')}
          </SurfaceText>
          <SurfaceText font="text-sm" numberOfLines={2} style={{ color: tokens.muted }}>
            {subtitle}
          </SurfaceText>
        </View>
        <HeaderPillButton
          testID="progression-done"
          label={t('progression_sheet.done.button')}
          onPress={() => {
            if (!closing) {
              setClosing(true);
              back();
            }
          }}
        />
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: spacing.pageHorizontalMargin,
          paddingBottom: insets.bottom + spacing[6],
        }}
      >
        <ProgressionSheetContent
          exercise={weighted}
          fallbackStep={weightStepFor(
            equipmentClassOf(catalog[weighted.exerciseId]?.equipment ?? null),
            unit,
            weighted.weightIncrement,
          )}
          formatStep={formatWeight}
          formatWeight={formatWeight}
          nextExercise={nextExercise}
          weightKnown={weightKnown}
          unit={unit}
          suggestedWeight={suggestedWeight}
          equipment={adaptiveEquipmentFor(weighted, options)}
          onAdaptiveChange={
            routine === '1'
              ? (adaptiveProgression) =>
                  updateExerciseEdit(editId ?? '', (current) =>
                    current instanceof WeightedExerciseBlueprint ? current.with({ adaptiveProgression }) : current,
                  )
              : undefined
          }
          onChange={(progression) =>
            updateExerciseEdit(editId ?? '', (current) =>
              current instanceof WeightedExerciseBlueprint ? current.with({ progression }) : current,
            )
          }
        />
      </ScrollView>
    </View>
  );
}
