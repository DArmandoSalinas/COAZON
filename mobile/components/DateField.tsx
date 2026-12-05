/**
 * Elder-friendly date field — opens the native date picker instead of
 * free-text YYYY-MM-DD entry.
 */
import { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { useLang } from '@/i18n';
import { localISODate, parseISODateLocal } from '@/services/dates';
import { formatDate } from '@/services/datetime';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

type Props = {
  value: string;
  onChange: (iso: string) => void;
  placeholder?: string;
  maximumDate?: Date;
  minimumDate?: Date;
  /** Allow clearing to empty string (optional birth date). */
  optional?: boolean;
  /** Where the wheel starts while the field is empty (default: today). */
  initialDate?: Date;
};

export function DateField({
  value,
  onChange,
  placeholder,
  maximumDate,
  minimumDate,
  optional = false,
  initialDate,
}: Props) {
  const { t, lang } = useLang();
  const [open, setOpen] = useState(false);

  const date = useMemo(() => parseISODateLocal(value) ?? initialDate ?? new Date(), [value, initialDate]);
  const label = useMemo(() => {
    const parsed = parseISODateLocal(value);
    if (!parsed) return placeholder || t('common.pickDate');
    return formatDate(parsed, lang, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }, [value, placeholder, t, lang]);

  const onPick = (event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === 'android') setOpen(false);
    if (event.type === 'dismissed') {
      setOpen(false);
      return;
    }
    if (selected) onChange(localISODate(selected));
    if (Platform.OS === 'ios' && event.type === 'set') {
      // Keep spinner open on iOS until user taps Done via the chrome below.
    }
  };

  return (
    <View>
      <Pressable
        onPress={() => { tapLight(); setOpen(true); }}
        style={({ pressed }) => [styles.field, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Ionicons name="calendar-outline" size={20} color={Colors.primary} />
        <Text style={[styles.label, !parseISODateLocal(value) && styles.placeholder]} numberOfLines={1}>
          {label}
        </Text>
        {optional && value ? (
          <Pressable
            onPress={() => { tapLight(); onChange(''); setOpen(false); }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t('common.clear')}
          >
            <Ionicons name="close-circle" size={20} color={Colors.textTertiary} />
          </Pressable>
        ) : (
          <Ionicons name="chevron-down" size={18} color={Colors.textTertiary} />
        )}
      </Pressable>

      {open ? (
        <View style={styles.pickerWrap}>
          <DateTimePicker
            value={date}
            mode="date"
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={onPick}
            maximumDate={maximumDate}
            minimumDate={minimumDate}
            locale={lang === 'en' ? 'en-US' : 'es-MX'}
          />
          {Platform.OS === 'ios' ? (
            <Pressable
              onPress={() => { tapLight(); setOpen(false); }}
              style={styles.doneBtn}
              accessibilityRole="button"
            >
              <Text style={styles.doneText}>{t('common.done')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    minHeight: 54,
  },
  pressed: { opacity: 0.85 },
  label: { ...Typography.body, flex: 1, color: Colors.text },
  placeholder: { color: Colors.textTertiary },
  pickerWrap: {
    marginTop: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  doneBtn: {
    alignItems: 'center',
    paddingVertical: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  doneText: { ...Typography.headline, color: Colors.primary },
});
