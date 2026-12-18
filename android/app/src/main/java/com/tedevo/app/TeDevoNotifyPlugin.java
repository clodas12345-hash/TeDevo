package com.tedevo.app;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.widget.Toast;
import androidx.activity.result.ActivityResult;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "TeDevoNotify",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class TeDevoNotifyPlugin extends Plugin {
    public static final String CHANNEL_ID = TeDevoPushSyncHelper.CHANNEL_ID;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        TeDevoPushSyncHelper.ensureNotificationChannel(getContext());
    }

    public static void ensureNotificationChannel(Context context) {
        TeDevoPushSyncHelper.ensureNotificationChannel(context);
    }

    private String resolvePermissionStatus() {
        Context context = getContext();
        if (context == null) return "denied";

        boolean systemEnabled = NotificationManagerCompat.from(context).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean runtimeGranted =
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED;
            if (runtimeGranted && systemEnabled) {
                return "granted";
            }
            if (!runtimeGranted) {
                PermissionState state = getPermissionState("notifications");
                if (state == PermissionState.DENIED) {
                    return "denied";
                }
                return "default";
            }
            return "denied";
        }
        return systemEnabled ? "granted" : "denied";
    }

    private void openNotificationSettings(Context context) {
        try {
            Intent settingsIntent = new Intent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                settingsIntent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                settingsIntent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
            } else {
                settingsIntent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                settingsIntent.setData(Uri.parse("package:" + context.getPackageName()));
            }
            settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(settingsIntent);
        } catch (Exception ignored) {
        }
    }

    @PluginMethod
    public void checkPermission(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("status", resolvePermissionStatus());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject ret = new JSObject();
            ret.put("status", "denied");
            call.resolve(ret);
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean runtimeGranted =
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED;
            if (!runtimeGranted) {
                PermissionState state = getPermissionState("notifications");
                boolean shouldShowRationale =
                    getActivity() != null &&
                    ActivityCompat.shouldShowRequestPermissionRationale(
                        getActivity(),
                        Manifest.permission.POST_NOTIFICATIONS
                    );
                if (state == PermissionState.DENIED && !shouldShowRationale) {
                    openNotificationSettings(context);
                    JSObject ret = new JSObject();
                    ret.put("status", resolvePermissionStatus());
                    call.resolve(ret);
                    return;
                }
                requestPermissionForAlias("notifications", call, "notificationsPermissionCallback");
                return;
            }
        }

        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            openNotificationSettings(context);
        }

        String resolved = resolvePermissionStatus();
        if ("granted".equals(resolved)) {
            TeDevoPushSyncHelper.requestBatteryOptimizationOnce(context);
            TeDevoPushSyncHelper.scheduleBackgroundSync(context, true);
        }

        JSObject ret = new JSObject();
        ret.put("status", resolved);
        call.resolve(ret);
    }

    @PermissionCallback
    private void notificationsPermissionCallback(PluginCall call) {
        String resolved = resolvePermissionStatus();
        if ("granted".equals(resolved) && getContext() != null) {
            TeDevoPushSyncHelper.requestBatteryOptimizationOnce(getContext());
            TeDevoPushSyncHelper.scheduleBackgroundSync(getContext(), true);
        }
        JSObject ret = new JSObject();
        ret.put("status", resolved);
        call.resolve(ret);
    }

    @PluginMethod
    public void showNotification(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject ret = new JSObject();
            ret.put("shown", false);
            call.resolve(ret);
            return;
        }

        String id = call.getString("id", String.valueOf(System.currentTimeMillis()));
        String title = call.getString("title", "TeDevo");
        String body = call.getString("body", "Você tem uma nova notificação no TeDevo.");

        boolean shown = TeDevoPushSyncHelper.showNotification(context, id, title, body);
        JSObject ret = new JSObject();
        ret.put("shown", shown);
        if (!shown && !TeDevoPushSyncHelper.canPostNotifications(context)) {
            ret.put("reason", "permission_denied");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void saveSession(PluginCall call) {
        String phone = call.getString("phone", "");
        String projectId = call.getString("projectId", "adept-figure-463322-r2");
        String databaseId = call.getString(
            "databaseId",
            "ai-studio-tedevo-7d8a47a2-4f24-4141-88f5-257ff7ffff58"
        );
        String apiKey = call.getString("apiKey", "");

        TeDevoPushSyncHelper.saveSession(getContext(), phone, projectId, databaseId, apiKey);
        JSObject ret = new JSObject();
        ret.put("saved", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void markIdsPushed(PluginCall call) {
        JSArray arr = call.getArray("ids");
        if (arr != null) {
            Set<String> ids = new HashSet<>();
            for (int i = 0; i < arr.length(); i++) {
                String val = arr.optString(i, "");
                if (val != null && !val.isEmpty()) {
                    ids.add(val);
                }
            }
            TeDevoPushSyncHelper.markIdsPushed(getContext(), ids);
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void checkPendingNow(PluginCall call) {
        Context context = getContext();
        executor.execute(() -> {
            int dispatched = TeDevoPushSyncHelper.checkAndDispatchPendingNotifications(context);
            JSObject ret = new JSObject();
            ret.put("dispatched", dispatched);
            call.resolve(ret);
        });
    }

    public static final String DEFAULT_APK_FILE_ID = "1P2yZUTL6kSTm5DQPeL9NnYXHPavcYvDe";

    private String extractDriveFileId(String url) {
        if (url == null || url.trim().isEmpty()) return null;
        String clean = url.trim();
        java.util.regex.Matcher m1 = java.util.regex.Pattern.compile("/file/d/([a-zA-Z0-9_-]{20,})").matcher(clean);
        if (m1.find()) return m1.group(1);
        if (!clean.contains("/folders/")) {
            java.util.regex.Matcher m2 = java.util.regex.Pattern.compile("[?&]id=([a-zA-Z0-9_-]{20,})").matcher(clean);
            if (m2.find()) return m2.group(1);
        }
        java.util.regex.Matcher m3 = java.util.regex.Pattern.compile("/open\\?[^#]*\\bid=([a-zA-Z0-9_-]{20,})").matcher(clean);
        if (m3.find()) return m3.group(1);
        java.util.regex.Matcher m4 = java.util.regex.Pattern.compile("/uc\\?[^#]*\\bid=([a-zA-Z0-9_-]{20,})").matcher(clean);
        if (m4.find()) return m4.group(1);
        return null;
    }

    private String resolveDirectGoogleDriveDownloadUrl(String fileId) {
        if (fileId == null || fileId.trim().isEmpty()) {
            fileId = DEFAULT_APK_FILE_ID;
        }
        try {
            String testUrl = "https://drive.usercontent.google.com/download?id=" + fileId + "&export=download";
            java.net.HttpURLConnection conn = (java.net.HttpURLConnection) new java.net.URL(testUrl).openConnection();
            conn.setRequestProperty(
                "User-Agent",
                "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
            );
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setInstanceFollowRedirects(true);

            int status = conn.getResponseCode();
            String disposition = conn.getHeaderField("Content-Disposition");
            if (status == 200 && disposition != null && disposition.contains("filename")) {
                return testUrl;
            }

            java.io.BufferedReader reader = new java.io.BufferedReader(new java.io.InputStreamReader(conn.getInputStream()));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
                if (sb.length() > 60000) break;
            }
            reader.close();

            java.util.regex.Pattern p = java.util.regex.Pattern.compile("name=[\"']uuid[\"']\\s+value=[\"']([^\"']+)[\"']");
            java.util.regex.Matcher m = p.matcher(sb.toString());
            if (m.find()) {
                String uuid = m.group(1);
                return "https://drive.usercontent.google.com/download?id=" + fileId + "&export=download&confirm=t&uuid=" + uuid;
            }
        } catch (Exception ignored) {
        }
        return "https://drive.google.com/uc?export=download&confirm=t&id=" + fileId;
    }

    @PluginMethod
    public void downloadApkDirect(PluginCall call) {
        String input = call.getString("url", "");
        if (input == null || input.trim().isEmpty()) {
            input = call.getString("fileId", "");
        }
        final String targetInput = input != null ? input.trim() : "";

        executor.execute(() -> {
            Context context = getContext();
            boolean isDriveUrl =
                targetInput.isEmpty() ||
                targetInput.contains("drive.google.com") ||
                targetInput.contains("drive.usercontent.google.com");

            String finalDownloadUrl;
            if (!isDriveUrl && (targetInput.startsWith("https://") || targetInput.startsWith("http://"))) {
                finalDownloadUrl = targetInput;
            } else {
                String fileId = DEFAULT_APK_FILE_ID;
                if (!targetInput.isEmpty()) {
                    String extracted = extractDriveFileId(targetInput);
                    if (extracted != null && !extracted.isEmpty()) {
                        fileId = extracted;
                    }
                }
                finalDownloadUrl = resolveDirectGoogleDriveDownloadUrl(fileId);
            }

            boolean enqueued = false;
            String destFileName = "TeDevo-" + (System.currentTimeMillis() / 1000L) + ".apk";

            if (context != null) {
                try {
                    DownloadManager dm = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
                    if (dm != null) {
                        DownloadManager.Request request = new DownloadManager.Request(Uri.parse(finalDownloadUrl));
                        request.setTitle("TeDevo Atualização");
                        request.setDescription("Baixando nova versão do TeDevo...");
                        request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, destFileName);
                        request.setMimeType("application/vnd.android.package-archive");
                        request.setAllowedOverMetered(true);
                        request.setAllowedOverRoaming(true);
                        request.setAllowedNetworkTypes(
                            DownloadManager.Request.NETWORK_WIFI | DownloadManager.Request.NETWORK_MOBILE
                        );
                        dm.enqueue(request);
                        enqueued = true;
                    }
                } catch (Exception ignored) {
                }

                // Fallback to system browser only if DownloadManager enqueue failed or for Drive confirmation URLs
                if (!enqueued || isDriveUrl) {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(finalDownloadUrl));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        context.startActivity(intent);
                    } catch (Exception ignored) {
                    }
                }

                if (getActivity() != null) {
                    final boolean wasEnqueued = enqueued;
                    getActivity().runOnUiThread(() -> {
                        try {
                            Toast.makeText(
                                context,
                                wasEnqueued
                                    ? "Baixando atualização do TeDevo... Acompanhe na barra de notificações."
                                    : "Abrindo download da atualização do TeDevo...",
                                Toast.LENGTH_LONG
                            ).show();
                        } catch (Exception ignored) {}
                    });
                }
            }

            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("downloadUrl", finalDownloadUrl);
            ret.put("enqueued", enqueued);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void beginApkSave(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }
        try {
            File temp = new File(context.getCacheDir(), "pending_update.apk");
            if (temp.exists()) {
                temp.delete();
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject(ex.getMessage());
        }
    }

    @PluginMethod
    public void appendApkSaveChunk(PluginCall call) {
        Context context = getContext();
        String b64 = call.getString("base64", "");
        if (context == null || b64 == null) {
            call.reject("Invalid chunk");
            return;
        }
        executor.execute(() -> {
            try {
                File temp = new File(context.getCacheDir(), "pending_update.apk");
                byte[] bytes = Base64.decode(b64.trim(), Base64.DEFAULT);
                try (FileOutputStream fos = new FileOutputStream(temp, true)) {
                    fos.write(bytes);
                    fos.flush();
                }
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception ex) {
                call.reject(ex.getMessage());
            }
        });
    }

    @PluginMethod
    public void finishApkSave(PluginCall call) {
        Context context = getContext();
        String rawName = call.getString("fileName", "TeDevo.apk");
        String safeName = (rawName == null || rawName.trim().isEmpty()) ? "TeDevo.apk" : rawName.trim();
        if (!safeName.toLowerCase().endsWith(".apk")) {
            safeName += ".apk";
        }
        final String finalSafeName = safeName;

        if (context == null) {
            call.reject("Context unavailable");
            return;
        }
        executor.execute(() -> {
            try {
                File temp = new File(context.getCacheDir(), "pending_update.apk");
                if (!temp.exists() || temp.length() <= 0) {
                    call.reject("Arquivo APK vazio ou corrompido.");
                    return;
                }

                // Dedicated APK update file in internal cache
                File updateDir = new File(context.getCacheDir(), "apk_updates");
                if (!updateDir.exists()) {
                    updateDir.mkdirs();
                }
                File updateApk = new File(updateDir, finalSafeName);
                if (updateApk.exists()) {
                    updateApk.delete();
                }

                // Copy temp to updateApk cleanly
                try (InputStream is = new FileInputStream(temp);
                     OutputStream os = new FileOutputStream(updateApk)) {
                    byte[] buf = new byte[32768];
                    int len;
                    while ((len = is.read(buf)) > 0) {
                        os.write(buf, 0, len);
                    }
                    os.flush();
                }

                // Also save a backup copy in MediaStore Downloads for user's convenience
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContentValues values = new ContentValues();
                        values.put(MediaStore.Downloads.DISPLAY_NAME, finalSafeName);
                        values.put(MediaStore.Downloads.MIME_TYPE, "application/vnd.android.package-archive");
                        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                        Uri mediaUri = context.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                        if (mediaUri != null) {
                            try (InputStream is = new FileInputStream(updateApk);
                                 OutputStream os = context.getContentResolver().openOutputStream(mediaUri)) {
                                if (os != null) {
                                    byte[] buf = new byte[32768];
                                    int len;
                                    while ((len = is.read(buf)) > 0) {
                                        os.write(buf, 0, len);
                                    }
                                    os.flush();
                                }
                            }
                        }
                    } else {
                        File downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                        if (downloadsDir != null && (downloadsDir.exists() || downloadsDir.mkdirs())) {
                            File dest = new File(downloadsDir, finalSafeName);
                            try (InputStream is = new FileInputStream(updateApk);
                                 OutputStream os = new FileOutputStream(dest)) {
                                byte[] buf = new byte[32768];
                                int len;
                                while ((len = is.read(buf)) > 0) {
                                    os.write(buf, 0, len);
                                }
                                os.flush();
                            }
                        }
                    }
                } catch (Exception ignored) {
                }

                // CRITICAL: FileProvider MUST be used for package installation!
                final Uri installUri = FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    updateApk
                );

                if (getActivity() != null) {
                    getActivity().runOnUiThread(() -> {
                        try {
                            Toast.makeText(
                                context,
                                "APK baixado com sucesso! Abrindo instalador...",
                                Toast.LENGTH_SHORT
                            ).show();

                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                if (!context.getPackageManager().canRequestPackageInstalls()) {
                                    Intent manageIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                                    manageIntent.setData(Uri.parse("package:" + context.getPackageName()));
                                    manageIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                                    context.startActivity(manageIntent);
                                    Toast.makeText(
                                        context,
                                        "Autorize a instalação de atualizações para o TeDevo.",
                                        Toast.LENGTH_LONG
                                    ).show();
                                }
                            }

                            Intent installIntent = new Intent(Intent.ACTION_VIEW);
                            installIntent.setDataAndType(installUri, "application/vnd.android.package-archive");
                            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

                            java.util.List<android.content.pm.ResolveInfo> resolveList =
                                context.getPackageManager().queryIntentActivities(installIntent, PackageManager.MATCH_DEFAULT_ONLY);
                            for (android.content.pm.ResolveInfo ri : resolveList) {
                                if (ri.activityInfo != null && ri.activityInfo.packageName != null) {
                                    context.grantUriPermission(
                                        ri.activityInfo.packageName,
                                        installUri,
                                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                                    );
                                }
                            }

                            context.startActivity(installIntent);
                        } catch (Exception ex) {
                            Toast.makeText(context, "Erro ao abrir instalador: " + ex.getMessage(), Toast.LENGTH_LONG).show();
                        }
                    });
                }

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("savedPath", updateApk.getAbsolutePath());
                call.resolve(ret);
            } catch (Exception ex) {
                call.reject(ex.getMessage());
            }
        });
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || url.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            call.resolve(ret);
            return;
        }

        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url.trim()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Context context = getContext();
            if (context != null) {
                context.startActivity(intent);
                JSObject ret = new JSObject();
                ret.put("opened", true);
                call.resolve(ret);
                return;
            }
        } catch (Exception ex) {
            // Fallback
        }

        JSObject ret = new JSObject();
        ret.put("opened", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void pickContact(PluginCall call) {
        if (getActivity() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", false);
            ret.put("error", "unavailable");
            call.resolve(ret);
            return;
        }

        Intent intent = new Intent(Intent.ACTION_PICK);
        intent.setType(ContactsContract.CommonDataKinds.Phone.CONTENT_TYPE);
        try {
            startActivityForResult(call, intent, "contactPickerCallback");
        } catch (Exception primaryEx) {
            try {
                Intent fallbackIntent = new Intent(
                    Intent.ACTION_PICK,
                    ContactsContract.Contacts.CONTENT_URI
                );
                startActivityForResult(call, fallbackIntent, "contactPickerCallback");
            } catch (Exception fallbackEx) {
                JSObject ret = new JSObject();
                ret.put("cancelled", false);
                ret.put("error", "unavailable");
                call.resolve(ret);
            }
        }
    }

    @ActivityCallback
    private void contactPickerCallback(PluginCall call, ActivityResult result) {
        if (call == null) return;

        if (
            result == null ||
            result.getResultCode() != Activity.RESULT_OK ||
            result.getData() == null ||
            result.getData().getData() == null
        ) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }

        Uri contactUri = result.getData().getData();
        Context context = getContext();
        if (context == null || contactUri == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", false);
            ret.put("error", "read_failed");
            call.resolve(ret);
            return;
        }

        String name = "";
        String phone = "";

        try (
            Cursor cursor = context
                .getContentResolver()
                .query(
                    contactUri,
                    new String[] {
                        ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                        ContactsContract.CommonDataKinds.Phone.NUMBER
                    },
                    null,
                    null,
                    null
                )
        ) {
            if (cursor != null && cursor.moveToFirst()) {
                int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                if (nameIdx >= 0) name = cursor.getString(nameIdx);
                if (numIdx >= 0) phone = cursor.getString(numIdx);
            }
        } catch (Exception e) {
            // Fallback query for Contacts.CONTENT_URI if OEM picker did not return Phone data row
            try (
                Cursor fallbackCursor = context
                    .getContentResolver()
                    .query(
                        contactUri,
                        new String[] {
                            ContactsContract.Contacts._ID,
                            ContactsContract.Contacts.DISPLAY_NAME
                        },
                        null,
                        null,
                        null
                    )
            ) {
                if (fallbackCursor != null && fallbackCursor.moveToFirst()) {
                    int idIdx = fallbackCursor.getColumnIndex(ContactsContract.Contacts._ID);
                    int nameIdx = fallbackCursor.getColumnIndex(ContactsContract.Contacts.DISPLAY_NAME);
                    if (nameIdx >= 0) name = fallbackCursor.getString(nameIdx);
                    if (idIdx >= 0) {
                        String contactId = fallbackCursor.getString(idIdx);
                        try (
                            Cursor phoneCursor = context
                                .getContentResolver()
                                .query(
                                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                                    new String[] { ContactsContract.CommonDataKinds.Phone.NUMBER },
                                    ContactsContract.CommonDataKinds.Phone.CONTACT_ID + " = ?",
                                    new String[] { contactId },
                                    null
                                )
                        ) {
                            if (phoneCursor != null && phoneCursor.moveToFirst()) {
                                int pIdx = phoneCursor.getColumnIndex(
                                    ContactsContract.CommonDataKinds.Phone.NUMBER
                                );
                                if (pIdx >= 0) phone = phoneCursor.getString(pIdx);
                            }
                        } catch (Exception ignored) {
                        }
                    }
                }
            } catch (Exception ignored) {
                JSObject ret = new JSObject();
                ret.put("cancelled", false);
                ret.put("error", "read_failed");
                call.resolve(ret);
                return;
            }
        }

        JSObject ret = new JSObject();
        ret.put("cancelled", false);
        ret.put("name", name != null ? name : "");
        ret.put("phone", phone != null ? phone : "");
        call.resolve(ret);
    }
}
