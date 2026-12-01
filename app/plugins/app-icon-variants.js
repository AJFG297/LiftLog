const fs = require('node:fs');
const path = require('node:path');
const {
  AndroidConfig,
  IOSConfig,
  withAndroidColors,
  withAndroidManifest,
  withDangerousMod,
  withXcodeProject,
} = require('@expo/config-plugins');

/*
  Ships the alternate app icons listed in brand-icons.json, so ForzaAppIcon can switch between them.

  Android: one <activity-alias> of MainActivity per icon owns the launcher entry, and only the default
  is enabled in the manifest. MainActivity itself keeps every other intent filter (deep links, files,
  Health Connect), so links still open it whichever alias is enabled.

  iOS: one extra app icon set per alternate, included in the build with
  ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS.
 */

const catalog = require('../brand-icons.json');

const MAIN_ACTIVITY = '.MainActivity';
const ALIAS_PREFIX = '.MainActivityIcon';
const MAIN_ACTION = 'android.intent.action.MAIN';
const LAUNCHER_CATEGORY = 'android.intent.category.LAUNCHER';

function defaultVariant(iconCatalog) {
  const variant = iconCatalog.variants.find((candidate) => candidate.key === iconCatalog.defaultKey);
  if (!variant) {
    throw new Error(`brand-icons.json: default icon "${iconCatalog.defaultKey}" is not a variant`);
  }
  return variant;
}

function alternates(iconCatalog) {
  return iconCatalog.variants.filter((variant) => variant.key !== iconCatalog.defaultKey);
}

function hasCustomForeground(iconCatalog, variant) {
  return variant.foreground !== defaultVariant(iconCatalog).foreground;
}

function isLauncherFilter(filter) {
  const actions = (filter.action ?? []).map((action) => action.$['android:name']);
  const categories = (filter.category ?? []).map((category) => category.$['android:name']);
  return actions.includes(MAIN_ACTION) && categories.includes(LAUNCHER_CATEGORY);
}

/**
 * Moves the launcher entry from MainActivity onto one alias per icon in place. Idempotent: running it
 * twice gives the same manifest.
 */
function applyIconAliases(manifest, iconCatalog = catalog) {
  const application = manifest.manifest.application?.[0];
  const mainActivity = application?.activity?.find((activity) => activity.$['android:name'] === MAIN_ACTIVITY);
  if (!application || !mainActivity) {
    throw new Error('app-icon-variants: AndroidManifest.xml has no .MainActivity');
  }

  mainActivity['intent-filter'] = (mainActivity['intent-filter'] ?? []).filter((filter) => !isLauncherFilter(filter));

  const ourAliases = new Set(iconCatalog.variants.map((variant) => variant.androidAlias));
  const otherAliases = (application['activity-alias'] ?? []).filter((alias) => {
    const name = alias.$['android:name'];
    return !ourAliases.has(name) && !name.startsWith(ALIAS_PREFIX);
  });

  const iconAliases = iconCatalog.variants.map((variant) => {
    const isDefault = variant.key === iconCatalog.defaultKey;
    const icon = isDefault ? 'ic_launcher' : `ic_launcher_${variant.key}`;
    return {
      $: {
        'android:name': variant.androidAlias,
        'android:enabled': isDefault ? 'true' : 'false',
        'android:exported': 'true',
        'android:label': '@string/app_name',
        'android:icon': `@mipmap/${icon}`,
        'android:roundIcon': `@mipmap/${icon}_round`,
        'android:targetActivity': MAIN_ACTIVITY,
      },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': MAIN_ACTION } }],
          category: [{ $: { 'android:name': LAUNCHER_CATEGORY } }],
        },
      ],
    };
  });

  application['activity-alias'] = [...otherAliases, ...iconAliases];
  return manifest;
}

function adaptiveIconXml(iconCatalog, variant) {
  const foreground = hasCustomForeground(iconCatalog, variant)
    ? `@mipmap/ic_launcher_${variant.key}_foreground`
    : '@mipmap/ic_launcher_foreground';
  return `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/iconBackground_${variant.key}"/>
    <foreground android:drawable="${foreground}"/>
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>
`;
}

