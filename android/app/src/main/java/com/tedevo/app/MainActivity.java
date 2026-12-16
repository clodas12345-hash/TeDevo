package com.tedevo.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private static final int PERMISSIONS_REQUEST_CODE = 1001;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(TeDevoNotifyPlugin.class);
        super.onCreate(savedInstanceState);
        TeDevoPushSyncHelper.ensureNotificationChannel(this);
        requestAllAppPermissions();
        TeDevoPushSyncHelper.scheduleBackgroundSync(this, true);
    }

    @Override
    public void onPause() {
        super.onPause();
        TeDevoPushSyncHelper.scheduleBackgroundSync(this, true);
    }

    @Override
    public void onStop() {
        super.onStop();
        TeDevoPushSyncHelper.scheduleBackgroundSync(this, true);
    }

    @Override
    public void onDestroy() {
        TeDevoPushSyncHelper.scheduleBackgroundSync(getApplicationContext(), true);
        super.onDestroy();
    }

    private void requestAllAppPermissions() {
        List<String> requiredPermissions = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            requiredPermissions.add(Manifest.permission.POST_NOTIFICATIONS);
            requiredPermissions.add(Manifest.permission.READ_MEDIA_IMAGES);
        } else {
            requiredPermissions.add(Manifest.permission.READ_EXTERNAL_STORAGE);
        }

        requiredPermissions.add(Manifest.permission.CAMERA);
        requiredPermissions.add(Manifest.permission.READ_CONTACTS);
        requiredPermissions.add(Manifest.permission.READ_PHONE_STATE);
        requiredPermissions.add(Manifest.permission.ACCESS_FINE_LOCATION);
        requiredPermissions.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        requiredPermissions.add(Manifest.permission.READ_CALENDAR);
        requiredPermissions.add(Manifest.permission.WRITE_CALENDAR);
        requiredPermissions.add(Manifest.permission.RECORD_AUDIO);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            requiredPermissions.add(Manifest.permission.READ_PHONE_NUMBERS);
        }

        List<String> missingPermissions = new ArrayList<>();
        for (String perm : requiredPermissions) {
            if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
                missingPermissions.add(perm);
            }
        }

        if (!missingPermissions.isEmpty()) {
            ActivityCompat.requestPermissions(
                this,
                missingPermissions.toArray(new String[0]),
                PERMISSIONS_REQUEST_CODE
            );
        }
    }
}
