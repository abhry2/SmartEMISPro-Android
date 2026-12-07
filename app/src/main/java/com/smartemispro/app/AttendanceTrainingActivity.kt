package com.smartemispro.app

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.util.Base64
import android.webkit.*
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors

class AttendanceTrainingActivity : Activity() {
    private lateinit var view: WebView
    private val io = Executors.newSingleThreadExecutor()
    private var pending: ByteArray? = null
    private var choosing = false
    private val mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    private val limit = 8 * 1024 * 1024
    private val ledger by lazy { getSharedPreferences("attendance-training-v1", MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        title = "تدريب الغياب المحلي"
        view = WebView(this)
        setContentView(view)
        view.settings.apply {
            javaScriptEnabled = true
            blockNetworkLoads = true
            allowContentAccess = false
            allowFileAccess = false
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest) = true
        }
        view.addJavascriptInterface(TrainingFiles(), "TrainingFiles")
        fun source(name: String) = assets.open(name).bufferedReader().use { it.readText() }
        val scripts = listOf("jszip.min.js","attendance-read.js","attendance-export.js","attendance-workbook.js","attendance-training.js","attendance-months.js").joinToString("\n") { source(it) }
        val template = assets.open("attendance.xlsx").use { Base64.encodeToString(it.readBytes(), Base64.NO_WRAP) }
        val html = source("attendance-preview.html").replace("/* ATTENDANCE_READER */",scripts).replace("ATTENDANCE_TEMPLATE_BASE64",template)
        view.loadDataWithBaseURL(null,html,"text/html","UTF-8",null)
    }

    private inner class TrainingFiles {
        @JavascriptInterface fun state(): String = ledger.getString("ledger",null) ?: """{"values":{},"pending":null}"""
        @JavascriptInterface fun record(json: String): Boolean =
            json.length <= 4*limit && ledger.edit().putString("ledger",json).commit()
        @JavascriptInterface fun open() = runOnUiThread { pick(false) }
        @JavascriptInterface fun save(data: String) {
            if(data.length > 2*limit) return
            val bytes = Base64.decode(data,Base64.NO_WRAP)
            runOnUiThread { if(!choosing){ pending=bytes; pick(true) } }
        }
    }
    private fun pick(save: Boolean) {
        if(choosing || isFinishing || isDestroyed) return
        choosing=true
        val intent=Intent(if(save) Intent.ACTION_CREATE_DOCUMENT else Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE).setType(mime)
        if(save) intent.putExtra(Intent.EXTRA_TITLE,"Smart-EMIS-Training.xlsx")
        try { startActivityForResult(intent,if(save) 1 else 2) }
        catch (_: android.content.ActivityNotFoundException) { choosing=false; pending=null; feedback("منتقي الملفات غير متاح") }
    }
    private fun feedback(message: String) {
        if(!isDestroyed && !isFinishing) view.evaluateJavascript("document.getElementById('report').textContent="+JSONObject.quote(message),null)
    }
    override fun onActivityResult(request: Int,result: Int,data: Intent?) {
        super.onActivityResult(request,result,data)
        if(request !in 1..2) return
        val bytes=pending
        pending=null
        val uri=data?.data
        if(result!=RESULT_OK || uri?.scheme!="content"){ choosing=false; return }
        io.execute {
            val operation=runCatching {
                if(request==1) {
                    requireNotNull(bytes)
                    requireNotNull(contentResolver.openOutputStream(uri,"wt")).use { it.write(bytes) }
                    null
                } else requireNotNull(contentResolver.openInputStream(uri)).use { input ->
                    val out=ByteArrayOutputStream()
                    val buffer=ByteArray(16384)
                    while(true){
                        val count=input.read(buffer)
                        if(count<0) break
                        require(out.size()+count<=limit)
                        out.write(buffer,0,count)
                    }
                    Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP)
                }
            }
            runOnUiThread {
                choosing=false
                if(isDestroyed || isFinishing) return@runOnUiThread
                operation.fold({ encoded ->
                    if(encoded==null) feedback("حُفظ دفتر التدريب")
                    else view.evaluateJavascript("importTraining("+JSONObject.quote(encoded)+")",null)
                },{ feedback("تعذرت قراءة أو كتابة ملف التدريب") })
            }
        }
    }
    override fun onDestroy() {
        view.removeJavascriptInterface("TrainingFiles")
        view.destroy()
        io.shutdown()
        super.onDestroy()
    }
}
