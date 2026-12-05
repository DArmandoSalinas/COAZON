/** Read-only view of a diary someone shared with me. Nothing here can edit their data. */
import { useCallback, useState } from 'react';
import { Alert, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, LoadErrorBanner, Pill, Screen, SectionHeader } from '@/components/ui';
import { useLang } from '@/i18n';
import { getCareSummary, getProfile, leaveShare, setCareNotifications, type CareSummary } from '@/services/api';
import { CARE_METRIC_LABEL_KEY, CARE_METRIC_ORDER, careValueText } from '@/services/careFormat';
import { formatDateTime } from '@/services/datetime';
import { Colors, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

export default function CareViewScreen() {
  const { t, lang } = useLang();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const shareId = Number(id);
  const [data, setData] = useState<CareSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [unit, setUnit] = useState<'kg' | 'lb'>('kg');
  const l = lang === 'en' ? 'en' : 'es';

  const load = useCallback(() => {
    setFailed(false);
    getCareSummary(shareId).then(setData).catch(() => setFailed(true));
    getProfile().then((p) => setUnit(p.weight_unit === 'lb' ? 'lb' : 'kg')).catch(() => {});
  }, [shareId]);
  useFocusEffect(load);

  const name = data?.share.owner_name || t('care.unnamed');

  const toggle = (which: 'missed' | 'alerts', v: boolean) => {
    if (!data) return;
    const s = data.share;
    const next = { missed: which === 'missed' ? v : s.notify_missed, alerts: which === 'alerts' ? v : s.notify_alerts };
    setCareNotifications(shareId, next.missed, next.alerts)
      .then((share) => setData({ ...data, share }))
      .catch(() => {});
  };

  const leave = () => {
    tapLight();
    Alert.alert(t('care.leaveConfirmTitle'), t('care.leaveConfirmBody', { name }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('care.leave'), style: 'destructive', onPress: () => { void leaveShare(shareId).then(() => router.back()); } },
    ]);
  };

  return (
    <Screen title={data ? name : t('care.title')} onBack={() => router.back()}>
      {failed ? <LoadErrorBanner onRetry={load} /> : null}
      {data ? (
        <>
          <View style={styles.banner} accessibilityRole="text">
            <Text style={styles.bannerText}>{t('care.readOnly', { name })}</Text>
          </View>

          {data.adherence ? (
            <>
              <SectionHeader title={t('care.adherenceTitle')} />
              <Card style={styles.card}>
                <View style={styles.stats}>
                  {(['taken', 'missed', 'skipped', 'pending'] as const).map((k) => (
                    <View key={k} style={styles.stat} accessible accessibilityLabel={`${t(`care.${k}`)}: ${data.adherence![k]}`}>
                      <Text style={[styles.statNum, k === 'missed' && data.adherence![k] > 0 && { color: Colors.danger }]}>{data.adherence![k]}</Text>
                      <Text style={styles.statLabel}>{t(`care.${k}`)}</Text>
                    </View>
                  ))}
                </View>
                {data.adherence.recent.slice(0, 8).map((d, i) => (
                  <View key={i} style={styles.line}>
                    <Text style={styles.lineMain} numberOfLines={1}>{d.medication || t('care.medHidden')}</Text>
                    <Text style={styles.lineSub}>{formatDateTime(d.scheduled_for, l)}</Text>
                    <Pill label={t(`care.status_${d.status}`)} tone={d.status === 'taken' ? 'success' : d.status === 'missed' ? 'danger' : 'neutral'} />
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {data.readings ? (
            <>
              <SectionHeader title={t('care.readingsTitle')} />
              <Card style={styles.card}>
                {CARE_METRIC_ORDER.filter((k) => data.readings!.latest[k]).length === 0 ? <Text style={styles.lineSub}>{t('care.noData')}</Text> : null}
                {CARE_METRIC_ORDER.filter((k) => data.readings!.latest[k]).map((k) => {
                  const e = data.readings!.latest[k];
                  return (
                    <View key={k} style={styles.line}>
                      <Text style={styles.lineMain}>{t(CARE_METRIC_LABEL_KEY[k])}</Text>
                      <Text style={styles.lineValue}>{careValueText(e, unit)}</Text>
                      <Text style={styles.lineSub}>{formatDateTime(e.measured_at, l)}</Text>
                    </View>
                  );
                })}
              </Card>
            </>
          ) : null}

          {data.alerts ? (
            <>
              <SectionHeader title={t('care.alertsTitle')} />
              <Card style={styles.card}>
                {data.alerts.length === 0 ? <Text style={styles.lineSub}>{t('care.noAlerts')}</Text> : null}
                {data.alerts.slice(0, 10).map((e, i) => (
                  <View key={i} style={styles.line}>
                    <Text style={styles.lineMain}>{t(CARE_METRIC_LABEL_KEY[e.metric_key] ?? 'metrics.title')}</Text>
                    <Text style={[styles.lineValue, { color: Colors.danger }]}>{careValueText(e, unit)}</Text>
                    <Text style={styles.lineSub}>{formatDateTime(e.measured_at, l)}</Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          <SectionHeader title={t('care.noticesTitle')} />
          <Card style={styles.card}>
            {data.share.scopes.includes('adherence') ? (
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>{t('care.notifyMissed')}</Text>
                <Switch testID="care-notify-missed" value={data.share.notify_missed} onValueChange={(v) => toggle('missed', v)} accessibilityLabel={t('care.notifyMissed')} />
              </View>
            ) : null}
            {data.share.scopes.includes('alerts') ? (
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>{t('care.notifyAlerts')}</Text>
                <Switch testID="care-notify-alerts" value={data.share.notify_alerts} onValueChange={(v) => toggle('alerts', v)} accessibilityLabel={t('care.notifyAlerts')} />
              </View>
            ) : null}
          </Card>

          <Button label={t('care.leave')} variant="danger" onPress={leave} />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: Colors.surface, borderRadius: 12, padding: Spacing.md, marginBottom: Spacing.md, borderWidth: 1, borderColor: Colors.border },
  bannerText: { ...Typography.footnote, color: Colors.textSecondary },
  card: { gap: Spacing.sm, marginBottom: Spacing.md },
  stats: { flexDirection: 'row', justifyContent: 'space-between' },
  stat: { alignItems: 'center', flex: 1 },
  statNum: { fontSize: 26, fontWeight: '800', color: Colors.text },
  statLabel: { ...Typography.caption, color: Colors.textSecondary, textAlign: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 4, flexWrap: 'wrap' },
  lineMain: { ...Typography.subhead, flex: 1, minWidth: 110 },
  lineValue: { ...Typography.subhead, fontWeight: '700' },
  lineSub: { ...Typography.caption, color: Colors.textSecondary },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.md, minHeight: 44 },
  switchLabel: { ...Typography.body, flex: 1 },
});
