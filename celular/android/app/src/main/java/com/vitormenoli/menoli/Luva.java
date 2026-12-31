package com.vitormenoli.menoli;

import android.content.Context;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.TextUtils;
import android.text.style.StyleSpan;
import android.view.Choreographer;
import android.view.Gravity;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONException;
import org.json.JSONObject;

/** O que a pessoa vê enquanto ele mexe: a mãozinha com o personagem dela e a faixa com o botão de parar. */
final class Luva {
    interface Parada { void parar(String motivo); }

    /** Em pontos da página: o tamanho da janelinha e onde fica a ponta do dedo. São os mesmos números do maozinha.css. */
    private static final int LARGURA = 460, ALTURA = 130, PONTA_X = 150, PONTA_Y = 40, FAIXA = 42, DESPEDIDA_MS = 900, GUARDA_MS = 60_000, PRAZO_MS = 7000;

    private final Context c;
    private final WindowManager wm;
    private final Parada parada;
    private final float dp;
    private WebView mao;
    private LinearLayout faixa;
    private TextView quem;
    private WindowManager.LayoutParams naMao, naFaixa;
    private boolean paginaPronta, embaixo;
    private volatile boolean faixaDesenhada, trabalhando;
    private String ladoAtual = "";
    private Runnable aoAparecer, aoFalhar;

    private float x, y, deX, deY, ateX, ateY;
    private long comeco;
    private int duracao;
    private boolean reta, andando;

    Luva(Context c, Parada parada) {
        this.c = c;
        this.parada = parada;
        wm = c.getSystemService(WindowManager.class);
        dp = c.getResources().getDisplayMetrics().density;
    }

    /** A faixa está na tela, desenhada e com o botão funcionando. */
    boolean aVista() { return trabalhando && faixaDesenhada; }

    // ------------------------------------------------------------ aparecer e sumir

    void comecar(String nome, JSONObject corpo, Runnable apareceu, Runnable falhou) throws JSONException {
        Menoli.TELA.removeCallbacks(guardar);
        Menoli.TELA.removeCallbacks(sumir);
        Menoli.TELA.removeCallbacks(prazo);
        aoAparecer = apareceu;
        aoFalhar = falhou;
        trabalhando = true;
        Point t = tamanho();
        x = t.x / 2f;
        y = t.y * 0.72f;
        porAFaixa(nome);
        porAMao();
        JSONObject vestir = new JSONObject().put("tipo", "corpo").put("forma", corpo.optString("forma")).put("pecas", corpo.optString("pecas")).put("cor", corpo.optString("cor"));
        roupa = vestir.toString();
        Menoli.TELA.postDelayed(prazo, PRAZO_MS);
        conferir();
    }
    private String roupa = "{}";
    private final Runnable prazo = () -> { Runnable f = aoFalhar; aoAparecer = aoFalhar = null; if (f != null) f.run(); };

    /** Só responde quando as duas estão desenhadas. */
    private void conferir() {
        if (aoAparecer == null || !paginaPronta || !faixaDesenhada) return;
        contar(roupa);
        lado();
        jeito("pensa", "Olhando a tela");
        Runnable a = aoAparecer;
        mao.evaluateJavascript("1", (v) -> {
            if (aoAparecer != a) return;
            aoAparecer = aoFalhar = null;
            Menoli.TELA.removeCallbacks(prazo);
            a.run();
        });
    }

    void fim() {
        if (!trabalhando) return;
        trabalhando = false;
        Menoli.TELA.removeCallbacks(prazo);
        aoAparecer = aoFalhar = null;
        tirarFaixa();
        Menoli.TELA.postDelayed(sumir, DESPEDIDA_MS);
        // Fica pronta por um tempo: um segundo pedido começa na hora.
        Menoli.TELA.postDelayed(guardar, GUARDA_MS);
    }
    private final Runnable sumir = () -> { if (mao != null) mao.setVisibility(View.GONE); };
    private final Runnable guardar = this::fecharMao;

    void fechar() {
        trabalhando = false;
        tirarFaixa();
        fecharMao();
    }
    private void tirarFaixa() {
        faixaDesenhada = false;
        if (faixa != null) wm.removeViewImmediate(faixa);
        faixa = null;
    }
    private void fecharMao() {
        paginaPronta = false;
        if (mao == null) return;
        wm.removeViewImmediate(mao);
        mao.destroy();
        mao = null;
    }

