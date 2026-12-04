package com.smartemispro.app

import android.content.Context
import android.util.AtomicFile
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File

/** One private unsaved workbook (the most recent). No persistence before a workbook is complete. */
class PendingExportStore(context: Context) {
    data class Workbook(val name: String, val isBatch: Boolean, val emptyBooks: Int, val payload: ByteArray)
    private val store = AtomicFile(File(context.noBackupFilesDir,"pending-marks-workbook"))
    private val maxLength = 9 * 1024 * 1024
    fun exists(): Boolean = store.baseFile.isFile
    private fun owner(account: String) = java.security.MessageDigest.getInstance("SHA-256")
        .digest(account.trim().lowercase(java.util.Locale.ROOT).toByteArray(Charsets.UTF_8))
    fun save(workbook: Workbook, account: String) {
        require(workbook.payload.size in 4..maxLength)
        val out = store.startWrite()
        try {
            val encoded = DataOutputStream(out)
            encoded.write(owner(account))
            encoded.writeUTF(workbook.name.take(200))
            encoded.writeBoolean(workbook.isBatch)
            encoded.writeInt(workbook.emptyBooks)
            encoded.writeInt(workbook.payload.size)
            encoded.write(workbook.payload)
            encoded.flush()
            store.finishWrite(out)
        } catch (error: Exception) {
            store.failWrite(out)
            throw error
        }
    }
    fun load(account: String): Workbook = DataInputStream(store.openRead()).use { input ->
        val fingerprint=ByteArray(32)
        input.readFully(fingerprint)
        require(java.security.MessageDigest.isEqual(fingerprint,owner(account)))
        val name=input.readUTF()
        val batch=input.readBoolean()
        val empty=input.readInt()
        val size=input.readInt()
        require(size in 4..maxLength)
        val payload=ByteArray(size)
        input.readFully(payload)
        require(payload[0]==80.toByte()&&payload[1]==75.toByte()&&input.read()==-1)
        Workbook(name,batch,empty,payload)
    }
    fun delete()=store.delete()
}
