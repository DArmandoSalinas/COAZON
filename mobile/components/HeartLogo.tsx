import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';
import Svg, { ClipPath, Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Rounded heart silhouette (viewBox 0 0 64 64). */
const HEART_PATH =
  'M32 56C32 56 6 41.5 6 23.5C6 14.9 12.9 8 21.5 8C26.3 8 30.6 10.4 32 14.2C33.4 10.4 37.7 8 42.5 8C51.1 8 58 14.9 58 23.5C58 41.5 32 56 32 56Z';

/**
 * A stylized ECG trace centered on the heart. Extends past the heart edges so
 * the animated pulse can sweep fully in and out of the clipped area.
 */
const ECG_POINTS: [number, number][] = [
  [-8, 33], [8, 33], [12, 33], [15, 27], [17, 40], [20, 17], [23, 45], [26, 31], [29, 33],
  [40, 33], [44, 33], [47, 27], [49, 40], [52, 16], [55, 45], [58, 30], [61, 33], [72, 33],
];

function buildEcg(points: [number, number][]): { d: string; len: number } {
  let d = `M${points[0][0]} ${points[0][1]}`;
  let len = 0;
  for (let i = 1; i < points.length; i += 1) {
    d += ` L${points[i][0]} ${points[i][1]}`;
    len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return { d, len };
}

const { d: ECG_D, len: ECG_LEN } = buildEcg(ECG_POINTS);
const DASH = 22;
const PERIOD = DASH + ECG_LEN;

/**
 * The COAZON heart mark. By default it animates: an ECG pulse continuously
 * sweeps across the heart while the heart gives a subtle double heartbeat —
 * evoking a live cardiac monitor. Pass `animated={false}` for a static mark.
 */
export function HeartLogo({ size = 64, animated: animatedProp = true }: { size?: number; animated?: boolean }) {
  const offset = useRef(new Animated.Value(PERIOD)).current;
  const beat = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);
  // Respect system Reduce Motion — decorative ECG/heartbeat never overrides it.
  const animated = animatedProp && !reduceMotion;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);

  useEffect(() => {
    if (!animated) return undefined;

    const sweep = Animated.loop(
      Animated.timing(offset, {
        toValue: 0,
        duration: 2000,
        easing: Easing.linear,
        useNativeDriver: false,
      }),
    );

    const heartbeat = Animated.loop(
      Animated.sequence([
        Animated.timing(beat, { toValue: 1, duration: 130, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(beat, { toValue: 0, duration: 160, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.delay(110),
        Animated.timing(beat, { toValue: 0.72, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(beat, { toValue: 0, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.delay(820),
      ]),
    );

    sweep.start();
    heartbeat.start();
    return () => {
      sweep.stop();
      heartbeat.stop();
    };
  }, [animated, offset, beat]);

  const scale = beat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });

  const body = (
    <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
      <Defs>
        <LinearGradient id="coazonHeart" x1="0" y1="0" x2="0.35" y2="1">
          <Stop offset="0" stopColor="#B01E2C" />
          <Stop offset="0.55" stopColor="#8A1319" />
          <Stop offset="1" stopColor="#5E0C11" />
        </LinearGradient>
        <ClipPath id="heartClip">
          <Path d={HEART_PATH} />
        </ClipPath>
      </Defs>

      <Path d={HEART_PATH} fill="url(#coazonHeart)" />

      <G clipPath="url(#heartClip)">
        <Path
          d={ECG_D}
          stroke="#FFFFFF"
          strokeOpacity={0.22}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        {animated ? (
          <>
            <AnimatedPath
              d={ECG_D}
              stroke="#FFFFFF"
              strokeOpacity={0.4}
              strokeWidth={6}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              strokeDasharray={[DASH, ECG_LEN]}
              strokeDashoffset={offset}
            />
            <AnimatedPath
              d={ECG_D}
              stroke="#FFFFFF"
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              strokeDasharray={[DASH, ECG_LEN]}
              strokeDashoffset={offset}
            />
          </>
        ) : (
          <Path
            d={ECG_D}
            stroke="#FFFFFF"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        )}
      </G>
    </Svg>
  );

  // Decorative mark — hide from VoiceOver so it doesn't interrupt reading.
  if (!animated) {
    return <View accessible={false} importantForAccessibility="no-hide-descendants">{body}</View>;
  }

  return (
    <Animated.View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ transform: [{ scale }] }}
    >
      {body}
    </Animated.View>
  );
}
