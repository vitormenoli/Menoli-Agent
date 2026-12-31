package com.vitormenoli.menoli;

import android.content.Context;
import android.util.AtomicFile;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/** Os arquivos do Menoli, na pasta que só ele abre. Gravar troca o arquivo inteiro de uma vez: sem luz no meio, fica o antigo. */
final class Arquivos {
    private static final Pattern NOME = Pattern.compile("[a-z0-9][a-z0-9._-]{0,80}");
    private final File pasta;

    Arquivos(Context app) {
        pasta = new File(app.getFilesDir(), "menoli");
        pasta.mkdirs();
    }

    void ligar(Ponte p, java.util.concurrent.Executor disco) {
        p.aoLado(disco, "ler", (a) -> {
            AtomicFile f = arquivo(a);
            try { return new String(f.readFully(), StandardCharsets.UTF_8); } catch (java.io.FileNotFoundException e) { return null; }
        });
        p.aoLado(disco, "guardar", (a) -> { gravar(arquivo(a), a.getString("texto")); return null; });
        p.aoLado(disco, "apagar", (a) -> { arquivo(a).delete(); return null; });
        p.aoLado(disco, "arquivos", (a) -> {
            JSONArray nomes = new JSONArray();
            String[] todos = pasta.list();
            if (todos != null) for (String n : todos) if (NOME.matcher(n).matches() && !n.endsWith(".new")) nomes.put(n);
            return nomes;
        });
    }

    private AtomicFile arquivo(JSONObject a) throws Falha {
        String nome = a.optString("nome");
        if (!NOME.matcher(nome).matches()) throw new Falha("nome");
        return new AtomicFile(new File(pasta, nome));
    }

    private static void gravar(AtomicFile f, String texto) throws IOException {
        FileOutputStream s = f.startWrite();
        try {
            s.write(texto.getBytes(StandardCharsets.UTF_8));
            f.finishWrite(s);
        } catch (IOException e) {
            f.failWrite(s);
            throw e;
        }
    }
}
