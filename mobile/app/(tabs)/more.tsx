import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { Card, Screen } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useLang, type LangChoice } from '@/i18n';
import { deleteAccount, getMe } from '@/services/api';
import { LegalUrls } from '@/constants/legal';
import { BrandTint, Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

export default function More() {
  const { t, choice, setChoice } = useLang();
  const { signOut } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');

  useEffect(() => { getMe().then((me) => setEmail(me.email)).catch(() => {}); }, []);

  const openUrl = (url: string) => {
    tapLight();
    Linking.openURL(url).catch(() => {});
  };

  const rows: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean }[] = [
    { icon: 'flask-outline', label: t('more.studies'), onPress: () => router.push('/studies') },
    { icon: 'sparkles-outline', label: t('assistant.title'), onPress: () => router.push('/assistant') },
    { icon: 'alert-circle-outline', label: t('more.emergency'), onPress: () => router.push('/emergency'), danger: true },
    { icon: 'call-outline', label: t('more.contacts'), onPress: () => router.push('/contacts') },
    { icon: 'notifications-outline', label: t('more.notifications'), onPress: () => router.push('/notifications-settings') },
  ];

  const langOptions: LangChoice[] = ['system', 'es', 'en'];

  const confirmSignOut = () => {
    tapLight();
    Alert.alert(t('more.signOut'), t('more.signOutConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('more.signOut'), style: 'destructive', onPress: () => { void signOut(); } },
    ]);
  };

  const confirmDeleteAccount = () => {
    tapLight();
    Alert.alert(t('more.deleteAccount'), t('more.deleteAccountBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('more.deleteAccountConfirm'),
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteAccount();
            await signOut();
          } catch {
            Alert.alert(t('more.deleteAccount'), t('more.deleteAccountError'));
          }
        },
      },
    ]);
  };

  const version = Constants.expoConfig?.version ?? '1.0.0';

  return (
    <Screen title={t('more.title')}>
      <Card style={styles.group}>
        {rows.map((r, i) => (
          <Row key={r.label} row={r} last={i === rows.length - 1} />
        ))}
      </Card>

      <Text style={styles.groupLabel}>{t('more.language')}</Text>
      <Card style={styles.group}>
        <View style={styles.langRow}>
          {langOptions.map((opt) => {
            const active = choice === opt;
            return (
              <Pressable
                key={opt}
                onPress={() => { tapLight(); void setChoice(opt); }}
                style={[styles.langChip, active && styles.langChipActive]}
                accessibilityRole="button"
                accessibilityLabel={t(`lang.${opt}`)}
              >
                <Text style={[styles.langChipText, active && styles.langChipTextActive]}>
                  {t(`lang.${opt}`)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      <Text style={styles.groupLabel}>{t('more.account')}</Text>
      <Card style={styles.group}>
        {email ? (
          <View style={[styles.row, styles.rowBorder]}>
            <Ionicons name="person-circle-outline" size={22} color={Colors.textSecondary} />
            <Text style={[styles.rowLabel, styles.emailText]} numberOfLines={1}>{email}</Text>
          </View>
        ) : null}
        <Pressable onPress={confirmSignOut} style={({ pressed }) => [styles.row, styles.rowBorder, pressed && styles.rowPressed]} accessibilityRole="button">
          <Ionicons name="log-out-outline" size={22} color={Colors.textSecondary} />
          <Text style={styles.rowLabel}>{t('more.signOut')}</Text>
        </Pressable>
        <Pressable onPress={confirmDeleteAccount} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} accessibilityRole="button">
          <Ionicons name="trash-outline" size={22} color={Colors.danger} />
          <Text style={[styles.rowLabel, { color: Colors.danger }]}>{t('more.deleteAccount')}</Text>
        </Pressable>
      </Card>

      <Text style={styles.groupLabel}>{t('more.about')}</Text>
      <Card style={styles.aboutCard}>
        <Text style={styles.aboutBody}>{t('more.aboutBody')}</Text>
        <Text style={styles.aboutVersion}>{t('more.version', { v: version })}</Text>
        <Pressable onPress={() => openUrl(LegalUrls.privacyPolicy)} style={styles.linkRow} accessibilityRole="link">
          <Ionicons name="document-text-outline" size={18} color={Colors.primary} />
          <Text style={styles.linkText}>{t('more.privacy')}</Text>
        </Pressable>
        <Pressable onPress={() => openUrl(LegalUrls.support)} style={styles.linkRow} accessibilityRole="link">
          <Ionicons name="help-circle-outline" size={18} color={Colors.primary} />
          <Text style={styles.linkText}>{t('more.support')}</Text>
        </Pressable>
      </Card>

      <Text style={styles.disclaimer}>{t('common.disclaimer')}</Text>
    </Screen>
  );
}

type MenuRow = { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean };

function Row({ row, last }: { row: MenuRow; last: boolean }) {
  return (
    <Pressable
      onPress={() => { tapLight(); row.onPress(); }}
      style={({ pressed }) => [styles.row, !last && styles.rowBorder, pressed && styles.rowPressed]}
      accessibilityRole="button"
      accessibilityLabel={row.label}
    >
      <Ionicons name={row.icon} size={22} color={row.danger ? Colors.danger : Colors.primary} />
      <Text style={[styles.rowLabel, row.danger && { color: Colors.danger }]}>{row.label}</Text>
      <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { padding: 0, overflow: 'hidden' },
  groupLabel: { ...Typography.footnote, marginTop: Spacing.lg, marginBottom: Spacing.sm, marginLeft: Spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.md, paddingVertical: Spacing.md },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: Colors.border },
  rowPressed: { backgroundColor: Colors.surfaceSunken },
  rowLabel: { ...Typography.body, flex: 1 },
  emailText: { color: Colors.textSecondary },

  langRow: { flexDirection: 'row', gap: Spacing.sm, padding: Spacing.md },
  langChip: {
    flex: 1,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceSunken,
    alignItems: 'center',
  },
  langChipActive: { backgroundColor: BrandTint.redFill, borderWidth: 1, borderColor: BrandTint.redBorder },
  langChipText: { ...Typography.subhead, color: Colors.textSecondary },
  langChipTextActive: { color: Colors.primary, fontWeight: '700' },

  aboutCard: { gap: Spacing.sm },
  aboutBody: { ...Typography.footnote, lineHeight: 19 },
  aboutVersion: { ...Typography.caption, color: Colors.textTertiary },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.xs },
  linkText: { ...Typography.subhead, color: Colors.primary, fontWeight: '700' },

  disclaimer: { ...Typography.caption, color: Colors.textTertiary, textAlign: 'center', marginTop: Spacing.lg },
});
