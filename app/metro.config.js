const { wrapWithReanimatedMetroConfig } = require('react-native-reanimated/metro-config');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.resolver.sourceExts.push('sql');

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'crypto') {
    // when importing crypto, resolve to react-native-quick-crypto
    return context.resolveRequest(context, 'react-native-quick-crypto', platform);
  }
  if (moduleName === '@react-native-vector-icons/material-design-icons' && platform === 'android') {
    // Gradle already copies MaterialDesignIcons.ttf into assets/fonts/; /static avoids
    // Metro bundling a second 1.25 MiB copy into res/raw/.
    return context.resolveRequest(context, '@react-native-vector-icons/material-design-icons/static', platform);
  }
  // otherwise chain to the standard Metro resolver.
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = wrapWithReanimatedMetroConfig(config);
