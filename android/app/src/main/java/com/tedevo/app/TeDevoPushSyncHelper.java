package com.tedevo.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public final class TeDevoPushSyncHelper {
    private static final String TAG = "TeDevoPushSync";
    public static final String CHANNEL_ID = "tedevo_alerts_high";
    private static final String CHANNEL_NAME = "TeDevo Alertas e Cobrancas";
    private static final String CHANNEL_DESC = "Notificacoes de dividas, lembretes e atualizacoes do TeDevo.";

    private static final String PREFS_NAME = "TeDevoPushPrefs";
    private static final String KEY_USER_PHONE = "user_phone";
    private static final String KEY_PROJECT_ID = "firebase_project_id";
    private static final String KEY_DATABASE_ID = "firebase_database_id";
    private static final String KEY_API_KEY = "firebase_api_key";
    private static final String KEY_PUSHED_IDS = "pushed_notif_ids";

    private static final int JOB_ID_PERIODIC = 9001;
    private static final int JOB_ID_SOON = 9002;

    private TeDevoPushSyncHelper() {}

    public static void ensureNotificationChannel(Context context) {
        if (context == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (manager != null) {
                NotificationChannel existing = manager.getNotificationChannel(CHANNEL_ID);
                if (existing == null) {
                    NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID,
                        CHANNEL_NAME,
                        NotificationManager.IMPORTANCE_HIGH
                    );
                    channel.setDescription(CHANNEL_DESC);
                    channel.enableVibration(true);
                    channel.enableLights(true);
                    channel.setShowBadge(true);
                    manager.createNotificationChannel(channel);
                }
            }
        }
    }

    public static boolean canPostNotifications(Context context) {
        if (context == null) return false;
        boolean systemEnabled = NotificationManagerCompat.from(context).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean runtimeGranted =
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED;
            return runtimeGranted && systemEnabled;
        }
        return systemEnabled;
    }

    public static boolean showNotification(Context context, String id, String title, String body) {
        if (context == null) return false;
        ensureNotificationChannel(context);

        if (!canPostNotifications(context)) {
            return false;
        }

        String safeId = (id != null && !id.isEmpty()) ? id : String.valueOf(System.currentTimeMillis());
        String safeTitle = (title != null && !title.isEmpty()) ? title : "TeDevo";
        String safeBody = (body != null && !body.isEmpty()) ? body : "Voce tem uma nova notificacao no TeDevo.";

        Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launchIntent == null) {
            launchIntent = new Intent(context, MainActivity.class);
        }
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);

        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        int notifId = safeId.hashCode();
        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            notifId,
            launchIntent,
            pendingFlags
        );

        int smallIcon = R.drawable.ic_stat_tedevo;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(smallIcon)
            .setColor(0xFF059669)
            .setContentTitle(safeTitle)
            .setContentText(safeBody)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(contentIntent);

        try {
            NotificationManagerCompat.from(context).notify(notifId, builder.build());
            return true;
        } catch (SecurityException ex) {
            Log.w(TAG, "SecurityException posting notification", ex);
            return false;
        }
    }

    public static void saveSession(
        Context context,
        String userPhone,
        String projectId,
        String databaseId,
        String apiKey
    ) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        String normPhone = normalizePhone(userPhone);
        if (normPhone.isEmpty()) {
            editor.remove(KEY_USER_PHONE);
            cancelJobs(context);
        } else {
            editor.putString(KEY_USER_PHONE, normPhone);
            if (projectId != null && !projectId.isEmpty()) editor.putString(KEY_PROJECT_ID, projectId);
            if (databaseId != null && !databaseId.isEmpty()) editor.putString(KEY_DATABASE_ID, databaseId);
            if (apiKey != null && !apiKey.isEmpty()) editor.putString(KEY_API_KEY, apiKey);
        }
        editor.apply();

        if (!normPhone.isEmpty()) {
            scheduleBackgroundSync(context, true);
        }
    }

    public static void markIdsPushed(Context context, Set<String> ids) {
        if (context == null || ids == null || ids.isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Set<String> existing = new HashSet<>(prefs.getStringSet(KEY_PUSHED_IDS, new HashSet<String>()));
        existing.addAll(ids);
        // Keep bounded to avoid unbounded preference growth
        if (existing.size() > 400) {
            Set<String> trimmed = new HashSet<>();
            int count = 0;
            for (String s : existing) {
                trimmed.add(s);
                if (++count >= 300) break;
            }
            existing = trimmed;
        }
        prefs.edit().putStringSet(KEY_PUSHED_IDS, existing).apply();
    }

    public static boolean hasSavedUser(Context context) {
        if (context == null) return false;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String phone = prefs.getString(KEY_USER_PHONE, "");
        return phone != null && !phone.isEmpty();
    }

    public static void scheduleBackgroundSync(Context context, boolean alsoScheduleSoon) {
        if (context == null || !hasSavedUser(context)) return;
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) return;

        ComponentName serviceComponent = new ComponentName(context, TeDevoPushJobService.class);

        // 1. Periodic job every 15 minutes (minimum interval enforced by Android JobScheduler)
        boolean periodicExists = false;
        for (JobInfo info : scheduler.getAllPendingJobs()) {
            if (info.getId() == JOB_ID_PERIODIC) {
                periodicExists = true;
                break;
            }
        }
        if (!periodicExists) {
            JobInfo.Builder periodicBuilder = new JobInfo.Builder(JOB_ID_PERIODIC, serviceComponent)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(15 * 60 * 1000L)
                .setPersisted(true);
            scheduler.schedule(periodicBuilder.build());
        }

        // 2. Fast follow-up one-shot job for prompt background delivery (~45 seconds)
        if (alsoScheduleSoon) {
            JobInfo.Builder soonBuilder = new JobInfo.Builder(JOB_ID_SOON, serviceComponent)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setMinimumLatency(45 * 1000L)
                .setOverrideDeadline(5 * 60 * 1000L);
            scheduler.schedule(soonBuilder.build());
        }
    }

    public static void cancelJobs(Context context) {
        if (context == null) return;
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler != null) {
            scheduler.cancel(JOB_ID_PERIODIC);
            scheduler.cancel(JOB_ID_SOON);
        }
    }

    public static int checkAndDispatchPendingNotifications(Context context) {
        if (context == null || !canPostNotifications(context)) return 0;

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String userPhone = prefs.getString(KEY_USER_PHONE, "");
        if (userPhone == null || userPhone.isEmpty()) return 0;

        String projectId = prefs.getString(KEY_PROJECT_ID, "adept-figure-463322-r2");
        String databaseId = prefs.getString(
            KEY_DATABASE_ID,
            "ai-studio-tedevo-7d8a47a2-4f24-4141-88f5-257ff7ffff58"
        );
        String apiKey = prefs.getString(KEY_API_KEY, "");

        String endpoint =
            "https://firestore.googleapis.com/v1/projects/" +
            projectId +
            "/databases/" +
            databaseId +
            "/documents:runQuery" +
            (apiKey != null && !apiKey.isEmpty() ? "?key=" + apiKey : "");

        HttpURLConnection conn = null;
        try {
            URL url = new URL(endpoint);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setDoOutput(true);

            JSONObject queryBody = new JSONObject();
            JSONObject structuredQuery = new JSONObject();
            structuredQuery.put(
                "from",
                new JSONArray().put(new JSONObject().put("collectionId", "notifications"))
            );
            JSONObject fieldFilter = new JSONObject()
                .put("field", new JSONObject().put("fieldPath", "read"))
                .put("op", "EQUAL")
                .put("value", new JSONObject().put("booleanValue", false));
            structuredQuery.put("where", new JSONObject().put("fieldFilter", fieldFilter));
            structuredQuery.put("limit", 100);
            queryBody.put("structuredQuery", structuredQuery);

            byte[] payloadBytes = queryBody.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payloadBytes);
            }

            int statusCode = conn.getResponseCode();
            if (statusCode < 200 || statusCode >= 300) {
                return 0;
            }

            InputStream is = conn.getInputStream();
            BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
            reader.close();

            JSONArray results = new JSONArray(sb.toString());
            Set<String> alreadyPushed = new HashSet<>(prefs.getStringSet(KEY_PUSHED_IDS, new HashSet<String>()));
            Set<String> newlyPushed = new HashSet<>();
            int dispatched = 0;

            for (int i = 0; i < results.length(); i++) {
                JSONObject item = results.optJSONObject(i);
                if (item == null || !item.has("document")) continue;
                JSONObject doc = item.optJSONObject("document");
                if (doc == null) continue;
                JSONObject fields = doc.optJSONObject("fields");
                if (fields == null) continue;

                String recipientPhone = extractString(fields, "recipientPhone");
                if (!phonesMatch(recipientPhone, userPhone)) continue;

                String id = extractString(fields, "id");
                if (id.isEmpty()) {
                    String docName = doc.optString("name", "");
                    int slash = docName.lastIndexOf('/');
                    id = slash >= 0 ? docName.substring(slash + 1) : docName;
                }
                if (id.isEmpty() || alreadyPushed.contains(id) || newlyPushed.contains(id)) continue;

                String title = extractString(fields, "title");
                String message = extractString(fields, "message");
                if (dispatched < 3) {
                    if (showNotification(context, id, title, message)) {
                        newlyPushed.add(id);
                        dispatched++;
                    }
                } else {
                    newlyPushed.add(id);
                }
            }

            if (!newlyPushed.isEmpty()) {
                markIdsPushed(context, newlyPushed);
            }
            return dispatched;
        } catch (Exception ex) {
            Log.d(TAG, "Background push check skipped: " + ex.getMessage());
            return 0;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String extractString(JSONObject fields, String key) {
        JSONObject obj = fields.optJSONObject(key);
        return obj != null ? obj.optString("stringValue", "") : "";
    }

    public static String normalizePhone(String raw) {
        if (raw == null) return "";
        String digits = raw.replaceAll("\\D", "");
        if (digits.isEmpty()) return "";
        if (digits.length() >= 14 && digits.startsWith("00")) {
            digits = digits.substring(2);
        }
        if (digits.length() >= 12 && digits.startsWith("55")) {
            digits = digits.substring(2);
        }
        if ((digits.length() == 13 || digits.length() == 14) && digits.startsWith("0")) {
            digits = digits.substring(3);
        }
        if (digits.length() >= 11 && digits.startsWith("0")) {
            digits = digits.substring(1);
        }
        if (digits.length() >= 12 && digits.startsWith("55")) {
            digits = digits.substring(2);
        }
        return digits;
    }

    public static boolean phonesMatch(String a, String b) {
        String na = normalizePhone(a);
        String nb = normalizePhone(b);
        if (na.isEmpty() || nb.isEmpty()) return false;
        if (na.equals(nb)) return true;
        if (na.length() == 11 && nb.length() == 10 && na.substring(0, 2).equals(nb.substring(0, 2)) && na.charAt(2) == '9') {
            return na.substring(3).equals(nb.substring(2));
        }
        if (nb.length() == 11 && na.length() == 10 && nb.substring(0, 2).equals(na.substring(0, 2)) && nb.charAt(2) == '9') {
            return nb.substring(3).equals(na.substring(2));
        }
        return false;
    }
}
