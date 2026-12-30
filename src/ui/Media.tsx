import { useTheme } from './ThemeProvider.tsx';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { useEvent } from 'expo';
import { Image } from 'expo-image';
import { createVideoPlayer, useVideoPlayer, VideoView, type VideoThumbnail } from 'expo-video';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { toExpoUri } from '../infra/cloud/expoFileTransfer.ts';
import { RADII } from './theme.ts';

// Un seul décodeur de vignettes à la fois, même sur un mois complet.
let queue = Promise.resolve();
const frames = new Map<string, VideoThumbnail>();

export function Cover({ uri, time = 0 }: { uri: string; time?: number }) {
  const key = JSON.stringify([uri, time]);
  const [frame, setFrame] = useState(() => frames.get(key));
  useEffect(() => {
    let disposed = false;
    setFrame(frames.get(key));
    queue = queue
      .then(async () => {
        if (disposed) return;
        let image = frames.get(key);
        if (!image) {
          const player = createVideoPlayer(null);
          try {
            await player.replaceAsync(toExpoUri(uri));
            [image] = await player.generateThumbnailsAsync(time, { maxWidth: 320, maxHeight: 320 });
            if (!image) return;
            if (frames.size >= 64) frames.delete(frames.keys().next().value ?? '');
            frames.set(key, image);
          } finally {
            player.release();
          }
        }
        if (!disposed) setFrame(image);
      })
      .catch(() => {
        /* Le pictogramme reste visible si le fichier est inaccessible. */
      });
    return () => {
      disposed = true;
    };
  }, [uri, key, time]);
  return frame ? <Image source={frame} style={StyleSheet.absoluteFill} contentFit="cover" /> : null;
}

export function Preview({
  uri,
  start,
  muted = false,
  film = false,
}: {
  uri: string;
  start?: number;
  muted?: boolean;
  film?: boolean;
}) {
  const { colors } = useTheme();
  const player = useVideoPlayer(toExpoUri(uri));
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);
  useEffect(() => {
    if (start === undefined) return;
    const seek = () => {
      player.currentTime = start;
    };
    player.pause();
    seek();
    const loaded = player.addListener('sourceLoad', seek);
    player.timeUpdateEventInterval = 0.035;
    const end = player.addListener('playToEnd', () => {
      seek();
      player.play();
    });
    const tick = player.addListener('timeUpdate', ({ currentTime }) => {
      if (player.playing && currentTime >= start + 1) seek();
    });
    return () => {
      loaded.remove();
      tick.remove();
      end.remove();
    };
  }, [player, start]);
  return (
    <View
      style={{
        height: start === undefined ? 240 : '100%',
        borderRadius: start === undefined ? RADII.md : 0,
        overflow: 'hidden',
        backgroundColor: colors.video,
      }}
    >
      <VideoView
        nativeControls={film}
        player={player}
        surfaceType="textureView"
        style={{ flex: 1 }}
        contentFit={start === undefined ? 'contain' : 'cover'}
      />
      {!film && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Pause' : 'Lire la seconde'}
          style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}
          onPress={() => {
            if (isPlaying) player.pause();
            else {
              player.currentTime = start ?? 0;
              player.play();
            }
          }}
        >
          {!isPlaying && (
            <View
              style={{
                borderRadius: 28,
                padding: 12,
                backgroundColor: '#0007',
                borderWidth: 1,
                borderColor: '#fff9',
              }}
            >
              <Icon name="play" color="white" size={28} />
            </View>
          )}
        </Pressable>
      )}
    </View>
  );
}
