import AVFoundation
import Speech
import UIKit

/// Fala e escuta com o que o iPhone já tem. Tudo aqui roda na linha da tela.
final class Voz: NSObject, AVSpeechSynthesizerDelegate {
    private static let brasil = Locale(identifier: "pt-BR")
    /// Sem ninguém falar, desiste. Depois de falar, este é o silêncio que encerra a frase.
    private static let espera = 8.0, pausa = 1.8, maximo = 55.0

    private let ponte: Ponte
    private let sintese = AVSpeechSynthesizer()
    private var falas: [ObjectIdentifier: (id: Int, frase: AVSpeechUtterance)] = [:]
    private var vez: Vez?

    /// Uma abertura do microfone.
    private final class Vez {
        let n: Int
        let motor = AVAudioEngine()
        let pedido = SFSpeechAudioBufferRecognitionRequest()
        var tarefa: SFSpeechRecognitionTask?
        var relogio: Timer?, limite: Timer?
        var antes = "", texto = ""
        init(_ n: Int) { self.n = n }
    }

    init(_ ponte: Ponte) {
        self.ponte = ponte
        super.init()
        sintese.delegate = self
    }

    static var temOuvido: Bool { SFSpeechRecognizer(locale: brasil) != nil }
    static var podeOuvir: Bool { SFSpeechRecognizer.authorizationStatus() == .authorized && AVAudioApplication.shared.recordPermission == .granted }

    /// Responde se o sistema perguntou agora, ou se a pessoa já tinha deixado.
    static func pedir(_ fn: @escaping (Bool) -> Void) {
        guard SFSpeechRecognizer.authorizationStatus() == .notDetermined || AVAudioApplication.shared.recordPermission == .undetermined else { return fn(podeOuvir) }
        SFSpeechRecognizer.requestAuthorization { _ in AVAudioApplication.requestRecordPermission { _ in DispatchQueue.main.async { fn(true) } } }
    }

