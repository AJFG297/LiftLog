import { expect, it } from 'vitest';
import { warmupLoadTypesFor } from '@/models/blueprint-models';
import { blueprintsForPick } from '@/models/exercise-pick';
import { assistedLoadText, Weight } from '@/models/weight';

it('defaults stand-alone assisted names to assisted resistance', () => {
  const names = ['Band Assisted Pull-Up', 'ASSISTED DIP', 'Unassisted Pull-Up', 'Bench Press'];
  const picked = names.map((name) => ({ id: name, name }));
  expect(blueprintsForPick(picked, false).map((plan) => plan.resistance)).toEqual([
    'assisted',
    'assisted',
    'external',
    'external',
  ]);
});

it('supports absolute assisted warm-ups and formats zero assistance as bodyweight', () => {
  expect(warmupLoadTypesFor('assisted')).toEqual(['absolute']);
  expect(assistedLoadText(new Weight(20, 'kilograms'), 'BW', '20 kg')).toBe('BW -20 kg');
  expect(assistedLoadText(new Weight(0, 'kilograms'), 'BW', '0 kg')).toBe('BW');
});
