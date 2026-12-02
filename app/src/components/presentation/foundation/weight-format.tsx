import { ColorChoice, font, FontChoice, fontFamily, numberStyle, useAppTheme } from '@/hooks/useAppTheme';
import type { Resistance } from '@/models/blueprint-models';
import { resistanceLoadText, bodyweightPrefix, shortFormatWeightUnit, Weight } from '@/models/weight';
import { localeFormatBigNumber } from '@/utils/locale-bignumber';
import { useTranslate } from '@tolgee/react';
import { Text, TextStyle } from 'react-native';

interface WeightFormatProps {
  weight: Weight | undefined;

  /** When set, the weight is the added/assisted load on top of bodyweight, shown as `BW`, `BW +10 kg`, `BW −20 kg`. */
  usesBodyweight?: boolean;
  resistance?: Resistance;
  fontSize?: FontChoice;
  color?: ColorChoice;
  fontWeight?: TextStyle['fontWeight'];
  decimalPlaces?: number;
}
export default function WeightFormat(props: WeightFormatProps) {
  const { t } = useTranslate();
  const { colors } = useAppTheme();
  const value = props.weight?.value.decimalPlaces(props.decimalPlaces ?? 4);
  const style = {
    display: 'flex',
    alignItems: 'center',
    flexDirection: 'row',
    fontFamily: fontFamily.text,
    color: colors[props.color ?? 'onSurface'],
    fontWeight: props.fontWeight,
    ...(props.fontSize ? { ...font[props.fontSize] } : undefined),
  } as const;

  const label = t('exercise.short_bodyweight.label');
  const resistance = props.resistance ?? (props.usesBodyweight ? 'bodyweight' : undefined);
  const relative = resistance === 'bodyweight' || resistance === 'assisted';
  if (relative && (!value || value.isZero())) {
    return <Text style={style}>{label}</Text>;
  }

  // Only the digits go in the number family; the bodyweight prefix and the unit stay in Geist.
  return (
    <Text style={style}>
      {relative && value ? (resistance === 'assisted' ? `${label} -` : bodyweightPrefix(label, value)) : null}
      <Text style={numberStyle}>{localeFormatBigNumber(value) || '-'}</Text>{' '}
      <Text style={{ fontSize: 12 }}>{shortFormatWeightUnit(props.weight?.unit)}</Text>
    </Text>
  );
}

/**
 * {@link WeightFormat} as one plain string, for text that can't nest it (a translated template):
 * `60 kg`, or on bodyweight `BW`, `BW +10 kg`, `BW -20 kg`.
 */
export function formatWeightText(weight: Weight): string;
export function formatWeightText(
  weight: Weight,
  resistance: Resistance | boolean | undefined,
  bodyweightLabel: string,
): string;
export function formatWeightText(weight: Weight, resistance?: Resistance | boolean, bodyweightLabel = ''): string {
  // Spaced like WeightFormat, which this sits beside on a set tile.
  const text = `${localeFormatBigNumber(weight.value)} ${shortFormatWeightUnit(weight.unit)}`;
  return resistanceLoadText(
    weight,
    resistance === true ? 'bodyweight' : resistance || undefined,
    bodyweightLabel,
    text,
  );
}
