package com.tedevo.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class TeDevoPushAlarmReceiver extends BroadcastReceiver {
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null) return;

        final Context appContext = context.getApplicationContext();
        final PendingResult pendingResult = goAsync();

        // Schedule the next periodic alarm + JobScheduler safety net immediately
        TeDevoPushSyncHelper.scheduleBackgroundSync(appContext, true);

        EXECUTOR.execute(() -> {
            PowerManager.WakeLock wakeLock = null;
            try {
                PowerManager pm = (PowerManager) appContext.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK,
                        "com.tedevo.app:PushSyncWakeLock"
                    );
                    wakeLock.setReferenceCounted(false);
                    wakeLock.acquire(12000L);
                }

                TeDevoPushSyncHelper.checkAndDispatchPendingNotifications(appContext);
            } catch (Exception ignored) {
            } finally {
                if (wakeLock != null && wakeLock.isHeld()) {
                    try {
                        wakeLock.release();
                    } catch (Exception ignored) {
                    }
                }
                try {
                    pendingResult.finish();
                } catch (Exception ignored) {
                }
            }
        });
    }
}
