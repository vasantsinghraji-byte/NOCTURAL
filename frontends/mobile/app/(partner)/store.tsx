import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { AlarmClock, BellRing, ChevronRight, ClipboardList, EyeOff, IndianRupee, PackageMinus, PackagePlus, PackageX, Settings2, TriangleAlert, type LucideIcon } from 'lucide-react-native';
import type { StoreToday } from '@medrush/shared';
import { api } from '@/lib/api';
import { appAlert } from '@/lib/dialog';
import { fmtClock, inr, problem } from '@/lib/market';
import { Title } from '@/lib/marketUI';
import { success } from '@/lib/motion';
import { useTabBarSpace } from '@/lib/PillTabBar';
import { C, F, R, SERVICE_GRADIENTS, clay, ui } from '@/lib/theme';
import { BrandHeader } from '@/lib/BrandHeader';
import { EmbossTile } from '@/lib/Skeuo';

const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

/**
 * Pharmacy home: the shop's open switch, today's sales and orders, and the
 * things that need doing (new orders, low or expiring stock), each one tap away.
 */
export default function StoreToday() {
  const tabSpace = useTabBarSpace();
  const [data, setData] = useState<StoreToday | null>(null);
  const [error, setError] = useState('');
  const [switching, setSwitching] = useState(false);

  const load = useCallback(() => {
    api.vendorToday().then((r) => { setData(r.today); setError(''); }).catch((e) => setError(problem(e).message));
  }, []);
  useFocusEffect(useCallback(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]));

  const setOpen = (open: boolean) => {
    const apply = async () => {
      setSwitching(true);
      try {
        await api.vendorUpdateProfile({ isOpen: open });
        success();
        load();
      } catch (e) { appAlert('Couldn’t change it', problem(e).message); } finally { setSwitching(false); }
    };
    if (open) { apply(); return; }
    appAlert('Close the shop?', 'Customers won’t be able to order from you until you open again. Orders you already have stay.', [
      { text: 'Stay open', style: 'cancel' },
      { text: 'Close shop', style: 'destructive', onPress: apply }
    ]);
  };

  if (!data) {
    return (
      <View style={[ui.screen, { alignItems: 'center', justifyContent: 'center', padding: 24 }]}>
        {error ? <Text style={s.errorText} onPress={load}>{error}{'\n'}Tap to try again.</Text> : <ActivityIndicator color={C.brand} />}
      </View>
    );
  }

  const { shop, orders, sales, stock } = data;
  const paused = shop.pausedUntil && new Date(shop.pausedUntil) > new Date();
  const statusLine = paused
    ? `Paused by Nabz until ${fmtClock(shop.pausedUntil as string)}${shop.pauseReason ? `: ${shop.pauseReason}` : ''}`
    : !shop.isOpen ? 'Customers can’t order from you now'
      : shop.openNow ? 'Customers near you can order now' : 'Closed by your opening hours right now';
  const vsYesterday = sales.yesterday > 0 ? Math.round(((sales.today - sales.yesterday) / sales.yesterday) * 100) : null;

  const todo: Array<{ key: string; show: boolean; icon: LucideIcon; tone: 'red' | 'amber' | 'neutral'; title: string; text: string; go: () => void }> = [
    { key: 'new', show: orders.new > 0, icon: BellRing, tone: 'red', title: `${orders.new} new order${orders.new === 1 ? '' : 's'}`, text: 'Accept quickly or they move to another store', go: () => router.push('/vendor') },
    { key: 'pulled', show: stock.pulledBatches > 0, icon: TriangleAlert, tone: 'red', title: `${stock.pulledBatches} batch${stock.pulledBatches === 1 ? '' : 'es'} off sale`, text: 'Too close to expiry or recalled. Take them off the shelf', go: () => router.push({ pathname: '/stock', params: { filter: 'expiring' } }) },
    { key: 'out', show: stock.out > 0, icon: PackageX, tone: 'red', title: `${stock.out} out of stock`, text: 'Customers can’t order these until you restock', go: () => router.push({ pathname: '/stock', params: { filter: 'out' } }) },
    { key: 'low', show: stock.low > 0, icon: PackageMinus, tone: 'amber', title: `${stock.low} running low`, text: 'Reorder from your distributor soon', go: () => router.push({ pathname: '/stock', params: { filter: 'low' } }) },
    { key: 'exp', show: stock.expiringBatches > 0, icon: AlarmClock, tone: 'amber', title: `${stock.expiringBatches} batch${stock.expiringBatches === 1 ? '' : 'es'} expiring soon`, text: 'Sell these first or return them', go: () => router.push({ pathname: '/stock', params: { filter: 'expiring' } }) },
    { key: 'hidden', show: stock.hidden > 0, icon: EyeOff, tone: 'neutral', title: `${stock.hidden} hidden from customers`, text: 'Switched off by you', go: () => router.push({ pathname: '/stock', params: { filter: 'hidden' } }) }
  ];
  const shown = todo.filter((t) => t.show);

  return (
    <View style={ui.screen}>
      <ScrollView contentContainerStyle={{ paddingBottom: tabSpace }} refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={C.brand} />}>
        <BrandHeader style={s.head}>
          <Text style={s.hello}>{greet()},</Text>
          <Text style={s.name} numberOfLines={2}>{shop.name}</Text>
          <View style={[s.open, shop.isOpen && !paused && s.openOn]}>
            <View style={{ flex: 1 }}>
              <Text style={s.openTitle}>{paused ? 'Paused' : shop.isOpen ? 'Shop is open' : 'Shop is closed'}</Text>
              <Text style={s.openSub}>{statusLine}</Text>
            </View>
            {switching ? <ActivityIndicator color="#ffffff" /> : (
              <Switch value={shop.isOpen} onValueChange={setOpen} trackColor={{ true: C.glowA, false: 'rgba(255,255,255,0.35)' }} thumbColor="#ffffff"
                accessibilityLabel={shop.isOpen ? 'Shop open. Double tap to close' : 'Shop closed. Double tap to open'} />
            )}
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Tile icon={IndianRupee} label="Sales today" value={inr(sales.today)} sub={vsYesterday === null ? `${orders.deliveredToday} delivered` : `${vsYesterday >= 0 ? '+' : ''}${vsYesterday}% vs yesterday`} />
            <Tile icon={BellRing} label="New" value={String(orders.new)} sub="to accept" />
            <Tile icon={ClipboardList} label="In progress" value={String(orders.inProgress)} sub="packing / on way" />
          </View>
        </BrandHeader>

        <View style={{ padding: 16, gap: 12 }}>
          {error ? <Text style={s.errorText}>{error}</Text> : null}
          <Title size={20}>{shown.length ? 'Needs your attention' : 'All good'}</Title>
          {shown.length === 0 ? (
            <View style={s.card}><Text style={s.rowText}>No new orders and no stock problems. Nice work.</Text></View>
          ) : shown.map((t) => (
            <Pressable key={t.key} onPress={t.go} accessibilityRole="button" accessibilityLabel={`${t.title}. ${t.text}`} style={({ pressed }) => [s.row, pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] }]}>
              <View style={[s.rowIcon, t.tone === 'red' ? { backgroundColor: C.brandSoft } : t.tone === 'amber' ? { backgroundColor: C.amberSoft } : { backgroundColor: C.cardAlt }]}>
                <t.icon size={22} color={t.tone === 'red' ? C.brand : t.tone === 'amber' ? C.amber : C.inkSoft} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>{t.title}</Text>
                <Text style={s.rowText}>{t.text}</Text>
              </View>
              <ChevronRight size={20} color={C.muted} />
            </Pressable>
          ))}

          <Title size={20}>Quick actions</Title>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Action icon={PackagePlus} label="Receive stock" look="teal" onPress={() => router.push({ pathname: '/stock', params: { receive: '1' } })} />
            <Action icon={Settings2} label="Shop settings" look="sky" onPress={() => router.push('/store-settings')} />
          </View>
          <View style={s.card}>
            <Text style={s.rowText}>
              {stock.listed} products listed{data.acceptanceRate !== null ? ` · you accept ${data.acceptanceRate}% of orders` : ''}
              {shop.rating.count ? ` · rated ${shop.rating.average.toFixed(1)} by ${shop.rating.count}` : ''}
            </Text>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

