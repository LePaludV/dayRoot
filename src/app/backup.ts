import { File, FileMode, Directory, Paths } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import * as Sharing from 'expo-sharing';
import * as Picker from 'expo-document-picker';
import { Platform, Alert } from 'react-native';
import { requireNativeModule } from 'expo';
import type { BootstrappedApp } from './bootstrap.ts';
import {
  manifest,
  writeArchive,
  readArchive,
  restorePlan,
  type Preferences,
} from '../domain/archive.ts';
import { reconcileStorageIndex } from '../domain/reconciliation.ts';
import { verifyClipMetadata } from '../domain/stagingCommit.ts';
import { allocateNextClipFilename } from '../domain/versioning.ts';
import { toExpoUri } from '../infra/cloud/expoFileTransfer.ts';
import { formatSize } from '../domain/maintenance.ts';
import type { ClipRecord } from '../domain/models.ts';

const bridge = () =>
  requireNativeModule<{
    pickRootFolder(): Promise<{ rootRef: string } | null>;
    saveArchive(folder: string, path: string): Promise<void>;
    keepLocalVersion(folder: string, name: string, target: string, hash: string): Promise<boolean>;
  }>('DayRootStorage');

export function confirm(title: string, message: string, action: string) {
  return new Promise<boolean>((resolve) =>
    Alert.alert(
      title,
      message,
      [
        { text: 'Annuler', style: 'cancel', onPress: () => resolve(false) },
        { text: action, onPress: () => resolve(true) },
      ],
      { cancelable: false },
    ),
  );
}

async function reindex({ repo, storage }: BootstrappedApp) {
  const result = reconcileStorageIndex({
    existingDays: await repo.listDays(),
    existingClips: await repo.listAllClips(),
    localFiles: await storage.listClipFiles(),
    remoteFiles: [],
    remoteProvider: null,
    idGenerator: { nextId: () => Crypto.randomUUID() },
    now: Date.now(),
  });
  await repo.applyReconciliation(result.days, result.clips);
  return result;
}

export async function exportJournal(
  app: BootstrappedApp,
  preferences: Preferences,
  progress: (s: string) => void,
) {
  const { days, clips } = await reindex(app);
  const m = manifest(clips, days, preferences);
  const bytes = m.clips.reduce((n, c) => n + c.size, 0);
  if (bytes + 10_000_000 > Paths.availableDiskSpace)
    throw Error('Espace insuffisant pour créer le ZIP.');
  if (
    !(await confirm(
      'Créer une sauvegarde ?',
      `${m.clips.length} vidéos locales · ${formatSize(bytes)}. ${m.remoteOnly ? `${m.remoteOnly} vidéos uniquement dans le cloud seront exclues. Restaure-les d’abord pour tout inclure. ` : ''}Le ZIP contient tes préférences et tes sélections. Il est non chiffré et ne contient aucun identifiant de connexion.`,
      'Continuer',
    ))
  )
    return;
  const folder = Platform.OS === 'android' ? await bridge().pickRootFolder() : null;
  if (Platform.OS === 'android' && !folder) return;
  const file = new File(Paths.cache, `DayRoot-${Date.now()}.zip`);
  const byName = new Map(clips.map((c) => [c.filename, c]));
  let i = 0;
  file.create();
  try {
    const out = file.open(FileMode.WriteOnly);
    try {
      await writeArchive(
        m,
        async (entry) => {
          progress(`Sauvegarde · ${++i}/${m.clips.length}`);
          const uri = byName.get(entry.name)?.localUri;
          if (!uri) throw Error('Clip inaccessible.');
          const data = await new File(toExpoUri(uri)).bytes();
          const hash = Array.from(
            new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data)),
            (b) => b.toString(16).padStart(2, '0'),
          ).join('');
          if (hash !== entry.sha256) throw Error('Un clip a changé. Relance la sauvegarde.');
          return data;
        },
        (bytes) => out.writeBytesSync(bytes),
      );
    } finally {
      out.close();
    }
    if (folder) {
      await bridge().saveArchive(folder.rootRef, decodeURIComponent(file.uri.slice(7)));
      Alert.alert('Sauvegarde enregistrée', file.name);
    } else
      await Sharing.shareAsync(file.uri, {
        mimeType: 'application/zip',
        UTI: 'public.zip-archive',
      });
  } finally {
    if (file.exists) file.delete();
  }
}

