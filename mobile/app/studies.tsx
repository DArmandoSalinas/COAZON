import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, EmptyState, Pill, Screen, SectionHeader } from '@/components/ui';
import { DateField } from '@/components/DateField';
import { useLang } from '@/i18n';
import {
  createAppointment,
  createStudy,
  deleteAppointment,
  deleteStudy,
  getAppointments,
  getStudies,
  updateAppointment,
  updateStudy,
  type Appointment,
  type Study,
} from '@/services/api';
import { localISODate } from '@/services/dates';
import { formatDate, parseServerDate } from '@/services/datetime';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

const STATUS_CYCLE: Record<Study['status'], Study['status']> = {
  requested: 'scheduled',
  scheduled: 'done',
  done: 'requested',
};

function apptDateISO(a: Appointment): string {
  const d = parseServerDate(a.scheduled_at);
  return localISODate(d);
}

export default function Studies() {
  const { t, lang } = useLang();
  const router = useRouter();
  const [studies, setStudies] = useState<Study[]>([]);
  const [appts, setAppts] = useState<Appointment[]>([]);
  const [studyName, setStudyName] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const [apptTitle, setApptTitle] = useState('');
  const [apptLoc, setApptLoc] = useState('');
  const [apptDate, setApptDate] = useState(localISODate());
  const [saving, setSaving] = useState(false);

  const confirmRemove = (name: string, remove: () => Promise<unknown>) => {
    Alert.alert(t('studies.deleteTitle', { name }), t('studies.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () => {
          remove().then(load).catch(() => Alert.alert(t('studies.deleteError')));
        },
      },
    ]);
  };

  const load = useCallback(() => {
    getStudies().then(setStudies).catch(() => {});
    getAppointments().then(setAppts).catch(() => {});
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const resetApptForm = () => {
    setEditId(null);
    setApptTitle('');
    setApptLoc('');
    setApptDate(localISODate());
  };

  const addStudy = async () => {
    if (!studyName.trim()) return;
    await createStudy({ name: studyName.trim(), status: 'requested', requested_date: null, scheduled_date: null, result_note: '' });
    setStudyName('');
    load();
  };

  const cycleStatus = async (s: Study) => {
    tapLight();
    const next = STATUS_CYCLE[s.status];
    setStudies((prev) => prev.map((x) => (x.id === s.id ? { ...x, status: next } : x)));
    await updateStudy(s.id, { ...s, status: next }).catch(() => load());
  };

  const saveAppt = async () => {
    if (!apptTitle.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(apptDate)) return;
    setSaving(true);
    try {
      const payload = {
        title: apptTitle.trim(),
        location: apptLoc.trim(),
        scheduled_at: `${apptDate}T09:00:00`,
        note: '',
      };
      if (editId != null) await updateAppointment(editId, payload);
      else await createAppointment(payload);
      resetApptForm();
      load();
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (a: Appointment) => {
    tapLight();
    setEditId(a.id);
    setApptTitle(a.title);
    setApptLoc(a.location);
    setApptDate(apptDateISO(a));
  };

  const statusTone = (s: Study['status']) => (s === 'done' ? 'success' : s === 'scheduled' ? 'brand' : 'neutral');
  const statusLabel = (s: Study['status']) => t(`studies.status${s.charAt(0).toUpperCase()}${s.slice(1)}`);

  return (
    <Screen title={t('studies.title')} onBack={() => router.back()}>
      <SectionHeader title={t('studies.studiesSection')} />
      <Card style={styles.addCard}>
        <TextInput accessibilityLabel={t('studies.studyName')} style={styles.input} value={studyName} onChangeText={setStudyName} placeholder={t('studies.studyName')} placeholderTextColor={Colors.textTertiary} />
        <Button label={t('studies.addStudy')} icon="add" variant="secondary" onPress={addStudy} />
      </Card>
      {studies.length === 0 ? (
        <Card><EmptyState icon="flask-outline" message={t('studies.emptyStudies')} /></Card>
      ) : (
        <View style={styles.list}>
          {studies.map((s) => (
            <Card key={s.id} style={styles.row}>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>{s.name}</Text>
                <Pressable accessibilityRole="button" onPress={() => cycleStatus(s)} style={styles.statusPress}>
                  <Pill label={statusLabel(s.status)} tone={statusTone(s.status)} />
                </Pressable>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={`${t('common.delete')}: ${s.name}`} onPress={() => confirmRemove(s.name, () => deleteStudy(s.id))} hitSlop={12} style={styles.trash}>
                <Ionicons name="trash-outline" size={20} color={Colors.textTertiary} />
              </Pressable>
            </Card>
          ))}
        </View>
      )}

      <SectionHeader title={t('studies.appointmentsSection')} />
      <Card style={styles.addCard}>
        <TextInput accessibilityLabel={t('studies.apptTitle')} style={styles.input} value={apptTitle} onChangeText={setApptTitle} placeholder={t('studies.apptTitle')} placeholderTextColor={Colors.textTertiary} />
        <TextInput accessibilityLabel={t('studies.apptLocation')} style={styles.input} value={apptLoc} onChangeText={setApptLoc} placeholder={t('studies.apptLocation')} placeholderTextColor={Colors.textTertiary} />
        <DateField value={apptDate} onChange={setApptDate} />
        <View style={styles.apptActions}>
          <Button
            label={editId != null ? t('common.save') : t('studies.addAppointment')}
            icon={editId != null ? 'checkmark' : 'add'}
            variant="secondary"
            onPress={saveAppt}
            loading={saving}
            style={{ flex: 1 }}
          />
          {editId != null ? (
            <Button label={t('common.cancel')} variant="ghost" onPress={resetApptForm} />
          ) : null}
        </View>
      </Card>
      {appts.length === 0 ? (
        <Card><EmptyState icon="calendar-outline" message={t('studies.emptyAppointments')} /></Card>
      ) : (
        <View style={styles.list}>
          {appts.map((a) => (
            <Card key={a.id} style={styles.row}>
              <Pressable onPress={() => startEdit(a)} style={styles.rowBody} accessibilityRole="button">
                <Text style={styles.rowTitle}>{a.title}</Text>
                <Text style={styles.rowSub}>{formatDate(a.scheduled_at, lang, { day: 'numeric', month: 'short', year: 'numeric' })}{a.location ? ` · ${a.location}` : ''}</Text>
                <Text style={styles.editHint}>{t('common.edit')}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`${t('common.delete')}: ${a.title || t('studies.apptTitle')}`} onPress={() => confirmRemove(a.title || t('studies.apptTitle'), () => deleteAppointment(a.id))} hitSlop={12} style={styles.trash}>
                <Ionicons name="trash-outline" size={20} color={Colors.textTertiary} />
              </Pressable>
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  trash: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  addCard: { gap: Spacing.sm, marginBottom: Spacing.md },
  input: {
    ...Typography.body, backgroundColor: Colors.surfaceSunken, borderRadius: Radius.md,
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.md, minHeight: 48,
  },
  apptActions: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'center' },
  list: { gap: Spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  rowBody: { flex: 1, gap: 6 },
  rowTitle: { ...Typography.body, fontWeight: '600' },
  rowSub: { ...Typography.footnote },
  editHint: { ...Typography.caption, color: Colors.primary },
  statusPress: { alignSelf: 'flex-start' },
});
