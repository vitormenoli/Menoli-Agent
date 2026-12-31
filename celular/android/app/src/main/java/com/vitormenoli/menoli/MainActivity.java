package com.vitormenoli.menoli;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.WindowInsets;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executor;

/** A moldura da página: o espaço na tela, as permissões e os arquivos que a pessoa escolhe. */
public final class MainActivity extends Activity {
    private static final int ESCOLHER = 1, SALVAR = 2, PERMISSAO = 3;
    private static final long ESPERA_DA_PAGINA = 5000;
    private static final int NAVEGADOR_MINIMO = 111;

    private Pagina pagina;
    private ValueCallback<Uri[]> escolha;
    private Ponte.Resposta salvando, permitindo;
    private String textoParaSalvar;
    private Executor disco;
    private long pediuEm;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        Menoli.atividade = this;
        FrameLayout raiz = new FrameLayout(this);
        raiz.setBackgroundColor(getColor(R.color.fundo));
        // A página fica entre as barras do sistema, e encolhe quando o teclado sobe.
        raiz.setOnApplyWindowInsetsListener((v, i) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets s = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(s.left, s.top, s.right, s.bottom);
                return WindowInsets.CONSUMED;
            }
            v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
            return i.consumeSystemWindowInsets();
        });
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else raiz.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        setContentView(raiz);
        if (navegadorVelho()) { avisarNavegadorVelho(raiz); return; }
        pagina = Pagina.de(this);
        pagina.entrar(this, raiz);
        long comecou = SystemClock.uptimeMillis();
        // A tela de abertura do Android fica até a página estar desenhada.
        raiz.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
            @Override public boolean onPreDraw() {
                if (!pagina.pronta && SystemClock.uptimeMillis() - comecou < ESPERA_DA_PAGINA) { raiz.postInvalidateDelayed(50); return false; }
                raiz.getViewTreeObserver().removeOnPreDrawListener(this);
                return true;
            }
        });
    }

    @Override protected void onResume() {
        super.onResume();
        Menoli.naFrente = true;
        if (pagina == null) return;
        pagina.ponte.evento("voltou");
        // Uma permissão que se dá nos ajustes não avisa: a resposta é a volta da pessoa.
        if (permitindo != null && pediuEm > 0 && SystemClock.uptimeMillis() - pediuEm > 300) { permitindo.ok(); permitindo = null; }
    }

    @Override protected void onPause() {
        Menoli.naFrente = false;
        if (pagina != null) pagina.ponte.evento("saiu");
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (pagina != null) pagina.sair(this);
        if (Menoli.atividade == this) Menoli.atividade = null;
        if (escolha != null) escolha.onReceiveValue(null);
        super.onDestroy();
    }

    /** O botão de voltar fecha o que estiver aberto na página. Sem nada aberto, ela pede para sair. */
    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (pagina != null && pagina.pronta) pagina.ponte.evento("voltar"); else moveTaskToBack(true);
    }

    // ------------------------------------------------------------ o navegador interno do Android

    /** A página usa coisas que o navegador interno só tem a partir desta versão. Quem o atualiza é a Play Store. */
    private static boolean navegadorVelho() {
        PackageInfo p = WebView.getCurrentWebViewPackage();
        if (p == null || p.versionName == null) return p == null;
        try { return Integer.parseInt(p.versionName.split("\\.")[0]) < NAVEGADOR_MINIMO; } catch (NumberFormatException e) { return false; }
    }

    private void avisarNavegadorVelho(FrameLayout raiz) {
        LinearLayout meio = new LinearLayout(this);
        meio.setOrientation(LinearLayout.VERTICAL);
        meio.setGravity(Gravity.CENTER);
        int margem = Math.round(28 * getResources().getDisplayMetrics().density);
        meio.setPadding(margem, margem, margem, margem);
        TextView texto = new TextView(this);
        texto.setText(R.string.navegador_velho);
        texto.setTextSize(17);
        texto.setGravity(Gravity.CENTER);
        texto.setPadding(0, 0, 0, margem);
        Button abrir = new Button(this);
        abrir.setText(R.string.atualizar);
        abrir.setAllCaps(false);
        abrir.setOnClickListener((v) -> {
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview"))); } catch (ActivityNotFoundException e) { finish(); }
        });
        meio.addView(texto);
        meio.addView(abrir, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        raiz.addView(meio);
    }

    // ------------------------------------------------------------ permissões

    void pedirPermissao(String qual, Ponte.Resposta r) throws Falha {
        if (permitindo != null) permitindo.ok();
        permitindo = r;
        pediuEm = 0;
        Aparelho aparelho = new Aparelho(getApplicationContext());
        switch (qual) {
            case "microfone" -> requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, PERMISSAO);
            case "avisos" -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, PERMISSAO);
                else ajustes(aparelho, "notificacoes");
            }
            case "hora_certa" -> ajustes(aparelho, "alarmes");
            case "mao" -> ajustes(aparelho, "acessibilidade");
            case "restritas" -> ajustes(aparelho, "app");
            default -> { permitindo = null; throw new Falha("nao_existe"); }
        }
    }

    private void ajustes(Aparelho aparelho, String qual) throws Falha {
        try { aparelho.painel(qual); } catch (Falha e) { permitindo = null; throw e; }
        pediuEm = SystemClock.uptimeMillis();
    }

    @Override public void onRequestPermissionsResult(int codigo, String[] quais, int[] respostas) {
        if (codigo != PERMISSAO || permitindo == null || quais.length == 0) return;
        // Depois de duas recusas o Android não pergunta mais: só nos ajustes.
        if (respostas[0] != PackageManager.PERMISSION_GRANTED && !shouldShowRequestPermissionRationale(quais[0])) {
            try { ajustes(new Aparelho(getApplicationContext()), "app"); return; } catch (Falha e) { permitindo = null; return; }
        }
        permitindo.ok();
        permitindo = null;
    }

    // ------------------------------------------------------------ arquivos

    void escolherArquivo(Intent i, ValueCallback<Uri[]> resposta) {
        if (escolha != null) escolha.onReceiveValue(null);
        escolha = resposta;
        try { startActivityForResult(i, ESCOLHER); } catch (ActivityNotFoundException e) { escolha = null; resposta.onReceiveValue(null); }
    }

    void salvarArquivo(String nome, String tipo, String texto, Executor onde, Ponte.Resposta r) throws Falha {
        if (salvando != null) salvando.falha("cancelado");
        salvando = r;
        textoParaSalvar = texto;
        disco = onde;
        try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(tipo).putExtra(Intent.EXTRA_TITLE, nome), SALVAR); }
        catch (ActivityNotFoundException e) { salvando = null; throw new Falha("nao_existe"); }
    }

    @Override protected void onActivityResult(int codigo, int resultado, Intent i) {
        super.onActivityResult(codigo, resultado, i);
        boolean ok = resultado == RESULT_OK && i != null;
        if (codigo == ESCOLHER && escolha != null) {
            ValueCallback<Uri[]> r = escolha;
            escolha = null;
            ClipData varios = ok ? i.getClipData() : null;
            Uri[] quais = varios != null ? new Uri[varios.getItemCount()] : ok && i.getData() != null ? new Uri[] { i.getData() } : null;
            for (int k = 0; varios != null && k < quais.length; k++) quais[k] = varios.getItemAt(k).getUri();
            r.onReceiveValue(quais);
        } else if (codigo == SALVAR && salvando != null) {
            Ponte.Resposta r = salvando;
            String texto = textoParaSalvar;
            salvando = null;
            textoParaSalvar = null;
            // Desistir de escolher o lugar não é um erro.
            if (!ok || i.getData() == null) { r.ok(false); return; }
            disco.execute(() -> {
                try (OutputStream s = getContentResolver().openOutputStream(i.getData(), "wt")) {
                    s.write(texto.getBytes(StandardCharsets.UTF_8));
                    r.ok(true);
                } catch (Exception e) { r.falha(e); }
            });
        }
    }
}
