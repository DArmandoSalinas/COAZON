import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ConsentBox } from '@/components/ConsentBox';
import { COUNTRIES } from '@/constants/countries';
import { useAuth } from '@/context/AuthContext';
import { useLang } from '@/i18n';
import { deleteAccount, exportAccount, postConsent } from '@/services/api';
import { Share } from 'react-native';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { Button } from '@/components/ui';

const DOC_LABEL: Record<string, 'launch.terms' | 'launch.health' | 'launch.consumerHealth' | 'launch.aiOptional'> = {
  privacy_policy: 'launch.terms',
  terms: 'launch.terms',
  health_data_consent: 'launch.health',
  consumer_health_policy: 'launch.consumerHealth',
  ai_processing: 'launch.aiOptional',
};

export function ReconsentModal() {
  const { t, lang } = useLang();
  const { gate, refreshGate, signOut } = useAuth();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [password, setPassword] = useState('');
  const [country, setCountry] = useState(gate?.country ?? '');
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const missing = (gate?.missing ?? []).filter((item) => item !== 'country');
  const revoked = gate?.revoked ?? [];
  const visible = !!gate && !gate.consentOk;
  const healthRevoked = revoked.includes('health_data_consent');

  if (!visible) return null;

  const accept = async () => {
    setBusy(true);
    try {
      for (const doc of missing) {
        if (!checked[doc]) continue;
        await postConsent({
          doc_type: doc,
          action: 'granted',
          password: doc === 'health_data_consent' ? password : undefined,
          country: country || undefined,
        });
      }
      if ((gate?.missing ?? []).includes('country') && country && missing.length === 0) {
        await postConsent({ doc_type: 'privacy_policy', action: 'granted', country });
      }
      await refreshGate();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen">
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>{t('launch.reconsentTitle')}</Text>
        <Text style={styles.body}>{healthRevoked ? t('launch.revokeBody') : t('launch.reconsentBody')}</Text>
        {(gate?.missing ?? []).includes('country') ? (
          <View style={styles.countries}>
            {COUNTRIES.map((c) => (
              <Pressable key={c.code} onPress={() => setCountry(c.code)} accessibilityRole="button" accessibilityState={{ selected: country === c.code }}>
                <Text style={[styles.chip, country === c.code && styles.chipOn]}>{lang === 'en' ? c.en : c.es}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {missing.map((doc) => (
          <ConsentBox
            key={doc}
            checked={!!checked[doc]}
            highlighted={doc === 'health_data_consent'}
            label={t(DOC_LABEL[doc] ?? 'launch.terms')}
            onToggle={() => setChecked((prev) => ({ ...prev, [doc]: !prev[doc] }))}
          />
        ))}
        {missing.includes('health_data_consent') ? (
          <TextInput
            style={styles.input}
            secureTextEntry
            accessibilityLabel={t('launch.deletePassword')}
            placeholder={t('launch.deletePassword')}
            placeholderTextColor={Colors.textTertiary}
            value={password}
            onChangeText={setPassword}
          />
        ) : null}
        <Button label={t('common.save')} onPress={accept} loading={busy} />
        <Button label={t('launch.declineExport')} variant="secondary" onPress={() => { void exportAccount().then((data) => Share.share({ message: JSON.stringify(data) })); }} />
        {deleteError ? <Text style={styles.body}>{deleteError}</Text> : null}
        <Button
          label={t('launch.declineDelete')}
          variant="secondary"
          onPress={() => {
            void (async () => {
              setDeleteError(null);
              if (!password) {
                setDeleteError(t('launch.deletePassword'));
                return;
              }
              try {
                await deleteAccount(password);
                await signOut();
              } catch {
                setDeleteError(t('more.deleteAccountError'));
              }
            })();
          }}
        />
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.lg, paddingTop: 64, backgroundColor: Colors.background, gap: Spacing.sm },
  title: { ...Typography.title2, marginBottom: Spacing.sm },
  body: { ...Typography.body, color: Colors.textSecondary, marginBottom: Spacing.md },
  countries: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  chip: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: Radius.full, backgroundColor: Colors.surface, overflow: 'hidden' },
  chipOn: { backgroundColor: Colors.primary, color: Colors.textOnPrimary },
  input: {
    ...Typography.body,
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    backgroundColor: Colors.surface,
  },
});
