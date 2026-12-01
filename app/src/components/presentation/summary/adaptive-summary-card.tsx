import { SurfaceText } from '@/components/presentation/foundation/surface-text';
import { Card } from '@/components/presentation/foundation/card';
import { spacing, useAppTheme } from '@/hooks/useAppTheme';
import { useTranslate } from '@tolgee/react';
import { formatRepsTarget } from '@/models/blueprint-models';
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
  olderComparison,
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
  olderComparison?: React.ReactNode;
}) {
  const { tokens } = useAppTheme();
  const { t } = useTranslate();
  return (
    <Card testID="adaptive-summary" style={{ gap: spacing[1] }}>
      <SurfaceText font="text-lg" weight="700" accessibilityRole="header" style={{ color: tokens.ink }}>
        {exerciseName}
      </SurfaceText>
      <SurfaceText font="text-sm">
        {t('adaptive.issued.body', {
          weight: issued.weight.convertTo(unit).shortLocaleFormat(2),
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
            weight: issued.weight.convertTo(unit).shortLocaleFormat(2),
          })}
        </SurfaceText>
      ) : currentReps !== undefined && issued.sourceWorkoutId && !issued.appliedIncrement ? (
        olderComparison
      ) : null}
      {target ? (
        <>
          <SurfaceText font="text-base" weight="600">
            {t('adaptive.next.body', {
              routine: nextRoutineName,
              target: targetLabel(t, target, false, unit),
            })}
          </SurfaceText>
          <SurfaceText font="text-sm">{targetReasonText(t, target.reason, 'short')}</SurfaceText>
        </>
      ) : null}
    </Card>
  );
}
