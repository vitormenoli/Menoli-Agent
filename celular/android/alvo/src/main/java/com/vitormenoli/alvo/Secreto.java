package com.vitormenoli.alvo;

import android.app.Activity;
import android.os.Bundle;
import android.view.WindowManager;
import android.widget.TextView;

/** Proíbe foto da própria tela, como um aplicativo de banco. */
public final class Secreto extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        TextView t = new TextView(this);
        t.setText("Saldo secreto");
        t.setTextSize(40);
        setContentView(t);
    }
}
