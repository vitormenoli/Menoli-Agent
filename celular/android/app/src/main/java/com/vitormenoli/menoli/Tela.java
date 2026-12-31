package com.vitormenoli.menoli;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Rect;
import android.graphics.Region;
import android.os.Build;
import android.os.Bundle;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Lê o que está na tela e descreve como a página espera. Não mexe em nada. */
final class Tela {
    private static final int MAX_NOS = 2500, MAX_ALVOS = 140;
    /** Telas do sistema em que ninguém toca por outra pessoa: permissões, instalação, ajustes e a barra do alto. */
    private static final Set<String> DO_SISTEMA = Set.of("android", "com.android.systemui", "com.android.settings", "com.samsung.android.settings", "com.miui.securitycenter", "com.samsung.android.permissioncontroller", "com.samsung.android.packageinstaller");

    private final Context app;
    Tela(Context app) { this.app = app; }

    /** Uma janela de aplicativo com o conteúdo dela. */
    static final class Janela {
        final AccessibilityNodeInfo raiz;
        final String pacote;
        final Rect area = new Rect();
        final int id;
        Janela(AccessibilityWindowInfo w, AccessibilityNodeInfo raiz) {
            this.raiz = raiz;
            id = w.getId();
            pacote = String.valueOf(raiz.getPackageName());
            w.getBoundsInScreen(area);
        }
    }

    static Janela deJanela(AccessibilityWindowInfo w) {
        AccessibilityNodeInfo raiz = w.getRoot();
        return raiz == null || raiz.getPackageName() == null ? null : new Janela(w, raiz);
    }

    boolean eu(String pacote) { return pacote.equals(app.getPackageName()); }
    static boolean protegida(String pacote) { return DO_SISTEMA.contains(pacote) || pacote.endsWith(".permissioncontroller") || pacote.endsWith(".packageinstaller"); }

    /** O aplicativo da frente. O teclado, a barra do alto e a própria mãozinha não contam. */
    static Janela frente(List<AccessibilityWindowInfo> todas) {
        AccessibilityWindowInfo achada = null;
        for (AccessibilityWindowInfo w : todas) {
            if (w.getType() != AccessibilityWindowInfo.TYPE_APPLICATION || w.isInPictureInPictureMode()) continue;
            if (achada == null || w.isActive() && !achada.isActive()) achada = w;
        }
        return achada == null ? null : deJanela(achada);
    }

    /** A primeira janela, de cima para baixo, que recebe um toque naquele ponto. */
    static Janela noPonto(List<AccessibilityWindowInfo> todas, int x, int y) {
        for (AccessibilityWindowInfo w : todas) {
            if (w.getType() != AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY && ondePega(w).contains(x, y)) return deJanela(w);
        }
        return null;
    }

    /** A parte da janela que recebe toques. */
    private static Region ondePega(AccessibilityWindowInfo w) {
        Region r = new Region();
        if (Build.VERSION.SDK_INT >= 33) w.getRegionInScreen(r);
        else { Rect b = new Rect(); w.getBoundsInScreen(b); r.set(b); }
        return r;
    }

    /** Onde começa o teclado aberto. Sem teclado, um número que não corta nada. */
    static int altoDoTeclado(List<AccessibilityWindowInfo> todas) {
        for (AccessibilityWindowInfo w : todas) {
            Region r = w.getType() == AccessibilityWindowInfo.TYPE_INPUT_METHOD ? ondePega(w) : null;
            if (r != null && !r.isEmpty()) return r.getBounds().top;
        }
        return Integer.MAX_VALUE;
    }

    JSONObject contar(Janela j) throws JSONException {
        return new JSONObject().put("id", j.pacote).put("programa", j.pacote).put("titulo", nome(j.pacote)).put("protegida", protegida(j.pacote)).put("eu", eu(j.pacote)).put("area", area(j.area));
    }

    private String nome(String pacote) {
        try {
            PackageManager pm = app.getPackageManager();
            ApplicationInfo i = pm.getApplicationInfo(pacote, 0);
            return pm.getApplicationLabel(i).toString();
        } catch (PackageManager.NameNotFoundException e) { return pacote; }
    }

    private static JSONObject area(Rect r) throws JSONException { return new JSONObject().put("x", r.left).put("y", r.top).put("l", r.width()).put("a", r.height()); }

    // ------------------------------------------------------------ elementos

    JSONArray alvos(Janela j) throws JSONException {
        JSONArray lista = new JSONArray();
        juntar(j.raiz, j.area, lista, new int[] { MAX_NOS });
        return lista;
    }

    private void juntar(AccessibilityNodeInfo n, Rect janela, JSONArray lista, int[] restam) throws JSONException {
        if (n == null || --restam[0] < 0 || lista.length() >= MAX_ALVOS || !n.isVisibleToUser()) return;
        if (serve(n)) {
            Rect r = new Rect();
            n.getBoundsInScreen(r);
            if (r.intersect(janela) && r.width() > 3 && r.height() > 3) lista.put(descrever(n, r));
        }
        for (int i = 0; i < n.getChildCount(); i++) juntar(n.getChild(i), janela, lista, restam);
    }

