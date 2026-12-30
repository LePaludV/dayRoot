import AVFoundation
import CryptoKit
import ExpoModulesCore
import Foundation
import UIKit
import UserNotifications
import UniformTypeIdentifiers

/**
 * Module Expo natif iOS — Accès dossier local via **Security-Scoped Bookmark**.
 *
 * Invariants :
 * - Toujours encadrer les opérations par `startAccessingSecurityScopedResource()` /
 *   `defer { stopAccessingSecurityScopedResource() }`.
 * - Utiliser `NSFileCoordinator` face aux clients cloud tiers.
 * - Ne jamais écraser un fichier existant lors de `commitFileAtomically`.
 */
public final class DayRootStorageModule: Module {
  private var activeUrls: [String: URL] = [:]
  private var pickerDelegate: FolderPickerDelegate?

  public func definition() -> ModuleDefinition {
    Name("DayRootStorage")
    AsyncFunction("keepLocalVersion") { (folder: String, name: String, target: String, hash: String) throws -> Bool in
      guard let root = Self.resolveBookmarkUrl(folder), root.startAccessingSecurityScopedResource() else {
        throw NSError(domain: "DayRootStorage", code: 2)
      }
      defer { root.stopAccessingSecurityScopedResource() }
      let source = root.appendingPathComponent(name)
      guard source.lastPathComponent == name, root.appendingPathComponent(target).lastPathComponent == target,
            try Self.sha256Hex(for: source) == hash else { throw NSError(domain: "DayRootStorage", code: 3) }
      try FileManager.default.moveItem(at: source, to: root.appendingPathComponent(target))
      return true
    }
    AsyncFunction("setReminder") { (minute: Int, filled: [String], request: Bool) async throws -> Bool in
      let center = UNUserNotificationCenter.current()
      let prefix = "dayroot.daily."
      let pending = await center.pendingNotificationRequests()
      let old = pending.map { $0.identifier }.filter { $0.hasPrefix(prefix) }
      let delivered = await center.deliveredNotifications()
      center.removeDeliveredNotifications(withIdentifiers: delivered.map { $0.request.identifier }.filter { $0.hasPrefix(prefix) })
      if minute < 0 {
        center.removePendingNotificationRequests(withIdentifiers: old)
        return true
      }
      if request {
        _ = try await center.requestAuthorization(options: [.alert, .sound])
      }
      let settings = await center.notificationSettings()
      guard [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus) else {
        center.removePendingNotificationRequests(withIdentifiers: old)
        return false
      }
      let calendar = Calendar(identifier: .gregorian)
      let now = Date()
      let content = UNMutableNotificationContent()
      content.title = "Day Root"
      content.body = "Quelle seconde veux-tu garder aujourd’hui ?"
      content.sound = .default
      var planned = [UNNotificationRequest]()
      for offset in 0..<60 {
        guard let day = calendar.date(byAdding: .day, value: offset, to: now) else { continue }
        var parts = calendar.dateComponents([.year, .month, .day], from: day)
        parts.hour = minute / 60
        parts.minute = minute % 60
        let iso = String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!)
        guard !filled.contains(iso), let date = calendar.date(from: parts), date > now else { continue }
        let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
        planned.append(UNNotificationRequest(identifier: prefix + iso, content: content, trigger: trigger))
      }
      let ids = Set(planned.map { $0.identifier })
      center.removePendingNotificationRequests(withIdentifiers: old.filter { !ids.contains($0) })
      for item in planned { try await center.add(item) }
      return true
    }

    AsyncFunction("getStagingDir") { () throws -> String in
      let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      let staging = caches.appendingPathComponent("staging", isDirectory: true)
      try FileManager.default.createDirectory(at: staging, withIntermediateDirectories: true)
      return staging.path
    }

    AsyncFunction("pickRootFolder") { (promise: Promise) in
      DispatchQueue.main.async {
        guard let presenter = Self.topViewController() else {
          promise.reject("NO_PRESENTER", "Aucun contrôleur de vue actif pour ouvrir Files.")
          return
        }

        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
        picker.allowsMultipleSelection = false

        let delegate = FolderPickerDelegate { [weak self] url in
          self?.pickerDelegate = nil
          guard let url else {
            promise.resolve(nil)
            return
          }
          guard url.startAccessingSecurityScopedResource() else {
            promise.reject("SCOPE_DENIED", "Impossible d'accéder au dossier sélectionné.")
            return
          }
          defer { url.stopAccessingSecurityScopedResource() }

          do {
            let bookmark = try url.bookmarkData(
              options: .minimalBookmark,
              includingResourceValuesForKeys: nil,
              relativeTo: nil
            )
            promise.resolve([
              "rootRef": bookmark.base64EncodedString(),
              "label": url.lastPathComponent
            ])
          } catch {
            promise.reject("BOOKMARK_ERROR", error.localizedDescription)
          }
        }

        self.pickerDelegate = delegate
        picker.delegate = delegate
        presenter.present(picker, animated: true)
      }
    }

