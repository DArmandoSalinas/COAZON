import { useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Screen } from '@/components/ui';
import { useLang } from '@/i18n';
import { changePassword } from '@/services/api';
import { friendlyError, signUpFieldError } from '@/services/errors';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { notifySuccess } from '@/services/haptics';

export default function ChangePasswordScreen() {
  const { t } = useLang();
  const router = useRouter();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    // Reuse the sign-up length checks; the email part is not relevant here.
    const local = signUpFieldError('x@example.com', next);
    if (local) { setError(t(String(local))); return; }
    if (next !== confirm) { setError(t('password.mismatch')); return; }
    if (next === current) { setError(t('password.same')); return; }
    setSaving(true);
    try {
      await changePassword(current, next);
      notifySuccess();
      Alert.alert(t('password.title'), t('password.done'), [{ text: t('common.done'), onPress: () => router.back() }]);
    } catch (e) {
      setError(friendlyError(e, t, 'auth.errorGeneric', 'auth'));
    } finally {
      setSaving(false);
    }
  };

  const field = (label: string, value: string, onChange: (v: string) => void, autoComplete: 'current-password' | 'new-password') => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={styles.input}
        value={value}
        onChangeText={onChange}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={autoComplete}
        textContentType={autoComplete === 'current-password' ? 'password' : 'newPassword'}
      />
    </View>
  );

  return (
    <Screen title={t('password.title')} subtitle={t('password.subtitle')} onBack={() => router.back()}>
      {field(t('password.current'), current, setCurrent, 'current-password')}
      {field(t('password.new'), next, setNext, 'new-password')}
      {field(t('password.confirm'), confirm, setConfirm, 'new-password')}
      {error ? (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text>
      ) : null}
      <Button
        label={t('password.save')}
        onPress={() => { void save(); }}
        loading={saving}
        disabled={!current || !next || !confirm}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  field: { marginBottom: Spacing.md },
  label: { ...Typography.subhead, fontWeight: '600', marginBottom: Spacing.xs },
  input: {
    ...Typography.body,
    backgroundColor: Colors.surfaceSunken,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    minHeight: 52,
    color: Colors.text,
  },
  error: { ...Typography.footnote, color: Colors.danger, marginBottom: Spacing.sm },
});
