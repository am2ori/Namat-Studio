import Capacitor
import UIKit

// UIKit and not SwiftUI's `App`: with Xcode 27 that template links a library that iOS 17 does not have, and the app ends
// before its first screen (github.com/ionic-team/capacitor/issues/8844).
@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }
}