    /** A mãozinha sai da foto. Chamado fora da linha da tela, espera ela sumir de verdade. */
    void esconder(boolean sim) { Menoli.TELA.post(() -> { if (mao != null) mao.setAlpha(sim ? 0 : 1); }); }

    // ------------------------------------------------------------ andar

    void ir(int paraX, int paraY, int ms, String texto) { viajar(paraX, paraY, ms, false); jeito("aponta", texto); }
    void levar(int paraX, int paraY, int ms) { viajar(paraX, paraY, ms, true); }

    private void viajar(float paraX, float paraY, int ms, boolean emLinha) {
        if (mao == null) return;
        sairDeCimaAgora(paraX, paraY);
        deX = x; deY = y; ateX = paraX; ateY = paraY;
        duracao = ms;
        reta = emLinha;
        comeco = System.nanoTime();
        if (!andando) { andando = true; Choreographer.getInstance().postFrameCallback(this::andar); }
    }

    private void andar(long agora) {
        if (mao == null) { andando = false; return; }
        float t = duracao <= 0 ? 1 : Math.max(0, Math.min(1, (agora - comeco) / 1e6f / duracao));
        // Arrastando, acompanha o dedo em linha reta. Indo sozinha, faz uma curva leve, como uma mão.
        float s = reta ? t : t < 0.5f ? 4 * t * t * t : 1 - (float) Math.pow(-2 * t + 2, 3) / 2;
        float curva = reta ? 0 : (float) Math.sin(Math.PI * s) * 0.08f;
        x = deX + (ateX - deX) * s + (ateY - deY) * curva;
        y = deY + (ateY - deY) * s - Math.abs(ateX - deX) * curva;
        mudarLugar();
        if (t < 1) Choreographer.getInstance().postFrameCallback(this::andar);
        else { andando = false; lado(); }
    }

    private void mudarLugar() {
        naMao.x = Math.round(x - PONTA_X * dp);
        naMao.y = Math.round(y - PONTA_Y * dp);
        wm.updateViewLayout(mao, naMao);
    }

    /** O texto fica do lado em que cabe mais. */
    private void lado() {
        float direita = tamanho().x / dp - x / dp - 80, esquerda = x / dp - 10;
        boolean vira = direita < 200 && esquerda > direita;
        String m = "{\"tipo\":\"lado\",\"esquerda\":" + vira + ",\"cabe\":" + Math.max(60, Math.round(vira ? esquerda : direita)) + "}";
        if (!m.equals(ladoAtual)) { ladoAtual = m; contar(m); }
    }

