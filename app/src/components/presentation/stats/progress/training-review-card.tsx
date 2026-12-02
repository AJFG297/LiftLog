import { ActionButton } from '@/components/presentation/foundation/action-button';
import { Card } from '@/components/presentation/foundation/card';
import { Chip } from '@/components/presentation/foundation/chip';
import { SurfaceText } from '@/components/presentation/foundation/surface-text';
import { formatHalves } from '@/components/presentation/stats/amount-format';
import { formatRepsTarget } from '@/models/blueprint-models';
import { ProgressSection } from './progress-section';
import { useRoutineDraft } from '@/components/smart/routine-draft';
import { routineEditorHref } from '@/components/smart/routines-href';
import { spacing, useAppTheme } from '@/hooks/useAppTheme';
import { useFormatDate } from '@/hooks/useFormatDate';
import { usePreferredWeightFormat } from '@/hooks/usePreferredWeightUnit';
import { useAppSelector } from '@/store';
import type { ReviewedLift } from '@/store/stats/training-review';
import type { MuscleSets } from '@/store/stats/progress-training';
import { useTranslate } from '@tolgee/react';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

export function TrainingReviewCard({
  lift,
  muscle,
  muscleLabel,
}: {
  lift: ReviewedLift;
  muscle: MuscleSets | undefined;
  muscleLabel: (muscle: string) => string;
}) {
  const { t } = useTranslate();
  const router = useRouter();
  const { tokens } = useAppTheme();
  const date = useFormatDate();
  const { unit, formatWeight } = usePreferredWeightFormat();
  const programId = useAppSelector((x) => x.program.activePlanId);
  const draft = useRoutineDraft({ programId, sessionIndex: lift.sessionIndex });
  const [recovery, setRecovery] = useState<'ready' | 'more'>();
  const load = formatWeight(lift.edit.load.convertTo(unit).value.decimalPlaces(2));
  const offer = (choice: typeof recovery) => setRecovery(recovery === choice ? undefined : choice);
  return (
    <Card style={{ gap: spacing[2] }}>
      <SurfaceText font="text-base" weight="600">
        {lift.exercise.name} · {lift.routineName}
      </SurfaceText>
      <SurfaceText font="text-sm">
        {t('progress.review.assignment.label', { sets: lift.edit.fromSets, load, reps: formatRepsTarget(lift.target) })}
      </SurfaceText>
      {[
        { day: lift.beforeDate, counts: lift.before },
        { day: lift.afterDate, counts: lift.after },
      ].map(({ day, counts }, i) => (
        <SurfaceText key={i} font="text-sm" numeric>
          {date(day, { month: 'short', day: 'numeric' })} · {counts.join(' / ')}
        </SurfaceText>
      ))}
      {muscle && (
        <SurfaceText font="text-xs" style={{ color: tokens.muted }}>
          {t('progress.review.muscle.label', {
            muscle: muscleLabel(muscle.muscle),
            sets: formatHalves(muscle.setsPerWeek),
          })}
        </SurfaceText>
      )}
      <SurfaceText font="text-sm">
        {t(
          lift.kind === 'miss'
            ? 'progress.review.miss.body'
            : lift.kind === 'gain'
              ? 'progress.review.gain.body'
              : 'progress.review.hold.body',
        )}
      </SurfaceText>
      {lift.kind === 'miss' && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Chip
              label={t('progress.review.recovered.button')}
              selected={recovery === 'ready'}
              onPress={() => offer('ready')}
            />
            <Chip
              label={t('progress.review.more_recovery.button')}
              selected={recovery === 'more'}
              onPress={() => offer('more')}
            />
          </View>
          {recovery === 'ready' && <SurfaceText font="text-sm">{t('progress.review.keep.body')}</SurfaceText>}
          {recovery === 'more' && (
            <>
              <SurfaceText font="text-sm">
                {t('progress.review.reduction.body', {
                  weight: load,
                })}
              </SurfaceText>
              <ActionButton
                variant="secondary"
                label={t(draft ? 'progress.review.open_draft.button' : 'progress.review.preview.button')}
                onPress={() =>
                  router.push(
                    routineEditorHref(programId, lift.sessionIndex, { volumeEdit: draft ? undefined : lift.edit }),
                  )
                }
              />
            </>
          )}
        </>
      )}
    </Card>
  );
}

export function TrainingReviewSection({
  children,
  hasEvidence,
  missCount = 0,
  liftCount,
}: {
  children: React.ReactNode;
  hasEvidence?: boolean;
  missCount?: number;
  liftCount?: number;
}) {
  const { t } = useTranslate();
  const [expansion, setExpansion] = useState<boolean>();
  const expanded = expansion ?? missCount > 0;
  const hasLifts = hasEvidence ?? (liftCount ?? missCount) > 0;
  return (
    <ProgressSection
      title={t('progress.review.title')}
      action={
        hasLifts
          ? {
              label: t(
                expanded
                  ? 'progress.review.hide.button'
                  : missCount > 0
                    ? 'progress.review.show_misses.button'
                    : 'progress.review.show.button',
                { count: missCount },
              ),
              onPress: () => setExpansion(!expanded),
            }
          : undefined
      }
    >
      {hasLifts ? expanded && children : <SurfaceText font="text-sm">{t('progress.review.sparse.body')}</SurfaceText>}
    </ProgressSection>
  );
}
