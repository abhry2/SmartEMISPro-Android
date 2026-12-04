package com.smartemispro.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import android.os.PowerManager

/** Keeps an explicitly started export eligible to continue while the same WebView is alive. */
class ExportForegroundService : Service() {
    companion object {
        private const val channelId = "emis_workbook_export"
        private const val activeId = 4501
        private const val readyId = 4502
        @Volatile var timedOut = false
            private set

        fun begin(context: Context,upload: Boolean = false): Boolean {
            timedOut = false
            return runCatching {
                context.startForegroundService(Intent(context, ExportForegroundService::class.java).putExtra("upload",upload)) != null
            }.getOrDefault(false)
        }

        fun end(context: Context) {
            context.stopService(Intent(context, ExportForegroundService::class.java))
        }

        private fun notifications(context: Context) = context.getSystemService(NotificationManager::class.java)
        private fun notification(context: Context, complete: Boolean, upload: Boolean = false): Notification {
            notifications(context).createNotificationChannel(NotificationChannel(channelId,"سحب ورفع دفتر العلامات",NotificationManager.IMPORTANCE_LOW))
            val target = PendingIntent.getActivity(context,0,Intent(context,MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            return Notification.Builder(context,channelId)
                .setSmallIcon(if(complete) android.R.drawable.stat_sys_download_done else android.R.drawable.stat_sys_download)
                .setContentTitle(if(complete) "ملف Excel جاهز للحفظ" else if(upload) "جارٍ رفع دفتر العلامات" else "جارٍ سحب دفتر العلامات")
                .setContentText(if(complete) "ارجع إلى Smart EMIS Pro لحفظ الملف." else "ارجع إلى Smart EMIS Pro لمتابعة التقدّم.")
                .setContentIntent(target).setOnlyAlertOnce(true).setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PRIVATE).setOngoing(!complete).setAutoCancel(complete)
                .build()
        }

        fun notifyReady(context: Context) {
            runCatching { notifications(context).notify(readyId,notification(context,true)) }
        }

        fun clearReady(context: Context) { notifications(context).cancel(readyId) }
    }

    private var wakeLock: PowerManager.WakeLock? = null
    private fun keepCpuAwake() {
        if(wakeLock?.isHeld==true)return
        runCatching {
            val power=getSystemService(PowerManager::class.java)
            wakeLock=power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"SmartEMIS:InteractiveWorkbookExport").apply {
                setReferenceCounted(false)
                acquire(30L*60*1000)
            }
        }
    }
    private fun releaseCpu() {
        wakeLock?.let { if(it.isHeld) runCatching { it.release() } }
        wakeLock=null
    }
    override fun onDestroy() {
        releaseCpu()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            startForeground(activeId,notification(this,false,intent?.getBooleanExtra("upload",false)==true), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            keepCpuAwake()
        } catch (_: Exception) {
            // Permissions/foreground eligibility can change between the click and service creation.
            // Do not crash or restart the process; the existing foreground export may still finish.
            stopSelf()
        }
        return START_NOT_STICKY
    }
    override fun onTimeout(startId: Int, fgsType: Int) {
        timedOut = true
        releaseCpu()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }
}
