/**
 * COAZON design system — a calm, warm, medical-grade light theme.
 *
 * The brand is a deep heart-red / coral, chosen to feel human and reassuring
 * rather than clinical. Everything reads at a glance for an older user:
 * high contrast, generous spacing, large type. All translucent brand/surface
 * colors flow from the alpha helpers below so a hue change propagates from
 * `Colors.primary` alone — never hardcode rgba() in a screen.
 */

export const Colors = {
  /** App canvas — soft off-white, easy on the eyes. */
  background: '#F6F7F9',
  /** Card / sheet surfaces. */
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  /** Subtle sunken fills (input backgrounds, track rails). */
  surfaceSunken: '#EEF1F4',
  border: '#E4E7EC',
  borderStrong: '#D0D5DD',

  /** Heart-red — primary actions & brand warmth. */
  primary: '#771617',
  primaryDeep: '#4E0E0F',
  primarySoft: '#C48A8C',
  primaryDim: '#77161714',

  /** Teal — secondary metric accent (charts, HR, contrast to red). */
  accent: '#0EA5A5',
  accentDeep: '#0B7C7C',
  accentSoft: '#A7E3E3',

  text: '#1A1D21',
  textSecondary: '#5B6470',
  textTertiary: '#98A2B3',
  textOnPrimary: '#FFFFFF',

  /** Semantic — clinical status zones. */
  success: '#12A150',
  successSoft: '#D6F3E2',
  warning: '#E8A100',
  warningSoft: '#FBEFC8',
  danger: '#DC2626',
  dangerSoft: '#FBDCDC',
  info: '#2563EB',
  infoSoft: '#DBE7FE',
};

// ---------------------------------------------------------------------------
// Alpha helpers — single source of truth for translucent colors.
// ---------------------------------------------------------------------------

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

const [PR, PG, PB] = hexToRgb(Colors.primary);
const [AR, AG, AB] = hexToRgb(Colors.accent);

/** Brand heart-red at the given opacity (borders, fills, glows). */
export const primaryAlpha = (alpha: number) => `rgba(${PR},${PG},${PB},${alpha})`;
/** Teal accent at the given opacity. */
export const accentAlpha = (alpha: number) => `rgba(${AR},${AG},${AB},${alpha})`;
/** Ink (near-black) at the given opacity — hairlines, scrims on light. */
export const inkAlpha = (alpha: number) => `rgba(26,29,33,${alpha})`;

export const BrandTint = {
  redBorder: primaryAlpha(0.28),
  redFill: primaryAlpha(0.08),
  redFillStrong: primaryAlpha(0.14),
  tealBorder: accentAlpha(0.28),
  tealFill: accentAlpha(0.08),
};

// ---------------------------------------------------------------------------
// Clinical status zones — for BP / weight / vitals coloring.
// ---------------------------------------------------------------------------

export type StatusZone = 'normal' | 'caution' | 'danger';

export const ZoneColors: Record<StatusZone, { fg: string; bg: string }> = {
  normal: { fg: Colors.success, bg: Colors.successSoft },
  caution: { fg: Colors.warning, bg: Colors.warningSoft },
  danger: { fg: Colors.danger, bg: Colors.dangerSoft },
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

export const Radius = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
  full: 9999,
};

/** Source Sans 3 — loaded in app/_layout via @expo-google-fonts/source-sans-3. */
export const Fonts = {
  regular: 'SourceSans3_400Regular',
  medium: 'SourceSans3_500Medium',
  semibold: 'SourceSans3_600SemiBold',
  bold: 'SourceSans3_700Bold',
  extrabold: 'SourceSans3_800ExtraBold',
};

export const Typography = {
  largeTitle: { fontSize: 34, fontFamily: Fonts.extrabold, fontWeight: '800' as const, color: Colors.text },
  title1: { fontSize: 28, fontFamily: Fonts.extrabold, fontWeight: '800' as const, color: Colors.text },
  title2: { fontSize: 22, fontFamily: Fonts.bold, fontWeight: '700' as const, color: Colors.text },
  title3: { fontSize: 20, fontFamily: Fonts.bold, fontWeight: '700' as const, color: Colors.text },
  headline: { fontSize: 17, fontFamily: Fonts.bold, fontWeight: '700' as const, color: Colors.text },
  body: { fontSize: 17, fontFamily: Fonts.regular, fontWeight: '400' as const, color: Colors.text },
  callout: { fontSize: 16, fontFamily: Fonts.regular, fontWeight: '400' as const, color: Colors.text },
  subhead: { fontSize: 15, fontFamily: Fonts.medium, fontWeight: '500' as const, color: Colors.text },
  footnote: { fontSize: 13, fontFamily: Fonts.regular, fontWeight: '400' as const, color: Colors.textSecondary },
  caption: { fontSize: 12, fontFamily: Fonts.medium, fontWeight: '500' as const, color: Colors.textSecondary },
};

// ---------------------------------------------------------------------------
// Gradients — consumed by SVG components (charts, hero cards).
// ---------------------------------------------------------------------------

export type GradientStop = { offset: string; color: string; opacity: number };

export const Gradients = {
  brand: [
    { offset: '0', color: '#771617', opacity: 1 },
    { offset: '1', color: Colors.primaryDeep, opacity: 1 },
  ] as GradientStop[],
  brandSoft: [
    { offset: '0', color: Colors.primary, opacity: 0.24 },
    { offset: '1', color: Colors.primary, opacity: 0 },
  ] as GradientStop[],
  accentSoft: [
    { offset: '0', color: Colors.accent, opacity: 0.24 },
    { offset: '1', color: Colors.accent, opacity: 0 },
  ] as GradientStop[],
  success: [
    { offset: '0', color: '#3FD07E', opacity: 1 },
    { offset: '1', color: '#0F9048', opacity: 1 },
  ] as GradientStop[],
};

// ---------------------------------------------------------------------------
// Shadow presets — soft, neutral lift for a light UI.
// ---------------------------------------------------------------------------

export const Shadows = {
  /** Soft card elevation. */
  card: {
    shadowColor: '#101828',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 3,
  },
  /** Raised elements (FAB, sheets). */
  lift: {
    shadowColor: '#101828',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 8,
  },
  /** Brand glow for the primary CTA. */
  brandGlow: {
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 8,
  },
};

// ---------------------------------------------------------------------------
// Motion — single source of truth for durations / springs.
// ---------------------------------------------------------------------------

export const Motion = {
  fast: 160,
  base: 240,
  slow: 360,
  /** Soft entrance/focus spring. */
  spring: { tension: 80, friction: 10 },
  /** Snappier spring for tab + chip interactions. */
  snap: { tension: 220, friction: 14 },
};
