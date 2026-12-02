import { isNotNullOrUndefined } from '@/utils/null';
import { attemptHealthOperations, HealthExportService as HES } from './health-export-service-shared';
import { RecordedCardioExercise, RecordedExercise, RecordedWeightedExercise, Session } from '@/models/session-models';
import { convert } from '@js-joda/core';
import {
  isHealthDataAvailable,
  QuantitySampleForSaving,
  requestAuthorization,
  saveQuantitySample,
  saveWorkoutSample,
  deleteObjects,
  WorkoutActivityType,
  ComparisonPredicateOperator,
  authorizationStatusFor,
  AuthorizationStatus,
} from '@kingstinct/react-native-healthkit';
import { match, P } from 'ts-pattern';
import { WeightUnit } from '@/models/weight';

export class HealthExportService implements HES {
  canExport() {
    return isHealthDataAvailable();
  }

  async deleteWorkout(workoutId: string): Promise<void> {
    if (!this.canExport()) {
      return;
    }

    const { canShareBodyweight, canShareWorkout } = this.getWriteAuthorization();
    await attemptHealthOperations(
      async () => {
        if (canShareWorkout) await this.deleteSamples('HKWorkoutTypeIdentifier', workoutId);
      },
      async () => {
        if (canShareBodyweight) await this.deleteSamples('HKQuantityTypeIdentifierBodyMass', workoutId);
      },
    );
  }

  private async deleteSamples(type: 'HKWorkoutTypeIdentifier' | 'HKQuantityTypeIdentifierBodyMass', workoutId: string) {
    await deleteObjects(type, {
      metadata: {
        withMetadataKey: 'workoutId',
        operatorType: ComparisonPredicateOperator.equalTo,
        value: workoutId,
      },
    });
  }

  async exportWorkout(workout: Session): Promise<void> {
    if (!this.canExport()) {
      return;
    }
    const { startTime, endTime } = workout;
    if (!workout.hasLoggedAnySet || !startTime || !endTime) {
      return;
    }
    const { canShareBodyweight, canShareWorkout } = this.getWriteAuthorization();
    const workoutEndTime = endTime.isAfter(startTime) ? endTime : startTime.plusSeconds(1);

    await attemptHealthOperations(
      async () => {
        if (!canShareWorkout) return;
        await this.deleteSamples('HKWorkoutTypeIdentifier', workout.id);
        const exerciseQuantities = workout.recordedExercises
          .filter((x) => x.hasLoggedAnySet)
          .map(toQuantitySampleForSaving)
          .filter(isNotNullOrUndefined);
        await saveWorkoutSample(
          WorkoutActivityType.functionalStrengthTraining,
          exerciseQuantities,
          // Warm-ups included: they are part of the time spent training.
          convert(startTime.toInstant()).toDate(),
          convert(workoutEndTime.toInstant()).toDate(),
          { energyBurned: calculateEnergyBurnedKcal(workout) },
          { workoutId: workout.id, title: workout.blueprint.name },
        );
      },
      async () => {
        if (!canShareBodyweight) return;
        await this.deleteSamples('HKQuantityTypeIdentifierBodyMass', workout.id);
        if (!workout.bodyweight || workout.bodyweight.unit === 'nil') return;
        const time = convert(endTime.toInstant()).toDate();
        await saveQuantitySample(
          'HKQuantityTypeIdentifierBodyMass',
          toHealthKitUnit(workout.bodyweight.unit),
          workout.bodyweight.value.toNumber(),
          time,
          time,
          {
            // @ts-expect-error -- HealthKit accepts custom metadata keys.
            workoutId: workout.id,
          },
        );
      },
    );
  }

  async requestPermission(): Promise<boolean> {
    try {
      if (!this.canExport()) return false;
      await requestAuthorization({
        toShare: ['HKWorkoutTypeIdentifier', 'HKQuantityTypeIdentifierBodyMass'],
      });
      const { canShareBodyweight, canShareWorkout } = this.getWriteAuthorization();
      return canShareWorkout || canShareBodyweight;
    } catch {
      return false;
    }
  }

  private getWriteAuthorization() {
    return {
      canShareBodyweight:
        authorizationStatusFor('HKQuantityTypeIdentifierBodyMass') === AuthorizationStatus.sharingAuthorized,
      canShareWorkout: authorizationStatusFor('HKWorkoutTypeIdentifier') === AuthorizationStatus.sharingAuthorized,
    };
  }
}

function toQuantitySampleForSaving(exercise: RecordedExercise): QuantitySampleForSaving | undefined {
  return match(exercise)
    .with(P.instanceOf(RecordedWeightedExercise), toWeightedQuantitySampleForSaving)
    .with(P.instanceOf(RecordedCardioExercise), toCardioExerciseQuantitySampleForSaving)
    .exhaustive();
}

function toWeightedQuantitySampleForSaving(_exercise: RecordedWeightedExercise): QuantitySampleForSaving | undefined {
  return undefined;
}

// There's a world where we do heuristics or otherwise to match to apple types
function toCardioExerciseQuantitySampleForSaving(
  _exercise: RecordedCardioExercise,
): QuantitySampleForSaving | undefined {
  return undefined;
}

function toHealthKitUnit(unit: Exclude<WeightUnit, 'nil'>): 'lb' | 'kg' {
  return match(unit)
    .with('kilograms', () => 'kg' as const)
    .with('pounds', () => 'lb' as const)
    .exhaustive();
}

function calculateEnergyBurnedKcal(workout: Session): number {
  const MET_STRENGTH_TRAINING = 3.5;
  const DEFAULT_BODYWEIGHT_KG = 70;

  const duration = workout.duration;
  if (!duration) return 0;

  const durationHours = duration.toMinutes() / 60;

  let bodyweightKg = DEFAULT_BODYWEIGHT_KG;
  if (workout.bodyweight && workout.bodyweight.unit !== 'nil') {
    bodyweightKg = workout.bodyweight.convertTo('kilograms').value.toNumber();
  }

  return MET_STRENGTH_TRAINING * bodyweightKg * durationHours;
}
