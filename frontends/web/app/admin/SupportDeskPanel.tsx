'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Ban, Bell, BellOff, Bike, CheckCircle2, Eye, IndianRupee, Inbox, PhoneCall, RefreshCw, Store, UserRound, Wallet, type LucideIcon } from 'lucide-react';
import type { DeskActionKind, DeskApproval, DeskResolution, DeskTicketDetail, DeskTicketRow, LiveAlarm, TicketCategory } from '@medrush/shared';
import { api } from '@/lib/api';
import { alertDialog, confirmDialog, promptDialog } from '../_components/Dialog';
import CallbacksPanel from './CallbacksPanel';

type Sensitive = (action: () => Promise<void>) => Promise<void>;
type Tab = 'requests' | 'board' | 'approvals' | 'callbacks';

const CATEGORY: Record<TicketCategory, string> = {
  WHERE_IS_ORDER: 'Where is my order', MISSING_ITEM: 'Item missing', WRONG_ITEM: 'Wrong item', DAMAGED_ITEM: 'Damaged item',
  RIDER_PROBLEM: 'Rider problem', PAYMENT_REFUND: 'Payment or refund', OTHER: 'Something else'
};
const STATUS: Record<string, string> = { OPEN: 'New', IN_PROGRESS: 'In progress', WAITING_CUSTOMER: 'Waiting for customer', RESOLVED: 'Resolved', CLOSED: 'Closed' };
const ALARM: Record<LiveAlarm['kind'], string> = {
  STORE_NOT_ACCEPTING: 'Store not accepting', NO_RIDER: 'No rider', RIDER_STOPPED: 'Rider stopped', LATE: 'Late order', REFUND_STUCK: 'Refund stuck', TICKET_OVERDUE: 'Request overdue', VISIT_STUCK: 'Visit stuck'
};
const ACTION_LABEL: Record<DeskActionKind, string> = { CANCEL: 'Cancel order', CHANGE_RIDER: 'Change rider', MOVE_STORE: 'Move to another store', REFUND: 'Refund', WALLET_CREDIT: 'Nabz credit' };
const RESOLUTIONS: Array<[DeskResolution, string]> = [['REFUND', 'Refunded'], ['WALLET_CREDIT', 'Nabz credit given'], ['REPLACEMENT', 'Replacement sent'], ['CANCELLED', 'Order cancelled'], ['INFO', 'Answered'], ['NO_ACTION', 'No change needed']];

