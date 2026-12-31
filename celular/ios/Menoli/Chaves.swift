import Foundation
import Security

/// As chaves das IAs, no cofre do iPhone. Cada uma só vale para o endereço em que a pessoa a guardou, e a página nunca a recebe de volta.
final class Chaves {
    private static let servico = "menoli-chaves"

    func ligar(_ p: Ponte, _ disco: DispatchQueue) {
        p.aoLado(disco, "chaves") { _ in
            var q = self.busca()
            q[kSecMatchLimit as String] = kSecMatchLimitAll
            q[kSecReturnAttributes as String] = true
            var r: CFTypeRef?
            let s = SecItemCopyMatching(q as CFDictionary, &r)
            guard s == errSecSuccess || s == errSecItemNotFound else { throw Falha("chave") }
            return (r as? [[String: Any]] ?? []).compactMap { i -> Args? in
                guard let id = i[kSecAttrAccount as String] as? String, let o = i[kSecAttrComment as String] as? String else { return nil }
                return ["id": id, "origem": o]
            }
        }
        p.aoLado(disco, "chave") { a in
            let id = try a.texto("id"), origem = try a.texto("origem"), valor = try a.texto("valor")
            guard id.range(of: "^[a-z0-9-]{1,40}$", options: .regularExpression) != nil else { throw Falha("nome") }
            var q = self.busca()
            q[kSecAttrAccount as String] = id
            SecItemDelete(q as CFDictionary)
            if valor.isEmpty { return nil }
            q[kSecAttrComment as String] = origem
            q[kSecValueData as String] = Data(valor.utf8)
            // Não vai para o iCloud nem para outro aparelho.
            q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            guard SecItemAdd(q as CFDictionary, nil) == errSecSuccess else { throw Falha("chave") }
            return nil
        }
    }

    /// A chave de verdade, só para o pedido que vai ao endereço dela.
    func abrir(_ id: String, _ origem: String) throws -> String {
        var q = busca()
        q[kSecAttrAccount as String] = id
        q[kSecReturnData as String] = true
        q[kSecReturnAttributes as String] = true
        var r: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &r) == errSecSuccess, let i = r as? [String: Any], i[kSecAttrComment as String] as? String == origem,
              let d = i[kSecValueData as String] as? Data, let t = String(data: d, encoding: .utf8) else { throw Falha("chave") }
        return t
    }

    private func busca() -> [String: Any] { [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: Self.servico] }
}
