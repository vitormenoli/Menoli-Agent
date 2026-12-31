package com.vitormenoli.menoli;

import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.MalformedURLException;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLSocketFactory;

/**
 * A internet da página: sem cookie, sem seguir desvio e com a chave posta só aqui.
 * Uma página pública nunca leva a um aparelho da casa, e sem criptografia ele só fala com a casa.
 */
final class Rede {
    private static final Pattern LUGAR = Pattern.compile("\\{\\{chave ([a-z0-9-]+)\\}\\}");
    private static final Set<String> METODOS = Set.of("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD");
    private static final int ESPERA_MS = 20_000, SILENCIO_MS = 300_000, PEDACO = 16 * 1024;

    private final Ponte ponte;
    private final Chaves chaves;
    private final ExecutorService linhas;
    private final Map<Integer, HttpURLConnection> abertas = new ConcurrentHashMap<>();
    /** Quem foi cancelado antes de a conexão existir. */
    private final Set<Integer> largadas = ConcurrentHashMap.newKeySet();

    Rede(Ponte ponte, Chaves chaves, ExecutorService linhas) {
        this.ponte = ponte;
        this.chaves = chaves;
        this.linhas = linhas;
    }

    void ligar() {
        ponte.quando("buscar", (a, r) -> linhas.execute(() -> buscar(a, r)));
        ponte.quando("parar_busca", (a, r) -> {
            int n = a.getInt("n");
            HttpURLConnection c = abertas.remove(n);
            if (c == null) largadas.add(n); else linhas.execute(c::disconnect);
            r.ok();
        });
        ponte.aoLado(linhas, "rede_local", (a) -> new JSONObject().put("enderecos", locais()).put("nome", android.os.Build.MODEL));
    }

    /** Os números deste celular na rede de casa, para procurar o PC ao lado. Os dados móveis ficam de fora. */
    private static JSONArray locais() throws IOException {
        JSONArray lista = new JSONArray();
        for (NetworkInterface i : java.util.Collections.list(NetworkInterface.getNetworkInterfaces())) {
            if (!i.isUp() || i.isLoopback() || i.isPointToPoint() || i.getName().startsWith("rmnet")) continue;
            for (InetAddress e : java.util.Collections.list(i.getInetAddresses())) if (e instanceof Inet4Address && e.isSiteLocalAddress()) lista.put(e.getHostAddress());
        }
        return lista;
    }

    private void buscar(JSONObject a, Ponte.Resposta r) {
        int n = a.optInt("n");
        boolean respondeu = false;
        HttpURLConnection c = null;
        try {
            c = abrir(a);
            abertas.put(n, c);
            if (largadas.remove(n)) throw new IOException("largada");
            if (a.has("corpo")) {
                c.setDoOutput(true);
                try (var s = c.getOutputStream()) { s.write(a.getString("corpo").getBytes(StandardCharsets.UTF_8)); }
            }
            int status = c.getResponseCode();
            JSONObject cabecalhos = new JSONObject();
            for (Map.Entry<String, java.util.List<String>> h : c.getHeaderFields().entrySet()) {
                if (h.getKey() == null || h.getKey().toLowerCase(java.util.Locale.ROOT).startsWith("set-cookie")) continue;
                cabecalhos.put(h.getKey().toLowerCase(java.util.Locale.ROOT), String.join(", ", h.getValue()));
            }
            r.ok(new JSONObject().put("status", status).put("cabecalhos", cabecalhos));
            respondeu = true;
            InputStream corpo = status >= 400 ? c.getErrorStream() : c.getInputStream();
            if (corpo != null) try (corpo) {
                byte[] b = new byte[PEDACO];
                for (int lido; (lido = corpo.read(b)) >= 0 && abertas.containsKey(n); ) if (lido > 0) ponte.evento("rede", new JSONObject().put("n", n).put("b", Base64.encodeToString(b, 0, lido, Base64.NO_WRAP)));
            }
            ponte.evento("rede", new JSONObject().put("n", n).put("fim", true));
        } catch (Exception e) {
            if (!respondeu) { r.falha(causa(e)); return; }
            try { ponte.evento("rede", new JSONObject().put("n", n).put("erro", "rede")); } catch (JSONException x) { throw new IllegalStateException(x); }
        } finally {
            abertas.remove(n);
            largadas.remove(n);
            if (c != null) c.disconnect();
        }
    }

