package com.vitormenoli.menoli;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Deu a hora, o celular ligou, o relógio mudou ou o aplicativo foi atualizado. */
public final class AvisosReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) { new Avisos(c).conferir(); }
}
