package com.vitormenoli.menoli;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * A página do Menoli, a mesma do computador, aberta de dentro do aplicativo.
 * Vive enquanto o processo vive: com outro aplicativo na frente, ele continua pensando e a mãozinha continua trabalhando.
 */
final class Pagina {
    /** Um endereço que não existe na internet. Quem responde por ele é este arquivo. */
    static final String ENDERECO = "https://menoli.invalid/";
    private static final Uri ORIGEM = Uri.parse("https://menoli.invalid");
    private static final String REGRAS = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    private static final Map<String, String> TIPOS = Map.of("html", "text/html", "js", "text/javascript", "css", "text/css", "svg", "image/svg+xml", "woff2", "font/woff2", "png", "image/png", "webp", "image/webp", "json", "application/json");
    private static Pagina unica;

    private final Context app;
    private final MutableContextWrapper contexto;
    private final ExecutorService linhas = Executors.newCachedThreadPool(), disco = Executors.newSingleThreadExecutor();
    private final Voz voz;
    final WebView web;
    final Ponte ponte = new Ponte();
    /** A primeira tela já está desenhada. */
    boolean pronta;

    static Pagina de(Context c) {
        if (unica == null) unica = new Pagina(c.getApplicationContext());
        return unica;
    }
    static void evento(String ev, JSONObject d) { if (unica != null) unica.ponte.evento(ev, d); }

    @SuppressLint("SetJavaScriptEnabled")
    private Pagina(Context app) {
        this.app = app;
        contexto = new MutableContextWrapper(app);
        voz = new Voz(app, ponte);
        web = new WebView(contexto);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        trancar(web.getSettings());
        web.setWebViewClient(new Dentro());
        web.setWebChromeClient(new Moldura());
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        ligar();
        web.loadUrl(ENDERECO + "celular.html");
    }

    @SuppressLint("SetJavaScriptEnabled")
    static void trancar(WebSettings s) {
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setGeolocationEnabled(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    }

    private void ligar() {
        Avisos avisos = new Avisos(app);
        Chaves chaves = new Chaves(app);
        ponte.direto("sobre", (a) -> new JSONObject().putOpt("teste", BuildConfig.DEBUG ? true : null).put("app", BuildConfig.VERSION_NAME).put("sistema", "android").put("versao", "Android " + Build.VERSION.RELEASE)
            .put("microfone", app.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED)
            .put("avisos", avisos.podeMostrar()).put("horaCerta", avisos.horaCerta()).put("ouvido", voz.temOuvido())
            .put("mao", Build.VERSION.SDK_INT < 30 ? "antigo" : MaoService.atual != null ? "ligada" : "desligada"));
        new Arquivos(app).ligar(ponte, disco);
        chaves.ligar(ponte, disco);
        new Rede(ponte, chaves, linhas).ligar();
        avisos.ligar(ponte);
        new Aparelho(app).ligar(ponte, linhas);
        voz.ligar();
        MaoService.ligar(ponte);
        ponte.quando("dormir", (a, r) -> Menoli.TELA.postDelayed(r::ok, Math.max(0, Math.min(60_000, a.getLong("ms")))));
        ponte.direto("voltar_app", (a) -> { if (!Menoli.naFrente) Menoli.voltar(app); return null; });
        ponte.direto("pronto", (a) -> { pronta = true; return null; });
        ponte.direto("sair", (a) -> { naTela().moveTaskToBack(true); return null; });
        ponte.quando("pedir_permissao", (a, r) -> naTela().pedirPermissao(a.getString("qual"), r));
        ponte.quando("salvar_arquivo", (a, r) -> naTela().salvarArquivo(a.getString("nome"), a.getString("tipo"), a.getString("texto"), disco, r));
    }
    private static MainActivity naTela() throws Falha {
        if (Menoli.atividade == null) throw new Falha("sem_tela");
        return Menoli.atividade;
    }

    // ------------------------------------------------------------ entrar e sair da tela

    void entrar(MainActivity a, ViewGroup onde) {
        contexto.setBaseContext(a);
        if (web.getParent() instanceof ViewGroup de) de.removeView(web);
        onde.addView(web, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }
    void sair(MainActivity a) {
        if (contexto.getBaseContext() != a) return;
        if (web.getParent() instanceof ViewGroup de) de.removeView(web);
        contexto.setBaseContext(app);
    }

    // ------------------------------------------------------------ de onde vêm os arquivos

    /** Só o que veio dentro do aplicativo. Qualquer outro endereço recebe uma recusa, sem tocar a internet. */
    static WebResourceResponse servir(Context c, WebResourceRequest r) {
        Uri u = r.getUrl();
        String caminho = u.getPath() == null ? "" : u.getPath().substring(Math.min(1, u.getPath().length()));
        if ("https".equals(u.getScheme()) && ORIGEM.getAuthority().equals(u.getAuthority()) && !caminho.contains("..")) {
            String tipo = TIPOS.get(caminho.substring(caminho.lastIndexOf('.') + 1));
            if (tipo != null) try {
                return new WebResourceResponse(tipo, tipo.startsWith("text/") || tipo.endsWith("json") || tipo.endsWith("xml") ? "utf-8" : null, 200, "OK",
                    Map.of("Content-Security-Policy", REGRAS, "X-Content-Type-Options", "nosniff", "Referrer-Policy", "no-referrer", "Cache-Control", "no-store"), c.getAssets().open("pagina/" + caminho));
            } catch (IOException e) { /* Não existe: cai na recusa. */ }
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Nao existe", Map.of(), new ByteArrayInputStream(new byte[0]));
    }

    private final class Dentro extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return servir(app, r); }

        /** Um link da conversa abre no navegador da pessoa, nunca aqui dentro. */
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (r.hasGesture()) try { new Aparelho(app).abrir(r.getUrl().toString()); } catch (Falha e) { Log.w("Menoli", "Link recusado."); }
            return true;
        }

        @Override public void onPageFinished(WebView v, String url) { if ((ENDERECO + "celular.html").equals(url)) ponte.ligar(web, ORIGEM); }

        /** A página caiu, por falta de memória ou por um erro dela. Começa outra: o que estava guardado continua guardado. */
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            Log.w("Menoli", "A página caiu e vai abrir de novo.");
            ponte.desligar();
            voz.desligar();
            linhas.shutdownNow();
            unica = null;
            MainActivity a = Menoli.atividade;
            if (web.getParent() instanceof ViewGroup de) de.removeView(web);
            web.destroy();
            if (a != null) a.recreate();
            return true;
        }
    }

    private final class Moldura extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> resposta, FileChooserParams p) {
            MainActivity a = Menoli.atividade;
            if (a == null) return false;
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            a.escolherArquivo(i, resposta);
            return true;
        }
        /** O que a página escreve no console pode ter algo da pessoa: só aparece na versão de testes. */
        @Override public boolean onConsoleMessage(ConsoleMessage m) {
            if (BuildConfig.DEBUG) Log.i("MenoliPagina", m.messageLevel() + " " + m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
            return true;
        }
    }
}
