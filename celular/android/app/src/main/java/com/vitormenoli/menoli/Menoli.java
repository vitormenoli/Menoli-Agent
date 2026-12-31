package com.vitormenoli.menoli;

import android.app.Activity;
import android.app.Application;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;

/** O que vale para o processo inteiro. */
public final class Menoli extends Application {
    static final Handler TELA = new Handler(Looper.getMainLooper());
    /** A tela aberta, mesmo que atrás de outro aplicativo. */
    static MainActivity atividade;
    /** O Menoli está à vista e é nele que a pessoa mexe. */
    static volatile boolean naFrente;

    @Override public void onCreate() {
        super.onCreate();
        Avisos.criarCanal(this);
    }

    /** Abre a tela de outro aplicativo. Com o Menoli atrás, o sistema só aceita quando quem pede é a mão. */
    static void iniciar(Context app, Intent i) throws Falha {
        Activity a = atividade;
        Context de = naFrente && a != null ? a : MaoService.atual != null ? MaoService.atual : app;
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            de.startActivity(i);
        } catch (ActivityNotFoundException | SecurityException e) {
            throw new Falha("nao_existe");
        }
    }

    /** Traz o Menoli de volta para a frente. */
    static void voltar(Context app) throws Falha {
        iniciar(app, new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT));
    }
}
