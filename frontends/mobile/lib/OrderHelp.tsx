import { useCallback, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Camera, ChevronRight, ImagePlus, LifeBuoy, X } from 'lucide-react-native';
import type { PharmacyOrder, SupportTicketView, TicketCategory } from '@medrush/shared';
import { Text } from '@/lib/T';
import { api } from './api';
import { TextArea } from './fields';
import { fmtClock, problem } from './market';
import { Badge, BottomSheet, Btn, Card, Meta, Stepper, Title, mk } from './marketUI';
import { success } from './motion';
import { CATEGORY_LABEL, STATUS_LABEL, categoriesFor, isOpenTicket, needsItems, needsPhoto, needsText } from './ticketOptions';
import { C, F } from './theme';
import { fmtWhen } from './when';
import { uploadFile } from './upload';

type Photo = { uri: string; key?: string; failed?: boolean };

/**
 * "Need help with this order?": the customer picks what went wrong, adds the
 * items (and a photo for wrong or damaged ones), and gets a request number to
 * follow (app/help/[id].tsx). Open requests on this order are listed first.
 */
export function OrderHelp({ order }: { order: PharmacyOrder }) {
  const [tickets, setTickets] = useState<SupportTicketView[]>([]);
  const [picking, setPicking] = useState<TicketCategory | null>(null);
  const [menu, setMenu] = useState(false);

  useFocusEffect(useCallback(() => {
    api.myTickets(order._id).then((r) => setTickets(r.tickets)).catch(() => undefined);
  }, [order._id]));

  const options = categoriesFor(order.status, !!order.riderContact);
  const open = tickets.filter((t) => isOpenTicket(t.status));

  return (
    <Card style={{ gap: 10 }}>
      <View style={mk.row}>
        <View style={mk.tile}><LifeBuoy size={22} color={C.brand} /></View>
        <View style={{ flex: 1 }}>
          <Title size={17}>Need help with this order?</Title>
          <Meta>Tell us what went wrong. You’ll get a request number and a reply here.</Meta>
        </View>
      </View>
      {tickets.map((t) => (
        <Pressable key={t._id} onPress={() => router.push({ pathname: '/help/[id]', params: { id: t._id } })} style={s.ticket} accessibilityRole="button"
          accessibilityLabel={`Request ${t.number}: ${CATEGORY_LABEL[t.category]}, ${STATUS_LABEL[t.status]}`}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.ticketTitle}>{CATEGORY_LABEL[t.category]}</Text>
            <Meta>{t.number} · {isOpenTicket(t.status) ? `reply by ${fmtWhen(t.dueAt)}` : STATUS_LABEL[t.status]}</Meta>
          </View>
          <Badge tone={isOpenTicket(t.status) ? 'amber' : 'green'} label={STATUS_LABEL[t.status]} />
          <ChevronRight size={18} color={C.muted} />
        </Pressable>
      ))}
      <Btn small variant={open.length ? 'ghost' : 'soft'} label={open.length ? 'Report another problem' : 'Get help'} onPress={() => setMenu(true)} />

      <BottomSheet visible={menu} onClose={() => setMenu(false)} title="What went wrong?">
        <View style={{ gap: 8 }}>
          {options.map((c) => (
            <Pressable key={c} style={s.option} onPress={() => { setMenu(false); setTimeout(() => setPicking(c), 250); }} accessibilityRole="button">
              <Text style={s.optionText}>{CATEGORY_LABEL[c]}</Text>
              <ChevronRight size={18} color={C.muted} />
            </Pressable>
          ))}
        </View>
      </BottomSheet>

      {picking ? (
        <ReportSheet order={order} category={picking} onClose={() => setPicking(null)}
          onDone={(t) => { setPicking(null); setTickets((all) => [t, ...all.filter((x) => x._id !== t._id)]); router.push({ pathname: '/help/[id]', params: { id: t._id } }); }} />
      ) : null}
    </Card>
  );
}

