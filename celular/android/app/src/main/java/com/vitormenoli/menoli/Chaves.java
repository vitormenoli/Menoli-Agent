package com.vitormenoli.menoli;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.concurrent.Executor;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * As chaves das IAs, cifradas com uma chave que mora no cofre do Android e não sai de lá.
 * Cada uma só vale para o endereço em que a pessoa a guardou, e a página nunca a recebe de volta.
 */
final class Chaves {
    private static final String COFRE = "AndroidKeyStore";
    private static final String NOME = "menoli-chaves";
    private static final Pattern ID = Pattern.compile("[a-z0-9-]{1,40}");
    private final SharedPreferences guardadas;

    Chaves(Context app) { guardadas = app.getSharedPreferences("chaves", Context.MODE_PRIVATE); }

    void ligar(Ponte p, Executor disco) {
        p.aoLado(disco, "chaves", (a) -> {
            JSONArray lista = new JSONArray();
            for (String id : guardadas.getAll().keySet()) lista.put(new JSONObject().put("id", id).put("origem", ficha(id).getString("origem")));
            return lista;
        });
        p.aoLado(disco, "chave", (a) -> {
            String id = a.getString("id"), origem = a.getString("origem"), valor = a.getString("valor");
            if (!ID.matcher(id).matches()) throw new Falha("nome");
            if (valor.isEmpty()) { guardadas.edit().remove(id).commit(); return null; }
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, mestra());
            c.updateAAD(deQuem(id, origem));
            byte[] dado = c.doFinal(valor.getBytes(StandardCharsets.UTF_8));
            guardadas.edit().putString(id, new JSONObject().put("origem", origem).put("iv", texto(c.getIV())).put("dado", texto(dado)).toString()).commit();
            return null;
        });
    }

    /** A chave de verdade, só para o pedido que vai ao endereço dela. */
    String abrir(String id, String origem) throws Falha {
        try {
            if (!guardadas.contains(id)) throw new Falha("chave");
            JSONObject f = ficha(id);
            if (!f.getString("origem").equals(origem)) throw new Falha("chave");
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, mestra(), new GCMParameterSpec(128, bytes(f.getString("iv"))));
            c.updateAAD(deQuem(id, origem));
            return new String(c.doFinal(bytes(f.getString("dado"))), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | JSONException e) {
            throw new Falha("chave");
        }
    }

    private JSONObject ficha(String id) throws JSONException { return new JSONObject(guardadas.getString(id, "{}")); }
    private static byte[] deQuem(String id, String origem) { return (id + "\n" + origem).getBytes(StandardCharsets.UTF_8); }
    private static String texto(byte[] b) { return Base64.encodeToString(b, Base64.NO_WRAP); }
    private static byte[] bytes(String t) { return Base64.decode(t, Base64.NO_WRAP); }

    private static synchronized SecretKey mestra() throws GeneralSecurityException {
        KeyStore cofre = KeyStore.getInstance(COFRE);
        try { cofre.load(null); } catch (java.io.IOException e) { throw new GeneralSecurityException(e); }
        if (cofre.getKey(NOME, null) instanceof SecretKey pronta) return pronta;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, COFRE);
        g.init(new KeyGenParameterSpec.Builder(NOME, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return g.generateKey();
    }
}
