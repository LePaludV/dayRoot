import { useState } from 'react';
import { Modal, Text, TextInput, View, Pressable, Linking, ScrollView } from 'react-native';
import { useTheme } from './ThemeProvider.tsx';
import { friendlyError } from '../presentation/dailyJournal.ts';

export function KDriveLogin({
  cancel,
  connect,
}: {
  cancel: () => void;
  connect: (id: string, token: string) => Promise<void>;
}) {
  const { colors } = useTheme();
  const [id, setId] = useState(process.env.EXPO_PUBLIC_KDRIVE_DRIVE_ID ?? '');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    setBusy(true);
    setError('');
    try {
      await connect(id.trim(), token.trim());
      cancel();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  const field = {
    color: colors.textPrimary,
    backgroundColor: colors.surfaceElevated,
    padding: 14,
    borderRadius: 12,
  };
  return (
    <Modal
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!busy) cancel();
      }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          backgroundColor: '#0008',
          padding: 20,
        }}
      >
        <View style={{ padding: 20, borderRadius: 20, gap: 14, backgroundColor: colors.surface }}>
          <Text style={{ color: colors.textPrimary, fontWeight: '700', fontSize: 20 }}>
            Connecter kDrive
          </Text>
          <Text style={{ color: colors.textSecondary }}>
            Indique le numéro de ton kDrive et crée un jeton API limité à kDrive. Il sera conservé
            dans le stockage sécurisé du téléphone. N’utilise pas ton mot de passe.
          </Text>
          <Pressable
            accessibilityRole="link"
            onPress={() =>
              void Linking.openURL('https://faq.infomaniak.com/2581').catch(() =>
                setError('Ouvre faq.infomaniak.com/2581 dans ton navigateur.'),
              )
            }
          >
            <Text style={{ color: colors.accent }}>Comment créer un jeton Infomaniak ?</Text>
          </Pressable>
          <TextInput
            accessibilityLabel="Numéro du kDrive"
            placeholder="Numéro du kDrive"
            placeholderTextColor={colors.textSecondary}
            style={field}
            keyboardType="number-pad"
            editable={!busy}
            value={id}
            onChangeText={setId}
          />
          <TextInput
            accessibilityLabel="Jeton API"
            placeholder="Jeton API"
            placeholderTextColor={colors.textSecondary}
            style={field}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            editable={!busy}
            value={token}
            onChangeText={setToken}
          />
          {!!error && <Text style={{ color: colors.warning }}>{error}</Text>}
          <Pressable
            disabled={busy}
            onPress={() => void submit()}
            style={{ backgroundColor: colors.accent, padding: 14, borderRadius: 12 }}
          >
            <Text style={{ textAlign: 'center', color: colors.accentText, fontWeight: '600' }}>
              {busy ? 'Vérification…' : 'Connecter'}
            </Text>
          </Pressable>
          <Pressable disabled={busy} onPress={cancel} style={{ padding: 8 }}>
            <Text style={{ color: colors.textPrimary, textAlign: 'center' }}>Annuler</Text>
          </Pressable>
        </View>
      </ScrollView>
    </Modal>
  );
}
