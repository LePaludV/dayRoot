import { useState, useEffect } from 'react';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEvent } from 'expo';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { View, Pressable, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toExpoUri } from '../infra/cloud/expoFileTransfer.ts';

export interface Memory {
  uri: string;
  date: string;
}
export function MemoryPlayer({ items, close }: { items: Memory[]; close: () => void }) {
  const [index, setIndex] = useState(0);
  const current = items[index];
  if (!current) return null;
  return (
    <Playback
      key={index}
      item={current}
      index={index}
      count={items.length}
      go={setIndex}
      close={close}
    />
  );
}
function Playback({
  item,
  index,
  count,
  go,
  close,
}: {
  item: Memory;
  index: number;
  count: number;
  go: (i: number) => void;
  close: () => void;
}) {
  const insets = useSafeAreaInsets();
  const player = useVideoPlayer(toExpoUri(item.uri), (p) => {
    p.loop = count === 1;
    p.play();
  });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    const event = player.addListener('playToEnd', () => {
      if (index + 1 < count) go(index + 1);
      else if (count > 1) setEnded(true);
    });
    return () => event.remove();
  }, [player, index, count, go]);
  const button = (
    icon: React.ComponentProps<typeof Icon>['name'],
    label: string,
    press: () => void,
    disabled = false,
  ) => (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      disabled={disabled}
      onPress={press}
      style={{ padding: 14, opacity: disabled ? 0.35 : 1 }}
    >
      <Icon name={icon} size={30} color="white" />
    </Pressable>
  );
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: 'black',
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingLeft: 20,
        }}
      >
        <Text style={{ color: 'white', fontSize: 17 }}>
          {new Date(`${item.date}T12:00:00`).toLocaleDateString('fr-FR', { dateStyle: 'long' })} ·{' '}
          {index + 1}/{count}
        </Text>
        {button('close', 'Fermer', close)}
      </View>
      {status === 'error' ? (
        <Text style={{ color: 'white', flex: 1, textAlign: 'center' }}>
          Vidéo inaccessible. Vérifie le dossier du journal.
        </Text>
      ) : (
        <VideoView
          style={{ flex: 1 }}
          player={player}
          contentFit="contain"
          nativeControls={false}
        />
      )}
      <View style={{ flexDirection: 'row', gap: 18, justifyContent: 'center' }}>
        {button('skip-previous', 'Précédent', () => go(index - 1), index === 0)}
        {button(
          ended ? 'replay' : isPlaying ? 'pause' : 'play',
          ended ? 'Revoir' : isPlaying ? 'Pause' : 'Lire',
          () => (ended ? go(0) : isPlaying ? player.pause() : player.play()),
        )}
        {button('skip-next', 'Suivant', () => go(index + 1), index + 1 >= count)}
      </View>
    </View>
  );
}