    void jeito(String qual, String texto) {
        try { contar(new JSONObject().put("tipo", "jeito").put("jeito", qual).putOpt("texto", texto).toString()); } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    private void contar(String json) { if (mao != null && paginaPronta) mao.evaluateJavascript("maozinhaRecebe(" + json + ")", null); }

    // ------------------------------------------------------------ a faixa sai da frente

    /** Verdadeiro: ela estava em cima do lugar do toque e mudou de ponta. */
    boolean sairDeCima(int px, int py) {
        if (!cobre(px, py)) return false;
        Menoli.TELA.post(() -> sairDeCimaAgora(px, py));
        return true;
    }
    private boolean cobre(float px, float py) {
        WindowManager.LayoutParams f = naFaixa;
        if (f == null || faixa == null) return false;
        Rect r = new Rect(f.x, f.y, f.x + f.width, f.y + f.height);
        r.inset(0, -Math.round(6 * dp));
        return r.contains(Math.round(px), Math.round(py));
    }
    private void sairDeCimaAgora(float px, float py) {
        if (!cobre(px, py)) return;
        embaixo = !embaixo;
        lugarDaFaixa();
        wm.updateViewLayout(faixa, naFaixa);
    }

    private void lugarDaFaixa() {
        Point t = tamanho();
        int margem = Math.round(6 * dp);
        naFaixa.width = t.x - margem * 2;
        naFaixa.height = Math.round(FAIXA * dp);
        naFaixa.x = margem;
        naFaixa.y = embaixo ? t.y - naFaixa.height - Math.round(56 * dp) : margem;
    }

    // ------------------------------------------------------------ janelas

    private Point tamanho() {
        Point t = new Point();
        if (Build.VERSION.SDK_INT >= 30) { Rect r = wm.getMaximumWindowMetrics().getBounds(); t.set(r.width(), r.height()); } else wm.getDefaultDisplay().getRealSize(t);
        return t;
    }

    private WindowManager.LayoutParams janela(int largura, int altura, int marcas, String titulo) {
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(largura, altura, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED | marcas, PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.TOP | Gravity.LEFT;
        p.setTitle(titulo);
        if (Build.VERSION.SDK_INT >= 30) {
            p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            p.setFitInsetsTypes(0);
        }
        return p;
    }

    private void porAMao() {
        if (mao != null) { mao.setVisibility(View.VISIBLE); mao.setAlpha(1); mudarLugar(); return; }
        naMao = janela(Math.round(LARGURA * dp), Math.round(ALTURA * dp), WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE, "Mãozinha do Menoli");
        WebView w = mao = new WebView(c);
        w.setBackgroundColor(Color.TRANSPARENT);
        w.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        w.setVerticalScrollBarEnabled(false);
        w.setHorizontalScrollBarEnabled(false);
        Pagina.trancar(w.getSettings());
        w.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return Pagina.servir(c, r); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public void onPageFinished(WebView v, String url) { if (v == mao) { paginaPronta = true; ladoAtual = ""; conferir(); } }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                if (v == mao) { fecharMao(); if (aoFalhar != null) prazo.run(); else parada.parar("caiu"); }
                return true;
            }
        });
        naMao.x = Math.round(x - PONTA_X * dp);
        naMao.y = Math.round(y - PONTA_Y * dp);
        wm.addView(w, naMao);
        w.loadUrl(Pagina.ENDERECO + "maozinha.html");
    }

    private void porAFaixa(String nome) {
        SpannableString frase = new SpannableString(nome + " " + c.getString(R.string.usando_a_tela));
        frase.setSpan(new StyleSpan(Typeface.BOLD), 0, nome.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        if (faixa != null) { quem.setText(frase); return; }
        embaixo = false;
        quem = new TextView(c);
        quem.setText(frase);
        quem.setTextColor(Color.WHITE);
        quem.setTextSize(14);
        quem.setSingleLine(true);
        quem.setEllipsize(TextUtils.TruncateAt.END);

        View luz = new View(c);
        GradientDrawable bola = new GradientDrawable();
        bola.setShape(GradientDrawable.OVAL);
        bola.setColor(0xFF77DD77);
        luz.setBackground(bola);

        Button parar = new Button(c);
        parar.setText(R.string.parar);
        parar.setAllCaps(false);
        parar.setTextSize(15);
        parar.setTypeface(Typeface.DEFAULT_BOLD);
        parar.setTextColor(0xFF0B120D);
        parar.setStateListAnimator(null);
        parar.setMinHeight(0);
        parar.setMinimumHeight(0);
        parar.setPadding(redondo(20), 0, redondo(20), 0);
        parar.setBackground(chapa(Color.WHITE, 0));
        parar.setOnClickListener((v) -> parada.parar("pessoa"));

        LinearLayout f = new LinearLayout(c);
        f.setGravity(Gravity.CENTER_VERTICAL);
        f.setPadding(redondo(16), redondo(4), redondo(4), redondo(4));
        f.setBackground(chapa(0xF0070C09, 0x33FFFFFF));
        LinearLayout.LayoutParams ponto = new LinearLayout.LayoutParams(redondo(9), redondo(9));
        ponto.rightMargin = redondo(10);
        f.addView(luz, ponto);
        f.addView(quem, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        f.addView(parar, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.MATCH_PARENT));

        faixa = f;
        naFaixa = janela(0, 0, 0, "Parar o Menoli");
        lugarDaFaixa();
        f.getViewTreeObserver().addOnDrawListener(new ViewTreeObserver.OnDrawListener() {
            private boolean foi;
            @Override public void onDraw() { if (!foi) { foi = true; Menoli.TELA.post(() -> { if (faixa == f) { faixaDesenhada = true; conferir(); } }); } }
        });
        wm.addView(f, naFaixa);
    }

    private int redondo(float v) { return Math.round(v * dp); }
    private GradientDrawable chapa(int cor, int borda) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(cor);
        g.setCornerRadius(FAIXA * dp);
        if (borda != 0) g.setStroke(Math.max(1, redondo(1)), borda);
        return g;
    }
}
