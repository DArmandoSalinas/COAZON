/** Checkbox rows for what a family member may see. */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLang } from '@/i18n';
import type { ShareScope } from '@/services/api';
import { SHARE_SCOPES, toggleScope } from '@/services/sharing';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

export function ScopePicker({ value, onChange, idPrefix = 'scope' }: { value: ShareScope[]; onChange: (v: ShareScope[]) => void; idPrefix?: string }) {
  const { t } = useLang();
  return (
    <View style={styles.list}>
      {SHARE_SCOPES.map((key) => {
        const on = value.includes(key);
        return (
          <Pressable
            key={key}
            testID={`${idPrefix}-${key}-${on ? 'on' : 'off'}`}
            onPress={() => { tapLight(); onChange(toggleScope(value, key)); }}
            style={[styles.row, on && styles.rowOn]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${t(`care.scope_${key}`)}. ${t(`care.scope_${key}Hint`)}`}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, on && styles.titleOn]}>{t(`care.scope_${key}`)}</Text>
              <Text style={styles.hint}>{t(`care.scope_${key}Hint`)}</Text>
            </View>
            <Ionicons name={on ? 'checkbox' : 'square-outline'} size={24} color={on ? Colors.primary : Colors.textTertiary} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.sm },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 56,
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderRadius: Radius.md,
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
  },
  rowOn: { borderColor: Colors.primary },
  title: { ...Typography.body, color: Colors.textSecondary },
  titleOn: { color: Colors.text, fontWeight: '600' },
  hint: { ...Typography.footnote, color: Colors.textSecondary },
});
