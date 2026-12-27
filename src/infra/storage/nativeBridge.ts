import {
  DomainError,
  type ClipMediaMetadata,
  type DeleteConfirmation,
  type LocalClipFileEntry,
} from '../../domain/models.ts';
import type { StorageAdapter } from '../../domain/ports.ts';

/**
 * Contrat JS <-> module natif Expo `DayRootStorage` (Swift / Kotlin).
 */
export interface DayRootStorageNativeModule {
  getStagingDir(): Promise<string>;
  hasPersistentAccess(rootRef: string): Promise<boolean>;
  /**
   * iOS : acquiert `startAccessingSecurityScopedResource()`.
   * Android : no-op après vérification de `persistedUriPermissions`.
   */
  beginScopedAccess(rootRef: string): Promise<string>;
  /**
   * iOS : libère `stopAccessingSecurityScopedResource()`.
   * Android : no-op.
   */
  endScopedAccess(sessionToken: string): Promise<void>;
  listClipFiles(rootRef: string, includeChecksums: boolean): Promise<readonly LocalClipFileEntry[]>;
  existsInRoot(rootRef: string, filename: string): Promise<boolean>;
  probeFile(fileUri: string): Promise<ClipMediaMetadata>;
  commitFileAtomically(
    rootRef: string,
    stagingUri: string,
    targetFilename: string,
  ): Promise<string>;
  removeStagingFile(stagingUri: string): Promise<void>;
  deleteClipFile(rootRef: string, filename: string): Promise<void>;
}

/**
 * Adaptateur commun pilotant le module natif `DayRootStorage` pour :
 * - Android SAF (`content://` tree URI persisté)
 * - iOS Security-Scoped Bookmark (`bookmarkData` base64 + `try/finally` scope)
 */
export class NativeScopedStorageAdapter implements StorageAdapter {
  readonly kind: 'android-saf' | 'ios-bookmark';
  private readonly rootRef: string;
  private readonly nativeModule: DayRootStorageNativeModule;

  constructor(
    kind: 'android-saf' | 'ios-bookmark',
    rootRef: string,
    nativeModule: DayRootStorageNativeModule,
  ) {
    this.kind = kind;
    this.rootRef = rootRef;
    this.nativeModule = nativeModule;
  }

  private async withScope<T>(fn: () => Promise<T>): Promise<T> {
    const token = await this.nativeModule.beginScopedAccess(this.rootRef);
    try {
      return await fn();
    } finally {
      await this.nativeModule.endScopedAccess(token);
    }
  }

  async hasPersistentRootAccess(): Promise<boolean> {
    if (this.rootRef.trim().length === 0) {
      return false;
    }
    if (this.kind === 'android-saf' && !this.rootRef.startsWith('content://')) {
      return false;
    }
    return this.nativeModule.hasPersistentAccess(this.rootRef);
  }

  async getStagingDir(): Promise<string> {
    return this.nativeModule.getStagingDir();
  }

  async listClipFiles(includeChecksums = true): Promise<readonly LocalClipFileEntry[]> {
    return this.withScope(() => this.nativeModule.listClipFiles(this.rootRef, includeChecksums));
  }

  async existsInRoot(filename: string): Promise<boolean> {
    return this.withScope(() => this.nativeModule.existsInRoot(this.rootRef, filename));
  }

  async probeFile(fileUri: string): Promise<ClipMediaMetadata> {
    return this.nativeModule.probeFile(fileUri);
  }

  async commitFileAtomically(stagingUri: string, targetFilename: string): Promise<string> {
    return this.withScope(async () => {
      const alreadyExists = await this.nativeModule.existsInRoot(this.rootRef, targetFilename);
      if (alreadyExists) {
        throw new DomainError(
          'FILE_ALREADY_EXISTS',
          `Le fichier "${targetFilename}" existe déjà : écriture atomique refusée.`,
        );
      }
      return this.nativeModule.commitFileAtomically(this.rootRef, stagingUri, targetFilename);
    });
  }

  async removeStagingFile(stagingUri: string): Promise<void> {
    await this.nativeModule.removeStagingFile(stagingUri);
  }

  async deleteClipFile(filename: string, confirmation: DeleteConfirmation): Promise<void> {
    if (!confirmation.confirmedByUser || confirmation.filename !== filename) {
      throw new DomainError(
        'DELETE_CONFIRMATION_REQUIRED',
        'Suppression refusée : confirmation utilisateur explicite requise.',
      );
    }
    await this.withScope(() => this.nativeModule.deleteClipFile(this.rootRef, filename));
  }
}
