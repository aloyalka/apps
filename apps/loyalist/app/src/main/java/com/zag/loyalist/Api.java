package com.zag.loyalist;

import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Tiny HTTP client for the Loyalist server. Callbacks run on the main thread. */
public final class Api {
    private Api() {}

    /** The Loyalist server (Cloudflare Worker). */
    public static final String BASE = "https://loyalist.anshuman-73a.workers.dev";

    public interface Done { void done(JSONObject result, String error); }

    private static final ExecutorService POOL = Executors.newFixedThreadPool(3);
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    public static void get(String path, Done cb) { call("GET", path, null, cb); }
    public static void post(String path, JSONObject body, Done cb) { call("POST", path, body, cb); }

    /** Blocking version, for use off the main thread. */
    public static JSONObject callNow(String method, String path, JSONObject body) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(BASE + path).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        c.setRequestMethod(method);
        if (body != null) {
            c.setDoOutput(true);
            c.setRequestProperty("content-type", "application/json");
            try (OutputStream o = c.getOutputStream()) { o.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
        }
        int code = c.getResponseCode();
        InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        if (in != null) {
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            in.close();
        }
        String text = buf.toString("UTF-8");
        JSONObject out = text.startsWith("{") ? new JSONObject(text) : new JSONObject();
        if (code >= 400) throw new Exception(out.optString("error", "HTTP " + code));
        return out;
    }

    private static void call(String method, String path, JSONObject body, Done cb) {
        POOL.execute(() -> {
            JSONObject r = null;
            String err = null;
            try { r = callNow(method, path, body); } catch (Exception e) { err = e.getMessage() == null ? "Network error" : e.getMessage(); }
            if (cb != null) {
                final JSONObject fr = r;
                final String fe = err;
                MAIN.post(() -> cb.done(fr, fe));
            }
        });
    }
}
