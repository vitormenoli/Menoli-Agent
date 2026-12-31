package com.vitormenoli.menoli;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.accessibilityservice.GestureDescription;
import android.annotation.TargetApi;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.Path;
import android.graphics.Rect;
import android.hardware.HardwareBuffer;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.Display;
import android.view.KeyEvent;
import android.view.ViewConfiguration;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

/**
 * A mão. Vê a tela e toca nela só quando a pessoa pede, e só com a mãozinha e o botão de parar à vista.
 * Antes do Android 11 não existe foto da tela para um serviço destes, e a página nem oferece a mão.
 * Quem decide o que fazer é a página; quem confere, na hora de tocar, é este serviço: o aplicativo na frente tem que ser o que ela viu.
 */
@TargetApi(30)
public final class MaoService extends AccessibilityService {
    static volatile MaoService atual;
    private static final ExecutorService LINHA = Executors.newSingleThreadExecutor((r) -> new Thread(r, "mao"));
    /** Em um celular lento, o aplicativo de baixo percebe o dedo tarde: soltando logo, segurar virava um toque. */
    private static final int SOBRA_MS = 700;
    private static final int LADO_DA_FOTO = 1568, DESCANSO_MS = 8_000, FREIO_MS = 130;

    private Tela tela;
    private Luva luva;
    private volatile boolean trabalhando, parado;
    /** O campo que acabou de ser marcado inteiro: o próximo texto entra no lugar do antigo. */
    private AccessibilityNodeInfo marcado;

    // ------------------------------------------------------------ a vida do serviço

    @Override protected void onServiceConnected() {
        tela = new Tela(this);
        luva = new Luva(this, this::parar);
        atual = this;
        descansar();
        registerReceiver(apagou, new IntentFilter(Intent.ACTION_SCREEN_OFF));
    }

    @Override public boolean onUnbind(Intent i) {
        if (atual == this) {
            atual = null;
            parar("caiu");
            luva.fechar();
            unregisterReceiver(apagou);
        }
        return super.onUnbind(i);
    }

    @Override public void onAccessibilityEvent(AccessibilityEvent e) { /* Só olha quando pedem. */ }
    @Override public void onInterrupt() { }

    /** Com a mãozinha trabalhando, qualquer tecla de volume para tudo. */
    @Override protected boolean onKeyEvent(KeyEvent e) {
        boolean volume = e.getKeyCode() == KeyEvent.KEYCODE_VOLUME_UP || e.getKeyCode() == KeyEvent.KEYCODE_VOLUME_DOWN;
        if (!volume || !trabalhando) return false;
        if (e.getAction() == KeyEvent.ACTION_DOWN) parar("pessoa");
        return true;
    }

