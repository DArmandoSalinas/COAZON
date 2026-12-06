import { useMemo, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLang } from '@/i18n';
import { searchDrugs, type DrugSuggestion } from '@/services/drugSearch';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

/**
 * Name input with suggestions from the bundled US/MX list. Typing anything is
 * always allowed: the list only helps, and works with no connection.
 */
export function DrugNameField({
  value,
  onChangeText,
  onPick,
  inputStyle,
  placeholder,
  testID,
}: {
  value: string;
  onChangeText: (v: string) => void;
  onPick: (s: DrugSuggestion) => void;
  inputStyle: TextStyle;
  placeholder: string;
  testID?: string;
}) {
  const { t, lang } = useLang();
  const [focused, setFocused] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const results = useMemo(
    () => (focused && value !== picked ? searchDrugs(value, { prefer: lang === 'en' ? 'us' : 'mx', limit: 6 }) : []),
    [value, focused, picked, lang],
  );

  return (
    <View>
      <TextInput
        testID={testID}
        accessibilityLabel={t('medForm.name')}
        style={inputStyle}
        value={value}
        onChangeText={(v) => { setPicked(null); onChangeText(v); }}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
        placeholder={placeholder}
        placeholderTextColor={Colors.textTertiary}
        autoCorrect={false}
        autoCapitalize="words"
      />
      {results.length > 0 ? (
        <View style={styles.list} accessibilityRole="list">
          {results.map((s, i) => (
            <Pressable
              key={`${s.name}-${s.source}-${s.kind}`}
              onPress={() => { tapLight(); setPicked(s.kind === 'brand' ? s.ingredient || s.name : s.name); onPick(s); }}
              style={({ pressed }) => [styles.row, i > 0 && styles.rowBorder, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`${s.name}${s.kind === 'brand' && s.ingredient ? `, ${s.ingredient}` : ''}`}
              testID={i === 0 ? 'drug-suggestion-0' : undefined}
            >
              <Ionicons name={s.kind === 'brand' ? 'pricetag-outline' : 'flask-outline'} size={18} color={Colors.primary} />
              <View style={styles.body}>
                <Text style={styles.name} numberOfLines={1}>{s.name}</Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {s.kind === 'brand'
                    ? t('drugdb.brandOf', { ingredient: s.ingredient })
                    : s.strengths.length ? s.strengths.slice(0, 4).join(' · ') : t('drugdb.generic')}
                </Text>
              </View>
              <Text style={styles.badge}>{s.source === 'mx' ? 'MX' : 'US'}</Text>
            </Pressable>
          ))}
          <Text style={styles.source}>{t('drugdb.sourceNote')}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Tappable strengths printed in the source for the picked medicine. */
export function StrengthChips({ strengths, value, onPick }: { strengths: string[]; value: string; onPick: (s: string) => void }) {
  const { t } = useLang();
  if (strengths.length === 0) return null;
  return (
    <View style={styles.chipsWrap}>
      <Text style={styles.chipsLabel}>{t('drugdb.strengths')}</Text>
      <View style={styles.chips}>
        {strengths.slice(0, 8).map((s) => {
          const on = value.trim() === s;
          return (
            <Pressable
              key={s}
              onPress={() => { tapLight(); Keyboard.dismiss(); onPick(s); }}
              style={[styles.chip, on && styles.chipOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={s}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{s}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    marginTop: 6,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md, minHeight: 52, paddingVertical: 8 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  pressed: { backgroundColor: Colors.surfaceSunken },
  body: { flex: 1 },
  name: { ...Typography.callout, color: Colors.text, fontWeight: '600' },
  sub: { ...Typography.caption, color: Colors.textSecondary },
  badge: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '700' },
  source: { ...Typography.caption, color: Colors.textTertiary, paddingHorizontal: Spacing.md, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  chipsWrap: { marginTop: 8, gap: 6 },
  chipsLabel: { ...Typography.caption, color: Colors.textSecondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  chipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { ...Typography.footnote, color: Colors.text },
  chipTextOn: { color: Colors.textOnPrimary, fontWeight: '700' },
});
