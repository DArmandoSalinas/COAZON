import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Share, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from '@/services/secureStore';
import { Button, Card, Screen } from '@/components/ui';
import { LegalUrls, PRIVACY_EMAIL } from '@/constants/legal';
import { useAuth } from '@/context/AuthContext';
import { useLang } from '@/i18n';
import {
  ApiError,
  exportAccount,
  getConsents,
  postConsent,
  updatePreferences,
} from '@/services/api';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { formatDateTime } from '@/services/datetime';
import { legalLinkKeys, type LegalLinkKey } from '@/services/legalLinks';

const HIDE_KEY = 'coazon.notif.hideMedNames';

export default function PrivacyCenter() {
  const { t, lang } = useLang();
  const { deleteAccountAndWipe, refreshGate, gate } = useAuth();
  const router = useRouter();
  const [aiOn, setAiOn] = useState(false);
  const [hideNames, setHideNames] = useState(true);
  const [history, setHistory] = useState<Array<{ doc_type: string; action: string; created_at: string | null; doc_version: string }>>([]);
  const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [password, setPassword] = useState('');

  const load = useCallback(() => {
    getConsents().then((res) => {
      setAiOn(res.ai_processing);
      setHistory(res.history);
      setHistoryState('ready');
    }).catch(() => setHistoryState((prev) => (prev === 'ready' ? 'ready' : 'error')));
    SecureStore.getItemAsync(HIDE_KEY).then((raw) => {
      setHideNames(raw == null ? true : raw !== '0');
    }).catch(() => {});
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const linkFor: Record<LegalLinkKey, { label: string; url: string }> = {
    privacy: { label: t('more.privacy'), url: LegalUrls.privacyPolicy },
    terms: { label: t('more.terms'), url: LegalUrls.terms },
    healthConsent: { label: t('more.healthConsent'), url: LegalUrls.healthConsent },
    ai: { label: t('more.aiPolicy'), url: LegalUrls.ai },
    consumerHealth: { label: t('more.consumerHealth'), url: LegalUrls.consumerHealth },
    aviso: { label: t('more.mxNotice'), url: LegalUrls.aviso },
    support: { label: t('more.support'), url: LegalUrls.support },
    deleteAccount: { label: t('more.deleteOnWeb'), url: LegalUrls.deleteAccount },
  };
  // Country-specific notices only where they apply (see services/legalLinks).
  const links = legalLinkKeys(gate?.country).map((k) => linkFor[k]);

  const toggleAi = async (next: boolean) => {
    setAiOn(next);
    try {
      await postConsent({ doc_type: 'ai_processing', action: next ? 'granted' : 'revoked' });
      await refreshGate();
    } catch {
      setAiOn(!next);
    }
  };

  const toggleHide = async (next: boolean) => {
    setHideNames(next);
    await SecureStore.setItemAsync(HIDE_KEY, next ? '1' : '0').catch(() => {});
    await updatePreferences({ hide_med_names: next }).catch(() => {});
  };

  const [exporting, setExporting] = useState(false);
  const exportJson = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const data = await exportAccount();
      await Share.share({ message: JSON.stringify(data, null, 2) });
    } catch {
      Alert.alert(t('launch.export'), t('launch.exportError'));
    } finally {
      setExporting(false);
    }
  };

  const revoke = () => {
    Alert.alert(t('launch.revoke'), t('launch.revokeBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('launch.export'),
        onPress: () => { void exportJson(); },
      },
      {
        text: t('launch.revoke'),
        style: 'destructive',
        onPress: async () => {
          try {
            await postConsent({ doc_type: 'health_data_consent', action: 'revoked' });
            await refreshGate();
          } catch {
            Alert.alert(t('launch.revoke'), t('launch.revokeError'));
          }
        },
      },
    ]);
  };

  const remove = () => {
    if (!password) {
      Alert.alert(t('more.deleteAccount'), t('launch.deletePassword'));
      return;
    }
    // Irreversible: one explicit, destructive confirmation before the request.
    Alert.alert(t('launch.deleteConfirmTitle'), t('launch.deleteConfirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('launch.deleteConfirmCta'), style: 'destructive', onPress: () => { void doRemove(); } },
    ]);
  };

  const doRemove = async () => {
    try {
      // Server delete, then SecureStore token, cache, offline queue,
      // scheduled reminders, and local reminder prefs.
      await deleteAccountAndWipe(password);
    } catch (e) {
      // Stay signed in. A wrong password is not a dead session.
      const wrong = e instanceof ApiError && (e.status === 401 || e.status === 403);
      if (wrong) setPassword('');
      Alert.alert(t('more.deleteAccount'), wrong ? t('launch.deleteWrongPassword') : t('more.deleteAccountError'));
    }
  };

  const mail = () => {
    const subject = encodeURIComponent(lang === 'en' ? 'COAZON privacy request' : 'Solicitud de privacidad COAZON');
    Linking.openURL(`mailto:${PRIVACY_EMAIL}?subject=${subject}`).catch(() => {});
  };

  return (
    <Screen title={t('launch.privacyTitle')} onBack={() => router.back()}>
      <Card style={styles.card}>
        {links.map((link) => (
          <Text key={link.url} style={styles.link} onPress={() => { Linking.openURL(link.url).catch(() => {}); }} accessibilityRole="link">
            {link.label}
          </Text>
        ))}
      </Card>

      <Card style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.label}>{t('launch.aiToggle')}</Text>
          <Switch accessibilityLabel={t('launch.aiToggle')} value={aiOn} onValueChange={(v) => { void toggleAi(v); }} />
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>{t('launch.hideNames')}</Text>
          <Switch accessibilityLabel={t('launch.hideNames')} value={hideNames} onValueChange={(v) => { void toggleHide(v); }} />
        </View>
      </Card>

      <Text style={styles.section}>{t('launch.history')}</Text>
      {historyState === 'loading' ? (
        <ActivityIndicator accessibilityLabel={t('common.loading')} style={styles.historyLoading} />
      ) : historyState === 'error' && history.length === 0 ? (
        <Text style={styles.history}>{t('consentLog.loadError')}</Text>
      ) : history.length === 0 ? (
        <Text style={styles.history}>{t('consentLog.empty')}</Text>
      ) : (
        [...history].reverse().map((row, i) => {
          const docKey = `consentLog.doc_${row.doc_type}`;
          const doc = t(docKey) === docKey ? t('consentLog.doc_unknown') : t(docKey);
          const action = row.action === 'granted' ? t('consentLog.action_granted')
            : row.action === 'revoked' ? t('consentLog.action_revoked') : row.action;
          const when = row.created_at ? formatDateTime(row.created_at, lang) : '';
          return (
            <View key={`${row.doc_type}-${i}`} style={styles.historyRow} accessible>
              <Text style={styles.historyDoc}>{doc}</Text>
              <Text style={styles.history}>
                {action} · {when} · {t('consentLog.version', { version: row.doc_version })}
              </Text>
            </View>
          );
        })
      )}

      <Button label={t('launch.export')} variant="secondary" loading={exporting} onPress={() => { void exportJson(); }} />
      <Button label={t('launch.revoke')} variant="secondary" onPress={revoke} />
      <TextInput
        style={styles.input}
        secureTextEntry
        accessibilityLabel={t('launch.deletePassword')}
        placeholder={t('launch.deletePassword')}
        placeholderTextColor={Colors.textTertiary}
        value={password}
        onChangeText={setPassword}
      />
      <Button label={t('more.deleteAccount')} onPress={remove} />
      <Button label={t('launch.contactPrivacy')} variant="secondary" onPress={mail} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: Spacing.md, gap: Spacing.sm },
  link: { ...Typography.body, color: Colors.primary, paddingVertical: Spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.md, minHeight: 48 },
  label: { ...Typography.footnote, color: Colors.text, flex: 1 },
  section: { ...Typography.subhead, fontWeight: '700', marginBottom: Spacing.sm },
  history: { ...Typography.caption, color: Colors.textSecondary, marginBottom: 4 },
  historyRow: { marginBottom: Spacing.sm },
  historyDoc: { ...Typography.body, color: Colors.text },
  historyLoading: { marginVertical: Spacing.sm },
  input: {
    ...Typography.body,
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    marginVertical: Spacing.sm,
    backgroundColor: Colors.surface,
  },
});
