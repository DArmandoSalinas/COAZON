import { useEffect, useState } from 'react';
import { Alert, Linking, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as SecureStore from '@/services/secureStore';
import { Button, Card, Screen } from '@/components/ui';
import { useLang } from '@/i18n';
import { syncMeasurementReminders } from '@/services/notifications';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { notifySuccess } from '@/services/haptics';

const PREF_KEY = 'coazon.notif.measure';

interface MeasurePrefs { enabled: boolean; morning: string; evening: string }
const DEFAULTS: MeasurePrefs = { enabled: false, morning: '08:00', evening: '20:00' };

export default function NotificationsSettings() {
  const { t } = useLang();
  const router = useRouter();
  const [prefs, setPrefs] = useState<MeasurePrefs>(DEFAULTS);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    SecureStore.getItemAsync(PREF_KEY).then((raw) => {
      if (raw) { try { setPrefs({ ...DEFAULTS, ...JSON.parse(raw) }); } catch {} }
    });
  }, []);

  const valid = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

  const save = async () => {
    setSaving(true);
    try {
      await SecureStore.setItemAsync(PREF_KEY, JSON.stringify(prefs));
      const ok = await syncMeasurementReminders({
        enabled: prefs.enabled,
        morning: valid(prefs.morning) ? prefs.morning : undefined,
        evening: valid(prefs.evening) ? prefs.evening : undefined,
      }, t);
      if (!ok) {
        Alert.alert(t('common.permissionDeniedTitle'), t('common.notificationsDenied'), [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('common.openSettings'), onPress: () => { void Linking.openSettings(); } },
        ]);
        return;
      }
      notifySuccess();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen title={t('notif.title')} onBack={() => router.back()}>
      <Text style={{ ...Typography.footnote, color: Colors.textSecondary, marginBottom: 12 }}>{t('launch.notifExplain')}</Text>
      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.flex}>
            <Text style={styles.label}>{t('notif.measureReminders')}</Text>
            <Text style={styles.desc}>{t('notif.measureDesc')}</Text>
          </View>
          <Switch accessibilityLabel={t('notif.measureReminders')}
            value={prefs.enabled}
            onValueChange={(v) => setPrefs((p) => ({ ...p, enabled: v }))}
            trackColor={{ true: Colors.primary, false: Colors.borderStrong }}
          />
        </View>

        {prefs.enabled ? (
          <View style={styles.times}>
            <View style={styles.timeField}>
              <Text style={styles.timeLabel}>{t('notif.morningTime')}</Text>
              <TextInput accessibilityLabel={t('notif.morningTime')}
                style={styles.timeInput}
                value={prefs.morning}
                onChangeText={(v) => setPrefs((p) => ({ ...p, morning: v }))}
                placeholder="08:00"
                placeholderTextColor={Colors.textTertiary}
                keyboardType="numbers-and-punctuation"
                maxLength={5}
              />
            </View>
            <View style={styles.timeField}>
              <Text style={styles.timeLabel}>{t('notif.eveningTime')}</Text>
              <TextInput accessibilityLabel={t('notif.eveningTime')}
                style={styles.timeInput}
                value={prefs.evening}
                onChangeText={(v) => setPrefs((p) => ({ ...p, evening: v }))}
                placeholder="20:00"
                placeholderTextColor={Colors.textTertiary}
                keyboardType="numbers-and-punctuation"
                maxLength={5}
              />
            </View>
          </View>
        ) : null}
      </Card>

      <Button label={t('common.save')} onPress={save} loading={saving} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.lg, marginBottom: Spacing.lg },
  rowBetween: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  flex: { flex: 1, gap: 4 },
  label: { ...Typography.body, fontWeight: '600' },
  desc: { ...Typography.footnote },
  times: { flexDirection: 'row', gap: Spacing.md },
  timeField: { flex: 1, gap: 6 },
  timeLabel: { ...Typography.footnote, fontWeight: '600' },
  timeInput: {
    ...Typography.title3, textAlign: 'center', backgroundColor: Colors.surfaceSunken,
    borderRadius: Radius.md, paddingVertical: Spacing.md,
  },
});
