import Foundation
import WebKit

/// O aplicativo entendeu o pedido e respondeu que não. O código é o que a página lê.
struct Falha: Error {
    let codigo: String
    init(_ codigo: String) { self.codigo = codigo }
}

typealias Args = [String: Any]
extension Dictionary where Key == String, Value == Any {
    func texto(_ nome: String) throws -> String { if let v = self[nome] as? String { return v }; throw Falha("pedido") }
    func numero(_ nome: String) throws -> Double { if let v = self[nome] as? NSNumber { return v.doubleValue }; throw Falha("pedido") }
    func sim(_ nome: String) -> Bool { (self[nome] as? NSNumber)?.boolValue ?? false }
}

/// O lado de cá da conversa com a página. Só a página do Menoli, na janela principal, é ouvida.
final class Ponte: NSObject, WKScriptMessageHandler {
    /// Cada pedido tem uma resposta só: a segunda é ignorada.
    final class Resposta {
        private let id: Int
        private weak var ponte: Ponte?
        private let trava = NSLock()
        private var dada = false

        fileprivate init(_ id: Int, _ ponte: Ponte) { self.id = id; self.ponte = ponte }

        func ok(_ r: Any? = nil) { dar(["id": id, "ok": true, "r": r ?? NSNull()]) }
        func falha(_ e: Error) { falha((e as? Falha)?.codigo ?? "falhou") }
        func falha(_ codigo: String) { dar(["id": id, "ok": false, "erro": codigo]) }

        private func dar(_ m: Args) {
            trava.lock()
            let primeira = !dada
            dada = true
            trava.unlock()
            if primeira { ponte?.mandar(m) }
        }
    }

    weak var web: WKWebView?
    private var funcoes: [String: (Args, Resposta) throws -> Void] = [:]

    /// Responde quando quiser, começando na linha da tela.
    func quando(_ f: String, _ fazer: @escaping (Args, Resposta) throws -> Void) { funcoes[f] = fazer }
    /// Responde na hora.
    func direto(_ f: String, _ fazer: @escaping (Args) throws -> Any?) { funcoes[f] = { a, r in r.ok(try fazer(a)) } }
    /// Pode demorar: roda fora da linha da tela, na ordem da fila.
    func aoLado(_ fila: DispatchQueue, _ f: String, _ fazer: @escaping (Args) throws -> Any?) {
        funcoes[f] = { a, r in fila.async { do { r.ok(try fazer(a)) } catch { r.falha(error) } } }
    }

    func evento(_ ev: String, _ d: Any? = nil) { mandar(["ev": ev, "d": d ?? NSNull()]) }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        let de = m.frameInfo.securityOrigin
        guard m.frameInfo.isMainFrame, de.protocol == Pagina.esquema, de.host == "localhost", let texto = m.body as? String,
              let p = (try? JSONSerialization.jsonObject(with: Data(texto.utf8))) as? Args, let id = p["id"] as? Int, let f = p["f"] as? String else { return }
        let r = Resposta(id, self)
        guard let fazer = funcoes[f] else { return r.falha("nao_existe") }
        do { try fazer(p["a"] as? Args ?? [:], r) } catch { r.falha(error) }
    }

    private func mandar(_ m: Args) {
        // O texto vai como uma cadeia do JavaScript: nada que esteja nele vira código.
        guard let dados = try? JSONSerialization.data(withJSONObject: m), let texto = String(data: dados, encoding: .utf8),
              let cadeia = try? JSONSerialization.data(withJSONObject: [texto]), let lista = String(data: cadeia, encoding: .utf8) else { return }
        DispatchQueue.main.async { self.web?.evaluateJavaScript("window.menoliRecebe?.(\(lista)[0])", completionHandler: nil) }
    }
}
