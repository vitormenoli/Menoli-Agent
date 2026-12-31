package com.vitormenoli.menoli;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Fala e escuta com o que o celular já tem. Tudo aqui roda na linha da tela. */
final class Voz {
    private final Context app;
    private final Ponte ponte;
    private final AudioManager som;
    private final AudioAttributes tipo = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    private final AudioFocusRequest vez = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(tipo).build();
    /** As falas que ainda não acabaram. */
    private final Set<String> falando = new HashSet<>();

    private TextToSpeech tts;
    private boolean pronta, falhou;
    private final List<Runnable> esperando = new ArrayList<>();
    private SpeechRecognizer ouvido;
    private int ouvindo;

    Voz(Context app, Ponte ponte) {
        this.app = app;
        this.ponte = ponte;
        som = app.getSystemService(AudioManager.class);
    }

    boolean temOuvido() { return SpeechRecognizer.isRecognitionAvailable(app); }
    private boolean ouveSemInternet() { return Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(app); }

    void ligar() {
        tts = new TextToSpeech(app, (s) -> Menoli.TELA.post(() -> comecou(s == TextToSpeech.SUCCESS)));
        ponte.quando("vozes", (a, r) -> quandoPronta(() -> { try { r.ok(vozes()); } catch (JSONException e) { r.falha(e); } }));
        ponte.quando("falar", (a, r) -> quandoPronta(() -> { try { falar(a); r.ok(); } catch (JSONException | Falha e) { r.falha(e); } }));
        ponte.direto("calar", (a) -> { calar(); return null; });
        ponte.direto("ouvir", (a) -> { ouvir(a.getInt("n"), a.optString("lang", "pt-BR"), a.optBoolean("local")); return null; });
        ponte.direto("parar_de_ouvir", (a) -> { pararDeOuvir(); return null; });
        ponte.direto("ouvido_local", (a) -> ouveSemInternet());
    }

    /** A página foi embora: ninguém fica falando nem ouvindo sozinho. */
    void desligar() {
        calar();
        pararDeOuvir();
        if (tts != null) tts.shutdown();
        tts = null;
        falhou = true;
    }

    // ------------------------------------------------------------ falar

    private void quandoPronta(Runnable r) { if (pronta || falhou) r.run(); else esperando.add(r); }

