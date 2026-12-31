package com.vitormenoli.alvo;

import android.app.Activity;
import android.os.Bundle;
import android.text.InputType;
import android.util.Log;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;

/** Conta no registro tudo que aconteceu com ele, para o teste conferir o toque de verdade. */
public final class Alvo extends Activity {
    static void contar(String o) { Log.i("Alvo", o); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        LinearLayout lista = new LinearLayout(this);
        lista.setOrientation(LinearLayout.VERTICAL);
        lista.setPadding(40, 40, 40, 40);

        Button ola = botao(lista, "Dizer olá");
        ola.setOnLongClickListener((v) -> { contar("segurou Dizer olá"); return true; });

        EditText nome = new EditText(this);
        nome.setHint("Pesquisar nome");
        nome.setSingleLine(true);
        nome.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        nome.setOnEditorActionListener((v, acao, e) -> { contar("enter " + nome.getText()); return true; });
        lista.addView(nome);

        EditText senha = new EditText(this);
        senha.setHint("Sua senha");
        senha.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        lista.addView(senha);

        CheckBox caixa = new CheckBox(this);
        caixa.setText("Receber novidades");
        caixa.setOnCheckedChangeListener((v, s) -> contar("caixa " + s));
        lista.addView(caixa);

        SeekBar barra = new SeekBar(this);
        barra.setContentDescription("Barra");
        barra.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar s, int v, boolean p) { }
            @Override public void onStartTrackingTouch(SeekBar s) { }
            @Override public void onStopTrackingTouch(SeekBar s) { contar("barra " + s.getProgress()); }
        });
        lista.addView(barra);

        Button enviar = new Button(this);
        enviar.setText("Enviar");
        enviar.setAllCaps(false);
        enviar.setOnClickListener((v) -> contar("enviou nome=" + nome.getText() + " senha=" + senha.getText().length()));
        lista.addView(enviar);

        for (int i = 1; i <= 40; i++) {
            TextView t = new TextView(this);
            t.setText("Linha " + i);
            t.setTextSize(22);
            t.setPadding(0, 18, 0, 18);
            lista.addView(t);
        }
        botao(lista, "Fim da lista");

        ScrollView rola = new ScrollView(this);
        rola.addView(lista);
        rola.setOnApplyWindowInsetsListener((v, i) -> { v.setPadding(0, i.getSystemWindowInsetTop(), 0, i.getSystemWindowInsetBottom()); return i; });
        rola.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        setContentView(rola);
        contar("abriu");
    }

    private Button botao(LinearLayout onde, String texto) {
        Button b = new Button(this);
        b.setText(texto);
        b.setAllCaps(false);
        b.setOnClickListener((v) -> contar("tocou " + texto));
        onde.addView(b);
        return b;
    }
}