function withIconColors(config) {
  return withAndroidColors(config, (config) => {
    for (const variant of alternates(catalog)) {
      config.modResults = AndroidConfig.Colors.assignColorValue(config.modResults, {
        name: `iconBackground_${variant.key}`,
        value: variant.background,
      });
    }
    return config;
  });
}

function withIconResources(config) {
  return withDangerousMod(config, [
    'android',
    (config) => {
      const projectRoot = config.modRequest.projectRoot;
      const res = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res');
      const anydpi = path.join(res, 'mipmap-anydpi-v26');
      const xxxhdpi = path.join(res, 'mipmap-xxxhdpi');
      fs.mkdirSync(anydpi, { recursive: true });
      fs.mkdirSync(xxxhdpi, { recursive: true });
      const asset = (name) => path.join(projectRoot, 'assets/app-icons', name);

      for (const variant of alternates(catalog)) {
        if (hasCustomForeground(catalog, variant)) {
          fs.copyFileSync(
            asset(`icon-foreground-${variant.key}.png`),
            path.join(xxxhdpi, `ic_launcher_${variant.key}_foreground.png`),
          );
        }
        // Launchers before Android 8 have no adaptive icons and use these flat ones.
        for (const suffix of ['', '_round']) {
          fs.copyFileSync(
            asset(`icon-${variant.key}-legacy.png`),
            path.join(xxxhdpi, `ic_launcher_${variant.key}${suffix}.png`),
          );
          fs.writeFileSync(
            path.join(anydpi, `ic_launcher_${variant.key}${suffix}.xml`),
            adaptiveIconXml(catalog, variant),
          );
        }
      }
      return config;
    },
  ]);
}

function withIconAliases(config) {
  return withAndroidManifest(config, (config) => {
    config.modResults = applyIconAliases(config.modResults);
    return config;
  });
}

// Matches the Contents.json Expo writes for the primary AppIcon.appiconset.
const IOS_ICONSET_CONTENTS = {
  images: [{ filename: 'App-Icon-1024x1024@1x.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }],
  info: { version: 1, author: 'expo' },
};

function withIosIconSets(config) {
  return withDangerousMod(config, [
    'ios',
    (config) => {
      const projectName = config.modRequest.projectName;
      const assetCatalog = path.join(config.modRequest.platformProjectRoot, projectName, 'Images.xcassets');
      for (const variant of alternates(catalog)) {
        const iconSet = path.join(assetCatalog, `${variant.iosIconName}.appiconset`);
        fs.mkdirSync(iconSet, { recursive: true });
        fs.copyFileSync(
          path.join(config.modRequest.projectRoot, 'assets/app-icons', `icon-${variant.key}.png`),
          path.join(iconSet, 'App-Icon-1024x1024@1x.png'),
        );
        fs.writeFileSync(path.join(iconSet, 'Contents.json'), JSON.stringify(IOS_ICONSET_CONTENTS, null, 2));
      }
      return config;
    },
  ]);
}

function withIncludeAllAppIcons(config) {
  return withXcodeProject(config, (config) => {
    const project = config.modResults;
    const targets = Object.entries(project.pbxNativeTargetSection()).filter(
      ([key, target]) =>
        !key.endsWith('_comment') &&
        String(target.productType).replace(/"/g, '') === 'com.apple.product-type.application',
    );
    for (const [, target] of targets) {
      for (const [, buildConfig] of IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
        project,
        target.buildConfigurationList,
      )) {
        buildConfig.buildSettings.ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS = 'YES';
      }
    }
    return config;
  });
}

function withAppIconVariants(config) {
  config = withIconColors(config);
  config = withIconResources(config);
  config = withIconAliases(config);
  config = withIosIconSets(config);
  config = withIncludeAllAppIcons(config);
  return config;
}

module.exports = withAppIconVariants;
module.exports.applyIconAliases = applyIconAliases;
