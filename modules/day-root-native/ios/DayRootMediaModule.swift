import AVFoundation
import CoreImage
import CoreMedia
import CoreVideo
import CryptoKit
import ExpoModulesCore
import Foundation
import UIKit
import Photos

/**
 * Module Expo natif iOS — Pipeline média dédié **AVFoundation** (sans ffmpeg-kit).
 *
 * Profil normalisé commun (piloté par `VideoProfile`) :
 * - MP4 (`shouldOptimizeForNetworkUse = true` / `+faststart`)
 * - H.264, `width × height` (portrait 1080×1920 ou paysage 1920×1080), `30 fps`
 * - Audio AAC 48 kHz stéréo (piste silence PCM générée si photo ou vidéo source muette)
 */
public final class DayRootMediaModule: Module {
  private let filmLock = NSLock()
  private var film: AVAssetExportSession?
  private var cancelled = false

  private func withFilmLock<T>(_ body: () -> T) -> T {
    filmLock.lock()
    defer { filmLock.unlock() }
    return body()
  }

  public func definition() -> ModuleDefinition {
    Name("DayRootMedia")
    Function("prepareFilm") { self.withFilmLock { self.cancelled = false } }
    Function("filmProgress") { () -> Int in
      self.withFilmLock { self.film.map { Int($0.progress * 100) } ?? -1 }
    }
    Function("cancelFilm") {
      let current = self.withFilmLock { self.cancelled = true; return self.film }
      current?.cancelExport()
    }
    AsyncFunction("saveFilm") { (path: String) async throws -> Void in
      let file = URL(fileURLWithPath: path).resolvingSymlinksInPath()
      let cache = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: false)
      guard file.deletingLastPathComponent().path == cache.appendingPathComponent("staging").resolvingSymlinksInPath().path,
            file.lastPathComponent.hasPrefix("compilation_"), file.pathExtension == "mp4" else {
        throw Self.makeError(32, "Film introuvable")
      }
      let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
      guard status == .authorized || status == .limited else {
        throw Self.makeError(33, "Autorise l’ajout de vidéos à Photos dans les réglages.")
      }
      try await PHPhotoLibrary.shared().performChanges {
        PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: file)
      }
    }

    Constants([
      "backend": "avfoundation"
    ])

    AsyncFunction("trimVideo1s") { (request: [String: Any]) async throws -> [String: Any] in
      guard
        let inputUri = request["inputUri"] as? String,
        let startSec = request["startSec"] as? Double,
        let outputStagingUri = request["outputStagingUri"] as? String,
        let profile = request["profile"] as? [String: Any]
      else {
        throw Self.makeError(1, "Paramètres trimVideo1s invalides")
      }

      let targetWidth = (profile["width"] as? Int) ?? 1080
      let targetHeight = (profile["height"] as? Int) ?? 1920
      let targetFps = Int32((profile["fps"] as? Int) ?? 30)
      let targetDurationSec = ((profile["durationMs"] as? Double) ?? 1000.0) / 1000.0

      let edit = profile["edit"] as? [String: Any]
      let sourceUrl = Self.normalizeFileUrl(inputUri)
      let outputUrl = Self.normalizeFileUrl(outputStagingUri)
      let asset = AVURLAsset(url: sourceUrl)
      let assetDuration = try await asset.load(.duration)
      let totalSec = CMTimeGetSeconds(assetDuration)
      let safeStart = max(0.0, min(startSec, max(0.0, totalSec - targetDurationSec)))
      let range = CMTimeRange(
        start: CMTime(seconds: safeStart, preferredTimescale: 600),
        duration: CMTime(seconds: targetDurationSec, preferredTimescale: 600)
      )

      let composition = AVMutableComposition()
      guard
        let sourceVideo = try await asset.loadTracks(withMediaType: .video).first,
        let compVideo = composition.addMutableTrack(
          withMediaType: .video,
          preferredTrackID: kCMPersistentTrackID_Invalid
        )
      else {
        throw Self.makeError(2, "Piste vidéo source introuvable")
      }
      try compVideo.insertTimeRange(range, of: sourceVideo, at: .zero)

      let preferredTransform = try await sourceVideo.load(.preferredTransform)
      let naturalSize = try await sourceVideo.load(.naturalSize)
      let videoComposition = Self.buildNormalizedVideoComposition(
        track: compVideo,
        naturalSize: naturalSize,
        preferredTransform: preferredTransform,
        targetSize: CGSize(width: targetWidth, height: targetHeight),
        fps: targetFps,
        duration: range.duration, edit: edit
      )

      var hasAudioTrack = false
      if edit?["muted"] as? Bool != true, let sourceAudio = try await asset.loadTracks(withMediaType: .audio).first,
         let compAudio = composition.addMutableTrack(
           withMediaType: .audio,
           preferredTrackID: kCMPersistentTrackID_Invalid
         ) {
        try compAudio.insertTimeRange(range, of: sourceAudio, at: .zero)
        hasAudioTrack = true
      }

      if !hasAudioTrack {
        // Garantit la compatibilité de concaténation même pour une vidéo source muette.
        let silentTempUrl = FileManager.default.temporaryDirectory
          .appendingPathComponent("silence_\(UUID().uuidString).caf")
        defer { try? FileManager.default.removeItem(at: silentTempUrl) }
        try Self.writeSilentAudioFile(url: silentTempUrl, durationSec: targetDurationSec)
        let silentAsset = AVURLAsset(url: silentTempUrl)
        if let silentTrack = try await silentAsset.loadTracks(withMediaType: .audio).first,
           let compAudio = composition.addMutableTrack(
             withMediaType: .audio,
             preferredTrackID: kCMPersistentTrackID_Invalid
           ) {
          try compAudio.insertTimeRange(
            CMTimeRange(start: .zero, duration: range.duration),
            of: silentTrack,
            at: .zero
          )
          hasAudioTrack = true
        }
      }

      try Self.removeIfExists(outputUrl)
      try await Self.exportMp4(
        composition: composition,
        videoComposition: videoComposition,
        outputUrl: outputUrl
      )

      return try Self.probeOutput(
        url: outputUrl,
        width: targetWidth,
        height: targetHeight,
        durationMs: Int((targetDurationSec * 1000.0).rounded()),
        hasAudio: hasAudioTrack
      )
    }

    AsyncFunction("photoToClip1s") { (request: [String: Any]) async throws -> [String: Any] in
      guard
        let inputUri = request["inputUri"] as? String,
        let outputStagingUri = request["outputStagingUri"] as? String,
        let profile = request["profile"] as? [String: Any]
      else {
        throw Self.makeError(10, "Paramètres photoToClip1s invalides")
      }

      let targetWidth = (profile["width"] as? Int) ?? 1080
      let targetHeight = (profile["height"] as? Int) ?? 1920
      let fps = (profile["fps"] as? Int) ?? 30
      let durationMs = (profile["durationMs"] as? Int) ?? 1000
      let durationSec = Double(durationMs) / 1000.0
      let zoomStart = (profile["photoZoomStart"] as? Double) ?? 1.0
      let zoomEnd = (profile["photoZoomEnd"] as? Double) ?? 1.12

      let photoUrl = Self.normalizeFileUrl(inputUri)
      guard let sourceImage = CIImage(contentsOf: photoUrl, options: [.applyOrientationProperty: true]) else {
        throw Self.makeError(11, "Impossible de charger l'image source")
      }

      let outputUrl = Self.normalizeFileUrl(outputStagingUri)
      let videoOnlyUrl = FileManager.default.temporaryDirectory
        .appendingPathComponent("photo_video_\(UUID().uuidString).mp4")
      let silentUrl = FileManager.default.temporaryDirectory
        .appendingPathComponent("photo_silence_\(UUID().uuidString).caf")
      defer {
        try? FileManager.default.removeItem(at: videoOnlyUrl)
        try? FileManager.default.removeItem(at: silentUrl)
      }

      try Self.renderPhotoZoomVideo(
        ciImage: sourceImage,
        outputUrl: videoOnlyUrl,
        width: targetWidth,
        height: targetHeight,
        fps: fps,
        durationSec: durationSec,
        zoomStart: zoomStart,
        zoomEnd: zoomEnd, edit: profile["edit"] as? [String: Any]
      )
      try Self.writeSilentAudioFile(url: silentUrl, durationSec: durationSec)

      // Mux vidéo zoom/pan + piste audio silence 48 kHz stéréo en MP4 +faststart.
      let composition = AVMutableComposition()
      let videoAsset = AVURLAsset(url: videoOnlyUrl)
      let audioAsset = AVURLAsset(url: silentUrl)
      let totalRange = CMTimeRange(
        start: .zero,
        duration: CMTime(seconds: durationSec, preferredTimescale: 600)
      )

      guard
        let srcVideo = try await videoAsset.loadTracks(withMediaType: .video).first,
        let dstVideo = composition.addMutableTrack(
          withMediaType: .video,
          preferredTrackID: kCMPersistentTrackID_Invalid
        ),
        let srcAudio = try await audioAsset.loadTracks(withMediaType: .audio).first,
        let dstAudio = composition.addMutableTrack(
          withMediaType: .audio,
          preferredTrackID: kCMPersistentTrackID_Invalid
        )
      else {
        throw Self.makeError(12, "Échec création des pistes de muxing photo")
      }

      try dstVideo.insertTimeRange(totalRange, of: srcVideo, at: .zero)
      try dstAudio.insertTimeRange(totalRange, of: srcAudio, at: .zero)

      try Self.removeIfExists(outputUrl)
      try await Self.exportMp4(composition: composition, videoComposition: nil, outputUrl: outputUrl)

      return try Self.probeOutput(
        url: outputUrl,
        width: targetWidth,
        height: targetHeight,
        durationMs: durationMs,
        hasAudio: true
      )
    }

    AsyncFunction("compileClips") { (request: [String: Any]) async throws -> [String: Any] in
      guard
        let uris = request["localClipUris"] as? [String],
        !uris.isEmpty,
        let outputStagingUri = request["outputStagingUri"] as? String,
        let profile = request["profile"] as? [String: Any]
      else {
        throw Self.makeError(20, "Paramètres compileClips invalides")
      }

      let targetWidth = (profile["width"] as? Int) ?? 1080
      let targetHeight = (profile["height"] as? Int) ?? 1920
      let composition = AVMutableComposition()
      guard
        let compVideo = composition.addMutableTrack(
          withMediaType: .video,
          preferredTrackID: kCMPersistentTrackID_Invalid
        ),
        let compAudio = composition.addMutableTrack(
          withMediaType: .audio,
          preferredTrackID: kCMPersistentTrackID_Invalid
        )
      else {
        throw Self.makeError(21, "Impossible de créer les pistes de compilation")
      }

      var cursor = CMTime.zero
      defer { self.withFilmLock { self.film = nil } }
      for uri in uris {
        if self.withFilmLock({ self.cancelled }) { throw Self.makeError(34, "Export annulé") }
        let asset = AVURLAsset(url: Self.normalizeFileUrl(uri))
        let duration = CMTimeMinimum(try await asset.load(.duration), CMTime(seconds: 1, preferredTimescale: 600))
        let range = CMTimeRange(start: .zero, duration: duration)

        if let videoTrack = try await asset.loadTracks(withMediaType: .video).first {
          try compVideo.insertTimeRange(range, of: videoTrack, at: cursor)
        }
        if let audioTrack = try await asset.loadTracks(withMediaType: .audio).first {
          try compAudio.insertTimeRange(range, of: audioTrack, at: cursor)
        }
        cursor = CMTimeAdd(cursor, duration)
      }

      let outputUrl = Self.normalizeFileUrl(outputStagingUri)
      try Self.removeIfExists(outputUrl)
      try await Self.exportMp4(composition: composition, videoComposition: nil, outputUrl: outputUrl) { session in
        let stop = self.withFilmLock { self.film = session; return self.cancelled }
        if stop { throw Self.makeError(34, "Export annulé") }
      }

      let totalDurationMs = Int((CMTimeGetSeconds(cursor) * 1000.0).rounded())
      return try Self.probeOutput(
        url: outputUrl,
        width: targetWidth,
        height: targetHeight,
        durationMs: max(1, totalDurationMs),
        hasAudio: true
      )
    }
  }

  private static func renderPhotoZoomVideo(
    ciImage: CIImage,
    outputUrl: URL,
    width: Int,
    height: Int,
    fps: Int,
    durationSec: Double,
    zoomStart: Double,
    zoomEnd: Double, edit: [String: Any]?
  ) throws {
    let writer = try AVAssetWriter(outputURL: outputUrl, fileType: .mp4)
    let videoSettings: [String: Any] = [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: width,
      AVVideoHeightKey: height,
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: 4_500_000,
        AVVideoExpectedSourceFrameRateKey: fps
      ]
    ]
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings)
    input.expectsMediaDataInRealTime = false

    let attrs: [String: Any] = [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey as String: width,
      kCVPixelBufferHeightKey as String: height
    ]
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(
      assetWriterInput: input,
      sourcePixelBufferAttributes: attrs
    )

    guard writer.canAdd(input) else {
      throw makeError(13, "AVAssetWriter ne peut pas ajouter l'entrée vidéo")
    }
    writer.add(input)
    writer.startWriting()
    writer.startSession(atSourceTime: .zero)

    let ciContext = CIContext()
    let totalFrames = max(1, Int((durationSec * Double(fps)).rounded()))
    let targetRect = CGRect(x: 0, y: 0, width: width, height: height)

    let baseScale = max(
      Double(width) / max(1.0, Double(ciImage.extent.width)),
      Double(height) / max(1.0, Double(ciImage.extent.height))
    )

    for frameIndex in 0..<totalFrames {
      while !input.isReadyForMoreMediaData {
        Thread.sleep(forTimeInterval: 0.002)
      }

      guard let pool = adaptor.pixelBufferPool else {
        throw makeError(14, "PixelBufferPool indisponible")
      }
      var pixelBufferOpt: CVPixelBuffer?
      CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pixelBufferOpt)
      guard let pixelBuffer = pixelBufferOpt else {
        throw makeError(15, "Échec allocation CVPixelBuffer")
      }

      let progress = totalFrames > 1 ? Double(frameIndex) / Double(totalFrames - 1) : 0.0
      let zoom = zoomStart + (zoomEnd - zoomStart) * progress
      let scale = baseScale * zoom * (edit?["zoom"] as? Double ?? 1)

      let scaledWidth = Double(ciImage.extent.width) * scale
      let scaledHeight = Double(ciImage.extent.height) * scale
      let tx = (Double(width) - scaledWidth) / 2.0 - Double(ciImage.extent.origin.x) * scale + Double(width) * (edit?["x"] as? Double ?? 0)
      let ty = (Double(height) - scaledHeight) / 2.0 - Double(ciImage.extent.origin.y) * scale - Double(height) * (edit?["y"] as? Double ?? 0)

      let transform = CGAffineTransform(translationX: tx, y: ty)
        .scaledBy(x: scale, y: scale)
      let frameImage = ciImage.transformed(by: transform).cropped(to: targetRect)
      ciContext.render(frameImage, to: pixelBuffer)

      let pts = CMTime(value: Int64(frameIndex), timescale: Int32(fps))
      adaptor.append(pixelBuffer, withPresentationTime: pts)
    }

    input.markAsFinished()
    let semaphore = DispatchSemaphore(value: 0)
    writer.finishWriting { semaphore.signal() }
    semaphore.wait()

    if writer.status != .completed {
      throw writer.error ?? makeError(16, "Échec AVAssetWriter pour photoToClip1s")
    }
  }

  private static func writeSilentAudioFile(url: URL, durationSec: Double) throws {
    let sampleRate = 48_000.0
    let channels: AVAudioChannelCount = 2
    guard let format = AVAudioFormat(
      commonFormat: .pcmFormatFloat32,
      sampleRate: sampleRate,
      channels: channels,
      interleaved: false
    ) else {
      throw makeError(17, "Format audio silence invalide")
    }

    let frameCount = AVAudioFrameCount((sampleRate * durationSec).rounded())
    guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frameCount) else {
      throw makeError(18, "Impossible d'allouer le buffer audio silence")
    }
    buffer.frameLength = frameCount
    let audioFile = try AVAudioFile(forWriting: url, settings: format.settings)
    try audioFile.write(from: buffer)
  }

  private static func buildNormalizedVideoComposition(
    track: AVMutableCompositionTrack,
    naturalSize: CGSize,
    preferredTransform: CGAffineTransform,
    targetSize: CGSize,
    fps: Int32,
    duration: CMTime, edit: [String: Any]?
  ) -> AVMutableVideoComposition {
    let orientedRect = CGRect(origin: .zero, size: naturalSize).applying(preferredTransform)
    let orientedWidth = max(1.0, abs(orientedRect.width))
    let orientedHeight = max(1.0, abs(orientedRect.height))
    let scale = max(targetSize.width / orientedWidth, targetSize.height / orientedHeight) * CGFloat(edit?["zoom"] as? Double ?? 1)

    let tx = (targetSize.width - orientedWidth * scale) / 2.0 - orientedRect.origin.x * scale + targetSize.width * CGFloat(edit?["x"] as? Double ?? 0)
    let ty = (targetSize.height - orientedHeight * scale) / 2.0 - orientedRect.origin.y * scale + targetSize.height * CGFloat(edit?["y"] as? Double ?? 0)
    let finalTransform = preferredTransform
      .concatenating(CGAffineTransform(scaleX: scale, y: scale))
      .concatenating(CGAffineTransform(translationX: tx, y: ty))

    let layerInstruction = AVMutableVideoCompositionLayerInstruction(assetTrack: track)
    layerInstruction.setTransform(finalTransform, at: .zero)

    let instruction = AVMutableVideoCompositionInstruction()
    instruction.timeRange = CMTimeRange(start: .zero, duration: duration)
    instruction.layerInstructions = [layerInstruction]

    let videoComp = AVMutableVideoComposition()
    videoComp.renderSize = targetSize
    videoComp.frameDuration = CMTime(value: 1, timescale: fps)
    videoComp.instructions = [instruction]
    return videoComp
  }

  private static func exportMp4(
    composition: AVMutableComposition,
    videoComposition: AVMutableVideoComposition?,
    outputUrl: URL,
    prepare: ((AVAssetExportSession) throws -> Void)? = nil
  ) async throws {
    guard let exporter = AVAssetExportSession(
      asset: composition,
      presetName: AVAssetExportPresetHighestQuality
    ) else {
      throw makeError(30, "Impossible de créer AVAssetExportSession")
    }
    exporter.outputURL = outputUrl
    exporter.outputFileType = .mp4
    exporter.shouldOptimizeForNetworkUse = true
    if let videoComposition {
      exporter.videoComposition = videoComposition
    }
    try prepare?(exporter)
    await exporter.export()
    guard exporter.status == .completed else {
      throw exporter.error ?? makeError(31, "Échec export MP4 AVFoundation")
    }
  }

  private static func probeOutput(
    url: URL,
    width: Int,
    height: Int,
    durationMs: Int,
    hasAudio: Bool
  ) throws -> [String: Any] {
    let data = try Data(contentsOf: url)
    let digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    return [
      "sha256": digest,
      "sizeBytes": data.count,
      "durationMs": durationMs,
      "width": width,
      "height": height,
      "hasAudio": hasAudio
    ]
  }

  private static func normalizeFileUrl(_ raw: String) -> URL {
    if raw.hasPrefix("file://"), let url = URL(string: raw) {
      return url
    }
    return URL(fileURLWithPath: raw)
  }

  private static func removeIfExists(_ url: URL) throws {
    if FileManager.default.fileExists(atPath: url.path) {
      try FileManager.default.removeItem(at: url)
    }
  }

  private static func makeError(_ code: Int, _ message: String) -> NSError {
    NSError(domain: "DayRootMedia", code: code, userInfo: [NSLocalizedDescriptionKey: message])
  }
}
