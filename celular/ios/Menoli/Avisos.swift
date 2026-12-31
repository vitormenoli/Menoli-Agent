import Foundation
import UserNotifications

/// Lembretes, compromissos e rotinas que chegam com o Menoli fechado. A lista inteira vem da página, e o iPhone cuida da hora.
final class Avisos: NSObject, UNUserNotificationCenterDelegate {
    private struct Aviso: Codable { let id: String; let quando: Double; let dias: Int; let sempre: Bool }

    private let centro = UNUserNotificationCenter.current()
    private let guarda = UserDefaults.standard
    /// Os que chegaram com o Menoli aberto: ele falou, então o sistema não mostrou.
    private var calados = Set<String>()

    func ligar(_ p: Ponte) {
        p.quando("avisos") { [unowned self] a, r in
            guard let lista = a["lista"] as? [Args] else { throw Falha("pedido") }
            self.conferir()
            try self.marcar(lista)
            r.ok()
        }
        p.quando("avisados") { [unowned self] _, r in
            self.conferir()
            let vistos = self.guarda.stringArray(forKey: "vistos") ?? []
            self.guarda.removeObject(forKey: "vistos")
            self.podeMostrar { r.ok($0 ? vistos : []) }
        }
        p.quando("notificar") { [unowned self] a, r in
            let c = UNMutableNotificationContent()
            c.title = try a.texto("titulo")
            c.body = try a.texto("texto")
            c.sound = .default
            c.userInfo = ["sempre": true]
            self.centro.add(UNNotificationRequest(identifier: "agora", content: c, trigger: nil))
            r.ok()
        }
    }

    func podeMostrar(_ fn: @escaping (Bool) -> Void) {
        centro.getNotificationSettings { s in DispatchQueue.main.async { fn(s.authorizationStatus == .authorized || s.authorizationStatus == .provisional) } }
    }

    /// Responde se o sistema perguntou agora, ou se a pessoa já tinha deixado.
    func pedir(_ fn: @escaping (Bool) -> Void) {
        centro.getNotificationSettings { s in
            guard s.authorizationStatus == .notDetermined else { return DispatchQueue.main.async { fn(s.authorizationStatus != .denied) } }
            self.centro.requestAuthorization(options: [.alert, .sound]) { _, _ in DispatchQueue.main.async { fn(true) } }
        }
    }

    private func marcar(_ lista: [Args]) throws {
        let prontos = try lista.map { a -> (Aviso, UNNotificationRequest) in
            let repetir = a["repetir"] as? String
            let aviso = Aviso(id: try a.texto("id"), quando: try a.numero("quando") / 1000, dias: repetir == "diario" ? 1 : repetir == "semanal" ? 7 : 0, sempre: a.sim("sempre"))
            let c = UNMutableNotificationContent()
            c.title = try a.texto("titulo")
            c.body = try a.texto("texto")
            c.sound = .default
            c.userInfo = ["sempre": aviso.sempre]
            return (aviso, UNNotificationRequest(identifier: aviso.id, content: c, trigger: Self.gatilho(aviso)))
        }
        centro.removeAllPendingNotificationRequests()
        // Sem a permissão o sistema recusa. Quando ela vier, a página manda a lista de novo.
        for (_, q) in prontos { centro.add(q) }
        guarda.set(try JSONEncoder().encode(prontos.map(\.0)), forKey: "lista")
    }

    private static func gatilho(_ a: Aviso) -> UNNotificationTrigger {
        let dia = Date(timeIntervalSince1970: a.quando)
        let uma = UNCalendarNotificationTrigger(dateMatching: Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: dia), repeats: false)
        guard a.dias > 0 else { return dia.timeIntervalSinceNow < 2 ? UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false) : uma }
        let sempre = UNCalendarNotificationTrigger(dateMatching: Calendar.current.dateComponents(a.dias == 7 ? [.weekday, .hour, .minute] : [.hour, .minute], from: dia), repeats: true)
        // Um "todo dia" que só começa na semana que vem: até lá fica marcada só a primeira vez.
        if let proxima = sempre.nextTriggerDate(), proxima.timeIntervalSince(dia) < -60 { return uma }
        return sempre
    }

    /// Anota o que o sistema mostrou desde a última vez.
    private func conferir() {
        let agora = Date().timeIntervalSince1970, desde = guarda.object(forKey: "desde") as? Double ?? agora
        let lista = guarda.data(forKey: "lista").flatMap { try? JSONDecoder().decode([Aviso].self, from: $0) } ?? []
        var vistos = guarda.stringArray(forKey: "vistos") ?? []
        for a in lista where !calados.contains(a.id) && !vistos.contains(a.id) {
            // Conta em dias, não em horas: com horário de verão, às 8 continua sendo às 8.
            var vez = Date(timeIntervalSince1970: a.quando)
            while a.dias > 0, let outra = Calendar.current.date(byAdding: .day, value: a.dias, to: vez), outra.timeIntervalSince1970 <= agora { vez = outra }
            if vez.timeIntervalSince1970 > desde && vez.timeIntervalSince1970 <= agora { vistos.append(a.id) }
        }
        calados = []
        guarda.set(vistos, forKey: "vistos")
        guarda.set(agora, forKey: "desde")
    }

    /// Com o Menoli aberto, quem avisa é ele, falando.
    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification, withCompletionHandler fn: @escaping (UNNotificationPresentationOptions) -> Void) {
        let mostra = (n.request.content.userInfo["sempre"] as? NSNumber)?.boolValue ?? false
        DispatchQueue.main.async {
            if !mostra { self.calados.insert(n.request.identifier) }
            fn(mostra ? [.banner, .list, .sound] : [])
        }
    }
}
