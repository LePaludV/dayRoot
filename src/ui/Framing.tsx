import { useTheme } from './ThemeProvider.tsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, View, type GestureResponderEvent } from 'react-native';
import { clampEdit, type ClipEdit } from '../domain/mediaProfile.ts';
import { RADII } from './theme.ts';

function position(event: GestureResponderEvent) {
  const [a, b] = event.nativeEvent.touches;
  const x = a?.pageX ?? 0;
  const y = a?.pageY ?? 0;
  return b
    ? { x: (x + b.pageX) / 2, y: (y + b.pageY) / 2, distance: Math.hypot(x - b.pageX, y - b.pageY) }
    : { x, y, distance: 0 };
}

export function Framing({
  children,
  edit,
  onChange,
  portrait,
  animate,
}: {
  children: ReactNode;
  edit: ClipEdit;
  onChange: (next: ClipEdit) => void;
  portrait: boolean;
  animate: boolean;
}) {
  const { colors } = useTheme();
  const motion = useRef(new Animated.Value(1)).current;
  const origin = useRef<{ x: number; y: number; distance: number; edit: ClipEdit } | null>(null);
  const [width, setWidth] = useState(320);
  const ratio = portrait ? 9 / 16 : 16 / 9;
  const w = Math.min(width, ratio * 290);
  const h = w / ratio;
  useEffect(() => {
    motion.setValue(1);
    if (!animate) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(motion, {
          toValue: 1.12,
          duration: 1000,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.delay(500),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [animate, motion]);
  const begin = (event: GestureResponderEvent) => {
    origin.current = { ...position(event), edit };
  };
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{
        alignItems: 'center',
        backgroundColor: colors.surface,
        borderRadius: RADII.md,
        overflow: 'hidden',
      }}
    >
      <View
        style={{ width: w, height: h, overflow: 'hidden' }}
        onStartShouldSetResponderCapture={(e) => e.nativeEvent.touches.length > 1}
        onMoveShouldSetResponderCapture={(e) => edit.zoom > 1 || e.nativeEvent.touches.length > 1}
        onResponderTerminationRequest={() => false}
        onResponderGrant={begin}
        onResponderMove={(event) => {
          const now = position(event);
          const base = origin.current;
          if (!base || !!base.distance !== !!now.distance) return begin(event);
          onChange(
            clampEdit({
              ...base.edit,
              zoom: base.edit.zoom * (base.distance ? now.distance / base.distance : 1),
              x: base.edit.x + (now.x - base.x) / w,
              y: base.edit.y + (now.y - base.y) / h,
            }),
          );
        }}
      >
        <Animated.View
          style={{
            flex: 1,
            transform: [
              { translateX: edit.x * w },
              { translateY: edit.y * h },
              { scale: edit.zoom },
              { scale: motion },
            ],
          }}
        >
          {children}
        </Animated.View>
      </View>
    </View>
  );
}
