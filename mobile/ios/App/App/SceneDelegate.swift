import NamatDocumentPlugin
import UIKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.overrideUserInterfaceStyle = NamatDocuments.shared.keptStyle()
        window.rootViewController = NamatViewController()
        self.window = window
        window.makeKeyAndVisible()
        NamatDocuments.note("the scene connects with \(connectionOptions.urlContexts.count) address(es), "
            + "activities \(connectionOptions.userActivities.map(\.activityType))")
        receive(connectionOptions.urlContexts)
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        NamatDocuments.note("the scene is asked to open \(contexts.count) address(es)")
        receive(contexts)
    }

    /// Nothing is done with one: the app declares no activity. It is noted, should a document ever come this way.
    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        NamatDocuments.note("the scene continues an activity of type \(userActivity.activityType)")
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        NamatDocuments.shared.protectFromBackup()
    }

    private func receive(_ contexts: Set<UIOpenURLContext>) {
        NamatDocuments.shared.receive(contexts.map { (url: $0.url, inPlace: $0.options.openInPlace) })
    }
}
