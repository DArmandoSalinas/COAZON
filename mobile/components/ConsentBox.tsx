import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';

export function ConsentBox({
  checked,
  label,
  highlighted,
  onToggle,
}: {
  checked: boolean;
  label: string;
  highlighted?: boolean;
  onToggle: () => void;
}) {
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      style={[styles.row, highlighted && styles.highlighted]}
      hitSlop={6}
    >
      <View style={[styles.box, checked && styles.boxOn]}>
        {checked ? <Ionicons name="checkmark" size={18} color={Colors.textOnPrimary} /> : null}
      </View>
      <Text style={[styles.label, highlighted && styles.labelStrong]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    minHeight: 48,
    paddingVertical: Spacing.sm,
  },
  highlighted: {
    backgroundColor: '#F7F4F2',
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.sm,
  },
  box: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  boxOn: { backgroundColor: Colors.primary },
  label: { ...Typography.footnote, color: Colors.text, flex: 1 },
  labelStrong: { fontWeight: '700' },
});
