package com.vitormenoli.menoli;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.StatFs;
import android.os.SystemClock;
import android.provider.AlarmClock;
import android.provider.Settings;
import android.view.KeyEvent;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.Executor;

/** O que o Android faz por qualquer aplicativo: abrir coisas, lanterna, volume, música, alarme. */
final class Aparelho {
    private static final Set<String> ABRE = Set.of("http", "https", "tel", "geo", "mailto", "sms", "smsto");
    private final Context app;

    Aparelho(Context app) { this.app = app; }

    void ligar(Ponte p, Executor disco) {
        p.aoLado(disco, "apps", (a) -> aplicativos());
        p.aoLado(disco, "estado", (a) -> estado());
        p.direto("abrir_app", (a) -> { abrirAplicativo(a.getString("pacote")); return null; });
        p.direto("abrir", (a) -> { abrir(a.getString("url")); return null; });
        p.direto("painel", (a) -> { painel(a.getString("qual")); return null; });
        p.direto("lanterna", (a) -> { lanterna(a.getBoolean("ligar")); return null; });
        p.direto("volume", (a) -> { volume(a.getInt("valor")); return null; });
        p.direto("midia", (a) -> { midia(a.getString("fazer")); return null; });
        p.direto("alarme", (a) -> { alarme(a); return null; });
        p.direto("cronometro", (a) -> {
            Menoli.iniciar(app, new Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, a.getInt("segundos")).putExtra(AlarmClock.EXTRA_MESSAGE, a.optString("texto")).putExtra(AlarmClock.EXTRA_SKIP_UI, true));
            return null;
        });
        p.direto("compartilhar", (a) -> {
            Menoli.iniciar(app, Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, a.getString("texto")), null));
            return null;
        });
        IntentFilter f = new IntentFilter(Intent.ACTION_PACKAGE_ADDED);
        f.addAction(Intent.ACTION_PACKAGE_REMOVED);
        f.addDataScheme("package");
        app.registerReceiver(new android.content.BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { p.evento("apps_mudaram"); } }, f);
    }

    private JSONArray aplicativos() throws JSONException {
        PackageManager pm = app.getPackageManager();
        // Um aplicativo pode ter mais de um ícone: fica o primeiro.
        TreeMap<String, String> nomes = new TreeMap<>();
        for (ResolveInfo r : pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) {
            if (!r.activityInfo.packageName.equals(app.getPackageName())) nomes.putIfAbsent(r.activityInfo.packageName, r.loadLabel(pm).toString());
        }
        JSONArray lista = new JSONArray();
        for (var n : nomes.entrySet()) lista.put(new JSONObject().put("nome", n.getValue()).put("pacote", n.getKey()));
        return lista;
    }

    void abrirAplicativo(String pacote) throws Falha {
        Intent i = app.getPackageManager().getLaunchIntentForPackage(pacote);
        if (i == null) throw new Falha("nao_existe");
        Menoli.iniciar(app, i);
    }

    void abrir(String url) throws Falha {
        Uri u = Uri.parse(url);
        String tipo = u.getScheme() == null ? "" : u.getScheme().toLowerCase(java.util.Locale.ROOT);
        if (!ABRE.contains(tipo)) throw new Falha("endereco");
        // Ligar de verdade é sempre com o dedo da pessoa: aqui só aparece o número pronto.
        String acao = tipo.equals("tel") ? Intent.ACTION_DIAL : tipo.equals("mailto") || tipo.startsWith("sms") ? Intent.ACTION_SENDTO : Intent.ACTION_VIEW;
        Menoli.iniciar(app, new Intent(acao, u));
    }

    void painel(String qual) throws Falha {
        boolean gaveta = Build.VERSION.SDK_INT >= 29;
        Uri eu = Uri.fromParts("package", app.getPackageName(), null);
        Intent i = switch (qual) {
            case "wifi" -> new Intent(gaveta ? Settings.Panel.ACTION_WIFI : Settings.ACTION_WIFI_SETTINGS);
            case "dados" -> new Intent(gaveta ? Settings.Panel.ACTION_INTERNET_CONNECTIVITY : Settings.ACTION_DATA_ROAMING_SETTINGS);
            case "som" -> new Intent(gaveta ? Settings.Panel.ACTION_VOLUME : Settings.ACTION_SOUND_SETTINGS);
            case "nfc" -> new Intent(gaveta ? Settings.Panel.ACTION_NFC : Settings.ACTION_NFC_SETTINGS);
            case "bluetooth" -> new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
            case "aviao" -> new Intent(Settings.ACTION_AIRPLANE_MODE_SETTINGS);
            case "localizacao" -> new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
            case "bateria" -> new Intent(Intent.ACTION_POWER_USAGE_SUMMARY);
            case "acessibilidade" -> new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            case "notificacoes" -> new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, app.getPackageName());
            case "alarmes" -> Build.VERSION.SDK_INT >= 31 ? new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, eu) : null;
            case "app" -> new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, eu);
            default -> null;
        };
        if (i == null) throw new Falha("nao_existe");
        Menoli.iniciar(app, i);
    }

    private JSONObject estado() throws JSONException {
        Intent b = app.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        int nivel = b == null ? 0 : Math.round(100f * b.getIntExtra(BatteryManager.EXTRA_LEVEL, 0) / Math.max(1, b.getIntExtra(BatteryManager.EXTRA_SCALE, 100)));
        ConnectivityManager cm = app.getSystemService(ConnectivityManager.class);
        NetworkCapabilities rede = cm.getNetworkCapabilities(cm.getActiveNetwork());
        ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo();
        app.getSystemService(ActivityManager.class).getMemoryInfo(m);
        StatFs disco = new StatFs(app.getFilesDir().getPath());
        return new JSONObject().put("bateria", nivel).put("carregando", b != null && b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0)
            .put("rede", rede == null ? "sem" : rede.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ? "wifi" : rede.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ? "movel" : "outra")
            .put("ramUsada", m.totalMem - m.availMem).put("ramTotal", m.totalMem).put("discoLivre", disco.getAvailableBytes()).put("discoTotal", disco.getTotalBytes())
            .put("ligadoHa", SystemClock.elapsedRealtime() / 1000);
    }

    private void lanterna(boolean ligar) throws Falha {
        CameraManager c = app.getSystemService(CameraManager.class);
        try {
            for (String id : c.getCameraIdList()) {
                CameraCharacteristics x = c.getCameraCharacteristics(id);
                if (Boolean.TRUE.equals(x.get(CameraCharacteristics.FLASH_INFO_AVAILABLE))) { c.setTorchMode(id, ligar); return; }
            }
        } catch (CameraAccessException e) { throw new Falha("ocupado"); }
        throw new Falha("nao_existe");
    }

    private void volume(int valor) {
        AudioManager som = app.getSystemService(AudioManager.class);
        int max = som.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        som.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(max * Math.max(0, Math.min(100, valor)) / 100f), AudioManager.FLAG_SHOW_UI);
    }

    private void midia(String fazer) throws Falha {
        int tecla = switch (fazer) {
            case "tocar" -> KeyEvent.KEYCODE_MEDIA_PLAY;
            case "pausar" -> KeyEvent.KEYCODE_MEDIA_PAUSE;
            case "proxima" -> KeyEvent.KEYCODE_MEDIA_NEXT;
            case "anterior" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS;
            default -> throw new Falha("nao_existe");
        };
        AudioManager som = app.getSystemService(AudioManager.class);
        som.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, tecla));
        som.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, tecla));
    }

    private void alarme(JSONObject a) throws JSONException, Falha {
        Intent i = new Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, a.getInt("hora")).putExtra(AlarmClock.EXTRA_MINUTES, a.getInt("minuto"))
            .putExtra(AlarmClock.EXTRA_MESSAGE, a.optString("texto")).putExtra(AlarmClock.EXTRA_SKIP_UI, true);
        JSONArray dias = a.optJSONArray("dias");
        if (dias != null && dias.length() > 0) {
            ArrayList<Integer> d = new ArrayList<>();
            for (int k = 0; k < dias.length(); k++) d.add(dias.getInt(k) + 1);
            i.putExtra(AlarmClock.EXTRA_DAYS, d);
        }
        Menoli.iniciar(app, i);
    }
}
