package com.vitormenoli.menoli;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Calendar;

/**
 * Lembretes, compromissos e rotinas que chegam com o Menoli fechado e depois de reiniciar o celular.
 * A lista inteira vem da página. No relógio do sistema fica marcada só a próxima hora.
 */
final class Avisos {
    static final String CANAL = "lembretes";
    private static final long HORA = 3_600_000;

    private final Context app;
    private final SharedPreferences guarda;

    Avisos(Context app) {
        this.app = app.getApplicationContext();
        guarda = this.app.getSharedPreferences("avisos", Context.MODE_PRIVATE);
    }

    static void criarCanal(Context app) {
        NotificationChannel c = new NotificationChannel(CANAL, app.getString(R.string.canal_lembretes), NotificationManager.IMPORTANCE_HIGH);
        app.getSystemService(NotificationManager.class).createNotificationChannel(c);
    }

    void ligar(Ponte p) {
        p.direto("avisos", (a) -> { guardar(a.getJSONArray("lista")); marcar(); return null; });
        p.direto("avisados", (a) -> {
            JSONArray vistos = ler("vistos");
            guarda.edit().remove("vistos").apply();
            return vistos;
        });
        p.direto("notificar", (a) -> {
            mostrar("agora", a.getString("titulo"), a.getString("texto"), System.currentTimeMillis());
            return null;
        });
    }

    boolean podeMostrar() {
        return (Build.VERSION.SDK_INT < 33 || app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
            && app.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }
    boolean horaCerta() { return Build.VERSION.SDK_INT < 31 || app.getSystemService(AlarmManager.class).canScheduleExactAlarms(); }

    /** Mostra o que já deu a hora e marca o próximo. */
    synchronized void conferir() {
        long agora = System.currentTimeMillis();
        JSONArray lista = ler("lista"), ficam = new JSONArray(), vistos = ler("vistos");
        try {
            for (int i = 0; i < lista.length(); i++) {
                JSONObject a = lista.getJSONObject(i);
                long quando = a.getLong("quando");
                if (quando > agora) { ficam.put(a); continue; }
                String id = a.getString("id");
                // Celular desligado: um lembrete atrasado ainda serve. Uma rotina ou um compromisso de horas atrás, não.
                boolean serve = id.startsWith("l-") || agora - quando < HORA;
                // Com o Menoli aberto, quem avisa é ele, falando.
                if (serve && (a.optBoolean("sempre") || !Menoli.naFrente)) {
                    mostrar(id, a.getString("titulo"), a.getString("texto"), quando);
                    vistos.put(id);
                }
                String repetir = a.optString("repetir");
                if (!repetir.isEmpty()) ficam.put(a.put("quando", proxima(quando, repetir.equals("semanal") ? 7 : 1, agora)));
            }
        } catch (JSONException e) { throw new IllegalStateException(e); }
        guarda.edit().putString("lista", ficam.toString()).putString("vistos", vistos.toString()).commit();
        marcar();
    }

    /** Conta em dias, não em horas: com horário de verão, às 8 continua sendo às 8. */
    static long proxima(long quando, int dias, long agora) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(quando);
        while (c.getTimeInMillis() <= agora) c.add(Calendar.DAY_OF_MONTH, dias);
        return c.getTimeInMillis();
    }

    private synchronized void guardar(JSONArray lista) { guarda.edit().putString("lista", lista.toString()).commit(); }
    private JSONArray ler(String nome) {
        try { return new JSONArray(guarda.getString(nome, "[]")); } catch (JSONException e) { return new JSONArray(); }
    }

    private synchronized void marcar() {
        JSONArray lista = ler("lista");
        long proximo = Long.MAX_VALUE;
        for (int i = 0; i < lista.length(); i++) proximo = Math.min(proximo, lista.optJSONObject(i).optLong("quando", Long.MAX_VALUE));
        AlarmManager relogio = app.getSystemService(AlarmManager.class);
        PendingIntent p = PendingIntent.getBroadcast(app, 0, new Intent(app, AvisosReceiver.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (proximo == Long.MAX_VALUE) relogio.cancel(p);
        else if (horaCerta()) relogio.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, proximo, p);
        else relogio.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, proximo, p);
    }

    private void mostrar(String id, String titulo, String texto, long quando) {
        if (!podeMostrar()) return;
        PendingIntent abrir = PendingIntent.getActivity(app, 0, new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(app, CANAL).setSmallIcon(R.drawable.aviso).setColor(0xFF3F9D5A).setContentTitle(titulo).setContentText(texto)
            .setStyle(new Notification.BigTextStyle().bigText(texto)).setWhen(quando).setShowWhen(true).setCategory(id.equals("agora") ? Notification.CATEGORY_MESSAGE : Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(abrir).build();
        app.getSystemService(NotificationManager.class).notify(id, 1, n);
    }
}