function Tile({ icon: Icon, label, value, sub }: { icon: LucideIcon; label: string; value: string; sub: string }) {
  return (
    <View style={s.tile} accessible accessibilityLabel={`${label}: ${value}, ${sub}`}>
      <Icon size={16} color={C.onHeader} />
      <Text style={s.tileValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={s.tileLabel} numberOfLines={2}>{label} · {sub}</Text>
    </View>
  );
}

function Action({ icon: Icon, label, look, onPress }: { icon: LucideIcon; label: string; look: keyof typeof SERVICE_GRADIENTS; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.action, pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] }]}>
      <EmbossTile size={48} radius={16} gradient={SERVICE_GRADIENTS[look]}><Icon size={22} color="#ffffff" strokeWidth={2.2} /></EmbossTile>
      <Text style={s.actionText}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  head: { paddingHorizontal: 18, paddingBottom: 22, gap: 14 },
  hello: { color: C.onHeaderMuted, fontFamily: F.semi, fontSize: 15, marginTop: 4 },
  name: { color: C.onHeader, fontFamily: F.displayHeavy, fontSize: 30, lineHeight: 34, letterSpacing: -0.8, marginTop: -10 },
  open: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: R.lg, padding: 14, backgroundColor: 'rgba(0,0,0,0.16)', borderWidth: 1, borderColor: C.headerGlassBorder },
  openOn: { borderColor: C.glowA, backgroundColor: C.headerGlass },
  openTitle: { color: C.onHeader, fontFamily: F.display, fontSize: 18 },
  openSub: { color: C.onHeaderMuted, fontFamily: F.medium, fontSize: 13 },
  tile: { flex: 1, borderRadius: R.lg, padding: 12, gap: 3, backgroundColor: C.headerGlass, borderWidth: 1, borderColor: C.headerGlassBorder },
  tileValue: { color: C.onHeader, fontFamily: F.displayHeavy, fontSize: 24 },
  tileLabel: { color: C.onHeaderMuted, fontFamily: F.semi, fontSize: 11 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: R.lg, padding: 14, minHeight: 72, ...clay },
  rowIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: F.bold, fontSize: 16, color: C.ink },
  rowText: { fontFamily: F.medium, fontSize: 14, color: C.muted, lineHeight: 20 },
  card: { backgroundColor: C.card, borderRadius: R.lg, padding: 14, ...clay },
  action: { flex: 1, backgroundColor: C.card, borderRadius: R.lg, padding: 14, gap: 12, minHeight: 110, ...clay },
  actionText: { fontFamily: F.bold, fontSize: 15, color: C.ink },
  errorText: { color: C.roseInk, fontFamily: F.semi, fontSize: 14, textAlign: 'center' }
});
