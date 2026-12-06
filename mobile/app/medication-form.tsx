import { formatTimeInput, padTime } from '@/services/timeInput';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '@/components/ui';
import { DateField } from '@/components/DateField';
import { DrugNameField, StrengthChips } from '@/components/DrugNameField';
import { applySuggestion, matchDrugName, type DrugSuggestion } from '@/services/drugSearch';
import { useLang } from '@/i18n';
import {
  ApiError,
  addDoseChange,
  archiveMedication,
  createMedication,
  deleteMedication,
  deleteDoseNote,
  getDoseNotes,
  type DoseNote,
  getInjections,
  getMedications,
  logInjection,
  updateMedication,
  type CourseType,
  type DoseChange,
  type InjectionLog,
  type InjectionSite,
  type MedForm,
  type Medication,
  type MedicationInput,
  type ScheduleType,
} from '@/services/api';
import { friendlyError } from '@/services/errors';
import { noteReminderSaved } from '@/services/reviewPrompt';
import {
  syncMedicationReminders,
  syncTreatmentEndReminders,
  getEndReminderPref,
  setEndReminderPref,
  DEFAULT_END_REMINDER,
} from '@/services/notifications';
import { addDaysISO, daysUntilISO, inclusiveDurationDays, localISODate, parseISODateLocal } from '@/services/dates';
import { formatDate, formatISODay } from '@/services/datetime';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { notifySuccess, tapLight } from '@/services/haptics';

const FORMS: MedForm[] = ['tablet', 'capsule', 'injection', 'drops', 'other'];
const SCHEDULES: ScheduleType[] = ['fixed_times', 'every_x_hours', 'daily', 'weekly'];
const DURATION_PRESETS = [7, 14, 21, 30];
const LEAD_PRESETS = [1, 2, 3];
const EXTEND_PRESETS = [7, 14, 30];

