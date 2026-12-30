import { friendlyError } from '../../presentation/dailyJournal.ts';
import { useTheme } from '../ThemeProvider.tsx';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { Framing } from '../Framing.tsx';
import { Preview, Cover } from '../Media.tsx';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  DEFAULT_EDIT,
  clampEdit,
  type ClipEdit,
  type OrientationMode,
} from '../../domain/mediaProfile.ts';
import type { DateIso, SourceType } from '../../domain/models.ts';
import { themedStyles, RADII, SPACING } from '../theme.ts';

export interface PickedMedia {
  readonly uri: string;
  readonly offsetMs?: number;
  readonly durationMs: number | null;
}

function showImportError(error: unknown) {
  const message = friendlyError(error);
  console.warn('[DayRootMedia]', message);
  Alert.alert('Import impossible', message);
}

export interface ClipEditorScreenProps {
  readonly dateIso: DateIso;
  readonly orientationMode: OrientationMode;
  readonly onCancel: () => void;
  readonly onPickMedia: (sourceType: SourceType, camera?: boolean) => Promise<PickedMedia | null>;
  readonly onSubmitClip: (params: {
    readonly dateIso: DateIso;
    readonly sourceType: SourceType;
    readonly sourceUri: string;
    readonly startSec: number;
    readonly edit: ClipEdit;
  }) => Promise<void>;
}