    /** A recusa do nosso conferente pode chegar embrulhada em um erro de rede. */
    private static Throwable causa(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) if (t instanceof Particular) return new Falha("rede_particular");
        return e instanceof IOException && !(e instanceof MalformedURLException) ? new Falha("rede") : e;
    }

    private HttpURLConnection abrir(JSONObject a) throws IOException, JSONException, Falha {
        URL url = new URL(a.getString("url"));
        boolean segura = url.getProtocol().equals("https"), publico = a.optBoolean("publico");
        if (!segura && !url.getProtocol().equals("http") || url.getUserInfo() != null || url.getHost().isEmpty()) throw new Falha("endereco");
        String metodo = a.optString("metodo", "GET");
        if (!METODOS.contains(metodo)) throw new Falha("metodo");
        URL vai = url;
        String maquina = null;
        if (publico || !segura) {
            // Sem criptografia não há certificado para provar com quem se fala: usa o número já conferido.
            InetAddress onde = resolver(url.getHost(), publico);
            if (!segura) {
                String numero = onde.getHostAddress();
                vai = new URL("http", onde instanceof Inet6Address ? "[" + numero.replaceFirst("%.*", "") + "]" : numero, url.getPort(), url.getFile());
                maquina = url.getHost() + (url.getPort() < 0 ? "" : ":" + url.getPort());
            }
        }
        HttpURLConnection c = (HttpURLConnection) vai.openConnection();
        if (publico && c instanceof HttpsURLConnection s) s.setSSLSocketFactory(new SoPublico(HttpsURLConnection.getDefaultSSLSocketFactory()));
        c.setInstanceFollowRedirects(false);
        c.setUseCaches(false);
        int espera = a.optInt("espera");
        c.setConnectTimeout(espera > 0 ? espera : ESPERA_MS);
        c.setReadTimeout(espera > 0 ? espera : publico ? ESPERA_MS : SILENCIO_MS);
        c.setRequestMethod(metodo);
        // Nem o modelo do celular vai junto.
        c.setRequestProperty("User-Agent", "Menoli/" + BuildConfig.VERSION_NAME);
        c.setRequestProperty("Accept-Encoding", "identity");
        JSONObject cabecalhos = a.optJSONObject("cabecalhos");
        if (cabecalhos != null) for (Iterator<String> i = cabecalhos.keys(); i.hasNext(); ) {
            String nome = i.next();
            if (nome.equalsIgnoreCase("host") || nome.equalsIgnoreCase("accept-encoding") || nome.equalsIgnoreCase("content-length")) continue;
            c.setRequestProperty(nome, comChave(cabecalhos.getString(nome), url));
        }
        if (maquina != null) c.setRequestProperty("Host", maquina);
        return c;
    }

    private String comChave(String valor, URL url) throws Falha {
        Matcher m = LUGAR.matcher(valor);
        StringBuffer pronto = new StringBuffer();
        while (m.find()) m.appendReplacement(pronto, Matcher.quoteReplacement(chaves.abrir(m.group(1), origem(url))));
        return m.appendTail(pronto).toString();
    }

    /** Como o navegador escreve a origem: sem a porta de sempre. */
    static String origem(URL u) {
        String maquina = u.getHost().toLowerCase(java.util.Locale.ROOT);
        return u.getProtocol() + "://" + maquina + (u.getPort() < 0 || u.getPort() == u.getDefaultPort() ? "" : ":" + u.getPort());
    }

    /** Um nome que aponta para vários lugares só passa se todos passarem. */
    private static InetAddress resolver(String nome, boolean querPublico) throws IOException {
        String limpo = nome.startsWith("[") ? nome.substring(1, nome.length() - 1) : nome;
        InetAddress[] todos = InetAddress.getAllByName(limpo);
        for (InetAddress i : todos) if (ehPublico(i) != querPublico) throw new Particular();
        return todos[0];
    }

    static boolean ehPublico(InetAddress i) {
        if (i.isAnyLocalAddress() || i.isLoopbackAddress() || i.isLinkLocalAddress() || i.isSiteLocalAddress() || i.isMulticastAddress()) return false;
        byte[] b = i.getAddress();
        int p = b[0] & 255, s = b[1] & 255;
        if (i instanceof Inet4Address) {
            int t = b[2] & 255;
            // Reservados, operadora (100.64/10) e os que só existem em exemplos e medições.
            return p != 0 && p < 240 && !(p == 100 && s >= 64 && s < 128) && !(p == 192 && s == 0 && (t == 0 || t == 2)) && !(p == 192 && s == 88 && t == 99)
                && !(p == 198 && (s == 18 || s == 19 || s == 51 && t == 100)) && !(p == 203 && s == 0 && t == 113);
        }
        // Operadora só com IPv6: o endereço antigo vem no fim deste prefixo.
        if (p == 0 && s == 0x64 && (b[2] & 255) == 0xff && (b[3] & 255) == 0x9b) {
            for (int k = 4; k < 12; k++) if (b[k] != 0) return false;
            try { return ehPublico(InetAddress.getByAddress(new byte[] { b[12], b[13], b[14], b[15] })); } catch (java.net.UnknownHostException e) { return false; }
        }
        // Só 2000::/3 é internet de verdade; destes, 2002::/16 e 2001::/23 embrulham outros endereços.
        return (p & 0xe0) == 0x20 && !(p == 0x20 && s == 0x02) && !(p == 0x20 && s == 0x01 && (b[2] & 0xfe) == 0);
    }

    /** O endereço fica na rede da casa quando devia ser da internet, ou o contrário. */
    static final class Particular extends IOException { Particular() { super("rede_particular"); } }

    /** Confere o número já conectado, antes de mandar qualquer coisa: um nome pode mudar de lugar entre a conferência e a conexão. */
    private static final class SoPublico extends SSLSocketFactory {
        private final SSLSocketFactory de;
        SoPublico(SSLSocketFactory de) { this.de = de; }

        @Override public Socket createSocket(Socket s, String nome, int porta, boolean fechar) throws IOException {
            if (s.getInetAddress() == null || !ehPublico(s.getInetAddress())) { s.close(); throw new Particular(); }
            return de.createSocket(s, nome, porta, fechar);
        }
        @Override public String[] getDefaultCipherSuites() { return de.getDefaultCipherSuites(); }
        @Override public String[] getSupportedCipherSuites() { return de.getSupportedCipherSuites(); }
        // O Android só usa o de cima. Os outros abririam a conexão sem passar pela conferência.
        @Override public Socket createSocket(String n, int p) throws IOException { throw new Particular(); }
        @Override public Socket createSocket(String n, int p, InetAddress i, int l) throws IOException { throw new Particular(); }
        @Override public Socket createSocket(InetAddress n, int p) throws IOException { throw new Particular(); }
        @Override public Socket createSocket(InetAddress n, int p, InetAddress i, int l) throws IOException { throw new Particular(); }
    }
}