export default function MedicationForm() {
  const { t, lang } = useLang();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const editId = params.id ? Number(params.id) : null;

  const [loading, setLoading] = useState(!!editId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [dose, setDose] = useState('');
  const [form, setForm] = useState<MedForm>('tablet');
  const [scheduleType, setScheduleType] = useState<ScheduleType>('daily');
  const [times, setTimes] = useState<string[]>(['08:00']);
  const [intervalHours, setIntervalHours] = useState('12');
  const [weekday, setWeekday] = useState(0);
  const [course, setCourse] = useState<CourseType>('continuous');
  const [startDate, setStartDate] = useState(localISODate());
  const [durationDays, setDurationDays] = useState('14');
  const [endRemind, setEndRemind] = useState(DEFAULT_END_REMINDER.remind);
  const [endLeadDays, setEndLeadDays] = useState(DEFAULT_END_REMINDER.leadDays);
  const [quantity, setQuantity] = useState('');
  const [refillThreshold, setRefillThreshold] = useState('');
  const [notes, setNotes] = useState('');
  const [withFood, setWithFood] = useState(false);
  const [archived, setArchived] = useState(false);

  const [picked, setPicked] = useState<DrugSuggestion | null>(null);
  const [doseNotes, setDoseNotes] = useState<DoseNote[]>([]);
  const [doseChanges, setDoseChanges] = useState<DoseChange[]>([]);
  const [injections, setInjections] = useState<InjectionLog[]>([]);
  const [dcDose, setDcDose] = useState('');
  const [dcDate, setDcDate] = useState('');

  const reloadDetail = async () => {
    if (!editId) return;
    try { setInjections(await getInjections(editId)); } catch { /* ignore */ }
  };

  useEffect(() => {
    if (!editId) return;
    (async () => {
      try {
        const meds = await getMedications(true);
        const med = meds.find((m) => m.id === editId);
        if (med) { hydrate(med); setDoseChanges(med.dose_changes || []); }
        setInjections(await getInjections(editId).catch(() => []));
        setDoseNotes(await getDoseNotes(90, editId).catch(() => []));
        const pref = await getEndReminderPref(editId).catch(() => DEFAULT_END_REMINDER);
        setEndRemind(pref.remind);
        setEndLeadDays(pref.leadDays);
      } catch {
        /* ignore */
      } finally {
        setLoading(false);
      }
    })();
  }, [editId]);

  // End date is always derived from the start date + duration so the two can
  // never drift apart. Duration is inclusive (start day counts as day 1).
  const endDate = useMemo(() => {
    const n = Number(durationDays);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !Number.isFinite(n) || n < 1) return '';
    return addDaysISO(startDate, n - 1);
  }, [startDate, durationDays]);

  const endDateLabel = useMemo(() => {
    const d = parseISODateLocal(endDate);
    return d ? formatDate(d, lang, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }) : '';
  }, [endDate, lang]);

  useFocusEffect(useCallback(() => {
    if (!editId) return;
    getDoseNotes(90, editId).then(setDoseNotes).catch(() => {});
  }, [editId]));

  // Strengths printed in the bundled source for what was picked (or typed).
  const strengthOptions = useMemo(
    () => (picked ? picked.strengths : matchDrugName(name, lang === 'en' ? 'us' : 'mx')?.strengths ?? []),
    [picked, name, lang],
  );

  const removeDoseNote = (n: DoseNote) => {
    Alert.alert(t('doseNote.deleteTitle'), '', [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          try { await deleteDoseNote(n.id); setDoseNotes((prev) => prev.filter((x) => x.id !== n.id)); } catch { /* keep */ }
        },
      },
    ]);
  };

  const extendBy = (delta: number) => {
    tapLight();
    const ended = endDate ? daysUntilISO(endDate) < 0 : true;
    if (ended) {
      // Course already over → start a fresh window from today.
      setStartDate(localISODate());
      setDurationDays(String(delta));
    } else {
      const current = Number(durationDays) || inclusiveDurationDays(startDate, endDate) || 1;
      setDurationDays(String(current + delta));
    }
  };

  const SITES: InjectionSite[] = ['abdomen', 'thigh', 'arm'];
  const nextSite: InjectionSite = (() => {
    if (injections.length === 0) return 'abdomen';
    const last = injections[0].site;
    return SITES[(SITES.indexOf(last) + 1) % SITES.length];
  })();

  const doLogInjection = async (site: InjectionSite) => {
    if (!editId) return;
    tapLight();
    await logInjection(editId, site).catch(() => {});
    await reloadDetail();
    notifySuccess();
  };

  const doAddDoseChange = async () => {
    if (!editId || !dcDose.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(dcDate)) return;
    const dc = await addDoseChange(editId, { effective_date: dcDate, new_dose: dcDose.trim() }).catch(() => null);
    if (dc) {
      setDoseChanges((prev) => [...prev, dc]);
      setDcDose(''); setDcDate('');
      notifySuccess();
    }
  };

  function hydrate(med: Medication) {
    setName(med.name);
    setBrand(med.brand);
    setDose(med.dose);
    setForm(med.form);
    setScheduleType(med.schedule_type === 'custom' ? 'daily' : med.schedule_type);
    setTimes(med.times.length ? med.times : ['08:00']);
    setIntervalHours(String(med.interval_hours ?? 12));
    setWeekday(med.weekday ?? 0);
    setCourse(med.course_type);
    if (med.course_type === 'short' && med.end_date) {
      const start = med.start_date || localISODate();
      setStartDate(start);
      setDurationDays(String(Math.max(1, inclusiveDurationDays(start, med.end_date))));
    }
    setQuantity(med.quantity != null ? String(med.quantity) : '');
    setRefillThreshold(med.refill_threshold != null ? String(med.refill_threshold) : '');
    setNotes(med.notes);
    setWithFood(/aliment|food/i.test(med.notes));
    setArchived(med.archived);
  }

  const weekdayLabels = useMemo(
    () => [t('weekdays.mon'), t('weekdays.tue'), t('weekdays.wed'), t('weekdays.thu'), t('weekdays.fri'), t('weekdays.sat'), t('weekdays.sun')],
    [t],
  );

  const updateTime = (i: number, v: string) => setTimes((prev) => prev.map((x, j) => (j === i ? v : x)));
  const addTime = () => setTimes((prev) => [...prev, '20:00']);
  const removeTime = (i: number) => setTimes((prev) => (prev.length > 1 ? prev.filter((_, j) => j !== i) : prev));

  const buildPayload = (): MedicationInput => {
    let payloadTimes = times.map((x) => padTime(formatTimeInput(x)));
    if (scheduleType === 'daily') payloadTimes = [payloadTimes[0] || '08:00'];
    if (scheduleType === 'weekly') payloadTimes = [payloadTimes[0] || '09:00'];
    if (scheduleType === 'every_x_hours') payloadTimes = [payloadTimes[0] || '08:00'];

    const finalNotes = withFood && !notes ? t('medForm.withFood') : notes;

    const isShort = course === 'short';
    const hasWindow = isShort && /^\d{4}-\d{2}-\d{2}$/.test(startDate) && !!endDate;

    return {
      name: name.trim(),
      brand: brand.trim(),
      form,
      dose: dose.trim(),
      notes: finalNotes,
      schedule_type: scheduleType,
      times: payloadTimes,
      interval_hours: scheduleType === 'every_x_hours' ? Number(intervalHours) || 12 : null,
      weekday: scheduleType === 'weekly' ? weekday : null,
      course_type: course,
      start_date: hasWindow ? startDate : null,
      end_date: hasWindow ? endDate : null,
      quantity: quantity ? Number(quantity) : null,
      refill_threshold: refillThreshold ? Number(refillThreshold) : null,
      is_injection: form === 'injection',
    };
  };

  const save = async () => {
    setError(null);
    setSaving(true);
    try {
      const payload = buildPayload();
      let savedId = editId;
      if (editId) await updateMedication(editId, payload);
      else savedId = (await createMedication(payload)).id;
      if (savedId != null) {
        await setEndReminderPref(savedId, { remind: endRemind, leadDays: endLeadDays });
      }
      const meds = await getMedications();
      await syncMedicationReminders(meds, t);
      await syncTreatmentEndReminders(meds, t);
      if (payload.times.length > 0 || payload.schedule_type === 'every_x_hours') void noteReminderSaved();
      notifySuccess();
      router.back();
    } catch (e) {
      setError(friendlyError(e, t, 'common.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const toggleArchive = async () => {
    if (!editId) return;
    tapLight();
    try {
      await archiveMedication(editId, !archived);
      const meds = await getMedications();
      await syncMedicationReminders(meds, t);
      await syncTreatmentEndReminders(meds, t);
      notifySuccess();
      router.back();
    } catch (e) {
      setError(friendlyError(e, t, 'common.saveError'));
    }
  };

  const confirmDelete = () => {
    Alert.alert(t('medForm.delete'), name, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          if (!editId) return;
          try {
            await deleteMedication(editId);
            const meds = await getMedications();
            await syncMedicationReminders(meds, t);
            await syncTreatmentEndReminders(meds, t);
            router.back();
          } catch { /* ignore */ }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Text style={styles.topTitle}>{editId ? t('medForm.editTitle') : t('medForm.newTitle')}</Text>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.close')}>
          <Ionicons name="close" size={26} color={Colors.textSecondary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
        <Field label={t('medForm.name')}>
          <DrugNameField
            testID="med-name"
            value={name}
            onChangeText={(v) => { setName(v); setPicked(null); }}
            onPick={(s) => {
              const f = applySuggestion(s);
              setPicked(s);
              setName(f.name);
              if (f.brand) setBrand(f.brand);
              if (f.form) setForm(f.form);
            }}
            inputStyle={styles.input}
            placeholder={t('medForm.namePlaceholder')}
          />
        </Field>
        <Field label={t('medForm.brand')}>
          <TextInput accessibilityLabel={t('medForm.brand')} style={styles.input} value={brand} onChangeText={setBrand} placeholder={t('medForm.brand')} placeholderTextColor={Colors.textTertiary} />
        </Field>
        <Field label={t('medForm.dose')}>
          <TextInput testID="med-dose" accessibilityLabel={t('medForm.dose')} style={styles.input} value={dose} onChangeText={setDose} placeholder={t('medForm.dosePlaceholder')} placeholderTextColor={Colors.textTertiary} />
          <StrengthChips strengths={strengthOptions} value={dose} onPick={setDose} />
        </Field>

        <Field label={t('medForm.form')}>
          <ChipRow
            options={FORMS.map((f) => ({ key: f, label: t(`medForm.form${f.charAt(0).toUpperCase()}${f.slice(1)}`) }))}
            value={form}
            onChange={(v) => setForm(v as MedForm)}
          />
        </Field>

        <Field label={t('medForm.schedule')}>
          <ChipRow
            options={[
              { key: 'fixed_times', label: t('medForm.schedFixed') },
              { key: 'every_x_hours', label: t('medForm.schedEveryX') },
              { key: 'daily', label: t('medForm.schedDaily') },
              { key: 'weekly', label: t('medForm.schedWeekly') },
            ]}
            value={scheduleType}
            onChange={(v) => setScheduleType(v as ScheduleType)}
            wrap
          />
        </Field>

        {(scheduleType === 'fixed_times') && (
          <Field label={t('medForm.times')}>
            {times.map((time, i) => (
              <View key={i} style={styles.timeRow}>
                <TextInput accessibilityLabel={t('medForm.times')} style={[styles.input, styles.timeInput]} value={time} onChangeText={(v) => updateTime(i, formatTimeInput(v))} placeholder="08:00" placeholderTextColor={Colors.textTertiary} keyboardType="number-pad" maxLength={5} autoCorrect={false} />
                {times.length > 1 && (
                  <Pressable onPress={() => removeTime(i)} hitSlop={8} style={styles.removeBtn} accessibilityRole="button" accessibilityLabel={t('common.removeItem', { item: time || t('medForm.times') })}>
                    <Ionicons name="remove-circle-outline" size={24} color={Colors.danger} />
                  </Pressable>
                )}
              </View>
            ))}
            <Pressable onPress={() => { tapLight(); addTime(); }} style={styles.addRow} accessibilityRole="button" accessibilityLabel={t('medForm.addTime')}>
              <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
              <Text style={styles.addText}>{t('medForm.addTime')}</Text>
            </Pressable>
          </Field>
        )}

        {scheduleType === 'daily' && (
          <Field label={t('medForm.times')}>
            <TextInput accessibilityLabel={t('medForm.times')} style={styles.input} value={times[0]} onChangeText={(v) => updateTime(0, formatTimeInput(v))} placeholder="08:00" placeholderTextColor={Colors.textTertiary} keyboardType="number-pad" maxLength={5} autoCorrect={false} />
          </Field>
        )}

        {scheduleType === 'every_x_hours' && (
          <>
            <Field label={t('medForm.everyHours')}>
              <TextInput accessibilityLabel={t('medForm.everyHours')} style={styles.input} value={intervalHours} onChangeText={setIntervalHours} keyboardType="number-pad" placeholder="12" placeholderTextColor={Colors.textTertiary} />
            </Field>
            <Field label={t('medForm.times')}>
              <TextInput accessibilityLabel={t('medForm.times')} style={styles.input} value={times[0]} onChangeText={(v) => updateTime(0, formatTimeInput(v))} placeholder="08:00" placeholderTextColor={Colors.textTertiary} keyboardType="number-pad" maxLength={5} autoCorrect={false} />
            </Field>
          </>
        )}

        {scheduleType === 'weekly' && (
          <>
            <Field label={t('medForm.weekday')}>
              <ChipRow options={weekdayLabels.map((l, i) => ({ key: String(i), label: l }))} value={String(weekday)} onChange={(v) => setWeekday(Number(v))} wrap />
            </Field>
            <Field label={t('medForm.times')}>
              <TextInput accessibilityLabel={t('medForm.times')} style={styles.input} value={times[0]} onChangeText={(v) => updateTime(0, v)} placeholder="09:00" placeholderTextColor={Colors.textTertiary} keyboardType="numbers-and-punctuation" />
            </Field>
          </>
        )}

        <Field label={t('medForm.course')}>
          <ChipRow
            options={[
              { key: 'continuous', label: t('medForm.courseContinuous') },
              { key: 'short', label: t('medForm.courseShort') },
            ]}
            value={course}
            onChange={(v) => setCourse(v as CourseType)}
          />
        </Field>

        {course === 'short' ? (
          <View style={styles.treatmentBox}>
            <Text style={styles.detailTitle}>{t('medForm.treatmentSection')}</Text>
            <Text style={styles.treatmentHint}>{t('medForm.treatmentHint')}</Text>

            <Field label={t('medForm.startDate')}>
              <DateField value={startDate} onChange={setStartDate} />
            </Field>

            <Field label={t('medForm.durationDays')}>
              <ChipRow
                options={DURATION_PRESETS.map((d) => ({ key: String(d), label: t('medForm.nDays', { n: d }) }))}
                value={durationDays}
                onChange={setDurationDays}
                wrap
              />
              <View style={styles.customRow}>
                <Text style={styles.customLabel}>{t('medForm.customDays')}</Text>
                <TextInput accessibilityLabel={t('medForm.durationDays')}
                  style={[styles.input, styles.customInput]}
                  value={durationDays}
                  onChangeText={(v) => setDurationDays(v.replace(/[^0-9]/g, ''))}
                  keyboardType="number-pad"
                  placeholder="14"
                  placeholderTextColor={Colors.textTertiary}
                  maxLength={3}
                />
              </View>
            </Field>

            {endDate ? (
              <View style={styles.endRow}>
                <Ionicons name="flag-outline" size={16} color={Colors.primary} />
                <Text style={styles.endText}>{t('medForm.endsOn', { date: endDateLabel })}</Text>
              </View>
            ) : null}

            <View style={styles.switchRow}>
              <View style={styles.switchTextCol}>
                <Text style={styles.switchLabel}>{t('medForm.remindBeforeEnd')}</Text>
                <Text style={styles.treatmentHint}>{t('medForm.remindBeforeEndDesc')}</Text>
              </View>
              <Switch accessibilityLabel={t('medForm.remindBeforeEnd')} value={endRemind} onValueChange={setEndRemind} trackColor={{ true: Colors.primary }} />
            </View>

            {endRemind ? (
              <Field label={t('medForm.remindLead')}>
                <ChipRow
                  options={LEAD_PRESETS.map((d) => ({ key: String(d), label: t('medForm.nDaysBefore', { n: d }) }))}
                  value={String(endLeadDays)}
                  onChange={(v) => setEndLeadDays(Number(v))}
                  wrap
                />
              </Field>
            ) : null}

            {editId && endDate ? (
              <View style={styles.extendBox}>
                <Text style={styles.treatmentHint}>{t('medForm.extendHint')}</Text>
                <View style={styles.chipRow}>
                  {EXTEND_PRESETS.map((d) => (
                    <Pressable key={d} onPress={() => extendBy(d)} style={[styles.chip, styles.extendChip]} accessibilityRole="button">
                      <Text style={styles.extendChipText}>{t('medForm.extendBy', { n: d })}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        <Field label={t('medForm.quantity')}>
          <TextInput accessibilityLabel={t('medForm.quantity')} style={styles.input} value={quantity} onChangeText={setQuantity} keyboardType="number-pad" placeholder="60" placeholderTextColor={Colors.textTertiary} />
        </Field>

        {quantity ? (
          <Field label={t('medForm.refillThreshold')}>
            <TextInput accessibilityLabel={t('medForm.refillThreshold')} style={styles.input} value={refillThreshold} onChangeText={setRefillThreshold} keyboardType="number-pad" placeholder="7" placeholderTextColor={Colors.textTertiary} />
          </Field>
        ) : null}

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{t('medForm.withFood')}</Text>
          <Switch accessibilityLabel={t('medForm.withFood')} value={withFood} onValueChange={setWithFood} trackColor={{ true: Colors.primary }} />
        </View>

        <Field label={t('medForm.notes')}>
          <TextInput accessibilityLabel={t('medForm.notes')} style={[styles.input, styles.multiline]} value={notes} onChangeText={setNotes} placeholder={t('medForm.notesPlaceholder')} placeholderTextColor={Colors.textTertiary} multiline />
        </Field>

        {editId && form === 'injection' ? (
          <View style={styles.detailSection}>
            <Text style={styles.detailTitle}>{t('medForm.injectionSection')}</Text>
            <Text style={styles.detailHint}>
              {t('medForm.lastSite')}: {injections[0] ? t(`medForm.site_${injections[0].site}`) : '—'} · {t('medForm.nextSite')}: {t(`medForm.site_${nextSite}`)}
            </Text>
            <View style={styles.chipRow}>
              {SITES.map((s) => (
                <Pressable
                  key={s}
                  onPress={() => doLogInjection(s)}
                  style={[styles.chip, s === nextSite && styles.chipSuggested]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: s === nextSite }}
                >
                  <Text style={[styles.chipText, s === nextSite && styles.chipTextActive]}>{t(`medForm.site_${s}`)}</Text>
                </Pressable>
              ))}
            </View>
            {injections.length > 0 ? (
              <View style={styles.logList}>
                {injections.slice(0, 5).map((inj) => (
                  <Text key={inj.id} style={styles.logItem}>
                    {formatDate(inj.applied_at, lang, { day: 'numeric', month: 'short', year: 'numeric' })} · {t(`medForm.site_${inj.site}`)}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {editId ? (
          <View style={styles.detailSection}>
            <Text style={styles.detailTitle}>{t('medForm.doseChangesSection')}</Text>
            {doseChanges.length === 0 ? (
              <Text style={styles.detailHint}>{t('medForm.noDoseChanges')}</Text>
            ) : (
              <View style={styles.logList}>
                {doseChanges.map((dc) => (
                  <Text key={dc.id} style={styles.logItem}>
                    {formatISODay(dc.effective_date, lang)} · {dc.new_dose}{dc.note ? ` · ${dc.note}` : ''}
                  </Text>
                ))}
              </View>
            )}
            <View style={styles.timeRow}>
              <TextInput accessibilityLabel={t('medForm.newDose')} style={[styles.input, styles.timeInput]} value={dcDose} onChangeText={setDcDose} placeholder={t('medForm.newDose')} placeholderTextColor={Colors.textTertiary} />
              <View style={styles.timeInput}>
                <DateField value={dcDate} onChange={setDcDate} placeholder={t('medForm.effectiveDate')} />
              </View>
            </View>
            <Pressable onPress={doAddDoseChange} style={styles.addRow} accessibilityRole="button" accessibilityLabel={t('medForm.addDoseChange')}>
              <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
              <Text style={styles.addText}>{t('medForm.addDoseChange')}</Text>
            </Pressable>
          </View>
        ) : null}

        {editId ? (
          <View style={styles.detailSection}>
            <Text style={styles.detailTitle}>{t('doseNote.section')}</Text>
            {doseNotes.length === 0 ? (
              <Text style={styles.detailHint}>{t('doseNote.none')}</Text>
            ) : (
              <View style={styles.logList}>
                {doseNotes.slice(0, 10).map((n) => (
                  <View key={n.id} style={styles.noteRow}>
                    <Text style={[styles.logItem, styles.noteText]}>
                      {formatDate(new Date(n.noted_at), lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      {' · '}
                      {[...n.tags.map((tag) => t(`doseNote.tag_${tag}`)), n.note].filter(Boolean).join(', ')}
                    </Text>
                    <Pressable onPress={() => removeDoseNote(n)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('doseNote.deleteTitle')}>
                      <Ionicons name="trash-outline" size={18} color={Colors.textTertiary} />
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
            <Pressable
              onPress={() => router.push({ pathname: '/dose-note', params: { medId: String(editId), name } })}
              style={styles.addRow}
              accessibilityRole="button"
              accessibilityLabel={t('doseNote.add')}
            >
              <Ionicons name="create-outline" size={20} color={Colors.primary} />
              <Text style={styles.addText}>{t('doseNote.add')}</Text>
            </Pressable>
          </View>
        ) : null}

        {error ? <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text> : null}

        <Button label={t('medForm.save')} onPress={save} loading={saving} disabled={!name.trim() || loading} style={styles.save} />
        {editId ? (
          <Button
            label={archived ? t('medForm.unarchive') : t('medForm.archive')}
            icon={archived ? 'arrow-up-circle-outline' : 'archive-outline'}
            onPress={toggleArchive}
            variant="secondary"
            style={styles.deleteBtn}
          />
        ) : null}
        {editId ? <Button label={t('medForm.delete')} onPress={confirmDelete} variant="ghost" style={styles.deleteBtn} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

function ChipRow({
  options,
  value,
  onChange,
  wrap = true,
}: {
  options: { key: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
  wrap?: boolean;
}) {
  return (
    <View style={[styles.chipRow, wrap && styles.chipWrap]}>
      {options.map((o) => {
        const active = value === o.key;
        return (
          <Pressable
            key={o.key}
            onPress={() => { tapLight(); onChange(o.key); }}
            style={[styles.chip, active && styles.chipActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  noteText: { flex: 1 },
  container: { flex: 1, backgroundColor: Colors.background },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md },
  topTitle: { ...Typography.title3 },
  content: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xxl },
  field: { marginBottom: Spacing.md },
  label: { ...Typography.subhead, color: Colors.textSecondary, marginBottom: Spacing.sm },
  input: {
    ...Typography.body,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    minHeight: 50,
  },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.sm },
  timeInput: { flex: 1 },
  removeBtn: { padding: 4 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, paddingVertical: Spacing.sm },
  addText: { ...Typography.subhead, color: Colors.primary, fontWeight: '600' },
  chipRow: { flexDirection: 'row', gap: Spacing.sm },
  chipWrap: { flexWrap: 'wrap' },
  chip: { paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md, borderRadius: Radius.md, backgroundColor: Colors.surfaceSunken },
  chipActive: { backgroundColor: Colors.primary },
  chipSuggested: { backgroundColor: Colors.primary },
  chipText: { ...Typography.subhead, color: Colors.textSecondary },
  chipTextActive: { color: Colors.textOnPrimary, fontWeight: '700' },
  detailSection: { marginTop: Spacing.lg, paddingTop: Spacing.lg, borderTopWidth: 1, borderTopColor: Colors.border },
  detailTitle: { ...Typography.headline, marginBottom: Spacing.sm },
  detailHint: { ...Typography.footnote, marginBottom: Spacing.sm },
  logList: { gap: 4, marginBottom: Spacing.sm },
  logItem: { ...Typography.footnote, color: Colors.textSecondary },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: Spacing.sm, marginBottom: Spacing.sm },
  switchTextCol: { flex: 1, paddingRight: Spacing.md, gap: 2 },
  switchLabel: { ...Typography.body },
  treatmentBox: {
    marginBottom: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceSunken,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.xs,
  },
  treatmentHint: { ...Typography.footnote, color: Colors.textSecondary, marginBottom: Spacing.sm },
  customRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.sm },
  customLabel: { ...Typography.subhead, color: Colors.textSecondary, flex: 1 },
  customInput: { width: 90, minHeight: 44, textAlign: 'center' },
  endRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, paddingVertical: Spacing.xs, marginBottom: Spacing.sm },
  endText: { ...Typography.subhead, color: Colors.text, fontWeight: '600' },
  extendBox: { marginTop: Spacing.sm, paddingTop: Spacing.md, borderTopWidth: 1, borderTopColor: Colors.border },
  extendChip: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.primary },
  extendChipText: { ...Typography.subhead, color: Colors.primary, fontWeight: '700' },
  error: { ...Typography.footnote, color: Colors.danger, marginBottom: Spacing.md },
  save: { marginTop: Spacing.md },
  deleteBtn: { marginTop: Spacing.sm },
});
