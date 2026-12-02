type PreviousResistance = 'none' | 'external' | 'bodyweight';

export function allowAssistedResistance<T extends { resistance: PreviousResistance }>(
  exercise: T,
): Omit<T, 'resistance'> & { resistance: PreviousResistance | 'assisted' } {
  const { resistance, ...rest } = exercise;
  return { ...rest, resistance };
}
