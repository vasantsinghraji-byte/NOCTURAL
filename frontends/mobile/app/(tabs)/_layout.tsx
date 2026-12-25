import { Redirect, Tabs, router } from 'expo-router';
import { HeartPulse, House, ReceiptText, ShoppingCart, UserRound, type LucideIcon } from 'lucide-react-native';
import { useCart } from '@/lib/cart';
import { homeForRole, useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { LoadingScreen } from '@/lib/LoadingScreen';
import { PillTabBar } from '@/lib/PillTabBar';
import { ActiveOrderProvider } from '@/lib/activeOrder';
import { IS_PARTNER_APP } from '@/lib/variant';

const ICONS: Record<string, LucideIcon> = { index: House, bookings: ReceiptText, pharmacy: ShoppingCart, care: HeartPulse, account: UserRound };

/**
 * Customer app: Home, Orders (visits and medicine orders), the raised Cart in
 * the middle (the pharmacy, opened on the cart when it has items), Health (the
 * physio / home care / lab marketplace) and Profile.
 */
export default function TabsLayout() {
  const { ready, session, explored } = useAuth();
  const { t } = useT();
  const { storeId, counts } = useCart();
  const inCart = Object.values(counts).reduce((n, c) => n + c, 0);
  // With something in the open store's cart, the cart opens; otherwise the pharmacy does.
  const openCart = () => router.navigate({ pathname: '/pharmacy', params: storeId && counts[storeId] ? { openCart: String(Date.now()) } : {} });

  if (!ready) return <LoadingScreen />;

  // Nabz Partner build: no customer tabs at all.
  if (IS_PARTNER_APP) return <Redirect href={session ? homeForRole(session.role) : '/partner'} />;

  // First launch: welcome (sign in / continue with phone / explore first).
  if (!session && !explored) return <Redirect href="/welcome" />;

  // A partner account signed in on the customer app goes to its own area.
  if (session && session.role !== 'patient') {
    const home = homeForRole(session.role);
    if (home !== '/') return <Redirect href={home} />;
  }

  return (
    // The current visit/order rides above the tabs on every tab (lib/activeOrder.tsx).
    <ActiveOrderProvider>
    <Tabs tabBar={(props) => <PillTabBar {...props} icons={ICONS} center={{ name: 'pharmacy', icon: ShoppingCart, label: t('tab.cart'), badge: inCart, onPress: openCart }} />}
      screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: t('tab.home') }} />
      <Tabs.Screen name="bookings" options={{ title: t('tab.orders') }} />
      <Tabs.Screen name="pharmacy" options={{ title: t('tab.cart') }} />
      <Tabs.Screen name="care" options={{ title: t('tab.health') }} />
      <Tabs.Screen name="account" options={{ title: t('tab.profile') }} />
    </Tabs>
    </ActiveOrderProvider>
  );
}

