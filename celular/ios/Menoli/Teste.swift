#if DEBUG
import UserNotifications
import WebKit

/// Só no aplicativo montado para testes: o teste automático, no mesmo computador do simulador, manda pedaços de JavaScript e lê a resposta.
enum Teste {
    /// Sem placa de vídeo, o iPhone simulado passa minutos parado montando o desenho 3D. O Menoli mostra o desenho simples no lugar.
    private static let sem3d = ProcessInfo.processInfo.environment["MENOLI_SEM_3D"] == nil ? "" : " { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; }"
    static let espiao = WKUserScript(source: "window.errosDoTeste = []; addEventListener('error', (e) => errosDoTeste.push(String(e.message ?? e.target?.src))); addEventListener('unhandledrejection', (e) => errosDoTeste.push(String(e.reason?.stack ?? e.reason))); addEventListener('securitypolicyviolation', (e) => errosDoTeste.push(`${e.violatedDirective} ${e.blockedURI}`)); { const c = console.error; console.error = (...a) => { errosDoTeste.push(a.map(String).join(' ')); c(...a); }; }" + sem3d, injectionTime: .atDocumentStart, forMainFrameOnly: true)

    static func comecar(_ web: WKWebView, _ ponte: Ponte, _ avisos: Avisos) {
        guard let onde = ProcessInfo.processInfo.environment["MENOLI_TESTE"], let u = URL(string: onde) else { return }
        // Esta permissão silenciosa não abre pergunta nenhuma, então serve para um teste sem ninguém na frente.
        ponte.quando("teste_avisos_mudos") { _, r in UNUserNotificationCenter.current().requestAuthorization(options: [.provisional, .alert, .sound]) { deu, _ in r.ok(deu) } }
        ponte.quando("teste_marcados") { _, r in
            UNUserNotificationCenter.current().getPendingNotificationRequests { l in
                r.ok(l.map { q in ["id": q.identifier, "repete": q.trigger?.repeats ?? false, "quando": ((q.trigger as? UNCalendarNotificationTrigger)?.nextTriggerDate()?.timeIntervalSince1970 ?? 0) * 1000] as Args })
            }
        }
        ponte.quando("teste_mostrados") { _, r in UNUserNotificationCenter.current().getDeliveredNotifications { l in r.ok(l.map { $0.request.content.body }) } }
        proximo(web, u)
    }

    private static func proximo(_ web: WKWebView, _ u: URL) {
        URLSession.shared.dataTask(with: u.appendingPathComponent("proximo")) { d, _, _ in
            guard let d, let p = (try? JSONSerialization.jsonObject(with: d)) as? Args, let id = p["id"] as? Int, let js = p["js"] as? String else {
                return DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { proximo(web, u) }
            }
            DispatchQueue.main.async {
                // Se a página trocar bem na hora, o iPhone pode nunca contar o resultado, e o teste ficaria mudo até o fim.
                var seguiu = false
                let seguir = { if !seguiu { seguiu = true; proximo(web, u) } }
                DispatchQueue.main.asyncAfter(deadline: .now() + 45, execute: seguir)
                web.callAsyncJavaScript("return JSON.stringify(await (\(js)) ?? null)", arguments: [:], in: nil, in: .page) { r in
                    var resposta: Args = ["id": id]
                    switch r {
                    case .success(let v): resposta["valor"] = v as? String ?? "null"
                    case .failure(let e): resposta["erro"] = (e as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? e.localizedDescription
                    }
                    var q = URLRequest(url: u.appendingPathComponent("resposta"))
                    q.httpMethod = "POST"
                    q.httpBody = try? JSONSerialization.data(withJSONObject: resposta)
                    URLSession.shared.dataTask(with: q) { _, _, _ in DispatchQueue.main.async(execute: seguir) }.resume()
                }
            }
        }.resume()
    }
}
#endif
