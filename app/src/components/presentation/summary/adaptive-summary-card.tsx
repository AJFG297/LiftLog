import { ActionButton } from '@/components/presentation/foundation/action-button';
import { SurfaceText } from '@/components/presentation/foundation/surface-text';
import { formatWeightText } from '@/components/presentation/foundation/weight-format';
import { Card } from '@/components/presentation/foundation/card';
import { spacing, useAppTheme } from '@/hooks/useAppTheme';
import { useTranslate } from '@tolgee/react';
import { formatRepsTarget, type Resistance } from '@/models/blueprint-models';
import type { AdaptiveAssignment } from '@/models/session-models/adaptive-progression';
import type { TodaysTarget } from '@/models/session-models/todays-target';
import type { WeightUnit } from '@/models/weight';
import { targetLabel, targetReasonText } from '@/components/presentation/live-workout/target-text';

export function AdaptiveSummaryCard({
  exerciseName,
  routineName,
  nextRoutineName,
  issued,
  actual,
  currentReps,
  previousReps,
  target,
  unit,
  resistance,
  olderComparison,
  deloadAction,
  deloadConfirmation,
}: {
  exerciseName: string;
  routineName: string;
  nextRoutineName: string;
  issued: AdaptiveAssignment;
  actual: number[];
  currentReps?: number;
  previousReps?: number;
  target?: TodaysTarget;
  unit: WeightUnit;
  resistance: Resistance;
  olderComparison?: React.ReactNode;
  deloadAction?: { label: string; onPress: () => void };
  deloadConfirmation?: string;
}) {
  const { tokens } = useAppTheme();
  const { t } = useTranslate();
  const load = issued.weight.convertTo(unit);
  const weight = formatWeightText(
    load.with({ value: load.value.decimalPlaces(2) }),
    resistance,
    t('exercise.short_bodyweight.label'),
  );
  const establishWithoutLoad = issued.reason === 'establish' && resistance === 'external' && load.value.isZero();
  return (
    <Card testID="adaptive-summary" style={{ gap: spacing[1] }}>
      <SurfaceText font="text-lg" weight="700" accessibilityRole="header" style={{ color: tokens.ink }}>
        {exerciseName}
      </SurfaceText>
      <SurfaceText font="text-sm">
        {t(establishWithoutLoad ? 'adaptive.issued.reps_only.body' : 'adaptive.issued.body', {
          weight,
          reps: formatRepsTarget(issued.reps),
          count: issued.plannedSetIds.length,
        })}
      </SurfaceText>
      {actual.length ? (
        <SurfaceText font="text-sm">{t('adaptive.logged.body', { reps: actual.join(' / ') })}</SurfaceText>
      ) : null}
      {currentReps !== undefined && previousReps !== undefined ? (
        <SurfaceText font="text-base" weight="600">
          {t('adaptive.comparison.body', {
            routine: routineName,
            previous: previousReps,
            current: currentReps,
            weight,
          })}
        </SurfaceText>
      ) : currentReps !== undefined && issued.sourceWorkoutId && !issued.appliedIncrement ? (
        olderComparison
      ) : null}
      {target && !deloadConfirmation ? (
        <>
          <SurfaceText font="text-base" weight="600">
            {t('adaptive.next.body', {
              routine: nextRoutineName,
              target: targetLabel(t, target, resistance, unit),
            })}
          </SurfaceText>
          <SurfaceText font="text-sm">{targetReasonText(t, target.reason, 'short', resistance)}</SurfaceText>
        </>
      ) : null}
      {deloadConfirmation ? (
        <SurfaceText font="text-sm" accessibilityLiveRegion="polite">
          {deloadConfirmation}
        </SurfaceText>
      ) : deloadAction ? (
        <ActionButton testID="adaptive-deload" {...deloadAction} />
      ) : null}
    </Card>
  );
}
