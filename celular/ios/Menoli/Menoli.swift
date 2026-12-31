import UIKit
import UserNotifications

/// O que vale para o aplicativo inteiro.
@main
final class Menoli: UIResponder, UIApplicationDelegate {
    static let avisos = Avisos()

    func application(_ app: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        UNUserNotificationCenter.current().delegate = Self.avisos
        UIDevice.current.isBatteryMonitoringEnabled = true
        return true
    }
}

/// A janela, e quando ela aparece e some.
final class Cena: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let tela = Tela()

    func scene(_ cena: UIScene, willConnectTo s: UISceneSession, options o: UIScene.ConnectionOptions) {
        guard let cena = cena as? UIWindowScene else { return }
        let w = UIWindow(windowScene: cena)
        w.rootViewController = tela
        w.backgroundColor = Pagina.fundo
        w.makeKeyAndVisible()
        window = w
    }

    func sceneDidBecomeActive(_ cena: UIScene) { tela.ponte.evento("voltou") }
    func sceneWillResignActive(_ cena: UIScene) { tela.ponte.evento("saiu") }

    /// O sistema dá alguns segundos: é o tempo de a página acabar de guardar.
    func sceneDidEnterBackground(_ cena: UIScene) {
        tela.voz.pararDeOuvir()
        let app = UIApplication.shared
        var id = UIBackgroundTaskIdentifier.invalid
        let fim = { if id != .invalid { app.endBackgroundTask(id); id = .invalid } }
        id = app.beginBackgroundTask(expirationHandler: fim)
        DispatchQueue.main.asyncAfter(deadline: .now() + 5, execute: fim)
    }
}
