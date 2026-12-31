import UIKit

/// A internet da página: sem cookie, sem seguir desvio e com a chave posta só aqui.
/// Uma página pública nunca leva a um aparelho da casa, e sem criptografia ele só fala com a casa.
final class Rede: NSObject, URLSessionDataDelegate {
    private struct Aberta { let n: Int; let r: Ponte.Resposta; var respondeu = false }

    private let ponte: Ponte
    private let chaves: Chaves
    /// Tudo sobre os pedidos acontece nesta fila, na ordem.
    private let fila = OperationQueue()
    private let nomes = DispatchQueue(label: "menoli.nomes", attributes: .concurrent)
    private var abertas: [Int: Aberta] = [:]
    private var tarefas: [Int: URLSessionDataTask] = [:]
    private var largadas = Set<Int>()
    private lazy var sessao: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpShouldSetCookies = false
        c.httpCookieAcceptPolicy = .never
        c.httpCookieStorage = nil
        c.urlCredentialStorage = nil
        c.urlCache = nil
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 300
        c.waitsForConnectivity = false
        return URLSession(configuration: c, delegate: self, delegateQueue: fila)
    }()

    init(_ ponte: Ponte, _ chaves: Chaves) {
        self.ponte = ponte
        self.chaves = chaves
        super.init()
        fila.maxConcurrentOperationCount = 1
    }

    func ligar() {
        ponte.quando("buscar") { [unowned self] a, r in
            let n = Int(try a.numero("n"))
            // Descobrir para onde um nome aponta pode demorar.
            self.nomes.async {
                do {
                    let q = try self.montar(a)
                    self.fila.addOperation {
                        if self.largadas.remove(n) != nil { return r.falha("rede") }
                        let t = self.sessao.dataTask(with: q)
                        self.abertas[t.taskIdentifier] = Aberta(n: n, r: r)
                        self.tarefas[n] = t
                        t.resume()
                    }
                } catch { r.falha(error) }
            }
        }
        ponte.quando("parar_busca") { [unowned self] a, r in
            let n = Int(try a.numero("n"))
            self.fila.addOperation {
                if let t = self.tarefas[n] { t.cancel() } else { self.largadas.insert(n) }
                r.ok()
            }
        }
        ponte.quando("rede_local") { _, r in r.ok(["enderecos": Self.locais(), "nome": UIDevice.current.name]) }
    }

    /// Os números deste iPhone na rede de casa, para procurar o PC ao lado. Os dados móveis ficam de fora.
    private static func locais() -> [String] {
        var primeira: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&primeira) == 0, let primeira else { return [] }
        defer { freeifaddrs(primeira) }
        return sequence(first: primeira, next: { $0.pointee.ifa_next }).compactMap { i in
            guard let a = i.pointee.ifa_addr, a.pointee.sa_family == UInt8(AF_INET), String(cString: i.pointee.ifa_name).hasPrefix("en") else { return nil }
            let b = a.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { withUnsafeBytes(of: $0.pointee.sin_addr) { Array($0) } }
            return b[0] == 169 || publico4(b) ? nil : b.map(String.init).joined(separator: ".")
        }
    }

    private func montar(_ a: Args) throws -> URLRequest {
        guard var c = URLComponents(string: try a.texto("url")), let esquema = c.scheme?.lowercased(), ["http", "https"].contains(esquema), let maquina = c.host, !maquina.isEmpty, c.user == nil, c.password == nil else { throw Falha("endereco") }
        let publico = a.sim("publico"), metodo = (a["metodo"] as? String) ?? "GET"
        guard ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].contains(metodo) else { throw Falha("metodo") }
        if publico || esquema == "http" { try Self.conferir(maquina, publico) }
        // Com criptografia, um nome que muda de lugar no meio não tem o certificado certo e a conexão cai. Sem ela, não haveria essa prova.
        if publico && esquema == "http" { c.scheme = "https" }
        guard let url = c.url else { throw Falha("endereco") }
        var q = URLRequest(url: url)
        q.httpMethod = metodo
        q.httpShouldHandleCookies = false
        if publico { q.timeoutInterval = 20 }
        if let espera = a["espera"] as? Double, espera > 0 { q.timeoutInterval = espera / 1000 }
        q.setValue("Menoli/\(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")", forHTTPHeaderField: "User-Agent")
        for (nome, valor) in a["cabecalhos"] as? [String: String] ?? [:] where !["host", "content-length"].contains(nome.lowercased()) { q.setValue(try comChave(valor, url), forHTTPHeaderField: nome) }
        if let corpo = a["corpo"] as? String { q.httpBody = Data(corpo.utf8) }
        return q
    }

    private func comChave(_ valor: String, _ url: URL) throws -> String {
        var pronto = valor
        while let onde = pronto.range(of: "\\{\\{chave [a-z0-9-]+\\}\\}", options: .regularExpression) {
            let id = String(pronto[onde].dropFirst(8).dropLast(2))
            // Uma chave nunca tem este formato, então a troca acaba.
            let chave = try chaves.abrir(id, Self.origem(url))
            guard !chave.contains("{{chave ") else { throw Falha("chave") }
            pronto.replaceSubrange(onde, with: chave)
        }
        return pronto
    }

    /// Como o navegador escreve a origem: sem a porta de sempre.
    static func origem(_ u: URL) -> String {
        let e = u.scheme?.lowercased() ?? "", porta = u.port.flatMap { $0 == (e == "https" ? 443 : 80) ? nil : ":\($0)" } ?? ""
        return "\(e)://\(u.host?.lowercased() ?? "")\(porta)"
    }

    // MARK: - Para onde o nome aponta

    /// Um nome que aponta para vários lugares só passa se todos passarem.
    private static func conferir(_ maquina: String, _ querPublico: Bool) throws {
        var dicas = addrinfo(ai_flags: 0, ai_family: AF_UNSPEC, ai_socktype: SOCK_STREAM, ai_protocol: 0, ai_addrlen: 0, ai_canonname: nil, ai_addr: nil, ai_next: nil)
        var lista: UnsafeMutablePointer<addrinfo>?
        let limpa = maquina.trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
        guard getaddrinfo(limpa, nil, &dicas, &lista) == 0, lista != nil else { throw Falha("rede") }
        defer { freeaddrinfo(lista) }
        for i in sequence(first: lista!, next: { $0.pointee.ai_next }) where ehPublico(i.pointee) != querPublico { throw Falha("rede_particular") }
    }

    private static func ehPublico(_ i: addrinfo) -> Bool {
        guard let a = i.ai_addr else { return false }
        if i.ai_family == AF_INET { return a.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { withUnsafeBytes(of: $0.pointee.sin_addr) { publico4(Array($0)) } } }
        return a.withMemoryRebound(to: sockaddr_in6.self, capacity: 1) { withUnsafeBytes(of: $0.pointee.sin6_addr) { publico6(Array($0)) } }
    }

    static func publico4(_ b: [UInt8]) -> Bool {
        switch (b[0], b[1], b[2]) {
        case (0, _, _), (10, _, _), (127, _, _), (224..., _, _): return false
        case (100, 64...127, _), (169, 254, _), (172, 16...31, _), (192, 168, _), (192, 0, 0), (192, 0, 2), (192, 88, 99), (198, 18...19, _), (198, 51, 100), (203, 0, 113): return false
        default: return true
        }
    }
    static func publico6(_ b: [UInt8]) -> Bool {
        let resto = Array(b[12...])
        // Endereço antigo embrulhado, e a operadora que só tem IPv6.
        if b[0..<10].allSatisfy({ $0 == 0 }) && b[10] == 0xff && b[11] == 0xff { return publico4(resto) }
        if b[0] == 0 && b[1] == 0x64 && b[2] == 0xff && b[3] == 0x9b { return b[4..<12].allSatisfy { $0 == 0 } && publico4(resto) }
        // Só 2000::/3 é internet de verdade; destes, 2002::/16 e 2001::/23 embrulham outros endereços.
        return b[0] & 0xe0 == 0x20 && !(b[0] == 0x20 && b[1] == 0x02) && !(b[0] == 0x20 && b[1] == 0x01 && b[2] & 0xfe == 0)
    }

    // MARK: - O que chega

    func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection r: HTTPURLResponse, newRequest q: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }

    func urlSession(_ s: URLSession, dataTask t: URLSessionDataTask, didReceive r: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard let h = r as? HTTPURLResponse, abertas[t.taskIdentifier] != nil else { return completionHandler(.cancel) }
        var cabecalhos: [String: String] = [:]
        for (k, v) in h.allHeaderFields { let n = String(describing: k).lowercased(); if !n.hasPrefix("set-cookie") { cabecalhos[n] = String(describing: v) } }
        abertas[t.taskIdentifier]!.respondeu = true
        abertas[t.taskIdentifier]!.r.ok(["status": h.statusCode, "cabecalhos": cabecalhos])
        completionHandler(.allow)
    }

    func urlSession(_ s: URLSession, dataTask t: URLSessionDataTask, didReceive d: Data) {
        if let a = abertas[t.taskIdentifier] { ponte.evento("rede", ["n": a.n, "b": d.base64EncodedString()]) }
    }

    func urlSession(_ s: URLSession, task t: URLSessionTask, didCompleteWithError e: Error?) {
        guard let a = abertas.removeValue(forKey: t.taskIdentifier) else { return }
        tarefas[a.n] = nil
        if !a.respondeu { a.r.falha("rede") } else if e != nil { ponte.evento("rede", ["n": a.n, "erro": "rede"]) } else { ponte.evento("rede", ["n": a.n, "fim": true]) }
    }
}
