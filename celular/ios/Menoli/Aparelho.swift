import AVFoundation
import Network
import UIKit

/// O que o iPhone deixa um aplicativo comum fazer: abrir outros, acender a lanterna, contar como ele está.
final class Aparelho {
    private static let abre: Set<String> = ["http", "https", "tel", "geo", "mailto", "sms", "smsto"]
    private weak var tela: UIViewController?
    private let rede = NWPathMonitor()

    init(_ tela: UIViewController) {
        self.tela = tela
        rede.start(queue: DispatchQueue(label: "menoli.rede"))
    }

    func ligar(_ p: Ponte) {
        p.direto("apps") { _ in [] }
        p.quando("abrir_app") { [unowned self] a, r in self.abrir(try a.texto("pacote"), r) }
        p.quando("abrir") { [unowned self] a, r in
            let u = try a.texto("url")
            guard let tipo = URL(string: u)?.scheme?.lowercased(), Self.abre.contains(tipo) else { throw Falha("endereco") }
            // Ligar de verdade é sempre com o dedo da pessoa: o iPhone pergunta antes.
            self.abrir(u, r)
        }
        p.direto("lanterna") { a in
            guard let c = AVCaptureDevice.default(for: .video), c.hasTorch else { throw Falha("nao_existe") }
            guard c.isTorchAvailable, (try? c.lockForConfiguration()) != nil else { throw Falha("ocupado") }
            c.torchMode = a.sim("ligar") ? .on : .off
            c.unlockForConfiguration()
            return nil
        }
        p.direto("estado") { [unowned self] _ in self.estado() }
        p.quando("compartilhar") { [unowned self] a, r in
            guard let tela = self.tela else { throw Falha("falhou") }
            let folha = UIActivityViewController(activityItems: [try a.texto("texto")], applicationActivities: nil)
            folha.popoverPresentationController?.sourceView = tela.view
            (tela.presentedViewController ?? tela).present(folha, animated: true)
            r.ok()
        }
    }

    /// Um toque da pessoa em um link da conversa.
    func abrirLink(_ u: URL) { if Self.abre.contains(u.scheme?.lowercased() ?? "") { UIApplication.shared.open(u) } }

    func abrir(_ endereco: String, _ r: Ponte.Resposta) {
        guard let u = URL(string: endereco) else { return r.falha("endereco") }
        UIApplication.shared.open(u, options: [:]) { deu in if deu { r.ok() } else { r.falha("nao_existe") } }
    }

    private func estado() -> Args {
        let d = UIDevice.current, casa = URL(fileURLWithPath: NSHomeDirectory())
        let disco = try? casa.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey, .volumeTotalCapacityKey])
        let caminho = rede.currentPath, total = Double(ProcessInfo.processInfo.physicalMemory)
        return ["bateria": max(0, Int((d.batteryLevel * 100).rounded())), "carregando": d.batteryState == .charging || d.batteryState == .full,
                "rede": caminho.status != .satisfied ? "sem" : caminho.usesInterfaceType(.wifi) ? "wifi" : caminho.usesInterfaceType(.cellular) ? "movel" : "outra",
                "ramUsada": max(0, total - Self.ramLivre()), "ramTotal": total,
                "discoLivre": Double(disco?.volumeAvailableCapacityForImportantUsage ?? 0), "discoTotal": Double(disco?.volumeTotalCapacity ?? 0),
                "ligadoHa": Double(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW) / 1_000_000_000)]
    }

    private static func ramLivre() -> Double {
        var v = vm_statistics64_data_t(), n = mach_msg_type_number_t(MemoryLayout<vm_statistics64_data_t>.stride / MemoryLayout<integer_t>.stride)
        let quantos = Int(n)
        let deu = withUnsafeMutablePointer(to: &v) { $0.withMemoryRebound(to: integer_t.self, capacity: quantos) { host_statistics64(mach_host_self(), HOST_VM_INFO64, $0, &n) } }
        // O que está parado é devolvido na hora em que alguém precisa.
        return deu == KERN_SUCCESS ? (Double(v.free_count) + Double(v.inactive_count) + Double(v.purgeable_count)) * Double(vm_kernel_page_size) : 0
    }
}
