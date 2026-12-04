import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Button, Screen } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useLang } from '@/i18n';
import { acknowledgeDisclaimer, getMe, getRegion } from '@/services/api';
import { Colors, Spacing, Typography } from '@/constants/theme';

export default function Disclaimer() {
  const { t } = useLang();
  const { refreshGate, gate } = useAuth();
  const router = useRouter();
  const [number, setNumber] = useState(gate?.country ? '…' : '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getMe()
      .then((me) => (me.country ? getRegion(me.country) : null))
      .then((region) => setNumber(region?.emergency_number || ''))
      .catch(() => setNumber(''));
  }, []);

  const accept = async () => {
    setSaving(true);
    try {
      await acknowledgeDisclaimer();
      await refreshGate();
      router.replace('/limits' as Href);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen title={t('launch.disclaimerTitle')}>
      <Text style={styles.body}>{t('launch.disclaimerBody', { number: number || t('emergency.callButton') })}</Text>
      <Button label={t('launch.disclaimerAck')} onPress={accept} loading={saving} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { ...Typography.body, color: Colors.text, marginBottom: Spacing.lg },
});
