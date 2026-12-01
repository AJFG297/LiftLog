import type BigNumber from 'bignumber.js';

export const MAX_WHOLE_DIGITS = 4;
export const MAX_DECIMAL_DIGITS = 2;

export function isPositiveEntry(value: BigNumber): boolean {
  return value.gt(0) && value.lt(10 ** MAX_WHOLE_DIGITS) && value.eq(value.decimalPlaces(MAX_DECIMAL_DIGITS));
}