    private final BroadcastReceiver apagou = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { parar("pessoa"); } };

    /** Daqui em diante nenhum toque sai, mesmo que a página ainda peça. */
    private void parar(String motivo) {
        if (!trabalhando) return;
        parado = true;
        trabalhando = false;
        luva.fim();
        try { Pagina.evento("parar", new JSONObject().put("motivo", motivo)); } catch (JSONException e) { throw new IllegalStateException(e); }
        Menoli.TELA.postDelayed(dormirDepois, DESCANSO_MS);
    }

    private final Runnable dormirDepois = () -> { if (!trabalhando) descansar(); };

    /** Dormindo, o serviço não recebe nada do que acontece no celular. */
    private void descansar() { ajustar(0, 0); }
    private void acordar() {
        Menoli.TELA.removeCallbacks(dormirDepois);
        ajustar(AccessibilityEvent.TYPE_WINDOWS_CHANGED | AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED, AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS | AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS
            | (trabalhando ? AccessibilityServiceInfo.FLAG_REQUEST_FILTER_KEY_EVENTS : 0) | (Build.VERSION.SDK_INT >= 33 ? AccessibilityServiceInfo.FLAG_INPUT_METHOD_EDITOR : 0));
        if (!trabalhando) Menoli.TELA.postDelayed(dormirDepois, DESCANSO_MS);
    }
    private void ajustar(int eventos, int marcas) {
        AccessibilityServiceInfo i = getServiceInfo();
        if (i == null || i.eventTypes == eventos && i.flags == marcas) return;
        i.eventTypes = eventos;
        i.flags = marcas;
        setServiceInfo(i);
    }

    // ------------------------------------------------------------ o que a página pede

    private interface NaMao { Object fazer(MaoService m, JSONObject a) throws Exception; }

    private static MaoService ou() throws Falha {
        MaoService m = atual;
        if (m == null || Build.VERSION.SDK_INT < 30) throw new Falha("caiu");
        return m;
    }
    private static void pedido(Ponte p, String f, NaMao fazer) { p.aoLado(LINHA, f, (a) -> fazer.fazer(ou(), a)); }

    static void ligar(Ponte p) {
        pedido(p, "tela_olhar", (m, a) -> m.olhar(a.optBoolean("alvos", true), a.optBoolean("voltar")));
        pedido(p, "tela_ponto", (m, a) -> m.ponto(a.getInt("x"), a.getInt("y")));
        pedido(p, "tela_foco", (m, a) -> m.foco());
        pedido(p, "tela_trazer", (m, a) -> { m.trazer(a.getString("janela")); return null; });
        pedido(p, "tela_clicar", (m, a) -> { m.clicar(a.getInt("x"), a.getInt("y"), a.getString("jeito"), a.getString("janela")); return null; });
        pedido(p, "tela_arrastar", (m, a) -> { m.arrastar(a.getInt("x"), a.getInt("y"), a.getInt("ate_x"), a.getInt("ate_y"), a.getInt("ms"), a.getString("janela")); return null; });
        pedido(p, "tela_rolar", (m, a) -> { m.rolar(a.getInt("x"), a.getInt("y"), a.getInt("passos"), a.optBoolean("deLado"), a.getString("janela")); return null; });
        pedido(p, "tela_escrever", (m, a) -> { m.escrever(a.getString("texto"), a.getString("janela")); return null; });
        pedido(p, "tela_tecla", (m, a) -> { m.tecla(a.getString("tecla"), a.optString("janela")); return null; });
        // O dedo nunca fica apertado: cada gesto já acaba solto.
        p.direto("tela_soltar", (a) -> null);
        p.quando("luva", (a, r) -> {
            MaoService m = ou();
            switch (a.getString("fazer")) {
                case "comecar" -> { m.comecar(a, r); return; }
                case "ir" -> m.luva.ir(a.getInt("x"), a.getInt("y"), a.optInt("ms"), a.optString("texto"));
                case "levar" -> m.luva.levar(a.getInt("x"), a.getInt("y"), a.optInt("ms"));
                case "jeito" -> m.luva.jeito(a.getString("jeito"), a.has("texto") ? a.getString("texto") : null);
                case "fim" -> {
                    m.trabalhando = false;
                    m.luva.fim();
                    Menoli.TELA.postDelayed(m.dormirDepois, DESCANSO_MS);
                }
                default -> throw new Falha("nao_existe");
            }
            r.ok();
        });
    }

    private void comecar(JSONObject a, Ponte.Resposta r) throws Falha, JSONException {
        if (bloqueado()) throw new Falha("bloqueado");
        parado = false;
        luva.comecar(a.optString("nome", "Menoli"), a.getJSONObject("corpo"), () -> {
            trabalhando = true;
            acordar();
            r.ok();
        }, () -> { luva.fechar(); r.falha("caiu"); });
    }

    // ------------------------------------------------------------ ver

    private boolean bloqueado() { return getSystemService(KeyguardManager.class).isKeyguardLocked(); }

    private static void esperar(long ms) throws Falha {
        try { Thread.sleep(ms); } catch (InterruptedException e) { throw new Falha("caiu"); }
    }

    /** Logo depois de acordar, o Android leva um instante para contar as janelas. */
    private List<AccessibilityWindowInfo> janelas() throws Falha {
        for (int i = 0; i < 40; i++) {
            List<AccessibilityWindowInfo> w = getWindows();
            if (Tela.frente(w) != null) return w;
            esperar(50);
        }
        throw new Falha("mudou");
    }
    private Tela.Janela frente() throws Falha { return Tela.frente(janelas()); }

    /** O Menoli sai de cima do que a pessoa quer que ele veja. */
    private void sairDaFrente() throws Falha {
        Menoli.TELA.post(() -> { if (Menoli.atividade != null) Menoli.atividade.moveTaskToBack(true); });
        for (int i = 0; i < 120; i++) {
            esperar(50);
            if (Menoli.naFrente) continue;
            Tela.Janela j = Tela.frente(getWindows());
            if (j != null && !tela.eu(j.pacote)) return;
        }
        throw new Falha("mudou");
    }

    /** O último aplicativo que contou os botões dele. */
    private String contou = "";

    private JSONObject olhar(boolean comAlvos, boolean voltar) throws Falha, JSONException {
        if (bloqueado()) throw new Falha("bloqueado");
        acordar();
        boolean estava = Menoli.naFrente;
        if (estava) sairDaFrente();
        try {
            for (int vez = 1; ; vez++) {
                try { return ver(estava, comAlvos); }
                catch (Falha f) {
                    // Um aplicativo ainda abrindo troca de janela entre a foto e a lista. Nada foi tocado, então é só olhar de novo.
                    if (vez == 4 || !f.codigo.equals("mudou")) throw f;
                    esperar(400);
                }
            }
        } finally {
            if (voltar && estava) Menoli.voltar(this);
        }
    }
    private JSONObject ver(boolean estava, boolean comAlvos) throws Falha, JSONException {
        Bitmap foto = estava ? fotoParada() : fotografar();
        Tela.Janela j = frente();
        int largura = foto.getWidth(), altura = foto.getHeight();
        if (proibida(foto, j)) throw new Falha("tela_segura");
        boolean mexe = comAlvos && !Tela.protegida(j.pacote) && !tela.eu(j.pacote);
        JSONArray alvos = mexe ? tela.alvos(j) : new JSONArray();
        // Um aplicativo que acabou de abrir demora um pouco para contar os botões dele. Um jogo não conta nunca.
        // Quem já contou antes conta de novo: depois de rolar, um celular ocupado leva mais tempo.
        int vezes = j.pacote.equals(contou) ? 14 : 3;
        for (int i = 0; mexe && alvos.length() == 0 && i < vezes; i++) {
            esperar(200);
            Tela.Janela agora = frente();
            if (!agora.pacote.equals(j.pacote)) throw new Falha("mudou");
            agora.raiz.refresh();
            alvos = tela.alvos(agora);
        }
        if (alvos.length() > 0) contou = j.pacote;
        return new JSONObject().put("largura", largura).put("altura", altura).put("foto", comprimir(foto)).put("janela", tela.contar(j)).put("alvos", alvos);
    }

    /** O Menoli acabou de sair da frente. A animação disso demora mais em um celular lento, e no meio dela a foto mostra os dois aplicativos. */
    private Bitmap fotoParada() throws Falha {
        esperar(200);
        Bitmap antes = fotografar();
        // Um vídeo tocando nunca fica parado: depois de algumas, vale a última.
        for (int i = 0; i < 4; i++) {
            esperar(320);
            Bitmap agora = fotografar();
            if (quaseIguais(antes, agora)) return agora;
            antes = agora;
        }
        return antes;
    }

    private static boolean quaseIguais(Bitmap a, Bitmap b) {
        if (a.getWidth() != b.getWidth() || a.getHeight() != b.getHeight()) return false;
        int outros = 0;
        for (int y = 0; y < 60; y++) for (int x = 0; x < 40; x++) if (a.getPixel(a.getWidth() * x / 40, a.getHeight() * y / 60) != b.getPixel(b.getWidth() * x / 40, b.getHeight() * y / 60)) outros++;
        return outros < 48;
    }

    private Bitmap fotografar() throws Falha {
        // Só a mãozinha sai da foto. O botão de parar não some nem por um instante.
        luva.esconder(true);
        try {
            esperar(50);
            for (int i = 0; i < 4; i++) {
                CountDownLatch chegou = new CountDownLatch(1);
                AtomicReference<Bitmap> foto = new AtomicReference<>();
                AtomicInteger erro = new AtomicInteger();
                takeScreenshot(Display.DEFAULT_DISPLAY, Runnable::run, new TakeScreenshotCallback() {
                    @Override public void onSuccess(ScreenshotResult r) {
                        try (HardwareBuffer b = r.getHardwareBuffer()) {
                            Bitmap daPlaca = Bitmap.wrapHardwareBuffer(b, r.getColorSpace());
                            if (daPlaca != null) foto.set(daPlaca.copy(Bitmap.Config.ARGB_8888, false));
                        }
                        chegou.countDown();
                    }
                    @Override public void onFailure(int codigo) { erro.set(codigo); chegou.countDown(); }
                });
                boolean veio;
                try { veio = chegou.await(4, TimeUnit.SECONDS); } catch (InterruptedException e) { throw new Falha("caiu"); }
                // Com o celular muito ocupado, a primeira foto pode não chegar.
                if (!veio) { if (i > 0) throw new Falha("caiu"); continue; }
                if (foto.get() != null) return foto.get();
                // O Android só deixa três fotos por segundo.
                if (erro.get() != ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT) break;
                esperar(350);
            }
            throw new Falha("barrado");
        } finally { luva.esconder(false); }
    }

    /** Aplicativo que proíbe foto da própria tela sai como um retângulo preto. Um aviso por cima dele deixa de ser todo preto: aí quem responde é o Android. */
    private boolean proibida(Bitmap foto, Tela.Janela j) {
        int preto = pretoEm(foto, j.area);
        if (preto == 100 || preto < 50 || Build.VERSION.SDK_INT < 34) return preto == 100;
        CountDownLatch chegou = new CountDownLatch(1);
        AtomicInteger erro = new AtomicInteger();
        takeScreenshotOfWindow(j.id, Runnable::run, new TakeScreenshotCallback() {
            @Override public void onSuccess(ScreenshotResult r) { r.getHardwareBuffer().close(); chegou.countDown(); }
            @Override public void onFailure(int codigo) { erro.set(codigo); chegou.countDown(); }
        });
        try { chegou.await(4, TimeUnit.SECONDS); } catch (InterruptedException e) { return true; }
        return erro.get() == ERROR_TAKE_SCREENSHOT_SECURE_WINDOW;
    }

    /** De 0 a 100, quanto do aplicativo está totalmente preto. */
    private static int pretoEm(Bitmap b, Rect area) {
        Rect r = new Rect(area);
        // As beiradas são da barra do alto e da de gestos.
        r.inset(r.width() / 20, r.height() / 8);
        if (!r.intersect(0, 0, b.getWidth(), b.getHeight()) || r.width() < 40 || r.height() < 40) return 0;
        int pretos = 0;
        for (int y = 0; y < 60; y++) for (int x = 0; x < 40; x++) if ((b.getPixel(r.left + r.width() * x / 40, r.top + r.height() * y / 60) & 0xFFFFFF) == 0) pretos++;
        return pretos * 100 / 2400;
    }

    private static String comprimir(Bitmap b) {
        float escala = Math.min(1f, LADO_DA_FOTO / (float) Math.max(b.getWidth(), b.getHeight()));
        Bitmap menor = escala < 1 ? Bitmap.createScaledBitmap(b, Math.round(b.getWidth() * escala), Math.round(b.getHeight() * escala), true) : b;
        ByteArrayOutputStream s = new ByteArrayOutputStream();
        menor.compress(Bitmap.CompressFormat.JPEG, 80, s);
        return Base64.encodeToString(s.toByteArray(), Base64.NO_WRAP);
    }

    private JSONObject ponto(int x, int y) throws Falha, JSONException {
        Tela.Janela j = Tela.noPonto(janelas(), x, y);
        return new JSONObject().put("janela", j == null ? JSONObject.NULL : tela.contar(j)).put("alvo", ouNada(j == null ? null : tela.alvoNoPonto(j, x, y)));
    }

    private JSONObject foco() throws Falha, JSONException {
        Tela.Janela j = frente();
        AccessibilityNodeInfo f = j.raiz.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        return new JSONObject().put("janela", tela.contar(j)).put("alvo", ouNada(f == null ? null : tela.descrever(f)));
    }
    private static Object ouNada(JSONObject o) { return o == null ? JSONObject.NULL : o; }

    // ------------------------------------------------------------ mexer

    /** Vale antes de cada toque e de cada letra. */
    private void podeMexer() throws Falha {
        if (!trabalhando || parado || !luva.aVista()) throw new Falha("caiu");
        if (bloqueado()) throw new Falha("bloqueado");
    }
    private void podeAqui(Tela.Janela j, String id) throws Falha {
        if (j == null) throw new Falha("mudou");
        if (Menoli.naFrente || tela.eu(j.pacote)) throw new Falha("eu");
        if (Tela.protegida(j.pacote)) throw new Falha("protegida");
        if (!j.pacote.equals(id)) throw new Falha("mudou");
    }
    private AccessibilityNodeInfo podeTocar(int x, int y, String id) throws Falha {
        podeMexer();
        marcado = null;
        if (luva.sairDeCima(x, y)) esperar(80);
        Tela.Janela j = Tela.noPonto(janelas(), x, y);
        podeAqui(j, id);
        AccessibilityNodeInfo n = Tela.maisFundo(j.raiz, x, y, new int[] { 2500 });
        if (n != null && n.isPassword()) throw new Falha("segredo");
        return n;
    }

    private void trazer(String id) throws Falha {
        podeMexer();
        if (Tela.protegida(id)) throw new Falha("protegida");
        if (tela.eu(id)) throw new Falha("eu");
        if (Menoli.naFrente) sairDaFrente();
        if (frente().pacote.equals(id)) return;
        Intent i = getPackageManager().getLaunchIntentForPackage(id);
        // A tela inicial não abre como um aplicativo.
        if (i == null) performGlobalAction(GLOBAL_ACTION_HOME); else Menoli.iniciar(this, i);
        for (int k = 0; k < 60; k++) {
            esperar(50);
            Tela.Janela j = Tela.frente(getWindows());
            if (j != null && j.pacote.equals(id)) { esperar(300); return; }
        }
        throw new Falha("mudou");
    }

    private void clicar(int x, int y, String jeito, String id) throws Falha {
        podeTocar(x, y, id);
        Path p = new Path();
        p.moveTo(x, y);
        GestureDescription.Builder g = new GestureDescription.Builder();
        switch (jeito) {
            case "um" -> g.addStroke(new GestureDescription.StrokeDescription(p, 0, 60));
            case "dois" -> g.addStroke(new GestureDescription.StrokeDescription(p, 0, 50)).addStroke(new GestureDescription.StrokeDescription(p, 160, 50));
            case "direito" -> g.addStroke(new GestureDescription.StrokeDescription(p, 0, ViewConfiguration.getLongPressTimeout() + SOBRA_MS));
            default -> throw new Falha("acao");
        }
        gesto(g.build(), 1000);
    }

    private void arrastar(int x, int y, int ateX, int ateY, int ms, String id) throws Falha {
        AccessibilityNodeInfo n = podeTocar(x, y, id);
        // Ícone e item de lista só saem do lugar depois de um toque longo.
        boolean segura = false;
        for (int i = 0; n != null && i < 6 && !segura; i++) { segura = n.isLongClickable(); n = n.getParent(); }
        passar(x, y, ateX, ateY, Math.max(150, Math.min(4000, ms)), segura ? ViewConfiguration.getLongPressTimeout() + SOBRA_MS : 0);
    }

    private void rolar(int x, int y, int passos, boolean deLado, String id) throws Falha {
        List<AccessibilityWindowInfo> todas = janelas();
        Rect a = new Rect();
        Tela.frente(todas).raiz.getBoundsInScreen(a);
        // Longe das beiradas, onde o dedo voltaria, abriria a barra do alto ou iria para a tela inicial.
        a.inset(a.width() / 10, a.height() / 8);
        int lado = deLado ? a.width() : a.height();
        // Um dedo que passa por cima do teclado aberto escreve palavras no campo.
        int teclado = Tela.altoDoTeclado(todas);
        if (teclado < a.bottom + 20) a.bottom = teclado - 20;
        if (a.height() < 80) throw new Falha("barrado");
        y = Math.min(y, a.bottom);
        podeTocar(x, y, id);
        int alcance = deLado ? a.width() : a.height();
        int[] eixo = deLado ? new int[] { a.left, a.right } : new int[] { a.top, a.bottom };
        float falta = Math.abs(passos) * lado * 0.14f;
        int fixo = deLado ? Math.max(a.top, Math.min(y, a.bottom)) : Math.max(a.left, Math.min(x, a.right));
        while (falta > 8) {
            podeMexer();
            float d = Math.min(falta, alcance * 0.8f);
            float meio = Math.max(eixo[0] + d / 2, Math.min(deLado ? x : y, eixo[1] - d / 2));
            float de = passos > 0 ? meio + d / 2 : meio - d / 2, ate = passos > 0 ? meio - d / 2 : meio + d / 2;
            passar(deLado ? de : fixo, deLado ? fixo : de, deLado ? ate : fixo, deLado ? fixo : ate, 200 + Math.round(d * 0.2f), 0);
            falta -= d;
            if (falta > 8) esperar(60);
        }
    }

    /** O dedo desliza em linha reta e freia no fim: sem o freio, a lista continuaria rolando sozinha. */
    private void passar(float x, float y, float ateX, float ateY, int ms, int segurarMs) throws Falha {
        float passo = Math.max(0.02f, (float) Math.hypot(ateX - x, ateY - y) / ms);
        Path p = new Path();
        p.moveTo(x, y);
        noLugar(p, x, y, passo * segurarMs);
        p.lineTo(ateX, ateY);
        noLugar(p, ateX, ateY, passo * FREIO_MS);
        int total = ms + segurarMs + FREIO_MS;
        gesto(new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(p, 0, total)).build(), total);
    }
    /** O gesto anda sempre na mesma velocidade. Ficar no lugar é ir e voltar um pontinho. */
    private static void noLugar(Path p, float x, float y, float quanto) { for (float f = 0; f < quanto; f += 2) { p.lineTo(x + 1, y); p.lineTo(x, y); } }

    private void gesto(GestureDescription g, long ms) throws Falha {
        podeMexer();
        CountDownLatch fim = new CountDownLatch(1);
        AtomicInteger foi = new AtomicInteger();
        boolean saiu = dispatchGesture(g, new GestureResultCallback() {
            @Override public void onCompleted(GestureDescription d) { foi.set(1); fim.countDown(); }
            // O dedo da pessoa na tela interrompe o nosso.
            @Override public void onCancelled(GestureDescription d) { foi.set(2); fim.countDown(); }
        }, Menoli.TELA);
        if (!saiu) throw new Falha("barrado");
        try { fim.await(ms + 3000, TimeUnit.MILLISECONDS); } catch (InterruptedException e) { throw new Falha("caiu"); }
        if (foi.get() != 1) throw new Falha(foi.get() == 2 ? "ocupado" : "barrado");
    }

    // ------------------------------------------------------------ escrever

    private AccessibilityNodeInfo campo(String id) throws Falha {
        podeMexer();
        Tela.Janela j = frente();
        podeAqui(j, id);
        AccessibilityNodeInfo f = j.raiz.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (f != null && f.isPassword()) throw new Falha("segredo");
        return f;
    }
    private AccessibilityNodeInfo campoDeTexto(String id) throws Falha {
        AccessibilityNodeInfo f = campo(id);
        if (f == null || !f.isEditable()) throw new Falha("sem_campo");
        return f;
    }

    private void escrever(String texto, String id) throws Falha {
        AccessibilityNodeInfo f = campoDeTexto(id);
        String antes = Tela.escrito(f);
        int[] onde = cursor(f, antes);
        marcado = null;
        trocar(f, antes.substring(0, onde[0]) + texto + antes.substring(onde[1]), onde[0] + texto.length());
    }

    /** O pedaço marcado, ou o lugar do cursor. Sem essa informação, o fim do texto. */
    private int[] cursor(AccessibilityNodeInfo f, String texto) {
        if (f.equals(marcado)) return new int[] { 0, texto.length() };
        int de = Math.min(f.getTextSelectionStart(), f.getTextSelectionEnd()), ate = Math.max(f.getTextSelectionStart(), f.getTextSelectionEnd());
        return de < 0 || ate > texto.length() ? new int[] { texto.length(), texto.length() } : new int[] { de, ate };
    }

    private void trocar(AccessibilityNodeInfo f, String texto, int cursor) throws Falha {
        Bundle a = new Bundle();
        a.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, texto);
        if (!f.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, a)) throw new Falha("acao");
        if (cursor < texto.length()) marcar(f, cursor, cursor);
    }
    private static boolean marcar(AccessibilityNodeInfo f, int de, int ate) {
        Bundle a = new Bundle();
        a.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, de);
        a.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, ate);
        return f.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, a);
    }

    private void tecla(String qual, String id) throws Falha {
        switch (qual) {
            case "voltar", "inicio", "recentes" -> {
                podeMexer();
                marcado = null;
                if (Menoli.naFrente) throw new Falha("eu");
                if (!performGlobalAction(qual.equals("voltar") ? GLOBAL_ACTION_BACK : qual.equals("inicio") ? GLOBAL_ACTION_HOME : GLOBAL_ACTION_RECENTS)) throw new Falha("barrado");
                esperar(350);
            }
            case "ctrl+a" -> {
                AccessibilityNodeInfo f = campoDeTexto(id);
                marcar(f, 0, Tela.escrito(f).length());
                marcado = f;
            }
            case "backspace" -> {
                AccessibilityNodeInfo f = campoDeTexto(id);
                String texto = Tela.escrito(f);
                int[] onde = cursor(f, texto);
                marcado = null;
                if (onde[0] == onde[1]) {
                    if (onde[0] == 0) return;
                    onde[0] = texto.offsetByCodePoints(onde[0], -1);
                }
                trocar(f, texto.substring(0, onde[0]) + texto.substring(onde[1]), onde[0]);
            }
            case "enter" -> {
                AccessibilityNodeInfo f = campo(id);
                marcado = null;
                if (f == null) throw new Falha("sem_campo");
                if (f.isEditable()) enter(f);
                else if (!f.performAction(AccessibilityNodeInfo.ACTION_CLICK)) throw new Falha("acao");
            }
            default -> throw new Falha("acao");
        }
    }

    /** A tecla que envia ou pesquisa no teclado do celular. */
    private void enter(AccessibilityNodeInfo f) throws Falha {
        if (Build.VERSION.SDK_INT >= 30 && f.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId())) return;
        if (Build.VERSION.SDK_INT >= 33 && getInputMethod() != null) {
            var ligacao = getInputMethod().getCurrentInputConnection();
            if (ligacao != null) {
                ligacao.sendKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ENTER));
                ligacao.sendKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ENTER));
                return;
            }
        }
        throw new Falha("acao");
    }
}
