import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter, useSegments, useRootNavigationState, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { enableScreens } from 'react-native-screens';
import {
  SourceSans3_400Regular,
  SourceSans3_500Medium,
  SourceSans3_600SemiBold,
  SourceSans3_700Bold,
  SourceSans3_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/source-sans-3';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ReconsentModal } from '@/components/ReconsentModal';
import { LanguageGate } from '@/components/LanguageGate';
import { ProfileProvider, useProfile } from '@/context/ProfileContext';
import { LanguageProvider, useLang } from '@/i18n';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ApiError, getMedications, getProfile, updatePreferences } from '@/services/api';
import { initObservability, captureException } from '@/services/observability';
import { flushDoseEventQueue } from '@/services/offlineQueue';
import { refreshReminderWindow, startNotificationListeners } from '@/services/notifications';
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
  const { state, gate } = useAuth();
  const { hasProfile, setHasProfile } = useProfile();
  const { t, lang } = useLang();
  const router = useRouter();
  const segments = useSegments();
  const syncedLang = useRef<string | null>(null);

  // Keep the server's copy of the app language current, so alarm messages,
  // the report and AI answers come back in the language shown in the app.
  useEffect(() => {
    // Wait for the account (gate) so the device language never overwrites the saved one.
    if (state !== 'authenticated' || !gate || syncedLang.current === lang) return;
    updatePreferences({ language: lang })
      .then(() => { syncedLang.current = lang; })
      .catch(() => { /* retried on the next change or launch */ });
  }, [state, lang, gate]);
  const navState = useRootNavigationState();
  const navReady = !!navState?.key;
  const [checkPhase, setCheckPhase] = useState<'idle' | 'checking' | 'error'>('idle');
  const checkSeq = useRef(0);

  // Never leave the native splash up long enough for iOS watchdog to kill us.
  useEffect(() => {
    const t = setTimeout(() => hideSplashOnce(), 2500);
    return () => clearTimeout(t);
  }, []);

  // "Taken" action on dose notifications + rebuild the reminder budget on foreground.
  useEffect(() => {
    return startNotificationListeners(t);
  }, [t]);

  // When signed in, flush the offline dose queue and refresh the reminder window.
  useEffect(() => {
    if (state !== 'authenticated') return;
    (async () => {
      await flushDoseEventQueue().catch(() => {});
      try {
        const meds = await getMedications();
        await refreshReminderWindow(meds, t);
      } catch { /* offline — keep whatever was already scheduled */ }
    })();
  }, [state, t]);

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
          if (e.status === 401 || e.status === 428) { setCheckPhase('idle'); return; }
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

    if (gate && !gate.consentOk) {
      hideSplashOnce();
      return;
    }
    const root = String(segments[0] ?? '');
    if (gate && !gate.disclaimerAcknowledged) {
      if (root !== 'disclaimer') router.replace('/disclaimer' as Href);
      hideSplashOnce();
      return;
    }
    if (gate && !gate.limitsConfirmed) {
      if (root !== 'limits') router.replace('/limits' as Href);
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
  }, [state, hasProfile, segments, checkPhase, router, navReady, gate]);

  if (state === 'authenticated' && hasProfile === null && checkPhase === 'error') {
    return <ConnectionErrorGate onRetry={runProfileCheck} />;
  }
  return null;
}

function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    SourceSans3_400Regular,
    SourceSans3_500Medium,
    SourceSans3_600SemiBold,
    SourceSans3_700Bold,
    SourceSans3_800ExtraBold,
  });

  // Don't block forever if fonts fail — fall back to system after a beat.
  const fontsReady = fontsLoaded || !!fontError;

  useEffect(() => {
    if (fontsReady) hideSplashOnce();
  }, [fontsReady]);

  if (!fontsReady) return null;

  return (
    <ErrorBoundary>
      <LanguageProvider>
        <SafeAreaProvider>
          <AuthProvider>
            <ProfileProvider>
              <RouteGuard />
              <ReconsentModal />
              <LanguageGate />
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
                <Stack.Screen name="disclaimer" />
                <Stack.Screen name="limits" />
                <Stack.Screen name="privacy" />
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="studies" />
                <Stack.Screen name="contacts" />
                <Stack.Screen name="profile" />
                <Stack.Screen name="change-password" />
                <Stack.Screen name="notifications-settings" />
                <Stack.Screen name="sharing" />
                <Stack.Screen name="care-view" />
                <Stack.Screen name="share" />
                <Stack.Screen name="emergency" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
                <Stack.Screen name="medication-form" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
                <Stack.Screen name="metric-form" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
                <Stack.Screen name="scan-prescription" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
                <Stack.Screen name="dose-note" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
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
