import { encodeQrMatrix } from '@/utils/qr-code';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

interface QrCodeProps {
  value: string;
  accessibilityLabel: string;
  testID?: string;
}

export function QrCode({ value, accessibilityLabel, testID }: QrCodeProps) {
  const { size, modules } = encodeQrMatrix(value);
  const path: string[] = [];
  for (let index = 0; index < modules.length; index++) {
    if (modules[index]) {
      path.push(`M${index % size} ${Math.floor(index / size)}h1v1h-1z`);
    }
  }
  // QR readers need four white modules around the symbol, independent of the app theme.
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={{ width: '100%', maxWidth: 320, aspectRatio: 1, backgroundColor: '#FFFFFF' }}
    >
      <Svg width="100%" height="100%" viewBox={`-4 -4 ${size + 8} ${size + 8}`}>
        <Path d={path.join('')} fill="#111111" />
      </Svg>
    </View>
  );
}
