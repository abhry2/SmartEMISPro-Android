package com.smartemispro.app

import android.app.Activity
import android.os.Bundle
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceRequest
import android.webkit.CookieManager
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Button
import android.widget.Toast
import android.view.ViewGroup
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
    private val licenseExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()
    private var licenseGeneration = 0
    private fun resetLicense(message: String = "لم يتم التحقق من الاشتراك") {
        licenseGeneration++
        license.text = message
    }
    private fun checkLicense(email: String, page: Int) {
        val requestId = ++licenseGeneration
        license.text = "جارٍ التحقق من الاشتراك…"
        licenseExecutor.execute {
            val status = runCatching { LicenseClient.status(email) }.getOrDefault("error")
            runOnUiThread {
                if (isFinishing || isDestroyed || page != pageGeneration || requestId != licenseGeneration || !isEmis(web.url)) return@runOnUiThread
                license.text = when (status) {
                    "active" -> "الاشتراك فعّال ✓"
                    "pending" -> "طلب الاشتراك قيد المراجعة"
                    "scheduled" -> "الاشتراك مجدول — لم يبدأ بعد"
                    "expired" -> "انتهت صلاحية الاشتراك"
                    "unlicensed" -> "لا يوجد اشتراك فعّال"
                    else -> "تعذر التحقق من الاشتراك؛ اضغط تحديث الهوية للمحاولة مجددًا."
                }
            }
        }
    }
    private fun isEmis(url: String?): Boolean = url?.let { Uri.parse(it).let { u -> u.scheme == "https" && u.host == "emis.unrwa.org" && (u.port == -1 || u.port == 443) } } == true
    private fun dp(n: Int): Int = (n * resources.displayMetrics.density).toInt()
    private fun readIdentity() {
        resetLicense()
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
                    val name = data.optString("name")
                    val email = data.optString("email")
                    identity.text = if (email.isNotBlank()) "أهلًا بك${if (name.isNotBlank()) "، $name" else ""}\n$email" else "${if (name.isNotBlank()) "أهلًا بك، $name\n" else ""}تعذر قراءة البريد؛ افتح حسابك في EMIS ثم اضغط تحديث الهوية."
                    if (email.isNotBlank()) checkLicense(email, generation)
                } else if (attempt < 24) web.postDelayed({ poll(attempt + 1) }, 500)
                else identity.text = "تعذر قراءة الهوية؛ جرّب تحديث الهوية."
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
        val header = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = android.view.Gravity.CENTER_VERTICAL; setBackgroundColor(Color.rgb(22,59,105)); setPadding(dp(10),dp(6),dp(10),dp(6)) }
        header.addView(ImageView(this).apply { setImageResource(R.drawable.emis_logo); contentDescription = "Smart EMIS Pro" }, LinearLayout.LayoutParams(dp(40),dp(40)))
        header.addView(TextView(this).apply { text = "Smart EMIS Pro • 0.3.0"; textSize = 18f; setTextColor(Color.WHITE); setPadding(dp(8),0,0,0) }, LinearLayout.LayoutParams(0,-2,1f))
        val toggle = Button(this).apply { text = "الأدوات" }
        header.addView(toggle)
        root.addView(header)
        val tools = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE; setPadding(dp(8),0,dp(8),0) }
        identity = TextView(this).apply { text = "سجّل الدخول إلى EMIS"; textSize = 15f; setTextIsSelectable(true) }
        tools.addView(identity)
        license = TextView(this).apply { text = "لم يتم التحقق من الاشتراك"; textSize = 15f; setPadding(0, dp(6), 0, dp(6)) }
        tools.addView(license)
        val refresh = Button(this).apply { text = "تحديث الهوية والاشتراك"; setOnClickListener { readIdentity() } }
        tools.addView(refresh)
        val reload = Button(this).apply { text = "إعادة تحميل EMIS" }
        tools.addView(reload)
        tools.addView(Button(this).apply { text = "سحب دفتر العلامات — قريبًا"; isEnabled = false })
        root.addView(tools)
        toggle.setOnClickListener { tools.visibility = if (tools.visibility == View.VISIBLE) View.GONE else View.VISIBLE; if (tools.visibility == View.VISIBLE) readIdentity() }
        web = WebView(this)
        web.settings.apply { javaScriptEnabled = true; domStorageEnabled = true; allowFileAccess = false; allowContentAccess = false; mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                pageGeneration++
                resetLicense()
                identity.text = "جارٍ تحميل الصفحة…"
            }
            override fun onPageFinished(view: WebView, url: String?) {
                if (isEmis(url)) { if (tools.visibility == View.VISIBLE) readIdentity() else identity.text = "اضغط تحديث الهوية" } else identity.text = "سجّل الدخول إلى EMIS"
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
        reload.setOnClickListener { web.reload() }
        setContentView(root)
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) web.loadUrl(home)
    }
    override fun onDestroy() { pageGeneration++; licenseGeneration++; licenseExecutor.shutdownNow(); super.onDestroy() }
    override fun onPause() { CookieManager.getInstance().flush(); super.onPause() }
    override fun onSaveInstanceState(outState: Bundle) { web.saveState(outState); super.onSaveInstanceState(outState) }
    @Deprecated("Deprecated in Java") override fun onBackPressed() { if (web.canGoBack()) web.goBack() else super.onBackPressed() }
}
