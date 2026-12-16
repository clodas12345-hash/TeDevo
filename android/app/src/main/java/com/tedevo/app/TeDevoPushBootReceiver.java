package com.tedevo.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class TeDevoPushBootReceiver extends BroadcastReceiver {
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (
            Intent.ACTION_BOOT_COMPLETED.equals(action) ||
            Intent.ACTION_MY_PACKAGE_REPLACED.equals(action) ||
            "android.intent.action.QUICKBOOT_POWERON".equals(action)
        ) {
            final Context appContext = context.getApplicationContext();
            if (TeDevoPushSyncHelper.hasSavedUser(appContext)) {
                TeDevoPushSyncHelper.ensureNotificationChannel(appContext);
                TeDevoPushSyncHelper.scheduleBackgroundSync(appContext, true);
                final PendingResult pendingResult = goAsync();
                EXECUTOR.execute(() -> {
                    try {
                        TeDevoPushSyncHelper.checkAndDispatchPendingNotifications(appContext);
                    } finally {
                        try {
                            pendingResult.finish();
                        } catch (Exception ignored) {
                        }
                    }
                });
            }
        }
    }
}
