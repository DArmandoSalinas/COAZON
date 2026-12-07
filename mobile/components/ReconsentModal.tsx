import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ConsentBox } from '@/components/ConsentBox';
import { COUNTRIES } from '@/constants/countries';
import { useAuth } from '@/context/AuthContext';
import { useProfile } from '@/context/ProfileContext';
import { reconsentVisible } from '@/services/languagePicker';
import { useLang } from '@/i18n';
import { ApiError, exportAccount, postConsent } from '@/services/api';
import { Share } from 'react-native';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { Button } from '@/components/ui';
import { friendlyError } from '@/services/errors';

const DOC_LABEL: Record<string, 'launch.terms' | 'launch.health' | 'launch.consumerHealth' | 'launch.aiOptional'> = {
  privacy_policy: 'launch.terms',
  terms: 'launch.terms',
  health_data_consent: 'launch.health',
  consumer_health_policy: 'launch.consumerHealth',
  ai_processing: 'launch.aiOptional',
};

/** Privacy Policy and Terms share one checkbox, as on sign-up. */
const BUNDLE: Record<string, string> = { privacy_policy: 'terms', terms: 'terms' };

export function ReconsentModal() {
  const { gate, state } = useAuth();
  const { hasProfile } = useProfile();
  const { confirmed } = useLang();
  // The language picker comes first: no consent text until a language is chosen.
  const visible = reconsentVisible({ confirmed, authState: state, gate, hasProfile });
  // Mount the form only while it is needed, so checkboxes and the typed
  // password never carry over to the next account on this device.
  if (!visible) return null;
  return <ReconsentForm />;
}

function ReconsentForm() {
  const { t, lang } = useLang();
  const { gate, refreshGate, deleteAccountAndWipe, signOut } = useAuth();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [age, setAge] = useState(false);
  const [password, setPassword] = useState('');
  const [country, setCountry] = useState(gate?.country ?? '');
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const missing = (gate?.missing ?? []).filter((item) => item !== 'country');
  const revoked = gate?.revoked ?? [];
  const healthRevoked = revoked.includes('health_data_consent');
  const boxKey = (doc: string) => BUNDLE[doc] ?? doc;
  const boxes = Array.from(new Set(missing.map(boxKey)));

  const needsCountry = (gate?.missing ?? []).includes('country');
  const needsPassword = missing.includes('health_data_consent');
  const canSave =
    age
    && missing.every((doc) => doc === 'ai_processing' || !!checked[boxKey(doc)])
    && (!needsPassword || password.length > 0)
    && (!needsCountry || !!country);

  const accept = async () => {
    setBusy(true);
    setSaveError(null);
    try {
      for (const doc of missing) {
        if (!checked[boxKey(doc)]) continue;
        await postConsent({
          doc_type: doc,
          action: 'granted',
          password: doc === 'health_data_consent' ? password : undefined,
          country: country || undefined,
          age_confirmed: age,
        });
      }
      if ((gate?.missing ?? []).includes('country') && country && missing.length === 0) {
        await postConsent({ doc_type: 'privacy_policy', action: 'granted', country, age_confirmed: age });
      }
      await refreshGate();
    } catch (e) {
      const wrong = e instanceof ApiError && (e.status === 401 || e.status === 403) && !(e.detail && typeof e.detail === 'object');
      if (wrong) setPassword('');
      setSaveError(wrong ? t('launch.deleteWrongPassword') : friendlyError(e, t, 'common.saveError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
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
        {/* Same age confirmation as sign-up. */}
        <ConsentBox checked={age} onToggle={() => setAge((v) => !v)} label={t('launch.age')} />
        {boxes.map((key) => (
          <ConsentBox
            key={key}
            checked={!!checked[key]}
            highlighted={key === 'health_data_consent'}
            label={t(DOC_LABEL[key] ?? 'launch.terms')}
            onToggle={() => setChecked((prev) => ({ ...prev, [key]: !prev[key] }))}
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
        {saveError ? <Text style={styles.error} accessibilityRole="alert">{saveError}</Text> : null}
        <Button label={t('common.save')} onPress={accept} loading={busy} disabled={!canSave} />
        <Button label={t('launch.declineExport')} variant="secondary" onPress={() => { void exportAccount().then((data) => Share.share({ message: JSON.stringify(data) })).catch(() => {}); }} />
        {deleteError ? <Text style={styles.error} accessibilityRole="alert">{deleteError}</Text> : null}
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
                await deleteAccountAndWipe(password);
              } catch (e) {
                const wrong = e instanceof ApiError && (e.status === 401 || e.status === 403);
                if (wrong) setPassword('');
                setDeleteError(wrong ? t('launch.deleteWrongPassword') : t('more.deleteAccountError'));
              }
            })();
          }}
        />
        <Button label={t('more.signOut')} variant="ghost" onPress={() => { void signOut(); }} />
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.lg, paddingTop: 64, backgroundColor: Colors.background, gap: Spacing.sm },
  title: { ...Typography.title2, marginBottom: Spacing.sm },
  body: { ...Typography.body, color: Colors.textSecondary, marginBottom: Spacing.md },
  error: { ...Typography.footnote, color: Colors.danger },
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