export function ClipEditorScreen(props: ClipEditorScreenProps) {
  const { mode, colors } = useTheme();
  const s = sheets[mode];
  const [sourceType, setSourceType] = useState<SourceType>('video');
  const [source, setSource] = useState<PickedMedia | null>(null);
  const [startSec, setStartSec] = useState(0);
  const [edit, setEdit] = useState(DEFAULT_EDIT);
  const [isSaving, setIsSaving] = useState(false);
  const offset = (source?.offsetMs ?? 0) / 1000;
  const maxStart = source?.durationMs ? Math.max(0, (source.durationMs - 1000) / 1000) : Infinity;

  const handlePick = async (nextType: SourceType, camera = false) => {
    try {
      const picked = await props.onPickMedia(nextType, camera);
      if (!picked) return;
      if (nextType === 'video' && picked.durationMs != null && picked.durationMs < 980)
        throw new Error('Choisis une vidéo d’au moins une seconde.');
      setEdit(DEFAULT_EDIT);
      setSourceType(nextType);
      setSource(picked);
      setStartSec(0);
    } catch (error) {
      showImportError(error);
    }
  };

  const handleSave = async () => {
    if (source === null || isSaving) {
      return;
    }
    setIsSaving(true);
    try {
      // Laisser React démonter le lecteur et les vignettes avant de réserver un décodeur pour le montage.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      await props.onSubmitClip({
        dateIso: props.dateIso,
        sourceType,
        sourceUri: source.uri,
        startSec: startSec + offset,
        edit,
      });
    } catch (error) {
      showImportError(error);
    } finally {
      setIsSaving(false);
    }
  };

  const [width, setWidth] = useState(18);
  const move = (x: number) => {
    if (width > 18)
      setStartSec(
        Math.min(maxStart, Math.max(0, Math.round(((x - 9) / (width - 18)) * maxStart * 10) / 10)),
      );
  };
  const seconds = (sec: number) => sec.toFixed(2).replace('.', ',');
  if (isSaving)
    return (
      <View style={[s.empty, { flex: 1 }]}>
        <ActivityIndicator color={colors.accent} />
        <Text style={s.bold}>Enregistrement de la seconde…</Text>
      </View>
    );
  return (
    <ScrollView contentContainerStyle={s.container}>
      <View style={s.row}>
        <Pressable
          accessibilityLabel="Annuler"
          disabled={isSaving}
          onPress={props.onCancel}
          style={s.back}
        >
          <Icon name="arrow-left" size={22} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.title}>Ma seconde</Text>
        <View style={{ width: 44 }} />
      </View>
      <Text style={s.sub}>
        {new Date(`${props.dateIso}T12:00:00`).toLocaleDateString('fr-FR', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })}{' '}
        · {props.orientationMode === 'portrait' ? 'Portrait' : 'Paysage'}
      </Text>
      {!source ? (
        <Pressable disabled={isSaving} style={s.empty} onPress={() => void handlePick('video')}>
          <Icon name="movie-open-plus-outline" color={colors.accent} size={44} />
          <Text style={s.bold}>Choisir une vidéo</Text>
          <Text style={s.sub}>ou ajoute une photo ci-dessous</Text>
        </Pressable>
      ) : (
        <Framing
          key={source.uri}
          edit={edit}
          onChange={setEdit}
          portrait={props.orientationMode === 'portrait'}
          animate={sourceType === 'photo' && edit.animate}
        >
          {sourceType === 'photo' ? (
            <Image resizeMode="cover" source={{ uri: source.uri }} style={{ flex: 1 }} />
          ) : (
            <Preview uri={source.uri} start={startSec + offset} muted={edit.muted} />
          )}
        </Framing>
      )}
      {!source && <Text style={s.bold}>Galerie</Text>}
      <View style={s.row}>
        {(['video', 'photo'] as const).map((type) => (
          <Pressable
            key={type}
            disabled={isSaving}
            style={s.source}
            onPress={() => void handlePick(type)}
          >
            <Icon
              name={type === 'video' ? 'video-outline' : 'image-outline'}
              color={colors.accent}
              size={22}
            />
            <Text style={s.bold}>{type === 'video' ? 'Vidéo' : 'Photo'}</Text>
          </Pressable>
        ))}
        {source && (
          <Pressable
            accessibilityLabel="Caméra"
            style={s.step}
            disabled={isSaving}
            onPress={() => void handlePick(sourceType, true)}
          >
            <Icon name="camera-outline" size={22} color={colors.accent} />
          </Pressable>
        )}
      </View>
      {!source ? (
        <>
          <Text style={s.bold}>Caméra</Text>
          <View style={s.row}>
            {(['video', 'photo'] as const).map((type) => (
              <Pressable
                key={type}
                disabled={isSaving}
                style={s.source}
                onPress={() => void handlePick(type, true)}
              >
                <Icon
                  name={type === 'video' ? 'video-plus-outline' : 'camera-outline'}
                  color={colors.accent}
                  size={22}
                />
                <Text style={s.bold}>{type === 'video' ? 'Filmer' : 'Prendre une photo'}</Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : (
        <>
          <View style={s.row}>
            <Pressable
              style={s.step}
              onPress={() => setEdit(clampEdit({ ...edit, zoom: edit.zoom - 0.25 }))}
            >
              <Text style={s.bold}>−</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Réinitialiser le cadrage"
              onPress={() => setEdit({ ...edit, x: 0, y: 0, zoom: 1 })}
            >
              <Text style={s.bold}>{seconds(edit.zoom)} ×</Text>
            </Pressable>
            <Pressable
              style={s.step}
              onPress={() => setEdit(clampEdit({ ...edit, zoom: edit.zoom + 0.25 }))}
            >
              <Text style={s.bold}>＋</Text>
            </Pressable>
            <Pressable
              style={s.step}
              onPress={() =>
                setEdit(
                  sourceType === 'video'
                    ? { ...edit, muted: !edit.muted }
                    : { ...edit, animate: !edit.animate },
                )
              }
            >
              <Text style={s.bold}>
                {sourceType === 'video'
                  ? edit.muted
                    ? 'Son coupé'
                    : 'Son actif'
                  : edit.animate
                    ? 'Animée'
                    : 'Fixe'}
              </Text>
            </Pressable>
          </View>
          <Text style={s.sub}>Pince pour zoomer, puis glisse pour cadrer.</Text>
        </>
      )}
      {source && sourceType === 'video' && (
        <>
          <Text style={s.sub}>Sélectionne le début de ta seconde</Text>
          {Number.isFinite(maxStart) && maxStart > 0 && (
            <View
              style={{ height: 46, justifyContent: 'center' }}
              onStartShouldSetResponder={() => !isSaving}
              onMoveShouldSetResponder={() => !isSaving}
              onLayout={(e) => {
                setWidth(e.nativeEvent.layout.width);
              }}
              onResponderGrant={(e) => move(e.nativeEvent.locationX)}
              onResponderMove={(e) => move(e.nativeEvent.locationX)}
            >
              <View
                pointerEvents="none"
                style={{
                  height: 30,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                {Array.from({ length: 8 }, (_, i) => offset + (i * maxStart) / 7).map((time) => (
                  <View
                    key={time}
                    style={{
                      flex: 1,
                      height: 40,
                      overflow: 'hidden',
                      backgroundColor: colors.surface,
                    }}
                  >
                    <Cover uri={source.uri} time={time} />
                  </View>
                ))}
                <View
                  style={{
                    position: 'absolute',
                    left: ((width - 18) * startSec) / maxStart,
                    width: 18,
                    height: 40,
                    borderRadius: 7,
                    backgroundColor: colors.accent,
                  }}
                />
              </View>
            </View>
          )}
          <View style={s.row}>
            <Pressable
              style={s.step}
              disabled={isSaving || startSec <= 0}
              onPress={() => setStartSec((x) => Math.max(0, x - 0.1))}
            >
              <Text style={s.bold}>− 0,1 s</Text>
            </Pressable>
            <Text style={s.bold}>
              {seconds(offset + startSec)} – {seconds(offset + startSec + 1)} s
            </Text>
            <Pressable
              style={s.step}
              disabled={isSaving || startSec >= maxStart}
              onPress={() => setStartSec((x) => Math.min(maxStart, x + 0.1))}
            >
              <Text style={s.bold}>+ 0,1 s</Text>
            </Pressable>
          </View>
          <View style={s.row}>
            {([-1, 1] as const).map((dir) => (
              <Pressable
                key={dir}
                style={s.source}
                disabled={isSaving}
                onPress={() => setStartSec((x) => Math.max(0, Math.min(maxStart, x + dir / 30)))}
              >
                <Text style={s.bold}>{dir < 0 ? '−' : '+'} 1/30 s</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      {source && sourceType === 'photo' && <Text style={s.sub}>1 seconde sans son</Text>}
      <View style={{ flex: 1 }} />
      <Pressable
        disabled={!source || isSaving}
        style={[s.save, (!source || isSaving) && { opacity: 0.5 }]}
        onPress={() => void handleSave()}
      >
        <Text style={[s.bold, { color: colors.accentText }]}>
          {isSaving ? 'Enregistrement…' : 'Garder cette seconde'}
        </Text>
      </Pressable>
    </ScrollView>
  );
}
const sheets = themedStyles((colors) =>
  StyleSheet.create({
    container: { flexGrow: 1, padding: 18, gap: SPACING.md },
    title: { fontSize: 21, fontWeight: '700', letterSpacing: -0.6, color: colors.textPrimary },
    row: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: 8,
      alignItems: 'center',
      flexWrap: 'wrap',
    },
    back: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 24,
      backgroundColor: colors.surface,
    },
    empty: {
      height: 240,
      backgroundColor: colors.surface,
      borderRadius: RADII.md,
      gap: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sub: { textAlign: 'center', fontSize: 14, color: colors.textSecondary },
    bold: { fontWeight: '600', fontSize: 15, color: colors.textPrimary },
    source: {
      flex: 1,
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      borderRadius: RADII.md,
      backgroundColor: colors.surface,
    },
    step: { padding: 13, backgroundColor: colors.surface, borderRadius: RADII.md },
    save: {
      minHeight: 52,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
      borderRadius: RADII.md,
    },
  }),
);