    AsyncFunction("hasPersistentAccess") { (bookmarkBase64: String) -> Bool in
      guard let url = Self.resolveBookmarkUrl(bookmarkBase64) else {
        return false
      }
      guard url.startAccessingSecurityScopedResource() else { return false }
      defer { url.stopAccessingSecurityScopedResource() }
      return FileManager.default.fileExists(atPath: url.path)
    }

    AsyncFunction("beginScopedAccess") { (bookmarkBase64: String) throws -> String in
      guard let url = Self.resolveBookmarkUrl(bookmarkBase64) else {
        throw NSError(
          domain: "DayRootStorage",
          code: 1,
          userInfo: [NSLocalizedDescriptionKey: "Bookmark base64 invalide ou révoqué"]
        )
      }
      guard url.startAccessingSecurityScopedResource() else {
        throw NSError(
          domain: "DayRootStorage",
          code: 2,
          userInfo: [NSLocalizedDescriptionKey: "Accès security-scoped refusé"]
        )
      }
      let token = UUID().uuidString
      self.activeUrls[token] = url
      return token
    }

    AsyncFunction("endScopedAccess") { (token: String) in
      if let url = self.activeUrls.removeValue(forKey: token) {
        url.stopAccessingSecurityScopedResource()
      }
    }

    AsyncFunction("listClipFiles") { (bookmarkBase64: String, includeChecksums: Bool) throws -> [[String: Any]] in
      guard let rootUrl = Self.resolveBookmarkUrl(bookmarkBase64) else {
        throw NSError(
          domain: "DayRootStorage",
          code: 10,
          userInfo: [NSLocalizedDescriptionKey: "Bookmark invalide pour listClipFiles"]
        )
      }
      guard rootUrl.startAccessingSecurityScopedResource() else {
        throw NSError(
          domain: "DayRootStorage",
          code: 11,
          userInfo: [NSLocalizedDescriptionKey: "Accès security-scoped refusé"]
        )
      }
      defer { rootUrl.stopAccessingSecurityScopedResource() }

      let keys: Set<URLResourceKey> = [.fileSizeKey, .contentModificationDateKey, .isRegularFileKey]
      let items = try FileManager.default.contentsOfDirectory(
        at: rootUrl,
        includingPropertiesForKeys: Array(keys),
        options: [.skipsHiddenFiles]
      )

      var results: [[String: Any]] = []
      for item in items where item.pathExtension == "mp4" {
        let values = try item.resourceValues(forKeys: keys)
        guard values.isRegularFile == true else { continue }
        let modifiedMs = Int((values.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000)
        let sizeBytes = values.fileSize ?? 0
        let sha256 = includeChecksums ? (try? Self.sha256Hex(for: item)) : nil
        results.append([
          "uri": item.path,
          "name": item.lastPathComponent,
          "sizeBytes": sizeBytes,
          "sha256": sha256 as Any,
          "durationMs": 1000,
          "modifiedAt": modifiedMs
        ])
      }
      return results
    }

    AsyncFunction("existsInRoot") { (bookmarkBase64: String, filename: String) throws -> Bool in
      guard let rootUrl = Self.resolveBookmarkUrl(bookmarkBase64) else {
        return false
      }
      guard rootUrl.startAccessingSecurityScopedResource() else {
        return false
      }
      defer { rootUrl.stopAccessingSecurityScopedResource() }
      let targetUrl = rootUrl.appendingPathComponent(filename)
      return FileManager.default.fileExists(atPath: targetUrl.path)
    }

    AsyncFunction("commitFileAtomically") { (bookmarkBase64: String, stagingUri: String, targetFilename: String) throws -> String in
      guard let rootUrl = Self.resolveBookmarkUrl(bookmarkBase64) else {
        throw NSError(
          domain: "DayRootStorage",
          code: 3,
          userInfo: [NSLocalizedDescriptionKey: "Bookmark invalide"]
        )
      }
      guard rootUrl.startAccessingSecurityScopedResource() else {
        throw NSError(
          domain: "DayRootStorage",
          code: 4,
          userInfo: [NSLocalizedDescriptionKey: "Accès security-scoped refusé"]
        )
      }
      defer { rootUrl.stopAccessingSecurityScopedResource() }

      let destUrl = rootUrl.appendingPathComponent(targetFilename)
      let coordinator = NSFileCoordinator()
      var coordError: NSError?
      var copyError: Error?

      coordinator.coordinate(writingItemAt: destUrl, options: .forReplacing, error: &coordError) { url in
        if FileManager.default.fileExists(atPath: url.path) {
          copyError = NSError(
            domain: "DayRootStorage",
            code: 409,
            userInfo: [NSLocalizedDescriptionKey: "Fichier cible déjà présent"]
          )
          return
        }
        do {
          let temporary = url.deletingLastPathComponent()
            .appendingPathComponent(".dayroot-\(UUID().uuidString).partial")
          defer { try? FileManager.default.removeItem(at: temporary) }
          try FileManager.default.copyItem(at: URL(fileURLWithPath: stagingUri), to: temporary)
          try FileManager.default.moveItem(at: temporary, to: url)
        } catch {
          copyError = error
        }
      }

      if let error = coordError ?? copyError {
        throw error
      }
      return destUrl.path
    }

    AsyncFunction("removeStagingFile") { (stagingUri: String) in
      let url = URL(fileURLWithPath: stagingUri)
      if FileManager.default.fileExists(atPath: url.path) {
        try? FileManager.default.removeItem(at: url)
      }
    }

    AsyncFunction("deleteClipFile") { (bookmarkBase64: String, filename: String) throws in
      guard let rootUrl = Self.resolveBookmarkUrl(bookmarkBase64) else {
        throw NSError(
          domain: "DayRootStorage",
          code: 12,
          userInfo: [NSLocalizedDescriptionKey: "Bookmark invalide"]
        )
      }
      guard rootUrl.startAccessingSecurityScopedResource() else {
        throw NSError(
          domain: "DayRootStorage",
          code: 13,
          userInfo: [NSLocalizedDescriptionKey: "Accès security-scoped refusé"]
        )
      }
      defer { rootUrl.stopAccessingSecurityScopedResource() }

      let targetUrl = rootUrl.appendingPathComponent(filename)
      if FileManager.default.fileExists(atPath: targetUrl.path) {
        try FileManager.default.removeItem(at: targetUrl)
      }
    }

    AsyncFunction("probeFile") { (fileUri: String) async throws -> [String: Any] in
      let url = URL(fileURLWithPath: fileUri)
      let sha256 = try Self.sha256Hex(for: url)
      let attrs = try FileManager.default.attributesOfItem(atPath: url.path)
      let sizeBytes = (attrs[.size] as? NSNumber)?.intValue ?? 0

      let asset = AVURLAsset(url: url)
      let duration = try await asset.load(.duration)
      let durationMs = Int((CMTimeGetSeconds(duration) * 1000.0).rounded())
      let videoTracks = try await asset.loadTracks(withMediaType: .video)
      let audioTracks = try await asset.loadTracks(withMediaType: .audio)

      var width = 0
      var height = 0
      if let track = videoTracks.first {
        let naturalSize = try await track.load(.naturalSize)
        let transform = try await track.load(.preferredTransform)
        let transformed = naturalSize.applying(transform)
        width = Int(abs(transformed.width).rounded())
        height = Int(abs(transformed.height).rounded())
      }

      return [
        "sha256": sha256,
        "sizeBytes": sizeBytes,
        "durationMs": max(0, durationMs),
        "width": width,
        "height": height,
        "hasAudio": !audioTracks.isEmpty
      ]
    }
  }