async function* chunks(file: File) {
  const handle = file.open(FileMode.ReadOnly);
  try {
    for (let remaining = file.size; remaining > 0; ) {
      const data = await handle.readBytes(Math.min(512 * 1024, remaining));
      if (!data.length) throw Error('Lecture interrompue.');
      remaining -= data.length;
      yield data;
    }
  } finally {
    handle.close();
  }
}

export async function importJournal(app: BootstrappedApp, progress: (s: string) => void) {
  const result = await Picker.getDocumentAsync({
    type: 'application/zip',
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets[0]) return;
  const file = new File(result.assets[0].uri);
  const dir = new Directory(Paths.cache, `restore-${Crypto.randomUUID()}`);
  try {
    if (file.size * 2 > Paths.availableDiskSpace)
      throw Error('Espace insuffisant pour vérifier puis restaurer les vidéos.');
    dir.create();
    const paths = new Map<string, string>();
    const m = await readArchive(chunks(file), async (entry, data) => {
      progress(`Vérification · ${paths.size + 1} vidéo(s)`);
      const staged = new File(dir, `${paths.size}.mp4`);
      staged.create();
      staged.write(data);
      const path = decodeURIComponent(staged.uri.slice(7));
      verifyClipMetadata(await app.storage.probeFile(path), entry.sha256, 800, 1200);
      paths.set(entry.name, path);
    });
    const { clips } = await reindex(app);
    const plan = restorePlan(m.clips, clips);
    const added = plan.filter((c) => !c.skip);
    if (
      !(await confirm(
        'Restaurer ce journal ?',
        `${added.length} vidéos à ajouter, ${plan.length - added.length} déjà présentes. Les fichiers existants sont conservés. Le thème, le format, les sélections et le rappel seront repris de la sauvegarde.`,
        'Restaurer',
      ))
    )
      return;
    try {
      let i = 0;
      for (const { entry, name } of added) {
        progress(`Restauration · ${++i}/${added.length}`);
        const path = paths.get(entry.name);
        if (!path) throw Error('Fichier temporaire introuvable.');
        await app.storage.commitFileAtomically(path, name);
      }
    } finally {
      await reindex(app);
    }
    const indexed = new Map((await app.repo.listAllClips()).map((c) => [c.filename, c]));
    for (const { entry, name, skip } of plan) {
      const clip = indexed.get(name);
      if (!clip?.isLocal || clip.sha256 !== entry.sha256)
        throw Error('Vérification après restauration impossible. Les originaux sont conservés.');
      if (!skip) await app.repo.upsertClip({ ...clip, sourceType: entry.source });
      if (entry.active) await app.repo.selectActiveClip(clip.dateIso, clip.id, Date.now());
    }
    await app.controller.setOrientation(m.preferences.orientation);
    return m.preferences;
  } finally {
    if (dir.exists) dir.delete();
    if (file.uri.startsWith(Paths.cache.uri) && file.exists) file.delete();
  }
}

export async function keepBoth(app: BootstrappedApp, root: string, clip: ClipRecord) {
  if (!clip.remoteProvider || !clip.remoteFileId || !clip.sha256 || !clip.metaConflict)
    throw Error('Actualise le cloud avant de réessayer.');
  const target = allocateNextClipFilename(
    clip.dateIso,
    (await app.repo.getClipsByDate(clip.dateIso)).map((c) => c.filename),
  ).filename;
  const path = `${await app.storage.getStagingDir()}/${Crypto.randomUUID()}_${clip.filename}`;
  try {
    await app.providers[clip.remoteProvider].downloadClip(clip.remoteFileId, path);
    const meta = await app.storage.probeFile(path);
    verifyClipMetadata(meta, clip.remoteSha256 ?? undefined, 800, 1200);
    if (clip.remoteSizeBytes && meta.sizeBytes !== clip.remoteSizeBytes)
      throw Error('Copie distante incomplète.');
    if (
      !(await confirm(
        'Garder les deux versions ?',
        `La vidéo locale sera renommée ${target}. La copie distante sera enregistrée sous ${clip.filename}. Aucun fichier cloud ne sera modifié.`,
        'Garder les deux',
      ))
    )
      return;
    await bridge().keepLocalVersion(root, clip.filename, target, clip.sha256);
    try {
      await app.storage.commitFileAtomically(path, clip.filename);
    } catch (error) {
      if (!(await app.storage.existsInRoot(clip.filename)))
        await bridge().keepLocalVersion(root, target, clip.filename, clip.sha256);
      throw error;
    } finally {
      await reindex(app);
    }
    Alert.alert('Versions conservées', 'Ouvre la journée pour choisir la version active.');
  } finally {
    await app.storage.removeStagingFile(path);
  }
}
