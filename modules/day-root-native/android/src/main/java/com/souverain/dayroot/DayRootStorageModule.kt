package com.souverain.dayroot

import android.app.Activity
import android.content.Intent
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.DocumentsContract
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.MessageDigest

/**
 * Module Expo natif Android — Accès dossier local via **Storage Access Framework (SAF)**.
 *
 * Invariants :
 * - Persister les permissions `READ | WRITE` via `takePersistableUriPermission`.
 * - Copier systématiquement via `cacheDir/staging` avant tout traitement Media3.
 * - Ne jamais écraser un fichier existant.
 */
class DayRootStorageModule : Module() {
  private val requestCodePickTree = 41022
  private var pendingPickPromise: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("DayRootStorage")
    AsyncFunction("saveArchive") { folder: String, path: String ->
      val context = requireNotNull(appContext.reactContext)
      val file = File(path).canonicalFile
      require(file.parentFile == context.cacheDir.canonicalFile && file.name.startsWith("DayRoot-") && file.extension == "zip")
      val tree = Uri.parse(folder)
      val parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
      val resolver = context.contentResolver
      val dest = requireNotNull(DocumentsContract.createDocument(resolver, parent, "application/zip", file.name))
      try {
        requireNotNull(resolver.openOutputStream(dest)).use { out ->
          file.inputStream().use { check(it.copyTo(out) == file.length()) }
        }
      } catch (e: Exception) {
        DocumentsContract.deleteDocument(resolver, dest)
        throw e
      }
    }

    AsyncFunction("keepLocalVersion") { folder: String, name: String, target: String, hash: String ->
      val context = requireNotNull(appContext.reactContext)
      val tree = Uri.parse(folder)
      val source = requireNotNull(findDocumentUri(context, tree, name))
      require(findDocumentUri(context, tree, target) == null && computeSha256ForUri(context, source) == hash)
      requireNotNull(DocumentsContract.renameDocument(context.contentResolver, source, target))
      true
    }
    AsyncFunction("setReminder") { minute: Int, filled: List<String>, _: Boolean ->
      DailyReminder.configure(requireNotNull(appContext.reactContext), minute, filled)
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != requestCodePickTree) {
        return@OnActivityResult
      }
      val promise = pendingPickPromise ?: return@OnActivityResult
      pendingPickPromise = null

      if (payload.resultCode != Activity.RESULT_OK) {
        promise.resolve(null)
        return@OnActivityResult
      }

      val data = payload.data
      val treeUri = data?.data
      if (treeUri == null) {
        promise.resolve(null)
        return@OnActivityResult
      }

      val context = appContext.reactContext
      if (context == null) {
        promise.reject("NO_CONTEXT", "Contexte React Native indisponible", null)
        return@OnActivityResult
      }

      val takeFlags = (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) and
        (data.flags)
      val persistedFlags = if (takeFlags != 0) {
        takeFlags
      } else {
        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
      }

