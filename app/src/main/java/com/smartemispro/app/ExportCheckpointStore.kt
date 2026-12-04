package com.smartemispro.app

import android.content.Context
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.Locale

/** Private, temporary partial workbook records; never written to the selected user destination. */
class ExportCheckpointStore(context: Context) {
    private val root = File(context.noBackupFilesDir,"marks-checkpoints-v1")
    companion object {
        private const val age = 4L*60*60*1000
        const val maxRecord = 180_000
        private const val maxRecords = 120
        fun account(email: String): String = digest(email.trim().lowercase(Locale.ROOT))
        private fun digest(value: String): String = MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }
    private fun folder(account: String): File {
        require(Regex("^[a-f0-9]{64}$").matches(account))
        return File(root,account)
    }
    @Synchronized fun has(account: String): Boolean {
        pruneExpired()
        return files(account).isNotEmpty()
    }
    @Synchronized fun read(account: String): List<String> {
        pruneExpired()
        return files(account).mapNotNull { file ->
        runCatching { AtomicFile(file).openRead().bufferedReader(Charsets.UTF_8).use { it.readText() } }
            .getOrNull()?.takeIf { it.length<=maxRecord }
        }
    }
    private fun pruneExpired() {
        val now=System.currentTimeMillis()
        root.listFiles().orEmpty().filter { it.isDirectory && Regex("^[a-f0-9]{64}$").matches(it.name) }.forEach { directory ->
            directory.listFiles().orEmpty().filter {
                it.isFile && Regex("^[a-f0-9]{64}\\.json(?:\\.(?:bak|new))?$").matches(it.name) && now-it.lastModified()>age
            }.forEach { it.delete() }
            if(directory.list().isNullOrEmpty())directory.delete()
        }
    }
    private fun files(account: String): List<File> {
        val now=System.currentTimeMillis()
        return folder(account).listFiles { f -> f.name.matches(Regex("^[a-f0-9]{64}\\.json$")) &&
            f.isFile && now-f.lastModified() in 0..age && f.length() <= maxRecord*4L
        }.orEmpty().take(maxRecords)
    }
    @Synchronized fun write(account: String, record: String) {
        require(record.length in 1..maxRecord)
        val json=JSONObject(record)
        require(json.optInt("version")==1 && json.optString("scope").isNotBlank() && json.optString("key").isNotBlank())
        require(json.optJSONArray("identity")?.length()==3 && json.optJSONObject("book")!=null)
        val dir=folder(account).apply { check(exists() || mkdirs()) }
        val file=File(dir,digest(json.getString("scope")+"\n"+json.getString("key"))+".json")
        if(!file.exists()) {
            require(files(account).size<maxRecords)
        }
        val atomic=AtomicFile(file)
        val out=atomic.startWrite()
        try {
            out.write(record.toByteArray(Charsets.UTF_8))
            atomic.finishWrite(out)
        } catch (error: Exception) {
            atomic.failWrite(out)
            throw error
        }
    }
    @Synchronized fun clear(account: String) {
        folder(account).deleteRecursively()
    }
}
