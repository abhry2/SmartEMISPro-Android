package com.smartemispro.app

import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.res.ColorStateList
import android.widget.ProgressBar
import android.widget.ScrollView
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.io.ByteArrayOutputStream
import android.content.Intent
import android.util.Base64
import android.os.Bundle
import android.os.SystemClock
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceRequest
import android.webkit.CookieManager
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Button
import android.widget.Toast
import android.view.ViewGroup
import android.view.Gravity
import android.view.MotionEvent
import android.text.TextUtils
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import kotlin.math.abs
import android.view.WindowInsets
import android.graphics.Color
import android.widget.ImageView
import android.view.View
import android.net.Uri
import org.json.JSONObject
import org.json.JSONTokener

class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var identity: TextView
    private var pageGeneration = 0
    private lateinit var license: TextView
    private lateinit var batchButton: Button
    private lateinit var importButton: Button
    private lateinit var importRow: LinearLayout
    private lateinit var importLabel: TextView
    private lateinit var importProgress: ProgressBar
    private lateinit var importStop: Button
    private var wholeImport = false
    private var importNavigating = false
    private var importCommand = false
    private var importApproved = false
    private var importStartedAt = 0L
    private var importLastResult: JSONObject? = null
    private var importReadRetries = 0
    private var importPlanCount = 0
    private var importLicenseVerifiedAt = 0L
    private var importProcessedCount = 0
    private var importVerifiedCount = 0
    private lateinit var batchStatusRow: LinearLayout
    private lateinit var batchStatus: TextView
    private lateinit var batchProgress: ProgressBar
    private lateinit var batchCancel: TextView
    private var navigationEpoch=0
    private var finishedNavigation=-1
    private val diagnosticPrefs by lazy { getSharedPreferences("local_export_diagnostics", MODE_PRIVATE) }
    private val diagnosticLog by lazy {
        ArrayDeque(diagnosticPrefs.getString("last_run","").orEmpty()
            .lineSequence().filter { it.isNotBlank() }.toList().takeLast(180))
    }
    private val diagnosticClock=SimpleDateFormat("HH:mm:ss", Locale.ROOT)
    private val versionLabel = "0.6.3"
    private var logLinesView:TextView? = null
    private var logReportView:TextView? = null
    private var workLogDialog:AlertDialog? = null

    private fun exportEvent(code: String, first: Int? = null, total: Int? = null) {
        // Copyable diagnostics contain only codes and counters, not URLs, names, IDs or marks.
        if(!code.matches(Regex("[a-zA-Z0-9_:-]{1,48}")))return
        val counts=if(first!=null) " ${first.coerceIn(0,9999)}"+(total?.let { "/${it.coerceIn(0,9999)}" }?:"") else ""
        diagnosticLog.addLast("${diagnosticClock.format(Date())}  $code$counts")
        if(diagnosticLog.size>180)diagnosticLog.removeFirst()
        diagnosticPrefs.edit().putString("last_run",diagnosticLog.joinToString("\n")).apply()
        refreshWorkLog()
    }

    private fun logText()="Smart EMIS Pro $versionLabel\nAndroid ${android.os.Build.VERSION.SDK_INT}\n"+
        diagnosticLog.joinToString("\n").ifBlank { "لسه ما في نشاط مسجّل." }

    private fun reportKey(): String? = teacherEmail?.takeIf { it.isNotBlank() }?.let {
        "last_import_report_"+ExportCheckpointStore.account(it)
    }

    private fun refreshWorkLog() {
        logLinesView?.text=logText()
        logReportView?.let { view ->
            val report=reportKey()?.let { diagnosticPrefs.getString(it,null) }
            view.visibility=if(report.isNullOrEmpty()) View.GONE else View.VISIBLE
            view.text=report?.let { "آخر نتيجة رفع\n$it" }
        }
    }

    private fun showWorkLog() {
        if(isDestroyed || isFinishing || workLogDialog?.isShowing==true)return
        val content=LinearLayout(this).apply {
            orientation=LinearLayout.VERTICAL
            setPadding(dp(18),dp(8),dp(18),dp(14))
        }
        logReportView=TextView(this).apply {
            textSize=14f; setTextColor(ink); textDirection=View.TEXT_DIRECTION_RTL
            setPadding(0,0,0,dp(14))
        }.also { content.addView(it) }
        logLinesView=TextView(this).apply {
            setTextIsSelectable(true); setTextColor(ink); textSize=12f
            typeface=Typeface.MONOSPACE
            textDirection=View.TEXT_DIRECTION_LTR
        }.also { content.addView(it) }
        refreshWorkLog()
        val scroll=ScrollView(this).apply { addView(content) }
        workLogDialog=AlertDialog.Builder(this).setTitle("سجل السحب والرفع")
            .setView(scroll)
            .setNeutralButton("نسخ السجل"){_,_->
                (getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager)
                    .setPrimaryClip(ClipData.newPlainText("Smart EMIS operation log",logText()))
                Toast.makeText(this,"تم نسخ السجل بدون أسماء الطلاب وعلاماتهم.",Toast.LENGTH_SHORT).show()
            }
            .setPositiveButton("إغلاق",null)
            .setOnDismissListener { logLinesView=null; logReportView=null; workLogDialog=null }
            .show()
    }
    private fun showBatchProgress(label: String, done: Int? = null, total: Int? = null) {
        batchStatus.text=label
        batchStatusRow.visibility=View.VISIBLE
        if(::batchCancel.isInitialized)batchCancel.visibility=if(done==100&&total==100)View.GONE else View.VISIBLE
        val known=done!=null&&total!=null&&total>0
        batchProgress.isIndeterminate=!known
        if(known){batchProgress.max=total!!;batchProgress.progress=done!!.coerceIn(0,total)}
    }
    private var activityResumed = false
    private var keepScreenForBatchExport = false
    private var keepScreenForImport = false
    private fun updateExportScreenPolicy() {
        val flag = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        if ((keepScreenForBatchExport || keepScreenForImport) && activityResumed) window.addFlags(flag)
        else window.clearFlags(flag)
    }
    private fun holdScreenForBatchExport(on: Boolean) {
        if (keepScreenForBatchExport == on) return
        keepScreenForBatchExport = on
        updateExportScreenPolicy()
        exportEvent(if(on) "EXPORT_SCREEN_KEEP_ON" else "EXPORT_SCREEN_NORMAL")
    }
    private fun holdScreenForImport(on: Boolean) {
        if (keepScreenForImport == on) return
        keepScreenForImport = on
        updateExportScreenPolicy()
        exportEvent(if(on) "IMPORT_SCREEN_KEEP_ON" else "IMPORT_SCREEN_NORMAL")
    }
    private val pendingExports by lazy { PendingExportStore(applicationContext) }
    private var exportServiceStarted = false
    private val exportCheckpoints by lazy { ExportCheckpointStore(applicationContext) }
    private val nativeExportHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private var startCleanBatch = false
    private var lastExportResume = 0L
    private var exportRendererPolicy: Pair<Int,Boolean>? = null

    private fun protectExportRenderer() {
        if(exportRendererPolicy != null) return
        exportRendererPolicy=web.rendererRequestedPriority to web.rendererPriorityWaivedWhenNotVisible
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT,false)
    }
    private fun restoreExportRenderer() {
        exportRendererPolicy?.let { (priority,waived) ->
            runCatching { web.setRendererPriorityPolicy(priority,waived) }
        }
        exportRendererPolicy=null
    }
    private lateinit var savePendingButton: Button

    private fun beginExportService(upload: Boolean = false) {
        if (exportServiceStarted) return
        exportServiceStarted = activityResumed && ExportForegroundService.begin(this,upload)
        if (!exportServiceStarted) return
        if (android.os.Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            val prefs = getSharedPreferences("export_notification_prompt", MODE_PRIVATE)
            if (!prefs.getBoolean("asked",false)) {
                prefs.edit().putBoolean("asked",true).apply()
                requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS),451)
            }
        }
    }

    private fun endExportService() {
        if (exportServiceStarted) ExportForegroundService.end(this)
        exportServiceStarted = false
    }

    private fun showPendingWorkbookChoices() {
        if (exportBusy || !pendingExports.exists()) return
        AlertDialog.Builder(this).setTitle("ملف Excel جاهز")
            .setItems(arrayOf("حفظ الملف", "حذف النسخة المؤقتة")) { _, which ->
                if (which == 0) recoverPendingWorkbook()
                else AlertDialog.Builder(this).setMessage("حذف الملف المؤقت غير المحفوظ؟")
                    .setNegativeButton("رجوع",null).setPositiveButton("حذف") { _, _ ->
                        pendingExports.delete()
                        ExportForegroundService.clearReady(this)
                        updateExportButton()
                    }.show()
            }.setNegativeButton("رجوع",null).show()
    }

    private fun recoverPendingWorkbook() {
        if (exportBusy || !activityResumed) return
        val account = teacherEmail
        if (account.isNullOrBlank() || !activeLicense) {
            Toast.makeText(this,"سجّل الدخول بحساب EMIS اللي سحب الدفتر أولًا.",Toast.LENGTH_LONG).show()
            return
        }
        exportBusy=true
        updateExportButton()
        val token=++exportGeneration
        licenseExecutor.execute {
            val workbook=runCatching { pendingExports.load(account) }.getOrNull()
            runOnUiThread {
                if(isDestroyed || isFinishing || token!=exportGeneration) return@runOnUiThread
                if(workbook==null) { finishExport("الملف المؤقت غير متاح لهذا الحساب. افتح الحساب اللي سحب الدفتر."); return@runOnUiThread }
                pendingWorkbook=workbook.payload
                pendingWorkbookName=workbook.name
                savingBatch=workbook.isBatch
                exportEmptyBooks=workbook.emptyBooks
                // This call is directly requested by the teacher. If they switch apps again
                // before the read completes, keep it private for another explicit retry.
                if(activityResumed) maybeOpenWorkbookPicker() else finishExport()
            }
        }
    }
    private var pendingWorkbookName: String? = null
    private var savePickerOpen = false
    private lateinit var attendanceButton: Button
    private val attendancePath="/Student/Attendance/AddAttendanceToMyStudents"
    private var attendanceRequest = -1
    private var selectedWorkbookBytes:String?=null
    private var selectedWorkbookMeta:JSONObject?=null
    private var attendanceFile: Uri? = null
    private var filePickerAccount: String? = null
    private lateinit var attendanceImportButton: Button
    private var attendanceAccount: String?=null
    private var attendanceOpenSequence = 0
    private var startBatchAfterNavigation = false
    private var exportEmptyBooks = 0
    private lateinit var refreshButton: Button
    private var reloading = false
    private val ink = Color.rgb(38,70,83)
    private val muted = Color.rgb(75,97,106)
    private val tealText = Color.rgb(20,91,81)

    private fun rounded(color: Int, radius: Int) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = dp(radius).toFloat()
    }
    private fun showLicense(label: String, active: Boolean = false) {
        license.text = label
        license.setTextColor(if (active) tealText else muted)
        license.background = rounded(if (active) Color.rgb(221,244,237) else Color.rgb(236,241,242), 12)
    }

    private fun reloadCurrentPage() {
        if (exportBusy || reloading || attendanceSave!=null) return
        reloading = true
        pageGeneration++
        resetLicense("جارٍ التحديث…")
        identity.text = "جارٍ تحميل الصفحة…"
        updateExportButton()
        if (web.url == null) web.loadUrl(home) else web.reload()
    }

    // Start only at the page top, accept a deliberate vertical pull, and ignore multi-touch.
    private fun addPullToRefresh() {
        var startX = 0f
        var startY = 0f
        var tracking = false
        web.setOnTouchListener { view, event ->
            if (collectingBatch || importCommand || attendanceSave!=null) return@setOnTouchListener true
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    tracking = !exportBusy && !reloading && isEmis(web.url) && !view.canScrollVertically(-1)
                    startX = event.x
                    startY = event.y
                }
                MotionEvent.ACTION_POINTER_DOWN, MotionEvent.ACTION_CANCEL -> tracking = false
                MotionEvent.ACTION_MOVE -> {
                    if (event.y < startY - dp(12) || abs(event.x - startX) > dp(72) || view.canScrollVertically(-1)) tracking = false
                }
                MotionEvent.ACTION_UP -> {
                    val pulled = tracking && event.y - startY >= dp(92) &&
                        abs(event.x - startX) <= dp(64) && !view.canScrollVertically(-1)
                    tracking = false
                    if (pulled) {
                        val page = pageGeneration
                        // Leave a focused grade or login field alone rather than discard an edit.
                        web.evaluateJavascript("Boolean(document.activeElement?.matches('input, textarea, select, [contenteditable=true]'))") { editing ->
                            if (editing == "false" && page == pageGeneration && !isDestroyed) reloadCurrentPage()
                        }
                    }
                }
            }
            false
        }
    }
    private var teacherEmail: String? = null
    private var activeLicense = false
    private var exportGeneration = 0
    private var exportBusy = false
    private var collectingBatch = false
    private var savingBatch = false
    private var pickingImport: Pair<Int, Int>? = null
    private val openWorkbookRequest = 411
    private val importLimitBytes = 8 * 1024 * 1024
    private val outputB64Limit = 12 * 1024 * 1024
    private var pendingWorkbook: ByteArray? = null
    private val saveWorkbookRequest = 410
    private val xlsxMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    private val marksPath = "/Student/Assessment/FillTaughtStudentMarks"

    private fun updateExportButton() {
        val ready = activeLicense && !exportBusy && !reloading && attendanceSave==null && attendanceAccount == null
        if (::attendanceImportButton.isInitialized) attendanceImportButton.isEnabled = ready && attendanceAccount==null && filePickerAccount==null
        if (::attendanceButton.isInitialized) attendanceButton.isEnabled = ready && attendanceAccount==null
        if (::batchButton.isInitialized) batchButton.isEnabled = ready
        if (::importButton.isInitialized) importButton.isEnabled = ready
        if (::refreshButton.isInitialized) refreshButton.isEnabled = !exportBusy && !reloading && attendanceAccount==null
        if (::savePendingButton.isInitialized) {
            val fileReady = !exportBusy && pendingExports.exists()
            val canResume = ready && !fileReady && hasExportCheckpoint()
            savePendingButton.visibility = if(fileReady || canResume) View.VISIBLE else View.GONE
            savePendingButton.text = if(fileReady) "حفظ ملف Excel الجاهز" else "استئناف سحب الدفتر"
        }
    }
    private fun finishExport(message: String? = null, keepAttendanceOpening: Boolean = false) {
        attendanceRequest = -1
        if (!keepAttendanceOpening) { attendanceAccount = null; attendanceFile = null; selectedWorkbookBytes=null; selectedWorkbookMeta=null }
        holdScreenForBatchExport(false)
        holdScreenForImport(false)
        if (!startBatchAfterNavigation) {
            endExportService()
            restoreExportRenderer()
        }
        exportBusy = false
        collectingBatch = false
        wholeImport = false
        importCommand = false
        importApproved = false
        importStartedAt = 0L
        importLastResult = null
        importReadRetries = 0
        importPlanCount = 0
        importLicenseVerifiedAt = 0L
        importProcessedCount = 0
        importVerifiedCount = 0
        if (::importRow.isInitialized) importRow.visibility = View.GONE
        pickingImport = null
        pendingWorkbook = null
        pendingWorkbookName = null
        savePickerOpen = false
        if (::batchStatusRow.isInitialized && !keepAttendanceOpening) batchStatusRow.visibility = View.GONE
        updateExportButton()
        if (message != null && !isFinishing && !isDestroyed) Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }
    private fun maybeOpenWorkbookPicker() {
        val name = pendingWorkbookName ?: return
        if (!activityResumed || savePickerOpen || pendingWorkbook == null || isFinishing || isDestroyed) return
        savePickerOpen = true
        runCatching {
            startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type=xlsxMime
                putExtra(Intent.EXTRA_TITLE,name)
            },saveWorkbookRequest)
        }.onFailure { finishExport("تعذّر فتح نافذة حفظ الملف.") }
    }
    private fun cancelBatch() {
        if(attendanceSave!=null){stopAttendanceSave(false);return}
        if (attendanceAccount != null || (exportBusy && attendanceRequest == exportGeneration && attendanceRequest >= 0)) {
            val current=exportGeneration++
            web.evaluateJavascript("if(window.__smartEmisAndroidExport?.id===$current) delete window.__smartEmisAndroidExport;",null)
            exportEvent("ATTENDANCE_CANCELLED")
            finishExport("أُلغي سحب الغياب.")
            return
        }
        if(startBatchAfterNavigation&&!collectingBatch){
            startBatchAfterNavigation=false
            exportEvent("cancel-opening")
            finishExport("أُلغي سحب دفتر العلامات.")
            return
        }
        if(!collectingBatch) return
        exportEvent("cancel")
        val current=exportGeneration
        exportGeneration++
        web.evaluateJavascript("if(window.__smartEmisAndroidExport?.id===$current) delete window.__smartEmisAndroidExport;",null)
        finishExport("أُلغي سحب دفتر العلامات.")
    }
    private fun onMarksPage() = isEmis(web.url) &&
        Uri.parse(web.url ?: "").path.orEmpty().trimEnd('/').equals(marksPath, ignoreCase = true)
    private fun asset(name: String) = assets.open(name).bufferedReader().use { it.readText() }
    private fun operationCurrent(request: Int, page: Int) =
        !isDestroyed && !isFinishing && request == exportGeneration && page == pageGeneration && (onMarksPage() || (request==attendanceRequest && isEmis(web.url) && Uri.parse(web.url).path?.trimEnd('/')==attendancePath))
    private fun markPageHint(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
        web.loadUrl(home.trimEnd('/') + marksPath)
    }
    private fun hasExportCheckpoint(): Boolean =
        teacherEmail?.let { email -> runCatching { exportCheckpoints.has(ExportCheckpointStore.account(email)) }.getOrDefault(false) } == true

    private fun askBatchExport() {
        if (!activeLicense || exportBusy) return
        if (pendingExports.exists()) { showPendingWorkbookChoices(); return }
        val resumable=hasExportCheckpoint()
        fun launch(clear: Boolean) {
            startCleanBatch=clear
            exportEvent("start")
            beginExportService()
            if (onMarksPage()) startAssessmentExport(true)
            else {
                startBatchAfterNavigation=true
                exportEvent("open-marks")
                showBatchProgress("جارٍ فتح صفحة العلامات…")
                web.loadUrl(home.trimEnd('/')+marksPath)
            }
        }
        AlertDialog.Builder(this)
            .setTitle("سحب دفتر العلامات")
            .setMessage(if(resumable)
                "فيه تقدّم محفوظ. استأنف بدل ما تعيد المواد المكتملة لنفس الحساب والمدرسة والسنة. الشاشة بتضل شغّالة خلال السحب داخل التطبيق."
                else "سيُسحب دفتر العلامات في ملف Excel واحد. الشاشة بتضل شغّالة خلال السحب داخل التطبيق. احفظ أي تعديلات يدوية في EMIS قبل البدء.")
            .setNegativeButton("إلغاء", null)
            .apply { if(resumable) setNeutralButton("ابدأ من جديد") { _,_ -> launch(true) } }
            .setPositiveButton(if(resumable)"استئناف السحب" else "ابدأ السحب") { _,_ -> launch(false) }
            .show()
    }
    private fun startAssessmentExport(batch: Boolean = false) {
        val email = teacherEmail ?: return
        if (!activeLicense || exportBusy || !isEmis(web.url)) return
        if (!onMarksPage()) {
            markPageHint("اختَر الصف والشعبة والمادة والتقييم، وبعد ظهور الجدول اضغط زر السحب.")
            return
        }
        if(pendingExports.exists()) { endExportService(); showPendingWorkbookChoices(); return }
        beginExportService()
        protectExportRenderer()
        val account=if(batch)ExportCheckpointStore.account(email) else null
        val resetCheckpoint=batch && startCleanBatch
        startCleanBatch=false
        val request = ++exportGeneration
        val page = pageGeneration
        exportBusy = true
        collectingBatch = batch
        if(batch) holdScreenForBatchExport(true)
        savingBatch = batch
        exportEmptyBooks = 0
        updateExportButton()
        if (batch) {
            exportEvent("license-check")
            showBatchProgress("جارٍ التحقق من الاشتراك…")
        }
        licenseExecutor.execute {
            val status = runCatching { LicenseClient.status(email) }.getOrDefault("error")
            val records=if(status=="active"&&account!=null) runCatching {
                if(resetCheckpoint)exportCheckpoints.clear(account)
                exportCheckpoints.read(account)
            }.getOrDefault(emptyList()) else emptyList()
            runOnUiThread {
                if (isFinishing || isDestroyed || request != exportGeneration || page != pageGeneration || !isEmis(web.url)) return@runOnUiThread
                if (status != "active") {
                    if(batch)exportEvent("license-not-active")
                    resetLicense("تعذّر التحقق")
                    finishExport("توقّف التصدير قبل إنشاء الملف.")
                    return@runOnUiThread
                }
                if(batch){
                    exportEvent("script-load")
                    showBatchProgress("جارٍ تجهيز قوائم EMIS…")
                }
                if(records.isEmpty()) evaluateAssessment(request,page,batch,account)
                else stageResumeRecords(request,page,account,records)
            }
        }
    }
    private fun stageResumeRecords(request: Int,page: Int,account: String?,records: List<String>) {
        var item=0
        fun next() {
            if(!operationCurrent(request,page))return
            if(item==records.size){evaluateAssessment(request,page,true,account);return}
            val row=JSONObject.quote(records[item++])
            web.evaluateJavascript("""
                (()=>{try {
                  const cache=window.__smartEmisResumeInput?.id===$request?window.__smartEmisResumeInput:
                    (window.__smartEmisResumeInput={id:$request,records:[]});
                  cache.records.push(JSON.parse($row));
                  return 1;
                }catch(_){return 0;}})()
            """.trimIndent()) { raw ->
                if(!operationCurrent(request,page))return@evaluateJavascript
                if(raw!="1"){
                    web.evaluateJavascript("delete window.__smartEmisResumeInput",null)
                    finishExport("تعذّرت قراءة تقدّم السحب المحفوظ. جرّب البدء من جديد.")
                } else next()
            }
        }
        exportEvent("resume-load",records.size)
        next()
    }
    private fun evaluateAssessment(request: Int, page: Int, batch: Boolean, account: String?) {
        val injected = runCatching {
            val template = assets.open("mark.xlsx").use { Base64.encodeToString(it.readBytes(), Base64.NO_WRAP) }
            asset("jszip.min.js") + "\n" + asset("android-excel.js") + "\n" + asset("marks-current.js") + "\n" +
            (if (batch) asset("marks-batch.js") + "\n" else "") +
            """
            (() => {
              const requested = $request;
              const recovery=window.__smartEmisResumeInput?.id===requested?window.__smartEmisResumeInput.records:[];
              delete window.__smartEmisResumeInput;
              const events=[];
              const trace=(code,done,total)=>{
                if(typeof code!=='string'||!/^[a-zA-Z0-9_:-]{1,48}$/.test(code))return;
                if(events.length>=64)events.shift();
                events.push({code,done:Number.isInteger(done)?done:null,total:Number.isInteger(total)?total:null});
              };
              window.__smartEmisAndroidExport = {id:requested,state:"working",events,stage:"script-ready"};
              const publish = (result) => {
                if(window.__smartEmisAndroidExport?.id===requested)
                  window.__smartEmisAndroidExport={id:requested,...result,events};
              };
              (async () => {
                try {
                  trace("script-ready");
                  const read=window.__smartEmisReadCurrentAssessment;
                  const col=window.SmartEmisExcel.assessmentColumn;
                  const cancelled=()=>window.__smartEmisAndroidExport?.id!==requested;
                  let data;
                  let checkpointSequence=0;
                  const checkpoint={
                    records:recovery,
                    save:record=>{
                      const run=window.__smartEmisAndroidExport;
                      if(cancelled())return Promise.resolve(false);
                      const content=JSON.stringify(record);
                      if(content.length>180000)return Promise.resolve(false);
                      return new Promise(resolve=>{
                        run.checkpoint={seq:++checkpointSequence,content};
                        run.checkpointComplete=resolve;
                      });
                    }
                  };
                  if($batch) data=await window.SmartEmisBatch.collectAll(col,cancelled,(done,total,books,title,overall)=>{
                    if(!cancelled()){
                      const run=window.__smartEmisAndroidExport;
                      run.done=done;run.total=total;run.books=books;run.title=title;
                      if(overall && Number.isFinite(overall.percent)){
                        run.percent=Math.min(96,Math.max(run.percent||0,Math.floor(overall.percent)));
                        run.sections=overall.sections;
                        run.assessments=overall.assessments;
                      }
                    }
                  },(code,done,total)=>{
                    if(!cancelled()){
                      trace(code,done,total);
                      const run=window.__smartEmisAndroidExport;
                      run.stage=code;
                      if(/^WAIT_(GRADES|SECTIONS|SUBJECTS|ASSESSMENTS)$/.test(code)){delete run.done;delete run.total;}

                    }
                  },checkpoint);
                  else {
                    const first=read(col);
                    if(first.error)throw Error(first.error);
                    await new Promise(resolve=>setTimeout(resolve,400));
                    data=read(col);
                    if(data.error||JSON.stringify(first)!==JSON.stringify(data))
                      throw Error("تغيّر جدول التقييم أثناء القراءة. انتظر استقراره وأعد المحاولة.");
                  }
                  if(cancelled())return;
                  trace("excel-build",data.books.length);
                  window.__smartEmisAndroidExport.stage="excel-build";
                  if($batch)window.__smartEmisAndroidExport.percent=97;
                  const template=Uint8Array.from(atob("$template"),c=>c.charCodeAt(0));
                  const output=await window.SmartEmisExcel.exportMasterWorkbook(data,template);
                  if(!$batch&&JSON.stringify(read(col))!==JSON.stringify(data))
                    throw Error("تغيّر التقييم أثناء إنشاء الملف. أعد المحاولة.");
                  trace("excel-ready");
                  publish({state:"ready",filename:output.filename,base64:output.base64,skipped:data.emptyBooks||0});
                } catch(e) {
                    trace("run-stopped");
                    const rowsBlocked=e?.code==='EXPORT_ROWS_UNAVAILABLE';
                    publish({state:"error",rowsBlocked,message:String(e.message||e).slice(0,220)});
                  }
              })();
              return 1;
            })();
            """.trimIndent()
        }.getOrElse { if(batch)exportEvent("asset-load-failed"); finishExport("تعذّر تحميل قالب Excel."); return }
        web.evaluateJavascript(injected) { started ->
            if(!operationCurrent(request,page))return@evaluateJavascript
            if(started!="1"){
                if(batch)exportEvent("script-start-failed")
                exportGeneration++
                finishExport("تعذّر بدء السحب. افتح سجل السحب من الأدوات.")
            }
        }
        val began=SystemClock.elapsedRealtime()
        var lastAdvance=began
        var lastProgress=""
        var overallPercent=0
        var wholeSections=0
        var wholeAssessments=0
        fun poll() {
            if (request != exportGeneration || page != pageGeneration || !isEmis(web.url) || isDestroyed) return
            if (exportServiceStarted && ExportForegroundService.timedOut) {
                if(batch)exportEvent("background-timeout")
                exportGeneration++
                web.evaluateJavascript("if(window.__smartEmisAndroidExport?.id===$request) delete window.__smartEmisAndroidExport;",null)
                finishExport("أوقف أندرويد عملية السحب في الخلفية. افتح التطبيق وأعد المحاولة.")
                return
            }
            // Read and delete the result atomically; no student records are stored in WebView storage.
            web.evaluateJavascript("""
                (()=>{const r=window.__smartEmisAndroidExport;
                  if(r?.id!==$request) return null;
                  const events=r.events?.splice(0)||[];
                  if(r.state==='working') return JSON.stringify({state:r.state,done:r.done,total:r.total,books:r.books,title:r.title,stage:r.stage,percent:r.percent,sections:r.sections,assessments:r.assessments,events,checkpoint:r.checkpoint});
                  if(r.state==='ready') return JSON.stringify({state:r.state,filename:r.filename,length:r.base64.length,skipped:r.skipped,events});
                  delete window.__smartEmisAndroidExport;
                  return JSON.stringify({...r,events});
                })()
            """.trimIndent()) { raw ->
                if (request != exportGeneration || page != pageGeneration || !isEmis(web.url) || isDestroyed) return@evaluateJavascript
                val data = runCatching { JSONObject(JSONTokener(raw).nextValue() as String) }.getOrNull()
                if(batch){
                    val events=data?.optJSONArray("events")
                    for(i in 0 until (events?.length()?:0)){
                        val e=events?.optJSONObject(i)?:continue
                        exportEvent(e.optString("code"),if(e.isNull("done"))null else e.optInt("done"),if(e.isNull("total"))null else e.optInt("total"))
                        lastAdvance=SystemClock.elapsedRealtime()
                    }
                }
                when (data?.optString("state")) {
                    "error" -> {
                        val message=if(data.optBoolean("rowsBlocked"))
                            "ما تأكّد تحميل جدول التقييم من EMIS بعد إعادة المحاولة."
                            else data.optString("message","تعذّر التصدير.")
                        val resume = batch && hasExportCheckpoint()
                        if(resume) exportEvent("EXPORT_CAN_RESUME")
                        finishExport(message + if(resume) "\nالمواد المكتملة محفوظة. اضغط «استئناف سحب الدفتر»." else "")
                    }
                    "ready" -> {
                        exportEmptyBooks=data.optInt("skipped")
                        val filename=data.optString("filename","دفتر العلامات.xlsx")
                        val name=if(batch) filename else "تقييم - $filename"
                        val length=data.optInt("length")
                        if(length in 1..outputB64Limit) {
                            if(batch)showBatchProgress("جارٍ نقل دفتر العلامات للحفظ…",99,100)
                            readWorkbookChunks(request,page,length,name,account)
                        }
                        else {
                            web.evaluateJavascript("delete window.__smartEmisAndroidExport",null)
                            finishExport("حجم ملف Excel أكبر من سعة التصدير.")
                        }
                    }
                    else -> {
                        val now=SystemClock.elapsedRealtime()
                        val cp=data?.optJSONObject("checkpoint")
                        if(cp!=null && account!=null) {
                            val seq=cp.optInt("seq")
                            val content=cp.optString("content")
                            licenseExecutor.execute {
                                val stored=runCatching { exportCheckpoints.write(account,content) }.isSuccess
                                runOnUiThread {
                                    if(!operationCurrent(request,page))return@runOnUiThread
                                    web.evaluateJavascript("""
                                        (()=>{const r=window.__smartEmisAndroidExport;
                                          if(r?.id===$request&&r.checkpoint?.seq===$seq){
                                            const resolve=r.checkpointComplete;
                                            delete r.checkpoint;delete r.checkpointComplete;
                                            resolve?.($stored);
                                          } return 1;})()
                                    """.trimIndent()) { _ -> nativeExportHandler.postDelayed({poll()},350) }
                                }
                            }
                            return@evaluateJavascript
                        }
                        if(batch && data!=null){
                            val total=data.optInt("total")
                            val done=data.optInt("done")
                            val books=data.optInt("books")
                            val title=data.optString("title").take(100)
                            overallPercent=maxOf(overallPercent,data.optInt("percent").coerceIn(0,97))
                            wholeSections=maxOf(wholeSections,data.optInt("sections").coerceIn(0,9999))
                            wholeAssessments=maxOf(wholeAssessments,data.optInt("assessments").coerceIn(0,99999))
                            val key="$title/$books/$done/$total/$overallPercent/$wholeSections/$wholeAssessments"
                            if(key!=lastProgress){lastProgress=key;lastAdvance=now}
                            val stage=when(data.optString("stage")){
                                "WAIT_GRADES","LIST_GRADES","CHOOSE_GRADE","WAIT_SECTIONS" -> "جارٍ تجهيز الصفوف والشُعب…"
                                "CHOOSE_SECTION","WAIT_SUBJECTS","CHOOSE_SUBJECT","WAIT_ASSESSMENTS" -> "جارٍ تجهيز المواد والتقييمات…"
                                "excel-build" -> "جارٍ تجهيز ملف Excel…"
                                else -> title.ifBlank { "جارٍ سحب دفتر العلامات…" }
                            }
                            val totals="$wholeSections شُعب مكتملة · $wholeAssessments تقييم تم فحصه"
                            showBatchProgress("$totals\n$stage",overallPercent,100)
                        }
                        nativeExportHandler.postDelayed({poll()},if(activityResumed)375 else 1000)
                    }
                }
            }
        }
        // Independent of WebView callbacks: Chromium may stop invoking callbacks while locked.
        fun watchdog(){
            if(!operationCurrent(request,page))return
            val now=SystemClock.elapsedRealtime()
            val visible=activityResumed && getSystemService(android.os.PowerManager::class.java).isInteractive
            val stall=now-maxOf(lastAdvance,lastExportResume)
            if(now-began>(if(batch)1800000L else 120000L) || (visible && stall>(if(batch)135000L else 35000L))){
                if(batch)exportEvent("timeout")
                exportGeneration++
                web.evaluateJavascript("if(window.__smartEmisAndroidExport?.id===$request) delete window.__smartEmisAndroidExport;",null)
                finishExport(if(batch) "توقّف السحب. افتح «سحب دفتر العلامات» للاستئناف إذا وُجد تقدّم محفوظ." else "تعذّر تجهيز الملف؛ أعد المحاولة.")
            }else if(collectingBatch || (exportBusy && pendingWorkbook==null)){
                nativeExportHandler.postDelayed({watchdog()},5000)
            }
        }
        nativeExportHandler.postDelayed({poll()},375)
        nativeExportHandler.postDelayed({watchdog()},5000)
    }

    private fun readWorkbookChunks(request: Int,page: Int,length: Int,name: String,checkpointAccount: String?) {
        val encoded=StringBuilder(length)
        fun next() {
            if(!operationCurrent(request,page))return
            val from=encoded.length
            if(from==length){
                web.evaluateJavascript("if(window.__smartEmisAndroidExport?.id===$request) delete window.__smartEmisAndroidExport;",null)
                val selected=attendanceFile
                if(request==attendanceRequest && selected!=null){
                    attendanceFile=null
                    previewAttendanceFile(selected,encoded.toString(),request,page)
                    return
                }
                val bytes=runCatching { Base64.decode(encoded.toString(),Base64.DEFAULT) }.getOrNull()
                if(bytes==null||bytes.size<4||bytes[0]!=80.toByte()||bytes[1]!=75.toByte()){
                    finishExport("ملف Excel غير صالح.")
                    return
                }
                collectingBatch=false
                val account=teacherEmail ?: run { finishExport("تعذّر التأكد من حساب الدفتر."); return }
                val workbook=PendingExportStore.Workbook(name,savingBatch,exportEmptyBooks,bytes)
                val app=applicationContext
                val leftBeforeStore=!activityResumed
                licenseExecutor.execute {
                    val stored=runCatching { pendingExports.save(workbook,account) }.isSuccess
                    if (stored) {
                        if(checkpointAccount!=null) runCatching { exportCheckpoints.clear(checkpointAccount) }
                        ExportForegroundService.notifyReady(app)
                    }
                    runOnUiThread {
                        if(isDestroyed || isFinishing || request!=exportGeneration) return@runOnUiThread
                        endExportService()
                        holdScreenForBatchExport(false)
                        if(!stored) { finishExport("تعذّر تجهيز ملف Excel للحفظ."); return@runOnUiThread }
                        if(workbook.isBatch) exportEvent("ready")
                        if(leftBeforeStore || !activityResumed) {
                            finishExport(if(activityResumed) "ملف Excel جاهز للحفظ." else null)
                            return@runOnUiThread
                        }
                        pendingWorkbook=bytes
                        pendingWorkbookName=name
                        if(savingBatch)showBatchProgress("دفتر العلامات جاهز للحفظ · 100%",100,100)
                        else if (::batchStatusRow.isInitialized) batchStatusRow.visibility=View.GONE
                        maybeOpenWorkbookPicker()
                    }
                }
                return
            }
            val end=minOf(from+32768,length)
            web.evaluateJavascript("""
                 (()=>{const r=window.__smartEmisAndroidExport;
                   return r?.id===$request&&r.state==='ready'&&r.base64.length===$length?r.base64.slice($from,$end):null;})()
            """.trimIndent()){raw->
                if(!operationCurrent(request,page))return@evaluateJavascript
                val part=runCatching { JSONTokener(raw).nextValue() as String }.getOrNull()
                if(part==null||part.length!=end-from){
                    web.evaluateJavascript("if(window.__smartEmisAndroidExport?.id===$request) delete window.__smartEmisAndroidExport;",null)
                    finishExport("تعذّر نقل ملف Excel إلى الهاتف.")
                }else{
                    encoded.append(part)
                    next()
                }
            }
        }
        next()
    }
    @Deprecated("Android document picker callback")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode,resultCode,data)
        if(requestCode == 413){
            val account=filePickerAccount
            filePickerAccount=null
            updateExportButton()
            val uri=data?.data
            if(resultCode!=RESULT_OK || uri?.scheme!="content" || !activeLicense || account==null || teacherEmail!=account || exportBusy || reloading || pendingExports.exists())return
            inspectAttendanceFile(uri,account)
            return
        }
        if(requestCode == openWorkbookRequest) {
            val session = pickingImport ?: return
            pickingImport = null
            if (!operationCurrent(session.first, session.second)) return
            val uri = data?.data
            if (resultCode != RESULT_OK || uri == null) finishExport()
            else readImportFile(uri, session.first, session.second)
            return
        }
        if(requestCode != saveWorkbookRequest) return
        savePickerOpen=false
        pendingWorkbookName=null
        val bytes=pendingWorkbook
        val isAttendance=attendanceRequest>=0 && attendanceRequest==exportGeneration
        val output=data?.data
        if(resultCode != RESULT_OK || output==null || bytes==null) { if(savingBatch)exportEvent("save-cancelled"); finishExport(); return }
        pendingWorkbook=null
        val all = savingBatch
        val empty = exportEmptyBooks
        licenseExecutor.execute {
            val ok=runCatching { contentResolver.openOutputStream(output,"w")?.use { it.write(bytes) } != null }.getOrDefault(false)
            if(ok){
                pendingExports.delete()
                ExportForegroundService.clearReady(applicationContext)
            }
            runOnUiThread { if(all)exportEvent(if(ok)"saved" else "save-failed"); finishExport(if(ok) (if(isAttendance) "تم حفظ دفتر غياب الفصل." else if(all) "تم حفظ دفتر العلامات."+if(empty>0) " مواد بدون بيانات: $empty." else "" else "تم حفظ تقييم واحد بصيغة Excel.") else "تعذّر حفظ الملف.") }
        }
    }
    private fun chooseWorkbook() {
        if (!activeLicense || exportBusy || !isEmis(web.url)) return
        if (!onMarksPage()) {
            importNavigating = true
            markPageHint("جارٍ فتح صفحة العلامات لاختيار دفتر Excel…")
            return
        }
        wholeImport = true
        exportBusy = true
        updateExportButton()
        pickingImport = (++exportGeneration) to pageGeneration
        exportEvent("IMPORT_PICKER_OPEN")
        runCatching {
            startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
                putExtra(Intent.EXTRA_MIME_TYPES, arrayOf(xlsxMime, "application/octet-stream"))
            }, openWorkbookRequest)
        }.onFailure { finishExport("تعذّر فتح ملفات الهاتف.") }
    }

    private fun readImportFile(uri: Uri, request: Int, page: Int) {
        val email = teacherEmail ?: run { finishExport("تعذّر التحقق من الاشتراك."); return }
        exportEvent("IMPORT_FILE_OPEN")
        showImport("جارٍ فتح ملف Excel…")
        licenseExecutor.execute {
            val stage = runCatching {
                if (LicenseClient.status(email) != "active") error("تعذّر تأكيد الاشتراك. حدّث الصفحة وحاول مرة ثانية.")
                require(uri.scheme == "content") { "اختَر ملف Excel من ملفات الهاتف." }
                val bytes = contentResolver.openInputStream(uri)?.use { input ->
                    val out=ByteArrayOutputStream()
                    val buffer=ByteArray(8192)
                    while(true) {
                        val n=input.read(buffer)
                        if(n<0) break
                        if(out.size()+n>importLimitBytes) error("حجم ملف Excel أكبر من الحد المسموح (8 ميغابايت).")
                        out.write(buffer,0,n)
                    }
                    out.toByteArray()
                } ?: error("تعذّرت قراءة الملف.")
                require(bytes.size>=4 && bytes[0]==80.toByte() && bytes[1]==75.toByte() &&
                        bytes[2]==3.toByte() && bytes[3]==4.toByte()) { "اختَر ملف Smart EMIS بصيغة XLSX." }
                Base64.encodeToString(bytes, Base64.NO_WRAP)
            }
            runOnUiThread {
                if (!operationCurrent(request,page)) return@runOnUiThread
                stage.fold({
                    importLicenseVerifiedAt = SystemClock.elapsedRealtime()
                    prepareImport(it,request,page)
                }, { e ->
                    exportEvent("IMPORT_FILE_FAILED")
                    val text=e.message.orEmpty()
                    finishExport(if(text.firstOrNull() in 'ء'..'ي') text else "تعذّرت قراءة ملف Excel.")
                })
            }
        }
    }

    private fun cancelImport(request: Int, page: Int, message: String? = null) {
        if (!operationCurrent(request,page)) return
        web.evaluateJavascript("if(window.__smartEmisImportSession?.id===$request) delete window.__smartEmisImportSession;",null)
        exportGeneration++
        finishExport(message)
    }

    private fun prepareImport(base64: String, request: Int, page: Int) {
        showImport("جارٍ فحص ملف Excel…")
        val init=runCatching {
            listOf("jszip.min.js","android-excel.js","marks-current.js","marks-import.js","marks-batch.js").joinToString("\n"){asset(it)} +
                 "\n;window.__smartEmisImportSession={id:$request,parts:[],state:'loading',events:[]}; true;"
        }.getOrElse { cancelImport(request,page,"تعذّر بدء قراءة ملف Excel."); return }
        fun feed(offset: Int) {
            if (!operationCurrent(request,page)) return
            if (offset >= base64.length) {
                web.evaluateJavascript("""
                    (()=>{const tx=window.__smartEmisImportSession;if(!tx||tx.id!==$request)return false;
                        (async()=>{ try {
                            const encoded=tx.parts.join(''); delete tx.parts;
                            const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
                            const stop=()=>window.__smartEmisImportSession!==tx;
                            const trace=(code,done,total)=>{
                              if(stop()||typeof code!=='string'||!/^[a-zA-Z0-9_:-]{1,48}$/.test(code))return;
                              if(tx.events.length>=50)tx.events.shift();
                              tx.events.push({code,done:Number.isInteger(done)?done:null,total:Number.isInteger(total)?total:null});
                            };
                            const column=window.SmartEmisExcel.assessmentColumn;
                            const staged=await window.SmartEmisImport.prepareAll(bytes,column,stop,undefined,trace);
                            if(stop())return;
                            if(!Number.isInteger(staged.count)||staged.count<1)throw Error("لا توجد علامات صالحة للتعبئة.");
                            tx.count=staged.count;tx.plan=staged;tx.assessments=staged.assessments;
                            tx.summary=String(staged.summary||"").slice(0,500);tx.state='ready';
                        } catch(e) {if(window.__smartEmisImportSession===tx){tx.state='error';tx.error=String(e.message||e).slice(0,220);delete tx.parts;} }})();
                        return true; })()
                """.trimIndent()) { ok ->
                    if (!operationCurrent(request,page)) return@evaluateJavascript
                    if(ok=="true") {
                        importCommand = true
                        pollImport(request,page,0)
                    } else cancelImport(request,page,"توقّف فتح الملف.")
                }
                return
            }
            val end=minOf(offset+32768,base64.length)
            val chunk=base64.substring(offset,end)
            web.evaluateJavascript("""
                (()=>{const tx=window.__smartEmisImportSession;
                     if(tx?.id!==$request||tx.state!=='loading')return false;
                     tx.parts.push("$chunk");return true;})()
            """.trimIndent()) { ok ->
                if (!operationCurrent(request,page)) return@evaluateJavascript
                if(ok=="true") feed(end) else cancelImport(request,page,"توقّف فتح الملف.")
            }
        }
        web.evaluateJavascript(init) { ok ->
            if (!operationCurrent(request,page)) return@evaluateJavascript
            if(ok=="true") feed(0) else cancelImport(request,page,"تعذّر تحميل أداة الاستيراد.")
        }
    }

    private fun importEvents(data: JSONObject?) {
        val events=data?.optJSONArray("events") ?: return
        for (i in 0 until events.length()) {
            val event=events.optJSONObject(i) ?: continue
            val code=event.optString("code")
            if(code.matches(Regex("[a-zA-Z0-9_:-]{1,40}"))) {
                exportEvent(if(code.startsWith("IMPORT_"))code else "IMPORT_$code",
                    if(event.isNull("done"))null else event.optInt("done"),
                    if(event.isNull("total"))null else event.optInt("total"))
            }
        }
    }

    private fun pollImport(request: Int, page: Int, attempt: Int) {
        if (!operationCurrent(request,page)) return
        web.evaluateJavascript("""
           (()=>{const tx=window.__smartEmisImportSession;
               if(tx?.id!==$request)return null;
               return JSON.stringify({state:tx.state,summary:tx.summary,count:tx.count,error:tx.error,assessments:tx.assessments,
                    events:tx.events.splice(0)});})()
        """.trimIndent()) { raw ->
            if (!operationCurrent(request,page)) return@evaluateJavascript
            val result=runCatching { JSONObject(JSONTokener(raw).nextValue() as String) }.getOrNull()
            importEvents(result)
            when(result?.optString("state")) {
                "error" -> {
                    exportEvent("IMPORT_PREFLIGHT_FAILED")
                    cancelImport(request,page,result.optString("error","تعذّرت قراءة الملف."))
                }
                "ready" -> reviewWholeImport(request,page,result)
                else -> if(attempt < 220) nativeExportHandler.postDelayed({pollImport(request,page,attempt+1)},350)
                    else cancelImport(request,page,"انتهت مهلة قراءة الملف.")
            }
        }
    }

    private fun buildImportRow() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        layoutDirection = View.LAYOUT_DIRECTION_RTL
        setPadding(dp(12), dp(4), dp(12), dp(7))
        setBackgroundColor(Color.rgb(237,248,245))
        visibility = View.GONE

        val header = LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        importLabel = TextView(this@MainActivity).apply {
            textSize = 13f
            setTextColor(ink)
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        }
        header.addView(importLabel, LinearLayout.LayoutParams(0,-2,1f))
        importStop = Button(this@MainActivity).apply {
            text = "إيقاف"; textSize = 12f
            setOnClickListener { askCancelWholeImport() }
        }
        header.addView(importStop)
        addView(header,LinearLayout.LayoutParams(-1,-2))
        importProgress = ProgressBar(this@MainActivity,null,android.R.attr.progressBarStyleHorizontal).apply {
            progressTintList=ColorStateList.valueOf(Color.rgb(28,126,112))
            indeterminateTintList=progressTintList
            progressBackgroundTintList=ColorStateList.valueOf(Color.rgb(207,228,220))
            importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        addView(importProgress,LinearLayout.LayoutParams(-1,dp(5)))
    }

    private fun showImport(label: String, done: Int=importProcessedCount, total: Int=importPlanCount, running: Boolean=true) {
        importRow.visibility = View.VISIBLE
        importStop.visibility = if(running) View.VISIBLE else View.GONE
        val hasTotal = total > 0
        val completed = if(hasTotal) done.coerceIn(0,total) else 0
        importProgress.isIndeterminate = !hasTotal
        if(hasTotal){
            importProgress.max=total
            importProgress.progress=completed
        }
        val count = if(hasTotal) "\nالتقييمات المعالَجة: $completed من $total" else ""
        val text = label+count
        if(importLabel.text.toString()!=text) importLabel.text=text
    }

    private fun showImportCompletion(total: Int) {
        showImport("اكتملت معالجة دفتر العلامات.",total,total,running=false)
        val completedGeneration=exportGeneration
        nativeExportHandler.postDelayed({
            if(!isDestroyed && !exportBusy && completedGeneration==exportGeneration)
                importRow.visibility=View.GONE
        },2500)
    }

    private fun askCancelWholeImport() {
        if (!wholeImport || !exportBusy) return
        val request = exportGeneration
        val page = pageGeneration
        if(!importApproved) {
            exportEvent("IMPORT_CANCELLED")
            cancelImport(request,page,"أُلغي فتح الدفتر.")
            return
        }
        // Stop dispatching immediately. A save already sent to EMIS cannot be reversed here.
        exportEvent("IMPORT_CANCELLED",importProcessedCount,importPlanCount)
        saveImportReport("أوقفتَ رفع الدفتر. أي حفظ سبق إرساله إلى EMIS لا يُلغى.")
        cancelImport(request,page,"توقّف الرفع. راجع سجل السحب والرفع.")
    }

    private fun reviewWholeImport(request: Int, page: Int, result: JSONObject) {
        importCommand = false
        importPlanCount = result.optInt("assessments")
        if (importPlanCount < 1 || result.optInt("count") < 1) {
            cancelImport(request, page, "ما في علامات للتعبئة في هذا الدفتر.")
            return
        }
        showImport("اكتمل فحص ملف Excel.")
        val markCells=result.optInt("count")
        val summary="يتضمّن الملف $markCells خانة علامات ضمن $importPlanCount تقييمًا."
        val warning="عند الضغط على «ابدأ الحفظ»، سيحفظ التطبيق التقييمات تلقائيًا في نظام EMIS. " +
            "ستحلّ العلامات المطابقة في ملف Excel محلّ العلامات الموجودة، ولن تُحذف أي علامة بسبب ترك خانتها فارغة."
        AlertDialog.Builder(this)
            .setTitle("حفظ العلامات في EMIS")
            .setMessage(summary+"\n\n"+warning)
            .setPositiveButton("ابدأ الحفظ") { _, _ ->
                if(!operationCurrent(request,page) || !activityResumed) return@setPositiveButton
                importApproved = true
                holdScreenForImport(true)
                importStartedAt = SystemClock.elapsedRealtime()
                watchUploadLifetime(request,page)
                exportEvent("IMPORT_START",0,importPlanCount)
                protectExportRenderer()
                beginExportService(upload=true)
                runWholeImportStep(request,page)
            }
            .setNegativeButton("إلغاء") { _, _ -> cancelImport(request,page) }
            .setOnCancelListener { cancelImport(request,page) }
            .show()
    }

    private fun watchUploadLifetime(request:Int,page:Int) {
        nativeExportHandler.postDelayed({
            if(operationCurrent(request,page) && importApproved) {
                if(SystemClock.elapsedRealtime()-importStartedAt >= 30*60*1000L ||
                    (exportServiceStarted && ExportForegroundService.timedOut)) {
                    haltImport(request,page,"انتهت مهلة رفع الدفتر.",importCommand)
                } else watchUploadLifetime(request,page)
            }
        },1500)
    }

    private fun runWholeImportStep(request: Int,page: Int) {
        if (!operationCurrent(request,page)||!wholeImport||!exportBusy||!importApproved||importCommand) return
        if (SystemClock.elapsedRealtime()-importStartedAt > 30*60*1000L ||
            (exportServiceStarted && ExportForegroundService.timedOut)) {
            haltImport(request,page,"انتهت مهلة رفع الدفتر.",false)
            return
        }
        if (!activityResumed && !exportServiceStarted) {
            showImport("توقّف الرفع مؤقتًا. بكمل لما ترجع للتطبيق.")
            return
        }
        val email = teacherEmail ?: run { haltImport(request,page,"تعذّر تأكيد حساب EMIS.",false); return }
        importCommand = true
        showImport("جارٍ رفع التقييم ${importProcessedCount+1} من $importPlanCount…")
        val verifiedAt = importLicenseVerifiedAt
        val cached = activeLicense && verifiedAt > 0 && SystemClock.elapsedRealtime()-verifiedAt < 120_000L
        licenseExecutor.execute {
            val active = cached || runCatching { LicenseClient.status(email) == "active" }.getOrDefault(false)
            runOnUiThread {
                if (!operationCurrent(request,page) || teacherEmail != email || !importApproved) return@runOnUiThread
                if (!cached) importLicenseVerifiedAt = if (active) SystemClock.elapsedRealtime() else 0L
                if (!active) { haltImport(request,page,"تعذّر تأكيد الاشتراك قبل التقييم التالي.",false); return@runOnUiThread }
                if (!activityResumed && !exportServiceStarted) {
                    importCommand=false
                    showImport("توقّف الرفع مؤقتًا. بكمل لما ترجع للتطبيق.")
                    return@runOnUiThread
                }
                web.evaluateJavascript("""
                    (()=>{const tx=window.__smartEmisImportSession;
                        if(tx?.id!==$request||tx.state!=='ready'||!tx.plan)return false;
                        tx.state='step'; delete tx.step;
                        (async()=>{try {
                            const result=await tx.plan.stageNext();
                            if(window.__smartEmisImportSession===tx){ tx.step=result; tx.state='step-ready'; }
                        } catch(e){if(window.__smartEmisImportSession===tx){
                            tx.step={error:String(e.message||e).slice(0,240)};
                            tx.state='step-ready';
                        }}})();
                        return true;
                    })()
                """.trimIndent()) { started ->
                    if (!operationCurrent(request,page)) return@evaluateJavascript
                    if (started == "true") pollWholeImportStep(request,page,0)
                    else haltImport(request,page,"توقّفت جلسة الرفع قبل التقييم التالي.",false)
                }
            }
        }
    }

    private fun haltImport(request: Int,page: Int,reason: String,uncertain: Boolean,partial: JSONObject?=null) {
        exportEvent(if(uncertain) "IMPORT_SAVE_UNCONFIRMED" else "IMPORT_STOPPED",importProcessedCount,importPlanCount)
        val current = partial?.optString("context")?.take(125).orEmpty()
        val detail = reason.take(250) + (if(current.isNotBlank()) "\nالتقييم: $current" else "") +
            (if(uncertain) "\nراجع التقييم الحالي في EMIS؛ ربما وصل طلب حفظه. التطبيق ما أعاد الإرسال وما رفع التقييمات التالية." else "")
        saveImportReport(detail,partial)
        cancelImport(request,page,"توقّف الرفع. راجع الأدوات ← سجل السحب والرفع.")
        if(activityResumed) showWorkLog()
    }

    private fun pollWholeImportStep(request: Int, page: Int, attempt: Int) {
        if (!operationCurrent(request,page)) return
        web.evaluateJavascript("""
            (()=>{const tx=window.__smartEmisImportSession;
                if(tx?.id!==$request||!tx.events)return null;
                const events=tx.events.splice(0);
                if(tx.state!=='step-ready')return JSON.stringify({events});
                const result=tx.step; delete tx.step; tx.state='ready';
                return JSON.stringify({result,events});
            })()
        """.trimIndent()) { raw ->
            if (!operationCurrent(request,page)) return@evaluateJavascript
            val envelope=runCatching { JSONObject(JSONTokener(raw).nextValue() as String) }.getOrNull()
            importEvents(envelope)
            val result=envelope?.optJSONObject("result")
            if (result == null) {
                if (attempt < 420) nativeExportHandler.postDelayed({pollWholeImportStep(request,page,attempt+1)},500)
                else haltImport(request,page,"انتهت مهلة التحقق من التقييم الحالي.",true)
                return@evaluateJavascript
            }
            importCommand = false
            if (result.has("error")) {
                val submitted = result.optBoolean("submitted")
                // The web controller marks only failed table opens before any edit/click as retryable.
                if(result.optBoolean("retry") && !submitted && !result.optBoolean("fatal") &&
                    result.optInt("done",-1)==importProcessedCount && importReadRetries<1) {
                    importReadRetries++
                    exportEvent("IMPORT_PRE_SAVE_RETRY",importProcessedCount+1,importPlanCount)
                    showImport("جارٍ إعادة فتح نفس التقييم قبل الحفظ…")
                    nativeExportHandler.postDelayed({runWholeImportStep(request,page)},650)
                }else haltImport(request,page,result.optString("error"),submitted,result)
                return@evaluateJavascript
            }
            val complete = result.optBoolean("complete")
            val processed = result.optInt("done",-1)
            val alreadySaved = result.optBoolean("alreadySaved")
            val skippedStep = result.optBoolean("skippedStep")
            val autoVerified = result.optBoolean("autoVerified") && result.optBoolean("verified")
            val verified = result.optInt("verifiedCount",-1)
            val outcomeCount=listOf(alreadySaved,skippedStep,autoVerified).count{it}
            if(outcomeCount!=1 || processed!=importProcessedCount+1 || processed>importPlanCount ||
                verified != importVerifiedCount+(if(skippedStep)0 else 1) ||
                result.optInt("total")!=importPlanCount || complete!=(processed==importPlanCount)) {
                haltImport(request,page,"رجعت نتيجة غير مؤكدة من التقييم الحالي.",true,result)
                return@evaluateJavascript
            }
            importProcessedCount=processed
            importReadRetries=0
            importVerifiedCount=verified
            importLastResult=result
            exportEvent(if(skippedStep) "IMPORT_SKIPPED" else if(alreadySaved) "IMPORT_ALREADY_SAVED" else "IMPORT_VERIFIED",processed,importPlanCount)
            if(complete) {
                exportEvent("IMPORT_COMPLETE",verified,importPlanCount)
                saveImportReport("انتهى رفع الدفتر.",result)
                val total=importPlanCount
                cancelImport(request,page,"انتهى رفع الدفتر. التفاصيل في سجل السحب والرفع.")
                if(activityResumed) {
                    showImportCompletion(total)
                    showWorkLog()
                }
            } else {
                showImport("جارٍ الانتقال إلى التقييم التالي…")
                nativeExportHandler.postDelayed({runWholeImportStep(request,page)},200)
            }
        }
    }

    private fun saveImportReport(status:String,result:JSONObject?=importLastResult) {
        val report=buildString {
            append(status).append("\nتقييمات تحقّق التطبيق من علاماتها: ").append(importVerifiedCount).append(" من ").append(importPlanCount).append(".")
            val skipped=result?.optInt("skipped") ?: 0
            val skippedMarks=result?.optInt("skippedMarks") ?: 0
            if(skipped>0)append("\nتقييمات تم تجاوزها بالكامل: ").append(skipped).append(".")
            if(skippedMarks>0)append("\nخانات علامات متجاوزة: ").append(skippedMarks).append(" (قد يتكرر الطالب بين التقييمات).")
            val rows=result?.optJSONArray("report")
            for(i in 0 until minOf(rows?.length() ?: 0,80)){
                val row=rows?.optJSONObject(i) ?: continue
                append("\n\n").append(row.optString("context").take(135)).append(": ").append(row.optString("reason").take(120))
                val count=row.optInt("count")
                if(count>0)append(" (").append(count).append(")")
            }
            if((rows?.length() ?: 0)>80||(result?.optInt("reportOmitted") ?: 0)>0)append("\n\nالعدد بالأعلى يشمل جميع الحالات، حتى لو اختُصرت التفاصيل.")
        }.take(9000)
        reportKey()?.let { diagnosticPrefs.edit().putString(it,report).apply() }
        refreshWorkLog()
    }

    private val licenseExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()
    private var licenseGeneration = 0
    private fun resetLicense(message: String = "غير متحقق", keepAttendanceOpening: Boolean = false) {
        licenseGeneration++
        exportGeneration++
        teacherEmail = null
        refreshWorkLog()
        activeLicense = false
        finishExport(keepAttendanceOpening = keepAttendanceOpening)
        showLicense(message)
    }
    private fun checkLicense(email: String, page: Int) {
        val requestId = ++licenseGeneration
        showLicense("جارٍ التحقق…")
        licenseExecutor.execute {
            val status = runCatching { LicenseClient.status(email) }.getOrDefault("error")
            runOnUiThread {
                if (isFinishing || isDestroyed || page != pageGeneration || requestId != licenseGeneration || !isEmis(web.url)) return@runOnUiThread
                teacherEmail = email
                refreshWorkLog()
                activeLicense = status == "active"
                updateExportButton()
                showLicense(when (status) {
                    "active" -> "الاشتراك فعّال ✓"
                    "pending" -> "قيد المراجعة"
                    "scheduled" -> "اشتراك مجدول"
                    "expired" -> "الاشتراك منتهٍ"
                    "unlicensed" -> "بدون اشتراك"
                    else -> "تعذّر التحقق"
                }, activeLicense)
                attendanceSave?.let { run ->
                    if(activeLicense && run.account==email && onAttendancePage(web.url))runSavePage(run) else stopAttendanceSave(false)
                    return@runOnUiThread
                }
                val expected=attendanceAccount
                if(expected!=null){
                    attendanceAccount=null
                    updateExportButton()
                    if(activeLicense && expected==email && onAttendancePage(web.url)) startAttendance()
                    else { exportEvent("ATTENDANCE_ACCOUNT_UNVERIFIED"); finishExport("تعذّر التحقق من حساب سحب الغياب.") }
                }
                if(importNavigating && onMarksPage()) {
                    importNavigating = false
                    if (activeLicense && activityResumed) chooseWorkbook()
                    else Toast.makeText(this, "افتح أدوات رفع العلامات بعد التحقق من الاشتراك.", Toast.LENGTH_LONG).show()
                }
                if(startBatchAfterNavigation&&onMarksPage()){
                    startBatchAfterNavigation=false
                    if(activeLicense)startAssessmentExport(true)
                    else {exportEvent("license-not-active");finishExport("تعذّر تأكيد الاشتراك قبل سحب الدفتر.")}
                }
            }
        }
    }
    private data class AttendanceSave(
        val account:String,val groups:List<JSONObject>,var index:Int=0,
        var phase:String="OPEN",var serial:Int=0
    )
    private var attendanceSave:AttendanceSave?=null
    private val pendingAttendanceKey="pending_attendance_form_v1"

    private fun stopAttendanceSave(success:Boolean){
        val run=attendanceSave ?: return
        attendanceSave=null
        web.evaluateJavascript("delete window.__smartEmisAndroidExport",null)
        exportEvent(if(success)"ATTENDANCE_UPLOAD_VERIFIED" else "ATTENDANCE_UPLOAD_STOPPED",run.index,run.groups.size)
        finishExport(if(success)"تم حفظ الغياب والتحقق منه بعد إعادة فتح السجل." else "توقف رفع الغياب. راجع آخر يوم في EMIS قبل محاولة أخرى.")
    }
    private fun openSavePage(run:AttendanceSave, verify:Boolean){
        if(attendanceSave!==run)return
        run.phase=if(verify)"OPEN_VERIFY" else "OPEN"
        val serial=++run.serial
        showBatchProgress("جارٍ فتح سجل الغياب للتحقق",run.index,run.groups.size)
        web.loadUrl(home.trimEnd('/')+attendancePath)
        nativeExportHandler.postDelayed({
            if(attendanceSave===run && run.serial==serial)stopAttendanceSave(false)
        },45000)
    }
    private fun runSavePage(run:AttendanceSave){
        if(attendanceSave!==run || !onAttendancePage(web.url) || !activeLicense || teacherEmail!=run.account ||
            !activityResumed){stopAttendanceSave(false);return}
        val verify=run.phase=="OPEN_VERIFY"
        if(!verify && run.phase!="OPEN")return
        val job=run.groups[run.index]
        job.put("verify",verify)
        val ticket=ExportCheckpointStore.account(run.account+"|"+job.getString("binding")+"|"+job.getString("date")+"|"+job.getJSONArray("rows").toString())
        if(!verify){
            if(diagnosticPrefs.contains(pendingAttendanceKey) || !diagnosticPrefs.edit().putString(pendingAttendanceKey,ticket).putString("attendance_verify_job",job.toString()).putString("attendance_verify_account",ExportCheckpointStore.account(run.account)).commit()){stopAttendanceSave(false);return}
        }else if(diagnosticPrefs.getString(pendingAttendanceKey,null)!=ticket){stopAttendanceSave(false);return}
        run.phase=if(verify)"VERIFYING" else "SUBMITTING"
        val serial=++run.serial
        val scripts=listOf("attendance-workbook.js","attendance-months.js","attendance-save.js","attendance-live.js").joinToString("\n"){asset(it)}
        val accountHash=ExportCheckpointStore.account(run.account)
        val js="(function(){\n"+scripts+"\nconst tx={job:"+job.toString()+",accountHash:'$accountHash',state:'running'};window.__smartEmisAndroidExport=tx;pullLiveAttendance(tx,null).catch(()=>tx.state=tx.mutationStarted?'error':'beforeMutationError');return true;})()"
        val started=SystemClock.elapsedRealtime()
        fun poll(){
            if(attendanceSave!==run || run.serial!=serial)return
            web.evaluateJavascript("window.__smartEmisAndroidExport?.state"){raw->
                if(attendanceSave!==run || run.serial!=serial)return@evaluateJavascript
                when{
                    verify && raw=="\"verified\"" -> {
                        if(!diagnosticPrefs.edit().remove(pendingAttendanceKey).remove("attendance_verify_job").remove("attendance_verify_account").commit()){stopAttendanceSave(false);return@evaluateJavascript}
                        run.index++
                        exportEvent("ATTENDANCE_DAY_VERIFIED",run.index,run.groups.size)
                        if(run.index==run.groups.size)stopAttendanceSave(true) else openSavePage(run,false)
                    }
                    !verify && raw=="\"beforeMutationError\"" -> {
                        if(diagnosticPrefs.getString(pendingAttendanceKey,null)==ticket)
                            diagnosticPrefs.edit().remove(pendingAttendanceKey).remove("attendance_verify_job").remove("attendance_verify_account").commit()
                        stopAttendanceSave(false)
                    }
                    !verify && raw=="\"clicked\"" -> nativeExportHandler.postDelayed({if(attendanceSave===run && run.serial==serial)openSavePage(run,true)},2000)
                    raw=="\"running\"" && SystemClock.elapsedRealtime()-started<45000 -> nativeExportHandler.postDelayed({poll()},300)
                    else -> stopAttendanceSave(false)
                }
            }
        }
        web.evaluateJavascript(js){poll()}
    }
    private fun approveAttendance(plan:JSONObject,account:String){
        if(account!=teacherEmail || !activeLicense || !onAttendancePage(web.url) || attendanceSave!=null || exportBusy)return
        val changes=plan.optJSONArray("changes") ?: return
        if(changes.length()==0)return
        if(diagnosticPrefs.contains(pendingAttendanceKey)){
            Toast.makeText(this,"هناك حفظ سابق غير مؤكد. راجع السجل في EMIS؛ لن يُعاد الإرسال.",Toast.LENGTH_LONG).show()
            return
        }
        val groups=linkedMapOf<String,JSONObject>()
        for(i in 0 until changes.length()){
            val row=changes.getJSONObject(i)
            val date=row.getString("date")
            val key=listOf(date,row.getString("grade"),row.getString("section"),row.getString("academicYear"),row.getString("period")).toString()
            val group=groups.getOrPut(key){JSONObject().apply {
                for(field in listOf("date","grade","section","academicYear","period"))put(field,row.getString(field))
                put("binding",plan.getString("binding"));put("rows",org.json.JSONArray())
            }}
            group.getJSONArray("rows").put(row)
        }
        val run=AttendanceSave(account,groups.values.sortedBy{it.getString("date")})
        attendanceSave=run
        updateExportButton()
        openSavePage(run,false)
    }

    private fun inspectAttendanceFile(uri:Uri,account:String){
        val page=pageGeneration
        exportBusy=true
        updateExportButton()
        licenseExecutor.execute {
            val encoded=runCatching {
                requireNotNull(contentResolver.openInputStream(uri)).use { input ->
                    val out=ByteArrayOutputStream()
                    val buffer=ByteArray(16384)
                    while(true){
                        val n=input.read(buffer)
                        if(n<0)break
                        require(out.size()+n<=importLimitBytes)
                        out.write(buffer,0,n)
                    }
                    Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP)
                }
            }.getOrNull()
            runOnUiThread {
                if(isDestroyed || isFinishing || page!=pageGeneration || teacherEmail!=account)return@runOnUiThread
                if(encoded==null){finishExport("تعذرت قراءة ملف الغياب.");return@runOnUiThread}

                val local=WebView(this)
                local.settings.apply { javaScriptEnabled=true;blockNetworkLoads=true;allowFileAccess=false;allowContentAccess=false }
                val scripts=asset("jszip.min.js")+"\n"+asset("attendance-workbook.js")
                val html="<meta charset=utf-8><meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; script-src 'unsafe-inline'\"><script>"+scripts+"\nAttendanceWorkbook.preview(Uint8Array.from(atob('$encoded'),c=>c.charCodeAt(0)),[],null,true).then(m=>window.result={m}).catch(e=>window.result={error:['NOT_XLSX','ZIP','CELL','UNBOUND','MIXED'].includes(e.message)?e.message:'STRUCTURE',sheet:e.sheet,ref:e.ref});</script>"
                local.loadDataWithBaseURL("https://smartemis-local.invalid/",html,"text/html","UTF-8",null)
                val started=SystemClock.elapsedRealtime()
                fun poll(){
                    if(isDestroyed || isFinishing || page!=pageGeneration || teacherEmail!=account){local.destroy();return}
                    local.evaluateJavascript("window.result || null"){raw->
                        if(page!=pageGeneration || isDestroyed || isFinishing){local.destroy();return@evaluateJavascript}
                        val result=runCatching{JSONObject(raw)}.getOrNull()
                        if(result==null && SystemClock.elapsedRealtime()-started<30000){
                            nativeExportHandler.postDelayed({poll()},150);return@evaluateJavascript
                        }
                        local.destroy()
                        val meta=result?.optJSONObject("m")
                        if(meta==null){
                            finishExport(when(result?.optString("error")){
                                null -> "لم يكتمل فحص الملف على الجهاز في المهلة المحددة."
                                "NOT_XLSX" -> "الملف المحدد ليس دفتر XLSX."
                                "ZIP" -> "تعذر فتح الأرشيف المضغوط للدفتر."
                                "UNBOUND" -> "الدفتر بلا بصمة ربط. اسحب دفترًا جديدًا من هذا الإصدار."
                                "MIXED" -> "تختلف هوية الدفتر أو كشف الطلاب بين الأوراق."
                                "CELL" -> "قيمة غير صالحة في ورقة «"+result.optString("sheet").take(31)+"» عند "+result.optString("ref")+"."
                                else -> "بنية دفتر الغياب لا تطابق القالب."
                            })
                            return@evaluateJavascript
                        }
                        val owner=meta.optString("account")
                        if(owner.isNotEmpty() && owner!=ExportCheckpointStore.account(account)){
                            finishExport("الدفتر مرتبط بحساب معلم آخر.");return@evaluateJavascript
                        }
                        finishExport()
                        attendanceFile=uri; selectedWorkbookBytes=encoded; selectedWorkbookMeta=meta
                        attendanceButton.performClick()
                    }
                }
                poll()
            }
        }
    }

    private fun previewAttendanceFile(uri:Uri, snapshot:String, request:Int, page:Int){
                if(!operationCurrent(request,page))return
                val encoded=selectedWorkbookBytes ?: run { finishExport("تعذرت قراءة الملف المحدد.");return }
                finishExport()
                val local=WebView(this)
                local.settings.javaScriptEnabled=true
                local.settings.blockNetworkLoads=true
                local.settings.allowFileAccess=false
                local.settings.allowContentAccess=false
                val scripts=asset("jszip.min.js")+"\n"+asset("attendance-workbook.js")
                val html=asset("attendance-file-review.html").replace("/* LIBRARIES */",scripts)
                    .replace("SNAPSHOT_BASE64",snapshot).replace("FILE_BASE64",encoded)
                local.loadDataWithBaseURL("https://smartemis-local.invalid/",html,"text/html","UTF-8",null)
                val account=teacherEmail ?: return
                val review=AlertDialog.Builder(this).setTitle("معاينة رفع الغياب").setView(local)
                    .setPositiveButton("تأكيد حفظ التغييرات",null).setNegativeButton("إلغاء",null)
                    .setOnDismissListener { local.destroy() }.show()
                val confirm=review.getButton(AlertDialog.BUTTON_POSITIVE)
                confirm.visibility=View.GONE
                val deadline=SystemClock.elapsedRealtime()+30000
                fun checkReady(){
                    if(!review.isShowing)return
                    local.evaluateJavascript("window.approvedAttendancePlan?.changes?.length || 0"){count->
                        if(!review.isShowing)return@evaluateJavascript
                        if((count.toIntOrNull()?:0)>0 && page==pageGeneration && account==teacherEmail && activeLicense)confirm.visibility=View.VISIBLE
                        else if(SystemClock.elapsedRealtime()<deadline)nativeExportHandler.postDelayed({checkReady()},250)
                    }
                }
                checkReady()
                confirm.setOnClickListener {
                    local.evaluateJavascript("window.approvedAttendancePlan || null"){raw->
                        if(!review.isShowing)return@evaluateJavascript
                        val plan=runCatching{JSONObject(raw)}.getOrNull()
                        if((plan?.optJSONArray("changes")?.length() ?: 0)>0 && page==pageGeneration && activityResumed){
                            review.dismiss()
                            approveAttendance(plan!!,account)
                        }else Toast.makeText(this,"لا توجد تغييرات مؤكدة للحفظ.",Toast.LENGTH_SHORT).show()
                    }
                }
                exportEvent("ATTENDANCE_IMPORT_PREVIEW")
    }

    private fun startAttendance(){
        if(exportBusy || !activeLicense || pendingExports.exists())return
        val request=++exportGeneration
        attendanceRequest=request
        val page=pageGeneration
        exportBusy=true
        savingBatch=false
        exportEmptyBooks=0
        updateExportButton()
        holdScreenForBatchExport(true)
        val template=assets.open("attendance.xlsx").use { Base64.encodeToString(it.readBytes(),Base64.NO_WRAP) }
        val scripts=listOf("jszip.min.js","attendance-workbook.js","attendance-months.js","attendance-export.js","attendance-live.js").joinToString("\n"){asset(it)}
        val importing=attendanceFile!=null
        val js="(function(){\n"+scripts+"\nconst tx={id:$request,accountHash:'${ExportCheckpointStore.account(teacherEmail ?: return)}',importPreview:$importing,fileMeta:${selectedWorkbookMeta?.toString()?:"null"},state:'running',stage:'جارٍ انتظار صفحة الغياب'};window.__smartEmisAndroidExport=tx;pullLiveAttendance(tx,Uint8Array.from(atob('$template'),c=>c.charCodeAt(0))).catch(()=>{tx.state='error';});return true;})()"
        val start=SystemClock.elapsedRealtime()
        var previousPhase=""
        exportEvent("ATTENDANCE_BEGIN")
        showBatchProgress("جارٍ التحقق من كشف الغياب…")
        fun poll(){
            if(!operationCurrent(request,page))return
            web.evaluateJavascript("(()=>{const t=window.__smartEmisAndroidExport;return t?.id===$request?{state:t.state,stage:t.stage,phase:t.phase,done:t.done,total:t.total,semesterTotal:t.semesterTotal,filename:t.filename,size:t.base64?.length||0}:null})()"){raw->
                if(!operationCurrent(request,page))return@evaluateJavascript
                val state=runCatching{JSONObject(raw)}.getOrNull()
                val length=state?.optInt("size")?:0
                val phase=state?.optString("phase").orEmpty()
                val total = state?.optInt("total")?.takeIf { it in 1..366 }
                val done = total?.let { state.optInt("done").coerceIn(0,it) }
                val semesterTotal = state?.optInt("semesterTotal")?.takeIf { it in 1..366 }
                if(phase!=previousPhase && phase.startsWith("ATTENDANCE_")) { exportEvent(phase,done,total); previousPhase=phase }
                when{
                    state?.optString("state")=="empty" -> finishExport("لا توجد قيم صريحة للمقارنة أو الحفظ.")
                    state?.optString("state")=="ready" && length in 1..outputB64Limit -> readWorkbookChunks(request,page,length,state.optString("filename","دفتر غياب الفصل.xlsx"),null)
                    state?.optString("state")=="running" && SystemClock.elapsedRealtime()-start<1800000L -> {
                        val label=state.optString("stage").ifBlank { "جارٍ سحب الغياب…" }
                        val counts=if(done!=null && total!=null) " · $done / $total يومًا"+(if(semesterTotal!=null && semesterTotal>total) " حتى اليوم (الفصل $semesterTotal)" else "") else ""
                        showBatchProgress(label+counts,done,total)
                        nativeExportHandler.postDelayed({poll()},500)
                    }
                    else -> {
                        web.evaluateJavascript("delete window.__smartEmisAndroidExport",null)
                        finishExport(state?.optString("stage")?.takeIf { it.isNotBlank() && it.length <= 160 } ?: "توقّف سحب الغياب. راجع سجل السحب والرفع.")
                    }
                }
            }
        }
        web.evaluateJavascript(js){poll()}
    }

    private fun onAttendancePage(url: String?): Boolean = isEmis(url) && Uri.parse(url.orEmpty()).path?.trimEnd('/')==attendancePath

    private fun isEmis(url: String?): Boolean = url?.let { Uri.parse(it).let { u -> u.scheme == "https" && u.host == "emis.unrwa.org" && (u.port == -1 || u.port == 443) } } == true
    private fun dp(n: Int): Int = (n * resources.displayMetrics.density).toInt()
    private fun readIdentity() {
        resetLicense(keepAttendanceOpening = attendanceAccount != null && onAttendancePage(web.url))
        if (!isEmis(web.url)) return
        val generation = ++pageGeneration
        val script = assets.open("identity.js").bufferedReader().use { it.readText() }
        web.evaluateJavascript(script, null)
        fun poll(attempt: Int) {
            if (generation != pageGeneration || !isEmis(web.url)) return
            web.evaluateJavascript("JSON.stringify(window.__smartEmisAndroidIdentity || null)") { raw ->
                if (generation != pageGeneration || !isEmis(web.url)) return@evaluateJavascript
                val data = runCatching { JSONObject(JSONTokener(raw).nextValue() as String) }.getOrNull()
                if (data != null && data.optString("state") != "pending") {
                    val name = data.optString("name").takeUnless { it.contains('@') }.orEmpty()
                    val email = data.optString("email")
                    identity.text = name.ifBlank { if (email.isNotBlank()) "حساب المعلم" else "سجّل الدخول إلى EMIS" }
                    if (email.isNotBlank()) checkLicense(email, generation)
                    else {
                        showLicense("غير متحقق")
                        if(attendanceAccount!=null) { exportEvent("ATTENDANCE_IDENTITY_UNAVAILABLE"); finishExport("تعذّر قراءة حساب EMIS قبل سحب الغياب.") }
                    if(startBatchAfterNavigation){startBatchAfterNavigation=false;exportEvent("identity-unavailable");finishExport("تعذّر قراءة الحساب من EMIS.")}
                    }
                } else if (attempt < 24) web.postDelayed({ poll(attempt + 1) }, 500)
                else {
                    identity.text = "تعذّر قراءة الحساب"
                    showLicense("غير متحقق")
                    if(attendanceAccount!=null) { exportEvent("ATTENDANCE_IDENTITY_UNAVAILABLE"); finishExport("تعذّر قراءة حساب EMIS قبل سحب الغياب.") }
                    if(startBatchAfterNavigation){startBatchAfterNavigation=false;exportEvent("identity-timeout");finishExport("تعذّر قراءة الحساب من EMIS.")}
                }
            }
        }
        web.postDelayed({ poll(0) }, 400)
    }
    private val home = "https://emis.unrwa.org/"
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(Color.WHITE) }
        root.setOnApplyWindowInsetsListener { v, insets ->
            val bars = if (android.os.Build.VERSION.SDK_INT >= 30) insets.getInsets(WindowInsets.Type.systemBars()) else null
            if (bars != null) v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            else v.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            insets
        }
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setBackgroundColor(Color.rgb(249,251,251))
            setPadding(dp(12), dp(2), dp(8), dp(2))
        }
        header.addView(ImageView(this).apply {
            setImageResource(R.drawable.emis_logo)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }, LinearLayout.LayoutParams(dp(24), dp(24)))
        identity = TextView(this).apply {
            text = "سجّل الدخول إلى EMIS"
            textSize = 14f
            setTextColor(ink)
            setTypeface(null, Typeface.BOLD)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPaddingRelative(dp(7),0,dp(6),0)
        }
        header.addView(identity, LinearLayout.LayoutParams(0, -2, 1f))
        license = TextView(this).apply {
            textSize = 12f
            gravity = Gravity.CENTER
            maxLines = 1
            maxWidth = dp(113)
            ellipsize = TextUtils.TruncateAt.END
            setPadding(dp(8), dp(4), dp(8), dp(4))
        }
        header.addView(license)
        showLicense("غير متحقق")
        root.addView(header)
        root.addView(View(this).apply { setBackgroundColor(Color.rgb(226,234,235)) }, LinearLayout.LayoutParams(-1, dp(1)))
        refreshButton = Button(this).apply { text = "تحديث الصفحة والاشتراك"; setOnClickListener { reloadCurrentPage() } }
        root.addView(refreshButton)
        savePendingButton = Button(this).apply {
            text = "حفظ ملف Excel الجاهز"
            visibility = View.GONE
            setOnClickListener {
                if(pendingExports.exists()) showPendingWorkbookChoices()
                else if(hasExportCheckpoint()) askBatchExport()
                else updateExportButton()
            }
        }
        batchButton = Button(this).apply { text = "سحب العلامات"; isEnabled = false; setOnClickListener { askBatchExport() } }
        root.addView(batchButton)
        importButton = Button(this).apply {
            text = "رفع العلامات"
            isEnabled = false
            setOnClickListener { chooseWorkbook() }
        }
        root.addView(importButton)
        attendanceButton = Button(this).apply {
            text = "سحب الغياب"
            isEnabled = false
            setOnClickListener {
                if (!activeLicense || exportBusy || reloading || attendanceAccount!=null) return@setOnClickListener
                if (pendingExports.exists()) { showPendingWorkbookChoices(); return@setOnClickListener }
                attendanceAccount=teacherEmail ?: return@setOnClickListener
                updateExportButton()
                showBatchProgress("جارٍ فتح سجل الغياب…")
                exportEvent("ATTENDANCE_OPEN")
                val opening = ++attendanceOpenSequence
                nativeExportHandler.postDelayed({
                    if (!isDestroyed && !isFinishing && opening==attendanceOpenSequence && attendanceAccount!=null) {
                        exportEvent("ATTENDANCE_OPEN_TIMEOUT")
                        finishExport("تعذّر تأكيد فتح سجل الغياب والاشتراك. راجع السجل.")
                    }
                }, 30000)
                web.loadUrl(home.trimEnd('/')+attendancePath)
            }
        }
        root.addView(attendanceButton)
        attendanceImportButton=Button(this).apply {
            text="رفع الغياب"
            isEnabled=false
            setOnClickListener {
                if(!activeLicense || exportBusy || reloading || attendanceAccount!=null)return@setOnClickListener
                if(pendingExports.exists()){showPendingWorkbookChoices();return@setOnClickListener}
                if(diagnosticPrefs.contains(pendingAttendanceKey)){
                    val account=teacherEmail ?: return@setOnClickListener
                    if(diagnosticPrefs.getString("attendance_verify_account",null)!=ExportCheckpointStore.account(account)){
                        Toast.makeText(this@MainActivity,"يلزم الحساب الذي بدأ الحفظ لتأكيد نتيجته.",Toast.LENGTH_LONG).show()
                        return@setOnClickListener
                    }
                    val job=runCatching{JSONObject(diagnosticPrefs.getString("attendance_verify_job","")!!)}.getOrNull() ?: return@setOnClickListener
                    val recovery=AttendanceSave(account,listOf(job))
                    attendanceSave=recovery
                    updateExportButton()
                    openSavePage(recovery,true)
                    return@setOnClickListener
                }
                filePickerAccount=teacherEmail ?: return@setOnClickListener
                updateExportButton()
                runCatching { startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(xlsxMime),413) }
                    .onFailure { filePickerAccount=null;updateExportButton() }
            }
        }
        root.addView(attendanceImportButton)
        root.addView(Button(this).apply { text="سجل السحب والرفع"; setOnClickListener { showWorkLog() } })
        root.addView(savePendingButton)
        batchStatusRow = LinearLayout(this).apply {
            orientation=LinearLayout.VERTICAL
            layoutDirection=View.LAYOUT_DIRECTION_RTL
            setPadding(dp(12),0,dp(12),dp(6))
            setBackgroundColor(Color.rgb(237,248,245))
            visibility=View.GONE
        }
        val progressHeading=LinearLayout(this).apply { orientation=LinearLayout.HORIZONTAL; gravity=Gravity.CENTER_VERTICAL }
        batchStatus = TextView(this).apply { textSize=12f; setTextColor(tealText); maxLines=2; ellipsize=TextUtils.TruncateAt.END }
        progressHeading.addView(batchStatus,LinearLayout.LayoutParams(0,-2,1f))
        batchCancel=TextView(this).apply {
            text="إلغاء"; textSize=12f; setTextColor(tealText); gravity=Gravity.CENTER; minHeight=dp(44)
            setPadding(dp(10),0,dp(6),0); isFocusable=true; setOnClickListener { cancelBatch() }
        }
        progressHeading.addView(batchCancel)
        batchStatusRow.addView(progressHeading)
        batchProgress=ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal).apply {
            progressTintList=ColorStateList.valueOf(Color.rgb(42,157,143))
            indeterminateTintList=progressTintList
            progressBackgroundTintList=ColorStateList.valueOf(Color.rgb(211,232,224))
        }
        batchStatusRow.addView(batchProgress,LinearLayout.LayoutParams(-1,dp(4)))
        root.addView(batchStatusRow)
        // showImport() must point to the same row attached here before the file picker can return.
        importRow = buildImportRow()
        root.addView(importRow)
        web = WebView(this)
        web.webChromeClient = object: android.webkit.WebChromeClient() {
            override fun onJsConfirm(view: WebView, url: String, message: String, result: android.webkit.JsResult): Boolean {
                if(!wholeImport || !importApproved) return super.onJsConfirm(view,url,message,result)
                // Do not accept unrecognized browser prompts on a teacher's behalf.
                result.cancel()
                if(operationCurrent(exportGeneration,pageGeneration)){
                    exportEvent("IMPORT_UNSUPPORTED_CONFIRM")
                    haltImport(exportGeneration,pageGeneration,"ظهر تأكيد من EMIS ما أمكن التحقق منه.",importCommand)
                }
                return true
            }
        }
        web.settings.apply { javaScriptEnabled = true; domStorageEnabled = true; allowFileAccess = false; allowContentAccess = false; mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.webViewClient = object : WebViewClient() {
            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                if (collectingBatch || startBatchAfterNavigation) exportEvent("webview-renderer-stopped")
                if(wholeImport && importApproved) {
                    exportEvent("IMPORT_WEBVIEW_STOPPED",importProcessedCount,importPlanCount)
                    saveImportReport("أوقف أندرويد صفحة EMIS. راجع آخر تقييم في EMIS قبل إعادة اختيار الملف.")
                }
                startBatchAfterNavigation=false
                finishExport("أوقف أندرويد صفحة EMIS. أعد فتحها وحاول مرة أخرى.")
                (view.parent as? ViewGroup)?.removeView(view)
                view.destroy()
                recreate()
                return true
            }
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                attendanceSave?.let { run ->
                    if(!isEmis(url)){stopAttendanceSave(false)}
                    else if(run.phase=="SUBMITTING"){run.phase="POST_NAV";run.serial++
                        val serial=run.serial
                        nativeExportHandler.postDelayed({if(attendanceSave===run && run.serial==serial)stopAttendanceSave(false)},30000)
                    } else if(run.phase!="POST_NAV" && !onAttendancePage(url))stopAttendanceSave(false)
                }
                if(attendanceAccount!=null && !onAttendancePage(url)){
                    exportEvent("ATTENDANCE_LOGIN_REDIRECT")
                    finishExport("توقّف سحب الغياب. تحقّق من جلسة EMIS.")
                }
                if (exportBusy && attendanceRequest>=0 && attendanceRequest==exportGeneration) {
                    exportEvent("ATTENDANCE_PAGE_CHANGED")
                    finishExport("توقّف سحب الغياب لأن صفحة السجل تغيّرت.")
                }
                navigationEpoch++
                pageGeneration++
                if(collectingBatch)exportEvent("page-navigated")
                if(wholeImport && exportBusy) {
                    exportEvent("IMPORT_PAGE_CHANGED",importProcessedCount,importPlanCount)
                    if(importApproved)saveImportReport("تغيّرت صفحة EMIS. توقّف الرفع؛ راجع آخر تقييم في EMIS قبل إعادة اختيار الملف.")
                    Toast.makeText(this@MainActivity,"تغيّرت صفحة EMIS. توقف الرفع؛ التفاصيل في السجل.",Toast.LENGTH_LONG).show()
                }
                if(importNavigating && url?.let { Uri.parse(it).path?.trimEnd('/')?.equals(marksPath,true) } != true) importNavigating=false
                resetLicense(keepAttendanceOpening = attendanceAccount != null && onAttendancePage(url))
                if(startBatchAfterNavigation)showBatchProgress("جارٍ فتح صفحة العلامات…")
                identity.text = "جارٍ تحميل الصفحة…"
            }
            override fun onPageFinished(view: WebView, url: String?) {
                if (url != view.url || isDestroyed || finishedNavigation==navigationEpoch) return
                finishedNavigation=navigationEpoch
                attendanceSave?.let { run ->
                    if(run.phase=="POST_NAV"){openSavePage(run,true);return}
                }
                reloading = false
                updateExportButton()
                if (isEmis(url)) {
                    identity.text = "جارٍ قراءة الحساب…"
                    if (onMarksPage()) runCatching {
                        view.evaluateJavascript(asset("marks-current.js")+"\n"+asset("marks-import.js"),null)
                    }
                    readIdentity()
                    if(startBatchAfterNavigation){
                        exportEvent(if(onMarksPage())"marks-open" else "waiting-marks")
                        showBatchProgress("جارٍ قراءة حساب EMIS…")
                    }
                } else {
                    if(startBatchAfterNavigation)exportEvent("sign-in-page")
                    identity.text = "سجّل الدخول إلى EMIS"
                }
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                if (!request.isForMainFrame || isDestroyed) return
                if(attendanceAccount!=null || (exportBusy && attendanceRequest==exportGeneration && attendanceRequest>=0)) { exportEvent("ATTENDANCE_PAGE_ERROR"); finishExport("تعذّر فتح سجل الغياب.") }
                reloading = false
                if(startBatchAfterNavigation){
                    exportEvent("marks-page-error");startBatchAfterNavigation=false
                }
                identity.text = "تعذّر تحميل الصفحة"
                resetLicense("غير متحقق")
            }
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                val host = uri.host?.lowercase(java.util.Locale.ROOT)
                val allowedHosts = setOf("emis.unrwa.org", "login.microsoftonline.com")
                if (uri.scheme == "https" && host in allowedHosts) return false
                if (request.isForMainFrame) Toast.makeText(this@MainActivity, "رابط خارج نطاق EMIS: ${uri.host ?: ""}", Toast.LENGTH_LONG).show()
                return true
            }
        }
        root.addView(web, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        addPullToRefresh()
        setContentView(root)
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) web.loadUrl(home)
    }
    override fun onDestroy() {
        workLogDialog?.dismiss()
        pageGeneration++; licenseGeneration++; exportGeneration++
        pendingWorkbook=null
        holdScreenForBatchExport(false)
        holdScreenForImport(false)
        nativeExportHandler.removeCallbacksAndMessages(null)
        restoreExportRenderer()
        endExportService()
        // Allow an already-complete workbook write to finish, even if Activity is recreated.
        licenseExecutor.shutdown()
        super.onDestroy()
    }
    override fun onPostResume() {
        super.onPostResume()
        activityResumed=true
        updateExportScreenPolicy()
        lastExportResume=SystemClock.elapsedRealtime()
        if(wholeImport && importApproved && !importCommand) runWholeImportStep(exportGeneration,pageGeneration)
        if (!exportBusy) updateExportButton()
    }
    override fun onPause() {
        activityResumed=false
        updateExportScreenPolicy()
        // Intentionally do not pause WebView JavaScript timers during a user-initiated export.
        CookieManager.getInstance().flush()
        super.onPause()
    }
    override fun onSaveInstanceState(outState: Bundle) { runCatching { web.saveState(outState) }; super.onSaveInstanceState(outState) }
    @Deprecated("Deprecated in Java") override fun onBackPressed() {
        if(attendanceSave!=null){stopAttendanceSave(false);return}
        if(collectingBatch||startBatchAfterNavigation) cancelBatch()
        else if(wholeImport && exportBusy) askCancelWholeImport()
        else if(web.canGoBack()) web.goBack() else super.onBackPressed()
    }
}
