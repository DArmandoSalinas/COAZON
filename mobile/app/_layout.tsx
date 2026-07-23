import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter, useSegments, useRootNavigationState } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { enableScreens } from 'react-native-screens';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ProfileProvider, useProfile } from '@/context/ProfileContext';
import { LanguageProvider, useLang } from '@/i18n';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ApiError, getProfile } from '@/services/api';
import { initObservability, captureException } from '@/services/observability';
import { Button } from '@/components/ui';
import { Colors, Spacing, Typography } from '@/constants/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});
enableScreens(true);
initObservability();

// Hide the splash exactly once — calling hideAsync twice on the same view
// controller throws "No native splash screen registered…" on iOS.
let _splashHidden = false;
function hideSplashOnce() {
  if (_splashHidden) return;
  _splashHidden = true;
  SplashScreen.hideAsync().catch(() => {});
}

function ConnectionErrorGate({ onRetry }: { onRetry: () => void }) {
  const { t } = useLang();
  return (
    <View style={styles.gate}>
      <Text style={styles.gateTitle}>{t('common.connectionErrorTitle')}</Text>
      <Text style={styles.gateBody}>{t('common.connectionErrorBody')}</Text>
      <Button label={t('common.retry')} onPress={onRetry} style={styles.gateBtn} />
    </View>
  );
}

function RouteGuard() {
  const { state } = useAuth();
  const { hasProfile, setHasProfile } = useProfile();
  const router = useRouter();
  const segments = useSegments();
  const navState = useRootNavigationState();
  const navReady = !!navState?.key;
  const [checkPhase, setCheckPhase] = useState<'idle' | 'checking' | 'error'>('idle');
  const checkSeq = useRef(0);

  // Never leave the native splash up long enough for iOS watchdog to kill us.
  useEffect(() => {
    const t = setTimeout(() => hideSplashOnce(), 2500);
    return () => clearTimeout(t);
  }, []);

  const runProfileCheck = useCallback(() => {
    const seq = ++checkSeq.current;
    setCheckPhase('checking');
    getProfile()
      .then(() => {
        if (seq !== checkSeq.current) return;
        setHasProfile(true);
        setCheckPhase('idle');
      })
      .catch((e: unknown) => {
        if (seq !== checkSeq.current) return;
        if (e instanceof ApiError) {
          if (e.status === 404) { setHasProfile(false); setCheckPhase('idle'); return; }
          if (e.status === 401) { setCheckPhase('idle'); return; }
        }
        captureException(e, { area: 'route-guard.profile-check' });
        setCheckPhase('error');
      });
  }, [setHasProfile]);

  useEffect(() => {
    if (state !== 'authenticated') return;
    if (hasProfile !== null) return;
    if (checkPhase !== 'idle') return;
    runProfileCheck();
  }, [state, hasProfile, checkPhase, runProfileCheck]);

  useEffect(() => {
    if (state === 'unauthenticated') {
      checkSeq.current++;
      setHasProfile(null);
      setCheckPhase('idle');
    }
  }, [state, setHasProfile]);

  useEffect(() => {
    // Imperative navigation before the root navigator is mounted throws in
    // production and is NOT caught by ErrorBoundary → instant close on open.
    if (!navReady) return;
    if (state === 'loading') return;

    if (state === 'unauthenticated') {
      if (segments[0] !== '(auth)') {
        router.replace('/(auth)/login');
      }
      hideSplashOnce();
      return;
    }

    if (hasProfile === null) {
      if (checkPhase === 'error') hideSplashOnce();
      return;
    }

    hideSplashOnce();

    if (hasProfile === false) {
      if (segments[0] !== 'onboarding') router.replace('/onboarding');
      return;
    }

    const inAuthOrOnboarding = segments[0] === '(auth)' || segments[0] === 'onboarding';
    if (inAuthOrOnboarding) router.replace('/(tabs)');
  }, [state, hasProfile, segments, checkPhase, router, navReady]);

  if (state === 'authenticated' && hasProfile === null && checkPhase === 'error') {
    return <ConnectionErrorGate onRetry={runProfileCheck} />;
  }
  return null;
}

function RootLayout() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <SafeAreaProvider>
          <AuthProvider>
            <ProfileProvider>
              <RouteGuard />
              <StatusBar style="dark" />
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: Colors.background },
                  animation: 'slide_from_right',
                }}
              >
                <Stack.Screen name="index" />
                <Stack.Screen name="(auth)" />
                <Stack.Screen name="onboarding" />
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="studies" />
                <Stack.Screen name="contacts" />
                <Stack.Screen name="notifications-settings" />
                <Stack.Screen name="emergency" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
                <Stack.Screen name="medication-form" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
                <Stack.Screen name="metric-form" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
                <Stack.Screen name="scan-prescription" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
                <Stack.Screen name="assistant" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
              </Stack>
            </ProfileProvider>
          </AuthProvider>
        </SafeAreaProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  gate: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.background, paddingHorizontal: Spacing.xl },
  gateTitle: { ...Typography.title2, textAlign: 'center', marginBottom: Spacing.sm },
  gateBody: { ...Typography.body, color: Colors.textSecondary, textAlign: 'center', marginBottom: Spacing.xl },
  gateBtn: { alignSelf: 'stretch' },
});

export default RootLayout;
