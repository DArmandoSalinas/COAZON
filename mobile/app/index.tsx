import { Redirect } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useProfile } from '@/context/ProfileContext';
import { View } from 'react-native';
import { Colors } from '@/constants/theme';

/**
 * Entry route. Wait for auth (and profile, when signed in) before Redirecting.
 * Blind redirects race RouteGuard and can throw before the root navigator is ready.
 */
export default function Index() {
  const { state } = useAuth();
  const { hasProfile } = useProfile();

  if (state === 'loading') {
    return <View style={{ flex: 1, backgroundColor: Colors.background }} />;
  }

  if (state === 'unauthenticated') {
    return <Redirect href="/(auth)/login" />;
  }

  if (hasProfile === null) {
    return <View style={{ flex: 1, backgroundColor: Colors.background }} />;
  }

  if (hasProfile === false) {
    return <Redirect href="/onboarding" />;
  }

  return <Redirect href="/(tabs)" />;
}
