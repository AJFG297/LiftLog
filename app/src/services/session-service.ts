import { SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { findRoutineIndex, liveRoutineIdsOf } from '@/models/routine-identity';
import { WeightUnit } from '@/models/weight';
import { Session } from '@/models/session-models';
import type { CarryOverOptions, LatestByLineage } from '@/models/session-models/carry-over';
import { nextSessionExercises } from '@/models/session-models/next-exercise';
import { repeatBlueprint } from '@/models/workout-detail';
import type { WorkoutRepository } from '@/services/workout-repository';
import type { RootState } from '@/store';
import { selectActiveSession, selectLatestExercises, selectAdaptiveOptions } from '@/store/stored-sessions';
import { uuid } from '@/utils/uuid';
import { LocalDate } from '@js-joda/core';

/** What {@link SessionService} reads of the workout tables: where the plan is up to. */
export type PlanPositionSource = Pick<WorkoutRepository, 'latestPlanned'>;

export class SessionService {
  constructor(
    private workoutRepository: PlanPositionSource,
    private getState: () => RootState,
  ) {}

  async *getUpcomingSessions(
    sessionBlueprints: SessionBlueprint[],
    latestExercises: LatestByLineage,
  ): AsyncIterableIterator<Session> {
    const currentState = this.getState();
    const currentSession = selectActiveSession(currentState);

    const firstSessionBlueprint = sessionBlueprints[0];
    if (!firstSessionBlueprint) {
      return;
    }
    await yieldToEventLoop();

    let latestSession = currentSession ?? (await this.workoutRepository.latestPlanned());

    await yieldToEventLoop();
    // Track the plan position by index so progression walks the plan in order.
    // Matching only by name would stall on duplicate-named workouts, always
    // resolving to the first one and never advancing past it.
    let index: number;
    if (!latestSession) {
      latestSession = this.createNewSession(firstSessionBlueprint, latestExercises);
      index = 0;
      yield latestSession;
    } else {
      const savedPrograms = currentState.program?.savedPrograms;
      const liveRoutineIds = savedPrograms ? new Set(liveRoutineIdsOf(Object.values(savedPrograms))) : undefined;
      index = findRoutineIndex(sessionBlueprints, latestSession.blueprint, liveRoutineIds);
    }

    while (true) {
      index = (index + 1) % sessionBlueprints.length;
      latestSession = this.createNewSession(sessionBlueprints[index]!, latestExercises).with({
        bodyweight: latestSession.bodyweight,
      });
      yield latestSession;
    }
  }

  public hydrateSessionFromBlueprint(
    blueprint: SessionBlueprint,
    latestExercises: LatestByLineage,
    options?: CarryOverOptions,
  ): Session {
    return this.createNewSession(blueprint, latestExercises, options);
  }

  /**
   * A past workout to do again: its structure and rep targets as they were that day (see `repeatBlueprint`),
   * opened on the latest numbers in the store's carry-over cache and progression exactly as starting it as
   * a routine would, not on that day's weights. Nothing is logged. The bodyweight is the workout's own.
   */
  public repeatSession(session: Session): Session {
    return this.createNewSession(repeatBlueprint(session), selectLatestExercises(this.getState())).with({
      bodyweight: session.bodyweight,
    });
  }

  private createNewSession(
    sessionBlueprint: SessionBlueprint,
    latestRecordedExercises: LatestByLineage,
    options?: CarryOverOptions,
  ): Session {
    const state = this.getState();
    if (
      !options &&
      sessionBlueprint.exercises.some(
        (exercise) => exercise instanceof WeightedExerciseBlueprint && exercise.adaptiveProgression,
      )
    ) {
      options = selectAdaptiveOptions(state);
    }
    return new Session(
      uuid(),
      sessionBlueprint,
      nextSessionExercises(sessionBlueprint, latestRecordedExercises, this.getDefaultWeightUnit(), {
        ...options,
        scaleWarmupsWithWorkingWeight: state.settings.scaleWarmupsWithWorkingWeight,
      }),
      LocalDate.now(),
      undefined,
      undefined,
    );
  }

  private getDefaultWeightUnit(): WeightUnit {
    return this.getState().settings.useImperialUnits ? 'pounds' : 'kilograms';
  }
}

// Helper function to yield control back to the event loop
const yieldToEventLoop = () => new Promise((resolve) => setTimeout(resolve, 5));