    func ligar() {
        ponte.direto("vozes") { _ in Self.instaladas().map { ["id": $0.identifier, "nome": Self.nome($0), "lang": $0.language, "local": true] as Args } }
        ponte.direto("falar") { [unowned self] a in try self.falar(a); return nil }
        ponte.direto("calar") { [unowned self] _ in self.calar(); return nil }
        ponte.direto("ouvir") { [unowned self] a in try self.ouvir(Int(try a.numero("n")), a["lang"] as? String ?? "pt-BR", a.sim("local")); return nil }
        ponte.direto("parar_de_ouvir") { [unowned self] _ in self.pararDeOuvir(); return nil }
        ponte.direto("ouvido_local") { _ in SFSpeechRecognizer(locale: Self.brasil)?.supportsOnDeviceRecognition ?? false }
        let c = NotificationCenter.default
        c.addObserver(forName: AVSpeechSynthesizer.availableVoicesDidChangeNotification, object: nil, queue: .main) { [unowned self] _ in self.ponte.evento("vozes") }
        // Uma ligação, ou outro aplicativo que pegou o microfone.
        c.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [unowned self] a in
            if a.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue { self.acabar("erro", erro: "ocupado") }
        }
        // Trocou de fone: o motor parou, e a página abre de novo.
        c.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: .main) { [unowned self] a in
            if let m = a.object as? AVAudioEngine, m === self.vez?.motor, !m.isRunning { self.acabar("erro", erro: "ocupado") }
        }
    }

    // MARK: - Falar

    private static func instaladas() -> [AVSpeechSynthesisVoice] {
        // Primeiro as do Brasil, depois as mais bonitas. As antigas, de robô, vão para o fim.
        func peso(_ v: AVSpeechSynthesisVoice) -> (Int, Int, Int, String) { (v.language == "pt-BR" ? 0 : 1, v.identifier.contains("eloquence") ? 1 : 0, -v.quality.rawValue, v.name) }
        return AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("pt") }.sorted { peso($0) < peso($1) }
    }
    private static func nome(_ v: AVSpeechSynthesisVoice) -> String {
        v.name.contains("(") || v.quality == .default ? v.name : "\(v.name) (\(v.quality == .premium ? "premium" : "aprimorada"))"
    }

    private func falar(_ a: Args) throws {
        let frase = AVSpeechUtterance(string: try a.texto("texto"))
        frase.voice = (a["voz"] as? String).flatMap { AVSpeechSynthesisVoice(identifier: $0) } ?? Self.instaladas().first ?? AVSpeechSynthesisVoice(language: "pt-BR")
        guard frase.voice != nil else { throw Falha("sem_voz") }
        let ritmo = Float((a["ritmo"] as? NSNumber)?.doubleValue ?? 1)
        // A escala do iPhone não é de vezes: o normal é 0,5, e um décimo a mais já é quase o dobro.
        frase.rate = min(0.7, AVSpeechUtteranceDefaultSpeechRate * min(1, ritmo) + max(0, ritmo - 1) * 0.12)
        frase.pitchMultiplier = min(2, max(0.5, Float((a["tom"] as? NSNumber)?.doubleValue ?? 1)))
        frase.volume = Float((a["volume"] as? NSNumber)?.doubleValue ?? 1)
        if falas.isEmpty { try? som(.playback, .spokenAudio) }
        falas[ObjectIdentifier(frase)] = (Int(try a.numero("id")), frase)
        sintese.speak(frase)
    }

    func calar() {
        guard !falas.isEmpty else { return }
        falas = [:]
        sintese.stopSpeaking(at: .immediate)
        soltarSom()
    }

    private func contar(_ f: AVSpeechUtterance, _ ev: String) {
        DispatchQueue.main.async {
            guard let fala = self.falas[ObjectIdentifier(f)] else { return }
            if ev == "acabou" || ev == "cortou" {
                self.falas[ObjectIdentifier(f)] = nil
                if self.falas.isEmpty { self.soltarSom() }
            }
            self.ponte.evento("fala", ["id": fala.id, "ev": ev])
        }
    }
    func speechSynthesizer(_ s: AVSpeechSynthesizer, didStart f: AVSpeechUtterance) { contar(f, "comecou") }
    func speechSynthesizer(_ s: AVSpeechSynthesizer, willSpeakRangeOfSpeechString r: NSRange, utterance f: AVSpeechUtterance) { contar(f, "palavra") }
    func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish f: AVSpeechUtterance) { contar(f, "acabou") }
    func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel f: AVSpeechUtterance) { contar(f, "cortou") }

    // MARK: - Ouvir

    private func ouvir(_ n: Int, _ lang: String, _ local: Bool) throws {
        pararDeOuvir()
        guard Self.podeOuvir else { throw Falha("negado") }
        guard UIApplication.shared.applicationState != .background, let quem = SFSpeechRecognizer(locale: Locale(identifier: lang)) else { throw Falha("nao_existe") }
        guard quem.isAvailable else { throw Falha("rede") }
        calar()
        let v = Vez(n)
        v.pedido.shouldReportPartialResults = true
        v.pedido.addsPunctuation = true
        v.pedido.taskHint = .dictation
        v.pedido.requiresOnDeviceRecognition = local && quem.supportsOnDeviceRecognition
        do {
            try som(.record, .measurement)
            let entrada = v.motor.inputNode, formato = entrada.outputFormat(forBus: 0)
            // Sem microfone o formato vem vazio, e pedir o som assim derruba o aplicativo.
            guard formato.sampleRate > 0, formato.channelCount > 0 else { throw Falha("falhou") }
            entrada.installTap(onBus: 0, bufferSize: 1024, format: formato) { [pedido = v.pedido] b, _ in pedido.append(b) }
            v.motor.prepare()
            try v.motor.start()
        } catch {
            v.motor.inputNode.removeTap(onBus: 0)
            soltarSom()
            throw Falha("ocupado")
        }
        vez = v
        v.tarefa = quem.recognitionTask(with: v.pedido) { [weak self] r, e in DispatchQueue.main.async { self?.chegou(v, r, e) } }
        v.relogio = .scheduledTimer(withTimeInterval: Self.espera, repeats: false) { [weak self] _ in self?.acabar("erro", erro: "nao_ouvi", de: v) }
        v.limite = .scheduledTimer(withTimeInterval: Self.maximo, repeats: false) { [weak self] _ in self?.fechar(v) }
        ponte.evento("ouvido", ["n": n, "ev": "comecou"])
    }

    private func chegou(_ v: Vez, _ r: SFSpeechRecognitionResult?, _ e: Error?) {
        guard vez === v else { return }
        if let r {
            let novo = r.bestTranscription.formattedString
            // Depois de uma pausa o iPhone às vezes começa a contar do zero: o que já tinha vindo continua valendo.
            let tudo = v.antes.isEmpty || novo.hasPrefix(v.antes) ? novo : novo.isEmpty ? v.antes : "\(v.antes) \(novo)"
            if r.isFinal { v.texto = tudo.isEmpty ? v.texto : tudo; return acabar(v.texto.isEmpty ? "erro" : "final", texto: v.texto, erro: "nao_ouvi", de: v) }
            if r.speechRecognitionMetadata != nil { v.antes = tudo }
            if !tudo.isEmpty && tudo != v.texto {
                v.texto = tudo
                ponte.evento("ouvido", ["n": v.n, "ev": "parcial", "texto": tudo])
                v.relogio?.invalidate()
                v.relogio = .scheduledTimer(withTimeInterval: Self.pausa, repeats: false) { [weak self] _ in self?.fechar(v) }
            }
        }
        if let e {
            // Uma queda no fim da frase não pode perder o que a pessoa já disse.
            acabar(v.texto.isEmpty ? "erro" : "final", texto: v.texto, erro: Self.motivo(e as NSError), de: v)
        }
    }

    /// A pessoa parou de falar: fecha o microfone e espera a frase final. Se ela não vier, vale a última que veio.
    private func fechar(_ v: Vez) {
        guard vez === v else { return }
        v.motor.stop()
        v.motor.inputNode.removeTap(onBus: 0)
        v.pedido.endAudio()
        v.limite?.invalidate()
        v.relogio?.invalidate()
        v.relogio = .scheduledTimer(withTimeInterval: 1.5, repeats: false) { [weak self] _ in self?.acabar(v.texto.isEmpty ? "erro" : "final", texto: v.texto, erro: "nao_ouvi", de: v) }
    }

    private func acabar(_ ev: String, texto: String? = nil, erro: String, de v: Vez? = nil) {
        guard let agora = vez, v == nil || v === agora else { return }
        pararDeOuvir()
        ponte.evento("ouvido", ev == "erro" ? ["n": agora.n, "ev": ev, "erro": erro] : ["n": agora.n, "ev": ev, "texto": texto ?? ""])
    }

    func pararDeOuvir() {
        guard let v = vez else { return }
        vez = nil
        v.relogio?.invalidate()
        v.limite?.invalidate()
        v.motor.stop()
        v.motor.inputNode.removeTap(onBus: 0)
        v.tarefa?.cancel()
        soltarSom()
    }

    private static func motivo(_ e: NSError) -> String {
        if e.domain == NSURLErrorDomain { return "rede" }
        switch e.code {
        case 1110, 203: return "nao_ouvi"
        case 1700: return "negado"
        case 1, 2, 4: return e.domain == "kAFAssistantErrorDomain" ? "rede" : "falhou"
        default: return "falhou"
        }
    }

    // MARK: - A vez do som

    private func som(_ c: AVAudioSession.Category, _ m: AVAudioSession.Mode) throws {
        let s = AVAudioSession.sharedInstance()
        try s.setCategory(c, mode: m, options: .duckOthers)
        try s.setActive(true)
    }
    /// A música que estava tocando volta ao volume dela.
    private func soltarSom() {
        if falas.isEmpty && vez == nil { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    }
}
