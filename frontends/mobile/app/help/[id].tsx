import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Star } from 'lucide-react-native';
import type { SupportTicketView } from '@medrush/shared';
import { Text } from '@/lib/T';
import { api } from '@/lib/api';
import { appAlert } from '@/lib/dialog';
import { TextArea } from '@/lib/fields';
import { fmtClock, fmtStamp, inr, problem } from '@/lib/market';
import { Badge, Btn, Card, Meta, Note, Screen, Title, TopBar } from '@/lib/marketUI';
import { Skeleton, success } from '@/lib/motion';
import { CATEGORY_LABEL, STATUS_LABEL, isOpenTicket } from '@/lib/ticketOptions';
import { fmtWhen } from '@/lib/when';
import { C, F } from '@/lib/theme';

const RESOLUTION: Record<string, string> = {
  REFUND: 'Refund',
  WALLET_CREDIT: 'Nabz credit',
  REPLACEMENT: 'Replacement',
  CANCELLED: 'Order cancelled',
  INFO: 'Answered',
  NO_ACTION: 'No change needed'
};

/** One help request: what was reported, the conversation with support, and how it ended. */
export default function HelpTicket() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [t, setT] = useState<SupportTicketView | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [rating, setRating] = useState(0);

  const load = useCallback(() => {
    if (!id) return;
    api.myTicket(id).then((r) => { setT(r.ticket); setError(''); }).catch((e) => setError(problem(e).message));
  }, [id]);
  useFocusEffect(useCallback(() => { load(); const iv = setInterval(load, 20000); return () => clearInterval(iv); }, [load]));

  if (!t) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <TopBar title="Help request" />
        <View style={{ padding: 16, gap: 12 }}>{error ? <Note>{error}</Note> : <><Skeleton height={140} radius={20} /><Skeleton height={220} radius={20} /></>}</View>
      </View>
    );
  }

  const open = isOpenTicket(t.status);
  const send = async () => {
    if (!text.trim()) return;
    setBusy('reply');
    try { const r = await api.replyTicket(t._id, text.trim()); setT(r.ticket); setText(''); } catch (e) { appAlert('Couldn’t send', problem(e).message); } finally { setBusy(''); }
  };
  const close = async () => {
    setBusy('close');
    try { const r = await api.closeTicket(t._id, rating || undefined); setT(r.ticket); success(); } catch (e) { appAlert('Couldn’t close', problem(e).message); } finally { setBusy(''); }
  };

  return (
    <Screen header={<TopBar title={t.number} />} refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={C.brand} />}>
      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Title size={19}>{CATEGORY_LABEL[t.category]}</Title>
        </View>
        <View style={{ alignSelf: 'flex-start' }}><Badge tone={open ? 'amber' : 'green'} label={STATUS_LABEL[t.status]} /></View>
        <Meta>About {t.context.label || 'your order'} · reported {fmtStamp(t.createdAt)}</Meta>
        {open ? <Meta style={{ color: C.ink, fontFamily: F.bold }}>We’ll reply by {fmtWhen(t.dueAt)}</Meta> : null}
        {t.items.length ? <Meta>{t.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}</Meta> : null}
        {t.photos ? <Meta>{t.photos} photo{t.photos > 1 ? 's' : ''} attached</Meta> : null}
        <Pressable onPress={() => t.context.kind === 'PHARMACY_ORDER' && router.push({ pathname: '/order/[id]', params: { id: t.context.id } })} accessibilityRole="link">
          <Text style={s.link}>Open the order</Text>
        </Pressable>
      </Card>

      {t.resolution ? (
        <Card style={{ gap: 4 }}>
          <Title size={16}>{RESOLUTION[t.resolution.kind] || 'Resolved'}{t.resolution.amount ? ` · ${inr(t.resolution.amount)}` : ''}</Title>
          {t.resolution.note ? <Meta>{t.resolution.note}</Meta> : null}
          {t.resolution.kind === 'REFUND' ? <Meta>Refunds reach your account in 5–7 working days.</Meta> : null}
        </Card>
      ) : null}

      <Card style={{ gap: 10 }}>
        <Title size={16}>Messages</Title>
        {t.description ? <Bubble from="CUSTOMER" text={t.description} at={t.createdAt} /> : null}
        {t.messages.map((m, i) => <Bubble key={i} from={m.from} text={m.text} at={m.at} />)}
        {open ? (
          <View style={{ gap: 8 }}>
            <TextArea value={text} onChangeText={setText} maxLength={1000} placeholder="Write to support" minHeight={70} />
            <Btn small label={busy === 'reply' ? 'Sending…' : 'Send'} loading={busy === 'reply'} disabled={!text.trim()} onPress={send} />
          </View>
        ) : null}
      </Card>

      {t.status !== 'CLOSED' ? (
        <Card style={{ gap: 10 }}>
          <Title size={16}>{t.status === 'RESOLVED' ? 'How did we do?' : 'Sorted it out yourself?'}</Title>
          {t.status === 'RESOLVED' ? (
            <View style={{ flexDirection: 'row', gap: 6 }} accessibilityRole="adjustable" accessibilityLabel={`Rating ${rating} of 5`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Pressable key={n} onPress={() => setRating(n)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}>
                  <Star size={30} color={n <= rating ? C.gold : C.faint} fill={n <= rating ? C.gold : 'transparent'} />
                </Pressable>
              ))}
            </View>
          ) : null}
          <Btn small variant="ghost" label={busy === 'close' ? 'Closing…' : 'Close this request'} loading={busy === 'close'} onPress={close} />
        </Card>
      ) : t.rating ? <Meta>You rated this {t.rating} of 5. Thank you.</Meta> : null}
    </Screen>
  );
}

function Bubble({ from, text, at }: { from: 'CUSTOMER' | 'SUPPORT' | 'SYSTEM'; text: string; at: string }) {
  const mine = from === 'CUSTOMER';
  return (
    <View style={[s.bubble, mine ? s.mine : from === 'SYSTEM' ? s.system : s.theirs]}>
      {!mine ? <Text style={s.who}>{from === 'SYSTEM' ? 'Nabz' : 'Nabz support'}</Text> : null}
      <Text style={s.text}>{text}</Text>
      <Text style={s.at}>{fmtClock(at)}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  link: { fontFamily: F.bold, color: C.brand, fontSize: 14, paddingVertical: 4 },
  bubble: { maxWidth: '88%', padding: 12, borderRadius: 16, gap: 4 },
  mine: { alignSelf: 'flex-end', backgroundColor: C.brandSoft, borderBottomRightRadius: 4 },
  theirs: { alignSelf: 'flex-start', backgroundColor: C.cardAlt, borderBottomLeftRadius: 4 },
  system: { alignSelf: 'stretch', backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  who: { fontFamily: F.bold, fontSize: 12, color: C.muted },
  text: { fontFamily: F.medium, fontSize: 15, color: C.ink, lineHeight: 21 },
  at: { fontFamily: F.medium, fontSize: 11, color: C.muted, alignSelf: 'flex-end' }
});
