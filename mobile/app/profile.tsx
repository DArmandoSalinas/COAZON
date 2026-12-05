import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button, Screen } from '@/components/ui';
import { DateField } from '@/components/DateField';
import { useLang } from '@/i18n';
import { ApiError, getProfile, upsertProfile, type Profile, type TrackedMetric } from '@/services/api';
import { TrackedMetricsPicker } from '@/components/TrackedMetricsPicker';
import { bodyFieldsIssue, displayWeight, enteredWeightToKg, normalizeTracked, resolveWeightUnit, type WeightUnit } from '@/services/healthMetrics';
import { useAuth } from '@/context/AuthContext';
import { friendlyError } from '@/services/errors';
import { BrandTint, Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { notifySuccess, tapLight } from '@/services/haptics';

type Sex = 'M' | 'F' | 'O' | '';
type Smoking = '' | 'never' | 'former' | 'current';

export default function ProfileScreen() {
  const { t, lang } = useLang();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [sex, setSex] = useState<Sex>('M');
  const [birth, setBirth] = useState('');
  const [height, setHeight] = useState('');
  const [weight, setWeight] = useState('');
  const [conditionsText, setConditionsText] = useState('');
  const [allergies, setAllergies] = useState('');
  const [cardiologist, setCardiologist] = useState('');
  const [smoking, setSmoking] = useState<Smoking>('');
  const { gate } = useAuth();
  const [tracked, setTracked] = useState<TrackedMetric[]>(['blood_pressure']);
  const [weightUnit, setWeightUnit] = useState<WeightUnit>('kg');
  // Stored kg and how it was shown, so saving untouched does not drift through lb rounding.
  const [savedWeight, setSavedWeight] = useState<{ kg: number; shown: string } | null>(null);

  const hydrate = useCallback((p: Profile) => {
    const unit = resolveWeightUnit(p.weight_unit, gate?.country);
    setTracked(normalizeTracked(p.tracked_metrics));
    setWeightUnit(unit);
    setName(p.full_name || '');
    setSex((p.sex as Sex) || 'M');
    setBirth(p.birth_date || '');
    setHeight(p.height_cm != null ? String(p.height_cm) : '');
    const shown = p.weight_kg != null ? displayWeight(p.weight_kg, unit) : '';
    setWeight(shown);
    setSavedWeight(p.weight_kg != null ? { kg: p.weight_kg, shown } : null);
    setConditionsText((p.conditions || []).join(', '));
    setAllergies(p.allergies || '');
    setCardiologist(p.cardiologist_name || '');
    setSmoking((p.smoking_status as Smoking) || '');
  }, [gate?.country]);

  /** Switching units converts what is typed, so the stored weight does not change. */
  const changeUnit = (u: WeightUnit) => {
    if (u === weightUnit) return;
    const kg = weight.trim() ? enteredWeightToKg(weight, weightUnit) : null;
    setWeightUnit(u);
    if (kg != null) {
      const shown = displayWeight(kg, u);
      setWeight(shown);
      if (savedWeight && weight === savedWeight.shown) setSavedWeight({ kg: savedWeight.kg, shown });
    }
  };

  useFocusEffect(useCallback(() => {
    setLoading(true);
    getProfile()
      .then(hydrate)
      .catch(() => setError(t('common.loadError')))
      .finally(() => setLoading(false));
  }, [hydrate, t]));

  const parseOptionalNumber = (raw: string): number | null => {
    const n = Number(raw.replace(',', '.').trim());
    return raw.trim() && Number.isFinite(n) ? n : null;
  };

  const save = async () => {
    if (!name.trim()) {
      setError(t('profile.nameRequired'));
      return;
    }
    if (birth.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(birth.trim())) {
      setError(t('onboarding.birthDateHint'));
      return;
    }
    const issue = bodyFieldsIssue(height, weight, weightUnit);
    if (issue) {
      setError(t('metricForm.outOfRange', { min: issue.min, max: issue.max, unit: issue.unit }));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const conditions = conditionsText
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter(Boolean);
      await upsertProfile({
        full_name: name.trim(),
        sex: sex || '',
        birth_date: birth.trim() || null,
        language: lang,
        height_cm: parseOptionalNumber(height),
        weight_kg: !weight.trim()
          ? null
          : savedWeight && weight === savedWeight.shown
            ? savedWeight.kg
            : enteredWeightToKg(weight, weightUnit),
        tracked_metrics: tracked,
        weight_unit: weightUnit,
        conditions,
        allergies: allergies.trim(),
        cardiologist_name: cardiologist.trim(),
        smoking_status: smoking,
      });
      notifySuccess();
      router.back();
    } catch (e) {
      setError(friendlyError(e, t, 'common.saveError'));
    } finally {
      setSaving(false);
    }
  };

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

  return (
    <Screen title={t('profile.title')} subtitle={t('profile.subtitle')} onBack={() => router.back()}>
      {loading ? (
        <Text style={styles.hint}>{t('common.loading')}</Text>
      ) : (
        <>
          <Field label={t('onboarding.fullName')}>
            <TextInput accessibilityLabel={t('onboarding.fullName')}
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder={t('onboarding.fullNamePlaceholder')}
              placeholderTextColor={Colors.textTertiary}
              autoCapitalize="words"
            />
          </Field>

          <Text style={styles.label}>{t('onboarding.sex')}</Text>
          <View style={styles.chipRow}>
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

          <Field label={t('onboarding.birthDate')}>
            <DateField
              value={birth}
              onChange={setBirth}
              placeholder={t('onboarding.birthDateHint')}
              maximumDate={new Date()}
              initialDate={new Date(1970, 0, 1)}
              optional
            />
          </Field>

          <View style={styles.row2}>
            <Field label={t('onboarding.height')} style={styles.half}>
              <TextInput accessibilityLabel={t('onboarding.height')}
                style={styles.input}
                value={height}
                onChangeText={setHeight}
                keyboardType="decimal-pad"
                placeholder={t('onboarding.heightPlaceholder')}
                placeholderTextColor={Colors.textTertiary}
              />
            </Field>
            <Field label={`${t('onboarding.weight')} (${weightUnit})`} style={styles.half}>
              <TextInput accessibilityLabel={`${t('onboarding.weight')} (${weightUnit})`}
                style={styles.input}
                value={weight}
                onChangeText={setWeight}
                keyboardType="decimal-pad"
                placeholder={t('onboarding.weightPlaceholder')}
                placeholderTextColor={Colors.textTertiary}
              />
            </Field>
          </View>

          <TrackedMetricsPicker tracked={tracked} onChange={setTracked} weightUnit={weightUnit} onWeightUnit={changeUnit} />

          <Field label={t('profile.conditions')}>
            <TextInput accessibilityLabel={t('profile.conditions')}
              style={[styles.input, styles.multiline]}
              value={conditionsText}
              onChangeText={setConditionsText}
              placeholder={t('profile.conditionsHint')}
              placeholderTextColor={Colors.textTertiary}
              multiline
            />
          </Field>

          <Field label={t('onboarding.allergies')}>
            <TextInput accessibilityLabel={t('onboarding.allergies')}
              style={[styles.input, styles.multiline]}
              value={allergies}
              onChangeText={setAllergies}
              placeholder={t('onboarding.allergiesPlaceholder')}
              placeholderTextColor={Colors.textTertiary}
              multiline
            />
          </Field>

          <Field label={t('onboarding.cardiologist')}>
            <TextInput accessibilityLabel={t('onboarding.cardiologist')}
              style={styles.input}
              value={cardiologist}
              onChangeText={setCardiologist}
              placeholder={t('onboarding.cardiologistPlaceholder')}
              placeholderTextColor={Colors.textTertiary}
            />
          </Field>

          <Text style={styles.label}>{t('onboarding.smoking')}</Text>
          <View style={styles.chipRow}>
            {smokeOptions.map((s) => {
              const active = smoking === s.key;
              return (
                <Pressable accessibilityState={{ selected: !!(active) }} accessibilityRole="button"
                  key={s.key || 'skip'}
                  onPress={() => { tapLight(); setSmoking(s.key); }}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{s.label}</Text>
                </Pressable>
              );
            })}
          </View>

          {error ? <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text> : null}
          <Button label={t('common.save')} onPress={save} loading={saving} style={styles.save} />
        </>
      )}
    </Screen>
  );
}

function Field({
  label,
  children,
  style,
}: {
  label: string;
  children: React.ReactNode;
  style?: object;
}) {
  return (
    <View style={[styles.field, style]}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { ...Typography.body, color: Colors.textSecondary },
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
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  row2: { flexDirection: 'row', gap: Spacing.md },
  half: { flex: 1 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginBottom: Spacing.md },
  chip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceSunken,
  },
  chipActive: { backgroundColor: BrandTint.redFill, borderWidth: 1, borderColor: BrandTint.redBorder },
  chipText: { ...Typography.subhead, color: Colors.textSecondary },
  chipTextActive: { color: Colors.primary, fontWeight: '700' },
  error: { ...Typography.footnote, color: Colors.danger, marginBottom: Spacing.sm },
  save: { marginTop: Spacing.sm, marginBottom: Spacing.xl },
});
