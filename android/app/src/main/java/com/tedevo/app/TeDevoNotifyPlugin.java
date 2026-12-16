package com.tedevo.app;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.ContactsContract;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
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
