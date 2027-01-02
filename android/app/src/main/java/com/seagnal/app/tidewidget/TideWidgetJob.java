package com.seagnal.app.tidewidget;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;

import java.util.ArrayList;
import java.util.List;

/**
 * 조석 위젯의 뒷일 — 특보와 정조·최강 예측을 「인터넷이 될 때」 받아 두고 위젯을 다시 그리게 한다.
 *
 * 위젯 신호 안에서 바로 받으면, 밤새 자던 휴대폰이 막 깨어나 통신이 아직 안 붙었을 때 실패하고 10분 넘게 「특보확인못함」이 남았다
 * (사용자 2026-12-28 07:30). 안드로이드에 맡기면 통신이 붙은 뒤에 돌고, 특보를 못 받으면 30초~5분 뒤에 또 받는다.
 *
 * [연계] ← TideWidgetProvider.onReceive / → TideWidgetAlerts.fetch · TideWidgetCurrent.fetch · AndroidManifest.xml service
 */
public class TideWidgetJob extends JobService {

    private static final int JOB_ID = 74302;   // 특보 위젯(WarnWidgetJob)이 74301
    private static volatile boolean running;

    /** 받을 것이 있으면 부탁한다(그릴 때마다 불러도 된다). 받을 것이 없거나 이미 부탁했으면 아무것도 하지 않는다. */
    static void request(Context c) {
        long now = System.currentTimeMillis();
        if (TideWidgetProvider.ids(c).length == 0 && TideWidgetProvider.preview == null || TideWidgetStore.points(c).isEmpty()) return;
        boolean alerts = TideWidgetAlerts.stale(c, now);
        if (alerts) TideWidgetAlerts.ask(c, now);
        boolean currents = !currents(c, now).isEmpty();
        if (currents && TideWidgetStore.waiting(c) == 0) TideWidgetStore.setWaiting(c, now);
        if (alerts || currents) schedule(c, 0);
    }

    private static void schedule(Context c, long delay) {
        JobScheduler s = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        // 같은 번호로 또 부탁하면 도는 일이 끊기고 기다리던 때가 밀린다
        if (s == null || running || s.getPendingJob(JOB_ID) != null) return;
        s.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(c, TideWidgetJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(delay).build());
    }

    /** 크게 나온 지역 가운데 정조·최강 예측이 오래된 곳들. */
    private static List<TideWidgetStore.Point> currents(Context c, long now) {
        List<TideWidgetStore.Point> pts = TideWidgetStore.points(c), need = new ArrayList<>();
        if (pts.isEmpty()) return need;
        for (int id : TideWidgetProvider.ids(c)) add(c, need, pts.get(TideWidgetStore.index(c, id, pts)), now);
        if (TideWidgetProvider.preview != null) add(c, need, pts.get(0), now);
        return need;
    }
    private static void add(Context c, List<TideWidgetStore.Point> need, TideWidgetStore.Point pt, long now) {
        if (!need.contains(pt) && TideWidgetCurrent.stale(c, pt.id, now)) need.add(pt);
    }

    @Override
    public boolean onStartJob(JobParameters p) {
        running = true;
        Context c = getApplicationContext();
        new Thread(() -> {
            long now = System.currentTimeMillis();
            boolean ok = true;
            try {
                if (TideWidgetAlerts.stale(c, now)) {
                    ok = TideWidgetAlerts.fetch(c, now);
                    if (ok) TideWidgetProvider.refresh(c);   // 특보부터 바로 보인다
                }
                boolean got = false;
                for (TideWidgetStore.Point pt : currents(c, now)) {
                    TideWidgetStore.setWaiting(c, System.currentTimeMillis());   // 통신이 안 돼 미뤄졌던 것도 지금부터 다시 센다
                    TideWidgetProvider.drawAll(c);
                    got |= TideWidgetCurrent.fetch(c, pt, now);
                }
                boolean waited = TideWidgetStore.waiting(c) > 0;
                TideWidgetStore.setWaiting(c, 0);
                if (got) TideWidgetProvider.refresh(c);
                else if (waited) TideWidgetProvider.drawAll(c);   // 못 받았다 — 고리만 거둔다(refresh 는 곧바로 또 받으러 가서 끝이 없다)
            } finally {
                jobFinished(p, false);
                running = false;
            }
            // 다음 때를 스스로 정한다 — 처음엔 30초, 오래 안 되면 5분 간격
            if (!ok) schedule(c, Math.max(30000L, Math.min(300000L, (now - TideWidgetAlerts.ask(c, now)) / 2)));
        }, "tide-widget").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) {
        running = false;
        return true;   // 통신이 끊겼다 — 다시 붙으면 처음부터
    }
}
