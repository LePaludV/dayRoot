import {
  DomainError,
  type ClipMediaMetadata,
  type DeleteConfirmation,
  type LocalClipFileEntry,
} from '../../domain/models.ts';
import type { StorageAdapter } from '../../domain/ports.ts';

export interface InMemoryStoredFile {
  readonly uri: string;
  readonly metadata: ClipMediaMetadata;
  readonly modifiedAt: number;
}

/**
 * Adaptateur de stockage en mémoire pour tester le flux `staging -> verify -> commit`
 * sans dépendance native ni accès disque externe.
 */
export class InMemoryStorageAdapter implements StorageAdapter {
  readonly kind = 'in-memory' as const;
  private rootAccess = true;
  private readonly stagingDir = 'memory://staging';
  private readonly rootFiles = new Map<string, InMemoryStoredFile>();
  private readonly stagingFiles = new Map<string, ClipMediaMetadata>();
  readonly removedStagingUris: string[] = [];
  readonly deletedFilenames: string[] = [];

  setRootAccess(granted: boolean): void {
    this.rootAccess = granted;
  }

  seedStagingFile(uri: string, metadata: ClipMediaMetadata): void {
    this.stagingFiles.set(uri, metadata);
  }

  seedRootFile(filename: string, metadata: ClipMediaMetadata, modifiedAt = 0): void {
    this.rootFiles.set(filename, {
      uri: `memory://root/${filename}`,
      metadata,
      modifiedAt,
    });
  }

  getRootFile(filename: string): InMemoryStoredFile | null {
    return this.rootFiles.get(filename) ?? null;
  }

  hasStagingFile(uri: string): boolean {
    return this.stagingFiles.has(uri);
  }

  async hasPersistentRootAccess(): Promise<boolean> {
    return this.rootAccess;
  }

  async getStagingDir(): Promise<string> {
    return this.stagingDir;
  }

  async listClipFiles(): Promise<readonly LocalClipFileEntry[]> {
    const entries: LocalClipFileEntry[] = [];
    for (const [name, file] of this.rootFiles.entries()) {
      entries.push({
        uri: file.uri,
        name,
        sizeBytes: file.metadata.sizeBytes,
        sha256: file.metadata.sha256,
        durationMs: file.metadata.durationMs,
        modifiedAt: file.modifiedAt,
      });
    }
    return entries;
  }

  async existsInRoot(filename: string): Promise<boolean> {
    return this.rootFiles.has(filename);
  }

  async probeFile(fileUri: string): Promise<ClipMediaMetadata> {
    const staged = this.stagingFiles.get(fileUri);
    if (staged !== undefined) {
      return staged;
    }
    for (const file of this.rootFiles.values()) {
      if (file.uri === fileUri) {
        return file.metadata;
      }
    }
    throw new DomainError(
      'STAGING_VERIFICATION_FAILED',
      `Fichier introuvable lors du probe : ${fileUri}.`,
    );
  }

  async commitFileAtomically(stagingUri: string, targetFilename: string): Promise<string> {
    if (this.rootFiles.has(targetFilename)) {
      throw new DomainError(
        'FILE_ALREADY_EXISTS',
        `Le fichier "${targetFilename}" existe déjà dans le dossier racine.`,
      );
    }

    const staged = this.stagingFiles.get(stagingUri);
    if (staged === undefined) {
      throw new DomainError(
        'STAGING_VERIFICATION_FAILED',
        `Fichier de staging introuvable : ${stagingUri}.`,
      );
    }

    const targetUri = `memory://root/${targetFilename}`;
    this.rootFiles.set(targetFilename, {
      uri: targetUri,
      metadata: staged,
      modifiedAt: Date.now(),
    });
    return targetUri;
  }

  async removeStagingFile(stagingUri: string): Promise<void> {
    this.removedStagingUris.push(stagingUri);
    this.stagingFiles.delete(stagingUri);
  }

  async deleteClipFile(filename: string, confirmation: DeleteConfirmation): Promise<void> {
    if (!confirmation.confirmedByUser || confirmation.filename !== filename) {
      throw new DomainError(
        'DELETE_CONFIRMATION_REQUIRED',
        'Suppression de fichier refusée sans confirmation explicite.',
      );
    }
    this.rootFiles.delete(filename);
    this.deletedFilenames.push(filename);
  }
}

export interface NativeAndroidSafConfig {
  /** URI `content://` renvoyée par `ACTION_OPEN_DOCUMENT_TREE`. */
  readonly treeUri: string;
  /** Dossier de cache natif (`cacheDir/staging`). */
  readonly stagingDir: string;
}

/**
 * Pont natif Android SAF (Sprint 1b — module Kotlin à lier dans le custom dev build).
 *
 * Exigences natives obligatoires :
 * 1. Appeler `contentResolver.takePersistableUriPermission(treeUri, READ | WRITE)`.
 * 2. Ne jamais passer directement un URI `content://` à FFmpeg : toujours passer par `stagingDir`.
 * 3. Vérifier taille + `sha256` avant d'écrire via `DocumentsContract.createDocument`.
 */