      context.contentResolver.takePersistableUriPermission(treeUri, persistedFlags)
      val label = treeUri.lastPathSegment?.substringAfterLast(':') ?: "Dossier local"
      promise.resolve(
        mapOf(
          "rootRef" to treeUri.toString(),
          "label" to label
        )
      )
    }

    AsyncFunction("getStagingDir") {
      val context = appContext.reactContext
        ?: throw IllegalStateException("Contexte React Native indisponible")
      val dir = File(context.cacheDir, "staging")
      if (!dir.exists()) {
        dir.mkdirs()
      }
      dir.absolutePath
    }

    AsyncFunction("pickRootFolder") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("NO_ACTIVITY", "Aucune activité Android active", null)
        return@AsyncFunction
      }
      pendingPickPromise = promise
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        addFlags(Intent.FLAG_GRANT_PREFIX_URI_PERMISSION)
      }
      activity.startActivityForResult(intent, requestCodePickTree)
    }

    AsyncFunction("hasPersistentAccess") { treeUriString: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      val target = Uri.parse(treeUriString)
      context.contentResolver.persistedUriPermissions.any { perm ->
        perm.uri == target && perm.isReadPermission && perm.isWritePermission
      }
    }

    AsyncFunction("beginScopedAccess") { _: String -> "android-saf-session" }
    AsyncFunction("endScopedAccess") { _: String -> Unit }

    AsyncFunction("listClipFiles") { treeUriString: String, includeChecksums: Boolean ->
      val context = appContext.reactContext
        ?: throw IllegalStateException("Contexte React Native indisponible")
      val treeUri = Uri.parse(treeUriString)
      val parentDocId = DocumentsContract.getTreeDocumentId(treeUri)
      val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)

      val projection = arrayOf(
        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
        DocumentsContract.Document.COLUMN_SIZE,
        DocumentsContract.Document.COLUMN_LAST_MODIFIED,
        DocumentsContract.Document.COLUMN_MIME_TYPE
      )

      val entries = mutableListOf<Map<String, Any?>>()
      context.contentResolver.query(childrenUri, projection, null, null, null)?.use { cursor ->
        while (cursor.moveToNext()) {
          val docId = cursor.getString(0)
          val name = cursor.getString(1) ?: continue
          val size = cursor.getLong(2)
          val modifiedAt = cursor.getLong(3)
          val mimeType = cursor.getString(4) ?: ""
          if (!name.endsWith(".mp4") && mimeType != "video/mp4") {
            continue
          }
          val docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
          val sha256 = if (includeChecksums) computeSha256ForUri(context, docUri) else null
          entries.add(
            mapOf(
              "uri" to docUri.toString(),
              "name" to name,
              "sizeBytes" to size,
              "sha256" to sha256,
              "durationMs" to 1000,
              "modifiedAt" to modifiedAt
            )
          )
        }
      } ?: error("Impossible de lire le dossier SAF")
      entries
    }

    AsyncFunction("existsInRoot") { treeUriString: String, filename: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      findDocumentUri(context, Uri.parse(treeUriString), filename) != null
    }

    AsyncFunction("commitFileAtomically") { treeUriString: String, stagingPath: String, targetFilename: String ->
      val context = appContext.reactContext
        ?: throw IllegalStateException("Contexte React Native indisponible")
      val treeUri = Uri.parse(treeUriString)
      if (findDocumentUri(context, treeUri, targetFilename) != null) {
        throw IllegalStateException("Fichier cible déjà présent : $targetFilename")
      }

      val parentDocId = DocumentsContract.getTreeDocumentId(treeUri)
      val parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, parentDocId)
      val resolver = context.contentResolver
      val temporary = DocumentsContract.createDocument(
        context.contentResolver,
        parentUri,
        "video/mp4",
        "dayroot-${java.util.UUID.randomUUID()}.partial.mp4"
      ) ?: throw IllegalStateException("Échec création document SAF pour $targetFilename")

      // Un fichier incomplet ne doit jamais porter le nom canonique du clip.
      var published = false
      try {
        val source = File(stagingPath)
        resolver.openOutputStream(temporary)?.use { out ->
          source.inputStream().use { input -> input.copyTo(out) }
        } ?: error("Flux d'écriture SAF indisponible")
        check(computeSha256ForUri(context, temporary) == computeSha256(source)) {
          "La copie SAF ne correspond pas au clip encodé"
        }
        check(findDocumentUri(context, treeUri, targetFilename) == null) {
          "Fichier cible déjà présent : $targetFilename"
        }
        val ownedUri = DocumentsContract.renameDocument(resolver, temporary, targetFilename)
          ?: error("Ce dossier ne permet pas le renommage SAF")
        published = true
        check(findDocumentUri(context, treeUri, targetFilename) == ownedUri) {
          "Le fournisseur SAF a modifié le nom demandé"
        }
        ownedUri.toString()
      } catch (failure: Exception) {
        if (!published) runCatching { DocumentsContract.deleteDocument(resolver, temporary) }
        throw failure
      }
    }

    AsyncFunction("removeStagingFile") { stagingPath: String ->
      val file = File(stagingPath)
      if (file.exists()) {
        file.delete()
      }
    }

    AsyncFunction("deleteClipFile") { treeUriString: String, filename: String ->
      val context = appContext.reactContext
        ?: throw IllegalStateException("Contexte React Native indisponible")
      val docUri = findDocumentUri(context, Uri.parse(treeUriString), filename) ?: return@AsyncFunction
      DocumentsContract.deleteDocument(context.contentResolver, docUri)
    }

    AsyncFunction("probeFile") { filePath: String ->
      val file = File(filePath.removePrefix("file://"))
      val retriever = MediaMetadataRetriever()
      try {
        retriever.setDataSource(file.absolutePath)
        val durationMs = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toIntOrNull() ?: 0
        val width = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
        val height = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
        val hasAudio = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO) == "yes"

        mapOf(
          "sha256" to computeSha256(file),
          "sizeBytes" to file.length(),
          "durationMs" to durationMs,
          "width" to width,
          "height" to height,
          "hasAudio" to hasAudio
        )
      } finally {
        retriever.release()
      }
    }
  }

  private fun findDocumentUri(
    context: android.content.Context,
    treeUri: Uri,
    filename: String
  ): Uri? {
    val parentDocId = DocumentsContract.getTreeDocumentId(treeUri)
    val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
    val projection = arrayOf(
      DocumentsContract.Document.COLUMN_DOCUMENT_ID,
      DocumentsContract.Document.COLUMN_DISPLAY_NAME
    )
    context.contentResolver.query(childrenUri, projection, null, null, null)?.use { cursor ->
      while (cursor.moveToNext()) {
        if (cursor.getString(1) == filename) {
          return DocumentsContract.buildDocumentUriUsingTree(treeUri, cursor.getString(0))
        }
      }
    } ?: error("Impossible de consulter le dossier SAF")
    return null
  }

  private fun computeSha256(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buffer = ByteArray(64 * 1024)
      var read = input.read(buffer)
      while (read != -1) {
        digest.update(buffer, 0, read)
        read = input.read(buffer)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  private fun computeSha256ForUri(context: android.content.Context, uri: Uri): String? {
    return try {
      val digest = MessageDigest.getInstance("SHA-256")
      context.contentResolver.openInputStream(uri)?.use { input ->
        val buffer = ByteArray(64 * 1024)
        var read = input.read(buffer)
        while (read != -1) {
          digest.update(buffer, 0, read)
          read = input.read(buffer)
        }
      } ?: return null
      digest.digest().joinToString("") { "%02x".format(it) }
    } catch (_: Exception) {
      null
    }
  }
}
