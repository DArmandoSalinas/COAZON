/**
 * COAZON shared UI primitives.
 *
 * Small, composable building blocks that encode the design system so screens
 * stay declarative and consistent: Screen, Card, SectionHeader, Button,
 * EmptyState, Pill.
 */
import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BrandTint, Colors, Radius, Shadows, Spacing, Typography } from '@/constants/theme';
import { useLang } from '@/i18n';
import { tapLight } from '@/services/haptics';

// --- Screen ------------------------------------------------------------------
export function Screen({
  children,
  scroll = true,
  title,
  subtitle,
  edges = ['top'],
  onBack,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  title?: string;
  subtitle?: string;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
  onBack?: () => void;
}) {
  const { t } = useLang();
  const header = title ? (
    <View style={styles.screenHeader}>
      {onBack ? (
        <Pressable
          onPress={() => { tapLight(); onBack(); }}
          hitSlop={12}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
        >
          <Ionicons name="chevron-back" size={24} color={Colors.primary} />
        </Pressable>
      ) : null}
      <Text style={Typography.largeTitle} accessibilityRole="header">{title}</Text>
      {subtitle ? <Text style={styles.screenSubtitle}>{subtitle}</Text> : null}
    </View>
  ) : null;

  const inner = (
    <>
      {header}
      {children}
    </>
  );

  return (
    <SafeAreaView style={styles.screen} edges={edges}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
        >
          {inner}
        </ScrollView>
      ) : (
        <View style={styles.flexContent}>{inner}</View>
      )}
    </SafeAreaView>
  );
}

// --- Card --------------------------------------------------------------------
export function Card({
  children,
  style,
  accent,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  accent?: boolean;
}) {
  return (
    <View style={[styles.card, accent && styles.cardAccent, style]}>{children}</View>
  );
}

// --- SectionHeader -----------------------------------------------------------
export function SectionHeader({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {action}
    </View>
  );
}

// --- Button ------------------------------------------------------------------
export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  style,
  testID,
}: {
  label: string;
  testID?: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const isPrimary = variant === 'primary';
  const isDanger = variant === 'danger';
  const bg =
    variant === 'primary' ? Colors.primary
    : variant === 'danger' ? Colors.danger
    : variant === 'secondary' ? Colors.surface
    : 'transparent';
  const fg = isPrimary || isDanger ? Colors.textOnPrimary : Colors.text;

  return (
    <Pressable
      onPress={() => { if (!disabled && !loading) { tapLight(); onPress(); } }}
      testID={testID}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg },
        variant === 'secondary' && styles.buttonBordered,
        variant === 'ghost' && styles.buttonGhost,
        (isPrimary || isDanger) && Shadows.brandGlow,
        (disabled || loading) && styles.buttonDisabled,
        pressed && !disabled && styles.buttonPressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.buttonInner}>
          {icon ? <Ionicons name={icon} size={19} color={fg} style={styles.buttonIcon} /> : null}
          <Text style={[styles.buttonLabel, { color: fg }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

// --- EmptyState --------------------------------------------------------------
export function EmptyState({
  icon = 'heart-outline',
  message,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  message: string;
}) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIconWrap}>
        <Ionicons name={icon} size={30} color={Colors.primary} />
      </View>
      <Text style={styles.emptyText}>{message}</Text>
    </View>
  );
}

// --- Pill --------------------------------------------------------------------
export function Pill({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'brand' | 'success' | 'warning' | 'danger' }) {
  const map = {
    neutral: { bg: Colors.surfaceSunken, fg: Colors.textSecondary },
    brand: { bg: BrandTint.redFill, fg: Colors.primary },
    success: { bg: Colors.successSoft, fg: Colors.success },
    warning: { bg: Colors.warningSoft, fg: Colors.warning },
    danger: { bg: Colors.dangerSoft, fg: Colors.danger },
  }[tone];
  return (
    <View style={[styles.pill, { backgroundColor: map.bg }]}>
      <Text style={[styles.pillText, { color: map.fg }]}>{label}</Text>
    </View>
  );
}

/** Shown when a list could not load, so an empty list never looks like "no data". */
export function LoadErrorBanner({ onRetry }: { onRetry: () => void }) {
  const { t } = useLang();
  return (
    <Pressable
      onPress={() => { tapLight(); onRetry(); }}
      style={styles.loadError}
      accessibilityRole="button"
      accessibilityLabel={t('common.loadError')}
      accessibilityHint={t('common.retry')}
    >
      <Ionicons name="cloud-offline-outline" size={20} color={Colors.warning} />
      <Text style={styles.loadErrorText}>{t('common.loadError')}</Text>
      <Ionicons name="refresh" size={18} color={Colors.warning} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  loadError: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.warningSoft, borderRadius: Radius.md,
    padding: Spacing.md, marginBottom: Spacing.md,
  },
  loadErrorText: { ...Typography.footnote, color: Colors.text, flex: 1 },
  screen: { flex: 1, backgroundColor: Colors.background },
  scrollContent: { padding: Spacing.lg, paddingBottom: Spacing.xxl },
  flexContent: { flex: 1, padding: Spacing.lg },
  screenHeader: { marginBottom: Spacing.lg },
  screenSubtitle: { ...Typography.callout, color: Colors.textSecondary, marginTop: Spacing.xs },
  backBtn: { flexDirection: 'row', alignItems: 'center', marginBottom: Spacing.sm, marginLeft: -4 },
  backText: { ...Typography.subhead, color: Colors.primary },

  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadows.card,
  },
  cardAccent: { borderColor: BrandTint.redBorder },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  sectionTitle: { ...Typography.title3 },

  button: {
    minHeight: 54, // well above the 44pt Apple HIG minimum for elderly tap targets
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  buttonBordered: { borderWidth: 1, borderColor: Colors.borderStrong },
  buttonGhost: { minHeight: 44 },
  buttonDisabled: { opacity: 0.5 },
  buttonPressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  buttonInner: { flexDirection: 'row', alignItems: 'center' },
  buttonIcon: { marginRight: Spacing.sm },
  buttonLabel: { ...Typography.headline },

  empty: { alignItems: 'center', paddingVertical: Spacing.xl },
  emptyIconWrap: {
    width: 64,
    height: 64,
    borderRadius: Radius.full,
    backgroundColor: BrandTint.redFill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  emptyText: { ...Typography.callout, color: Colors.textSecondary, textAlign: 'center' },

  pill: { paddingHorizontal: Spacing.sm, paddingVertical: 4, borderRadius: Radius.full, alignSelf: 'flex-start' },
  pillText: { ...Typography.caption, fontWeight: '700' },
});
