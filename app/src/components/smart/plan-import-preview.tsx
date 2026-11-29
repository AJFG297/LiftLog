import FullHeightScrollView from '@/components/layout/full-height-scroll-view';
import Menu from '@/components/presentation/foundation/menu';
import { PageActions } from '@/components/presentation/foundation/page-actions';
import { ActionButton } from '@/components/presentation/foundation/action-button';
import { SurfaceText } from '@/components/presentation/foundation/surface-text';
import { useToast } from '@/components/presentation/foundation/toast';
import SessionSummary from '@/components/presentation/summary/session-summary';
import SessionSummaryTitle from '@/components/presentation/summary/session-summary-title';
import { routineSummaryCounts } from '@/components/presentation/workout-editor/routine-summary';
import { spacing } from '@/hooks/useAppTheme';
import { useGoToRoutines } from '@/hooks/useGoToRoutines';
import { useOnDismiss } from '@/hooks/useOnDismiss';
import { usePreferredWeightUnit } from '@/hooks/usePreferredWeightUnit';
import { ProgramBlueprint, type SessionBlueprint } from '@/models/blueprint-models';
import { importScreensOnTop } from '@/models/home/go-to-routines';
import { Session } from '@/models/session-models';
import { type RootState, useAppSelector } from '@/store';
import {
  addProgramSession,
  clearPendingImport,
  linkPlanExercises,
  type PendingImport,
  savePlan,
  selectAllPrograms,
  selectPendingImport,
  updateProgram,
} from '@/store/program';
import { uuid } from '@/utils/uuid';
import { LocalDate } from '@js-joda/core';
import { useTranslate } from '@tolgee/react';
import { Stack, useNavigation } from 'expo-router';
import { Fragment, useRef, useState } from 'react';
import { type ImageSourcePropType, View } from 'react-native';
import { useDispatch, useStore } from 'react-redux';

export function PlanImportPreview({ addIcon }: { addIcon: ImageSourcePropType }) {
  const pending = useAppSelector(selectPendingImport);
  const programs = useAppSelector(selectAllPrograms);
  const activePlanId = useAppSelector((state) => state.program.activePlanId);
  const dispatch = useDispatch();
  const store = useStore<RootState>();
  const { t } = useTranslate();
  const navigation = useNavigation();
  const goToRoutines = useGoToRoutines();
  const preferredWeightUnit = usePreferredWeightUnit();
  const toast = useToast();
  const savingRef = useRef(false);
  const [selection, setSelection] = useState<{ pending: PendingImport; programId: string | null }>();
  const active = programs.find(({ id }) => id === activePlanId);
  const defaultDestination = active ?? programs[0];
  const destination =
    selection && selection.pending === pending
      ? selection.programId === null
        ? undefined
        : (programs.find(({ id }) => id === selection.programId) ?? defaultDestination)
      : defaultDestination;

  useOnDismiss(() => {
    if (pending && !savingRef.current) {
      savingRef.current = true;
      dispatch(clearPendingImport(pending));
    }
  });

  const finish = (programId: string) => {
    // Leave the import screens before the Routines stack can ask about an unsaved editor underneath.
    const count = importScreensOnTop(navigation.getState()?.routes ?? []);
    if (count > 0) {
      navigation.dispatch({ type: 'POP', payload: { count } });
    }
    goToRoutines(programId);
  };

  const confirm = () => {
    if (!pending || savingRef.current || selectPendingImport(store.getState()) !== pending) {
      return false;
    }
    savingRef.current = true;
    dispatch(clearPendingImport(pending));
    return true;
  };

  const save = (programBlueprint: ProgramBlueprint) => {
    if (!confirm()) {
      return;
    }
    const programId = uuid();
    dispatch(savePlan({ programId, programBlueprint }));
    dispatch(linkPlanExercises({ programId }));
    finish(programId);
  };

  const addToProgram = (routine: SessionBlueprint, programId: string, programName: string) => {
    if (!confirm()) {
      return;
    }
    const id = uuid();
    dispatch(addProgramSession({ programId, sessionBlueprint: routine.with({ id }) }));
    dispatch(linkPlanExercises({ programId }));
    finish(programId);
    toast.show({
      message: t('plan.share.import.added.message', { routine: routine.name, program: programName }),
      action: {
        label: t('generic.undo.button'),
        onPress: () =>
          dispatch(
            updateProgram({
              programId,
              update: (program) => program.withSessions(program.sessions.filter((session) => session.id !== id)),
            }),
          ),
      },
    });
  };

  const saveAsNew = t('plan.share.import.save_new.button');
  const addTo = (name: string) => t('plan.share.import.add_to.button', { name });
  const singleSession =
    pending?.kind === 'program' && pending.programBlueprint.sessions.length === 1
      ? pending.programBlueprint.sessions[0]
      : undefined;
  const sessions =
    pending?.kind === 'program' ? pending.programBlueprint.sessions : pending ? [pending.sessionBlueprint] : [];

  return (
    <FullHeightScrollView
      floatingChildren={
        pending ? (
          <PageActions
            primaryKind="commit"
            primary={{
              label:
                pending.kind === 'program'
                  ? t('plan.import.save.button')
                  : destination
                    ? addTo(destination.program.name)
                    : saveAsNew,
              icon: addIcon,
              systemImage: 'plus',
              onPress: () => {
                if (pending.kind === 'program') {
                  save(pending.programBlueprint);
                } else if (destination) {
                  addToProgram(pending.sessionBlueprint, destination.id, destination.program.name);
                } else {
                  const routine = pending.sessionBlueprint;
                  save(new ProgramBlueprint(routine.name, [routine], LocalDate.now()));
                }
              },
            }}
            secondary={
              singleSession && active
                ? [
                    {
                      label: addTo(active.program.name),
                      icon: addIcon,
                      systemImage: 'plus',
                      onPress: () => addToProgram(singleSession, active.id, active.program.name),
                    },
                  ]
                : undefined
            }
          />
        ) : undefined
      }
    >
      <Stack.Screen
        options={{ title: t(pending?.kind === 'routine' ? 'plan.share.import.routine.title' : 'plan.import.title') }}
      />
      {pending && (
        <View style={{ gap: spacing[3], padding: spacing.pageHorizontalMargin }}>
          {pending.kind === 'program' && (
            <SurfaceText font="text-2xl" weight="bold">
              {pending.programBlueprint.name}
            </SurfaceText>
          )}
          {pending.kind === 'routine' && programs.length > 0 && (
            <View style={{ alignItems: 'flex-start' }}>
              <Menu
                size="content"
                items={[
                  ...programs.map(({ id, program }) => ({
                    key: id,
                    label: program.name,
                    selected: id === destination?.id,
                    onPress: () => setSelection({ pending, programId: id }),
                  })),
                  {
                    key: 'new-program',
                    label: saveAsNew,
                    selected: !destination,
                    onPress: () => setSelection({ pending, programId: null }),
                  },
                ]}
                trigger={(open) => (
                  <ActionButton variant="secondary" label={t('plan.share.import.destination.label')} onPress={open} />
                )}
              />
            </View>
          )}
          {sessions.map((routine, i) => {
            const session = Session.getEmptySession(routine, preferredWeightUnit);
            return (
              <Fragment key={i}>
                <SessionSummaryTitle
                  session={session}
                  byline={pending.kind === 'routine' ? routineSummaryCounts(t, routine) : undefined}
                />
                <SessionSummary session={session} />
              </Fragment>
            );
          })}
        </View>
      )}
    </FullHeightScrollView>
  );
}