export class AndroidSafStorageAdapterStub implements StorageAdapter {
  readonly kind = 'android-saf' as const;
  private readonly config: NativeAndroidSafConfig;

  constructor(config: NativeAndroidSafConfig) {
    this.config = config;
  }

  async hasPersistentRootAccess(): Promise<boolean> {
    // Stub non lié : ne jamais annoncer un accès persistant avant implémentation Kotlin SAF.
    return false;
  }

  async getStagingDir(): Promise<string> {
    return this.config.stagingDir;
  }

  async listClipFiles(): Promise<readonly LocalClipFileEntry[]> {
    throw new DomainError(
      'NOT_IMPLEMENTED',
      'Module natif Android SAF non lié (Sprint 1b).',
    );
  }

  async existsInRoot(_filename: string): Promise<boolean> {
    throw new DomainError(
      'NOT_IMPLEMENTED',
      'Module natif Android SAF non lié (Sprint 1b).',
    );
  }

  async probeFile(_fileUri: string): Promise<ClipMediaMetadata> {
    throw new DomainError(
      'NOT_IMPLEMENTED',
      'Module natif Android SAF non lié (Sprint 1b).',
    );
  }

  async commitFileAtomically(_stagingUri: string, _targetFilename: string): Promise<string> {
    throw new DomainError(
      'NOT_IMPLEMENTED',
      'Module natif Android SAF non lié (Sprint 1b).',
    );
  }

  async removeStagingFile(_stagingUri: string): Promise<void> {
    throw new DomainError(
      'NOT_IMPLEMENTED',
      'Module natif Android SAF non lié (Sprint 1b).',
    );
  }

  async deleteClipFile(_filename: string, confirmation: DeleteConfirmation): Promise<void> {
    if (!confirmation.confirmedByUser) {
      throw new DomainError(
        'DELETE_CONFIRMATION_REQUIRED',
        'Confirmation utilisateur explicite requise.',
      );
    }
    throw new DomainError(
      'NOT_IMPLEMENTED',
      'Module natif Android SAF non lié (Sprint 1b).',
    );
  }
}

export interface NativeIosBookmarkConfig {
  /** Données bookmark persistées encodées en base64 (résolues via `URL(resolvingBookmarkData:)`). */
  readonly bookmarkDataBase64: string;
  /** Dossier de cache natif (`Caches/staging`). */
  readonly stagingDir: string;
}

/**
 * Pont natif iOS Security-Scoped Bookmark (Sprint 1b — module Swift à lier dans le custom dev build).
 *
 * Exigences natives obligatoires :
 * 1. Résoudre `bookmarkData` et rafraîchir si `bookmarkDataIsStale == true`.
 * 2. Encapsuler chaque accès dans `startAccessingSecurityScopedResource()` /
 *    `defer { stopAccessingSecurityScopedResource() }`.
 * 3. Utiliser `NSFileCoordinator` pour la lecture/écriture atomique face aux clients cloud tiers.
 */
export class IosBookmarkStorageAdapterStub implements StorageAdapter {
  readonly kind = 'ios-bookmark' as const;
  private readonly config: NativeIosBookmarkConfig;

  constructor(config: NativeIosBookmarkConfig) {
    this.config = config;
  }

  async hasPersistentRootAccess(): Promise<boolean> {
    // Stub non lié : ne jamais annoncer un accès persistant avant implémentation Swift bookmark.
    return false;
  }

  async getStagingDir(): Promise<string> {
    return this.config.stagingDir;
  }

  async listClipFiles(): Promise<readonly LocalClipFileEntry[]> {
    throw new DomainError(
      'NOT_IMPLEMENTED',
      'Module natif iOS Security-Scoped Bookmark non lié (Sprint 1b).',
    );
  }

  async existsInRoot(_filename: string): Promise<boolean> {
    throw new DomainError(
      'NOT_IMPLEMENTED',
      'Module natif iOS Security-Scoped Bookmark non lié (Sprint 1b).',
    );
  }

  async probeFile(_fileUri: string): Promise<ClipMediaMetadata> {
    throw new DomainError(
      'NOT_IMPLEMENTED',
      'Module natif iOS Security-Scoped Bookmark non lié (Sprint 1b).',
    );
  }

  async commitFileAtomically(_stagingUri: string, _targetFilename: string): Promise<string> {
    throw new DomainError(
      'NOT_IMPLEMENTED',
      'Module natif iOS Security-Scoped Bookmark non lié (Sprint 1b).',
    );
  }

  async removeStagingFile(_stagingUri: string): Promise<void> {
    throw new DomainError(
      'NOT_IMPLEMENTED',
      'Module natif iOS Security-Scoped Bookmark non lié (Sprint 1b).',
    );
  }

  async deleteClipFile(_filename: string, confirmation: DeleteConfirmation): Promise<void> {
    if (!confirmation.confirmedByUser) {
      throw new DomainError(
        'DELETE_CONFIRMATION_REQUIRED',
        'Confirmation utilisateur explicite requise.',
      );
    }
    throw new DomainError(
      'NOT_IMPLEMENTED',
      'Module natif iOS Security-Scoped Bookmark non lié (Sprint 1b).',
    );
  }
}
