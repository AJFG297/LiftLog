import { applyHistoryImport, reconcileHistoryMerge } from '@/store/history-import-actions';
import { applySessionBlueprintDiff, PlanDiff } from '@/models/blueprint-diff';
import {
  ProgramBlueprint,
  SessionBlueprint,
  WeightedExerciseBlueprint,
  withAssignedRoutineIds,
} from '@/models/blueprint-models';
import { uuid } from '@/utils/uuid';
import { copyAdaptiveBlueprint, reconcileAdaptiveBlueprint } from '@/models/session-models/adaptive-progression';
import { findRoutineIndex, liveRoutineIdsOf } from '@/models/routine-identity';
import { RemoteData } from '@/models/remote';
import { EmptySession, Session } from '@/models/session-models';
import { createAction, createSelector, createSlice, isDraft, original, PayloadAction } from '@reduxjs/toolkit';
import Enumerable from 'linq';

/** Addresses one workout of one plan, which is how the workout editor screens identify what they edit. */
export type ProgramSessionLocation = {
  programId: string;
  sessionIndex: number;
};

function assignRoutineIds(programs: { [programId: string]: ProgramBlueprint }) {
  return Object.fromEntries(Object.entries(programs).map(([id, program]) => [id, withAssignedRoutineIds(program)]));
}

/** Preserve a saved slot through edits and moves. A new routine or a duplicate slot starts independently. */
function reconcileProgramSlots(previous: ProgramBlueprint | undefined, next: ProgramBlueprint): ProgramBlueprint {
  const sessions = next.sessions.map((routine) => {
    const before = previous?.sessions.find((candidate) => candidate.id === routine.id);
    if (before === routine) return routine;
    const seen = new Set<string>();
    const exercises = routine.exercises.map((exercise) => {
      if (!(exercise instanceof WeightedExerciseBlueprint) || !exercise.adaptiveProgression) return exercise;
      const slotId = exercise.adaptiveProgression.slotId;
      if (!before || seen.has(slotId)) return copyAdaptiveBlueprint(exercise);
      seen.add(slotId);
      const old = before.exercises.find(
        (item) => item instanceof WeightedExerciseBlueprint && item.adaptiveProgression?.slotId === slotId,
      );
      if (!(old instanceof WeightedExerciseBlueprint)) return copyAdaptiveBlueprint(exercise);
      return reconcileAdaptiveBlueprint(old, exercise);
    });
    return exercises.some((exercise, index) => exercise !== routine.exercises[index])
      ? routine.with({ exercises })
      : routine;
  });
  return sessions.some((session, index) => session !== next.sessions[index]) ? next.with({ sessions }) : next;
}

function updateProgramIn(
  state: { savedPrograms: { [programId: string]: unknown } },
  programId: string,
  update: (program: ProgramBlueprint) => ProgramBlueprint,
) {
  const program = state.savedPrograms[programId] as ProgramBlueprint | undefined;
  if (!program) {
    return;
  }
  state.savedPrograms[programId] = reconcileProgramSlots(program, update(program));
}

/** What it takes to put a routine update from the sheet back and ask again. */
export interface RoutineUpdateUndo {
  programId: string;
  /** The whole program as it was before the update. */
  before: ProgramBlueprint;
  /** The diff the sheet showed and the rows left unticked, so it reopens as the lifter left it. */
  planDiff: PlanDiff;
  unticked: string[];
  /** The sheet was opened over the workout summary, which shows the receipt inline. */
  overSummary: boolean;
}

/** The confirmation the workout summary shows, with Undo, after its sheet updated a routine. */
export interface RoutineUpdateReceipt {
  message: string;
  undo: RoutineUpdateUndo | undefined;
}

export type PendingImport =
  | { kind: 'program'; programBlueprint: ProgramBlueprint }
  | { kind: 'routine'; sessionBlueprint: SessionBlueprint };

interface ProgramState {
  readonly isHydrated: boolean;
  readonly activePlanId: string;
  readonly upcomingSessions: RemoteData<readonly Session[]>;
  readonly savedPrograms: {
    readonly [programId: string]: ProgramBlueprint;
  };
  /** A plan or routine awaiting the user's confirmation to save. */
  readonly pendingImport?: PendingImport;
  /** How a just-finished session differs from the plan, awaiting the user's decision in /diff-save. */
  readonly pendingPlanDiff?: PlanDiff;
  /** Rows of `pendingPlanDiff` to show unticked, when the sheet is reopened by an Undo. */
  readonly pendingPlanDiffUnticked?: string[];
  readonly routineUpdateReceipt?: RoutineUpdateReceipt;
}

