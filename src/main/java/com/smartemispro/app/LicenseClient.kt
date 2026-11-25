package com.smartemispro.app

import java.net.URL
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

internal object LicenseClient {
    private val allowed = setOf("active", "pending", "scheduled", "expired", "unlicensed")
    fun status(email: String): String {
        val connection = URL("https://smart-emis-pro-api.abhry2.workers.dev/api/v1/license-status").openConnection() as HttpsURLConnection
        try {
            connection.requestMethod = "POST"
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 10000
            connection.readTimeout = 10000
            connection.useCaches = false
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            connection.setRequestProperty("Accept", "application/json")
            val body = JSONObject().put("email", email).put("supportsScheduled", true).toString().toByteArray(Charsets.UTF_8)
            connection.setFixedLengthStreamingMode(body.size)
            connection.outputStream.use { it.write(body) }
            if (connection.responseCode != 200) return "error"
            val result = connection.inputStream.bufferedReader(Charsets.UTF_8).use { JSONObject(it.readText()) }
            val state = result.optString("status")
            return if (result.optBoolean("ok", false) && state in allowed) state else "error"
        } finally { connection.disconnect() }
    }
}
