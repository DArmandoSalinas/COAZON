import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/context/AuthContext';
import { useLang } from '@/i18n';
import { ApiError } from '@/services/api';
import { Button } from '@/components/ui';
import { HeartLogo } from '@/components/HeartLogo';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';

export default function Login() {
  const { t } = useLang();
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      if (mode === 'signin') await signIn(email.trim(), password);
      else await signUp(email.trim(), password);
    } catch (e) {
      if (e instanceof ApiError) setError(e.message);
      else if (e instanceof Error && e.message) setError(e.message);
      else setError(t('auth.errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <View style={styles.hero}>
          <View style={styles.logoWrap}>
            <View style={styles.glowOuter} />
            <View style={styles.glowInner} />
            <HeartLogo size={132} />
          </View>
          <Text style={styles.title}>{t('auth.welcomeTitle')}</Text>
          <Text style={styles.body}>{t('auth.welcomeBody')}</Text>
        </View>

        <View style={styles.form}>
          <TextInput
            style={styles.input}
            placeholder={t('auth.email')}
            placeholderTextColor={Colors.textTertiary}
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            accessibilityLabel={t('auth.email')}
            value={email}
            onChangeText={setEmail}
          />
          <TextInput
            style={styles.input}
            placeholder={t('auth.password')}
            placeholderTextColor={Colors.textTertiary}
            secureTextEntry
            autoComplete="password"
            textContentType="password"
            accessibilityLabel={t('auth.password')}
            value={password}
            onChangeText={setPassword}
          />
          {mode === 'signup' ? <Text style={styles.hint}>{t('auth.passwordHint')}</Text> : null}

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Button
            label={mode === 'signin' ? t('auth.signIn') : t('auth.createAccount')}
            onPress={submit}
            loading={loading}
            disabled={!email || !password}
            style={styles.submit}
          />

          <Pressable
            onPress={() => { setError(null); setMode(mode === 'signin' ? 'signup' : 'signin'); }}
            style={styles.switch}
          >
            <Text style={styles.switchText}>
              {mode === 'signin' ? t('auth.noAccount') : t('auth.haveAccount')}{' '}
              <Text style={styles.switchLink}>
                {mode === 'signin' ? t('auth.createAccount') : t('auth.signIn')}
              </Text>
            </Text>
          </Pressable>
        </View>

        <Text style={styles.disclaimer}>{t('common.disclaimer')}</Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1, paddingHorizontal: Spacing.lg, justifyContent: 'center' },
  hero: { alignItems: 'center', marginBottom: Spacing.xl },
  logoWrap: {
    width: 184,
    height: 184,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  glowOuter: {
    position: 'absolute',
    width: 184,
    height: 184,
    borderRadius: 92,
    backgroundColor: Colors.primary,
    opacity: 0.06,
  },
  glowInner: {
    position: 'absolute',
    width: 132,
    height: 132,
    borderRadius: 66,
    backgroundColor: Colors.primary,
    opacity: 0.1,
  },
  title: { ...Typography.title1, textAlign: 'center', marginTop: Spacing.md },
  body: { ...Typography.callout, color: Colors.textSecondary, textAlign: 'center', marginTop: Spacing.sm },
  form: { gap: Spacing.md },
  input: {
    ...Typography.body,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    minHeight: 54,
  },
  hint: { ...Typography.caption, color: Colors.textTertiary, marginTop: -Spacing.sm, marginLeft: Spacing.xs },
  error: { ...Typography.footnote, color: Colors.danger },
  submit: { marginTop: Spacing.sm },
  switch: { alignItems: 'center', marginTop: Spacing.md },
  switchText: { ...Typography.subhead, color: Colors.textSecondary },
  switchLink: { color: Colors.primary, fontWeight: '700' },
  disclaimer: {
    ...Typography.caption,
    color: Colors.textTertiary,
    textAlign: 'center',
    marginTop: Spacing.xl,
    paddingHorizontal: Spacing.md,
  },
});
