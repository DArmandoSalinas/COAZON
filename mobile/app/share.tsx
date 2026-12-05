/** Deep link target: coazon://share?code=ABCD-EFGH opens the sharing screen with the code filled in. */
import { Redirect, useLocalSearchParams, type Href } from 'expo-router';

export default function ShareLink() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const href = { pathname: '/sharing', params: code ? { code: String(code) } : {} } as unknown as Href;
  return <Redirect href={href} />;
}
