import { useCallback, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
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
      <Text style={{ ...Typography.footnote, color: Colors.textSecondary, marginBottom: 12 }}>{t('launch.contactsPermission')}</Text>
      <Card style={styles.addCard}>
        <TextInput accessibilityLabel={t('contacts.name')} style={styles.input} value={name} onChangeText={setName} placeholder={t('contacts.name')} placeholderTextColor={Colors.textTertiary} />
        <TextInput accessibilityLabel={t('contacts.phone')} style={styles.input} value={phone} onChangeText={setPhone} placeholder={t('contacts.phone')} placeholderTextColor={Colors.textTertiary} keyboardType="phone-pad" />
        <TextInput accessibilityLabel={t('contacts.relationship')} style={styles.input} value={rel} onChangeText={setRel} placeholder={t('contacts.relationship')} placeholderTextColor={Colors.textTertiary} />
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
              <Pressable onPress={() => call(c.phone)} style={styles.callBtn} accessibilityRole="button" accessibilityLabel={t('emergency.callContact')}>
                <Ionicons name="call" size={20} color={Colors.textOnPrimary} />
              </Pressable>
              <Pressable
                onPress={() => {
                  Alert.alert(t('common.delete'), c.name, [
                    { text: t('common.cancel'), style: 'cancel' },
                    { text: t('common.delete'), style: 'destructive', onPress: () => { deleteContact(c.id).then(load); } },
                  ]);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('common.delete')}
                style={styles.trashHit}
              >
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
  callBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: Colors.success, alignItems: 'center', justifyContent: 'center' },
  trashHit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
