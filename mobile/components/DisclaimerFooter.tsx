import { Text, StyleSheet } from 'react-native';
import { Colors, Spacing, Typography } from '@/constants/theme';

/** Persistent footer: logging tool, not a medical device. */
export function DisclaimerFooter({ text }: { text: string }) {
  return <Text style={styles.text}>{text}</Text>;
}

const styles = StyleSheet.create({
  text: {
    ...Typography.caption,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.lg,
    marginBottom: Spacing.md,
    paddingHorizontal: Spacing.md,
  },
});
