/**
 * COAZON charts — pure react-native-svg, no chart library.
 *
 * LineChart supports one or two series (e.g. systolic + diastolic), an optional
 * target band, gridlines, and value labels. ProgressRing is a circular gauge.
 */
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { Colors, Motion, Typography } from '@/constants/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export interface SeriesPoint {
  value: number;
  label?: string;
}

export interface LineSeries {
  data: SeriesPoint[];
  color: string;
  name?: string;
}

function buildPath(values: number[], min: number, max: number, w: number, h: number, padX: number, padY: number): string {
  const n = values.length;
  if (n === 0) return '';
  const span = max - min || 1;
  const stepX = n > 1 ? (w - padX * 2) / (n - 1) : 0;
  const x = (i: number) => padX + stepX * i;
  const y = (v: number) => padY + (h - padY * 2) * (1 - (v - min) / span);
  if (n === 1) {
    const cx = w / 2;
    return `M${cx - 1},${y(values[0])} L${cx + 1},${y(values[0])}`;
  }
  return values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
}

export function LineChart({
  series,
  height = 180,
  width = 320,
  unit = '',
  targetMin,
  targetMax,
  emptyLabel = 'Sin datos',
}: {
  series: LineSeries[];
  height?: number;
  width?: number;
  unit?: string;
  targetMin?: number | null;
  targetMax?: number | null;
  emptyLabel?: string;
}) {
  const padX = 14;
  const padY = 18;
  const allValues = series.flatMap((s) => s.data.map((d) => d.value));

  if (allValues.length === 0) {
    return (
      <View style={[styles.empty, { height, width: '100%' }]}>
        <Text style={styles.emptyText}>{emptyLabel}</Text>
      </View>
    );
  }

  let min = Math.min(...allValues);
  let max = Math.max(...allValues);
  if (targetMin != null) min = Math.min(min, targetMin);
  if (targetMax != null) max = Math.max(max, targetMax);
  const pad = (max - min) * 0.15 || 5;
  min = Math.floor(min - pad);
  max = Math.ceil(max + pad);
  const span = max - min || 1;
  const yOf = (v: number) => padY + (height - padY * 2) * (1 - (v - min) / span);

  const gridLines = [0, 0.5, 1].map((f) => padY + (height - padY * 2) * f);

  return (
    <View>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Defs>
          {series.map((s, i) => (
            <LinearGradient key={i} id={`grad${i}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={s.color} stopOpacity={0.22} />
              <Stop offset="1" stopColor={s.color} stopOpacity={0} />
            </LinearGradient>
          ))}
        </Defs>

        {/* Target band */}
        {targetMin != null && targetMax != null && (
          <Path
            d={`M${padX},${yOf(targetMax)} L${width - padX},${yOf(targetMax)} L${width - padX},${yOf(targetMin)} L${padX},${yOf(targetMin)} Z`}
            fill={Colors.success}
            fillOpacity={0.08}
          />
        )}

        {/* Gridlines */}
        {gridLines.map((gy, i) => (
          <Line key={i} x1={padX} y1={gy} x2={width - padX} y2={gy} stroke={Colors.border} strokeWidth={1} />
        ))}

        {/* Series */}
        {series.map((s, i) => {
          const values = s.data.map((d) => d.value);
          const d = buildPath(values, min, max, width, height, padX, padY);
          return (
            <G key={i}>
              <Path d={d} stroke={s.color} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
              {values.map((v, j) => {
                const n = values.length;
                const stepX = n > 1 ? (width - padX * 2) / (n - 1) : 0;
                const cx = n > 1 ? padX + stepX * j : width / 2;
                return <Circle key={j} cx={cx} cy={yOf(v)} r={2.5} fill={s.color} />;
              })}
            </G>
          );
        })}

        {/* Y bounds labels */}
        <SvgText x={padX} y={padY - 4} fontSize={10} fill={Colors.textTertiary}>{`${max}${unit ? ' ' + unit : ''}`}</SvgText>
        <SvgText x={padX} y={height - 4} fontSize={10} fill={Colors.textTertiary}>{`${min}`}</SvgText>
      </Svg>
    </View>
  );
}

export function ProgressRing({
  value,
  size = 76,
  stroke = 8,
  color = Colors.primary,
  trackColor = Colors.surfaceSunken,
  children,
  style,
}: {
  value: number; // 0..1
  size?: number;
  stroke?: number;
  color?: string;
  trackColor?: string;
  children?: React.ReactNode;
  style?: ViewStyle;
}) {
  const clamped = Math.max(0, Math.min(1, value));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;

  // Animate the arc filling toward the current value (calm, single sweep).
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, {
      toValue: clamped,
      duration: Motion.slow,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [clamped, progress]);

  const dashOffset = progress.interpolate({ inputRange: [0, 1], outputRange: [c, 0] });

  return (
    <View style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <G rotation={-90} origin={`${size / 2}, ${size / 2}`}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={trackColor} strokeWidth={stroke} fill="none" />
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={color}
            strokeWidth={stroke}
            fill="none"
            strokeDasharray={`${c}`}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
          />
        </G>
      </Svg>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', justifyContent: 'center' },
  emptyText: { ...Typography.footnote, color: Colors.textTertiary },
});
