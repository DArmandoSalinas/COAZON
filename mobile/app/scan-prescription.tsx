import { useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, EmptyState, Screen } from '@/components/ui';
import { useLang } from '@/i18n';
import { createMedication, getConsents, parsePrescription, postConsent, type CourseType, type MedForm, type ParsedMedication, type ScheduleType } from '@/services/api';
import { prepareForReview, saveApproved, scanNotice, type ReviewMed } from '@/services/scanReview';
import { shouldGatePrescriptionScan } from '@/services/consentFlow';
import { syncMedicationReminders } from '@/services/notifications';
import { getMedications } from '@/services/api';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { notifySuccess, tapLight } from '@/services/haptics';

type Phase = 'pick' | 'analyzing' | 'review' | 'saving';

function parseTimesInput(raw: string): string[] {
  return raw
    .split(/[,;\s]+/)
    .map((t) => t.trim())
    .filter((t) => /^\d{1,2}:\d{2}$/.test(t));
}

export default function ScanPrescription() {
  const { t, lang } = useLang();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('pick');
  const [meds, setMeds] = useState<ReviewMed[]>([]);
  const [selected, setSelected] = useState<Record<number, boolean>>({});
  const [notice, setNotice] = useState('');

  const updateMed = <K extends keyof ReviewMed>(index: number, key: K, value: ReviewMed[K]) => {
    setMeds((prev) => prev.map((m, i) => (i === index ? { ...m, [key]: value } : m)));
  };

  const handleImage = async (uri: string) => {
    setPhase('analyzing');
    setNotice('');
    try {
      // Re-encoding to JPEG here drops the photo's EXIF (including GPS); the
      // server strips metadata again before the image goes to the AI provider.
      const manipulated = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { width: 1200 } }],
        { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG, base64: true },
      );
      const res = await parsePrescription(manipulated.base64 || '');
      setNotice(scanNotice(res, t));
      if (!res.ai_available) {
        setMeds([]);
        setPhase('review');
        return;
      }
      setMeds(prepareForReview(res.medications, lang === 'en' ? 'us' : 'mx'));
      setSelected(Object.fromEntries(res.medications.map((_, i) => [i, true])));
      setPhase('review');
    } catch {
      setNotice(t('scan.noMeds'));
      setPhase('review');
    }
  };

  const gateThen = async (next: () => Promise<void>) => {
    const consents = await getConsents().catch(() => null);
    const allowed = !!consents?.ai_processing;
    if (shouldGatePrescriptionScan(allowed) === 'explain') {
      Alert.alert(t('scan.title'), t('launch.scanExplain'), [
        { text: t('launch.manual'), style: 'cancel', onPress: () => router.replace('/medication-form') },
        {
          text: t('launch.allowAi'),
          onPress: () => {
            void postConsent({ doc_type: 'ai_processing', action: 'granted' }).then(next).catch(() => setNotice(t('scan.unavailable')));
          },
        },
      ]);
      return;
    }
    await next();
  };

  const takePhoto = async () => {
    await gateThen(async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      setNotice(t('scan.cameraDenied'));
      Alert.alert(t('common.permissionDeniedTitle'), t('common.cameraPermissionDenied'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.openSettings'), onPress: () => { Linking.openSettings().catch(() => {}); } },
      ]);
      return;
    }
    const r = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (!r.canceled && r.assets[0]) handleImage(r.assets[0].uri);
    });
  };

  const pickImage = async () => {
    await gateThen(async () => {
    // The system photo picker (PHPicker on iOS, Photo Picker on Android) runs
    // out of process and hands back only the photo the person picks, so no
    // photo-library permission is requested.
    const r = await ImagePicker.launchImageLibraryAsync({
      quality: 0.7,
      mediaTypes: ['images'],
      allowsMultipleSelection: false,
      exif: false,
    });
    if (!r.canceled && r.assets[0]) handleImage(r.assets[0].uri);
    });
  };

  const confirm = async () => {
    setPhase('saving');
    try {
      // The confirm button is the only caller: approval is explicit.
      await saveApproved(meds, selected, { approved: true, create: createMedication });
      const all = await getMedications();
      await syncMedicationReminders(all, t);
      notifySuccess();
      router.back();
    } catch {
      setNotice(t('common.saveError'));
      setPhase('review');
    }
  };

  const selectedCount = meds.filter((_, i) => selected[i] && meds[i].name.trim()).length;

  return (
    <Screen title={t('scan.title')} onBack={() => router.back()}>
      {phase === 'pick' ? (
        <>
          <Card accent style={styles.introCard}>
            <Ionicons name="scan-outline" size={40} color={Colors.primary} />
            <Text style={styles.intro}>{t('scan.instructions')}</Text>
          </Card>
          <Button label={t('scan.takePhoto')} icon="camera-outline" onPress={takePhoto} style={styles.btn} />
          <Button label={t('scan.pickImage')} icon="image-outline" variant="secondary" onPress={pickImage} style={styles.btn} />
        </>
      ) : null}

      {phase === 'analyzing' ? (
        <Card style={styles.center}>
          <ActivityIndicator size="large" color={Colors.primary} />
          <Text style={styles.analyzing}>{t('scan.analyzing')}</Text>
        </Card>
      ) : null}

      {phase === 'review' || phase === 'saving' ? (
        <>
          {notice ? <Card style={styles.noticeCard}><Text style={styles.notice}>{notice}</Text></Card> : null}
          {meds.length === 0 ? (
            <>
              <Card><EmptyState icon="document-outline" message={t('scan.noMeds')} /></Card>
              <Button label={t('scan.manualEntry')} icon="create-outline" onPress={() => router.replace('/medication-form')} style={styles.btn} />
              <Button label={t('scan.pickImage')} icon="image-outline" variant="secondary" onPress={() => setPhase('pick')} style={styles.btn} />
            </>
          ) : (
            <>
              <Text style={styles.reviewTitle}>{t('scan.reviewTitle')}</Text>
              <Text style={styles.reviewNote}>{t('scan.reviewNote')}</Text>
              <Text style={styles.photoNote}>{t('scan.photoNotKept')}</Text>
              <View style={styles.list}>
                {meds.map((m, i) => {
                  const on = !!selected[i];
                  return (
                    <Card key={i} style={[styles.medCard, !on && styles.medCardOff]} accent={on}>
                      <Pressable
                        onPress={() => { tapLight(); setSelected((s) => ({ ...s, [i]: !s[i] })); }}
                        style={styles.includeRow}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        accessibilityLabel={t('scan.include')}
                      >
                        <Ionicons
                          name={on ? 'checkbox' : 'square-outline'}
                          size={26}
                          color={on ? Colors.primary : Colors.textTertiary}
                        />
                        <Text style={[styles.includeLabel, on && styles.includeLabelOn]}>
                          {t('scan.include')}
                        </Text>
                      </Pressable>

                      <Field label={t('medForm.name')}>
                        <TextInput
                          style={styles.input}
                          value={m.name}
                          accessibilityLabel={t('medForm.name')}
                          onChangeText={(v) => updateMed(i, 'name', v)}
                          placeholder={t('medForm.namePlaceholder')}
                          placeholderTextColor={Colors.textTertiary}
                          editable={phase === 'review'}
                        />
                      </Field>

                      {m.match ? (
                        <View style={styles.matchRow}>
                          <Ionicons name="checkmark-circle" size={16} color={Colors.success} />
                          <Text style={styles.matchText}>
                            {t(m.match.source === 'mx' ? 'scan.matchMx' : 'scan.matchUs', { name: m.match.name })}
                          </Text>
                        </View>
                      ) : null}

                      <Field label={t('scan.activeIngredient')}>
                        <TextInput
                          style={styles.input}
                          value={m.active_ingredient || ''}
                          accessibilityLabel={t('scan.activeIngredient')}
                          onChangeText={(v) => updateMed(i, 'active_ingredient', v)}
                          placeholder={t('scan.activeIngredientPlaceholder')}
                          placeholderTextColor={Colors.textTertiary}
                          editable={phase === 'review'}
                        />
                      </Field>

                      <Field label={t('scan.strength')}>
                        <TextInput
                          style={styles.input}
                          value={m.strength || ''}
                          accessibilityLabel={t('scan.strength')}
                          onChangeText={(v) => updateMed(i, 'strength', v)}
                          placeholder="50 mg"
                          placeholderTextColor={Colors.textTertiary}
                          editable={phase === 'review'}
                        />
                        {m.match && m.match.strengths.length > 0 ? (
                          <View style={styles.chips}>
                            {m.match.strengths.slice(0, 6).map((st) => (
                              <Pressable
                                key={st}
                                onPress={() => { tapLight(); Keyboard.dismiss(); updateMed(i, 'strength', st); }}
                                style={[styles.chip, m.strength === st && styles.chipOn]}
                                accessibilityRole="button"
                                accessibilityLabel={`${t('scan.strength')} ${st}`}
                                disabled={phase !== 'review'}
                              >
                                <Text style={[styles.chipText, m.strength === st && styles.chipTextOn]}>{st}</Text>
                              </Pressable>
                            ))}
                          </View>
                        ) : null}
                      </Field>

                      <Field label={t('scan.presentation')}>
                        <TextInput
                          style={styles.input}
                          value={m.presentation || ''}
                          accessibilityLabel={t('scan.presentation')}
                          onChangeText={(v) => updateMed(i, 'presentation', v)}
                          placeholder={t('scan.presentationPlaceholder')}
                          placeholderTextColor={Colors.textTertiary}
                          editable={phase === 'review'}
                        />
                      </Field>

                      <Field label={t('scan.doseHowMuch')}>
                        <TextInput
                          style={[styles.input, styles.doseInput]}
                          value={m.dose}
                          accessibilityLabel={t('medForm.dose')}
                          onChangeText={(v) => updateMed(i, 'dose', v)}
                          placeholder={t('medForm.dosePlaceholder')}
                          placeholderTextColor={Colors.textTertiary}
                          editable={phase === 'review'}
                        />
                      </Field>

                      <Field label={t('medForm.brand')}>
                        <TextInput
                          style={styles.input}
                          value={m.brand || ''}
                          accessibilityLabel={t('medForm.brand')}
                          onChangeText={(v) => updateMed(i, 'brand', v)}
                          placeholder={t('medForm.brand')}
                          placeholderTextColor={Colors.textTertiary}
                          editable={phase === 'review'}
                        />
                      </Field>

                      {m.scheduleMissing ? (
                        <Text style={styles.missing}>{t('scan.scheduleMissing')}</Text>
                      ) : null}
                      <Field label={t('scan.timesHint')}>
                        <TextInput
                          style={styles.input}
                          value={(m.times || []).join(', ')}
                          accessibilityLabel={t('scan.timesHint')}
                          onChangeText={(v) => updateMed(i, 'times', parseTimesInput(v))}
                          placeholder="08:00, 20:00"
                          placeholderTextColor={Colors.textTertiary}
                          keyboardType="numbers-and-punctuation"
                          editable={phase === 'review'}
                        />
                      </Field>

                      {m.schedule_type === 'every_x_hours' ? (
                        <Field label={t('medForm.everyHours')}>
                          <TextInput
                            style={styles.input}
                            value={m.interval_hours != null ? String(m.interval_hours) : ''}
                            accessibilityLabel={t('medForm.everyHours')}
                            onChangeText={(v) => {
                              const n = parseInt(v.replace(/\D/g, ''), 10);
                              updateMed(i, 'interval_hours', Number.isFinite(n) && n > 0 ? n : null);
                            }}
                            placeholder="12"
                            placeholderTextColor={Colors.textTertiary}
                            keyboardType="number-pad"
                            editable={phase === 'review'}
                          />
                        </Field>
                      ) : null}

                      <Field label={t('medForm.notes')}>
                        <TextInput
                          style={[styles.input, styles.notesInput]}
                          value={m.notes || ''}
                          accessibilityLabel={t('medForm.notes')}
                          onChangeText={(v) => updateMed(i, 'notes', v)}
                          placeholder={t('medForm.notesPlaceholder')}
                          placeholderTextColor={Colors.textTertiary}
                          multiline
                          editable={phase === 'review'}
                        />
                      </Field>

                      <Field label={t('medForm.form')}>
                        <Choices
                          options={FORMS.map((f) => ({ key: f, label: t(`medForm.form${f.charAt(0).toUpperCase()}${f.slice(1)}`) }))}
                          value={m.form}
                          disabled={phase !== 'review'}
                          onChange={(v) => {
                            updateMed(i, 'form', v as MedForm);
                            updateMed(i, 'is_injection', v === 'injection');
                          }}
                        />
                      </Field>

                      <Field label={t('medForm.schedule')}>
                        <Choices
                          options={SCHEDULES.map((k) => ({ key: k, label: t(SCHEDULE_LABEL[k]) }))}
                          value={m.schedule_type}
                          disabled={phase !== 'review'}
                          onChange={(v) => updateMed(i, 'schedule_type', v as ScheduleType)}
                        />
                      </Field>

                      {m.schedule_type === 'weekly' ? (
                        <Field label={t('medForm.weekday')}>
                          <Choices
                            options={WEEKDAY_KEYS.map((k, idx) => ({ key: String(idx), label: t(`weekdays.${k}`) }))}
                            value={String(m.weekday ?? 0)}
                            disabled={phase !== 'review'}
                            onChange={(v) => updateMed(i, 'weekday', Number(v))}
                          />
                        </Field>
                      ) : null}

                      <Field label={t('medForm.course')}>
                        <Choices
                          options={[
                            { key: 'continuous', label: t('medForm.courseContinuous') },
                            { key: 'short', label: t('medForm.courseShort') },
                          ]}
                          value={m.course_type || 'continuous'}
                          disabled={phase !== 'review'}
                          onChange={(v) => updateMed(i, 'course_type', v as CourseType)}
                        />
                      </Field>

                      <Field label={t('medForm.quantity')}>
                        <TextInput
                          style={styles.input}
                          value={m.quantity != null ? String(m.quantity) : ''}
                          accessibilityLabel={t('medForm.quantity')}
                          onChangeText={(v) => {
                            const n = parseInt(v.replace(/\D/g, ''), 10);
                            updateMed(i, 'quantity', Number.isFinite(n) && n > 0 ? n : null);
                          }}
                          placeholder="30"
                          placeholderTextColor={Colors.textTertiary}
                          keyboardType="number-pad"
                          editable={phase === 'review'}
                        />
                      </Field>

                      <Text style={styles.scheduleHint}>{scheduleLabel(m, t)}</Text>
                    </Card>
                  );
                })}
              </View>
              <Button
                label={t('scan.confirmAll')}
                icon="save-outline"
                loading={phase === 'saving'}
                disabled={selectedCount === 0}
                onPress={confirm}
                style={styles.btn}
              />
            </>
          )}
        </>
      ) : null}
    </Screen>
  );
}

