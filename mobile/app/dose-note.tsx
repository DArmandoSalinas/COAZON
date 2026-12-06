import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Screen } from '@/components/ui';
import { useLang } from '@/i18n';
import { addDoseNote, DOSE_NOTE_TAGS, type DoseNoteTag } from '@/services/api';
import { friendlyError } from '@/services/errors';
import { buildDoseNote } from '@/services/doseNotes';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { notifySuccess, tapLight } from '@/services/haptics';

/** "Did you notice anything?" after a dose. Words are the person's; nothing is interpreted. */
export default function DoseNoteScreen() {
  const { t } = useLang();
  const router = useRouter();
  const params = useLocalSearchParams<{ medId: string; name?: string; scheduledFor?: string }>();
  const [tags, setTags] = useState<DoseNoteTag[]>([]);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (tag: DoseNoteTag) => {
    tapLight();
    setTags((prev) => (prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]));
  };

  const payload = buildDoseNote({ medId: Number(params.medId), scheduledFor: params.scheduledFor, tags, note });

  const save = async () => {
    if (!payload) return;
    setSaving(true);
    setError(null);
    try {
      await addDoseNote(payload);
      notifySuccess();
      router.back();
    } catch (e) {
      setError(friendlyError(e, t, 'common.saveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen title={t('doseNote.title')} subtitle={params.name || undefined} onBack={() => router.back()}>
      <Card>
        <Text style={styles.label}>{t('doseNote.question')}</Text>
        <View style={styles.chips}>
          {DOSE_NOTE_TAGS.map((tag) => {
            const on = tags.includes(tag);
            return (
              <Pressable
                key={tag}
                onPress={() => toggle(tag)}
                style={[styles.chip, on && styles.chipOn]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={t(`doseNote.tag_${tag}`)}
                testID={`dose-note-tag-${tag}`}
              >
                {on ? <Ionicons name="checkmark" size={16} color={Colors.textOnPrimary} /> : null}
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{t(`doseNote.tag_${tag}`)}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[styles.label, styles.gap]}>{t('doseNote.free')}</Text>
        <TextInput
          style={styles.input}
          value={note}
          onChangeText={(v) => setNote(v.slice(0, 500))}
          placeholder={t('doseNote.placeholder')}
          placeholderTextColor={Colors.textTertiary}
          multiline
          accessibilityLabel={t('doseNote.free')}
          testID="dose-note-text"
        />
        <Text style={styles.hint}>{t('doseNote.hint')}</Text>
      </Card>
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      <Button label={t('doseNote.save')} icon="save-outline" onPress={save} loading={saving} disabled={!payload} style={styles.save} testID="dose-note-save" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  label: { ...Typography.subhead, color: Colors.text, fontWeight: '600', marginBottom: Spacing.sm },
  gap: { marginTop: Spacing.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 14, borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  chipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { ...Typography.callout, color: Colors.text },
  chipTextOn: { color: Colors.textOnPrimary, fontWeight: '700' },
  input: { ...Typography.body, minHeight: 96, textAlignVertical: 'top', backgroundColor: Colors.surfaceSunken, borderRadius: Radius.md, padding: Spacing.md, borderWidth: 1, borderColor: Colors.border },
  hint: { ...Typography.caption, color: Colors.textTertiary, marginTop: Spacing.sm },
  error: { ...Typography.footnote, color: Colors.danger, marginTop: Spacing.md },
  save: { marginTop: Spacing.lg },
});
