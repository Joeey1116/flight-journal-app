/**
 * with-scene-lifecycle — adopt the UIScene-based life cycle (iOS / tvOS).
 *
 * Why: builds linked against the iOS 27 SDK (Xcode 27) are trapped at launch by
 * UIKit — EXC_BREAKPOINT in
 * `UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption` — unless the app
 * adopts the scene-based life cycle. Proven on device Dec 1, 2026: Flight Journal
 * 2.0.0 (2000) died 0.24s after launch, during scene creation, before any app or
 * React Native code ran. Build 1007 (iOS 26 SDK) was exempt.
 *
 * What this plugin does at every `expo prebuild`:
 *   1. Info.plist — adds UIApplicationSceneManifest pointing the window-scene
 *      delegate at Expo's `ExpoAppSceneDelegate` (@objc EXExpoAppSceneDelegate,
 *      shipped in the `expo` package: "Required by the iOS 27, which asserts at
 *      launch unless the app adopts the scene-based life cycle").
 *   2. AppDelegate.swift — replaces the legacy template (own UIWindow created in
 *      didFinishLaunching + startReactNative) with the scene-based shape the
 *      scene delegate requires: the AppDelegate subclasses ExpoAppDelegate,
 *      conforms to ExpoReactNativeFactoryProvider, and only creates the
 *      RCTReactNativeFactory in didFinishLaunching. ExpoAppSceneDelegate creates
 *      the UIWindow from the connecting UIWindowScene and starts React Native
 *      into it; SceneEventForwarder re-feeds URL / user-activity / life-cycle
 *      events to the AppDelegate overrides below, so linking keeps working.
 *
 * The same content is committed in ios/FlightJournal/AppDelegate.swift and
 * ios/FlightJournal/Info.plist; this plugin keeps a regenerated native project
 * (prebuild --clean) from silently falling back to the legacy life cycle.
 */
const { withAppDelegate, withInfoPlist } = require('@expo/config-plugins');

const APP_DELEGATE_SWIFT = `internal import Expo
import React
import ReactAppDependencyProvider

@main
class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {
  var window: UIWindow?

  var reactNativeDelegate: ExpoReactNativeFactoryDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    // Scene-based life cycle: ExpoAppSceneDelegate creates the window from the
    // connecting UIWindowScene and starts React Native into it. Do NOT create a
    // window or call startReactNative here — apps linked against the iOS 27 SDK
    // that skip scene adoption are trapped at launch by UIKit.

    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  // Linking API
  public override func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
    return super.application(app, open: url, options: options) || RCTLinkingManager.application(app, open: url, options: options)
  }

  // Universal Links
  public override func application(
    _ application: UIApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void
  ) -> Bool {
    let result = RCTLinkingManager.application(application, continue: userActivity, restorationHandler: restorationHandler)
    return super.application(application, continue: userActivity, restorationHandler: restorationHandler) || result
  }
}

class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {
  // Extension point for config-plugins

  override func sourceURL(for bridge: RCTBridge) -> URL? {
    // needed to return the correct URL for expo-dev-client.
    bridge.bundleURL ?? bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    return RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: ".expo/.virtual-metro-entry")
#else
    return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}
`;

function withSceneLifecycle(config) {
  config = withInfoPlist(config, (config) => {
    config.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: 'EXExpoAppSceneDelegate',
          },
        ],
      },
    };
    return config;
  });

  config = withAppDelegate(config, (config) => {
    if (config.modResults.language !== 'swift') {
      throw new Error(
        'with-scene-lifecycle: expected a Swift AppDelegate, got ' + config.modResults.language
      );
    }
    config.modResults.contents = APP_DELEGATE_SWIFT;
    return config;
  });

  return config;
}

module.exports = withSceneLifecycle;
