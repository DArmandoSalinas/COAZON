import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Colors, Spacing, Typography } from '@/constants/theme';
import { captureException } from '@/services/observability';

interface State {
  hasError: boolean;
}

/** Catches render-time crashes so the whole app never shows a white screen. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    captureException(error, { area: 'error-boundary' });
  }

  render() {
    if (this.state.hasError) {
      // The boundary sits above LanguageProvider, so i18n may be unavailable
      // when this renders — show both languages rather than guessing.
      return (
        <View style={styles.container}>
          <Text style={styles.emoji}>{'\u2764\uFE0F'}</Text>
          <Text style={styles.title}>Algo salió mal</Text>
          <Text style={styles.body}>
            Cierra y vuelve a abrir COAZON. Tus datos están guardados.
          </Text>
          <Text style={styles.bodyEn}>
            Something went wrong. Close and reopen COAZON — your data is safe.
          </Text>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
    paddingHorizontal: Spacing.xl,
  },
  emoji: { fontSize: 44, marginBottom: Spacing.md },
  title: { ...Typography.title2, textAlign: 'center', marginBottom: Spacing.sm },
  body: { ...Typography.body, color: Colors.textSecondary, textAlign: 'center' },
  bodyEn: { ...Typography.footnote, color: Colors.textTertiary, textAlign: 'center', marginTop: Spacing.md },
});
