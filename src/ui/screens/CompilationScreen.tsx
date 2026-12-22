import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { CompilationPolicy } from '../../domain/compileVideoUseCase.ts';
import type { DateIso } from '../../domain/models.ts';
import type { CompilationPreflightViewModel } from '../../presentation/compilationViewModel.ts';
import { COLORS, RADII, SPACING } from '../theme.ts';

export interface CompilationScreenProps {
  readonly model: CompilationPreflightViewModel | null;
  readonly startDate: DateIso;
  readonly endDate: DateIso;
  readonly isExporting: boolean;
  readonly onRunPreflight: () => void;
  readonly onDownloadMissing: (dates: readonly DateIso[]) => void;
  readonly onExport: (policy: CompilationPolicy) => void;
}

export function CompilationScreen(props: CompilationScreenProps) {
  const { model } = props;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Compilation vidéo</Text>
      <Text style={styles.subtitle}>
        Plage sélectionnée : {props.startDate} → {props.endDate}
      </Text>

      <Pressable style={styles.secondaryButton} onPress={props.onRunPreflight}>
        <Text style={styles.buttonText}>Vérifier les clips (pré-flight)</Text>
      </Pressable>

      {model !== null ? (
        <View style={styles.card}>
          <Text style={styles.summary}>{model.summaryMessage}</Text>
          <Text style={styles.detail}>Clips locaux prêts : {model.readyLocalCount}</Text>
          <Text style={styles.detail}>Jours vides (ignorés) : {model.missingCount}</Text>
          <Text style={styles.detail}>
            Cloud uniquement : {model.cloudOnlyDates.length}
          </Text>
          <Text style={styles.detail}>
            Multi-versions à trancher : {model.unresolvedMultiVersionDates.length}
          </Text>
          <Text style={styles.detail}>
            Conflits métadonnées : {model.conflictDates.length}
          </Text>

          {model.cloudOnlyDates.length > 0 ? (
            <Pressable
              style={styles.warningButton}
              onPress={() => props.onDownloadMissing(model.cloudOnlyDates)}
            >
              <Text style={styles.warningButtonText}>
                Télécharger les {model.cloudOnlyDates.length} clip(s) cloud
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            style={[
              styles.primaryButton,
              (!model.canExportDirectly || props.isExporting) && styles.disabled,
            ]}
            disabled={!model.canExportDirectly || props.isExporting}
            onPress={() => props.onExport('strict')}
          >
            <Text style={styles.buttonText}>
              {props.isExporting ? 'Export en cours…' : 'Compiler (strict)'}
            </Text>
          </Pressable>

          {model.cloudOnlyDates.length > 0 && model.canExcludeCloudAndExport ? (
            <Pressable
              style={styles.secondaryButton}
              disabled={props.isExporting}
              onPress={() => props.onExport('exclude_cloud_only')}
            >
              <Text style={styles.buttonText}>
                Exclure les cloud uniquement et compiler
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: SPACING.lg, gap: SPACING.md },
  title: { color: COLORS.textPrimary, fontSize: 20, fontWeight: '700' },
  subtitle: { color: COLORS.textSecondary, fontSize: 13 },
  card: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  summary: { color: COLORS.textPrimary, fontSize: 14, fontWeight: '600' },
  detail: { color: COLORS.textSecondary, fontSize: 13 },
  primaryButton: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.sm,
    paddingVertical: SPACING.sm,
    alignItems: 'center',
  },
  secondaryButton: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingVertical: SPACING.sm,
    alignItems: 'center',
  },
  warningButton: {
    backgroundColor: COLORS.warning,
    borderRadius: RADII.sm,
    paddingVertical: SPACING.sm,
    alignItems: 'center',
  },
  warningButtonText: { color: '#111827', fontSize: 13, fontWeight: '700' },
  buttonText: { color: COLORS.textPrimary, fontSize: 13, fontWeight: '600' },
  disabled: { opacity: 0.45 },
});
