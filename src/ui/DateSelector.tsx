import { useTheme } from './ThemeProvider.tsx';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { DateIso } from '../domain/models.ts';
import { buildMonthCalendarViewModel, shiftYearMonth } from '../presentation/calendarViewModel.ts';
import { themedStyles, RADII } from './theme.ts';

export function DateSelector({
  value,
  title,
  onChoose,
  onClose,
  monthOnly = false,
}: {
  value: DateIso;
  title: string;
  onChoose: (date: DateIso) => void;
  onClose: () => void;
  monthOnly?: boolean;
}) {
  const { mode, colors } = useTheme();
  const s = sheets[mode];
  const [years, setYears] = useState(false);
  const [cursor, setCursor] = useState({
    year: Number(value.slice(0, 4)),
    month: Number(value.slice(5, 7)),
  });
  const model = buildMonthCalendarViewModel(cursor.year, cursor.month, value, [], []);
  const shift = (n: number) => {
    const next = shiftYearMonth(cursor.year, cursor.month, n);
    if (next.year >= 1000 && next.year <= 9999) setCursor(next);
  };
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.shade}>
        <View style={s.panel}>
          <ScrollView>
            <View style={s.row}>
              <Text style={s.title}>{title}</Text>
              <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Fermer">
                <Icon name="close" color={colors.textPrimary} size={24} />
              </Pressable>
            </View>
            <View style={s.row}>
              {([-12, -1, 0, 1, 12] as const).map((n) =>
                n === 0 ? (
                  <Pressable
                    key={n}
                    accessibilityLabel="Choisir l’année"
                    onPress={() => setYears(!years)}
                  >
                    <Text style={s.bold}>{model.monthLabel} ▾</Text>
                  </Pressable>
                ) : (
                  <Pressable
                    key={n}
                    accessibilityLabel={
                      n === -12
                        ? 'Année précédente'
                        : n === 12
                          ? 'Année suivante'
                          : n === -1
                            ? 'Mois précédent'
                            : 'Mois suivant'
                    }
                    style={s.arrow}
                    onPress={() => shift(n)}
                  >
                    <Icon
                      name={
                        n === -12
                          ? 'chevron-double-left'
                          : n === 12
                            ? 'chevron-double-right'
                            : n < 0
                              ? 'chevron-left'
                              : 'chevron-right'
                      }
                      color={colors.accent}
                      size={23}
                    />
                  </Pressable>
                ),
              )}
            </View>
            {years ? (
              <View style={s.grid}>
                {Array.from(
                  { length: 12 },
                  (_, i) => Math.max(1000, Math.min(9988, cursor.year - 9)) + i,
                ).map((year) => (
                  <Pressable
                    key={year}
                    style={[s.month, year === cursor.year && s.active]}
                    onPress={() => {
                      setCursor({ ...cursor, year });
                      setYears(false);
                    }}
                  >
                    <Text style={[s.bold, year === cursor.year && s.onAccent]}>{year}</Text>
                  </Pressable>
                ))}
                <Pressable onPress={() => shift(-144)} style={[s.arrow, { width: '50%' }]}>
                  <Text style={s.bold}>−12 ans</Text>
                </Pressable>
                <Pressable onPress={() => shift(144)} style={[s.arrow, { width: '50%' }]}>
                  <Text style={s.bold}>+12 ans</Text>
                </Pressable>
              </View>
            ) : monthOnly ? (
              <View style={s.grid}>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
                  <Pressable
                    key={month}
                    style={[s.month, month === cursor.month && s.active]}
                    onPress={() =>
                      onChoose(
                        buildMonthCalendarViewModel(cursor.year, month, value, [], []).cells.find(
                          (c) => c.isCurrentMonth,
                        )?.dateIso ?? value,
                      )
                    }
                  >
                    <Text style={[s.bold, month === cursor.month && s.onAccent]}>
                      {new Date(cursor.year, month - 1, 1).toLocaleDateString('fr-FR', {
                        month: 'short',
                      })}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              <View style={s.grid}>
                {model.weekdayLabels.map((d) => (
                  <View key={d} style={s.day}>
                    <Text style={{ color: colors.textSecondary }}>{d}</Text>
                  </View>
                ))}
                {model.cells.map((c) => (
                  <Pressable
                    key={c.dateIso}
                    disabled={!c.isCurrentMonth}
                    style={[s.day, c.isToday && s.active]}
                    onPress={() => onChoose(c.dateIso)}
                  >
                    <Text style={[s.bold, c.isToday && s.onAccent]}>
                      {c.isCurrentMonth ? c.dayNumber : ''}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
const sheets = themedStyles((colors) =>
  StyleSheet.create({
    shade: {
      flex: 1,
      backgroundColor: '#10291d77',
      justifyContent: 'center',
      alignItems: 'center',
      padding: 14,
    },
    panel: {
      width: '100%',
      maxWidth: 430,
      maxHeight: '85%',
      backgroundColor: colors.bg,
      borderRadius: RADII.lg,
      padding: 16,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
    },
    title: { fontWeight: '700', fontSize: 21, color: colors.textPrimary },
    bold: { fontWeight: '600', fontSize: 15, color: colors.textPrimary },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    day: { width: '14.28%', height: 43, alignItems: 'center', justifyContent: 'center' },
    month: { width: '33.33%', height: 52, alignItems: 'center', justifyContent: 'center' },
    active: { backgroundColor: colors.accent, borderRadius: 12 },
    onAccent: { color: colors.accentText },
    arrow: { width: 35, height: 42, alignItems: 'center', justifyContent: 'center' },
  }),
);