    private void comecou(boolean ok) {
        if (tts == null) return;
        pronta = ok;
        falhou = !ok;
        if (ok) {
            tts.setAudioAttributes(tipo);
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) { contar(id, "comecou"); }
                @Override public void onRangeStart(String id, int de, int ate, int quadro) { contar(id, "palavra"); }
                @Override public void onDone(String id) { contar(id, "acabou"); }
                @Override public void onStop(String id, boolean cortada) { contar(id, "cortou"); }
                @Override public void onError(String id) { contar(id, "erro"); }
                @Override public void onError(String id, int codigo) { contar(id, "erro"); }
            });
        }
        List<Runnable> todos = new ArrayList<>(esperando);
        esperando.clear();
        todos.forEach(Runnable::run);
    }

    private void contar(String id, String ev) {
        Menoli.TELA.post(() -> {
            boolean fim = !ev.equals("comecou") && !ev.equals("palavra");
            if (fim && falando.remove(id) && falando.isEmpty()) som.abandonAudioFocusRequest(vez);
            try { ponte.evento("fala", new JSONObject().put("id", Integer.parseInt(id)).put("ev", ev)); } catch (JSONException e) { throw new IllegalStateException(e); }
        });
    }

    private List<Voice> instaladas() {
        List<Voice> boas = new ArrayList<>();
        Set<Voice> todas = tts == null || !pronta ? null : tts.getVoices();
        if (todas != null) for (Voice v : todas) {
            if (v.getLocale() != null && v.getLocale().getLanguage().equals("pt") && !v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) boas.add(v);
        }
        // Primeiro as do Brasil, depois as que falam sem internet. O nome decide o resto, para a ordem nunca mudar.
        boas.sort(Comparator.comparing((Voice v) -> !v.getLocale().getCountry().equals("BR")).thenComparing(Voice::isNetworkConnectionRequired).thenComparing(Voice::getName));
        return boas;
    }

    private JSONArray vozes() throws JSONException {
        JSONArray lista = new JSONArray();
        for (Voice v : instaladas()) lista.put(new JSONObject().put("id", v.getName()).put("nome", "").put("lang", v.getLocale().toLanguageTag()).put("local", !v.isNetworkConnectionRequired()));
        return lista;
    }

    private void falar(JSONObject a) throws JSONException, Falha {
        if (!pronta || tts == null) throw new Falha("sem_voz");
        String id = String.valueOf(a.getInt("id")), qual = a.optString("voz");
        Voice voz = null;
        for (Voice v : instaladas()) if (v.getName().equals(qual)) voz = v;
        if (voz != null) tts.setVoice(voz); else tts.setLanguage(Locale.forLanguageTag(a.optString("lang", "pt-BR")));
        tts.setSpeechRate((float) a.optDouble("ritmo", 1));
        tts.setPitch((float) a.optDouble("tom", 1));
        Bundle o = new Bundle();
        o.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, (float) a.optDouble("volume", 1));
        if (falando.isEmpty()) som.requestAudioFocus(vez);
        falando.add(id);
        if (tts.speak(a.getString("texto"), TextToSpeech.QUEUE_ADD, o, id) != TextToSpeech.SUCCESS) {
            falando.remove(id);
            if (falando.isEmpty()) som.abandonAudioFocusRequest(vez);
            throw new Falha("sem_voz");
        }
    }

    private void calar() {
        if (tts != null) tts.stop();
        if (!falando.isEmpty()) som.abandonAudioFocusRequest(vez);
        falando.clear();
    }

    // ------------------------------------------------------------ ouvir

    private void ouvir(int n, String lang, boolean local) throws Falha {
        pararDeOuvir();
        if (app.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) throw new Falha("negado");
        // Com outro aplicativo na frente o microfone nunca abre.
        if (!Menoli.naFrente || !temOuvido()) throw new Falha("nao_existe");
        boolean aqui = local && ouveSemInternet();
        ouvido = aqui && Build.VERSION.SDK_INT >= 31 ? SpeechRecognizer.createOnDeviceSpeechRecognizer(app) : SpeechRecognizer.createSpeechRecognizer(app);
        ouvindo = n;
        ouvido.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(Bundle b) { contar(n, "comecou", null, null); }
            @Override public void onPartialResults(Bundle b) { String t = primeiro(b); if (!t.isEmpty()) contar(n, "parcial", t, null); }
            @Override public void onResults(Bundle b) { contar(n, "final", primeiro(b), null); if (ouvindo == n) pararDeOuvir(); }
            @Override public void onError(int e) { contar(n, "erro", null, motivo(e)); if (ouvindo == n) pararDeOuvir(); }
            @Override public void onBeginningOfSpeech() { }
            @Override public void onRmsChanged(float v) { }
            @Override public void onBufferReceived(byte[] b) { }
            @Override public void onEndOfSpeech() { }
            @Override public void onEvent(int t, Bundle b) { }
        });
        ouvido.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true).putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, app.getPackageName()).putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, local));
    }

    void pararDeOuvir() {
        ouvindo = 0;
        if (ouvido == null) return;
        ouvido.cancel();
        ouvido.destroy();
        ouvido = null;
    }

    private void contar(int n, String ev, String texto, String erro) {
        if (ouvindo != n) return;
        try { ponte.evento("ouvido", new JSONObject().put("n", n).put("ev", ev).putOpt("texto", texto).putOpt("erro", erro)); } catch (JSONException e) { throw new IllegalStateException(e); }
    }

    private static String primeiro(Bundle b) {
        ArrayList<String> r = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return r == null || r.isEmpty() || r.get(0) == null ? "" : r.get(0);
    }

    private static String motivo(int e) {
        return switch (e) {
            case SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "nao_ouvi";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "negado";
            case SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER, SpeechRecognizer.ERROR_SERVER_DISCONNECTED -> "rede";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY, SpeechRecognizer.ERROR_TOO_MANY_REQUESTS -> "ocupado";
            default -> "falhou";
        };
    }
}
