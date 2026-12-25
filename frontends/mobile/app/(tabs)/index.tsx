import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Dimensions, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { etaShort } from '@/lib/eta';
import { isStaleVisit } from '@/lib/activeItems';
import { Text } from '@/lib/T';
import * as SecureStore from 'expo-secure-store';
import { useTabBarSpace } from '@/lib/PillTabBar';
import { router, useFocusEffect } from 'expo-router';
import {
  ArrowRight, CalendarClock, ChevronDown, ChevronRight, Crown, FlaskConical, LayoutGrid, Map as MapIcon, MapPin as MapPinIcon, PackageCheck, Pill,
  RotateCcw, Search, ShieldCheck, Truck, X, Zap, type LucideIcon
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
import { C, F, IS_DARK, OFFER_GRADIENTS, R, depth, ui } from '@/lib/theme';
import { Gradient } from '@/lib/BrandHeader';
import { photoUrl } from '@/lib/MedicineArt';
import { EmbossTile } from '@/lib/Skeuo';
import { NabzMark } from '@/lib/Brand';
import { MessagesIcon } from '@/lib/MessagesIcon';
import { ProductCard } from '@/lib/ProductCard';
import { CategoryArt, ColdFluArt, MedBottleArt, SoftBg, type CategoryKind, type SoftTone } from '@/lib/Illustrations';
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
 * Home (quick-commerce style): logo, where we deliver and how fast, search,
 * a swipeable hero with 3D art, medicine and care shortcuts, a seasonal card,
 * offers, deals and order-again rails, then every home-nursing service.
 * Easy mode swaps in the simpler EasyHome.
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
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  // Large text: shortcut tiles go two to a row instead of squeezing their labels.
  const stackTiles = fontScale >= 1.3;
  const [heroAt, setHeroAt] = useState(0);

  const heroW = width - 36;
  const heroes: Array<{ key: string; tone: SoftTone; chip: string; title: string; cta: string; art: 'bottle' | CategoryKind; go: () => void }> = [
    { key: 'meds', tone: 'mint', chip: etaShort(etaMinutes) ? `Get it in ${etaShort(etaMinutes)}` : 'Licensed pharmacies',
      title: etaMinutes ? `Get your medicines in just ${etaMinutes} mins` : 'Medicines from stores near you', cta: 'Order now', art: 'bottle', go: () => router.push('/pharmacy') },
    { key: 'care', tone: 'lavender', chip: nearby.count ? `${nearby.count} online near you` : 'Verified professionals',
      title: 'Nurses and physios at your home', cta: 'Book a visit', art: 'nurse', go: () => setAllOpen(true) },
    { key: 'lab', tone: 'sky', chip: 'Sample collection at home', title: 'Lab tests without the queue', cta: 'Book a test', art: 'lab', go: () => router.push('/labs') }
  ];

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: insets.top + 10, paddingBottom: tabSpace }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => { if (searchOpen) closeSearch(); }}>
        {/* Logo, messages and profile */}
        <View style={styles.topRow}>
          <View style={styles.logo} accessibilityRole="header" accessibilityLabel="Nabz">
            <NabzMark size={34} tile />
            <Text style={styles.logoText}>NABZ</Text>
          </View>
          <MessagesIcon color={C.ink} />
          <Pressable onPress={() => router.push('/account')} style={styles.avatar} accessibilityRole="button" accessibilityLabel="Profile">
            <Text style={styles.avatarText}>{(first || 'N').charAt(0).toUpperCase()}</Text>
          </Pressable>
        </View>

        {/* Where and how fast */}
        <View style={styles.whereBar}>
          <Pressable onPress={chooseArea} style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={`Delivering to ${area}. Change location`}>
            <Text style={styles.whereLabel}>{first ? `Hi ${first} · ` : ''}Delivering to</Text>
            <View style={styles.whereRow}>
              <MapPinIcon size={15} color={C.brand} />
              <Text style={styles.whereText} numberOfLines={1}>{source === 'live' ? 'Here · ' : ''}{area}</Text>
              {DEMO_AREA_ENABLED ? <ChevronDown size={16} color={C.ink} /> : null}
            </View>
          </Pressable>
          {etaShort(etaMinutes) ? (
            <View style={styles.etaChip}><Zap size={13} color={C.coralInk} fill={C.coralInk} /><Text style={styles.etaChipText}>{etaShort(etaMinutes)}</Text></View>
          ) : null}
          <PressScale onPress={openMap} style={styles.mapBtn} accessibilityRole="button" accessibilityLabel="See professionals, clinics and pharmacies on the map">
            <MapIcon size={19} color={C.ink} />
          </PressScale>
        </View>
        {demoArea ? (
          <View style={styles.demoRow}>
            <View style={styles.demoPill}><Text style={styles.demoPillText}>DEMO AREA</Text></View>
            <Pressable onPress={exitDemo} hitSlop={10} style={styles.exitDemo} accessibilityRole="button" accessibilityLabel="Exit demo area and use my location">
              <X size={12} color={C.ink} /><Text style={styles.exitDemoText}>Use my location</Text>
            </Pressable>
          </View>
        ) : null}

        <View ref={searchRef} style={styles.searchBox} onLayout={measureSearch}>
          <Search size={19} color={C.muted} />
          <TextInput value={query} onChangeText={(v) => { setQuery(v); setSearchOpen(true); measureSearch(); }} onFocus={() => { measureSearch(); setSearchOpen(true); }}
            placeholder={lang === 'en' ? SEARCH_HINTS[hint] : t('home.search')} placeholderTextColor={C.muted} style={styles.searchInput} accessibilityLabel="Search medicines and services" returnKeyType="search"
            onSubmitEditing={() => { if (suggestions[0]) { closeSearch(); setQuery(''); pick(suggestions[0]); } }} />
          {query ? <Pressable hitSlop={10} onPress={() => { setQuery(''); closeSearch(); }} accessibilityRole="button" accessibilityLabel="Clear search"><X size={16} color={C.muted} /></Pressable> : null}
        </View>

        {/* Hero: swipe between medicines, care at home and lab tests */}
        <ScrollView horizontal pagingEnabled={false} snapToInterval={heroW + 12} decelerationRate="fast" showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -18, marginTop: 16 }} contentContainerStyle={{ gap: 12, paddingHorizontal: 18 }}
          onMomentumScrollEnd={(e) => setHeroAt(Math.round(e.nativeEvent.contentOffset.x / (heroW + 12)))}>
          {heroes.map((h) => (
            <PressScale key={h.key} onPress={h.go} style={[styles.hero, { width: heroW }]} accessibilityRole="button" accessibilityLabel={`${h.title}. ${h.cta}`}>
              <SoftBg tone={h.tone} dark={IS_DARK} />
              <View style={{ flex: 1, paddingRight: 4 }}>
                <View style={styles.heroChip}><Zap size={12} color={C.brand} fill={C.brand} /><Text style={styles.heroChipText} numberOfLines={1}>{h.chip}</Text></View>
                <Text style={styles.heroTitle} numberOfLines={3}>{h.title}</Text>
                <View style={styles.heroCta}><Text style={styles.heroCtaText}>{h.cta}</Text><ArrowRight size={16} color={C.onCta} /></View>
              </View>
              <View style={styles.heroArt}>{h.art === 'bottle' ? <MedBottleArt size={138} /> : <CategoryArt kind={h.art} size={112} />}</View>
            </PressScale>
          ))}
        </ScrollView>
        <View style={styles.dots}>
          {heroes.map((h, i) => <View key={h.key} style={[styles.dot, i === heroAt && styles.dotOn]} />)}
        </View>

        {easySuggest && (
          <Rise delay={40}>
            <View style={styles.easyOffer}>
              <Text style={ui.h3}>Prefer bigger buttons and fewer choices?</Text>
              <Text style={ui.muted}>Easy mode shows a simple home with large text. You can switch back any time in Profile.</Text>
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

        {/* Shop by need, then care at home */}
        <View style={[styles.shortcuts, stackTiles && { flexWrap: 'wrap' }]}>
          {SHOP.map((c) => <Shortcut key={c.label} {...c} wide={stackTiles} onPress={() => router.push({ pathname: '/pharmacy', params: c.shelf ? { shelf: c.shelf } : {} })} />)}
        </View>
        <Text style={[styles.sectionTitle, { marginTop: 22, marginBottom: 10 }]}>Care at home</Text>
        <View style={[styles.shortcuts, stackTiles && { flexWrap: 'wrap' }]}>
          <Shortcut kind="nurse" tone="peach" label="Nurse at home" badge={nearby.count ? `${nearby.count} online` : undefined} wide={stackTiles} onPress={() => setAllOpen(true)} />
          <Shortcut kind="physio" tone="lavender" label="Physio & care" wide={stackTiles} onPress={() => router.push('/care')} />
          <Shortcut kind="lab" tone="sky" label="Lab tests" wide={stackTiles} onPress={() => router.push('/labs')} />
          <Shortcut kind="rx" tone="mint" label="Medicine refills" wide={stackTiles} onPress={() => router.push('/refills')} />
        </View>

        {/* Seasonal shelf */}
        <PressScale style={styles.season} onPress={() => router.push({ pathname: '/pharmacy', params: { shelf: 'COLD_FLU' } })} accessibilityRole="button" accessibilityLabel="Cold and flu care. Shop now">
          <SoftBg tone="lavender" dark={IS_DARK} />
          <View style={{ flex: 1, gap: 4 }}>
            <View style={styles.newPill}><Text style={styles.newPillText}>THIS SEASON</Text></View>
            <Text style={styles.seasonTitle}>Stay healthy this winter</Text>
            <Text style={styles.seasonSub}>Cold & flu care from pharmacies near you</Text>
            <View style={styles.seasonGo}><ArrowRight size={18} color={C.onCta} /></View>
          </View>
          <ColdFluArt width={140} />
        </PressScale>

        {/* Offers (the server sends only offers that are actually live) */}
        {feed?.banners?.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={292} decelerationRate="fast" style={{ marginHorizontal: -18 }} contentContainerStyle={{ gap: 12, paddingTop: 20, paddingHorizontal: 18 }}>
            {feed.banners.map((b) => {
              const look = BANNER_LOOK[b.kind] || BANNER_LOOK.TRUST;
              const g = OFFER_GRADIENTS[look.tone];
              return (
                <PressScale key={b.id} style={styles.banner} onPress={() => onBanner(b)} accessibilityRole="button" accessibilityLabel={`${b.title}. ${b.subtitle}. ${b.cta}`}>
                  <Gradient from={g.from} to={g.to} radius={R.xl} />
                  <View style={styles.bannerArt} pointerEvents="none"><look.icon size={96} color="#ffffff" strokeWidth={1.4} /></View>
                  <View style={styles.bannerIcon}><look.icon size={18} color={g.accent} /></View>
                  <Text style={styles.bannerTitle}>{b.title}</Text>
                  <Text style={styles.bannerSub} numberOfLines={2}>{b.subtitle}</Text>
                  <View style={styles.bannerCta}>
                    <Text style={styles.bannerCtaText}>{b.cta}</Text>
                    <ChevronRight size={14} color={NAVY} />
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
              <Pressable onPress={() => router.push({ pathname: '/pharmacy', params: { store: deals.store } })} hitSlop={10} style={styles.seeAll} accessibilityRole="button">
                <Text style={styles.sectionLink}>See all</Text><ArrowRight size={15} color={C.brandText} />
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -18 }} contentContainerStyle={{ gap: 12, paddingHorizontal: 18, paddingVertical: 6 }}>
              {deals.items.map((it) => (
                <ProductCard key={it.inventoryId} id={it.medicine._id} name={it.medicine.name} form={it.medicine.form} category={it.medicine.category} pack={it.medicine.packSize} image={photoUrl(it.medicine.images)}
                  price={it.sellingPrice} mrp={it.mrp}
                  onPress={() => router.push({ pathname: '/product/[id]', params: { id: it.medicine._id, store: deals.store, storeName: deals.storeName } })}
                  onAdd={() => router.push({ pathname: '/pharmacy', params: { store: deals.store, add: it.medicine._id } })} />
              ))}
            </ScrollView>
          </>
        )}

        {buyAgain.length > 0 && (
          <>
            <View style={styles.sectionRow}>
              <Text style={styles.sectionTitle}>Order again</Text>
              <Pressable onPress={() => router.push('/pharmacy')} hitSlop={10} style={styles.seeAll} accessibilityRole="button">
                <Text style={styles.sectionLink}>See all</Text><ArrowRight size={15} color={C.brandText} />
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -18 }} contentContainerStyle={{ gap: 12, paddingHorizontal: 18, paddingVertical: 6 }}>
              {buyAgain.map((m) => (
                <ProductCard key={m.medicine} id={m.medicine} name={m.name} form={m.form} pack={m.pack} price={m.price} mrp={m.mrp}
                  onAdd={() => router.push({ pathname: '/pharmacy', params: { store: m.store, add: m.medicine } })} />
              ))}
            </ScrollView>
          </>
        )}

        {/* Home nursing: everything visible at once, two rows of four */}
        <View style={styles.sectionRow}>
          <Text style={styles.sectionTitle} numberOfLines={1}>Home nursing</Text>
          {nursing.length > 0 ? (
            <Pressable onPress={() => setAllOpen(true)} hitSlop={10} style={styles.seeAll} accessibilityRole="button">
              <Text style={styles.sectionLink}>See all</Text><ArrowRight size={15} color={C.brandText} />
            </Pressable>
          ) : null}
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
      {/* Solid strip under the transparent status bar, so the clock never sits on scrolled content */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: C.bg }} />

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

