import * as Library from 'expo-media-library/legacy';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, Text, View } from 'react-native';
import { dayBounds } from '../presentation/dayMedia.ts';
import { useTheme } from './ThemeProvider.tsx';
import { Cover } from './Media.tsx';

export type MediaChoice = Library.Asset | 'camera' | 'library';

export function DayMedia({
  dateIso,
  pick,
}: {
  dateIso: string;
  pick: (choice: MediaChoice) => void;
}) {
  const { colors } = useTheme();
  const [assets, setAssets] = useState<Library.Asset[]>([]);
  const [message, setMessage] = useState('');
  const [limit, setLimit] = useState(24);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [reload, setReload] = useState(0);
  const [restricted, setRestricted] = useState(false);
  useEffect(() => {
    let current = true;
    async function load() {
      setBusy(true);
      const permission =
        reload || limit > 24
          ? await Library.getPermissionsAsync(false, ['photo', 'video'])
          : await Library.requestPermissionsAsync(false, ['photo', 'video']);
      if (!current) return;
      setRestricted(!permission.granted || permission.accessPrivileges === 'limited');
      if (!permission.granted) {
        setAssets([]);
        setMore(false);
        setMessage('Autorise l’accès aux photos et vidéos pour voir celles de cette journée.');
        return;
      }
      const result = await Library.getAssetsAsync({
        ...dayBounds(dateIso),
        first: limit,
        mediaType: ['photo', 'video'],
        sortBy: [['creationTime', false]],
      });
      if (!current) return;
      setAssets(result.assets);
      setMore(result.hasNextPage);
      setMessage(
        result.assets.length ? '' : 'Aucune photo ou vidéo accessible pour cette journée.',
      );
    }
    void load()
      .catch(() => {
        if (current) setMessage('Galerie indisponible. Essaie le sélecteur du téléphone.');
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [dateIso, limit, reload]);
  useEffect(() => {
    if (!restricted) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setReload((n) => n + 1);
    });
    return () => sub.remove();
  }, [restricted]);
  const action = (title: string, run: () => void) => (
    <Pressable
      accessibilityRole="button"
      onPress={run}
      style={{ padding: 12, alignItems: 'center' }}
    >
      <Text style={{ color: colors.accent, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
  return (
    <>
      <Pressable
        accessibilityRole="button"
        onPress={() => pick('camera')}
        style={{
          backgroundColor: colors.accent,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          padding: 14,
          borderRadius: 14,
        }}
      >
        <Icon name="video-plus-outline" color={colors.accentText} size={24} />
        <Text style={{ color: colors.accentText, fontWeight: '600' }}>Filmer</Text>
      </Pressable>
      <Text style={{ color: colors.textPrimary, fontSize: 17, fontWeight: '600' }}>
        Photos et vidéos du jour
      </Text>
      {message && <Text style={{ color: colors.textSecondary }}>{message}</Text>}
      {restricted && action('Gérer les accès à la galerie', () => void Linking.openSettings())}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: '2%', rowGap: 8 }}>
        {assets.map((asset) => {
          const video = asset.mediaType === 'video';
          const time = new Date(asset.creationTime).toLocaleTimeString('fr-FR', {
            hour: '2-digit',
            minute: '2-digit',
          });
          return (
            <Pressable
              key={asset.id}
              accessibilityRole="button"
              accessibilityLabel={`${video ? 'Vidéo' : 'Photo'} à ${time}`}
              onPress={() => pick(asset)}
              style={{
                width: '32%',
                aspectRatio: 1,
                borderRadius: 12,
                overflow: 'hidden',
                backgroundColor: colors.surface,
                justifyContent: 'flex-end',
              }}
            >
              {video ? (
                <Cover uri={asset.uri} />
              ) : (
                <Image
                  source={asset.uri}
                  style={{ position: 'absolute', width: '100%', height: '100%' }}
                  contentFit="cover"
                />
              )}
              <View
                style={{
                  flexDirection: 'row',
                  gap: 4,
                  alignItems: 'center',
                  padding: 5,
                  backgroundColor: '#0009',
                }}
              >
                <Icon name={video ? 'play' : 'image-outline'} size={16} color="white" />
                <Text style={{ color: 'white', fontSize: 12 }}>{time}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      {busy ? (
        <ActivityIndicator color={colors.accent} />
      ) : (
        more && action('Afficher la suite', () => setLimit(limit + 24))
      )}
      {action('Parcourir toute la galerie', () => pick('library'))}
    </>
  );
}
