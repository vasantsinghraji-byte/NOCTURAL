import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Dimensions, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { etaLong, etaShort } from '@/lib/eta';
import { isStaleVisit } from '@/lib/activeItems';
import { Text } from '@/lib/T';
import * as SecureStore from 'expo-secure-store';
import { useTabBarSpace } from '@/lib/PillTabBar';
import { router, useFocusEffect } from 'expo-router';
import {
  Activity, CalendarClock, ChevronDown, ChevronRight, Clock, Crown, FlaskConical, LayoutGrid, Map as MapIcon, MapPin as MapPinIcon, PackageCheck, Pill,
  RotateCcw, Search, ShieldCheck, Syringe, Truck, X, Zap, type LucideIcon
} from 'lucide-react-native';
import { connection, type CareBooking, type CareService, type HomeBanner, type HomeFeed, type PharmacyOrder, type PharmacyVendor, type StorefrontItem } from '@medrush/shared';
import { api, describeNetworkError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { useLiveLocation } from '@/lib/useLiveLocation';
import { DEMO_AREA_ENABLED } from '@/lib/variant';
import { DEMO_POINT, shortName } from '@/lib/care';
import { IconTile, serviceIcon } from '@/lib/icons';
import { inr as money } from '@/lib/market';
import { BottomSheet } from '@/lib/marketUI';
import { PressScale, Rise, Skeleton } from '@/lib/motion';
import { C, F, IS_DARK, OFFER_GRADIENTS, R, SERVICE_GRADIENTS, depth, ui, type ServiceGradient } from '@/lib/theme';
import { BrandHeader, Gradient, Scrim } from '@/lib/BrandHeader';
import { MedicineArt, photoUrl } from '@/lib/MedicineArt';
import { EmbossTile } from '@/lib/Skeuo';
import { appAlert } from '@/lib/dialog';
import { UpdatesFeed } from '@/lib/updatesFeed';
import { EasyHome } from '@/lib/EasyHome';
import { useEasyMode } from '@/lib/easyMode';

type Mode = 'ASAP' | 'SCHEDULED';
const DEMO_AREA_KEY = 'nabz.demoArea';
// Services shown on Home before "See all" (two rows of four).
const GRID_MAX = 8;
// Rotating hints in the Home search box (English; Hindi keeps its own placeholder).
const SEARCH_HINTS = ['Search “injection at home”', 'Search “Dolo 650”', 'Search “wound dressing”', 'Search “physiotherapy”', 'Search “BP check”'];
const ACTIVE = ['REQUESTED', 'ASSIGNED', 'CONFIRMED', 'EN_ROUTE', 'IN_PROGRESS'];
const BANNER_LOOK: Record<HomeBanner['kind'], { icon: LucideIcon; tone: keyof typeof OFFER_GRADIENTS }> = {
  PLUS: { icon: Crown, tone: 'plus' },
  SUPPLIES: { icon: PackageCheck, tone: 'brand' },
  PHARMACY: { icon: Truck, tone: 'mint' },
  TRUST: { icon: ShieldCheck, tone: 'coral' }
};
const STATUS_LINE: Record<string, string> = {
  REQUESTED: 'Finding a professional',
  ASSIGNED: 'Professional assigned',
  CONFIRMED: 'Confirmed',
  EN_ROUTE: 'On the way',
  IN_PROGRESS: 'Visit in progress'
};

/**
 * Home (Zomato / Blinkit style): address and search up top, a one-line "who's
 * online" with the map a tap away, every nursing service in a grid, then the
 * rest of Nabz as big tiles. Easy mode swaps in the simpler EasyHome.
 */
export default function HomeTab() {
  const { easy } = useEasyMode();
  return easy ? <EasyHome /> : <BookHome />;
}

function BookHome() {
  const { suggest: easySuggest, setEasy, dismissSuggestion } = useEasyMode();
  const tabSpace = useTabBarSpace();
  const { session } = useAuth();
  const { t, lang } = useT();
  const [hint, setHint] = useState(0);
  useEffect(() => { const tm = setInterval(() => setHint((h) => (h + 1) % SEARCH_HINTS.length), 2800); return () => clearInterval(tm); }, []);
  const live = useLiveLocation(DEMO_POINT, 'C-Scheme, Jaipur (demo)');
  // Testers outside the launch city can switch to the Jaipur demo area (remembered).
  const [demoArea, setDemoArea] = useState(false);
  useEffect(() => { if (DEMO_AREA_ENABLED) SecureStore.getItemAsync(DEMO_AREA_KEY).then((v) => setDemoArea(v === '1')).catch(() => undefined); }, []);
  const point = demoArea ? DEMO_POINT : live.point;
  const area = demoArea ? 'C-Scheme, Jaipur (demo area)' : live.area;
  const source = demoArea ? 'recent' : live.source;
  // Back to the real location (the way out of the demo area, always on screen while in it).
  function exitDemo() {
    setDemoArea(false);
    SecureStore.deleteItemAsync(DEMO_AREA_KEY).catch(() => undefined);
  }
  function chooseArea() {
    if (!DEMO_AREA_ENABLED) return;
    appAlert('Where should we send care?', 'Nabz is live in Jaipur. Outside Jaipur you can try the app in the Jaipur demo area.', [
      { text: 'My live location', onPress: exitDemo },
      { text: 'Jaipur demo area', onPress: () => { setDemoArea(true); SecureStore.setItemAsync(DEMO_AREA_KEY, '1').catch(() => undefined); } },
      { text: 'Cancel', style: 'cancel' }
    ]);
  }
  const [stores, setStores] = useState<PharmacyVendor[]>([]);
  const [storesChecked, setStoresChecked] = useState(false);
  const [nearby, setNearby] = useState<{ count: number; nearestKm: number | null }>({ count: 0, nearestKm: null });
  const storesLoadedFor = useRef<string | null>(null);
  const [services, setServices] = useState<CareService[] | null>(null);
  const [feed, setFeed] = useState<HomeFeed | null>(null);
  const [visits, setVisits] = useState<CareBooking[]>([]);
  const [picked, setPicked] = useState<CareService | null>(null);
  const [allOpen, setAllOpen] = useState(false);
  const [query, setQuery] = useState('');
  // Search suggestions open in a dropdown under the box (measured on screen).
  const [searchOpen, setSearchOpen] = useState(false);
  const [dropTop, setDropTop] = useState(0);
  const searchRef = useRef<ComponentRef<typeof View>>(null);
  const measureSearch = () => searchRef.current?.measureInWindow((_x, y, _w, h) => setDropTop(y + h + 6));
  const closeSearch = () => { setSearchOpen(false); Keyboard.dismiss(); };
  const [error, setError] = useState<string | null>(null);
  const [orders, setOrders] = useState<PharmacyOrder[]>([]);
  // "Top deals near you": the nearest pharmacy's in-stock, no-prescription medicines, biggest discount first.
  const [deals, setDeals] = useState<{ store: string; storeName: string; items: StorefrontItem[] } | null>(null);

  // Reload when the connection comes back, so starting offline does not leave
  // Home empty with a stale "Can't reach Nabz" until the app restarts.
  const [reload, setReload] = useState(0);
  useEffect(() => connection.onReconnect(() => { storesLoadedFor.current = null; setReload((n) => n + 1); }), []);

  useEffect(() => {
    api.listCareServices().then((r) => { setServices(r.services); setError(null); }).catch((e) => { setServices((cur) => cur ?? []); setError(describeNetworkError(e)); });
    api.getHomeFeed().then(setFeed).catch(() => undefined);
  }, [reload]);

  // Upcoming visit + "book again" (refresh whenever Home comes into focus).
  useFocusEffect(useCallback(() => {
    if (session?.kind !== 'patient') { setVisits([]); return; }
    api.getMyCareBookings().then((r) => setVisits(r.data || r.bookings || [])).catch(() => undefined);
    api.getMyOrders({ status: 'DELIVERED', limit: 5 }).then((r) => setOrders(r.orders || [])).catch(() => undefined);
  }, [session?.kind, reload]));

  // Stores near me (reload only after moving ~1 km) + staff online (every 20 s).
  useEffect(() => {
    if (!point) return undefined;
    const key = `${point.lat.toFixed(2)},${point.lng.toFixed(2)}`;
    if (storesLoadedFor.current !== key) {
      storesLoadedFor.current = key;
      api.getNearbyVendors({ ...point, radiusKm: 10 }).then((r) => { setStores(r.vendors); setStoresChecked(true); }).catch(() => undefined);
    }
    const loadStaff = () => api.getNearbyStaff({ ...point, radiusKm: 10 }).then((r) => setNearby({ count: r.count, nearestKm: r.nearestKm })).catch(() => undefined);
    loadStaff();
    const tm = setInterval(loadStaff, 20_000);
    return () => clearInterval(tm);
  }, [point, reload]);

  const nearestStore = stores[0]?._id;
  useEffect(() => {
    if (!nearestStore) { setDeals(null); return; }
    api.getVendorStorefront(nearestStore).then((r) => setDeals({
      store: nearestStore,
      storeName: r.vendor?.name || 'a pharmacy near you',
      items: r.items.filter((it) => it.inStock && !it.medicine.requiresPrescription).sort((a, b) => b.discountPercentage - a.discountPercentage).slice(0, 10)
    })).catch(() => undefined);
  }, [nearestStore, reload]);

  const nursing = useMemo(() => (services || []).filter((s) => s.category !== 'PACKAGE'), [services]);
  const packages = useMemo(() => (services || []).filter((s) => s.category === 'PACKAGE'), [services]);
  const q = query.trim().toLowerCase();
  // Suggestions: every service (packages too) whose name or description matches.
  const suggestions = useMemo(() => (q ? (services || []).filter((s) => `${s.displayName} ${s.name} ${s.shortDescription || ''}`.toLowerCase().includes(q)).slice(0, 6) : []), [q, services]);
  const wantsMedicine = q.length > 1 && !suggestions.length;
  // Two rows of four: seven services + "See all" when there are more.
  const hasMore = nursing.length > GRID_MAX;
  const gridItems = hasMore ? nursing.slice(0, GRID_MAX - 1) : nursing;
  const upcoming = visits.find((v) => ACTIVE.includes(v.status) && !isStaleVisit(v));
  // Medicines bought before (no prescription items: those need a fresh upload).
  const buyAgain = useMemo(() => {
    const seen = new Set<string>();
    const out: { medicine: string; name: string; pack?: string; form?: string; price: number; mrp?: number; store: string }[] = [];
    for (const o of orders) {
      const store = typeof o.vendor === 'string' ? o.vendor : o.vendor?._id;
      for (const it of o.items || []) {
        if (!store || it.requiresPrescription || seen.has(String(it.medicine))) continue;
        seen.add(String(it.medicine));
        out.push({ medicine: String(it.medicine), name: it.name, pack: it.packSize, form: it.form, price: it.unitPrice, mrp: it.mrp, store: String(store) });
      }
    }
    return out.slice(0, 8);
  }, [orders]);
  // Delivery promise from the nearest store that can deliver here.
  const etaMinutes = useMemo(() => {
    const e = stores[0]?.eta;
    return e ? Math.max(e.assignmentMinutes, e.prepMinutes) + e.lastMileMinutes : null;
  }, [stores]);
  const again = useMemo(() => {
    const seen = new Set<string>();
    return visits.filter((v) => v.status === 'COMPLETED' && !seen.has(v.serviceType) && seen.add(v.serviceType))
      .map((v) => nursing.find((s) => s.serviceType === v.serviceType)).filter(Boolean).slice(0, 3) as CareService[];
  }, [visits, nursing]);

  function book(s: CareService, m: Mode) {
    if (!point) return;
    setPicked(null);
    setAllOpen(false);
    router.push({ pathname: '/book', params: { serviceType: s.serviceType, lat: String(point.lat), lng: String(point.lng), area, mode: s.category === 'PACKAGE' ? 'SCHEDULED' : m } });
  }
  // Packages are always planned ahead; single services ask "now or later?" first.
  const pick = (s: CareService) => { setAllOpen(false); if (s.category === 'PACKAGE') book(s, 'SCHEDULED'); else setPicked(s); };
  const openMap = () => { if (point) router.push({ pathname: '/map', params: { lat: String(point.lat), lng: String(point.lng), area } }); };

  function onBanner(b: HomeBanner) {
    if (b.action === 'plus') router.push('/account');
    else if (b.action === 'pharmacy') router.push('/pharmacy');
    else if (b.action === 'book' && nursing[0]) pick(nursing[0]);
  }

  const first = session?.name?.split(' ')[0];
  // Large text: the three service cards stack instead of squeezing their labels.
  const stackTiles = useWindowDimensions().fontScale >= 1.3;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: tabSpace }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => { if (searchOpen) closeSearch(); }}>
        {/* Brand header: where, search and who's online, on the logo gradient */}
        <BrandHeader bleed={18} style={{ paddingHorizontal: 18 }}>
        <View style={styles.header}>
          <Pressable onPress={chooseArea} style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={`Delivery to ${area}. Change location`}>
            <View style={styles.etaLabelRow}>
              <Clock size={13} color={C.onHeaderMuted} />
              <Text style={styles.etaLabel}>{first ? `HI ${first.toUpperCase()} · ` : ''}{etaLong(etaMinutes) ? 'DELIVERY IN' : 'DELIVERY'}</Text>
            </View>
            <Text style={styles.eta} numberOfLines={1}>{etaLong(etaMinutes) || 'Not in your area yet'}<Text style={{ color: C.coral }}>.</Text></Text>
            <View style={styles.whereRow}>
              <MapPinIcon size={15} color={C.onHeader} />
              <Text style={styles.whereText} numberOfLines={1}>{source === 'live' ? 'Here · ' : ''}{area}</Text>
              {DEMO_AREA_ENABLED ? <ChevronDown size={16} color={C.onHeader} /> : null}
              {demoArea ? <View style={styles.demoPill}><Text style={styles.demoPillText}>DEMO</Text></View> : null}
              {demoArea ? (
                <Pressable onPress={exitDemo} hitSlop={10} style={styles.exitDemo} accessibilityRole="button" accessibilityLabel="Exit demo area and use my location">
                  <X size={12} color={C.onHeader} /><Text style={styles.exitDemoText}>Exit demo</Text>
                </Pressable>
              ) : null}
            </View>
          </Pressable>
          <PressScale onPress={openMap} style={styles.mapBtn} accessibilityRole="button" accessibilityLabel="See professionals, clinics and pharmacies on the map">
            <MapIcon size={22} color={C.onHeader} />
          </PressScale>
        </View>

        <View ref={searchRef} style={styles.searchBox} onLayout={measureSearch}>
          <Search size={18} color={C.muted} />
          <TextInput value={query} onChangeText={(v) => { setQuery(v); setSearchOpen(true); measureSearch(); }} onFocus={() => { measureSearch(); setSearchOpen(true); }}
            placeholder={lang === 'en' ? SEARCH_HINTS[hint] : t('home.search')} placeholderTextColor={C.muted} style={styles.searchInput} accessibilityLabel="Search services" returnKeyType="search"
            onSubmitEditing={() => { if (suggestions[0]) { closeSearch(); setQuery(''); pick(suggestions[0]); } }} />
          {query ? <Pressable hitSlop={10} onPress={() => { setQuery(''); closeSearch(); }} accessibilityRole="button" accessibilityLabel="Clear search"><X size={16} color={C.muted} /></Pressable> : null}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 14, marginHorizontal: -18 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 18 }}>
          {[
            { label: 'All', on: true, go: () => undefined },
            { label: 'Medicines', go: () => router.push('/pharmacy') },
            { label: 'Lab tests', go: () => router.push('/labs') },
            { label: 'Nurse', go: () => setAllOpen(true) },
            { label: 'Physio', go: () => router.push('/care') }
          ].map((c) => (
            <Pressable key={c.label} onPress={c.go} accessibilityRole="button" accessibilityState={{ selected: !!c.on }} style={[styles.chip, c.on && styles.chipOn]}>
              <Text style={[styles.chipText, c.on && styles.chipTextOn]}>{c.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        </BrandHeader>

        {easySuggest && (
          <Rise delay={40}>
            <View style={styles.easyOffer}>
              <Text style={ui.h3}>Prefer bigger buttons and fewer choices?</Text>
              <Text style={ui.muted}>Easy mode shows a simple home with large text. You can switch back any time in Account.</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                <PressScale style={[ui.btn, { flex: 1, paddingVertical: 12 }]} onPress={() => setEasy(true)}><Text style={ui.btnText}>Turn On Easy Mode</Text></PressScale>
                <PressScale style={[ui.btnOutline, { paddingHorizontal: 18, paddingVertical: 12 }]} onPress={dismissSuggestion}><Text style={ui.btnOutlineText}>No Thanks</Text></PressScale>
              </View>
            </View>
          </Rise>
        )}

        {upcoming && (
          <Rise delay={60}>
            <PressScale style={styles.upcoming} onPress={() => router.push({ pathname: '/track', params: { id: upcoming._id } })}>
              <IconTile icon={serviceIcon(upcoming.serviceType)} bg={C.card} color={C.brand} size={46} />
              <View style={{ flex: 1 }}>
                <Text style={styles.upLabel}>{t('home.upcoming').toUpperCase()} · {STATUS_LINE[upcoming.status] || upcoming.status}</Text>
                <Text style={styles.upTitle}>{upcoming.serviceType.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</Text>
                {typeof upcoming.serviceProvider === 'object' && upcoming.serviceProvider?.name ? <Text style={styles.upSub}>{upcoming.serviceProvider.name} is coming</Text> : null}
                <Text style={styles.upSub}>{upcoming.dispatch?.mode === 'ASAP' ? 'Now' : `${String(upcoming.scheduledDate).slice(0, 10)} · ${upcoming.scheduledTime}`}</Text>
              </View>
              <View style={styles.upBtn}><Text style={styles.upBtnText}>{t('home.track')}</Text></View>
            </PressScale>
          </Rise>
        )}

        {error && <Text style={[ui.error, { marginTop: 12 }]}>{error}</Text>}

        {!demoArea && live.source !== 'fallback' && storesChecked && stores.length === 0 && (
          <PressScale style={styles.outside} onPress={chooseArea} disabled={!DEMO_AREA_ENABLED}>
            <MapPinIcon size={20} color={C.amber} />
            <View style={{ flex: 1 }}>
              <Text style={ui.h3}>Nabz isn’t in your area yet</Text>
              <Text style={ui.muted}>{DEMO_AREA_ENABLED ? 'We’re live in Jaipur. Tap to try the app in the Jaipur demo area.' : 'We’re live in Jaipur and coming to more cities soon.'}</Text>
            </View>
          </PressScale>
        )}

        <Text style={[styles.sectionTitle, { marginTop: 22, marginBottom: 12 }]}>What do you need?</Text>
        <View style={styles.bento}>
          <BentoTile big icon={Pill} label="Pharmacy" sub="Medicines from licensed stores near you" badge={etaShort(etaMinutes)} look="brand" onPress={() => router.push('/pharmacy')} />
          <View style={[styles.bentoRow, stackTiles && { flexDirection: 'column' }]}>
            <BentoTile icon={FlaskConical} label="Lab tests" look="teal" stack={stackTiles} onPress={() => router.push('/labs')} />
            <BentoTile icon={Syringe} label="Nurse at home" look="sunset" stack={stackTiles} badge={nearby.count ? `${nearby.count} online` : undefined} onPress={() => setAllOpen(true)} />
            <BentoTile icon={Activity} label="Physio & care" look="violet" stack={stackTiles} onPress={() => router.push('/care')} />
          </View>
        </View>

        {/* Offers, right under the service tiles (server sends only offers that are actually live) */}
        {feed?.banners?.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={292} decelerationRate="fast" style={{ marginHorizontal: -18 }} contentContainerStyle={{ gap: 12, paddingTop: 20, paddingHorizontal: 18 }}>
            {feed.banners.map((b) => {
              const look = BANNER_LOOK[b.kind] || BANNER_LOOK.TRUST;
              const g = OFFER_GRADIENTS[look.tone];
              return (
                <PressScale key={b.id} style={styles.banner} onPress={() => onBanner(b)} accessibilityRole="button" accessibilityLabel={`${b.title}. ${b.subtitle}. ${b.cta}`}>
                  <Gradient from={g.from} to={g.to} radius={R.xl} />
                  {/* Big faint icon as artwork, bottom right */}
                  <View style={styles.bannerArt} pointerEvents="none"><look.icon size={96} color="#ffffff" strokeWidth={1.4} /></View>
                  <View style={styles.bannerIcon}><look.icon size={18} color={g.accent} /></View>
                  <Text style={styles.bannerTitle}>{b.title}</Text>
                  <Text style={styles.bannerSub} numberOfLines={2}>{b.subtitle}</Text>
                  <View style={styles.bannerCta}>
                    <Text style={styles.bannerCtaText}>{b.cta}</Text>
                    <ChevronRight size={14} color={C.ink} />
                  </View>
                </PressScale>
              );
            })}
          </ScrollView>
        ) : null}

        {deals && deals.items.length > 0 && (
          <>
            <View style={styles.sectionRow}>
              <View style={{ flexShrink: 1 }}>
                <Text style={styles.sectionTitle}>Top deals near you</Text>
                <Text style={ui.muted} numberOfLines={1}>From {deals.storeName.split(' · ')[0]}</Text>
              </View>
              <Pressable onPress={() => router.push({ pathname: '/pharmacy', params: { store: deals.store } })} hitSlop={10} accessibilityRole="button"><Text style={styles.sectionLink}>See all</Text></Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -18 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 18, paddingVertical: 6 }}>
              {deals.items.map((it) => (
                <ProdCard key={it.inventoryId} name={it.medicine.name} form={it.medicine.form} pack={it.medicine.packSize} image={photoUrl(it.medicine.images)}
                  price={it.sellingPrice} mrp={it.mrp} onAdd={() => router.push({ pathname: '/pharmacy', params: { store: deals.store, add: it.medicine._id } })} />
              ))}
            </ScrollView>
          </>
        )}

        {buyAgain.length > 0 && (
          <>
            <View style={styles.sectionRow}>
              <Text style={styles.sectionTitle}>Buy again</Text>
              <Pressable onPress={() => router.push('/pharmacy')} hitSlop={10} accessibilityRole="button"><Text style={styles.sectionLink}>See all</Text></Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -18 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 18, paddingVertical: 6 }}>
              {buyAgain.map((m) => (
                <ProdCard key={m.medicine} name={m.name} form={m.form} pack={m.pack} price={m.price} mrp={m.mrp}
                  onAdd={() => router.push({ pathname: '/pharmacy', params: { store: m.store, add: m.medicine } })} />
              ))}
            </ScrollView>
          </>
        )}

        {/* Home nursing: everything visible at once, two rows of four */}
        <View style={styles.sectionRow}>
          <Text style={styles.sectionTitle} numberOfLines={1}>Nurse at home</Text>
          {nursing.length > 0 ? <Pressable onPress={() => setAllOpen(true)} hitSlop={10} accessibilityRole="button"><Text style={styles.sectionLink}>See all</Text></Pressable> : null}
        </View>
        {services === null ? (
          <View style={styles.grid}>
            {Array.from({ length: GRID_MAX }).map((_, i) => <View key={i} style={styles.cell}><Skeleton width={64} height={64} radius={16} /><Skeleton width={54} height={10} radius={5} /></View>)}
          </View>
        ) : (
          <View style={styles.grid}>
            {gridItems.map((s) => <ServiceTile key={s.serviceType} service={s} onPress={() => pick(s)} />)}
            {hasMore ? (
              <Pressable onPress={() => setAllOpen(true)} style={styles.cell} accessibilityRole="button" accessibilityLabel={`See all ${nursing.length} services`}>
                <EmbossTile size={66} radius={20}><LayoutGrid size={26} color={C.inkSoft} /></EmbossTile>
                <Text style={styles.tileText}>See all</Text>
              </Pressable>
            ) : null}
          </View>
        )}

        {session?.kind === 'patient' && <UpdatesFeed audience="customer" />}

        {again.length > 0 && (
          <>
            <Text style={[styles.sectionTitle, { marginTop: 22, marginBottom: 10 }]}>{t('home.bookAgain')}</Text>
            <View style={{ gap: 8 }}>
              {again.map((s) => (
                <PressScale key={s.serviceType} style={styles.row} onPress={() => pick(s)}>
                  <IconTile icon={serviceIcon(s.serviceType)} size={40} />
                  <Text style={[ui.h3, { flex: 1 }]}>{s.displayName || s.name}</Text>
                  <RotateCcw size={16} color={C.muted} />
                </PressScale>
              ))}
            </View>
          </>
        )}
        <View style={{ height: 16 }} />
      </ScrollView>

      {/* Search dropdown: over the page, closes on a tap outside or a choice */}
      {searchOpen && q ? (
        <>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeSearch} accessibilityLabel="Close search" />
          <View style={[styles.dropdown, { top: dropTop }]} accessibilityRole="menu">
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 320 }}>
              {suggestions.map((s) => (
                <Pressable key={s.serviceType} style={({ pressed }) => [styles.dropRow, pressed && { backgroundColor: C.brandSoft }]} accessibilityRole="menuitem"
                  onPress={() => { closeSearch(); setQuery(''); pick(s); }}>
                  <IconTile icon={serviceIcon(s.serviceType)} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.dropTitle} numberOfLines={2}>{s.displayName || s.name}</Text>
                    {s.shortDescription ? <Text style={ui.muted} numberOfLines={1}>{s.shortDescription}</Text> : null}
                  </View>
                  {s.pricingPreview ? <Text style={styles.dropPrice}>{money(s.pricingPreview.regular.totalAmount)}</Text> : null}
                </Pressable>
              ))}
              {!suggestions.length ? <Text style={[ui.muted, { padding: 14 }]}>No service matches “{query.trim()}”.</Text> : null}
              <Pressable style={({ pressed }) => [styles.dropRow, styles.dropLink, pressed && { backgroundColor: C.brandSoft }]} accessibilityRole="menuitem"
                onPress={() => { closeSearch(); router.push('/pharmacy'); }}>
                <IconTile icon={Pill} size={36} />
                <Text style={[styles.dropTitle, { flex: 1 }]}>{wantsMedicine ? 'Search medicines in Pharmacy' : 'Medicines'}</Text>
                <ChevronRight size={16} color={C.muted} />
              </Pressable>
              <Pressable style={({ pressed }) => [styles.dropRow, pressed && { backgroundColor: C.brandSoft }]} accessibilityRole="menuitem"
                onPress={() => { closeSearch(); router.push('/labs'); }}>
                <IconTile icon={FlaskConical} size={36} />
                <Text style={[styles.dropTitle, { flex: 1 }]}>Lab tests</Text>
                <ChevronRight size={16} color={C.muted} />
              </Pressable>
            </ScrollView>
          </View>
        </>
      ) : null}

      {/* Step 1 of booking: now or later? */}
      <BottomSheet visible={!!picked} onClose={() => setPicked(null)} title={picked ? (picked.displayName || picked.name) : ''}>
        {picked ? (
          <View style={{ gap: 10 }}>
            <Text style={ui.muted}>
              {picked.serviceDetails?.duration ? `${picked.serviceDetails.duration} min · ` : ''}
              {money(picked.pricingPreview?.regular.totalAmount ?? picked.pricing.basePrice)} incl. fee & GST
            </Text>
            <WhenOption icon={Zap} title={t('home.bookNow')} disabled={!nearby.count}
              sub={nearby.count ? `Nearest professional${nearby.nearestKm !== null ? ` is ${nearby.nearestKm} km away` : ' is online'}` : 'No one is online nearby right now'}
              onPress={() => book(picked, 'ASAP')} />
            <WhenOption icon={CalendarClock} title="Pick a time" sub="Choose a day and time that suits you" onPress={() => book(picked, 'SCHEDULED')} />
          </View>
        ) : null}
      </BottomSheet>

      {/* Every service, grouped */}
      <BottomSheet visible={allOpen} onClose={() => setAllOpen(false)} title="All services">
        <ScrollView style={{ maxHeight: Dimensions.get('window').height * 0.62 }} contentContainerStyle={{ gap: 6 }}>
          <Text style={styles.sheetGroup}>Nurse at home</Text>
          <View style={styles.grid}>{nursing.map((s) => <ServiceTile key={s.serviceType} service={s} onPress={() => pick(s)} />)}</View>
          {packages.length ? (
            <>
              <Text style={styles.sheetGroup}>{t('home.packages')}</Text>
              <View style={styles.grid}>{packages.map((s) => <ServiceTile key={s.serviceType} service={s} onPress={() => pick(s)} />)}</View>
            </>
          ) : null}
        </ScrollView>
      </BottomSheet>
    </View>
  );
}