  private static func resolveBookmarkUrl(_ bookmarkBase64: String) -> URL? {
    guard let data = Data(base64Encoded: bookmarkBase64) else {
      return nil
    }
    var isStale = false
    return try? URL(
      resolvingBookmarkData: data,
      options: [],
      relativeTo: nil,
      bookmarkDataIsStale: &isStale
    )
  }

  private static func sha256Hex(for url: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: url)
    defer { try? handle.close() }
    var hasher = SHA256()
    while autoreleasepool(invoking: {
      let chunk = handle.readData(ofLength: 64 * 1024)
      if chunk.isEmpty {
        return false
      }
      hasher.update(data: chunk)
      return true
    }) {}
    return hasher.finalize().map { String(format: "%02x", $0) }.joined()
  }

  private static func topViewController() -> UIViewController? {
    let scene = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .first { $0.activationState == .foregroundActive }
    var controller = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController
    while let presented = controller?.presentedViewController {
      controller = presented
    }
    return controller
  }
}

private final class FolderPickerDelegate: NSObject, UIDocumentPickerDelegate {
  private let onFinish: (URL?) -> Void

  init(onFinish: @escaping (URL?) -> Void) {
    self.onFinish = onFinish
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    onFinish(urls.first)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    onFinish(nil)
  }
}
