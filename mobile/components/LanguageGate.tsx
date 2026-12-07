import { Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useProfile } from '@/context/ProfileContext';
import { useLang } from '@/i18n';
import {
  languagePickerShowsButtons,
  languagePickerVisible,
  PICKER_COPY,
  PICKER_OPTIONS,
} from '@/services/languagePicker';
import { Colors, Spacing, Typography } from '@/constants/theme';

/**
 * Very first screen of the terms / disclosures / consent flow.
 *
 * Full-screen, above every other screen, so no legal text can render before a
 * language is chosen. Spanish is listed first and is the primary button. The
 * text is deliberately bilingual and does not use t(): there is no language yet.
 */
export function LanguageGate() {
  const { state, gate } = useAuth();
  const { hasProfile } = useProfile();
  const { confirmed, confirmLanguage } = useLang();
  const inputs = { confirmed, authState: state, gate, hasProfile };
  if (!languagePickerVisible(inputs)) return null;
  const showButtons = languagePickerShowsButtons(inputs);

  return (
    <Modal visible animationType="none" presentationStyle="fullScreen" onRequestClose={() => {}}>
      <SafeAreaView style={styles.root}>
        {showButtons ? (
          <View style={styles.card} testID="language-picker">
            <Text style={styles.title} accessibilityRole="header">{PICKER_COPY.title}</Text>
            <View style={styles.buttons}>
              {PICKER_OPTIONS.map((opt) => (
                <Button
                  key={opt.code}
                  testID={`language-picker-${opt.code}`}
                  label={opt.label}
                  variant={opt.primary ? 'primary' : 'secondary'}
                  onPress={() => { void confirmLanguage(opt.code); }}
                />
              ))}
            </View>
            <Text style={styles.note}>{PICKER_COPY.note}</Text>
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background, justifyContent: 'center', padding: Spacing.xl },
  card: { gap: Spacing.lg },
  title: { ...Typography.title2, textAlign: 'center' },
  buttons: { gap: Spacing.sm },
  note: { ...Typography.footnote, color: Colors.textSecondary, textAlign: 'center' },
});
