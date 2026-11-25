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
import android.content.Intent

class MainActivity : Activity() {
    private lateinit var web: WebView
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
        val heading = TextView(this).apply { text = "Smart EMIS Pro • نسخة تجريبية"; textSize = 18f; setTextColor(Color.WHITE); setBackgroundColor(Color.rgb(22,59,105)); setPadding(24,20,24,20) }
        root.addView(heading)
        val reload = Button(this).apply { text = "إعادة تحميل EMIS" }
        root.addView(reload)
        web = WebView(this)
        web.settings.apply { javaScriptEnabled = true; domStorageEnabled = true; allowFileAccess = false; allowContentAccess = false; mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.webViewClient = object : WebViewClient() {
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
    override fun onSaveInstanceState(outState: Bundle) { web.saveState(outState); super.onSaveInstanceState(outState) }
    @Deprecated("Deprecated in Java") override fun onBackPressed() { if (web.canGoBack()) web.goBack() else super.onBackPressed() }
}
