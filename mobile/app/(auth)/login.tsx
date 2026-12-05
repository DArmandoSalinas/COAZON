import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { useLang } from '@/i18n';
import { errorKey, friendlyError, highlightedAuthFields, signUpFieldError } from '@/services/errors';
import { LegalUrls, PRIVACY_EMAIL } from '@/constants/legal';
import { OPERATOR } from '@/constants/operator';
import { COUNTRIES } from '@/constants/countries';
import { ConsentBox } from '@/components/ConsentBox';
import { Button } from '@/components/ui';
import { getLegalVersions, getRegion, joinWaitlist } from '@/services/api';
import { buildRegisterPayload, showsConsumerHealthBox, signupCanSubmit } from '@/services/consentFlow';
import { HeartLogo } from '@/components/HeartLogo';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

function passwordStrength(password: string): 'weak' | 'ok' | 'strong' {
  if (password.length < 8) return 'weak';
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);
  if (hasLetter && hasNumber && (hasSpecial || password.length >= 12)) return 'strong';
  if (hasLetter && hasNumber) return 'ok';
  return 'weak';
}

export default function Login() {
  const { t, lang } = useLang();
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState({ email: false, password: false });
  const [country, setCountry] = useState('MX');
  const [regionEnabled, setRegionEnabled] = useState(true);
  const [consumerRequired, setConsumerRequired] = useState(false);
  const [terms, setTerms] = useState(false);
  const [health, setHealth] = useState(false);
  const [age, setAge] = useState(false);
  const [consumerHealth, setConsumerHealth] = useState(false);
  const [ai, setAi] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState('');
  const [notified, setNotified] = useState(false);

  const chooseCountry = async (code: string) => {
    setCountry(code);
    setNotified(false);
    try {
      const region = await getRegion(code);
      setRegionEnabled(region.enabled);
      setConsumerRequired(region.consumer_health_policy_required);
    } catch {
      setRegionEnabled(false);
    }
  };

  const strength = useMemo(() => passwordStrength(password), [password]);
  const strengthLabel =
    strength === 'strong'
      ? t('auth.passwordStrengthStrong')
      : strength === 'ok'
        ? t('auth.passwordStrengthOk')
        : t('auth.passwordStrengthWeak');
  const strengthColor =
    strength === 'strong' ? Colors.success : strength === 'ok' ? Colors.warning : Colors.danger;

  const showFieldError = (key: string | null, message: string) => {
    setError(message);
    setHighlight(highlightedAuthFields(key));
  };

  const submit = async () => {
    setError(null);
    setHighlight({ email: false, password: false });
    if (mode === 'signup') {
      const fieldError = signUpFieldError(email, password);
      if (fieldError) {
        showFieldError(fieldError, t(fieldError));
        return;
      }
    }
    setLoading(true);
    try {
      if (mode === 'signin') await signIn(email.trim(), password);
      else {
        const versionsRes = await getLegalVersions().catch(() => null);
        const versions: Record<string, string> = {};
        const docs = versionsRes?.documents ?? {};
        for (const [key, value] of Object.entries(docs)) versions[key] = value.version;
        await signUp(buildRegisterPayload({
          email,
          password,
          country,
          locale: lang,
          ageConfirmed: age,
          terms,
          health,
          consumerHealth,
          ai,
          versions,
          platform: Platform.OS,
        }));
      }
    } catch (e) {
      showFieldError(errorKey(e, 'auth'), friendlyError(e, t, 'auth.errorGeneric', 'auth'));
    } finally {
      setLoading(false);
    }
  };

  const openHelp = () => {
    tapLight();
    Linking.openURL(LegalUrls.support).catch(() => {
      Linking.openURL(`mailto:${PRIVACY_EMAIL}?subject=COAZON`).catch(() => {});
    });
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
        <View style={styles.hero}>
          <View style={styles.logoWrap}>
            <View style={styles.glowOuter} />
            <View style={styles.glowInner} />
            <HeartLogo size={132} />
          </View>
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={1.6}>{t('auth.welcomeTitle')}</Text>
          <Text style={styles.body}>{t('auth.welcomeBody')}</Text>
        </View>

        <View style={styles.form}>
          <TextInput
            style={[styles.input, highlight.email && styles.inputError]}
            placeholder={t('auth.email')}
            placeholderTextColor={Colors.textTertiary}
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            accessibilityLabel={t('auth.email')}
            value={email}
            onChangeText={(v) => { setEmail(v); if (highlight.email) setHighlight((h) => ({ ...h, email: false })); }}
          />
          <View style={styles.passwordWrap}>
            <TextInput
              style={[styles.input, styles.passwordInput, highlight.password && styles.inputError]}
              placeholder={t('auth.password')}
              placeholderTextColor={Colors.textTertiary}
              secureTextEntry={!showPassword}
              autoComplete="password"
              textContentType="password"
              accessibilityLabel={t('auth.password')}
              value={password}
              onChangeText={(v) => { setPassword(v); if (highlight.password) setHighlight((h) => ({ ...h, password: false })); }}
            />
            <Pressable
              onPress={() => setShowPassword((v) => !v)}
              style={styles.eyeBtn}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
              hitSlop={8}
            >
              <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={22} color={Colors.textSecondary} />
            </Pressable>
          </View>
          {mode === 'signup' && password.length > 0 ? (
            <Text style={[styles.hint, { color: strengthColor }]}>{strengthLabel}</Text>
          ) : mode === 'signup' ? (
            <Text style={styles.hint}>{t('auth.passwordHint')}</Text>
          ) : null}

          {mode === 'signup' ? (
            <View style={styles.signupBlock}>
              <Text style={styles.hint}>{t('launch.country')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.countryRow}>
                {COUNTRIES.map((c) => (
                  <Pressable
                    key={c.code}
                    onPress={() => { void chooseCountry(c.code); }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: country === c.code }}
                    style={[styles.countryChip, country === c.code && styles.countryChipOn]}
                  >
                    <Text style={[styles.countryText, country === c.code && styles.countryTextOn]}>{lang === 'en' ? c.en : c.es}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              {!regionEnabled ? (
                <View style={styles.signupBlock}>
                  <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{t('launch.notAvailable')}</Text>
                  <TextInput
                    style={styles.input}
                    placeholder={t('launch.notifyEmail')}
                    placeholderTextColor={Colors.textTertiary}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    accessibilityLabel={t('launch.notifyEmail')}
                    value={notifyEmail}
                    onChangeText={setNotifyEmail}
                  />
                  <Button
                    label={t('launch.notifyButton')}
                    variant="secondary"
                    onPress={() => {
                      void joinWaitlist(notifyEmail.trim(), country, lang).then(() => setNotified(true)).catch((e) => {
                        setError(friendlyError(e, t, 'auth.errorGeneric'));
                      });
                    }}
                  />
                  {notified ? <Text style={styles.notice} accessibilityLiveRegion="polite">{t('launch.notifyThanks')}</Text> : null}
                </View>
              ) : (
                <View>
                  <Text style={styles.notice}>{t('launch.shortNotice', { operator: OPERATOR.legalName, operatorType: lang === 'en' ? OPERATOR.operatorTypeEn : OPERATOR.operatorTypeEs })}</Text>
                  <ConsentBox checked={terms} onToggle={() => setTerms((v) => !v)} label={t('launch.terms')} />
                  <Text style={styles.link} accessibilityRole="link" onPress={() => { Linking.openURL(LegalUrls.terms).catch(() => {}); }}>{t('more.terms')}</Text>
                  <Text style={styles.link} accessibilityRole="link" onPress={() => { Linking.openURL(LegalUrls.privacyPolicy).catch(() => {}); }}>{t('more.privacy')}</Text>
                  <ConsentBox checked={health} onToggle={() => setHealth((v) => !v)} label={t('launch.health')} />
                  <ConsentBox checked={age} onToggle={() => setAge((v) => !v)} label={t('launch.age')} />
                  {showsConsumerHealthBox(country) ? (
                    <ConsentBox checked={consumerHealth} onToggle={() => setConsumerHealth((v) => !v)} label={t('launch.consumerHealth')} />
                  ) : null}
                  <ConsentBox checked={ai} onToggle={() => setAi((v) => !v)} label={t('launch.aiOptional')} />
                </View>
              )}
            </View>
          ) : null}

          {error ? <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text> : null}

          <Button
            label={mode === 'signin' ? t('auth.signIn') : t('auth.createAccount')}
            onPress={submit}
            loading={loading}
            disabled={
              !email || !password || (mode === 'signup' && (
                strength === 'weak' || !signupCanSubmit({
                  country,
                  regionEnabled,
                  terms,
                  health,
                  age,
                  consumerHealth,
                  consumerHealthRequired: consumerRequired || showsConsumerHealthBox(country),
                })
              ))
            }
            style={styles.submit}
          />

          {mode === 'signin' ? (
            <Pressable onPress={openHelp} style={styles.help} accessibilityRole="link">
              <Text style={styles.helpText}>{t('auth.needHelp')}</Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => { setError(null); setMode(mode === 'signin' ? 'signup' : 'signin'); }}
            style={styles.switch}
            accessibilityRole="button"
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
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.lg, justifyContent: 'center' },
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
  inputError: { borderColor: Colors.danger, borderWidth: 2 },
  passwordWrap: { position: 'relative' },
  passwordInput: { paddingRight: 52 },
  eyeBtn: {
    position: 'absolute',
    right: 12,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    minWidth: 44,
    alignItems: 'center',
  },
  hint: { ...Typography.caption, color: Colors.textTertiary, marginTop: -Spacing.sm, marginLeft: Spacing.xs },
  error: { ...Typography.footnote, color: Colors.danger },
  submit: { marginTop: Spacing.sm },
  help: { alignItems: 'center', marginTop: Spacing.xs },
  helpText: { ...Typography.subhead, color: Colors.primary, fontWeight: '600' },
  switch: { alignItems: 'center', marginTop: Spacing.md },
  switchText: { ...Typography.subhead, color: Colors.textSecondary },
  switchLink: { color: Colors.primary, fontWeight: '700' },
  signupBlock: { gap: Spacing.sm },
  countryRow: { gap: Spacing.xs, paddingVertical: Spacing.xs },
  countryChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: Radius.full, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  countryChipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  countryText: { ...Typography.footnote, color: Colors.text },
  countryTextOn: { color: Colors.textOnPrimary, fontWeight: '700' },
  notice: { ...Typography.footnote, color: Colors.textSecondary },
  link: { ...Typography.caption, color: Colors.primary, marginTop: -4 },
  disclaimer: {
    ...Typography.caption,
    color: Colors.textTertiary,
    textAlign: 'center',
    marginTop: Spacing.xl,
    paddingHorizontal: Spacing.md,
  },
});
