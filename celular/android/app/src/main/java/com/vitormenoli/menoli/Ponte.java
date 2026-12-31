package com.vitormenoli.menoli;

import android.net.Uri;
import android.util.Log;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executor;

/** O lado de cá da conversa com a página. O canal é entregue só à página do Menoli: nenhum outro site o recebe. */
final class Ponte {
    private static final String TAG = "Menoli";

    interface Funcao { void fazer(JSONObject a, Resposta r) throws Exception; }
    interface Direta { Object fazer(JSONObject a) throws Exception; }

    /** Cada pedido tem uma resposta só: a segunda é ignorada. */
    final class Resposta {
        private final int id;
        private final String funcao;
        private boolean dada;

        private Resposta(int id, String funcao) { this.id = id; this.funcao = funcao; }

        void ok() { ok(null); }
        void ok(Object r) { dar(true, r == null ? JSONObject.NULL : r); }
        void falha(String codigo) { dar(false, codigo); }
        void falha(Throwable e) {
            if (e instanceof Falha) { falha(((Falha) e).codigo); return; }
            // Só o tipo do erro: a mensagem pode ter algo da pessoa.
            Log.w(TAG, funcao + ": " + e.getClass().getSimpleName());
            falha("falhou");
        }

        private synchronized void dar(boolean ok, Object v) {
            if (dada) return;
            dada = true;
            try { mandar(new JSONObject().put("id", id).put("ok", ok).put(ok ? "r" : "erro", v)); } catch (JSONException e) { throw new IllegalStateException(e); }
        }
    }

    private final Map<String, Funcao> funcoes = new HashMap<>();
    private WebMessagePort porta;

    /** Responde quando quiser, começando na linha da tela. */
    void quando(String f, Funcao fazer) { funcoes.put(f, fazer); }

    /** Responde na hora, na linha da tela. */
    void direto(String f, Direta fazer) { funcoes.put(f, (a, r) -> r.ok(fazer.fazer(a))); }

    /** Pode demorar: roda fora da linha da tela, na ordem de quem a executa. */
    void aoLado(Executor onde, String f, Direta fazer) {
        funcoes.put(f, (a, r) -> onde.execute(() -> {
            try { r.ok(fazer.fazer(a)); } catch (Exception e) { r.falha(e); }
        }));
    }

    void ligar(WebView web, Uri origem) {
        desligar();
        WebMessagePort[] canal = web.createWebMessageChannel();
        WebMessagePort minha = porta = canal[0];
        minha.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort p, WebMessage m) { if (porta == minha) receber(m.getData()); }
        }, Menoli.TELA);
        web.postWebMessage(new WebMessage("menoli-ponte", new WebMessagePort[] { canal[1] }), origem);
    }

    void desligar() {
        if (porta != null) try { porta.close(); } catch (IllegalStateException e) { /* Já tinha fechado com a página. */ }
        porta = null;
    }

    void evento(String ev) { evento(ev, null); }
    void evento(String ev, Object d) {
        try { mandar(new JSONObject().put("ev", ev).put("d", d == null ? JSONObject.NULL : d)); } catch (JSONException e) { throw new IllegalStateException(e); }
    }

    private void receber(String texto) {
        Resposta r;
        Funcao f;
        JSONObject a;
        try {
            JSONObject m = new JSONObject(texto);
            String nome = m.getString("f");
            r = new Resposta(m.getInt("id"), nome);
            f = funcoes.get(nome);
            a = m.optJSONObject("a");
        } catch (JSONException e) { Log.w(TAG, "Pedido ilegível."); return; }
        if (f == null) { r.falha("nao_existe"); return; }
        try { f.fazer(a == null ? new JSONObject() : a, r); } catch (Exception e) { r.falha(e); }
    }

    private void mandar(JSONObject m) {
        String texto = m.toString();
        Runnable vai = () -> { if (porta != null) try { porta.postMessage(new WebMessage(texto)); } catch (IllegalStateException e) { /* A página está fechando. */ } };
        if (Menoli.TELA.getLooper().isCurrentThread()) vai.run(); else Menoli.TELA.post(vai);
    }
}
