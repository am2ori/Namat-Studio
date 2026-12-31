import NamatDocumentPlugin
import UIKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = NamatViewController()
        self.window = window
        window.makeKeyAndVisible()
        receive(connectionOptions.urlContexts)
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        receive(contexts)
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        NamatDocuments.shared.protectFromBackup()
    }

    private func receive(_ contexts: Set<UIOpenURLContext>) {
        NamatDocuments.shared.receive(contexts.map { (url: $0.url, inPlace: $0.options.openInPlace) })
    }
}
