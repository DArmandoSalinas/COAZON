import { useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as SecureStore from '@/services/secureStore';
import { Button, Screen } from '@/components/ui';
import { DateField } from '@/components/DateField';
import { HeartLogo } from '@/components/HeartLogo';
import { useProfile } from '@/context/ProfileContext';
import { useLang } from '@/i18n';
import { ApiError, upsertProfile, type TrackedMetric } from '@/services/api';
import { TrackedMetricsPicker } from '@/components/TrackedMetricsPicker';
import { bodyFieldsIssue, enteredWeightToKg, resolveWeightUnit, type WeightUnit } from '@/services/healthMetrics';
import { useAuth } from '@/context/AuthContext';
import { friendlyError } from '@/services/errors';
import { syncMeasurementReminders } from '@/services/notifications';
import { canContinueBasics as basicsReady } from '@/services/onboardingFields';
import { BrandTint, Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

const MEASURE_PREF_KEY = 'coazon.notif.measure';
/** Birth-date wheel opens on 1 Jan 1970 instead of today, so nobody scrolls back decades. */
const BIRTH_WHEEL_START = new Date(1970, 0, 1);

type Sex = 'M' | 'F' | 'O';
type Smoking = '' | 'never' | 'former' | 'current';
type Step = 0 | 1 | 2;

const CONDITION_KEYS = [
  'hypertension',
  'heart_failure',
  'arrhythmia',
  'diabetes',
  'cholesterol',
  'prior_infarct',
  'valve',
] as const;

type ConditionKey = (typeof CONDITION_KEYS)[number];

const CONDITION_LABEL: Record<ConditionKey, string> = {
  hypertension: 'onboarding.condHypertension',
  heart_failure: 'onboarding.condHeartFailure',
  arrhythmia: 'onboarding.condArrhythmia',
  diabetes: 'onboarding.condDiabetes',
  cholesterol: 'onboarding.condCholesterol',
  prior_infarct: 'onboarding.condPriorInfarct',
  valve: 'onboarding.condValve',
};

export default function Onboarding() {
  const { t, lang, setChoice } = useLang();
  const { setHasProfile } = useProfile();
  const router = useRouter();

  const [step, setStep] = useState<Step>(0);
  const [name, setName] = useState('');
  const [sex, setSex] = useState<Sex | null>(null);
  const [birth, setBirth] = useState('');
  const [height, setHeight] = useState('');
  const [weight, setWeight] = useState('');
  const [conditions, setConditions] = useState<Set<ConditionKey>>(new Set());
  const [otherCondition, setOtherCondition] = useState('');
  const [allergies, setAllergies] = useState('');
  const [cardiologist, setCardiologist] = useState('');
  const [smoking, setSmoking] = useState<Smoking>('');
  const { gate } = useAuth();
  const [tracked, setTracked] = useState<TrackedMetric[]>(['blood_pressure']);
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(() => resolveWeightUnit('', gate?.country));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sexes: { key: Sex; label: string }[] = [
    { key: 'M', label: t('onboarding.male') },
    { key: 'F', label: t('onboarding.female') },
    { key: 'O', label: t('onboarding.other') },
  ];

  const smokeOptions: { key: Smoking; label: string }[] = [
    { key: 'never', label: t('onboarding.smokeNever') },
    { key: 'former', label: t('onboarding.smokeFormer') },
    { key: 'current', label: t('onboarding.smokeCurrent') },
    { key: '', label: t('onboarding.smokeSkip') },
  ];

  const stepTitles = [t('onboarding.stepBasics'), t('onboarding.stepBody'), t('onboarding.stepHistory')];

  const canContinueBasics = basicsReady(name, sex);
  const birthOk = !birth.trim() || /^\d{4}-\d{2}-\d{2}$/.test(birth.trim());

  const parseOptionalNumber = (raw: string): number | null => {
    const n = Number(raw.replace(',', '.').trim());
    return raw.trim() && Number.isFinite(n) ? n : null;
  };

  const toggleCondition = (key: ConditionKey) => {
    tapLight();
    setConditions((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const submit = async () => {
    setError(null);
    setSaving(true);
    try {
      const conditionLabels = [...conditions].map((k) => t(CONDITION_LABEL[k]));
      const other = otherCondition.trim();
      if (other) conditionLabels.push(other);

      if (!sex) {
        setError(t('onboarding.sex'));
        return;
      }
      await upsertProfile({
        full_name: name.trim(),
        sex,
        birth_date: /^\d{4}-\d{2}-\d{2}$/.test(birth.trim()) ? birth.trim() : null,
        language: lang,
        height_cm: parseOptionalNumber(height),
        weight_kg: weight.trim() ? enteredWeightToKg(weight, weightUnit) : null,
        tracked_metrics: tracked,
        weight_unit: weightUnit,
        conditions: conditionLabels,
        allergies: allergies.trim(),
        cardiologist_name: cardiologist.trim(),
        smoking_status: smoking,
      });
      await setChoice(lang);
      setHasProfile(true);

      // Soft prompt for AM/PM BP reminders — never blocks finishing onboarding.
      await new Promise<void>((resolve) => {
        Alert.alert(
          t('onboarding.enableRemindersTitle'),
          t('onboarding.enableRemindersBody'),
          [
            {
              text: t('onboarding.enableRemindersSkip'),
              style: 'cancel',
              onPress: () => resolve(),
            },
            {
              text: t('onboarding.enableRemindersEnable'),
              onPress: () => {
                void (async () => {
                  const prefs = { enabled: true, morning: '08:00', evening: '20:00' };
                  await SecureStore.setItemAsync(MEASURE_PREF_KEY, JSON.stringify(prefs)).catch(() => {});
                  await syncMeasurementReminders(
                    { enabled: true, morning: '08:00', evening: '20:00' },
                    t,
                  ).catch(() => {});
                  resolve();
                })();
              },
            },
          ],
          { cancelable: true, onDismiss: () => resolve() },
        );
      });

      router.replace('/(tabs)');
    } catch (e) {
      setError(friendlyError(e, t, 'common.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const goNext = () => {
    setError(null);
    if (step === 0) {
      if (!canContinueBasics) return;
      if (!birthOk) {
        setError(t('onboarding.birthDateHint'));
        return;
      }
      setStep(1);
      return;
    }
    if (step === 1) {
      const issue = bodyFieldsIssue(height, weight, weightUnit);
      if (issue) {
        setError(t('metricForm.outOfRange', { min: issue.min, max: issue.max, unit: issue.unit }));
        return;
      }
      setStep(2);
      return;
    }
    void submit();
  };

  const progress = useMemo(() => [0, 1, 2].map((i) => i <= step), [step]);

  return (
    <Screen scroll>
      <View style={styles.hero}>
        <HeartLogo size={52} animated={false} />
        <Text style={styles.title}>{t('onboarding.title')}</Text>
        <Text style={styles.subtitle}>{t('onboarding.subtitle')}</Text>
        <Text style={styles.stepLabel}>{t('onboarding.stepOf', { n: step + 1, total: 3 })} · {stepTitles[step]}</Text>
        <View style={styles.dots}>
          {progress.map((on, i) => (
            <View key={i} style={[styles.dot, on && styles.dotOn]} />
          ))}
        </View>
      </View>

      {step === 0 ? (
        <>
          <Text style={styles.label}>{t('onboarding.fullName')}</Text>
          <TextInput accessibilityLabel={t('onboarding.fullName')}
            style={styles.input}
            placeholder={t('onboarding.fullNamePlaceholder')}
            placeholderTextColor={Colors.textTertiary}
            value={name}
            onChangeText={setName}
            autoComplete="name"
          />

          <Text style={styles.label}>{t('onboarding.sex')}</Text>
          <View style={styles.row}>
            {sexes.map((s) => {
              const active = sex === s.key;
              return (
                <Pressable accessibilityState={{ selected: !!(active) }} accessibilityRole="button"
                  key={s.key}
                  onPress={() => { tapLight(); setSex(s.key); }}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{s.label}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>{t('onboarding.birthDate')}</Text>
          <DateField
            value={birth}
            onChange={setBirth}
            placeholder={t('onboarding.birthDateHint')}
            maximumDate={new Date()}
            initialDate={BIRTH_WHEEL_START}
            optional
          />
        </>
      ) : null}

      {step === 1 ? (
        <>
          <Text style={styles.hint}>{t('onboarding.bodyHint')}</Text>

          <Text style={styles.label}>{t('onboarding.height')}</Text>
          <TextInput accessibilityLabel={t('onboarding.height')}
            style={styles.input}
            placeholder={t('onboarding.heightPlaceholder')}
            placeholderTextColor={Colors.textTertiary}
            value={height}
            onChangeText={setHeight}
            keyboardType="decimal-pad"
          />

          <TrackedMetricsPicker tracked={tracked} onChange={setTracked} weightUnit={weightUnit} onWeightUnit={setWeightUnit} />

          <Text style={styles.label}>{`${t('onboarding.weight')} (${weightUnit})`}</Text>
          <TextInput accessibilityLabel={`${t('onboarding.weight')} (${weightUnit})`}
            style={styles.input}
            placeholder={weightUnit === 'lb' ? '165' : t('onboarding.weightPlaceholder')}
            placeholderTextColor={Colors.textTertiary}
            value={weight}
            onChangeText={setWeight}
            keyboardType="decimal-pad"
          />
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Text style={styles.label}>{t('onboarding.conditionsTitle')}</Text>
          <Text style={styles.hint}>{t('onboarding.conditionsHint')}</Text>
          <View style={styles.wrap}>
            {CONDITION_KEYS.map((key) => {
              const active = conditions.has(key);
              return (
                <Pressable accessibilityState={{ selected: !!(active) }} accessibilityRole="button"
                  key={key}
                  onPress={() => toggleCondition(key)}
                  style={[styles.condChip, active && styles.condChipActive]}
                >
                  <Text style={[styles.condChipText, active && styles.condChipTextActive]}>
                    {t(CONDITION_LABEL[key])}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>{t('onboarding.otherCondition')}</Text>
          <TextInput accessibilityLabel={t('onboarding.otherCondition')}
            style={styles.input}
            placeholder={t('onboarding.otherConditionPlaceholder')}
            placeholderTextColor={Colors.textTertiary}
            value={otherCondition}
            onChangeText={setOtherCondition}
          />

          <Text style={styles.label}>{t('onboarding.allergies')}</Text>
          <TextInput accessibilityLabel={t('onboarding.allergies')}
            style={styles.input}
            placeholder={t('onboarding.allergiesPlaceholder')}
            placeholderTextColor={Colors.textTertiary}
            value={allergies}
            onChangeText={setAllergies}
          />

          <Text style={styles.label}>{t('onboarding.cardiologist')}</Text>
          <TextInput accessibilityLabel={t('onboarding.cardiologist')}
            style={styles.input}
            placeholder={t('onboarding.cardiologistPlaceholder')}
            placeholderTextColor={Colors.textTertiary}
            value={cardiologist}
            onChangeText={setCardiologist}
          />

          <Text style={styles.label}>{t('onboarding.smoking')}</Text>
          <View style={styles.wrap}>
            {smokeOptions.map((s) => {
              const active = smoking === s.key;
              return (
                <Pressable accessibilityState={{ selected: !!(active) }} accessibilityRole="button"
                  key={s.label}
                  onPress={() => { tapLight(); setSmoking(s.key); }}
                  style={[styles.condChip, active && styles.condChipActive]}
                >
                  <Text style={[styles.condChipText, active && styles.condChipTextActive]}>{s.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}

      {error ? <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text> : null}

      <View style={styles.navRow}>
        {step > 0 ? (
          <Button
            label={t('onboarding.back')}
            variant="secondary"
            onPress={() => { setError(null); setStep((s) => (s - 1) as Step); }}
            style={styles.navBtn}
          />
        ) : null}
        <Button
          label={step === 2 ? t('onboarding.finish') : t('onboarding.next')}
          onPress={goNext}
          loading={saving}
          disabled={step === 0 && !canContinueBasics}
          style={styles.navBtnGrow}
        />
      </View>

      {step === 1 ? (
        <Pressable accessibilityRole="button" onPress={() => { tapLight(); setStep(2); }} style={styles.skip}>
          <Text style={styles.skipText}>{t('onboarding.skipOptional')}</Text>
        </Pressable>
      ) : null}

      <Text style={styles.disclaimer}>{t('common.disclaimer')}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', marginBottom: Spacing.md },
  title: { ...Typography.title1, textAlign: 'center', marginTop: Spacing.md },
  subtitle: { ...Typography.callout, color: Colors.textSecondary, textAlign: 'center', marginTop: Spacing.xs },
  stepLabel: { ...Typography.caption, color: Colors.primary, fontWeight: '700', marginTop: Spacing.md },
  dots: { flexDirection: 'row', gap: 8, marginTop: Spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.borderStrong },
  dotOn: { backgroundColor: Colors.primary, width: 22 },

  label: { ...Typography.subhead, color: Colors.textSecondary, marginTop: Spacing.lg, marginBottom: Spacing.sm },
  hint: { ...Typography.footnote, color: Colors.textSecondary, marginTop: Spacing.sm, lineHeight: 19 },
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
  row: { flexDirection: 'row', gap: Spacing.sm },
  chip: { flex: 1, paddingVertical: Spacing.md, borderRadius: Radius.md, backgroundColor: Colors.surfaceSunken, alignItems: 'center' },
  chipActive: { backgroundColor: Colors.primary },
  chipText: { ...Typography.subhead, color: Colors.textSecondary },
  chipTextActive: { color: Colors.textOnPrimary, fontWeight: '700' },

  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  condChip: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceSunken,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  condChipActive: { backgroundColor: BrandTint.redFill, borderColor: BrandTint.redBorder },
  condChipText: { ...Typography.subhead, color: Colors.textSecondary },
  condChipTextActive: { color: Colors.primary, fontWeight: '700' },

  error: { ...Typography.footnote, color: Colors.danger, marginTop: Spacing.md },
  navRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.xl },
  navBtn: { flex: 0.4 },
  navBtnGrow: { flex: 1 },
  skip: { alignItems: 'center', marginTop: Spacing.md, padding: Spacing.sm },
  skipText: { ...Typography.subhead, color: Colors.textSecondary, fontWeight: '600' },
  disclaimer: { ...Typography.caption, color: Colors.textTertiary, textAlign: 'center', marginTop: Spacing.lg },
});
