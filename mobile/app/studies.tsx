import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, EmptyState, Pill, Screen, SectionHeader } from '@/components/ui';
import { useLang } from '@/i18n';
import {
  createAppointment,
  createStudy,
  deleteAppointment,
  deleteStudy,
  getAppointments,
  getStudies,
  updateStudy,
  type Appointment,
  type Study,
} from '@/services/api';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

const STATUS_CYCLE: Record<Study['status'], Study['status']> = {
  requested: 'scheduled',
  scheduled: 'done',
  done: 'requested',
};

export default function Studies() {
  const { t } = useLang();
  const router = useRouter();
  const [studies, setStudies] = useState<Study[]>([]);
  const [appts, setAppts] = useState<Appointment[]>([]);
  const [studyName, setStudyName] = useState('');
  const [apptTitle, setApptTitle] = useState('');
  const [apptLoc, setApptLoc] = useState('');
  const [apptDate, setApptDate] = useState('');

  const load = useCallback(() => {
    getStudies().then(setStudies).catch(() => {});
    getAppointments().then(setAppts).catch(() => {});
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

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

  const addAppt = async () => {
    if (!apptTitle.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(apptDate)) return;
    await createAppointment({ title: apptTitle.trim(), location: apptLoc.trim(), scheduled_at: `${apptDate}T09:00:00`, note: '' });
    setApptTitle(''); setApptLoc(''); setApptDate('');
    load();
  };

  const statusTone = (s: Study['status']) => (s === 'done' ? 'success' : s === 'scheduled' ? 'brand' : 'neutral');
  const statusLabel = (s: Study['status']) => t(`studies.status${s.charAt(0).toUpperCase()}${s.slice(1)}`);

  return (
    <Screen title={t('studies.title')} onBack={() => router.back()}>
      <SectionHeader title={t('studies.studiesSection')} />
      <Card style={styles.addCard}>
        <TextInput style={styles.input} value={studyName} onChangeText={setStudyName} placeholder={t('studies.studyName')} placeholderTextColor={Colors.textTertiary} />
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
                <Pressable onPress={() => cycleStatus(s)} style={styles.statusPress}>
                  <Pill label={statusLabel(s.status)} tone={statusTone(s.status)} />
                </Pressable>
              </View>
              <Pressable onPress={() => { deleteStudy(s.id).then(load); }} hitSlop={8}>
                <Ionicons name="trash-outline" size={20} color={Colors.textTertiary} />
              </Pressable>
            </Card>
          ))}
        </View>
      )}

      <SectionHeader title={t('studies.appointmentsSection')} />
      <Card style={styles.addCard}>
        <TextInput style={styles.input} value={apptTitle} onChangeText={setApptTitle} placeholder={t('studies.apptTitle')} placeholderTextColor={Colors.textTertiary} />
        <TextInput style={styles.input} value={apptLoc} onChangeText={setApptLoc} placeholder={t('studies.apptLocation')} placeholderTextColor={Colors.textTertiary} />
        <TextInput style={styles.input} value={apptDate} onChangeText={setApptDate} placeholder={t('studies.dateLabel')} placeholderTextColor={Colors.textTertiary} keyboardType="numbers-and-punctuation" />
        <Button label={t('studies.addAppointment')} icon="add" variant="secondary" onPress={addAppt} />
      </Card>
      {appts.length === 0 ? (
        <Card><EmptyState icon="calendar-outline" message={t('studies.emptyAppointments')} /></Card>
      ) : (
        <View style={styles.list}>
          {appts.map((a) => (
            <Card key={a.id} style={styles.row}>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>{a.title}</Text>
                <Text style={styles.rowSub}>{new Date(a.scheduled_at).toLocaleDateString()}{a.location ? ` · ${a.location}` : ''}</Text>
              </View>
              <Pressable onPress={() => { deleteAppointment(a.id).then(load); }} hitSlop={8}>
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
  addCard: { gap: Spacing.sm, marginBottom: Spacing.md },
  input: {
    ...Typography.body, backgroundColor: Colors.surfaceSunken, borderRadius: Radius.md,
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.md, minHeight: 48,
  },
  list: { gap: Spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  rowBody: { flex: 1, gap: 6 },
  rowTitle: { ...Typography.body, fontWeight: '600' },
  rowSub: { ...Typography.footnote },
  statusPress: { alignSelf: 'flex-start' },
});