function ReportSheet({ order, category, onClose, onDone }: { order: PharmacyOrder; category: TicketCategory; onClose: () => void; onDone: (t: SupportTicketView) => void }) {
  const lines = order.items.filter((i) => i.status !== 'UNAVAILABLE');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const itemsNeeded = needsItems(category);
  const photoNeeded = needsPhoto(category);

  const addPhoto = async (camera: boolean) => {
    setErr('');
    if (photos.length >= 4) { setErr('Up to 4 photos.'); return; }
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) { setErr('Allow camera access, or choose a photo from your gallery.'); return; }
    const r = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    const entry: Photo = { uri: a.uri };
    setPhotos((p) => [...p, entry]);
    try {
      const up = await api.uploadTicketPhoto(uploadFile(a.uri, a.fileName || 'item.jpg', a.mimeType || 'image/jpeg'), a.fileName || 'item.jpg');
      setPhotos((p) => p.map((x) => (x.uri === a.uri ? { ...x, key: up.key } : x)));
    } catch (e) {
      setPhotos((p) => p.map((x) => (x.uri === a.uri ? { ...x, failed: true } : x)));
      setErr(problem(e).message);
    }
  };

  const picked = Object.entries(qty).filter(([, n]) => n > 0).map(([medicine, quantity]) => ({ medicine, quantity }));
  const submit = async () => {
    setErr('');
    if (itemsNeeded && !picked.length) { setErr('Tick the items with the problem.'); return; }
    const keys = photos.filter((p) => p.key).map((p) => p.key!);
    if (photos.some((p) => !p.key && !p.failed)) { setErr('Wait for the photos to finish uploading.'); return; }
    if (photoNeeded && !keys.length) { setErr('Add a photo of the item and its label.'); return; }
    if (needsText(category) && text.trim().length < 10) { setErr('Tell us what happened (a few words).'); return; }
    setBusy(true);
    try {
      const r = await api.createTicket({ context: { kind: 'PHARMACY_ORDER', id: order._id }, category, items: itemsNeeded ? picked : undefined, description: text.trim() || undefined, photos: keys.length ? keys : undefined });
      success();
      onDone(r.ticket);
    } catch (e) { setErr(problem(e).message); } finally { setBusy(false); }
  };

  return (
    <BottomSheet visible onClose={onClose} title={CATEGORY_LABEL[category]}>
      <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">
        {category === 'WHERE_IS_ORDER' ? <Meta>We’ll check with the pharmacy and the delivery partner and reply here within 15 minutes.</Meta> : null}
        {itemsNeeded ? (
          <View style={{ gap: 8 }}>
            <Text style={s.label}>Which items?</Text>
            {lines.map((i) => {
              const id = String(i.medicine);
              const n = qty[id] || 0;
              return (
                <View key={id} style={[s.itemRow, n > 0 && s.itemOn]}>
                  <Pressable style={{ flex: 1 }} onPress={() => setQty((q) => ({ ...q, [id]: n > 0 ? 0 : 1 }))} accessibilityRole="checkbox" accessibilityState={{ checked: n > 0 }}>
                    <Text style={s.itemName} numberOfLines={2}>{i.name}</Text>
                    <Meta>Ordered {i.quantity}</Meta>
                  </Pressable>
                  {n > 0 && i.quantity > 1 ? <Stepper value={n} min={1} max={i.quantity} onChange={(v) => setQty((q) => ({ ...q, [id]: v }))} /> : null}
                </View>
              );
            })}
          </View>
        ) : null}
        {itemsNeeded ? (
          <View style={{ gap: 8 }}>
            <Text style={s.label}>{photoNeeded ? 'Photo of the item and its label (needed)' : 'Photo (optional)'}</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {photos.map((p) => (
                <View key={p.uri} style={s.thumbWrap}>
                  <Image source={{ uri: p.uri }} style={[s.thumb, p.failed && { opacity: 0.4 }]} accessibilityLabel={p.failed ? 'Photo failed to upload' : p.key ? 'Photo added' : 'Photo uploading'} />
                  <Pressable style={s.thumbX} onPress={() => setPhotos((all) => all.filter((x) => x.uri !== p.uri))} accessibilityLabel="Remove photo" hitSlop={8}><X size={14} color="#ffffff" /></Pressable>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Btn small variant="soft" icon={Camera} label="Take photo" onPress={() => addPhoto(true)} style={{ flex: 1 }} />
              <Btn small variant="ghost" icon={ImagePlus} label="From gallery" onPress={() => addPhoto(false)} style={{ flex: 1 }} />
            </View>
          </View>
        ) : null}
        <View style={{ gap: 6 }}>
          <Text style={s.label}>{needsText(category) ? 'What happened?' : 'Anything else we should know? (optional)'}</Text>
          <TextArea value={text} onChangeText={setText} maxLength={1000} placeholder="Write here" minHeight={80} />
        </View>
        {err ? <Text style={s.err} accessibilityLiveRegion="polite">{err}</Text> : null}
        <Btn label={busy ? 'Sending…' : 'Send to support'} loading={busy} onPress={submit} />
      </ScrollView>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  ticket: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: C.cardAlt },
  ticketTitle: { fontFamily: F.bold, fontSize: 15, color: C.ink },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, paddingHorizontal: 14, borderRadius: 14, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, minHeight: 52 },
  optionText: { fontFamily: F.bold, fontSize: 15, color: C.ink, flex: 1 },
  label: { fontFamily: F.bold, fontSize: 14, color: C.ink },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card },
  itemOn: { borderColor: C.brand, backgroundColor: C.brandSoft },
  itemName: { fontFamily: F.bold, fontSize: 14, color: C.ink },
  thumbWrap: { width: 72, height: 72 },
  thumb: { width: 72, height: 72, borderRadius: 12, backgroundColor: C.cardAlt },
  thumbX: { position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  err: { fontFamily: F.semi, fontSize: 13, color: C.rose }
});
