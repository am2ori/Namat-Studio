import Capacitor
import NamatDocumentPlugin
import UIKit

// UIKit and not SwiftUI's `App`: with Xcode 27 that template links a library that iOS 17 does not have, and the app ends
// before its first screen (github.com/ionic-team/capacitor/issues/8844).
@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    // What the system says when it starts the app, noted by debug builds for the tests; nothing here acts on it.
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        NamatDocuments.note("process \(ProcessInfo.processInfo.processIdentifier) starts, launch options "
            + "\((launchOptions ?? [:]).keys.map(\.rawValue))")
        return true
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        NamatDocuments.note("a scene is being connected with \(options.urlContexts.count) address(es), "
            + "activities \(options.userActivities.map(\.activityType))")
        let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }
}
