const { withPodfile, withEntitlementsPlist } = require('expo/config-plugins');

module.exports = (config) => {
  const id = config.ios.bundleIdentifier;
  const group = 'group.' + id;
  const key = 'com.apple.security.application-groups';
  const entitlement = { [key]: [group] };
  config = withEntitlementsPlist(config, (mod) => {
    Object.assign(mod.modResults, entitlement);
    return mod;
  });
  config.extra ??= {};
  config.extra.eas ??= {};
  config.extra.eas.build = {
    experimental: {
      ios: {
        appExtensions: [
          {
            targetName: 'BloomWidgetsExtension',
            bundleIdentifier: id + '.widgets',
            entitlements: entitlement,
          },
        ],
      },
    },
  };
  // Run before CocoaPods reads targets. Xcodeproj is provided by CocoaPods.
  return withPodfile(config, (mod) => {
    const marker = '# BloomWidgetsExtension';
    const line =
      marker +
      '\nrequire_relative "../modules/bloom-widgets/extension"\nbloom_widgets(__dir__, ' +
      JSON.stringify(id) +
      ', ' +
      JSON.stringify(config.ios.appleTeamId) +
      ')';
    const src = mod.modResults.contents.replace(/# BloomWidgetsExtension\n[^\n]*\n[^\n]*\n/g, '');
    mod.modResults.contents = line + '\n' + src;
    return mod;
  });
};
