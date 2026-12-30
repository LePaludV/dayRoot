import { requireNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import {
  Alert,
  Linking,
  // biome-ignore lint/correctness/useReactNativePlatformComponents: appelé uniquement sur Android 13 et plus après vérification de Platform.OS.
  PermissionsAndroid,
  Platform,
  Pressable,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { friendlyError, reminderMinute } from '../presentation/dailyJournal.ts';
import { useTheme } from './ThemeProvider.tsx';

const key = 'dayroot.reminder';
type Scheduler = {
  setReminder(minute: number, dates: string[], request: boolean): Promise<boolean>;
};
let queue = Promise.resolve();
function schedule(minute: number, dates: string[], request = false) {
  const task = queue.then(() =>
    requireNativeModule<Scheduler>('DayRootStorage').setReminder(minute, dates, request),
  );
  queue = task.then(
    () => {},
    () => {},
  );
  return task;
}
export function useReminder(dates: readonly string[] | null, today: string, foreground: number) {
  const [saved, setSaved] = useState(() => {
    try {
      return SecureStore.getItem(key);
    } catch {
      return null;
    }
  });
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const filled = JSON.stringify(dates?.filter((d) => d >= today));
  // biome-ignore lint/correctness/useExhaustiveDependencies: renouveler au retour au premier plan
  useEffect(() => {
    if (busy || !filled || !saved) return;
    let active = true;
    void schedule(reminderMinute(saved), JSON.parse(filled))
      .then((ok) => {
        if (active) setBlocked(!ok);
      })
      .catch(() => {
        if (active) setBlocked(true);
      });
    return () => {
      active = false;
    };
  }, [filled, saved, foreground, today, busy]);
  async function change(value: string | null) {
    if (busy || !filled) return;
    setBusy(true);
    try {
      if (value && Platform.OS === 'android' && Number(Platform.Version) >= 33) {
        const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
        if ((await PermissionsAndroid.request(permission)) !== 'granted') {
          setBlocked(true);
          return;
        }
      }
      const ok = await schedule(reminderMinute(value), JSON.parse(filled), !!value);
      setBlocked(!ok);
      if (!ok) return;
      if (value) SecureStore.setItem(key, value);
      else await SecureStore.deleteItemAsync(key);
      setSaved(value);
    } catch (e) {
      Alert.alert('Rappel indisponible', friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  return { saved, busy, blocked, change };
}
export function Reminders({ saved, busy, blocked, change }: ReturnType<typeof useReminder>) {
  const { colors } = useTheme();
  const [time, setTime] = useState(saved ?? '20:00');
  const valid = reminderMinute(time) >= 0;
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: 16, padding: 16, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 16, fontWeight: '600', color: colors.textPrimary }}>
          Rappel quotidien
        </Text>
        <Switch
          accessibilityLabel="Rappel quotidien"
          disabled={busy}
          value={!!saved}
          onValueChange={(on) => void change(on ? (valid ? time : '20:00') : null)}
        />
      </View>
      <Text style={{ color: colors.textSecondary }}>
        Uniquement les jours où tu n’as encore rien ajouté.
      </Text>
      {saved && (
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <TextInput
            accessibilityLabel="Heure du rappel"
            value={time}
            editable={!busy}
            selectTextOnFocus
            keyboardType="numbers-and-punctuation"
            onChangeText={(t) => {
              const digits = t.replace(/\D/g, '').slice(0, 4);
              setTime(digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits);
            }}
            style={{
              backgroundColor: colors.surfaceElevated,
              color: colors.textPrimary,
              fontSize: 19,
              padding: 10,
              borderRadius: 10,
            }}
          />
          {time !== saved && (
            <Pressable disabled={busy || !valid} onPress={() => void change(time)}>
              <Text style={{ color: valid ? colors.accent : colors.danger }}>
                {valid ? 'Enregistrer' : 'Format 00:00 à 23:59'}
              </Text>
            </Pressable>
          )}
        </View>
      )}
      {blocked && (
        <Pressable onPress={() => void Linking.openSettings()}>
          <Text style={{ color: colors.warning }}>Vérifier les autorisations de notification</Text>
        </Pressable>
      )}
    </View>
  );
}
