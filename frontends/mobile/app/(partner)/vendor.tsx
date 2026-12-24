import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, Linking, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { Redirect } from 'expo-router';
import { OrderPrescription } from '@/lib/PrescriptionView';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PharmacyOrder, PharmacyRejectionReason } from '@medrush/shared';
import { api, describeNetworkError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { C, F } from '@/lib/theme';
import { notifyLocal, registerForServerPush, requestNotificationPermission } from '@/lib/notifications';
import { appAlert, appPrompt } from '@/lib/dialog';
import { UpdatesFeed } from '@/lib/updatesFeed';
import { useTabBarSpace } from '@/lib/PillTabBar';
import { ChatButton } from '@/lib/ChatButton';
import { MessagesIcon } from '@/lib/MessagesIcon';
import { errorText } from '@/lib/errorText';

const POLL_MS = 10_000;

// What the store can do next from each status (mirrors the API's transitions).
const NEXT_ACTIONS: Record<string, Array<{ status: string; label: string }>> = {
  PLACED: [{ status: 'ACCEPTED', label: 'Accept' }],
  ACCEPTED: [{ status: 'PREPARING', label: 'Start packing' }],
  PREPARING: [{ status: 'READY_FOR_PICKUP', label: 'Ready for pickup' }],
  READY_FOR_PICKUP: [{ status: 'OUT_FOR_DELIVERY', label: 'Out for delivery' }],
  OUT_FOR_DELIVERY: [{ status: 'DELIVERED', label: 'Delivered' }]
};

// Stock/capacity reasons send the order to another store; prescription ones cancel it.
const DECLINE_REASONS: Array<{ code: PharmacyRejectionReason; label: string }> = [
  { code: 'OUT_OF_STOCK', label: 'None of it in stock' },
  { code: 'STORE_BUSY', label: 'Too busy' },
  { code: 'STORE_CLOSED', label: 'Closed now' },
  { code: 'PRESCRIPTION_INVALID', label: 'Prescription not valid' },
  { code: 'OTHER', label: 'Other' }
];
const CAN_DECLINE = ['PLACED', 'ACCEPTED', 'PREPARING'];
const CAN_EDIT_ITEMS = ['PLACED', 'ACCEPTED'];

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function Countdown({ acceptBy }: { acceptBy?: string }) {
  const now = useNow();
  if (!acceptBy) return null;
  const left = Math.max(0, Math.round((new Date(acceptBy).getTime() - now) / 1000));
  const text = left > 0 ? `Accept within ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Moving to another store…';
  return <Text style={[styles.countdown, left <= 30 && { color: C.roseInk, backgroundColor: C.roseSoft }]}>{text}</Text>;
}

const needsRxCheck = (o: PharmacyOrder) =>
  o.requiresPrescription && !o.prescription?.verified && ['PLACED', 'ACCEPTED'].includes(o.status);

/** Pharmacist reads the prescription and records the doctor (Schedule H1 register). */
function RxPanel({ order, busy, onVerify }: {
  order: PharmacyOrder;
  busy: boolean;
  onVerify: (body: { prescriberName: string; prescriberRegistrationNumber: string; prescribedOn: string }) => void;
}) {
  const [name, setName] = useState('');
  const [reg, setReg] = useState('');
  const [date, setDate] = useState('');
  const valid = name.trim().length >= 3 && reg.trim().length >= 3 && /^\d{4}-\d{2}-\d{2}$/.test(date.trim());
  return (
    <View style={styles.rxBox}>
      <Text style={styles.reasonTitle}>Check the prescription</Text>
      {order.prescription?.key
        ? <OrderPrescription orderId={order._id} as="vendor" />
        : <Text style={styles.reasonHint}>No prescription uploaded. Reject with "Prescription not valid".</Text>}
      <TextInput style={styles.input} placeholder="Doctor's name" placeholderTextColor={C.muted} value={name} onChangeText={setName} />
      <TextInput style={styles.input} placeholder="Doctor's registration no." placeholderTextColor={C.muted} value={reg} onChangeText={setReg} autoCapitalize="characters" />
      <TextInput style={styles.input} placeholder="Date on prescription (YYYY-MM-DD)" placeholderTextColor={C.muted} value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" maxLength={10} />
      <Pressable disabled={!valid || busy} onPress={() => onVerify({ prescriberName: name.trim(), prescriberRegistrationNumber: reg.trim(), prescribedOn: date.trim() })}
        style={[styles.action, { alignSelf: 'flex-start' }, (!valid || busy) && { opacity: 0.5 }]}>
        <Text style={styles.actionText}>Prescription is valid</Text>
      </Pressable>
    </View>
  );
}

/** A screen error shows a way back instead of a blank screen. */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  return (
    <View style={[styles.center, { gap: 12, backgroundColor: C.bg }]}>
      <Text style={styles.orderNo}>Orders couldn’t be shown</Text>
      <Text style={[styles.muted, { textAlign: 'center' }]}>{errorText(error)}</Text>
      <Pressable style={styles.action} onPress={retry} accessibilityRole="button"><Text style={styles.actionText}>Try again</Text></Pressable>
    </View>
  );
}

/** Orders tab of a pharmacy store: new orders ring in, then accept, pack and hand over. */
export default function VendorOrders() {
  const { session } = useAuth();
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const [orders, setOrders] = useState<PharmacyOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pushInfo, setPushInfo] = useState<string>('Checking notifications…');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  // Which order cards are open: orders still needing the store's action open by default
  // (so accepting doesn't fold the card mid-work); finished ones on tap.
  const [openOverride, setOpenOverride] = useState<Record<string, boolean>>({});
  const isOpen = (o: PharmacyOrder) => openOverride[o._id] ?? ['PLACED', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP'].includes(o.status);
  const toggle = (o: PharmacyOrder) => setOpenOverride((m) => ({ ...m, [o._id]: !isOpen(o) }));
  const seen = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.vendorListOrders({ limit: 30 });
      const fresh = res.orders;
      // First load just records what exists; later loads alert on anything new.
      if (seen.current) {
        for (const o of fresh) {
          if (!seen.current.has(o._id) && o.status === 'PLACED') {
            await notifyLocal(`New order ${o.orderNumber}`,
              `${o.items.length} item(s) · ₹${o.amounts.total} · ${o.paymentMode === 'COD' ? 'Cash on delivery' : 'Paid online'}`,
              { orderId: o._id });
          }
        }
      }
      seen.current = new Set(fresh.map((o) => o._id));
      setOrders(fresh);
      setError(null);
    } catch (e) {
      setError(describeNetworkError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session?.role !== 'pharmacy_vendor') return undefined;
    (async () => {
      const permission = await requestNotificationPermission();
      const push = await registerForServerPush();
      setPushInfo(permission !== 'granted'
        ? 'Notifications are off. Enable them in Permissions to hear new orders.'
        : push.ok ? 'Alerts on (in-app + server push)' : `In-app alerts on · ${push.reason}`);
    })();
    load();
    const timer = setInterval(load, POLL_MS);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') load(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [session?.role, load]);

  if (!session) return <Redirect href="/login" />;
  if (session.role !== 'pharmacy_vendor') {
    return <View style={styles.center}><Text style={styles.muted}>This screen is for pharmacy store accounts.</Text></View>;
  }

  async function run(orderId: string, action: () => Promise<unknown>, done?: string) {
    setBusyId(orderId);
    try {
      await action();
      if (done) setNotice(done);
      await load();
    } catch (e) {
      setError(describeNetworkError(e));
      await load();
    } finally {
      setBusyId(null);
    }
  }

  // Handover needs the customer's 4-digit code from their app (nurse pickups don't have one).
  async function markDelivered(order: PharmacyOrder) {
    if (order.fulfilment === 'STAFF_PICKUP') {
      run(order._id, () => api.vendorUpdateOrderStatus(order._id, 'DELIVERED'));
      return;
    }
    const code = await appPrompt({
      title: 'Delivery code',
      message: 'Ask the customer for the 4-digit code shown in their Nabz app.',
      placeholder: '0000', keyboardType: 'number-pad', maxLength: 4, confirmText: 'Delivered'
    });
    if (code === null) return;
    if (code) {
      run(order._id, () => api.vendorUpdateOrderStatus(order._id, 'DELIVERED', undefined, { deliveryCode: code }), 'Order delivered.');
      return;
    }
    appAlert('No code?', 'You can hand over without the code, but Nabz reviews these deliveries.', [
      { text: 'Back', style: 'cancel' },
      {
        text: 'Deliver without code', style: 'destructive', onPress: async () => {
          const why = await appPrompt({ title: 'Why no code?', message: 'For example: customer’s phone is switched off.', placeholder: 'Reason', confirmText: 'Mark delivered', maxLength: 200 });
          if (!why) return;
          run(order._id, () => api.vendorUpdateOrderStatus(order._id, 'DELIVERED', undefined, { deliveredWithoutCodeReason: why }), 'Order delivered (flagged for review).');
        }
      }
    ]);
  }

  function decline(order: PharmacyOrder, code: PharmacyRejectionReason) {
    setDeclining(null);
    const status = order.status === 'PLACED' ? 'REJECTED' : 'CANCELLED';
    // "None in stock" also zeroes these counts so the next customer isn't sent here.
    const ids = code === 'OUT_OF_STOCK'
      ? order.items.filter((it) => (it.status || 'AVAILABLE') === 'AVAILABLE').map((it) => it.medicine)
      : [];
    run(order._id, () => api.vendorUpdateOrderStatus(order._id, status, undefined, { reasonCode: code, unavailableMedicineIds: ids }),
      code === 'PRESCRIPTION_INVALID' ? 'Order cancelled and refunded.' : 'Order passed to another pharmacy.');
  }

  function markMissing(order: PharmacyOrder, medicineId: string, name: string) {
    appAlert('Not available?', `${name} will be removed and the customer refunded. Your stock for it is set to 0.`, [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Remove item', style: 'destructive', onPress: () => run(order._id, () => api.vendorMarkItemsUnavailable(order._id, [medicineId]), `${name} removed.`) }
    ]);
  }

  /** Out of this one but have the same salt from another maker: ask the customer. */
  async function suggestSubstitute(order: PharmacyOrder, medicineId: string, name: string) {
    try {
      const { substitutes } = await api.vendorSubstitutes(order._id, medicineId);
      const usable = substitutes.filter((x) => x.allowed).slice(0, 4);
      if (!usable.length) {
        appAlert('No substitute in stock', substitutes.length
          ? 'On prepaid orders a substitute can’t cost more than the original. Mark it “Not available” instead.'
          : `You have no other maker’s ${name} (same salt, strength and form) in stock. Mark it “Not available” instead.`);
        return;
      }
      appAlert(`Substitute for ${name}`, 'The customer sees both side by side and answers within 15 minutes. Its units are held meanwhile.', [
        ...usable.map((x) => ({
          text: `${x.name} · ₹${x.lineTotal}${x.difference ? ` (${x.difference < 0 ? '−' : '+'}₹${Math.abs(x.difference)})` : ''}`,
          onPress: () => run(order._id, () => api.vendorSuggestSubstitute(order._id, { medicineId, substituteId: x.medicineId }), 'Sent to the customer. Pack the rest; this item waits for their answer.')
        })),
        { text: 'Cancel', style: 'cancel' as const }
      ]);
    } catch (e) { setError(describeNetworkError(e)); }
  }

  return (
    <View style={styles.screen}>
      <View style={[styles.head, { paddingTop: insets.top + 10 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={styles.title}>Orders</Text>
          <MessagesIcon />
        </View>
        <Text style={styles.headSub}>{orders.filter((o) => o.status === 'PLACED').length} new · {orders.filter((o) => ['ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'].includes(o.status)).length} in progress</Text>
      </View>
      <View style={styles.banner}>
        <Text style={styles.bannerText}>{pushInfo}</Text>
        <Pressable hitSlop={10} onPress={() => notifyLocal('Test alert', 'If you can see and hear this, order alerts work on this phone.')} accessibilityRole="button">
          <Text style={styles.link}>Test alert</Text>
        </Pressable>
      </View>
      {error && <Text style={styles.error} onPress={() => setError(null)}>{error}</Text>}
      {notice && <Text style={styles.good} onPress={() => setNotice(null)}>{notice}</Text>}
      {loading ? (
        <View style={[styles.center, { gap: 10 }]}><ActivityIndicator color={C.brand} /><Text style={styles.muted}>Loading orders…</Text></View>
      ) : error && orders.length === 0 ? (
        <View style={[styles.center, { gap: 12 }]}>
          <Text style={styles.orderNo}>Orders couldn’t load</Text>
          <Text style={[styles.muted, { textAlign: 'center' }]}>{error}</Text>
          <Pressable style={styles.action} onPress={() => { setLoading(true); load(); }} accessibilityRole="button"><Text style={styles.actionText}>Try again</Text></Pressable>
        </View>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(o) => o._id}
          contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: tabSpace }}
          refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}
          ListHeaderComponent={<UpdatesFeed audience="partner" title="Updates from Nabz" />}
          ListEmptyComponent={<View style={[styles.card, { alignItems: 'center', gap: 6, paddingVertical: 24 }]}><Text style={styles.orderNo}>No orders yet</Text><Text style={[styles.muted, { textAlign: 'center' }]}>New orders ring this phone and show up here. Pull down to refresh.</Text></View>}
          renderItem={({ item: o }) => {
            const busy = busyId === o._id;
            const editable = CAN_EDIT_ITEMS.includes(o.status);
            const open = isOpen(o);
            const units = o.items.reduce((n, it) => n + (it.status === 'UNAVAILABLE' ? 0 : it.quantity), 0);
            return (
              <View style={[styles.card, o.status === 'PLACED' && styles.cardNew]}>
                <Pressable onPress={() => toggle(o)} accessibilityRole="button" accessibilityState={{ expanded: open }}
                  accessibilityLabel={`Order ${o.orderNumber}, ${o.status.replace(/_/g, ' ').toLowerCase()}${o.requiresPrescription ? ', prescription required' : ''}. ${open ? 'Hide' : 'Show'} details`}>
                  <View style={styles.row}>
                    <Text style={styles.orderNo}>{o.orderNumber}</Text>
                    <Text style={styles.status}>{o.status.replace(/_/g, ' ')}</Text>
                  </View>
                  <View style={[styles.row, { marginTop: 4, alignItems: 'center' }]}>
                    <Text style={styles.muted}>{units} item(s) · ₹{o.amounts.total} · {o.paymentMode === 'COD' ? 'Cash' : 'Paid online'}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      {o.requiresPrescription ? <Text style={o.prescription?.verified ? styles.rxBadgeOk : styles.rxBadge}>{o.prescription?.verified ? 'Rx checked' : 'Rx required'}</Text> : null}
                      <Text style={styles.link}>{open ? 'Hide' : 'Details'}</Text>
                    </View>
                  </View>
                </Pressable>
                {o.status === 'PLACED' && <Countdown acceptBy={o.acceptBy} />}
                {open ? (<>
                {['ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(o.status) ? <ChatButton kind="PHARMACY" refId={o._id} label="Chat or Call Customer" compact /> : null}
                {o.riskFlags && o.riskFlags.length > 0 && (
                  <Text style={styles.risk}>Check before dispensing: {o.riskFlags.map((f) => f.detail || f.code).join(' · ')}</Text>
                )}
                {o.fulfilment === 'STAFF_PICKUP' && (
                  <Text style={styles.pickup}>
                    Nurse pickup for home visit{o.careVisit ? ` · ${String(o.careVisit.scheduledDate).slice(0, 10)} ${o.careVisit.scheduledTime}` : ''}. Pack and hand to the nurse.
                  </Text>
                )}
                {o.items.map((it, i) => {
                  const gone = it.status === 'UNAVAILABLE';
                  return (
                    <View key={i} style={styles.itemRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.item, gone && styles.itemGone]}>{it.quantity} × {it.name}</Text>
                        {it.substitutedFrom ? <Text style={styles.batch}>Substitute for {it.substitutedFrom.name} (customer agreed)</Text> : null}
                        {!gone && it.batches && it.batches.length > 0 && (
                          <Text style={styles.batch}>
                            Pick: {it.batches.map((b) => `${b.batchNumber} ×${b.quantity} (exp ${String(b.expiryDate).slice(0, 7)})`).join(', ')}
                          </Text>
                        )}
                      </View>
                      {gone ? <Text style={styles.goneTag}>Removed</Text> : it.substitution?.status === 'PENDING' ? (
                        <Text style={styles.goneTag}>Waiting: {it.substitution.name}</Text>
                      ) : editable ? (
                        <View style={{ alignItems: 'flex-end', gap: 6 }}>
                          {o.status === 'ACCEPTED' && (
                            <Pressable hitSlop={8} disabled={busy} onPress={() => suggestSubstitute(o, it.medicine, it.name)}>
                              <Text style={[styles.missingLink, { color: C.brand }]}>Substitute</Text>
                            </Pressable>
                          )}
                          <Pressable hitSlop={8} disabled={busy} onPress={() => markMissing(o, it.medicine, it.name)}>
                            <Text style={styles.missingLink}>Not available</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
                <Text style={styles.muted}>
                  ₹{o.amounts.total} · {o.paymentMode === 'COD' ? 'Cash on delivery' : `Online (${o.paymentStatus})`}
                  {o.requiresPrescription ? ' · Rx required' : ''}
                </Text>
                {o.deliveryAddress && <Text style={styles.muted}>{o.deliveryAddress.line1}, {o.deliveryAddress.pincode}</Text>}
                {o.deliveryAddress?.contactName ? (
                  // Ordered for someone else: hand it to (and call) the receiver.
                  <Pressable onPress={() => o.deliveryAddress?.contactPhone && Linking.openURL(`tel:${o.deliveryAddress.contactPhone}`)} accessibilityRole="button">
                    <Text style={[styles.muted, { color: C.brand, fontFamily: F.bold }]}>Deliver to {o.deliveryAddress.contactName}{o.deliveryAddress.contactPhone ? ' · Call' : ''}</Text>
                  </Pressable>
                ) : null}

                {needsRxCheck(o) && (
                  <RxPanel order={o} busy={busy} onVerify={(body) => run(o._id, () => api.vendorVerifyPrescription(o._id, body), 'Prescription verified.')} />
                )}
                {o.requiresPrescription && o.prescription?.verified && (
                  <Text style={styles.rxOk}>Prescription verified{o.prescription.prescriber?.name ? ` · ${o.prescription.prescriber.name}` : ''}</Text>
                )}
                {o.prescription?.key && !needsRxCheck(o) ? <OrderPrescription orderId={o._id} as="vendor" /> : null}

                {declining === o._id ? (
                  <View style={styles.reasons}>
                    <Text style={styles.reasonTitle}>{o.status === 'PLACED' ? 'Why reject?' : "Why can't you fulfil it?"}</Text>
                    <Text style={styles.reasonHint}>Missing just some items? Use "Not available" on those instead.</Text>
                    <View style={styles.chips}>
                      {DECLINE_REASONS.map((r) => (
                        <Pressable key={r.code} style={styles.chip} disabled={busy} onPress={() => decline(o, r.code)}>
                          <Text style={styles.chipText}>{r.label}</Text>
                        </Pressable>
                      ))}
                      <Pressable style={[styles.chip, styles.chipGhost]} onPress={() => setDeclining(null)}>
                        <Text style={[styles.chipText, { color: C.muted }]}>Back</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View style={styles.actions}>
                    {(NEXT_ACTIONS[o.status] || []).map((a) => {
                      // Packing waits for the pharmacist's prescription check.
                      const blocked = a.status === 'PREPARING' && o.requiresPrescription && !o.prescription?.verified;
                      return (
                        <Pressable key={a.status} disabled={busy || blocked} onPress={() => (a.status === 'DELIVERED' ? markDelivered(o) : run(o._id, () => api.vendorUpdateOrderStatus(o._id, a.status)))}
                          style={[styles.action, (busy || blocked) && { opacity: 0.5 }]}>
                          <Text style={styles.actionText}>{blocked ? 'Verify prescription first' : a.label}</Text>
                        </Pressable>
                      );
                    })}
                    {CAN_DECLINE.includes(o.status) && (
                      <Pressable disabled={busy} onPress={() => setDeclining(o._id)} style={[styles.action, styles.actionDanger, busy && { opacity: 0.5 }]}>
                        <Text style={[styles.actionText, styles.actionTextDanger]}>{o.status === 'PLACED' ? 'Reject' : "Can't fulfil"}</Text>
                      </Pressable>
                    )}
                  </View>
                )}
                </>) : null}
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  head: { paddingHorizontal: 16, paddingBottom: 8, gap: 2 },
  title: { fontFamily: F.display, fontSize: 28, color: C.ink },
  headSub: { fontFamily: F.semi, fontSize: 14, color: C.muted },
  banner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginHorizontal: 12, padding: 12, borderRadius: 14, backgroundColor: C.brandSoft },
  bannerText: { flex: 1, color: C.brandDark, fontSize: 13, fontFamily: F.medium },
  link: { color: C.brand, fontFamily: F.bold },
  error: { backgroundColor: C.roseSoft, color: C.roseInk, padding: 10, margin: 12, marginBottom: 0, borderRadius: 10, fontFamily: F.semi },
  good: { backgroundColor: C.brandSoft, color: C.brandDark, padding: 10, margin: 12, marginBottom: 0, borderRadius: 10, fontFamily: F.semi },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: C.border, gap: 4 },
  cardNew: { borderColor: C.brand, borderWidth: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  orderNo: { fontFamily: F.heavy, color: C.ink },
  status: { fontFamily: F.bold, color: C.brand, fontSize: 12 },
  countdown: { alignSelf: 'flex-start', backgroundColor: C.amberSoft, color: C.amber, fontFamily: F.heavy, fontSize: 12, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  itemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  item: { flex: 1, color: C.ink, fontFamily: F.medium },
  itemGone: { color: C.muted, textDecorationLine: 'line-through' },
  goneTag: { color: C.roseInk, fontFamily: F.bold, fontSize: 12 },
  missingLink: { color: C.roseInk, fontFamily: F.bold, fontSize: 12 },
  pickup: { backgroundColor: C.violetSoft, color: C.violet, padding: 8, borderRadius: 10, fontFamily: F.bold, fontSize: 12, overflow: 'hidden' },
  muted: { color: C.muted, fontSize: 13, fontFamily: F.medium },
  actions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  action: { backgroundColor: C.brand, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12 },
  actionDanger: { backgroundColor: C.card, borderWidth: 1, borderColor: C.rose },
  actionText: { color: C.onBrand, fontFamily: F.bold },
  actionTextDanger: { color: C.roseInk },
  reasons: { marginTop: 8, gap: 6 },
  reasonTitle: { fontFamily: F.heavy, color: C.ink },
  reasonHint: { fontFamily: F.medium, color: C.muted, fontSize: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.roseSoft },
  chipGhost: { backgroundColor: C.cardAlt },
  chipText: { fontFamily: F.bold, color: C.roseInk, fontSize: 13 },
  risk: { backgroundColor: C.amberSoft, color: C.amber, padding: 8, borderRadius: 10, fontFamily: F.bold, fontSize: 12, overflow: 'hidden' },
  batch: { color: C.muted, fontFamily: F.medium, fontSize: 12 },
  rxBox: { marginTop: 8, gap: 6, padding: 10, borderRadius: 12, backgroundColor: C.cardAlt },
  rxOk: { color: C.brand, fontFamily: F.bold, fontSize: 12, marginTop: 4 },
  rxBadge: { backgroundColor: C.amberSoft, color: C.amber, fontFamily: F.heavy, fontSize: 11, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  rxBadgeOk: { backgroundColor: C.mintSoft, color: C.mint, fontFamily: F.heavy, fontSize: 11, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  input: { backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.border, paddingLeft: 14, paddingRight: 14, paddingVertical: 10, color: C.ink, fontFamily: F.medium }
});
