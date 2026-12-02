const { withBaseMod } = require('@expo/config-plugins');

function withWriteOnlyHealthKit(config) {
  // HealthKit adds the read description in its Info.plist mod, so run that mod first.
  return withBaseMod(config, {
    platform: 'ios',
    mod: 'infoPlist',
    async action(config) {
      const result = await config.modRequest.nextMod(config);
      delete result.modResults.NSHealthShareUsageDescription;
      return result;
    },
  });
}

module.exports = withWriteOnlyHealthKit;