const FORMS: MedForm[] = ['tablet', 'capsule', 'injection', 'drops', 'other'];
const SCHEDULES: ScheduleType[] = ['fixed_times', 'every_x_hours', 'daily', 'weekly'];
const SCHEDULE_LABEL: Record<string, string> = {
  fixed_times: 'medForm.schedFixed',
  every_x_hours: 'medForm.schedEveryX',
  daily: 'medForm.schedDaily',
  weekly: 'medForm.schedWeekly',
};
const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** Editable choice chips for AI-read fields. Nothing here saves; only "confirm" does. */
function Choices({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { key: string; label: string }[];
  value: string;
  onChange: (key: string) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.choices} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => { if (!disabled) { tapLight(); onChange(o.key); } }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled: !!disabled }}
            accessibilityLabel={o.label}
            style={[styles.choice, on && styles.choiceOn]}
          >
            <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

function scheduleLabel(m: ParsedMedication, t: (k: string, vars?: Record<string, string | number>) => string): string {
  if (m.schedule_type === 'every_x_hours' && m.interval_hours) return t('scan.scheduleEvery', { n: m.interval_hours });
  if (m.schedule_type === 'fixed_times' || m.schedule_type === 'daily') return (m.times || []).join(', ');
  if (m.schedule_type === 'weekly') return t('scan.scheduleWeekly');
  return '';
}

