package com.tedevo.app;

import android.app.job.JobParameters;
import android.app.job.JobService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class TeDevoPushJobService extends JobService {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @Override
    public boolean onStartJob(final JobParameters params) {
        executor.execute(() -> {
            try {
                TeDevoPushSyncHelper.checkAndDispatchPendingNotifications(getApplicationContext());
            } finally {
                // Keep a prompt follow-up scheduled when user is logged in
                TeDevoPushSyncHelper.scheduleBackgroundSync(getApplicationContext(), true);
                jobFinished(params, false);
            }
        });
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }
}