const initialState: ProgramState = {
  isHydrated: false,
  activePlanId: '00000000-0000-0000-0000-000000000000',
  upcomingSessions: RemoteData.notAsked(),
  savedPrograms: {},
};

const programSlice = createSlice({
  name: 'program',
  initialState,
  reducers: {
    setIsHydrated(state, action: PayloadAction<boolean>) {
      state.isHydrated = action.payload;
    },

    setUpcomingSessions(state, action: PayloadAction<RemoteData<readonly Session[]>>) {
      state.upcomingSessions = action.payload;
    },

    setProgramSessions(
      state,
      action: PayloadAction<{
        programId: string;
        sessionBlueprints: SessionBlueprint[];
      }>,
    ) {
      updateProgramIn(state, action.payload.programId, (program) =>
        program.withSessions(action.payload.sessionBlueprints),
      );
    },

    restoreDeletedRoutine(state, action: PayloadAction<ProgramSessionLocation & { routine: SessionBlueprint }>) {
      const { programId, sessionIndex, routine } = action.payload;
      const program = state.savedPrograms[programId];
      if (!(program instanceof ProgramBlueprint) || program.sessions.some((session) => session.id === routine.id))
        return;
      const sessions = [...program.sessions];
      sessions.splice(sessionIndex, 0, routine);
      state.savedPrograms[programId] = program.withSessions(sessions);
    },

    /** Applies an arbitrary edit to a plan, addressed by id so it cannot land on the wrong one. */
    updateProgram(
      state,
      action: PayloadAction<{
        programId: string;
        update: (program: ProgramBlueprint) => ProgramBlueprint;
      }>,
    ) {
      updateProgramIn(state, action.payload.programId, action.payload.update);
    },

    applyDiffToPlan(state, action: PayloadAction<PlanDiff>) {
      const liveRoutineIds = new Set(liveRoutineIdsOf(Object.values(state.savedPrograms)));
      updateProgramIn(state, action.payload.programId, (program) => {
        if (action.payload.type === 'add') {
          return program.withAddedSession(applySessionBlueprintDiff(EmptySession.blueprint, action.payload.diff));
        }
        // The plan can have been edited between the diff being computed and the user confirming it, so
        // find the routine again: its id, then its name when unstamped or deleted.
        const { originalSession } = action.payload.diff;
        const index = findRoutineIndex(program.sessions, originalSession, liveRoutineIds);
        return program.withSession(index, (session) => applySessionBlueprintDiff(session, action.payload.diff));
      });
    },

    setProgramSession(
      state,
      action: PayloadAction<{
        programId: string;
        sessionIndex: number;
        sessionBlueprint: SessionBlueprint;
      }>,
    ) {
      updateProgramIn(state, action.payload.programId, (program) =>
        program.withSession(action.payload.sessionIndex, (current) => {
          const next = action.payload.sessionBlueprint;
          return next.id ? next : next.with({ id: current.id });
        }),
      );
    },

    addProgramSession(
      state,
      action: PayloadAction<{
        programId: string;
        sessionBlueprint: SessionBlueprint;
      }>,
    ) {
      updateProgramIn(state, action.payload.programId, (program) =>
        program.withAddedSession(
          program.sessions.some((item) => item.id === action.payload.sessionBlueprint.id)
            ? action.payload.sessionBlueprint.with({ id: uuid() })
            : action.payload.sessionBlueprint,
        ),
      );
    },

    deleteSavedPlan(state, action: PayloadAction<{ programId: string }>) {
      const { [action.payload.programId]: _, ...remainingPrograms } = state.savedPrograms;
      state.savedPrograms = remainingPrograms;
    },

    setSavedPlanName(state, action: PayloadAction<{ programId: string; name: string }>) {
      updateProgramIn(state, action.payload.programId, (program) => program.withName(action.payload.name));
    },

    setSavedPlans(state, action: PayloadAction<{ [programId: string]: ProgramBlueprint }>) {
      state.savedPrograms = assignRoutineIds(action.payload);
    },

    upsertSavedPlans(state, action: PayloadAction<{ [programId: string]: ProgramBlueprint }>) {
      Object.entries(action.payload).forEach(
        ([id, program]) => (state.savedPrograms[id] = withAssignedRoutineIds(program)),
      );
    },

    moveSessionBlueprintUpInProgram(
      state,
      action: PayloadAction<{
        programId: string;
        sessionBlueprint: SessionBlueprint;
      }>,
    ) {
      updateProgramIn(state, action.payload.programId, (program) =>
        program.withSessionMovedUp(action.payload.sessionBlueprint),
      );
    },

    moveSessionBlueprintDownInProgram(
      state,
      action: PayloadAction<{
        programId: string;
        sessionBlueprint: SessionBlueprint;
      }>,
    ) {
      updateProgramIn(state, action.payload.programId, (program) =>
        program.withSessionMovedDown(action.payload.sessionBlueprint),
      );
    },

    setActivePlan(state, action: PayloadAction<{ activePlanId: string }>) {
      state.activePlanId = action.payload.activePlanId;
    },

    removeSessionFromProgram(
      state,
      action: PayloadAction<{
        programId: string;
        sessionBlueprint: SessionBlueprint;
      }>,
    ) {
      updateProgramIn(state, action.payload.programId, (program) =>
        program.withoutSession(action.payload.sessionBlueprint),
      );
    },

    savePlan(
      state,
      action: PayloadAction<{
        programId: string;
        programBlueprint: ProgramBlueprint;
      }>,
    ) {
      state.savedPrograms[action.payload.programId] = reconcileProgramSlots(
        state.savedPrograms[action.payload.programId] as ProgramBlueprint | undefined,
        withAssignedRoutineIds(action.payload.programBlueprint),
      );
    },

    setPendingImport(state, action: PayloadAction<PendingImport>) {
      state.pendingImport = action.payload;
    },

    clearPendingImport(state, action: PayloadAction<PendingImport>) {
      const pending = isDraft(state.pendingImport) ? original(state.pendingImport) : state.pendingImport;
      if (pending === action.payload) {
        state.pendingImport = undefined;
      }
    },

    setPendingPlanDiff(state, action: PayloadAction<PlanDiff | undefined>) {
      state.pendingPlanDiff = action.payload;
      state.pendingPlanDiffUnticked = undefined;
    },

    reopenPendingPlanDiff(state, action: PayloadAction<{ planDiff: PlanDiff; unticked: string[] }>) {
      state.pendingPlanDiff = action.payload.planDiff;
      state.pendingPlanDiffUnticked = action.payload.unticked;
    },

    /**
     * Clears the pending diff only if it is still `payload`. A sheet closing after an Undo has already
     * reopened it must not clear the diff the new sheet shows.
     */
    clearPendingPlanDiff(state, action: PayloadAction<PlanDiff>) {
      const pending = isDraft(state.pendingPlanDiff) ? original(state.pendingPlanDiff) : state.pendingPlanDiff;
      if (pending === action.payload) {
        state.pendingPlanDiff = undefined;
        state.pendingPlanDiffUnticked = undefined;
      }
    },

    setRoutineUpdateReceipt(state, action: PayloadAction<RoutineUpdateReceipt | undefined>) {
      state.routineUpdateReceipt = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder.addCase(applyHistoryImport, (state, action) => {
      const { programs, activeProgramId } = action.payload;
      const activeProgram = state.savedPrograms[state.activePlanId];
      const keepActiveProgram = Boolean(activeProgram?.sessions.length);
      const programsToUpsert =
        keepActiveProgram && Object.hasOwn(programs, state.activePlanId)
          ? Object.fromEntries(Object.entries(programs).filter(([id]) => id !== state.activePlanId))
          : programs;
      programSlice.caseReducers.upsertSavedPlans(state, { type: action.type, payload: programsToUpsert });
      if (activeProgramId && Object.hasOwn(programs, activeProgramId) && !keepActiveProgram) {
        state.activePlanId = activeProgramId;
      }
    });
    builder.addCase(reconcileHistoryMerge, (state, action) => {
      state.savedPrograms = action.payload.programs;
    });
  },
  selectors: {
    selectActiveProgram: (state: ProgramState) => state.savedPrograms[state.activePlanId]!,

    selectAllPrograms: createSelector(
      (state: ProgramState) => state.savedPrograms,
      (programMap) =>
        Enumerable.from(Object.entries(programMap))
          .select(([id, program]) => ({
            id,
            program,
          }))
          .orderBy((x) => x.program.name)
          .toArray(),
    ),
    selectLiveRoutineIds: createSelector(
      (state: ProgramState) => state.savedPrograms,
      (programMap) => liveRoutineIdsOf(Object.values(programMap)),
    ),
    selectProgram: (state: ProgramState, id: string) => state.savedPrograms[id]!,
    selectPendingImport: (state: ProgramState) => state.pendingImport,
    selectPendingPlanDiff: (state: ProgramState) => state.pendingPlanDiff,
    selectPendingPlanDiffUnticked: (state: ProgramState) => state.pendingPlanDiffUnticked,
    selectRoutineUpdateReceipt: (state: ProgramState) => state.routineUpdateReceipt,
    selectProgramSession: (state: ProgramState, location: ProgramSessionLocation) =>
      state.savedPrograms[location.programId]?.sessions[location.sessionIndex],
    selectProgramSessionExercise: (state: ProgramState, location: ProgramSessionLocation & { exerciseIndex: number }) =>
      state.savedPrograms[location.programId]?.sessions[location.sessionIndex]?.exercises[location.exerciseIndex],
    /**
     * Finds a unique name for a new workout in the given plan.
     * Will be Workout {Number} where number is the first non conflicting number after sessions.length
     */
    selectNewWorkoutName: createSelector(
      [(state: ProgramState) => state.savedPrograms, (_: ProgramState, programId: string) => programId],
      (savedPrograms, programId) => {
        const sessions = savedPrograms[programId]?.sessions ?? [];
        const existingNames = sessions.map((session) => session.name);
        let counter = sessions.length + 1;
        let proposedName = `Workout ${counter}`;

        while (existingNames.includes(proposedName)) {
          counter++;
          proposedName = `Workout ${counter}`;
        }

        return proposedName;
      },
    ),
  },
});

export const {
  setIsHydrated,
  setUpcomingSessions,
  applyDiffToPlan,
  addProgramSession,
  updateProgram,
  deleteSavedPlan,
  moveSessionBlueprintDownInProgram,
  moveSessionBlueprintUpInProgram,
  removeSessionFromProgram,
  restoreDeletedRoutine,
  savePlan,
  setActivePlan,
  setProgramSession,
  setProgramSessions,
  setSavedPlanName,
  upsertSavedPlans,
  setSavedPlans,
  setPendingImport,
  clearPendingImport,
  setPendingPlanDiff,
  reopenPendingPlanDiff,
  clearPendingPlanDiff,
  setRoutineUpdateReceipt,
} = programSlice.actions;

export const {
  selectActiveProgram,
  selectProgram,
  selectAllPrograms,
  selectLiveRoutineIds,
  selectNewWorkoutName,
  selectPendingImport,
  selectPendingPlanDiff,
  selectPendingPlanDiffUnticked,
  selectRoutineUpdateReceipt,
  selectProgramSession,
  selectProgramSessionExercise,
} = programSlice.selectors;

export const fetchUpcomingSessions = createAction('fetchUpcomingSessions');
export const initializeProgramStateSlice = createAction('initializeProgramStateSlice');
/**
 * Links a saved plan that came from outside - a plan file, the AI planner, a share, the built-in plans -
 * to the user's exercises by name, adding any it needs. Dispatch it after `savePlan`. See
 * `ExerciseResolver`.
 */
export const linkPlanExercises = createAction<{ programId: string }>('linkPlanExercises');

export const importShareText = createAction<{ text: string }>('importShareText');
export const exportPlan = createAction<{ programId: string }>('exportPlan');
export const importPlanFromPicker = createAction('importPlanFromPicker');
export const importPlanFromUri = createAction<{ uri: string }>('importPlanFromUri');
export const importPlanFromFile = createAction<{ name?: string; bytes: Uint8Array }>('importPlanFromFile');

export default programSlice.reducer;