const styles = StyleSheet.create({
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  choice: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  choiceOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  choiceText: { ...Typography.footnote, color: Colors.text },
  choiceTextOn: { color: Colors.textOnPrimary, fontWeight: '700' },
  introCard: { alignItems: 'center', gap: Spacing.md, marginBottom: Spacing.lg },
  intro: { ...Typography.callout, color: Colors.textSecondary, textAlign: 'center' },
  btn: { marginTop: Spacing.sm },
  center: { alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xl },
  analyzing: { ...Typography.callout, color: Colors.textSecondary },
  noticeCard: { backgroundColor: Colors.warningSoft, marginBottom: Spacing.md },
  notice: { ...Typography.footnote, color: Colors.text },
  reviewTitle: { ...Typography.title3, marginBottom: Spacing.xs },
  reviewNote: { ...Typography.footnote, marginBottom: Spacing.xs },
  photoNote: { ...Typography.caption, color: Colors.textTertiary, marginBottom: Spacing.md },
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  matchText: { ...Typography.caption, color: Colors.textSecondary, flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  chipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { ...Typography.footnote, color: Colors.text },
  chipTextOn: { color: Colors.textOnPrimary, fontWeight: '700' },
  missing: { ...Typography.footnote, color: Colors.text, fontWeight: '600', backgroundColor: Colors.warningSoft, borderRadius: Radius.md, padding: Spacing.sm },
  list: { gap: Spacing.md },
  medCard: { gap: Spacing.sm },
  medCardOff: { opacity: 0.55 },
  includeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.xs },
  includeLabel: { ...Typography.subhead, color: Colors.textSecondary },
  includeLabelOn: { color: Colors.primary, fontWeight: '700' },
  field: { gap: 6 },
  fieldLabel: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '700' },
  input: {
    ...Typography.body,
    backgroundColor: Colors.surfaceSunken,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    minHeight: 50,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  doseInput: { ...Typography.headline, color: Colors.primary },
  notesInput: { minHeight: 72, textAlignVertical: 'top' },
  scheduleHint: { ...Typography.caption, color: Colors.textTertiary, marginTop: Spacing.xs },
});
