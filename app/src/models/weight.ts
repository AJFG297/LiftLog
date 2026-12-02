import { localeFormatBigNumber } from '@/utils/locale-bignumber';
import BigNumber from 'bignumber.js';
import { match, P } from 'ts-pattern';
import { fromBigNumberJSON, toBigNumberJSON, WeightJSON } from './storage/versions/latest';

import type { Resistance } from './blueprint-models';

// nil is special in that it basically tries to coalesce into whatever else is given
export type WeightUnit = 'kilograms' | 'pounds' | 'nil';

/** A unit a load is actually weighed in: the user's preferred unit, or the one plates come in. */
export type LoadUnit = Exclude<WeightUnit, 'nil'>;

export type PerUnit<T> = Record<LoadUnit, T>;

export class Weight {
  public value: BigNumber;

  static readonly NIL = new Weight(0, 'nil');

  constructor(
    value: BigNumber | number | string,
    public readonly unit: WeightUnit,
  ) {
    this.value = value instanceof BigNumber ? value : new BigNumber(value);
  }

  toJSON(): WeightJSON {
    return {
      unit: this.unit,
      value: toBigNumberJSON(this.value),
    };
  }

  static fromJSON(value: WeightJSON): Weight {
    return new Weight(fromBigNumberJSON(value.value), value.unit);
  }

  with(other: Partial<Weight>): Weight {
    return new Weight(other.value ?? this.value, other.unit ?? this.unit);
  }

  /**
   * Adds two weights, or a weight and a number, keeping the current unit
   */
  plus(val: Weight | BigNumber): Weight {
    if (val instanceof Weight) {
      return val.convertTo(this.unit).plus(this.value);
    }
    return new Weight(this.value.plus(val), this.unit);
  }

  abs(): Weight {
    return new Weight(this.value.abs(), this.unit);
  }

  /**
   * Subtracts two weights, or a weight and a number, keeping the current unit
   */
  minus(val: Weight | BigNumber): Weight {
    if (val instanceof Weight) {
      return this.minus(val.convertTo(this.unit).value);
    }
    return new Weight(this.value.minus(val), this.unit);
  }

  multipliedBy(val: BigNumber | number): Weight {
    return new Weight(this.value.multipliedBy(val), this.unit);
  }

  isGreaterThan(max: Weight): boolean {
    return this.convertTo(max.unit).value.isGreaterThan(max.value);
  }

  isLessThan(min: Weight): boolean {
    return this.convertTo(min.unit).value.isLessThan(min.value);
  }

  static max(...weights: Weight[]): Weight {
    let maxWeight: Weight | undefined;
    for (const weight of weights) {
      if (!maxWeight || weight.isGreaterThan(maxWeight)) {
        maxWeight = weight;
      }
    }
    if (!maxWeight) {
      throw new Error('No weights!');
    }
    return maxWeight;
  }

  static min(...weights: Weight[]): Weight {
    let min: Weight | undefined;
    for (const weight of weights) {
      if (!min || !weight.isGreaterThan(min)) {
        min = weight;
      }
    }
    if (!min) {
      throw new Error('No weights!');
    }
    return min;
  }

  equals(other: Weight, allowDifferentUnits = false): boolean {
    if (other === this) {
      return true;
    }
    if (other.unit !== this.unit) {
      return allowDifferentUnits && this.convertTo(other.unit).equals(other);
    }
    return other.value.eq(this.value);
  }

  convertTo(unit: WeightUnit): Weight {
    return match([this.unit, unit])
      .with([P._, 'nil'], () => this)
      .with(['kilograms', 'kilograms'], () => this)
      .with(['pounds', 'pounds'], () => this)
      .with(['kilograms', 'pounds'], () => new Weight(this.value.multipliedBy(2.20462), 'pounds'))
      .with(['pounds', 'kilograms'], () => new Weight(this.value.dividedBy(2.20462), 'kilograms'))
      .with(['nil', 'kilograms'], () => new Weight(this.value, 'kilograms'))
      .with(['nil', 'pounds'], () => new Weight(this.value, 'pounds'))
      .exhaustive();
  }

  shortLocaleFormat(decimalPlaces?: number) {
    return localeFormatBigNumber(this.value, decimalPlaces) + shortFormatWeightUnit(this.unit);
  }
}

export function shortFormatWeightUnit(unit: WeightUnit | undefined): string {
  return match(unit)
    .with('kilograms', () => 'kg')
    .with('pounds', () => 'lbs')
    .with('nil', () => '-')
    .with(undefined, () => '')
    .exhaustive();
}

/**
 * The added/assisted load against a bodyweight movement, given the load already formatted: `BW` for
 * none, `BW +10kg` for added. A negative (assisted) load carries its own minus sign: `BW -20kg`.
 */
export function bodyweightLoadText(weight: Weight, bodyweightLabel: string, formattedLoad: string): string {
  if (weight.value.isZero()) {
    return bodyweightLabel;
  }
  return `${bodyweightPrefix(bodyweightLabel, weight.value)}${formattedLoad}`;
}

export function resistanceLoadText(
  weight: Weight,
  resistance: Resistance | undefined,
  bodyweightLabel: string,
  formattedLoad: string,
): string {
  if (resistance === 'assisted') return assistedLoadText(weight, bodyweightLabel, formattedLoad);
  if (resistance === 'bodyweight') return bodyweightLoadText(weight, bodyweightLabel, formattedLoad);
  return formattedLoad;
}

/** Assistance is stored as a positive counterweight. */
export function assistedLoadText(weight: Weight, bodyweightLabel: string, formattedLoad: string): string {
  return weight.value.isZero() ? bodyweightLabel : `${bodyweightLabel} -${formattedLoad}`;
}

/** `BW +` before added load; a negative (assisted) load carries its own minus sign. */
export function bodyweightPrefix(label: string, value: BigNumber): string {
  return `${label} ${value.isGreaterThan(0) ? '+' : ''}`;
}
