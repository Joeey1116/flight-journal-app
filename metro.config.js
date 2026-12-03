// Metro config — Expo defaults, plus a macOS-only resolver shim for the
// react-native-macos pilot (see macos/ and .github/workflows/macos-build.yml).
//
// WHY THIS FILE EXISTS: until now the project had no metro.config.js and
// Expo used its built-in defaults. This file calls getDefaultConfig(),
// which IS those defaults (SDK 57's default resolver platforms already
// include 'macos', so .macos.ts/.macos.tsx variants resolve with no
// further config). The only addition is a resolveRequest wrapper that
// activates EXCLUSIVELY for platform === 'macos' bundles:
//
//   - 'react-native' (and its subpaths) resolve to 'react-native-macos',
//     the standard react-native-macos metro mapping. react-native-macos
//     is a fork of RN 0.83 while the app runs RN 0.86 on ios/android —
//     see the version-mismatch note in the macOS workflow header.
//   - 'react-native-iap' resolves to a local inert stub: StoreKit IAP
//     has no react-native-macos build, and lib/pro.macos.ts already
//     keeps the paywall in its (current shipping) demo-mode behavior.
//     The stub exists so any shared file that still names the module
//     can resolve on macOS instead of failing the whole bundle.
//
// iOS / Android / web bundles pass through to Expo's resolver untouched.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

const MACOS_MODULE_STUBS = {
  'react-native-iap': path.resolve(__dirname, 'src/macos-stubs/react-native-iap.ts'),
};

const upstreamResolveRequest =
  typeof config.resolver.resolveRequest === 'function'
    ? config.resolver.resolveRequest
    : null;

const resolveDefault = (context, moduleName, platform) =>
  upstreamResolveRequest
    ? upstreamResolveRequest(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);

const RNSCREENS_MACOS_STUB = path.resolve(
  __dirname,
  'src/macos-stubs/rnscreens-tabs.tsx',
);

// tvOS stubs (Dec 3, 2026): when EXPO_TV=1 the bundle being produced IS
// the tvOS bundle (Metro still calls the platform "ios" — the
// react-native-tvos bundle script maps appletvos to BUNDLE_PLATFORM
// "ios", so the env var is the only reliable signal). expo-notifications
// has no tvOS native module, and its JS barrel eagerly evaluates
// PushTokenManager.native.js, whose top-level
// requireNativeModule('ExpoPushTokenManager') threw an UNHANDLED fatal
// at launch — Flight Journal tvOS 1.0 (1007) was rejected under
// Guideline 2.1(a) for exactly this, and the tvOS simulator diagnostic
// reproduced it verbatim ("Cannot find native module
// 'ExpoPushTokenManager'", RCTFatalException). lib/notifications.ts
// only ever lazy-imports the package inside try/catch, but the barrel
// still got evaluated at startup — the dynamic-import design alone did
// NOT protect the tvOS build. Resolving the package to the inert stub
// keeps its JS out of the tvOS bundle entirely (the same fix that
// cleared Rewards, Main and Motivation tvOS on Dec 3). iOS/Android/
// macOS builds never set EXPO_TV, so they resolve the real package.
const TVOS_MODULE_STUBS = {
  'expo-notifications': path.resolve(
    __dirname,
    'src/tvos-stubs/expo-notifications.ts',
  ),
};

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    process.env.EXPO_TV === '1' &&
    Object.prototype.hasOwnProperty.call(TVOS_MODULE_STUBS, moduleName)
  ) {
    return { type: 'sourceFile', filePath: TVOS_MODULE_STUBS[moduleName] };
  }
  if (platform === 'macos') {
    if (moduleName === 'react-native') {
      return context.resolveRequest(context, 'react-native-macos', platform);
    }
    if (moduleName.startsWith('react-native/')) {
      return context.resolveRequest(
        context,
        `react-native-macos/${moduleName.slice('react-native/'.length)}`,
        platform,
      );
    }
    if (Object.prototype.hasOwnProperty.call(MACOS_MODULE_STUBS, moduleName)) {
      return { type: 'sourceFile', filePath: MACOS_MODULE_STUBS[moduleName] };
    }
    try {
      return resolveDefault(context, moduleName, platform);
    } catch (e) {
      // react-native-screens ships a tail of native components
      // (native-tabs host/screen, the experimental "gamma" stack
      // header, …) for ios/android/web only — no .macos or .native
      // file exists, so resolution can NEVER succeed for them on
      // macOS. They are all native view components the macOS build
      // never renders (the macOS layout is a sidebar + <Slot />), so
      // an inert component stub is the correct resolution.
      if (context.originModulePath.includes('react-native-screens/')) {
        return { type: 'sourceFile', filePath: RNSCREENS_MACOS_STUB };
      }
      throw e;
    }
  }
  return resolveDefault(context, moduleName, platform);
};

module.exports = config;
