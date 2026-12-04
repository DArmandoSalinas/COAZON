import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Screen } from '@/components/ui';
import { useLang } from '@/i18n';
import { aiAsk, getAiStatus } from '@/services/api';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';

interface Turn { role: 'user' | 'assistant'; text: string }

export default function Assistant() {
  const { t } = useLang();
  const router = useRouter();
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loading, setLoading] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);

  useEffect(() => { getAiStatus().then((s) => setAvailable(s.ai_available)).catch(() => setAvailable(false)); }, []);

  const ask = async () => {
    const q = question.trim();
    if (!q || loading) return;
    setTurns((prev) => [...prev, { role: 'user', text: q }]);
    setQuestion('');
    setLoading(true);
    try {
      const res = await aiAsk(q);
      setAvailable(res.ai_available);
      setTurns((prev) => [...prev, { role: 'assistant', text: res.answer }]);
    } catch {
      setTurns((prev) => [...prev, { role: 'assistant', text: t('assistant.unavailable') }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen title={t('assistant.title')} subtitle={t('assistant.subtitle')} onBack={() => router.back()} scroll={false}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {available === false ? (
            <Card style={styles.noticeCard}><Text style={styles.notice}>{t('assistant.unavailable')}</Text></Card>
          ) : null}
          {turns.length === 0 && available !== false ? (
            <Card accent style={styles.hintCard}>
              <Ionicons name="sparkles-outline" size={28} color={Colors.primary} />
              <Text style={styles.hint}>{t('assistant.placeholder')}</Text>
            </Card>
          ) : null}
          {turns.map((turn, i) => (
            <View key={i} style={[styles.bubble, turn.role === 'user' ? styles.userBubble : styles.aiBubble]}>
              <Text style={turn.role === 'user' ? styles.userText : styles.aiText}>{turn.text}</Text>
            </View>
          ))}
          {loading ? (
            <View style={[styles.bubble, styles.aiBubble]}>
              <ActivityIndicator color={Colors.primary} />
            </View>
          ) : null}
          <Text style={styles.disclaimer}>{t('launch.aiCaption')}</Text>
          <Text style={styles.disclaimer}>{t('assistant.disclaimer')}</Text>
        </ScrollView>

        <View style={styles.inputRow}>
          <TextInput accessibilityLabel={t('assistant.placeholder')}
            style={styles.input}
            value={question}
            onChangeText={setQuestion}
            placeholder={t('assistant.placeholder')}
            placeholderTextColor={Colors.textTertiary}
            multiline
            editable={available !== false}
            onSubmitEditing={ask}
          />
          <Button label={t('assistant.ask')} onPress={ask} disabled={available === false || !question.trim()} loading={loading} style={styles.askBtn} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { gap: Spacing.sm, paddingBottom: Spacing.lg },
  noticeCard: { backgroundColor: Colors.warningSoft },
  notice: { ...Typography.footnote, color: Colors.text },
  hintCard: { alignItems: 'center', gap: Spacing.sm },
  hint: { ...Typography.callout, color: Colors.textSecondary, textAlign: 'center' },
  bubble: { maxWidth: '88%', paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderRadius: Radius.lg },
  userBubble: { alignSelf: 'flex-end', backgroundColor: Colors.primary, borderBottomRightRadius: Radius.sm },
  aiBubble: { alignSelf: 'flex-start', backgroundColor: Colors.surface, borderBottomLeftRadius: Radius.sm, borderWidth: 1, borderColor: Colors.border },
  userText: { ...Typography.body, color: Colors.textOnPrimary },
  aiText: { ...Typography.body, color: Colors.text },
  disclaimer: { ...Typography.caption, color: Colors.textTertiary, textAlign: 'center', marginTop: Spacing.sm },
  inputRow: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-end', paddingTop: Spacing.sm },
  input: {
    flex: 1, ...Typography.body, backgroundColor: Colors.surfaceSunken, borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, maxHeight: 120, minHeight: 48,
  },
  askBtn: { minWidth: 96 },
});
