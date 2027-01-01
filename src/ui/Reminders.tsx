import DateTimePicker from '@react-native-community/datetimepicker';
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
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(new Date());
  function save(date: Date) {
    setOpen(false);
    void change(
      [date.getHours(), date.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':'),
    );
  }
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
          onValueChange={(on) => void change(on ? '20:00' : null)}
        />
      </View>
      <Text style={{ color: colors.textSecondary }}>
        Uniquement les jours où tu n’as encore rien ajouté.
      </Text>
      {saved && (
        <View style={{ alignItems: 'center', gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Heure du rappel, ${saved}`}
            disabled={busy}
            onPress={() => {
              setDraft(new Date(`2000-01-01T${saved}:00`));
              setOpen(true);
            }}
            style={{ backgroundColor: colors.surfaceElevated, padding: 12, borderRadius: 10 }}
          >
            <Text style={{ fontSize: 19, color: colors.accent }}>{saved}</Text>
          </Pressable>
          {open && (
            <DateTimePicker
              mode="time"
              is24Hour
              display={Platform.OS === 'ios' ? 'spinner' : 'clock'}
              value={draft}
              onDismiss={() => setOpen(false)}
              onValueChange={(_, date) => (Platform.OS === 'ios' ? setDraft(date) : save(date))}
            />
          )}
          {open && Platform.OS === 'ios' && (
            <Pressable onPress={() => save(draft)}>
              <Text style={{ color: colors.accent }}>Valider</Text>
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