const rupees = (n: number) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const stamp = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const waited = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`);
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/**
 * Support Desk: help requests from customers, the live board of orders that
 * need a person, actions waiting for approval, and call-back requests.
 * The server enforces access, refund limits and audit; this screen only works them.
 */
export default function SupportDeskPanel({ sensitive }: { sensitive: Sensitive }) {
  const [tab, setTab] = useState<Tab>('requests');
  const [openTicket, setOpenTicket] = useState<string | null>(null);
  const [badge, setBadge] = useState<{ alarms: number; approvals: number }>({ alarms: 0, approvals: 0 });

  const tabs: Array<[Tab, string, LucideIcon]> = [
    ['requests', 'Help requests', Inbox],
    ['board', `Live board${badge.alarms ? ` (${badge.alarms})` : ''}`, AlertTriangle],
    ['approvals', `Approvals${badge.approvals ? ` (${badge.approvals})` : ''}`, IndianRupee],
    ['callbacks', 'Call-backs', PhoneCall]
  ];

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="mk-chips" role="tablist" aria-label="Support desk">
        {tabs.map(([k, label, Icon]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className="mk-chip" aria-pressed={tab === k} onClick={() => setTab(k)}>
            <Icon size={14} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      {tab === 'requests' && <Requests sensitive={sensitive} openId={openTicket} onOpen={setOpenTicket} />}
      {tab === 'board' && <LiveBoard onCount={(n) => setBadge((b) => ({ ...b, alarms: n }))} onOpenTicket={(id) => { setOpenTicket(id); setTab('requests'); }} />}
      {tab === 'approvals' && <Approvals sensitive={sensitive} onCount={(n) => setBadge((b) => ({ ...b, approvals: n }))} />}
      {tab === 'callbacks' && <CallbacksPanel sensitive={sensitive} />}
    </div>
  );
}

// ── Help requests ──────────────────────────────────────────────────────────

function Requests({ sensitive, openId, onOpen }: { sensitive: Sensitive; openId: string | null; onOpen: (id: string | null) => void }) {
  const [filter, setFilter] = useState<'OPEN' | 'OVERDUE' | 'MINE' | 'RESOLVED'>('OPEN');
  const [rows, setRows] = useState<DeskTicketRow[] | null>(null);
  const [counts, setCounts] = useState({ open: 0, overdue: 0, mine: 0 });
  const [error, setError] = useState('');
  const load = useCallback(() => api.adminDeskTickets({
    status: filter === 'RESOLVED' ? 'RESOLVED' : 'OPEN', mine: filter === 'MINE', overdue: filter === 'OVERDUE'
  }).then((r) => { setRows(r.tickets); setCounts(r.counts); setError(''); }).catch((e) => { setError(message(e)); setRows([]); }), [filter]);
  useEffect(() => { setRows(null); load(); const iv = setInterval(load, 30000); return () => clearInterval(iv); }, [load]);

  if (openId) return <TicketView id={openId} sensitive={sensitive} onBack={() => { onOpen(null); load(); }} />;
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="mk-chips" role="group" aria-label="Show">
        {([['OPEN', `Open (${counts.open})`], ['OVERDUE', `Overdue (${counts.overdue})`], ['MINE', `Mine (${counts.mine})`], ['RESOLVED', 'Resolved']] as const).map(([k, label]) => (
          <button key={k} type="button" className="mk-chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
        ))}
        <button type="button" className="mk-chip" onClick={load} aria-label="Refresh"><RefreshCw size={14} aria-hidden="true" /></button>
      </div>
      {error && <p className="mk-note" role="alert">{error}</p>}
      {!rows && <div className="mk-skel" />}
      {rows && rows.length === 0 && <p className="mk-note neutral">{filter === 'OVERDUE' ? 'Nothing is overdue.' : 'No requests here.'}</p>}
      <div className="mk-list">
        {(rows || []).map((t) => (
          <button key={t._id} type="button" className="mk-card" onClick={() => onOpen(t._id)} style={{ padding: 14, display: 'grid', gap: 6, textAlign: 'left', cursor: 'pointer' }}>
            <div className="mk-row" style={{ flexWrap: 'wrap', gap: 8 }}>
              <p className="mk-title grow" style={{ fontSize: 16, margin: 0 }}>{CATEGORY[t.category]} · {t.context.label || 'order'}</p>
              {t.overdue && <span className="mk-badge red">Overdue</span>}
              <span className="mk-badge">{STATUS[t.status] || t.status}</span>
            </div>
            <p className="mk-meta" style={{ margin: 0 }}>
              {t.number} · {t.overdue ? `was due ${clock(t.dueAt)}` : t.status === 'RESOLVED' || t.status === 'CLOSED' ? `opened ${stamp(t.createdAt)}` : `reply by ${clock(t.dueAt)}`}
              {t.items ? ` · ${t.items} item${t.items > 1 ? 's' : ''}` : ''}{t.photos ? ` · ${t.photos} photo${t.photos > 1 ? 's' : ''}` : ''}{t.assignee ? ' · assigned' : ''}
            </p>
          </button>
        ))}
      </div>
    </div>
  );
}

function TicketView({ id, sensitive, onBack }: { id: string; sensitive: Sensitive; onBack: () => void }) {
  const [d, setD] = useState<DeskTicketDetail | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState('');
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const load = useCallback(() => api.adminDeskTicket(id).then((r) => { setD(r); setError(''); }).catch((e) => setError(message(e))), [id]);
  useEffect(() => { load(); }, [load]);

  if (!d) return <div style={{ display: 'grid', gap: 10 }}><button type="button" className="mk-btn ghost small" onClick={onBack}>Back</button>{error ? <p className="mk-note" role="alert">{error}</p> : <div className="mk-skel" />}</div>;
  const t = d.ticket;
  const o = d.order;
  const open = ['OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER'].includes(t.status);

  const run = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    try { await fn(); await load(); } catch (e) { setError(message(e)); } finally { setBusy(''); }
  };
  const send = () => text.trim() && run('reply', async () => { const r = await api.adminDeskReply(id, { text: text.trim(), internal }); setD(r); setText(''); });
  const reveal = (who: 'customer' | 'store' | 'rider') => sensitive(async () => {
    const r = await api.adminDeskReveal(id, who);
    setNumbers((n) => ({ ...n, [who]: r.phone }));
  });
  const act = async (kind: DeskActionKind) => {
    if (!o) return;
    let amount: number | undefined;
    if (kind === 'REFUND' || kind === 'WALLET_CREDIT') {
      const cap = kind === 'REFUND' ? o.refundableOnline : Number(o.amounts.originalTotal || o.amounts.total);
      const raw = await promptDialog({ title: ACTION_LABEL[kind], message: `${kind === 'REFUND' ? `Up to ${rupees(cap)} can be refunded to the customer's account.` : 'Added to the customer’s Nabz wallet; used on their next order.'}${d.money && d.money.leftForMe !== null ? ` You can give ${rupees(d.money.leftForMe)} more on this order without approval.` : ''}`, label: 'Amount (₹)', inputMode: 'numeric', pattern: /^\d{1,5}(\.\d{1,2})?$/, patternHint: 'Rupees, e.g. 120', confirmLabel: 'Next' });
      if (!raw) return;
      amount = Number(raw);
    } else {
      const sure = await confirmDialog({ title: `${ACTION_LABEL[kind]}?`, message: kind === 'CANCEL' ? 'The customer is refunded in full if they paid online. Medicines that left the store are not restocked.' : kind === 'MOVE_STORE' ? 'The order is offered to the next nearby store that has the items.' : 'The current rider is released and another is found.', confirmLabel: ACTION_LABEL[kind], danger: kind === 'CANCEL' });
      if (!sure) return;
    }
    const reason = await promptDialog({ title: 'Reason', message: 'Saved on the order and in the audit log.', label: 'Reason', placeholder: 'Strip crushed in transit, photo on ticket', minLength: 5, maxLength: 300 });
    if (!reason) return;
    await sensitive(async () => {
      const r = await api.adminDeskAction(o._id, { kind, amount, reason, ticketId: t._id });
      await alertDialog(r.status === 'PENDING_APPROVAL'
        ? { title: 'Sent for approval', message: `This is above your limit for this order. Someone with a higher limit will approve it (Approvals tab).` }
        : { title: 'Done', message: r.result || ACTION_LABEL[kind] });
      await load();
    });
  };
  const resolve = async () => {
    const pick = await promptDialog({ title: 'Resolve request', message: RESOLUTIONS.map(([, label], i) => `${i + 1}. ${label}`).join('   '), label: 'Number (1–6)', inputMode: 'numeric', pattern: /^[1-6]$/, patternHint: 'Enter 1 to 6', confirmLabel: 'Next' });
    if (!pick) return;
    const kind = RESOLUTIONS[Number(pick) - 1][0];
    const note = await promptDialog({ title: 'Note for the customer', label: 'Note', placeholder: 'We refunded ₹58 for the crushed strip.', maxLength: 300, minLength: 0 });
    if (note === null) return;
    await run('resolve', async () => { const r = await api.adminDeskResolve(id, { kind, note: note || undefined }); setD(r); });
  };

  const Party = ({ icon: Icon, title, name, phone, who, extra }: { icon: LucideIcon; title: string; name: string; phone: string; who: 'customer' | 'store' | 'rider'; extra?: string }) => (
    <div className="mk-card" style={{ padding: 12, display: 'grid', gap: 6 }}>
      <div className="mk-row"><span className="mk-tile"><Icon size={18} aria-hidden="true" /></span><div className="grow"><p className="mk-title" style={{ fontSize: 15, margin: 0 }}>{title}</p><p className="mk-meta" style={{ margin: 0 }}>{name}{extra ? ` · ${extra}` : ''}</p></div></div>
      {numbers[who]
        ? <a className="mk-btn small" href={`tel:${numbers[who]}`}><PhoneCall size={14} aria-hidden="true" /> Call {numbers[who]}</a>
        : <button type="button" className="mk-btn soft small" onClick={() => reveal(who)}><Eye size={14} aria-hidden="true" /> Show number ({phone})</button>}
    </div>
  );

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="mk-row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <button type="button" className="mk-btn ghost small" onClick={onBack}>Back to list</button>
        <h3 className="mk-title grow" style={{ margin: 0 }}>{t.number} · {CATEGORY[t.category]}</h3>
        {t.overdue && <span className="mk-badge red">Overdue</span>}
        <span className="mk-badge">{STATUS[t.status] || t.status}</span>
      </div>
      {error && <p className="mk-note" role="alert">{error}</p>}
      <p className="mk-meta" style={{ margin: 0 }}>Opened {stamp(t.createdAt)} · {open ? `reply by ${clock(t.dueAt)}` : t.resolution ? `resolved: ${t.resolution.kind.toLowerCase().replace('_', ' ')}${t.resolution.amount ? ` ${rupees(t.resolution.amount)}` : ''}` : ''}{t.rating ? ` · rated ${t.rating}/5` : ''}</p>

      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        {d.customer && <Party icon={UserRound} title="Customer" name={d.customer.name} phone={d.customer.phone} who="customer" />}
        {d.store && <Party icon={Store} title="Pharmacy" name={d.store.name} phone={d.store.phone} who="store" extra={d.store.area} />}
        {d.rider && <Party icon={Bike} title="Rider" name={d.rider.name} phone={d.rider.phone} who="rider" extra={d.rider.lastSeenAt ? `seen ${clock(d.rider.lastSeenAt)}` : 'location off'} />}
      </div>

      {(t.items.length > 0 || t.description || t.photos > 0) && (
        <section className="mk-card" style={{ padding: 14, display: 'grid', gap: 8 }}>
          <p className="mk-title" style={{ fontSize: 15, margin: 0 }}>What the customer reported</p>
          {t.items.length > 0 && <p className="mk-meta" style={{ margin: 0 }}>{t.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}</p>}
          {t.description && <p style={{ margin: 0 }}>“{t.description}”</p>}
          {t.photos > 0 && (
            <div className="mk-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {Array.from({ length: t.photos }, (_, n) => (
                <a key={n} href={api.adminDeskPhotoUrl(t._id, n)} target="_blank" rel="noopener noreferrer" className="mk-btn soft small">Photo {n + 1}</a>
              ))}
              <span className="mk-meta">Opening a photo is recorded.</span>
            </div>
          )}
        </section>
      )}

      <section className="mk-card" style={{ padding: 14, display: 'grid', gap: 8 }}>
        <p className="mk-title" style={{ fontSize: 15, margin: 0 }}>Conversation</p>
        {t.messages.map((m) => (
          <div key={m._id} style={{ justifySelf: m.from === 'CUSTOMER' ? 'start' : 'end', maxWidth: '85%', padding: '8px 12px', borderRadius: 12, background: m.internal ? 'var(--amber-soft, #fbeedb)' : m.from === 'CUSTOMER' ? 'var(--surface-2, #f1eaec)' : 'var(--brand-soft, #f8e4e8)' }}>
            <p className="mk-meta" style={{ margin: 0 }}>{m.internal ? 'Internal note' : m.from === 'CUSTOMER' ? 'Customer' : m.from === 'SYSTEM' ? 'Nabz' : 'Support'} · {clock(m.at)}</p>
            <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{m.text}</p>
          </div>
        ))}
        {open && (
          <div style={{ display: 'grid', gap: 8 }}>
            <label className="mk-label" htmlFor="desk-reply">{internal ? 'Internal note (the customer won’t see it)' : 'Reply to the customer'}</label>
            <textarea id="desk-reply" className="mk-textarea" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="mk-row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <label className="mk-row" style={{ gap: 6 }}><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note</label>
              <span className="grow" />
              {!t.assignee && <button type="button" className="mk-btn ghost small" onClick={() => run('assign', () => api.adminDeskAssign(id))}>Assign to me</button>}
              <button type="button" className="mk-btn small" disabled={!text.trim() || busy === 'reply'} onClick={send}>{busy === 'reply' ? 'Sending…' : internal ? 'Save note' : 'Send reply'}</button>
            </div>
          </div>
        )}
      </section>

      {o && (
        <section className="mk-card" style={{ padding: 14, display: 'grid', gap: 10 }}>
          <div className="mk-row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <p className="mk-title grow" style={{ fontSize: 15, margin: 0 }}>Order {o.orderNumber}</p>
            <span className="mk-badge">{o.status.toLowerCase().replace(/_/g, ' ')}</span>
            {o.coldChain && <span className="mk-badge red">Cold chain</span>}
          </div>
          <p className="mk-meta" style={{ margin: 0 }}>
            {o.paymentMode === 'COD' ? 'Cash on delivery' : `Paid online (${o.paymentStatus.toLowerCase().replace('_', ' ')})`} · total {rupees(o.amounts.total)}
            {o.paymentMode === 'PREPAID' ? ` · refundable ${rupees(o.refundableOnline)}` : ''}{o.eta?.promisedAt ? ` · promised ${clock(o.eta.promisedAt)}` : ''}
          </p>
          <p className="mk-meta" style={{ margin: 0 }}>{o.items.map((i) => `${i.name} × ${i.quantity}${i.status === 'UNAVAILABLE' ? ' (unavailable)' : ''}`).join(', ')}</p>
          {o.refunds.length > 0 && <p className="mk-meta" style={{ margin: 0 }}>Refunds: {o.refunds.map((r) => `${rupees(r.amount)} ${r.status.toLowerCase()}`).join(', ')}</p>}
          <details>
            <summary className="mk-meta">Timeline ({o.timeline.length})</summary>
            <ul className="mk-meta" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {o.timeline.slice().reverse().map((e, i) => <li key={i}>{stamp(e.at)} · {e.status.toLowerCase().replace(/_/g, ' ')}{e.note ? `: ${e.note}` : ''}</li>)}
            </ul>
          </details>
          {d.money && (
            <p className="mk-meta" style={{ margin: 0 }}>
              Given back on this order: {rupees(d.money.given)} · your limit {d.money.myLimit === null ? 'none (main admin)' : `${rupees(d.money.myLimit)} per order`}
            </p>
          )}
          <div className="mk-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {o.paymentMode === 'PREPAID' && o.refundableOnline > 0 && <button type="button" className="mk-btn soft small" onClick={() => act('REFUND')}><IndianRupee size={14} aria-hidden="true" /> Refund</button>}
            <button type="button" className="mk-btn soft small" onClick={() => act('WALLET_CREDIT')}><Wallet size={14} aria-hidden="true" /> Nabz credit</button>
            {o.canChangeRider && <button type="button" className="mk-btn ghost small" onClick={() => act('CHANGE_RIDER')}><Bike size={14} aria-hidden="true" /> Change rider</button>}
            {o.canMoveStore && <button type="button" className="mk-btn ghost small" onClick={() => act('MOVE_STORE')}><Store size={14} aria-hidden="true" /> Move store</button>}
            {o.canCancel && <button type="button" className="mk-btn ghost small" onClick={() => act('CANCEL')}><Ban size={14} aria-hidden="true" /> Cancel order</button>}
          </div>
          {d.actions.length > 0 && (
            <ul className="mk-meta" style={{ margin: 0, paddingLeft: 18 }}>
              {d.actions.map((a) => <li key={a._id}>{stamp(a.createdAt)} · {ACTION_LABEL[a.kind]}{a.amount ? ` ${rupees(a.amount)}` : ''} · {a.status.toLowerCase().replace('_', ' ')}{a.result ? ` (${a.result})` : ''} · “{a.reason}”</li>)}
            </ul>
          )}
        </section>
      )}

      {open && (
        <div className="mk-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="mk-btn small" onClick={resolve} disabled={busy === 'resolve'}><CheckCircle2 size={14} aria-hidden="true" /> Resolve</button>
        </div>
      )}
    </div>
  );
}

// ── Live board ─────────────────────────────────────────────────────────────

const alarmKey = (a: LiveAlarm) => `${a.kind}:${a.orderId || ''}:${a.ticketId || ''}:${a.visitId || ''}`;

function LiveBoard({ onCount, onOpenTicket }: { onCount: (n: number) => void; onOpenTicket: (id: string) => void }) {
  const [alarms, setAlarms] = useState<LiveAlarm[] | null>(null);
  const [at, setAt] = useState('');
  const [error, setError] = useState('');
  const [sound, setSound] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const audio = useRef<AudioContext | null>(null);

  const beep = useCallback(() => {
    const ctx = audio.current;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
  }, []);

  const load = useCallback(() => api.adminLiveBoard().then((r) => {
    setAlarms(r.alarms); setAt(r.at); setError(''); onCount(r.alarms.length);
    const keys = new Set(r.alarms.map(alarmKey));
    // Beep only for new red alarms (not for the ones already on screen when the board opened).
    if (seen.current && r.alarms.some((a) => a.severity === 'RED' && !seen.current!.has(alarmKey(a)))) beep();
    seen.current = keys;
  }).catch((e) => setError(message(e))), [beep, onCount]);
  useEffect(() => { load(); const iv = setInterval(load, 30000); return () => clearInterval(iv); }, [load]);

  const toggleSound = () => {
    if (sound) { setSound(false); audio.current?.close().catch(() => undefined); audio.current = null; return; }
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audio.current = new Ctx();
      setSound(true);
      beep();
    } catch { setError('This browser can’t play the alarm sound.'); }
  };

  const counts = useMemo(() => {
    const c = new Map<LiveAlarm['kind'], number>();
    for (const a of alarms || []) c.set(a.kind, (c.get(a.kind) || 0) + 1);
    return c;
  }, [alarms]);

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="mk-row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <p className="mk-meta grow" style={{ margin: 0 }}>Updates every 30 seconds{at ? ` · last ${clock(at)}` : ''}</p>
        <button type="button" className="mk-btn ghost small" onClick={toggleSound} aria-pressed={sound}>
          {sound ? <><Bell size={14} aria-hidden="true" /> Alarm sound on</> : <><BellOff size={14} aria-hidden="true" /> Turn on alarm sound</>}
        </button>
        <button type="button" className="mk-btn ghost small" onClick={load}><RefreshCw size={14} aria-hidden="true" /> Refresh</button>
      </div>
      <div className="mk-chips" aria-label="Alarms by kind">
        {(Object.keys(ALARM) as LiveAlarm['kind'][]).map((k) => <span key={k} className="mk-chip" aria-pressed={!!counts.get(k)}>{ALARM[k]}: {counts.get(k) || 0}</span>)}
      </div>
      {error && <p className="mk-note" role="alert">{error}</p>}
      {!alarms && <div className="mk-skel" />}
      {alarms && alarms.length === 0 && <p className="mk-note green">All clear. No order needs a person right now.</p>}
      <div className="mk-list">
        {(alarms || []).map((a) => (
          <article key={alarmKey(a)} className="mk-card" style={{ padding: 12, display: 'grid', gap: 4, borderLeft: `4px solid ${a.severity === 'RED' ? 'var(--danger, #b3261e)' : 'var(--warn, #a35d00)'}` }}>
            <div className="mk-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className={`mk-badge ${a.severity === 'RED' ? 'red' : ''}`}>{a.severity === 'RED' ? 'Urgent' : 'Watch'}</span>
              <p className="mk-title grow" style={{ fontSize: 15, margin: 0 }}>{ALARM[a.kind]}{a.orderNumber ? ` · ${a.orderNumber}` : ''}</p>
              <span className="mk-meta">{waited(a.minutes)}</span>
            </div>
            <p className="mk-meta" style={{ margin: 0 }}>{a.detail}</p>
            {a.ticketId && <button type="button" className="mk-btn soft small" style={{ justifySelf: 'start' }} onClick={() => onOpenTicket(a.ticketId!)}>Open request {a.ticketNumber}</button>}
          </article>
        ))}
      </div>
    </div>
  );
}

// ── Approvals ───────────────────────────────────────────────────────────────

function Approvals({ sensitive, onCount }: { sensitive: Sensitive; onCount: (n: number) => void }) {
  const [rows, setRows] = useState<DeskApproval[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.adminDeskApprovals().then((r) => { setRows(r.approvals); setError(''); onCount(r.approvals.length); }).catch((e) => { setError(message(e)); setRows([]); }), [onCount]);
  useEffect(() => { load(); }, [load]);

  const decide = async (a: DeskApproval, approve: boolean) => {
    const note = approve ? undefined : await promptDialog({ title: 'Why reject it?', label: 'Reason', minLength: 3, maxLength: 280 });
    if (!approve && !note) return;
    if (approve && !(await confirmDialog({ title: `Approve ${ACTION_LABEL[a.kind].toLowerCase()}${a.amount ? ` of ${rupees(a.amount)}` : ''}?`, message: `Order ${a.orderNumber || ''}. “${a.reason}”. It runs as soon as you approve.`, confirmLabel: 'Approve' }))) return;
    await sensitive(async () => {
      const r = await api.adminDeskDecide(a._id, approve, note || undefined);
      await alertDialog({ title: approve ? 'Approved' : 'Rejected', message: r.result || '' });
      await load();
    });
  };

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <p className="mk-meta" style={{ margin: 0 }}>Refunds and credit above someone’s limit wait here. You can’t approve your own, or more than your own limit.</p>
      {error && <p className="mk-note" role="alert">{error}</p>}
      {!rows && <div className="mk-skel" />}
      {rows && rows.length === 0 && <p className="mk-note neutral">Nothing is waiting for approval.</p>}
      <div className="mk-list">
        {(rows || []).map((a) => (
          <article key={a._id} className="mk-card" style={{ padding: 14, display: 'grid', gap: 6 }}>
            <p className="mk-title" style={{ fontSize: 16, margin: 0 }}>{ACTION_LABEL[a.kind]}{a.amount ? ` · ${rupees(a.amount)}` : ''} · {a.orderNumber || 'order'}</p>
            <p className="mk-meta" style={{ margin: 0 }}>Asked {stamp(a.createdAt)}{a.mine ? ' by you' : ''} · “{a.reason}”</p>
            <div className="mk-row" style={{ gap: 8 }}>
              <button type="button" className="mk-btn small" disabled={!a.canApprove} onClick={() => decide(a, true)}>Approve</button>
              <button type="button" className="mk-btn ghost small" disabled={a.mine} onClick={() => decide(a, false)}>Reject</button>
              {a.mine && <span className="mk-meta">Waiting for someone else</span>}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
