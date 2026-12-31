import Foundation

/// Os arquivos do Menoli, na pasta que só ele abre. Gravar troca o arquivo inteiro de uma vez.
final class Arquivos {
    private let pasta: URL

    init() {
        var p = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("menoli", isDirectory: true)
        try? FileManager.default.createDirectory(at: p, withIntermediateDirectories: true)
        // Conversas e memória ficam só neste iPhone. O backup é o do próprio Menoli.
        var v = URLResourceValues()
        v.isExcludedFromBackup = true
        try? p.setResourceValues(v)
        pasta = p
    }

    func ligar(_ p: Ponte, _ disco: DispatchQueue) {
        p.aoLado(disco, "ler") { a in
            let u = try self.arquivo(a)
            return FileManager.default.fileExists(atPath: u.path) ? String(decoding: try Data(contentsOf: u), as: UTF8.self) : nil
        }
        p.aoLado(disco, "guardar") { a in try Data(a.texto("texto").utf8).write(to: self.arquivo(a), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]); return nil }
        p.aoLado(disco, "apagar") { a in
            let u = try self.arquivo(a)
            if FileManager.default.fileExists(atPath: u.path) { try FileManager.default.removeItem(at: u) }
            return nil
        }
        p.aoLado(disco, "arquivos") { _ in try FileManager.default.contentsOfDirectory(atPath: self.pasta.path).filter(Self.serve) }
    }

    private static func serve(_ nome: String) -> Bool { nome.range(of: "^[a-z0-9][a-z0-9._-]{0,80}$", options: .regularExpression) != nil }
    private func arquivo(_ a: Args) throws -> URL {
        let nome = try a.texto("nome")
        guard Self.serve(nome) else { throw Falha("nome") }
        return pasta.appendingPathComponent(nome)
    }
}
