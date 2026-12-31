import UIKit
import WebKit

enum Pagina {
    static let esquema = "menoli"
    static let endereco = URL(string: "menoli://localhost/celular.html")!
    static let fundo = UIColor(red: 9 / 255, green: 12 / 255, blue: 10 / 255, alpha: 1)
}

/// A página do Menoli, a mesma do computador, aberta de dentro do aplicativo.
final class Tela: UIViewController, WKNavigationDelegate, WKUIDelegate {
    let ponte = Ponte()
    private let avisos = Menoli.avisos
    private(set) lazy var voz = Voz(ponte)
    private let chaves = Chaves()
    private lazy var rede = Rede(ponte, chaves)
    private lazy var aparelho = Aparelho(self)
    private let disco = DispatchQueue(label: "menoli.disco")
    private var web: WKWebView!
    private var salvando: (r: Ponte.Resposta, copia: URL)?

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Pagina.fundo
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(Arquivo(), forURLScheme: Pagina.esquema)
        c.userContentController.add(ponte, name: "menoli")
        c.allowsInlineMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        // Nada fica na memória do navegador: o que importa vai para os arquivos do aplicativo.
        c.websiteDataStore = .nonPersistent()
        #if DEBUG
        c.userContentController.addUserScript(Teste.espiao)
        #endif
        web = WKWebView(frame: .zero, configuration: c)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        ponte.web = web
        #if DEBUG
        web.isInspectable = true
        #endif
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        // A página fica entre as barras do sistema, e encolhe quando o teclado sobe.
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor), web.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
            web.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor), web.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
        ])
        ligar()
        web.load(URLRequest(url: Pagina.endereco))
        #if DEBUG
        Teste.comecar(web, ponte, avisos)
        #endif
    }

    private func ligar() {
        ponte.quando("sobre") { [unowned self] _, r in
            self.avisos.podeMostrar { avisos in
                var s: Args = ["app": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "", "sistema": "iphone", "versao": "iOS \(UIDevice.current.systemVersion)",
                               "microfone": Voz.podeOuvir, "avisos": avisos, "horaCerta": true, "mao": "nao_existe", "ouvido": Voz.temOuvido]
                #if DEBUG
                s["teste"] = true
                #endif
                r.ok(s)
            }
        }
        Arquivos().ligar(ponte, disco)
        chaves.ligar(ponte, disco)
        rede.ligar()
        avisos.ligar(ponte)
        aparelho.ligar(ponte)
        voz.ligar()
        ponte.quando("dormir") { a, r in
            let s = min(60, max(0, try a.numero("ms") / 1000))
            DispatchQueue.main.asyncAfter(deadline: .now() + s) { r.ok() }
        }
        ponte.direto("pronto") { _ in nil }
        ponte.quando("salvar_arquivo") { [unowned self] a, r in try self.salvar(a.texto("nome"), a.texto("texto"), r) }
        ponte.quando("pedir_permissao") { [unowned self] a, r in
            switch try a.texto("qual") {
            // O sistema só pergunta uma vez na vida. Depois disso, o caminho é a tela de ajustes.
            case "microfone": Voz.pedir { perguntou in if perguntou { r.ok() } else { self.aparelho.abrir(UIApplication.openSettingsURLString, r) } }
            case "avisos": self.avisos.pedir { perguntou in if perguntou { r.ok() } else { self.aparelho.abrir(UIApplication.openNotificationSettingsURLString, r) } }
            default: throw Falha("nao_existe")
            }
        }
    }

    // MARK: - Links e quedas

    /// Um link da conversa abre no navegador da pessoa, nunca aqui dentro.
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = a.request.url else { return decisionHandler(.cancel) }
        if u.scheme == Pagina.esquema && a.targetFrame?.isMainFrame == true { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        if a.navigationType == .linkActivated { aparelho.abrirLink(u) }
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url { aparelho.abrirLink(u) }
        return nil
    }
    /// A página caiu, por falta de memória. Começa outra: o que estava guardado continua guardado.
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
        voz.calar()
        voz.pararDeOuvir()
        w.load(URLRequest(url: Pagina.endereco))
    }
    /// O microfone é do aplicativo, não da página.
    func webView(_ w: WKWebView, requestMediaCapturePermissionFor o: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, type t: WKMediaCaptureType, decisionHandler d: @escaping (WKPermissionDecision) -> Void) { d(.deny) }

    // MARK: - Salvar um arquivo onde a pessoa escolher

    private func salvar(_ nome: String, _ texto: String, _ r: Ponte.Resposta) throws {
        let copia = FileManager.default.temporaryDirectory.appendingPathComponent((nome as NSString).lastPathComponent)
        try Data(texto.utf8).write(to: copia, options: .completeFileProtection)
        if let s = salvando { s.r.falha("cancelado"); try? FileManager.default.removeItem(at: s.copia) }
        salvando = (r, copia)
        let p = UIDocumentPickerViewController(forExporting: [copia], asCopy: true)
        p.delegate = self
        present(p, animated: true)
    }
    private func salvou(_ sim: Bool) {
        guard let s = salvando else { return }
        salvando = nil
        try? FileManager.default.removeItem(at: s.copia)
        s.r.ok(sim)
    }
}

extension Tela: UIDocumentPickerDelegate {
    func documentPicker(_ c: UIDocumentPickerViewController, didPickDocumentsAt u: [URL]) { salvou(true) }
    /// Desistir de escolher o lugar não é um erro.
    func documentPickerWasCancelled(_ c: UIDocumentPickerViewController) { salvou(false) }
}

/// Entrega à página só o que veio dentro do aplicativo.
private final class Arquivo: NSObject, WKURLSchemeHandler {
    private static let regras = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
    private static let tipos = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "svg": "image/svg+xml", "woff2": "font/woff2", "png": "image/png", "webp": "image/webp", "json": "application/json"]

    func webView(_ w: WKWebView, start t: WKURLSchemeTask) {
        guard let u = t.request.url, u.host == "localhost", !u.path.contains(".."), let tipo = Self.tipos[u.pathExtension],
              let pasta = Bundle.main.resourceURL?.appendingPathComponent("pagina"), let dados = try? Data(contentsOf: pasta.appendingPathComponent(u.path)),
              let r = HTTPURLResponse(url: u, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": tipo, "Content-Length": String(dados.count), "Content-Security-Policy": Self.regras, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store"])
        else { return t.didFailWithError(URLError(.fileDoesNotExist)) }
        t.didReceive(r)
        t.didReceive(dados)
        t.didFinish()
    }
    func webView(_ w: WKWebView, stop t: WKURLSchemeTask) { }
}