/** Shop-by-need shortcuts (each opens its pharmacy shelf). */
const SHOP: Array<{ kind: CategoryKind; tone: SoftTone; label: string; shelf?: string }> = [
  { kind: 'medicines', tone: 'sky', label: 'Medicines' },
  { kind: 'wellness', tone: 'mint', label: 'Wellness', shelf: 'VITAMINS_SUPPLEMENTS' },
  { kind: 'essentials', tone: 'peach', label: 'Healthcare essentials', shelf: 'FIRST_AID' },
  { kind: 'personal', tone: 'lavender', label: 'Personal care', shelf: 'PERSONAL_CARE' }
];
const NAVY = '#0f1b3d';

/** A shortcut tile: 3D icon on a soft disc, label underneath, optional badge. */
function Shortcut({ kind, tone, label, badge, wide, onPress }: { kind: CategoryKind; tone: SoftTone; label: string; badge?: string; wide?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={badge ? `${label}, ${badge}` : label}
      style={({ pressed }) => [styles.shortcut, wide && { flexBasis: '47%' }, pressed && { transform: [{ scale: 0.96 }] }]}>
      <View style={styles.shortcutDisc}>
        <SoftBg tone={tone} dark={IS_DARK} />
        <CategoryArt kind={kind} size={40} />
      </View>
      <Text style={styles.shortcutText} numberOfLines={2} maxFontSizeMultiplier={1.4}>{label}</Text>
      {badge ? <View style={styles.shortcutBadge}><Text style={styles.shortcutBadgeText} numberOfLines={1}>{badge}</Text></View> : null}
    </Pressable>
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
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  logoText: { fontFamily: F.displayHeavy, fontSize: 24, letterSpacing: 0.5, color: C.ink },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.brandSoft, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: C.card },
  avatarText: { fontFamily: F.display, fontSize: 17, color: C.brandSoftInk },
  whereBar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  whereLabel: { fontFamily: F.semi, fontSize: 12, color: C.muted },
  whereRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  whereText: { flexShrink: 1, fontFamily: F.bold, fontSize: 15, color: C.ink },
  etaChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.coralSoft, borderRadius: R.full, paddingHorizontal: 10, paddingVertical: 6 },
  etaChipText: { fontFamily: F.heavy, fontSize: 12.5, color: C.coralInk },
  // Height + aspectRatio, not width: a width makes PressScale grow the button to the row's height.
  mapBtn: { height: 40, aspectRatio: 1, borderRadius: 20, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', ...depth.card },
  demoRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  hero: { height: 176, borderRadius: R.xl, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', paddingLeft: 18, paddingVertical: 16, backgroundColor: C.brandSoft },
  heroChip: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: C.glass, borderRadius: R.full, paddingHorizontal: 10, paddingVertical: 4, maxWidth: '100%' },
  heroChipText: { fontFamily: F.bold, fontSize: 11.5, color: C.ink, flexShrink: 1 },
  heroTitle: { fontFamily: F.displayHeavy, fontSize: 22, lineHeight: 26, letterSpacing: -0.5, color: C.ink, marginTop: 8 },
  heroCta: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: C.cta, borderRadius: R.full, paddingHorizontal: 16, paddingVertical: 9, marginTop: 'auto', ...depth.button },
  heroCtaText: { fontFamily: F.bold, fontSize: 14, color: C.onCta },
  heroArt: { width: 132, alignItems: 'center', justifyContent: 'center', marginRight: 2 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.faint },
  dotOn: { width: 18, backgroundColor: C.brand },
  shortcuts: { flexDirection: 'row', gap: 10, marginTop: 16 },
  shortcut: { flex: 1, alignItems: 'center', gap: 8, backgroundColor: C.card, borderRadius: R.lg, paddingVertical: 12, paddingHorizontal: 4, ...depth.card },
  shortcutDisc: { width: 56, height: 56, borderRadius: 18, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  shortcutText: { fontFamily: F.semi, fontSize: 12, lineHeight: 15, color: C.ink, textAlign: 'center' },
  shortcutBadge: { position: 'absolute', top: -6, right: -2, backgroundColor: C.brand, borderRadius: R.full, paddingHorizontal: 6, paddingVertical: 2, maxWidth: '90%' },
  shortcutBadgeText: { color: '#ffffff', fontFamily: F.heavy, fontSize: 9.5 },
  season: { flexDirection: 'row', alignItems: 'center', borderRadius: R.xl, overflow: 'hidden', padding: 16, paddingRight: 6, marginTop: 22, minHeight: 150 },
  newPill: { alignSelf: 'flex-start', backgroundColor: '#ffd23f', borderRadius: R.full, paddingHorizontal: 8, paddingVertical: 2 },
  newPillText: { fontFamily: F.heavy, fontSize: 10, letterSpacing: 0.6, color: NAVY },
  seasonTitle: { fontFamily: F.displayHeavy, fontSize: 20, lineHeight: 24, color: C.ink, marginTop: 4 },
  seasonSub: { fontFamily: F.medium, fontSize: 12.5, lineHeight: 17, color: C.inkSoft },
  seasonGo: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.cta, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  demoPill: { backgroundColor: C.amberSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  demoPillText: { color: C.amber, fontFamily: F.heavy, fontSize: 10, letterSpacing: 1 },
  exitDemo: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  exitDemoText: { color: C.ink, fontFamily: F.bold, fontSize: 11 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderRadius: 999, paddingHorizontal: 18, marginTop: 14, minHeight: 52, borderWidth: 1, borderColor: C.border, ...depth.card },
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
  sectionTitle: { flexShrink: 1, fontFamily: F.display, fontSize: 20, color: C.ink, letterSpacing: -0.4 },
  sectionLink: { fontFamily: F.bold, fontSize: 14, color: C.brandText },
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
  bannerCtaText: { fontFamily: F.heavy, fontSize: 12, color: NAVY },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 16, padding: 12, ...depth.card }
});