function ServiceTile({ service, onPress }: { service: CareService; onPress: () => void }) {
  const Icon = serviceIcon(service.serviceType);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.cell, pressed && { opacity: 0.8, transform: [{ scale: 0.97 }] }]} accessibilityRole="button" accessibilityLabel={service.displayName || service.name}>
      <EmbossTile size={66} radius={20}><Icon size={28} color={C.brand} strokeWidth={1.9} /></EmbossTile>
      {/* Room for big text: three lines, scaling capped so four tiles still fit a row. */}
      <Text style={styles.tileText} numberOfLines={3} maxFontSizeMultiplier={1.5}>{shortName(service)}</Text>
    </Pressable>
  );
}

/** The four big "What do you need?" tiles: embossed icon, label, optional badge. */
/** A medicine card for the Home rails: photo or drawn pack, discount, price and ADD. */
function ProdCard({ name, form, pack, image, price, mrp, onAdd }: { name: string; form?: string; pack?: string; image?: string; price: number; mrp?: number; onAdd: () => void }) {
  const off = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
  return (
    <View style={styles.prod}>
      <View style={styles.prodImg}>
        <MedicineArt name={name} form={form} image={image} height={84} style={StyleSheet.absoluteFill} />
        {off >= 5 ? <Text style={styles.prodOff}>{off}% OFF</Text> : null}
      </View>
      <Text style={styles.prodName} numberOfLines={2}>{name}</Text>
      {pack ? <Text style={styles.prodPack} numberOfLines={1}>{pack}</Text> : null}
      <View style={styles.prodRow}>
        <View>
          <Text style={styles.prodPrice}>{money(price)}</Text>
          {off >= 5 ? <Text style={styles.prodMrp}>{money(mrp as number)}</Text> : null}
        </View>
        <Pressable onPress={onAdd} accessibilityRole="button" accessibilityLabel={`Add ${name}`}
          style={({ pressed }) => [styles.addBtn, pressed && { transform: [{ scale: 0.95 }] }]}>
          <Text style={styles.addText}>ADD</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * A service card in the Home bento grid: a vivid gradient with a glass icon
 * chip, a big faint icon as artwork and a white label on a soft scrim. `big`
 * is the wide Pharmacy card; `stack` lays the small ones out full width.
 */
function BentoTile({ icon: Icon, label, sub, badge, look, big, stack, onPress }: {
  icon: LucideIcon; label: string; sub?: string; badge?: string; look: ServiceGradient; big?: boolean; stack?: boolean; onPress: () => void;
}) {
  const g = SERVICE_GRADIENTS[look];
  const glow = IS_DARK ? '0 12px 24px -12px rgba(0,0,0,0.8)' : `0 16px 28px -14px ${g.to}`;
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={[label, sub, badge].filter(Boolean).join(', ')}
      style={[styles.bentoTile, big ? styles.bentoBig : stack ? styles.bentoStacked : styles.bentoSmall, { boxShadow: glow }]}>
      <Gradient from={g.from} to={g.to} radius={R.xl} />
      <Scrim radius={R.xl} />
      <View style={styles.bentoArt} pointerEvents="none"><Icon size={big ? 128 : 88} color="#ffffff" strokeWidth={1.2} /></View>
      <View style={[styles.bentoIcon, big && styles.bentoIconBig]}><Icon size={big ? 26 : 22} color="#ffffff" strokeWidth={2.2} /></View>
      {badge ? <View style={styles.bentoBadge}><Text style={styles.bentoBadgeText}>{badge}</Text></View> : null}
      <View style={{ marginTop: 'auto' }}>
        <Text style={[styles.bentoLabel, big && styles.bentoLabelBig]} maxFontSizeMultiplier={1.5}>{label}</Text>
        {sub ? <Text style={styles.bentoSub} maxFontSizeMultiplier={1.5}>{sub}</Text> : null}
      </View>
    </PressScale>
  );
}

function WhenOption({ icon: Icon, title, sub, onPress, disabled }: { icon: LucideIcon; title: string; sub: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled }} accessibilityLabel={`${title}. ${sub}`}
      style={({ pressed }) => [styles.when, disabled && { opacity: 0.5 }, pressed && { transform: [{ scale: 0.99 }], borderColor: C.brand }]}>
      <View style={styles.whenIcon}><Icon size={22} color={C.brand} /></View>
      <View style={{ flex: 1 }}>
        <Text style={ui.h3}>{title}</Text>
        <Text style={ui.muted}>{sub}</Text>
      </View>
      <ChevronRight size={20} color={C.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mapBtn: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.headerGlass, borderWidth: 1, borderColor: C.headerGlassBorder, alignItems: 'center', justifyContent: 'center' },
  etaLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  etaLabel: { fontFamily: F.bold, fontSize: 11.5, letterSpacing: 1, color: C.onHeaderMuted },
  eta: { fontFamily: F.displayHeavy, fontSize: 36, lineHeight: 40, letterSpacing: -1, color: C.onHeader, marginTop: 2 },
  whereRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  whereText: { flexShrink: 1, fontFamily: F.semi, fontSize: 14, color: C.onHeader },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: C.headerGlass, borderWidth: 1, borderColor: C.headerGlassBorder },
  chipOn: { backgroundColor: '#ffffff', borderColor: '#ffffff', boxShadow: '0 6px 12px -6px rgba(0,0,0,0.35)' },
  chipText: { fontFamily: F.bold, fontSize: 13, color: C.onHeader },
  chipTextOn: { color: C.brand },
  bento: { gap: 12 },
  bentoRow: { flexDirection: 'row', gap: 12 },
  bentoTile: { borderRadius: R.xl, padding: 14, gap: 10, overflow: 'hidden', backgroundColor: C.brand },
  bentoBig: { minHeight: 136, paddingRight: 22 },
  bentoSmall: { flex: 1, minHeight: 142 },
  bentoStacked: { minHeight: 96 },
  bentoArt: { position: 'absolute', right: -20, bottom: -24, opacity: 0.2, transform: [{ rotate: '-14deg' }] },
  bentoIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.22)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.38)' },
  bentoIconBig: { width: 52, height: 52, borderRadius: 18 },
  bentoBadge: { position: 'absolute', top: 12, right: 12, backgroundColor: C.coral, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  bentoBadgeText: { fontFamily: F.heavy, fontSize: 11, letterSpacing: 0.4, color: C.wine2 },
  bentoLabel: { fontFamily: F.display, fontSize: 16, lineHeight: 20, color: '#ffffff', letterSpacing: -0.2 },
  bentoLabelBig: { fontSize: 25, lineHeight: 29, letterSpacing: -0.6 },
  bentoSub: { fontFamily: F.medium, fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.94)', marginTop: 3, maxWidth: '78%' },
  prod: { width: 132, backgroundColor: C.card, borderRadius: R.lg, padding: 8, ...depth.card },
  prodImg: { height: 84, borderRadius: R.md, overflow: 'hidden' },
  prodOff: { position: 'absolute', top: 6, left: 6, backgroundColor: C.mint, color: '#ffffff', fontFamily: F.heavy, fontSize: 10, paddingHorizontal: 7, paddingVertical: 2, borderRadius: R.full, overflow: 'hidden' },
  prodName: { fontFamily: F.bold, fontSize: 13, lineHeight: 17, color: C.ink, marginTop: 8, minHeight: 34 },
  prodPack: { fontFamily: F.medium, fontSize: 11.5, color: C.muted, marginTop: 2 },
  prodRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 8 },
  prodPrice: { fontFamily: F.display, fontSize: 16, color: C.ink },
  prodMrp: { fontFamily: F.medium, fontSize: 11, color: C.muted, textDecorationLine: 'line-through' },
  addBtn: { borderWidth: 1.5, borderColor: C.brand, backgroundColor: C.brandSoft, borderRadius: R.full, minHeight: 36, minWidth: 64, alignItems: 'center', justifyContent: 'center' },
  addText: { fontFamily: F.heavy, fontSize: 13, letterSpacing: 0.8, color: C.brandSoftInk },
  demoPill: { backgroundColor: C.amberSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  demoPillText: { color: C.amber, fontFamily: F.heavy, fontSize: 10, letterSpacing: 1 },
  exitDemo: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 6, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: C.headerGlass, borderWidth: 1, borderColor: C.headerGlassBorder },
  exitDemoText: { color: C.onHeader, fontFamily: F.bold, fontSize: 11 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderRadius: 999, paddingHorizontal: 18, marginTop: 16, minHeight: 54, ...depth.raised },
  searchInput: { flex: 1, paddingVertical: 12, fontFamily: F.medium, fontSize: 15, color: C.ink },
  dropdown: { position: 'absolute', left: 18, right: 18, backgroundColor: C.card, borderRadius: 16, paddingVertical: 6, overflow: 'hidden', ...depth.raised },
  dropRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 9 },
  dropLink: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border, marginTop: 4 },
  dropTitle: { fontFamily: F.bold, fontSize: 15, color: C.ink },
  dropPrice: { fontFamily: F.bold, fontSize: 13, color: C.brand },
  easyOffer: { backgroundColor: C.card, borderRadius: 16, padding: 16, gap: 4, marginTop: 14, borderWidth: 1.5, borderColor: C.brandSoft },
  outside: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.amberSoft, borderRadius: 16, padding: 14, marginTop: 14 },
  upcoming: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.night, borderRadius: R.lg, padding: 14, marginTop: 14, borderWidth: 1, borderColor: C.nightAlt },
  upLabel: { color: C.gold, fontFamily: F.heavy, fontSize: 10, letterSpacing: 1 },
  upTitle: { color: C.onNight, fontFamily: F.bold, fontSize: 15, marginTop: 2 },
  upSub: { color: C.onNightMuted, fontFamily: F.medium, fontSize: 12 },
  upBtn: { backgroundColor: C.brand, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, ...depth.button },
  upBtnText: { color: C.onBrand, fontFamily: F.heavy, fontSize: 12 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 22, marginBottom: 6 },
  sectionTitle: { flexShrink: 1, fontFamily: F.display, fontSize: 22, color: C.ink, letterSpacing: -0.5 },
  sectionLink: { fontFamily: F.bold, fontSize: 14, color: C.brand },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  cell: { width: '25%', alignItems: 'center', gap: 7, paddingVertical: 8, paddingHorizontal: 2, minHeight: 112 },
  tileText: { fontSize: 12.5, lineHeight: 16, fontFamily: F.semi, color: C.ink, textAlign: 'center' },
  when: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 16, padding: 14, minHeight: 72, borderWidth: 1.5, borderColor: C.border },
  whenIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.brandSoft, alignItems: 'center', justifyContent: 'center' },
  sheetGroup: { fontFamily: F.bold, fontSize: 14, color: C.inkSoft, marginTop: 6 },
  banner: { width: 280, borderRadius: R.xl, padding: 16, gap: 6, minHeight: 156, overflow: 'hidden', ...depth.raised },
  bannerArt: { position: 'absolute', right: -14, bottom: -18, opacity: 0.16, transform: [{ rotate: '-12deg' }] },
  bannerIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
  bannerTitle: { fontFamily: F.display, fontSize: 22, lineHeight: 26, marginTop: 4, color: '#ffffff', maxWidth: '88%' },
  bannerSub: { fontFamily: F.medium, fontSize: 12.5, lineHeight: 17, color: '#ffffff', opacity: 0.88, maxWidth: '85%' },
  bannerCta: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 'auto', alignSelf: 'flex-start', backgroundColor: '#ffffff', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  bannerCtaText: { fontFamily: F.heavy, fontSize: 12, color: C.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 16, padding: 12, ...depth.card }
});
