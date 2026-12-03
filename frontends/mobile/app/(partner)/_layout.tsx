import { Redirect, Tabs } from 'expo-router';
import { Bike, ClipboardList, FlaskConical, House, Megaphone, Package, Store, Stethoscope, UserRound, Wallet, type LucideIcon } from 'lucide-react-native';
import { homeForRole, useAuth } from '@/lib/auth';
import { LoadingScreen } from '@/lib/LoadingScreen';
import { PillTabBar } from '@/lib/PillTabBar';
import { initialPartnerTab, isPartnerRole, partnerTabsFor, type PartnerTab } from '@/lib/partnerTabs';

const ICONS: Record<string, LucideIcon> = {
  staff: Stethoscope, lab: FlaskConical, rider: Bike, shop: Store, 'partner-ads': Megaphone, me: UserRound,
  store: House, vendor: ClipboardList, stock: Package, earnings: Wallet
};

/**
 * Partner app home: everything up front in a bottom bar instead of behind
 * header buttons. Which tabs each role sees lives in lib/partnerTabs.ts
 * (unit-tested): nurses and physios get Visits, labs the Lab desk, riders
 * Deliveries, pharmacies Today / Orders / Stock / Money; shop owners also get
 * My Shop and Ads.
 */
export default function PartnerTabs() {
  const { ready, session } = useAuth();
  if (!ready) return <LoadingScreen />;
  if (!session) return <Redirect href="/partner" />;
  if (!isPartnerRole(session.role)) return <Redirect href={homeForRole(session.role)} />;
  const visible = new Set<PartnerTab>(partnerTabsFor(session.role));
  const tab = (name: PartnerTab) => (visible.has(name) ? undefined : null);

  // The first screen listed is where the app opens and where Android Back
  // returns (backBehavior "initialRoute"), so this role's home tab goes first:
  // riders, staff and labs must never land on pharmacy Today.
  const home = initialPartnerTab(session.role);
  const screens = [...SCREENS].sort((a, b) => Number(b.name === home) - Number(a.name === home));

  return (
    <Tabs
      backBehavior="initialRoute"
      tabBar={(props) => <PillTabBar {...props} icons={ICONS} />}
      screenOptions={{ headerShown: false }}
    >
      {screens.map((s) => <Tabs.Screen key={s.name} name={s.name} options={{ title: s.title, href: tab(s.name) }} />)}
    </Tabs>
  );
}

const SCREENS: Array<{ name: PartnerTab; title: string }> = [
  { name: 'store', title: 'Today' },
  { name: 'vendor', title: 'Orders' },
  { name: 'stock', title: 'Stock' },
  { name: 'earnings', title: 'Money' },
  { name: 'staff', title: 'Visits' },
  { name: 'lab', title: 'Lab desk' },
  { name: 'rider', title: 'Deliveries' },
  { name: 'shop', title: 'My Shop' },
  { name: 'partner-ads', title: 'Ads' },
  { name: 'me', title: 'Account' }
];
