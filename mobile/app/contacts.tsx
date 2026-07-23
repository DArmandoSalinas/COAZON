import { useCallback, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, EmptyState, Screen } from '@/components/ui';
import { useLang } from '@/i18n';
import { createContact, deleteContact, getContacts, type EmergencyContact } from '@/services/api';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

export default function Contacts() {
  const { t } = useLang();
  const router = useRouter();
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [rel, setRel] = useState('');

  const load = useCallback(() => { getContacts().then(setContacts).catch(() => {}); }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const add = async () => {
    if (!name.trim() || !phone.trim()) return;
    await createContact({ name: name.trim(), phone: phone.trim(), relationship_label: rel.trim() });
    setName(''); setPhone(''); setRel('');
    load();
  };

  const call = (p: string) => { tapLight(); Linking.openURL(`tel:${p.replace(/[^\d+]/g, '')}`); };

  return (
    <Screen title={t('contacts.title')} onBack={() => router.back()}>
      <Card style={styles.addCard}>
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder={t('contacts.name')} placeholderTextColor={Colors.textTertiary} />
        <TextInput style={styles.input} value={phone} onChangeText={setPhone} placeholder={t('contacts.phone')} placeholderTextColor={Colors.textTertiary} keyboardType="phone-pad" />
        <TextInput style={styles.input} value={rel} onChangeText={setRel} placeholder={t('contacts.relationship')} placeholderTextColor={Colors.textTertiary} />
        <Button label={t('contacts.add')} icon="person-add" variant="secondary" onPress={add} />
      </Card>

      {contacts.length === 0 ? (
        <Card><EmptyState icon="people-outline" message={t('contacts.empty')} /></Card>
      ) : (
        <View style={styles.list}>
          {contacts.map((c) => (
            <Card key={c.id} style={styles.row}>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>{c.name}</Text>
                <Text style={styles.rowSub}>{c.phone}{c.relationship_label ? ` · ${c.relationship_label}` : ''}</Text>
              </View>
              <Pressable onPress={() => call(c.phone)} style={styles.callBtn} accessibilityRole="button">
                <Ionicons name="call" size={18} color={Colors.textOnPrimary} />
              </Pressable>
              <Pressable onPress={() => { deleteContact(c.id).then(load); }} hitSlop={8}>
                <Ionicons name="trash-outline" size={20} color={Colors.textTertiary} />
              </Pressable>
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  addCard: { gap: Spacing.sm, marginBottom: Spacing.md },
  input: {
    ...Typography.body, backgroundColor: Colors.surfaceSunken, borderRadius: Radius.md,
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.md, minHeight: 48,
  },
  list: { gap: Spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  rowBody: { flex: 1, gap: 6 },
  rowTitle: { ...Typography.body, fontWeight: '600' },
  rowSub: { ...Typography.footnote },
  callBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.success, alignItems: 'center', justifyContent: 'center' },
});
