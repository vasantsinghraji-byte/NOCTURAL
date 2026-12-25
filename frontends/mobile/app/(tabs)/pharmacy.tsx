import { useEffect, useMemo, useState, useRef } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { gridColumns, isLargeText, nameLines, tileMaxWidth } from '@/lib/textScale';
import { etaShort } from '@/lib/eta';
import { Text } from '@/lib/T';
import {
  Baby, Bandage, ChevronRight, Droplets, Flame, Heart, HeartPulse, LayoutGrid, Leaf, Minus, Pill, PillBottle, Plus, Search,
  ShieldCheck, Sparkles, Sun, Thermometer, Truck, Wallet, Wind, X, Zap, type LucideIcon
} from 'lucide-react-native';
import { MedicineArt, photoUrl } from '@/lib/MedicineArt';
import { mrpSavings } from '@/lib/savings';
import { AddToCart } from '@/lib/AddToCart';
import { useCart } from '@/lib/cart';
import { applyShortfall, fitToStock, type CartChange } from '@/lib/cartStore';
import { FadeInView, Skeleton, SlideUp } from '@/lib/motion';
import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useTabBarSpace } from '@/lib/PillTabBar';
import { api, describeNetworkError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { pickAndUploadPrescription, type UploadedPrescription } from '@/lib/prescription';
import { LocalPrescription } from '@/lib/PrescriptionView';
import { deliveryFeeExtras, type DeliveryQuote, type PayMethod, type PharmacyVendor, type SavedAddress, type StorefrontItem } from '@medrush/shared';
import { addressLine, deliverableAddresses, pickCartAddress } from '@/lib/cartAddress';
import { CouponField, type AppliedCoupon } from '@/lib/CouponField';
import { ART_TONES, C, F, R, artTone, depth } from '@/lib/theme';
import { BrandHeader } from '@/lib/BrandHeader';
import { toggleWishlist, useSaved } from '@/lib/wishlist';
import { BottomSheet, Btn } from '@/lib/marketUI';
import { inr, problem, fewLeft } from '@/lib/market';
import { appAlert } from '@/lib/dialog';
import { PaymentSheet } from '@/lib/paymentSheet';
import { RecipientPicker, rememberRecipient } from '@/lib/recipients';
import { PaymentDismissedError, payOrderOnline } from '@/lib/payments';

const FALLBACK = { lat: 26.9110, lng: 75.8010 }; // launch city demo area (C-Scheme, Jaipur)

/** Shelf names and icons for the category chips, in the order customers shop them. */
const SHELVES: Array<{ key: string; label: string; icon: LucideIcon }> = [
  { key: 'PAIN_RELIEF', label: 'Pain & fever', icon: Zap },
  { key: 'COLD_FLU', label: 'Cold & flu', icon: Wind },
  { key: 'GASTRO', label: 'Stomach', icon: Leaf },
  { key: 'ANTACID', label: 'Acidity', icon: Flame },
  { key: 'DIABETES', label: 'Diabetes', icon: Droplets },
  { key: 'VITAMINS_SUPPLEMENTS', label: 'Vitamins', icon: Sun },
  { key: 'FIRST_AID', label: 'First aid', icon: Bandage },
  { key: 'DEVICES', label: 'Devices', icon: Thermometer },
  { key: 'ANTIBIOTIC', label: 'Antibiotics', icon: Pill },
  { key: 'RESPIRATORY', label: 'Breathing', icon: Wind },
  { key: 'CARDIAC', label: 'Heart', icon: HeartPulse },
  { key: 'DERMATOLOGY', label: 'Skin', icon: Sparkles },
  { key: 'PERSONAL_CARE', label: 'Personal care', icon: Sparkles },
  { key: 'PEDIATRIC', label: 'Kids', icon: Baby },
  { key: 'AYURVEDA', label: 'Ayurveda', icon: Leaf },
  { key: 'OTHER', label: 'More', icon: PillBottle }
];

export default function Pharmacy() {
  const params = useLocalSearchParams<{ refill?: string; store?: string; add?: string; openCart?: string; shelf?: string }>();
  const [refillId, setRefillId] = useState<string | null>(null);
  const tabSpace = useTabBarSpace();
  // Large text (Android font size): fewer grid columns instead of cut medicine names (lib/textScale.ts).
  const { width: winWidth, fontScale } = useWindowDimensions();
  const cols = gridColumns(fontScale, winWidth);
  const largeText = isLargeText(fontScale);
  const { session } = useAuth();
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [address, setAddress] = useState({ line1: '', pincode: '' });
  // Saved addresses: one is filled in at checkout (lib/cartAddress.ts), the rest are a tap away.
  const [saved, setSaved] = useState<SavedAddress[]>([]);
  const [located, setLocated] = useState(false);
  const [storeLoading, setStoreLoading] = useState(false);
  const loadingForRef = useRef<string | null>(null);
  const [rx, setRx] = useState<UploadedPrescription | null>(null);
  const [placing, setPlacing] = useState(false);
  const [paySheet, setPaySheet] = useState(false);
  // Ordering medicines for someone else (e.g. parents in another city).
  const [forOther, setForOther] = useState(false);
  const [recipient, setRecipient] = useState({ name: '', phone: '' });
  const [onlinePay, setOnlinePay] = useState(false);
  const [vendors, setVendors] = useState<PharmacyVendor[]>([]);
  const [active, setActive] = useState<PharmacyVendor | null>(null);
  const [items, setItems] = useState<StorefrontItem[]>([]);
  // The cart is shared with the search and product screens (lib/cart.tsx).
  const { cart, setCart, add, remove, selectStore, storeId: cartStore, counts: cartCounts } = useCart();
  // Latest value for the slow first load below (a saved cart can arrive meanwhile).
  const cartStoreRef = useRef(cartStore);
  cartStoreRef.current = cartStore;
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const [shelf, setShelf] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      let coords = FALLBACK;
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === 'granted') {
          // A GPS fix can take ages indoors: use the last known position, and
          // never wait more than 8 s before showing stores.
          // A fix from the last 10 minutes (within 500 m) shows stores at once; only without one wait for GPS.
          const recent = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000, requiredAccuracy: 500 }).catch(() => null);
          const fix = recent || await Promise.race([
            Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000))
          ]).catch(() => null);
          const pos = fix || await Location.getLastKnownPositionAsync().catch(() => null);
          if (pos) {
            coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            setCoords(coords); // only a real fix is used as the delivery point
          }
        }
      } catch { /* use fallback */ }
      setLocated(true);

      try {
        const res = await api.getNearbyVendors({ ...coords, radiusKm: 10 });
        setVendors(res.vendors);
        // Keep the store the cart already belongs to, so a remount never empties it.
        const start = res.vendors.find((v) => v._id === cartStoreRef.current) || res.vendors[0];
        if (start) selectVendor(start);
      } catch (e) {
        setError(describeNetworkError(e));
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (session?.kind !== 'patient') return;
    api.me().then((r) => setSaved(r.patient?.savedAddresses || [])).catch(() => undefined);
  }, [session?.kind]);

  /** Fill the form from a saved address; its map point becomes the delivery point. */
  const applySaved = (a: SavedAddress) => {
    setAddress({ line1: addressLine(a), pincode: a.pincode || '' });
    if (a.coordinates?.lat != null && a.coordinates?.lng != null) setCoords({ lat: Number(a.coordinates.lat), lng: Number(a.coordinates.lng) });
  };
  // Once we know where the phone is: fill in the saved address that matches (never over what they typed).
  useEffect(() => {
    if (!located || forOther || address.line1 || address.pincode) return;
    const pick = pickCartAddress(saved, coords);
    if (pick) applySaved(pick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [located, saved, forOther]);

  async function selectVendor(v: PharmacyVendor) {
    setActive(v);
    setShelf(null);
    setItems([]);
    // Until its shelf arrives the list shows loading cards, not "no medicines listed".
    loadingForRef.current = v._id;
    setStoreLoading(true);
    selectStore(v._id); // each store keeps its own cart (lib/cart.tsx)
    try {
      const res = await api.getVendorStorefront(v._id);
      if (loadingForRef.current !== v._id) return; // a newer store was picked meanwhile
      setItems(res.items);
      if (res.vendor && !v.address) setActive((a) => (a && a._id === v._id ? { ...res.vendor, ...a, name: res.vendor.name || a.name } : a));
      // This store's kept cart may hold medicines that sold out or are no longer listed.
      fitCart(res.items);
    } catch (e) {
      if (loadingForRef.current === v._id) setError(describeNetworkError(e));
    } finally {
      if (loadingForRef.current === v._id) setStoreLoading(false);
    }
  }

  const openProduct = (medicineId: string) => {
    if (!active) return;
    router.push({ pathname: '/product/[id]', params: { id: medicineId, store: active._id, storeName: active.name } });
  };
  const openSearch = () => {
    if (!active) return;
    router.push({ pathname: '/pharmacy-search', params: { store: active._id, storeName: active.name } });
  };

  // "Order again" from a refill reminder: same store, same medicines, ready to check out.
  useEffect(() => {
    if (!params.refill) return;
    (async () => {
      try {
        const r = await api.refillReorder(String(params.refill));
        if (!r.vendor || !r.vendor.available) { appAlert('That store isn’t taking orders', 'Pick another pharmacy below; your medicines are listed in Account → Medicine refills.'); return; }
        await selectVendor({ _id: r.vendor._id, name: r.vendor.name } as PharmacyVendor);
        setCart(Object.fromEntries(r.items.map((i) => [String(i.medicineId), i.quantity])));
        setRefillId(String(params.refill));
      } catch (e) { setError(describeNetworkError(e)); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.refill]);

  // "Buy again" from Home and "Reorder" in Orders: open that store with the medicines (a comma list) already in the cart.
  useEffect(() => {
    if (!params.store || !params.add) return;
    const ids = String(params.add).split(',').filter(Boolean);
    (async () => {
      try {
        await selectVendor({ _id: String(params.store) } as PharmacyVendor);
        setCart((c) => ids.reduce((next, id) => ({ ...next, [id]: (next[id] || 0) + 1 }), c));
      } catch (e) { setError(describeNetworkError(e)); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.store, params.add]);

  // Prices can change while the cart is open: refresh them without losing the cart.
  /** Bring the cart in line with what the store can sell now, and say what changed. */
  function fitCart(list: StorefrontItem[]) {
    const fit = fitToStock(cartRef.current, list.map((i) => ({ id: i.medicine._id, inStock: i.inStock, maxQty: i.maxQty })));
    if (!fit.changes.length) return;
    setCart(fit.cart);
    tellChanges(fit.changes, list);
  }
  function tellChanges(changes: CartChange[], list: StorefrontItem[]) {
    const name = (id: string) => list.find((i) => i.medicine._id === id)?.medicine.name || 'An item';
    const lines = changes.map((c) => (c.to === 0 ? `${name(c.id)} sold out` : `Only ${c.to} ${name(c.id)} left`));
    const gone = changes.find((c) => c.to === 0);
    appAlert('We updated your cart', `${lines.join('\n')}\n\nSomeone else got there first. The rest of your cart is as you left it.`, [
      ...(gone ? [{ text: 'Find nearby', onPress: () => findElsewhere(gone.id, name(gone.id)) }] : []),
      { text: 'OK', style: 'cancel' as const }
    ]);
  }

  async function refreshPrices() {
    if (!active) return;
    try {
      const res = await api.getVendorStorefront(active._id);
      setItems(res.items);
    } catch { /* keep what we have */ }
  }

  function switchTo(storeId: string, name: string) {
    const known = vendors.find((v) => v._id === storeId);
    selectVendor(known || ({ _id: storeId, name } as PharmacyVendor));
  }

  /** Back-in-stock alert at the customer's location. */
  async function notifyMe(medicineId: string) {
    if (!session || session.kind !== 'patient') {
      router.push('/login');
      return;
    }
    try {
      await api.notifyWhenInStock(medicineId, coords || FALLBACK);
      appAlert("We'll let you know", 'You will get a notification when a pharmacy near you has it.');
    } catch (e) {
      appAlert('Could not set the alert', describeNetworkError(e));
    }
  }

  /** Out here? Show which nearby store has it, or a same-salt brand that is in stock. */
  async function findElsewhere(medicineId: string, name: string) {
    try {
      const res = await api.getMedicineAvailability(medicineId, coords || FALLBACK);
      if (res.blocked) {
        appAlert(name, res.message || 'This item cannot be ordered online.');
        return;
      }
      const other = res.stores.find((s) => s.store.id !== active?._id);
      const sub = res.substitutes[0];
      const buttons: Array<{ text: string; style?: 'cancel'; onPress?: () => void }> = [];
      if (other) buttons.push({ text: `Shop at ${other.store.name}`, onPress: () => switchTo(other.store.id, other.store.name) });
      if (!other && sub) buttons.push({ text: `Find ${sub.medicine.name}`, onPress: () => findElsewhere(sub.medicine.id, sub.medicine.name) });
      if (!other) buttons.push({ text: 'Notify me', onPress: () => notifyMe(medicineId) });
      buttons.push({ text: 'OK', style: 'cancel' });
      const lines = [
        other
          ? `${other.store.name} has it · ₹${other.sellingPrice} · ~${other.store.etaMinutes} min${other.confidence === 'LIKELY' ? ' (likely in stock)' : ''}`
          : 'No other pharmacy near you has it right now.',
        sub ? `Same medicine, other brand: ${sub.medicine.name} from ₹${sub.fromPrice}${sub.medicine.requiresPrescription ? ' (prescription needed)' : ''}. Check with your doctor if your prescription names a brand.` : ''
      ].filter(Boolean);
      appAlert(name, lines.join('\n\n'), buttons);
    } catch (e) {
      appAlert('Could not check other stores', describeNetworkError(e));
    }
  }
  const shelves = useMemo(() => {
    const present = new Set<string>(items.map((it) => it.medicine.category || 'OTHER'));
    return SHELVES.filter((x) => present.has(x.key));
  }, [items]);
  // "Shop by health need": a picture grid of the shelves, one more column than the products.
  const needCols = Math.min(4, cols + 1);
  const shown = useMemo(() => items.filter((it) => !shelf || (it.medicine.category || 'OTHER') === shelf), [items, shelf]);
  // A shortcut on Home ("Wellness", "Cold & flu"…) opens its shelf once the store's medicines are in.
  // A store change clears the shelf, so the wish waits for the shelf list and applies only if the store has it.
  const wantShelf = useRef<string | null>(null);
  useEffect(() => { if (params.shelf) wantShelf.current = String(params.shelf); }, [params.shelf]);
  useEffect(() => {
    const want = wantShelf.current;
    if (!want || storeLoading || !items.length) return;
    wantShelf.current = null;
    if (items.some((it) => (it.medicine.category || 'OTHER') === want)) setShelf(want);
  }, [items, storeLoading, params.shelf]);
  const cartCount = Object.values(cart).reduce((a, b) => a + b, 0);
  const cartItems = items.filter((it) => cart[it.medicine._id]);
  // Carts kept at other pharmacies (each store has its own; this order is only for the open one).
  const otherCarts = Object.entries(cartCounts)
    .filter(([id]) => id !== active?._id)
    .map(([id, units]) => ({ id, units, name: vendors.find((v) => v._id === id)?.name || 'Another pharmacy' }));
  const cartTotal = cartItems.reduce((sum, it) => sum + it.sellingPrice * cart[it.medicine._id], 0);
  const savings = mrpSavings(cartItems.map((it) => ({ mrp: it.mrp, sellingPrice: it.sellingPrice, qty: cart[it.medicine._id] })));
  const needsRx = cartItems.some((it) => it.medicine.requiresPrescription);
  const subtotal = Math.round(cartTotal * 100) / 100;
  const etaMinutes = active?.eta ? Math.max(active.eta.prepMinutes, active.eta.assignmentMinutes) + active.eta.lastMileMinutes : null;
  const [cartOpen, setCartOpen] = useState(false);
  // "View cart" on the search or product screen lands here with the cart open.
  // Also from the Cart button in the tab bar and "Reorder": it waits until the store has loaded and the cart has items.
  const wantCart = useRef(false);
  useEffect(() => { if (params.openCart) wantCart.current = true; }, [params.openCart]);
  useEffect(() => {
    if (!wantCart.current || storeLoading || cartCount === 0) return;
    wantCart.current = false;
    setCartOpen(true);
  }, [params.openCart, storeLoading, cartCount]);
  // The tab stays mounted: an address added meanwhile (Account → Saved addresses) shows when the cart opens.
  useEffect(() => {
    if (!cartOpen || session?.kind !== 'patient') return;
    api.me().then((r) => setSaved(r.patient?.savedAddresses || [])).catch(() => undefined);
  }, [cartOpen, session?.kind]);

  // The delivery fee for this basket from this store (distance-based below the
  // free-delivery amount), refreshed as the cart changes. Signed-in customers only.
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  // Discount code (checked again by the server when the order is placed).
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  const isPatient = session?.kind === 'patient';
  useEffect(() => {
    if (!active || !isPatient || subtotal <= 0) { setQuote(null); return undefined; }
    let live = true;
    const tm = setTimeout(() => {
      api.quoteDelivery({ vendorId: active._id, itemsSubtotal: subtotal, ...(coords || {}) })
        .then((q) => { if (live) setQuote(q); })
        .catch(() => { if (live) setQuote(null); });
    }, 350);
    return () => { live = false; clearTimeout(tm); };
  }, [active, isPatient, subtotal, coords]);
  useEffect(() => { if (cartCount === 0) setCartOpen(false); }, [cartCount]);

  // Search, a product page or Home may open another store's cart: show that store here too.
  useEffect(() => {
    if (!cartStore || !active || cartStore === active._id) return;
    // Not in the nearby list (opened from Home or a link): the storefront fills in its name.
    selectVendor(vendors.find((x) => x._id === cartStore) || ({ _id: cartStore, name: 'Pharmacy' } as PharmacyVendor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartStore]);

  async function attachPrescription() {
    const up = await pickAndUploadPrescription();
    if (up) setRx(up);
  }

  useEffect(() => {
    api.getPaymentOptions().then((o) => setOnlinePay(o.online && !!o.razorpayKeyId)).catch(() => setOnlinePay(false));
  }, []);

  function placeOrder() {
    if (!session || session.kind !== 'patient') {
      router.push('/login');
      return;
    }
    if (!active) return;
    if (!address.line1.trim() || !/^\d{6}$/.test(address.pincode)) {
      // Far from every saved address, nothing is filled in on purpose: point at the chips.
      appAlert('Address needed', !forOther && deliverableAddresses(saved).length
        ? 'Tap one of your saved addresses under Deliver to, or type the address and a 6-digit pincode.'
        : 'Enter the delivery address and a 6-digit pincode.');
      return;
    }
    if (needsRx && !rx?.key) {
      appAlert('Prescription needed', 'Some items need a prescription photo.');
      return;
    }
    if (forOther && (recipient.name.trim().length < 2 || !/^[6-9]\d{9}$/.test(recipient.phone))) {
      appAlert('Who receives it?', 'Add the name and 10-digit mobile number of the person receiving the order.');
      return;
    }
    if (quote?.belowMinimum) {
      // The minimum counts medicines only (delivery is extra), so show both numbers.
      appAlert('Add a little more', `Your items total ${inr(subtotal)}. ${active.name} takes orders from ${inr(quote.minOrderValue)} of items (delivery not included). Add ${inr(Math.max(0, quote.minOrderValue - subtotal))} more.`);
      return;
    }
    // One sheet at a time: close the cart before the payment sheet slides up.
    setCartOpen(false);
    setTimeout(() => setPaySheet(true), 300);
  }

  async function submitOrder(method: PayMethod) {
    setPaySheet(false);
    if (!active) return;
    const prepaid = method !== 'cod';
    setPlacing(true);
    try {
      const res = await api.createOrder({
        vendorId: active._id,
        items: cartItems.map((it) => ({ medicineId: it.medicine._id, quantity: cart[it.medicine._id] })),
        deliveryAddress: {
          line1: address.line1.trim(),
          pincode: address.pincode,
          ...(forOther ? { contactName: recipient.name.trim(), contactPhone: recipient.phone } : {})
        },
        deliveryLocation: coords ? { coordinates: [coords.lng, coords.lat] } : undefined,
        prescriptionKey: rx?.key,
        paymentMode: prepaid ? 'PREPAID' : 'COD',
        // The server refuses the order if the store changed a price since this screen loaded.
        quotedSubtotal: Math.round(cartTotal * 100) / 100,
        couponCode: coupon?.code
      });
      setCart({});
      setRx(null);
      setCoupon(null);
      if (refillId) { api.refillOrdered(refillId, res.order._id).catch(() => undefined); setRefillId(null); }
      if (forOther) rememberRecipient(recipient).catch(() => undefined);
      // Straight to the live order: status, store, rider, and 90 s to cancel or add items.
      const openOrder = () => router.push({ pathname: '/order/[id]', params: { id: res.order._id, fresh: '1' } });
      if (!prepaid) {
        openOrder();
        return;
      }
      try {
        await payOrderOnline(res.order._id, method, { name: session?.name, email: session?.email });
        openOrder();
      } catch (payErr) {
        const mins = res.order.paymentExpiresAt ? Math.max(1, Math.round((new Date(res.order.paymentExpiresAt).getTime() - Date.now()) / 60000)) : 15;
        appAlert(
          payErr instanceof PaymentDismissedError ? 'Payment not finished' : 'Payment failed',
          `${payErr instanceof PaymentDismissedError ? '' : `${describeNetworkError(payErr)}

`}Your order ${res.order.orderNumber} is saved for ${mins} min. Pay from Bookings → Medicine orders.`,
          [{ text: 'Go to Bookings', onPress: () => router.push('/bookings') }, { text: 'OK', style: 'cancel' }]
        );
      }
    } catch (e) {
      const why = problem(e);
      if (why.code === 'OUT_OF_STOCK' && Array.isArray(why.details?.items)) {
        // Someone else bought the last units first: fix the cart, say what changed, offer another store.
        const fit = applyShortfall(cartRef.current, why.details.items);
        setCart(fit.cart);
        tellChanges(fit.changes.length ? fit.changes : why.details.items.map((s: { medicineId: string; available: number }) => ({ id: s.medicineId, from: 0, to: s.available })), items);
      } else {
        appAlert('Could not place order', describeNetworkError(e));
      }
      refreshPrices();
    } finally {
      setPlacing(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.screen}>
        <BrandHeader style={styles.head}>
          <View style={styles.header}>
            <Text style={styles.title}>Pharmacy</Text>
            <Text style={styles.headerSub} numberOfLines={1}>Finding stores near you…</Text>
          </View>
          <View style={[styles.search, { opacity: 0.9 }]}><Search size={18} color={C.muted} /><Text style={styles.searchPlaceholder}>Search medicines</Text></View>
        </BrandHeader>
        <View style={{ padding: 12, gap: 12 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>{[150, 120, 120].map((w, i) => <Skeleton key={i} height={38} width={w} radius={19} />)}</View>
          <CardSkeletons />
        </View>
      </View>
    );
  }

  const fee = quote?.deliveryFee;
  const toFree = quote && quote.deliveryFee > 0 ? quote.breakdown.amountToFreeDelivery : 0;
  const freeAt = quote?.breakdown.freeDeliveryAbove || 0;
  // The store's minimum (items only): said in the cart, not only after Choose payment.
  const belowMin = quote && quote.minOrderValue > 0 && subtotal < quote.minOrderValue ? Math.round((quote.minOrderValue - subtotal) * 100) / 100 : 0;
  const feeOverItems = !belowMin && typeof fee === 'number' && fee > 0 && fee > subtotal;
  const beforeCredit = Math.max(0, (quote ? quote.total : subtotal) - (coupon?.discount || 0));
  // Nabz credit pays first (the server applies it; this shows the same sum).
  const creditUse = Math.min(quote?.creditAvailable || 0, beforeCredit);
  const payable = Math.round((beforeCredit - creditUse) * 100) / 100;

  return (
    <View style={styles.screen}>
      <BrandHeader style={styles.head}>
        <View style={styles.header}>
          <Text style={styles.title}>Pharmacy</Text>
          <View style={styles.promise}>
            <Zap size={13} color={C.coralInk} fill={C.coralInk} />
            <Text style={styles.promiseText}>{etaMinutes ? etaShort(etaMinutes).toUpperCase() : '~30 MIN'}</Text>
          </View>
        </View>
        <Pressable style={({ pressed }) => [styles.search, pressed && { opacity: 0.85 }]} onPress={openSearch} accessibilityRole="search" accessibilityLabel="Search medicines">
          <Search size={18} color={C.brand} strokeWidth={2.4} />
          <Text style={styles.searchPlaceholder} numberOfLines={1}>{active ? `Search ${active.name.split(' · ')[0]}` : 'Search medicines'}</Text>
        </Pressable>
      </BrandHeader>
      {error && <Text style={styles.error}>{error}</Text>}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.vendorBar} contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 10, gap: 8, alignItems: 'center' }}>
        {vendors.map((v) => (
          <Pressable key={v._id} onPress={() => selectVendor(v)} accessibilityRole="button" accessibilityState={{ selected: active?._id === v._id }}
            style={[styles.chip, active?._id === v._id && styles.chipActive]}>
            <Text style={[styles.chipText, active?._id === v._id && styles.chipTextActive]} numberOfLines={1} maxFontSizeMultiplier={1.3}>{v.name}</Text>
            {typeof v.distanceKm === 'number' ? <Text style={[styles.chipMeta, active?._id === v._id && styles.chipTextActive]}>{v.distanceKm.toFixed(1)} km</Text> : null}
            {cartCounts[v._id] && active?._id !== v._id ? (
              <View style={styles.chipCart} accessibilityLabel={`${cartCounts[v._id]} in your cart at this pharmacy`}>
                <Text style={styles.chipCartText} maxFontSizeMultiplier={1.3}>{cartCounts[v._id]}</Text>
              </View>
            ) : null}
          </Pressable>
        ))}
      </ScrollView>

      {/* Three products per row, like quick-commerce apps */}
      <FlatList
        data={shown}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={items.length ? (
          <View style={{ gap: 10, paddingBottom: 4 }}>
            {/* Chips once a shelf is picked (or few shelves); otherwise the picture grid below is the way in. */}
            {shelves.length > 1 && (shelf || shelves.length < 4) ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -12 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 12 }}>
                {[{ key: '', label: 'All', icon: LayoutGrid }, ...shelves].map((x) => {
                  const on = (shelf || '') === x.key;
                  const tone = ART_TONES[x.key ? artTone(x.key) : 'rose'];
                  return (
                    <Pressable key={x.key || 'all'} onPress={() => setShelf(x.key || null)} accessibilityRole="button" accessibilityState={{ selected: on }}
                      style={[styles.shelf, { backgroundColor: on ? tone.fg : tone.bg }]}>
                      <x.icon size={15} color={on ? '#ffffff' : tone.fg} strokeWidth={2.2} />
                      <Text style={[styles.shelfText, { color: on ? '#ffffff' : tone.fg }]}>{x.label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
            {!shelf && shelves.length >= 4 ? (
              <View style={{ gap: 8, marginTop: 4 }}>
                <Text style={styles.needTitle} accessibilityRole="header">Shop by health need</Text>
                <View style={styles.needGrid}>
                  {shelves.slice(0, needCols * 2).map((x) => {
                    const tone = ART_TONES[artTone(x.key)];
                    return (
                      <Pressable key={x.key} onPress={() => setShelf(x.key)} accessibilityRole="button" accessibilityLabel={`Shop ${x.label}`}
                        style={({ pressed }) => [styles.need, { width: `${100 / needCols}%` }, pressed && { transform: [{ scale: 0.96 }] }]}>
                        <View style={[styles.needArt, { backgroundColor: tone.bg }]}>
                          <View style={styles.needDisc}><x.icon size={26} color={tone.fg} strokeWidth={2.1} /></View>
                        </View>
                        <Text style={styles.needLabel} numberOfLines={2} maxFontSizeMultiplier={1.5}>{x.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
            {!shelf && shelves.length >= 4 ? <Text style={styles.needTitle} accessibilityRole="header">All medicines</Text> : null}
          </View>
        ) : undefined}
        ListFooterComponent={items.length ? (
          <View style={styles.trust}>
            <View style={styles.trustItem}><ShieldCheck size={15} color={C.mint} /><Text style={styles.trustText}>Licensed pharmacies only</Text></View>
            <View style={styles.trustItem}><Pill size={15} color={C.mint} /><Text style={styles.trustText}>A pharmacist checks every prescription</Text></View>
            <View style={styles.trustItem}><Wallet size={15} color={C.mint} /><Text style={styles.trustText}>Cash or UPI on delivery</Text></View>
          </View>
        ) : undefined}
        keyExtractor={(it) => it.inventoryId}
        key={`grid-${cols}`}
        numColumns={cols}
        columnWrapperStyle={cols > 1 ? { gap: 8 } : undefined}
        contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 4, gap: 8, paddingBottom: tabSpace + (cartCount > 0 ? 72 : 0) }}
        ListEmptyComponent={storeLoading ? <CardSkeletons /> : <Text style={[styles.muted, { padding: 16 }]}>{items.length ? 'Nothing on this shelf right now.' : active ? 'This pharmacy has no medicines listed yet.' : 'No pharmacy delivers here yet.'}</Text>}
        renderItem={({ item: it }) => {
          const off = it.mrp > it.sellingPrice ? Math.round(((it.mrp - it.sellingPrice) / it.mrp) * 100) : 0;
          const qty = cart[it.medicine._id] || 0;
          return (
            <FadeInView duration={220} style={[styles.tile, { maxWidth: tileMaxWidth(cols) }]}>
              <View>
                <Pressable onPress={() => openProduct(it.medicine._id)} accessibilityRole="button" accessibilityLabel={`${it.medicine.name}, ${inr(it.sellingPrice)}. Open details`} style={styles.tileImage}>
                  <MedicineArt name={it.medicine.name} form={it.medicine.form} category={it.medicine.category} image={photoUrl(it.medicine.images)} height={104} style={StyleSheet.absoluteFill} />
                  {!it.inStock ? <View style={styles.soldOut}><Text style={styles.soldOutText}>Out of stock</Text></View> : null}
                </Pressable>
                {off >= 5 ? <View style={styles.off} pointerEvents="none"><Text style={styles.offText}>{off}%</Text><Text style={styles.offSub}>OFF</Text></View> : null}
                <TileHeart id={it.medicine._id} name={it.medicine.name} />
                {it.medicine.requiresPrescription ? <Text style={styles.rxTag} pointerEvents="none">Rx</Text> : null}
                {it.inStock ? (
                  <AddToCart size="sm" qty={qty} name={it.medicine.name} onAdd={() => add(it.medicine._id)} onRemove={() => remove(it.medicine._id)} max={it.maxQty} style={styles.addOnPhoto} />
                ) : null}
              </View>
              <Pressable onPress={() => openProduct(it.medicine._id)} accessible={false} style={{ gap: 2, paddingTop: 14, flexGrow: 1 }}>
                <Text style={styles.tileMeta} numberOfLines={1}>{it.medicine.packSize || it.medicine.form}</Text>
                <Text style={styles.tileName} numberOfLines={nameLines(cols)}>{it.medicine.name}</Text>
                {it.inStock && fewLeft(it.maxQty) ? <Text style={styles.fewLeft}>{fewLeft(it.maxQty)}</Text> : null}
              </Pressable>
              <View style={{ marginTop: 'auto', gap: 6 }}>
                <View style={styles.priceRow}>
                  <Text style={styles.tilePrice}>{inr(it.sellingPrice)}</Text>
                  {it.mrp > it.sellingPrice ? <Text style={styles.strike}>{inr(it.mrp)}</Text> : null}
                </View>
                {!it.inStock ? (
                  <Pressable style={styles.findBtn} onPress={() => findElsewhere(it.medicine._id, it.medicine.name)} accessibilityRole="button" accessibilityLabel={`${it.medicine.name} is out of stock. Find it nearby`}>
                    <Text style={styles.findBtnText}>Find nearby</Text>
                  </Pressable>
                ) : null}
              </View>
            </FadeInView>
          );
        }}
      />

      {/* Cart bar: what's in the bag and what it costs, one tap to the bill */}
      {cartCount > 0 && (
        <SlideUp style={[styles.cartDock, { bottom: tabSpace - 4 }]}>
          {toFree > 0 ? (
            <View style={styles.nudge}>
              <Truck size={14} color={C.mint} />
              <Text style={styles.nudgeText}>Add {inr(toFree)} more for free delivery</Text>
            </View>
          ) : quote && quote.deliveryFee === 0 ? (
            <View style={styles.nudge}>
              <Truck size={14} color={C.mint} />
              <Text style={styles.nudgeText}>{quote.breakdown.waiver === 'MEMBER' ? 'Free delivery with Nabz Plus' : 'Free delivery on this order'}</Text>
            </View>
          ) : null}
          <Pressable style={({ pressed }) => [styles.cartBar, pressed ? depth.pressed : depth.button]} onPress={() => setCartOpen(true)} accessibilityRole="button"
            accessibilityLabel={`${cartCount} item${cartCount === 1 ? '' : 's'}, ${inr(payable)}. View cart`}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cartCount}>{cartCount} item{cartCount === 1 ? '' : 's'}{savings > 0 ? ` · saving ${inr(savings)}` : ''}</Text>
              <Text style={styles.cartTotal}>{inr(payable)}{quote ? '' : ' + delivery'}</Text>
            </View>
            <Text style={styles.cartCta}>View cart</Text>
            <ChevronRight size={18} color={C.onCta} />
          </Pressable>
        </SlideUp>
      )}

      <BottomSheet visible={cartOpen} onClose={() => setCartOpen(false)} title={active ? `Your cart · ${active.name}` : 'Your cart'}>
        <ScrollView style={{ maxHeight: 520, flexShrink: 1 }} contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">
          {otherCarts.map((o) => (
            <View key={o.id} style={styles.otherCarts}>
              <Text style={styles.otherCartsText}>You also have {o.units} {o.units === 1 ? 'item' : 'items'} at {o.name}. It stays in its own cart.</Text>
              <Btn small variant="ghost" label="Open" onPress={() => { setCartOpen(false); switchTo(o.id, o.name); }} />
            </View>
          ))}
          <View style={styles.group}>
            {cartItems.map((it) => (
              <View key={it.inventoryId} style={[styles.line, largeText && styles.lineStacked]}>
                {largeText ? null : <MedicineArt name={it.medicine.name} form={it.medicine.form} category={it.medicine.category} image={photoUrl(it.medicine.images)} height={46} style={styles.lineArt} />}
                <View style={largeText ? { width: '100%' } : { flex: 1 }}>
                  <Text style={styles.lineName}>{it.medicine.name}</Text>
                  <Text style={styles.tileMeta}>{it.medicine.packSize || it.medicine.form}</Text>
                </View>
                <View style={{ width: largeText ? 132 : 96 }}>
                  <AddToCart qty={cart[it.medicine._id]} name={it.medicine.name} onAdd={() => add(it.medicine._id)} onRemove={() => remove(it.medicine._id)} max={it.maxQty} />
                </View>
                <Text style={styles.linePrice}>{inr(it.sellingPrice * cart[it.medicine._id])}</Text>
              </View>
            ))}
          </View>

          {belowMin > 0 && quote ? (
            <View style={styles.minNote} accessibilityLiveRegion="polite">
              <Text style={styles.minNoteText}>{active?.name || 'This pharmacy'} takes orders from {inr(quote.minOrderValue)} of items. Add {inr(belowMin)} more to order.</Text>
            </View>
          ) : null}
          {feeOverItems ? <Text style={styles.billNote}>Delivery costs more than your items. Adding what you’ll need soon saves a second delivery.</Text> : null}

          {toFree > 0 && freeAt > 0 ? (
            <View style={styles.progressWrap}>
              <Text style={styles.nudgeText}>Add {inr(toFree)} more for free delivery</Text>
              <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.min(100, (subtotal / freeAt) * 100)}%` }]} /></View>
            </View>
          ) : null}

          {/* Bill */}
          <View style={styles.group}>
            <Text style={styles.groupTitle}>Bill details</Text>
            <BillRow label="Item total" value={inr(subtotal)} />
            {savings > 0 ? (
              <View style={styles.saveStrip} accessibilityLiveRegion="polite">
                <Text style={styles.saveText}>🎉 You are saving {inr(savings)} on MRP with this order</Text>
              </View>
            ) : null}
            <BillRow
              label={quote && quote.breakdown.distanceKm !== null && quote.deliveryFee > 0 ? `Delivery fee · ${quote.breakdown.chargedKm} km by road` : 'Delivery fee'}
              value={!isPatient ? 'At checkout' : fee === undefined ? '…' : fee === 0 ? 'FREE' : inr(fee)}
              good={fee === 0}
            />
            {deliveryFeeExtras(quote).length ? (
              <Text style={styles.billNote}>
                Includes {deliveryFeeExtras(quote).map((x) => `${inr(x.amount)} ${x.label}`).join(' and ')}.
              </Text>
            ) : null}
            {coupon ? <BillRow label={`Coupon ${coupon.code}`} value={`−${inr(coupon.discount)}`} good /> : null}
            {creditUse > 0 ? <BillRow label="Nabz credit" value={`−${inr(creditUse)}`} good /> : null}
            <View style={styles.billDivider} />
            <BillRow label="To pay" value={inr(payable)} strong />
            {isPatient ? <CouponField service="PHARMACY" amount={subtotal} value={coupon} onChange={setCoupon} /> : null}
          </View>

          <View style={styles.group}>
            <Text style={styles.groupTitle}>Deliver to</Text>
            <View style={styles.seg}>
              {[{ v: false, t: 'Me' }, { v: true, t: 'Someone else' }].map((o) => (
                <Pressable key={o.t} onPress={() => setForOther(o.v)} style={[styles.segBtn, forOther === o.v && styles.segOn]}
                  accessibilityRole="radio" accessibilityState={{ checked: forOther === o.v }}>
                  <Text style={[styles.segText, forOther === o.v && styles.segTextOn]}>{o.t}</Text>
                </Pressable>
              ))}
            </View>
            {forOther && (
              <>
                <RecipientPicker onPick={(r) => setRecipient({ name: r.name, phone: r.phone })} />
                <TextInput style={styles.input} placeholder="Receiver’s name" placeholderTextColor={C.muted}
                  value={recipient.name} onChangeText={(name) => setRecipient((r) => ({ ...r, name }))} />
                <TextInput style={styles.input} placeholder="Receiver’s mobile (10 digits)" placeholderTextColor={C.muted} keyboardType="phone-pad" maxLength={10}
                  value={recipient.phone} onChangeText={(v) => setRecipient((r) => ({ ...r, phone: v.replace(/\D/g, '') }))} />
              </>
            )}
            {!forOther && deliverableAddresses(saved).length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
                {deliverableAddresses(saved).map((a) => {
                  const on = address.line1 === addressLine(a) && address.pincode === a.pincode;
                  return (
                    <Pressable key={a._id || addressLine(a)} onPress={() => applySaved(a)} style={[styles.addrChip, on && styles.addrChipOn]} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`Deliver to ${a.label || 'saved address'}: ${addressLine(a)}`}>
                      <Text style={[styles.addrChipText, on && { color: C.brand }]} numberOfLines={1}>{a.label || addressLine(a)}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
            <TextInput style={styles.input} placeholder={forOther ? 'Their address: house, street, area' : 'House, street, area'} placeholderTextColor={C.muted}
              value={address.line1} onChangeText={(line1) => setAddress((a) => ({ ...a, line1 }))} />
            <TextInput style={styles.input} placeholder="Pincode" placeholderTextColor={C.muted} keyboardType="number-pad" maxLength={6}
              value={address.pincode} onChangeText={(pincode) => setAddress((a) => ({ ...a, pincode }))} />
          </View>

          {/* Shown for every cart: required for Rx items, optional otherwise. */}
          <View style={styles.group}>
            <Text style={styles.groupTitle}>{needsRx ? 'Prescription (required)' : 'Prescription (optional)'}</Text>
            <Text style={styles.tileMeta}>
              {needsRx ? 'Some items need one. A pharmacist checks it before packing.' : 'Have one? Attach it and the pharmacist will see it with your order.'}
            </Text>
            {rx?.key ? <LocalPrescription uri={rx.uri} kind={rx.kind} name={rx.name} /> : null}
            <Pressable style={styles.rxRow} onPress={attachPrescription} accessibilityRole="button">
              <View style={{ flex: 1 }}>
                <Text style={styles.lineName}>{rx?.key ? 'Prescription attached' : 'Attach prescription'}</Text>
                <Text style={styles.tileMeta}>Photo, gallery or PDF (JPG, PNG, PDF)</Text>
              </View>
              <Text style={styles.rxLink}>{rx?.key ? 'Change' : 'Attach'}</Text>
            </Pressable>
          </View>
        </ScrollView>

        <Pressable style={({ pressed }) => [styles.placeBtn, (placing || pressed) && { opacity: 0.85 }]} disabled={placing} onPress={placeOrder} accessibilityRole="button">
          {placing ? <ActivityIndicator color={C.onCta} /> : (
            <>
              <Text style={styles.placeTotal}>{inr(payable)}</Text>
              <Text style={styles.placeText}>{isPatient ? 'Choose payment' : 'Log in to order'}</Text>
              <ChevronRight size={18} color={C.onCta} />
            </>
          )}
        </Pressable>
      </BottomSheet>
      <PaymentSheet visible={paySheet} online={onlinePay} onPick={submitOrder} onClose={() => setPaySheet(false)} />
    </View>
  );
}


/** The heart on a product tile (saved on this phone, lib/wishlist.ts). */
function TileHeart({ id, name }: { id: string; name: string }) {
  const saved = useSaved(id);
  return (
    <Pressable onPress={() => toggleWishlist(id)} hitSlop={8} style={styles.heart} accessibilityRole="button"
      accessibilityState={{ selected: saved }} accessibilityLabel={saved ? `Remove ${name} from saved` : `Save ${name}`}>
      <Heart size={14} color={saved ? C.rose : C.muted} fill={saved ? C.rose : 'transparent'} strokeWidth={2.2} />
    </Pressable>
  );
}

function BillRow({ label, value, strong, good }: { label: string; value: string; strong?: boolean; good?: boolean }) {
  return (
    <View style={styles.billRow}>
      <Text style={[strong ? styles.billStrong : styles.billLabel, { flex: 1 }]}>{label}</Text>
      <Text style={[strong ? styles.billStrong : styles.billValue, { flexShrink: 0, textAlign: 'right' }, good && { color: C.mint }]}>{value}</Text>
    </View>
  );
}

/** Two rows of product-card placeholders, shaped like the real cards. */
function CardSkeletons() {
  return (
    <View style={{ gap: 12 }}>
      {[0, 1].map((r) => (
        <View key={r} style={{ flexDirection: 'row', gap: 8 }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ flex: 1, gap: 6 }}>
              <Skeleton height={104} radius={14} />
              <Skeleton height={12} width="85%" radius={6} />
              <Skeleton height={10} width="50%" radius={5} />
              <Skeleton height={14} width="40%" radius={6} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  minNote: { backgroundColor: C.amberSoft, borderRadius: 14, padding: 12 },
  minNoteText: { fontFamily: F.bold, fontSize: 14, color: C.ink, lineHeight: 20 },
  addrChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card, maxWidth: 220 },
  addrChipOn: { borderColor: C.brand, backgroundColor: C.brandSoft },
  addrChipText: { fontFamily: F.bold, fontSize: 13, color: C.ink },
  screen: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  head: { paddingBottom: 14, gap: 12 },
  title: { fontFamily: F.displayHeavy, fontSize: 26, color: C.onHeader, letterSpacing: -0.7 },
  headerSub: { fontFamily: F.semi, fontSize: 13, color: C.onHeaderMuted, marginTop: 2 },
  promise: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: C.coralSoft, borderRadius: R.full, paddingHorizontal: 11, paddingVertical: 6 },
  promiseText: { fontFamily: F.heavy, fontSize: 12, color: C.coralInk, letterSpacing: 0.4 },
  // No fixed height: large phone font sizes must not clip the store names.
  vendorBar: { flexGrow: 0, flexShrink: 0 },
  chip: { minHeight: 40, maxWidth: 260, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: C.card, borderRadius: R.full, borderWidth: 1.5, borderColor: C.border, ...depth.card },
  chipActive: { backgroundColor: C.ink, borderColor: C.ink },
  chipText: { color: C.ink, fontFamily: F.semi, fontSize: 14, lineHeight: 20, flexShrink: 1 },
  chipMeta: { color: C.muted, fontFamily: F.medium, fontSize: 12 },
  chipTextActive: { color: C.bg },
  chipCart: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: R.full, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  chipCartText: { color: '#ffffff', fontFamily: F.bold, fontSize: 12 },
  otherCarts: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: R.md, backgroundColor: C.brandSoft },
  otherCartsText: { flex: 1, color: C.ink, fontFamily: F.medium, fontSize: 13, lineHeight: 18 },
  muted: { color: C.muted, fontSize: 13, fontFamily: F.medium },
  error: { backgroundColor: C.roseSoft, color: C.roseInk, padding: 10, marginHorizontal: 16, marginTop: 10, borderRadius: R.md, fontFamily: F.semi },
  tile: { flexGrow: 1, flexBasis: 0, maxWidth: '32.4%', backgroundColor: C.card, borderRadius: R.lg, padding: 6, paddingBottom: 10, gap: 4, ...depth.card },
  tileImage: { height: 104, borderRadius: 12, overflow: 'hidden', backgroundColor: C.cardAlt },
  addOnPhoto: { position: 'absolute', right: 4, bottom: -14 },
  soldOut: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.7)', alignItems: 'center', justifyContent: 'center' },
  soldOutText: { fontFamily: F.bold, fontSize: 11, color: C.inkSoft, backgroundColor: C.card, paddingHorizontal: 8, paddingVertical: 3, borderRadius: R.full, overflow: 'hidden' },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 5, paddingHorizontal: 2 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderRadius: R.full, paddingHorizontal: 16, minHeight: 50, borderWidth: 1, borderColor: C.border, ...depth.card },
  searchPlaceholder: { flex: 1, color: C.muted, fontFamily: F.medium, fontSize: 15 },
  shelf: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 36, borderRadius: R.full },
  needTitle: { fontFamily: F.display, fontSize: 20, color: C.ink, letterSpacing: -0.4 },
  needGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  need: { paddingHorizontal: 4, paddingBottom: 10, gap: 6, alignItems: 'center' },
  needArt: { width: '100%', aspectRatio: 1, borderRadius: R.lg, alignItems: 'center', justifyContent: 'center' },
  needDisc: { width: 54, height: 54, borderRadius: 27, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', ...depth.card },
  needLabel: { fontFamily: F.bold, fontSize: 12.5, lineHeight: 16, color: C.ink, textAlign: 'center' },
  saveStrip: { backgroundColor: C.mintSoft, borderRadius: R.md, paddingHorizontal: 12, paddingVertical: 9 },
  saveText: { fontFamily: F.bold, fontSize: 13, color: C.mint },
  shelfText: { fontFamily: F.bold, fontSize: 13 },
  trust: { gap: 8, marginTop: 10, padding: 14, borderRadius: R.lg, backgroundColor: C.mintSoft },
  trustItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  trustText: { fontFamily: F.semi, fontSize: 13, color: C.ink },
  // A corner tag on the photo: big number, small OFF, like a price sticker.
  off: { position: 'absolute', top: 0, left: 0, backgroundColor: C.mint, paddingHorizontal: 6, paddingTop: 3, paddingBottom: 4, borderTopLeftRadius: 12, borderBottomRightRadius: 10, alignItems: 'center' },
  offText: { fontFamily: F.heavy, fontSize: 12, lineHeight: 13, color: '#ffffff' },
  offSub: { fontFamily: F.heavy, fontSize: 8, lineHeight: 9, letterSpacing: 0.6, color: '#ffffff' },
  heart: { position: 'absolute', top: 4, right: 4, width: 28, height: 28, borderRadius: 14, backgroundColor: C.glass, alignItems: 'center', justifyContent: 'center' },
  rxTag: { position: 'absolute', top: 36, right: 6, backgroundColor: C.card, color: C.brand, fontFamily: F.bold, fontSize: 9.5, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, overflow: 'hidden', borderWidth: 1, borderColor: C.border },
  tileName: { fontSize: 13, lineHeight: 17, fontFamily: F.bold, color: C.ink, paddingHorizontal: 2 },
  tileMeta: { color: C.muted, fontSize: 11.5, fontFamily: F.medium, paddingHorizontal: 2 },
  fewLeft: { fontFamily: F.bold, fontSize: 11.5, color: C.coral },
  tilePrice: { fontFamily: F.display, fontSize: 16, color: C.ink },
  strike: { color: C.muted, textDecorationLine: 'line-through', fontFamily: F.medium, fontSize: 11.5 },
  addBtn: { borderRadius: R.full, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: C.brand, backgroundColor: C.brandSoft },
  addBtnText: { color: C.brandSoftInk, fontFamily: F.heavy, fontSize: 13, letterSpacing: 0.8 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 38, borderRadius: R.full, backgroundColor: C.brand, ...depth.button },
  stepBtn: { width: 32, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  stepQty: { color: C.onBrand, fontFamily: F.bold, fontSize: 14 },
  findBtn: { borderRadius: R.sm, minHeight: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardAlt },
  findBtnText: { color: C.inkSoft, fontFamily: F.semi, fontSize: 12 },
  cartDock: { position: 'absolute', left: 12, right: 12 },
  nudge: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', backgroundColor: C.mintSoft, paddingHorizontal: 14, paddingVertical: 7, borderRadius: R.full, marginBottom: 6 },
  nudgeText: { color: C.mint, fontFamily: F.semi, fontSize: 12.5, flexShrink: 1 },
  cartBar: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.cta, borderRadius: R.full, paddingHorizontal: 22, paddingVertical: 10, minHeight: 62, overflow: 'hidden' },
  cartCount: { color: C.onCta, fontFamily: F.semi, fontSize: 12, opacity: 0.9 },
  cartTotal: { color: C.onCta, fontFamily: F.display, fontSize: 18 },
  cartCta: { color: C.onCta, fontFamily: F.display, fontSize: 16 },
  group: { backgroundColor: C.card, borderRadius: R.lg, padding: 14, gap: 10, ...depth.card },
  groupTitle: { fontFamily: F.bold, fontSize: 15, color: C.ink },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  lineArt: { width: 46, borderRadius: 10, overflow: 'hidden' },
  lineStacked: { flexWrap: 'wrap', justifyContent: 'space-between' },
  lineName: { fontFamily: F.semi, fontSize: 14, color: C.ink },
  linePrice: { fontFamily: F.bold, fontSize: 14, color: C.ink, minWidth: 64, textAlign: 'right' },
  progressWrap: { gap: 8, backgroundColor: C.mintSoft, borderRadius: R.md, padding: 12 },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: C.card, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: C.mint },
  billRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  billLabel: { fontFamily: F.medium, fontSize: 14, color: C.inkSoft },
  billValue: { fontFamily: F.semi, fontSize: 14, color: C.ink },
  billStrong: { fontFamily: F.bold, fontSize: 16, color: C.ink },
  billNote: { fontFamily: F.medium, fontSize: 12, color: C.muted },
  billDivider: { height: StyleSheet.hairlineWidth, backgroundColor: C.border },
  seg: { flexDirection: 'row', backgroundColor: C.cardAlt, borderRadius: R.full, padding: 4, gap: 4 },
  segBtn: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: R.full },
  segOn: { backgroundColor: C.brand, ...depth.button },
  segText: { fontFamily: F.semi, fontSize: 14, color: C.muted },
  segTextOn: { color: '#ffffff', fontFamily: F.bold },
  input: { backgroundColor: C.card, borderRadius: R.md, borderWidth: 1, borderColor: C.border, paddingLeft: 14, paddingRight: 14, paddingVertical: 12, color: C.ink, fontFamily: F.medium, fontSize: 15 },
  rxRow: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.card, borderRadius: R.md, padding: 14, borderWidth: 1, borderColor: C.border },
  rxLink: { color: C.brand, fontFamily: F.bold },
  placeBtn: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, backgroundColor: C.cta, paddingVertical: 14, paddingHorizontal: 22, borderRadius: R.full, minHeight: 58, justifyContent: 'center', overflow: 'hidden', ...depth.button },
  placeTotal: { color: C.onCta, fontFamily: F.display, fontSize: 18, flexGrow: 1, flexShrink: 0 },
  placeText: { color: C.onCta, fontFamily: F.display, fontSize: 16 }
});
