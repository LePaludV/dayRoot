import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import { Alert, Appearance, useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { themes, parsePreference, resolveTheme, type ThemePreference } from './theme.ts';

const key = 'dayroot.appearance';
function loadPreference(): ThemePreference {
  try {
    return parsePreference(SecureStore.getItem(key));
  } catch {
    return 'system';
  }
}

type ThemeContextValue = {
  mode: keyof typeof themes;
  preference: ThemePreference;
  choose: (value: ThemePreference) => void;
} & (typeof themes)[keyof typeof themes];

const ThemeContext = createContext<ThemeContextValue | null>(null);
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(loadPreference);
  const system = useColorScheme();
  const mode = resolveTheme(preference, system);
  useEffect(() => {
    Appearance.setColorScheme(preference === 'system' ? 'auto' : preference);
  }, [preference]);
  function choose(value: ThemePreference) {
    if (value === preference) return;
    setPreference(value);
    try {
      SecureStore.setItem(key, value);
    } catch {
      Alert.alert(
        'Apparence',
        'Le thème est appliqué pour cette session. Impossible de mémoriser le choix.',
      );
    }
  }
  return (
    <ThemeContext.Provider value={{ ...themes[mode], mode, preference, choose }}>
      {children}
    </ThemeContext.Provider>
  );
}
export function useTheme() {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('Thème indisponible');
  return theme;
}
