import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useLang } from '@/i18n';
import { getContacts, type EmergencyContact } from '@/services/api';
import { Colors, Radius, Shadows, Spacing, Typography } from '@/constants/theme';
import { notifyWarning, tapLight } from '@/services/haptics';

/**
 * Warning signs transcribed from the treating cardiologist's prescription.
 * These are the doctor's own instructions, shown verbatim in plain language —
 * COAZON never diagnoses; it surfaces what the doctor already wrote.
 */
const WARNING_SIGNS: Record<'es' | 'en', string[]> = {
  es: [
    'Dolor intenso u opresión en el pecho.',
    'Dificultad para respirar en reposo o empeoramiento de la falta de aire.',
    'Pérdida del estado de alerta, desmayo o confusión.',
    'Palpitaciones persistentes con mareo o desmayo.',
    'Disminución importante en la cantidad de orina.',
    'Hinchazón progresiva de piernas o aumento rápido de peso.',
    'Presión arterial mayor a 180/110 mmHg o menor a 90/60 mmHg con síntomas.',
    'Dolor abdominal intenso y persistente, vómito continuo o deshidratación.',
    'Cualquier otro síntoma que indique un deterioro importante del estado general.',
  ],
  en: [
    'Severe chest pain or pressure.',
    'Trouble breathing at rest or worsening shortness of breath.',
    'Loss of alertness, fainting or confusion.',
    'Persistent palpitations with dizziness or fainting.',
    'A large drop in the amount of urine.',
    'Progressive leg swelling or rapid weight gain.',
    'Blood pressure above 180/110 mmHg or below 90/60 mmHg with symptoms.',
    'Severe, persistent abdominal pain, continuous vomiting or dehydration.',
    'Any other symptom that signals a serious decline in your overall condition.',
  ],
};

export default function Emergency() {
  const { t, lang } = useLang();
  const router = useRouter();
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);

  useEffect(() => { getContacts().then(setContacts).catch(() => {}); }, []);

  const call = () => {
    notifyWarning();
    Linking.openURL('tel:911').catch(() => {});
  };

  const callContact = (phone: string) => {
    tapLight();
    Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() => {});
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel={t('common.done')}>
          <Ionicons name="close" size={26} color={Colors.textSecondary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View style={styles.heroIcon}>
            <Ionicons name="alert" size={30} color={Colors.textOnPrimary} />
          </View>
          <Text style={styles.title}>{t('emergency.title')}</Text>
          <Text style={styles.subtitle}>{t('emergency.subtitle')}</Text>
        </View>

        <Pressable onPress={call} style={({ pressed }) => [styles.callBtn, pressed && styles.pressed]}>
          <Ionicons name="call" size={22} color={Colors.textOnPrimary} />
          <Text style={styles.callText}>{t('emergency.callButton')}</Text>
        </Pressable>

        {contacts.length > 0 ? (
          <View style={styles.contacts}>
            {contacts.map((c) => (
              <Pressable key={c.id} onPress={() => callContact(c.phone)} style={({ pressed }) => [styles.contactBtn, pressed && styles.pressed]}>
                <Ionicons name="call-outline" size={18} color={Colors.primary} />
                <Text style={styles.contactText}>{c.name}{c.relationship_label ? ` · ${c.relationship_label}` : ''}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <Text style={styles.sectionLabel}>{t('emergency.warningSignsTitle')}</Text>
        <View style={styles.list}>
          {WARNING_SIGNS[lang].map((sign, i) => (
            <View key={i} style={styles.signRow}>
              <Ionicons name="warning" size={18} color={Colors.danger} style={styles.signIcon} />
              <Text style={styles.signText}>{sign}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.disclaimer}>{t('common.disclaimer')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  topBar: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl },

  hero: { alignItems: 'center', marginBottom: Spacing.lg },
  heroIcon: {
    width: 64, height: 64, borderRadius: Radius.full, backgroundColor: Colors.danger,
    alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.md, ...Shadows.card,
  },
  title: { ...Typography.title1, color: Colors.danger, textAlign: 'center' },
  subtitle: { ...Typography.callout, color: Colors.textSecondary, textAlign: 'center', marginTop: Spacing.sm },

  callBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm,
    backgroundColor: Colors.danger, borderRadius: Radius.md, minHeight: 58, ...Shadows.card,
  },
  callText: { ...Typography.headline, color: Colors.textOnPrimary },
  pressed: { opacity: 0.85 },
  contacts: { gap: Spacing.sm, marginTop: Spacing.md },
  contactBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm,
    backgroundColor: Colors.surface, borderRadius: Radius.md, minHeight: 50,
    borderWidth: 1, borderColor: Colors.border,
  },
  contactText: { ...Typography.body, fontWeight: '600', color: Colors.primary },

  sectionLabel: { ...Typography.title3, marginTop: Spacing.xl, marginBottom: Spacing.md },
  list: { gap: Spacing.sm },
  signRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm,
    backgroundColor: Colors.surface, borderRadius: Radius.md, padding: Spacing.md,
    borderWidth: 1, borderColor: Colors.border,
  },
  signIcon: { marginTop: 2 },
  signText: { ...Typography.callout, flex: 1, lineHeight: 22 },

  disclaimer: { ...Typography.caption, color: Colors.textTertiary, textAlign: 'center', marginTop: Spacing.xl },
});
