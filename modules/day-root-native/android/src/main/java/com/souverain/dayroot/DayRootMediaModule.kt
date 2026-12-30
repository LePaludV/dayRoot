package com.souverain.dayroot

import android.graphics.Matrix
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.media3.common.audio.SonicAudioProcessor
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.effect.MatrixTransformation
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.File
import java.security.MessageDigest
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * Module Expo natif Android — Pipeline média dédié **Media3 Transformer** (sans ffmpeg-kit).
 *
 * Profil normalisé commun (piloté par `VideoProfile`) :
 * - Conteneur MP4, vidéo H.264, `width × height` (portrait 1080×1920 ou paysage 1920×1080), `30 fps`
 * - Audio AAC 48 kHz stéréo
 * - Photo 1 s : `setImageDurationMs(durationMs)` + zoom linéaire `1.00 -> 1.12` via `MatrixTransformation`
 */
class DayRootMediaModule : Module() {
  @Volatile private var progress = -1
  @Volatile private var cancelRequested = false

  override fun definition() = ModuleDefinition {
    Name("DayRootMedia")
    // Certains MP4 démarrent sur du son seul. Repérer la première image décodable.
    AsyncFunction("firstFrameMs") { uri: String ->
      val extractor = android.media.MediaExtractor()
      try {
        extractor.setDataSource(requireNotNull(appContext.reactContext), Uri.parse(uri), null)
        val video = (0 until extractor.trackCount).firstOrNull {
          extractor.getTrackFormat(it).getString(android.media.MediaFormat.KEY_MIME)?.startsWith("video/") == true
        }
        if (video == null) 0L else {
          extractor.selectTrack(video)
          val offset = extractor.sampleTime.coerceAtLeast(0L) / 1000L
          Log.i("DayRootMedia", "Première image à ${offset}ms")
          offset
        }
      } catch (_: Exception) {
        0L
      } finally {
        extractor.release()
      }
    }
    // Ces fonctions restent accessibles pendant le runBlocking de Media3.
    Function("prepareFilm") { cancelRequested = false; progress = -1 }
    Function("filmProgress") { progress }
    Function("cancelFilm") { cancelRequested = true }

    AsyncFunction("saveFilm") { path: String ->
      check(android.os.Build.VERSION.SDK_INT >= 29) { "Utilise le partage sur Android 9 et antérieur." }
      val context = requireNotNull(appContext.reactContext)
      val file = File(path).canonicalFile
      require(file.parentFile == File(context.cacheDir, "staging").canonicalFile &&
        file.name.startsWith("compilation_") && file.extension == "mp4" && file.length() > 0)
      val resolver = context.contentResolver
      val values = android.content.ContentValues().apply {
        put(android.provider.MediaStore.Video.Media.DISPLAY_NAME, file.name)
        put(android.provider.MediaStore.Video.Media.MIME_TYPE, "video/mp4")
        put(android.provider.MediaStore.Video.Media.RELATIVE_PATH, "Movies/Day Root")
        put(android.provider.MediaStore.Video.Media.IS_PENDING, 1)
      }
      val uri = requireNotNull(resolver.insert(android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values))
      try {
        requireNotNull(resolver.openOutputStream(uri)).use { out ->
          file.inputStream().use { check(it.copyTo(out) == file.length()) }
        }
        values.clear()
        values.put(android.provider.MediaStore.Video.Media.IS_PENDING, 0)
        check(resolver.update(uri, values, null, null) == 1)
      } catch (e: Exception) {
        resolver.delete(uri, null, null)
        throw e
      }
    }

    Constants(
      "backend" to "media3"
    )

    AsyncFunction("trimVideo1s") { request: Map<String, Any?> ->
      val context = appContext.reactContext
        ?: throw IllegalStateException("Contexte React Native indisponible")
      val inputUri = request["inputUri"] as? String
        ?: throw IllegalArgumentException("inputUri manquant")
      val startSec = (request["startSec"] as? Number)?.toDouble() ?: 0.0
      val outputPath = (request["outputStagingUri"] as? String)?.removePrefix("file://")
        ?: throw IllegalArgumentException("outputStagingUri manquant")
      val profile = request["profile"] as? Map<*, *> ?: emptyMap<String, Any>()

      val width = (profile["width"] as? Number)?.toInt() ?: 1080
      val height = (profile["height"] as? Number)?.toInt() ?: 1920
      val durationMs = (profile["durationMs"] as? Number)?.toLong() ?: 1000L
      val startMs = (startSec * 1000.0).toLong().coerceAtLeast(0L)

      val mediaItem = MediaItem.Builder()
        .setUri(Uri.parse(inputUri))
        .setClippingConfiguration(
          MediaItem.ClippingConfiguration.Builder()
            .setStartPositionMs(startMs)
            .setEndPositionMs(startMs + durationMs)
            .build()
        )
        .build()

      val edit = profile["edit"] as? Map<*, *>
      val videoEffects: List<Effect> = listOf(
        Presentation.createForWidthAndHeight(width, height, Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP),
        framing(edit)
      )
      // À 8 kHz, une trame AAC dure 128 ms. Le délai encodeur peut alors
      // dépasser la tolérance de durée de la seconde exportée.
      val resampler = SonicAudioProcessor().apply {
        setOutputSampleRateHz((profile["audioSampleRate"] as? Number)?.toInt() ?: 48000)
      }
      val edited = EditedMediaItem.Builder(mediaItem)
        .setRemoveAudio(edit?.get("muted") == true)
        .setEffects(Effects(listOf(resampler), videoEffects))
        .build()

      val outputFile = File(outputPath)
      if (outputFile.exists()) {
        outputFile.delete()
      }

      Log.i("DayRootMedia", "Découpe début=${startMs}ms durée=${durationMs}ms audio=48000Hz")
      try {
        runBlocking {
          withTimeoutOrNull(30_000L) {
            runTransformer(context, edited, outputFile.absolutePath)
          } ?: error("La découpe a dépassé 30 s. Réessaie ou choisis une autre vidéo.")
        }
        probeOutput(outputFile, width, height, durationMs.toInt()).also {
          Log.i("DayRootMedia", "Sortie durée=${it["durationMs"]}ms audio=${it["hasAudio"]} taille=${it["sizeBytes"]}")
        }
      } catch (error: Exception) {
        Log.e("DayRootMedia", "Échec de la découpe Media3", error)
        outputFile.delete()
        throw error
      }
    }

    AsyncFunction("photoToClip1s") { request: Map<String, Any?> ->
      val context = appContext.reactContext
        ?: throw IllegalStateException("Contexte React Native indisponible")
      val inputUri = request["inputUri"] as? String
        ?: throw IllegalArgumentException("inputUri manquant")
      val outputPath = (request["outputStagingUri"] as? String)?.removePrefix("file://")
        ?: throw IllegalArgumentException("outputStagingUri manquant")
      val profile = request["profile"] as? Map<*, *> ?: emptyMap<String, Any>()

      val width = (profile["width"] as? Number)?.toInt() ?: 1080
      val height = (profile["height"] as? Number)?.toInt() ?: 1920
      val fps = (profile["fps"] as? Number)?.toInt() ?: 30
      val durationMs = (profile["durationMs"] as? Number)?.toLong() ?: 1000L
      val zoomStart = (profile["photoZoomStart"] as? Number)?.toFloat() ?: 1.0f
      val zoomEnd = (profile["photoZoomEnd"] as? Number)?.toFloat() ?: 1.12f

      val mediaItem = MediaItem.Builder()
        .setUri(Uri.parse(inputUri))
        .setImageDurationMs(durationMs)
        .build()

      val durationUs = durationMs * 1000L
      val zoomEffect = MatrixTransformation { presentationTimeUs ->
        val progress = (presentationTimeUs.toFloat() / durationUs.coerceAtLeast(1L)).coerceIn(0f, 1f)
        val scale = zoomStart + (zoomEnd - zoomStart) * progress
        Matrix().apply { setScale(scale, scale) }
      }

      val videoEffects: List<Effect> = listOf(
        Presentation.createForWidthAndHeight(width, height, Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP),
        zoomEffect, framing(profile["edit"] as? Map<*, *>)
      )
      val edited = EditedMediaItem.Builder(mediaItem)
        .setFrameRate(fps)
        .setDurationUs(durationUs)
        .setEffects(Effects(emptyList(), videoEffects))
        .build()

      val outputFile = File(outputPath)
      if (outputFile.exists()) {
        outputFile.delete()
      }

      runBlocking {
        runTransformer(context, edited, outputFile.absolutePath)
      }
      probeOutput(outputFile, width, height, durationMs.toInt())
    }

    AsyncFunction("compileClips") { request: Map<String, Any?> ->
      val context = appContext.reactContext
        ?: throw IllegalStateException("Contexte React Native indisponible")
      val uris = (request["localClipUris"] as? List<*>)?.filterIsInstance<String>()
        ?: throw IllegalArgumentException("localClipUris manquant")
      if (uris.isEmpty()) {
        throw IllegalArgumentException("Aucun clip local à compiler")
      }
      val outputPath = (request["outputStagingUri"] as? String)?.removePrefix("file://")
        ?: throw IllegalArgumentException("outputStagingUri manquant")
      val profile = request["profile"] as? Map<*, *> ?: emptyMap<String, Any>()

      val width = (profile["width"] as? Number)?.toInt() ?: 1080
      val height = (profile["height"] as? Number)?.toInt() ?: 1920

      val items = uris.map { rawUri ->
        val normalized = if (rawUri.startsWith("file://") || rawUri.startsWith("content://")) {
          Uri.parse(rawUri)
        } else {
          Uri.fromFile(File(rawUri))
        }
        val clip = MediaItem.Builder().setUri(normalized)
          .setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setEndPositionMs(1000).build())
          .build()
        val size = Presentation.createForWidthAndHeight(width, height, Presentation.LAYOUT_SCALE_TO_FIT)
        EditedMediaItem.Builder(clip).setEffects(Effects(emptyList(), listOf(size))).build()
      }
      val composition = Composition.Builder(EditedMediaItemSequence.withAudioAndVideoFrom(items))
        .build()

      val outputFile = File(outputPath)
      if (outputFile.exists()) {
        outputFile.delete()
      }

      runBlocking {
        runCompositionTransformer(context, composition, outputFile.absolutePath)
      }
      probeOutput(outputFile, width, height, items.size * 1000)
    }
  }

  private fun framing(edit: Map<*, *>?): MatrixTransformation {
    val zoom = (edit?.get("zoom") as? Number)?.toFloat() ?: 1f
    val x = (edit?.get("x") as? Number)?.toFloat() ?: 0f
    val y = (edit?.get("y") as? Number)?.toFloat() ?: 0f
    return MatrixTransformation {
      Matrix().apply {
        setScale(zoom, zoom)
        postTranslate(2f * x, -2f * y)
      }
    }
  }

  private suspend fun runTransformer(
    context: android.content.Context,
    item: EditedMediaItem,
    outputPath: String
  ) = suspendCancellableCoroutine<Unit> { continuation ->
    Handler(Looper.getMainLooper()).post {
      val transformer = Transformer.Builder(context)
        .setVideoMimeType(MimeTypes.VIDEO_H264)
        .setAudioMimeType(MimeTypes.AUDIO_AAC)
        .addListener(object : Transformer.Listener {
          override fun onCompleted(composition: Composition, exportResult: ExportResult) {
            if (continuation.isActive) {
              continuation.resume(Unit)
            }
          }

          override fun onError(
            composition: Composition,
            exportResult: ExportResult,
            exportException: ExportException
          ) {
            if (continuation.isActive) {
              continuation.resumeWithException(exportException)
            }
          }
        })
        .build()

      continuation.invokeOnCancellation {
        Handler(Looper.getMainLooper()).post { transformer.cancel() }
      }
      try {
        if (continuation.isActive) transformer.start(item, outputPath)
      } catch (error: Exception) {
        if (continuation.isActive) continuation.resumeWithException(error)
      }
    }
  }

  private suspend fun runCompositionTransformer(
    context: android.content.Context,
    composition: Composition,
    outputPath: String
  ) = suspendCancellableCoroutine<Unit> { continuation ->
    Handler(Looper.getMainLooper()).post {
      val transformer = Transformer.Builder(context)
        .setVideoMimeType(MimeTypes.VIDEO_H264)
        .setAudioMimeType(MimeTypes.AUDIO_AAC)
        .addListener(object : Transformer.Listener {
          override fun onCompleted(comp: Composition, exportResult: ExportResult) {
            if (continuation.isActive) {
              continuation.resume(Unit)
            }
          }

          override fun onError(
            comp: Composition,
            exportResult: ExportResult,
            exportException: ExportException
          ) {
            if (continuation.isActive) {
              continuation.resumeWithException(exportException)
            }
          }
        })
        .build()

      continuation.invokeOnCancellation {
        Handler(Looper.getMainLooper()).post { transformer.cancel() }
      }
      val handler = Handler(Looper.getMainLooper())
      val holder = androidx.media3.transformer.ProgressHolder()
      val poll = object : Runnable {
        override fun run() {
          if (!continuation.isActive) return
          if (cancelRequested) {
            transformer.cancel()
            continuation.resumeWithException(IllegalStateException("Export annulé"))
            return
          }
          if (transformer.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) {
            progress = holder.progress
          }
          handler.postDelayed(this, 150)
        }
      }
      try {
        transformer.start(composition, outputPath)
        handler.post(poll)
      } catch (e: Exception) {
        if (continuation.isActive) continuation.resumeWithException(e)
      }
    }
  }

  private fun probeOutput(file: File, fallbackWidth: Int, fallbackHeight: Int, fallbackDurationMs: Int): Map<String, Any> {
    val retriever = MediaMetadataRetriever()
    return try {
      retriever.setDataSource(file.absolutePath)
      val durationMs = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toIntOrNull()
        ?: fallbackDurationMs
      val width = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull()
        ?: fallbackWidth
      val height = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull()
        ?: fallbackHeight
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
}