    private static boolean serve(AccessibilityNodeInfo n) { return n.isClickable() || n.isLongClickable() || n.isEditable() || n.isCheckable(); }

    /** O elemento que receberia um toque ali: o mais fundo que contém o ponto, ou quem o segura. */
    JSONObject alvoNoPonto(Janela j, int x, int y) throws JSONException {
        AccessibilityNodeInfo fundo = maisFundo(j.raiz, x, y, new int[] { MAX_NOS });
        AccessibilityNodeInfo n = fundo;
        for (int i = 0; n != null && !serve(n) && i < 12; i++) n = n.getParent();
        if (n == null) n = fundo;
        return n == null || n.equals(j.raiz) && !serve(n) ? null : descrever(n);
    }

    static AccessibilityNodeInfo maisFundo(AccessibilityNodeInfo n, int x, int y, int[] restam) {
        if (n == null || --restam[0] < 0 || !n.isVisibleToUser()) return null;
        // De trás para a frente: o último desenhado fica por cima. Um filho pode passar da beirada do pai.
        for (int i = n.getChildCount() - 1; i >= 0; i--) {
            AccessibilityNodeInfo f = maisFundo(n.getChild(i), x, y, restam);
            if (f != null) return f;
        }
        Rect r = new Rect();
        n.getBoundsInScreen(r);
        return r.contains(x, y) ? n : null;
    }

    JSONObject descrever(AccessibilityNodeInfo n) throws JSONException {
        Rect r = new Rect();
        n.getBoundsInScreen(r);
        return descrever(n, r);
    }

    private JSONObject descrever(AccessibilityNodeInfo n, Rect r) throws JSONException {
        String tipo = tipo(n);
        JSONObject a = new JSONObject().put("tipo", tipo).put("nome", nome(n, tipo)).put("area", area(r));
        if (n.isPassword()) return a.put("segredo", true);
        if (tipo.equals("campo")) { if (!escrito(n).isEmpty()) a.put("valor", curto(escrito(n), 200)); }
        else if (n.isCheckable()) a.put("valor", n.isChecked() ? "marcado" : "desmarcado");
        return a;
    }

    private static String tipo(AccessibilityNodeInfo n) {
        if (n.isEditable()) return "campo";
        String classe = String.valueOf(n.getClassName()).toLowerCase(Locale.ROOT);
        Bundle x = n.getExtras();
        // Páginas da internet contam o papel de cada coisa por aqui.
        String papel = (x.getCharSequence("AccessibilityNodeInfo.chromeRole", "") + " " + x.getCharSequence("AccessibilityNodeInfo.roleDescription", "")).toLowerCase(Locale.ROOT);
        if (papel.contains("link")) return "link";
        if (classe.contains("radiobutton")) return "opcao";
        if (n.isCheckable()) return "caixa";
        if (papel.contains("tab") || papel.contains("guia") || classe.endsWith("tab")) return "aba";
        if (papel.contains("menuitem")) return "menu";
        if (classe.contains("spinner")) return "lista";
        if (classe.contains("button") || papel.contains("button") || papel.contains("bot")) return "botao";
        if (!serve(n)) return "texto";
        return n.getCollectionItemInfo() != null ? "item" : "botao";
    }

    private static String nome(AccessibilityNodeInfo n, String tipo) {
        boolean campo = tipo.equals("campo");
        String nome = limpo(n.getContentDescription());
        if (nome.isEmpty() && campo) nome = limpo(n.getHintText());
        if (nome.isEmpty() && n.getLabeledBy() != null) nome = limpo(n.getLabeledBy().getText());
        if (nome.isEmpty() && !campo && !n.isPassword()) nome = limpo(n.getText());
        if (nome.isEmpty() && !campo) { StringBuilder s = new StringBuilder(); deDentro(n, s, 5); nome = s.toString().trim(); }
        if (nome.isEmpty()) nome = limpo(n.getTooltipText());
        if (nome.isEmpty() && n.getViewIdResourceName() != null) nome = n.getViewIdResourceName().replaceFirst("^.*/", "").replace('_', ' ');
        return curto(nome, 160);
    }

    /** O texto de um cartão ou de uma linha está nas partes dele. */
    private static void deDentro(AccessibilityNodeInfo n, StringBuilder s, int fundo) {
        for (int i = 0; i < n.getChildCount() && s.length() < 160 && fundo > 0; i++) {
            AccessibilityNodeInfo f = n.getChild(i);
            if (f == null || f.isPassword() || f.isEditable() || !f.isVisibleToUser()) continue;
            String t = limpo(f.getText());
            if (t.isEmpty()) t = limpo(f.getContentDescription());
            if (!t.isEmpty()) s.append(t).append(' '); else deDentro(f, s, fundo - 1);
        }
    }

    /** O que a pessoa escreveu. O texto cinza de exemplo não conta. */
    static String escrito(AccessibilityNodeInfo n) { return n.isShowingHintText() || n.getText() == null ? "" : n.getText().toString(); }
    private static String limpo(CharSequence t) { return t == null ? "" : t.toString().replaceAll("\\s+", " ").trim(); }
    private static String curto(String t, int max) { return t.length() > max ? t.substring(0, max) : t; }
}
