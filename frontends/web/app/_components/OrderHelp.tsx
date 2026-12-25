'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ChevronRight, ImagePlus, LifeBuoy, X } from 'lucide-react';
import type { PharmacyOrder, SupportTicketView, TicketCategory, TicketStatus } from '@medrush/shared';
import { api } from '@/lib/api';
import { problem } from '@/lib/care';

// Same rules as the app (frontends/mobile/lib/ticketOptions.ts, unit-tested there).
export const CATEGORY_LABEL: Record<TicketCategory, string> = {
  WHERE_IS_ORDER: 'Where is my order?',
  MISSING_ITEM: 'An item is missing',
  WRONG_ITEM: 'Wrong item delivered',
  DAMAGED_ITEM: 'Item damaged, leaking or expired',
  RIDER_PROBLEM: 'Problem with the delivery partner',
  PAYMENT_REFUND: 'Payment or refund',
  OTHER: 'Something else'
};
export const STATUS_LABEL: Record<TicketStatus, string> = {
  OPEN: 'Received', IN_PROGRESS: 'Being looked at', WAITING_CUSTOMER: 'Waiting for your reply', RESOLVED: 'Resolved', CLOSED: 'Closed'
};
export const isOpenTicket = (s: TicketStatus) => s === 'OPEN' || s === 'IN_PROGRESS' || s === 'WAITING_CUSTOMER';

function categoriesFor(status: string, hasRider: boolean): TicketCategory[] {
  if (['CANCELLED', 'REJECTED'].includes(status)) return ['PAYMENT_REFUND', 'OTHER'];
  if (['OUT_FOR_DELIVERY', 'DELIVERED'].includes(status)) {
    return [...(status === 'OUT_FOR_DELIVERY' ? ['WHERE_IS_ORDER' as const] : []), 'MISSING_ITEM', 'WRONG_ITEM', 'DAMAGED_ITEM', 'RIDER_PROBLEM', 'PAYMENT_REFUND', 'OTHER'];
  }
  return ['WHERE_IS_ORDER', ...(hasRider ? ['RIDER_PROBLEM' as const] : []), 'PAYMENT_REFUND', 'OTHER'];
}
const needsItems = (c: TicketCategory) => c === 'MISSING_ITEM' || c === 'WRONG_ITEM' || c === 'DAMAGED_ITEM';
const needsPhoto = (c: TicketCategory) => c === 'WRONG_ITEM' || c === 'DAMAGED_ITEM';

/** "11:27 pm", "tomorrow, 11:27 pm" or "16 Dec, 11:27 pm" (India time). */
export function when(iso: string) {
  const d = new Date(iso);
  const fmt = (o: Intl.DateTimeFormatOptions) => d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...o });
  const day = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const time = fmt({ hour: 'numeric', minute: '2-digit' });
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 86400000);
  if (day(d) === day(today)) return time;
  if (day(d) === day(tomorrow)) return `tomorrow, ${time}`;
  return `${fmt({ day: 'numeric', month: 'short' })}, ${time}`;
}

type Photo = { name: string; key?: string; failed?: boolean };

/** "Need help with this order?" on the website, same flow as the app. */
export default function OrderHelp({ order }: { order: PharmacyOrder }) {
  const router = useRouter();
  const [tickets, setTickets] = useState<SupportTicketView[]>([]);
  const [category, setCategory] = useState<TicketCategory | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { api.myTickets(order._id).then((r) => setTickets(r.tickets)).catch(() => undefined); }, [order._id]);

  const options = categoriesFor(order.status, !!order.riderContact);
  const lines = order.items.filter((i) => i.status !== 'UNAVAILABLE');

  const addPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (photos.length >= 4) { setError('Up to 4 photos.'); return; }
    const entry: Photo = { name: `${file.name}-${Date.now()}` };
    setPhotos((p) => [...p, entry]);
    try {
      const up = await api.uploadTicketPhoto(file, file.name);
      setPhotos((p) => p.map((x) => (x.name === entry.name ? { ...x, key: up.key } : x)));
    } catch (e) {
      setPhotos((p) => p.map((x) => (x.name === entry.name ? { ...x, failed: true } : x)));
      setError(problem(e).message);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!category) return;
    setError('');
    const picked = Object.entries(qty).filter(([, n]) => n > 0).map(([medicine, quantity]) => ({ medicine, quantity }));
    const keys = photos.filter((p) => p.key).map((p) => p.key!);
    if (needsItems(category) && !picked.length) { setError('Tick the items with the problem.'); return; }
    if (photos.some((p) => !p.key && !p.failed)) { setError('Wait for the photos to finish uploading.'); return; }
    if (needsPhoto(category) && !keys.length) { setError('Add a photo of the item and its label.'); return; }
    if (category === 'OTHER' && text.trim().length < 10) { setError('Tell us what happened (a few words).'); return; }
    setBusy(true);
    try {
      const r = await api.createTicket({ context: { kind: 'PHARMACY_ORDER', id: order._id }, category, items: needsItems(category) ? picked : undefined, description: text.trim() || undefined, photos: keys.length ? keys : undefined });
      router.push(`/help/${r.ticket._id}`);
    } catch (err) { setError(problem(err).message); setBusy(false); }
  };

  return (
    <div className="card" style={{ marginTop: 12, display: 'grid', gap: 10 }}>
      <div className="mk-row">
        <span className="mk-tile"><LifeBuoy size={20} aria-hidden="true" /></span>
        <div className="grow">
          <h3 style={{ margin: 0 }}>Need help with this order?</h3>
          <p className="muted" style={{ margin: 0 }}>Tell us what went wrong. You’ll get a request number and a reply here.</p>
        </div>
      </div>
      {tickets.map((t) => (
        <Link key={t._id} href={`/help/${t._id}`} className="mk-card" style={{ padding: 12, display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'inherit' }}>
          <span className="grow"><b>{CATEGORY_LABEL[t.category]}</b><br /><span className="muted" style={{ fontSize: 13 }}>{t.number} · {isOpenTicket(t.status) ? `reply by ${when(t.dueAt)}` : STATUS_LABEL[t.status]}</span></span>
          <span className="pill">{STATUS_LABEL[t.status]}</span>
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      ))}

      {!category ? (
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 6 }}>
          <legend className="muted" style={{ marginBottom: 6 }}>What went wrong?</legend>
          {options.map((c) => (
            <button key={c} type="button" className="btn secondary" style={{ justifyContent: 'space-between', display: 'flex' }} onClick={() => { setCategory(c); setError(''); }}>
              {CATEGORY_LABEL[c]} <ChevronRight size={16} aria-hidden="true" />
            </button>
          ))}
        </fieldset>
      ) : (
        <form onSubmit={submit} style={{ display: 'grid', gap: 10 }}>
          <div className="row"><b>{CATEGORY_LABEL[category]}</b><button type="button" className="btn secondary" onClick={() => setCategory(null)}>Change</button></div>
          {category === 'WHERE_IS_ORDER' && <p className="muted" style={{ margin: 0 }}>We’ll check with the pharmacy and the delivery partner and reply here within 15 minutes.</p>}
          {needsItems(category) && (
            <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 6 }}>
              <legend><b>Which items?</b></legend>
              {lines.map((i) => {
                const id = String(i.medicine);
                const n = qty[id] || 0;
                return (
                  <label key={id} htmlFor={`help-item-${id}`} className="mk-card" style={{ padding: 10, display: 'flex', gap: 10, alignItems: 'center' }}>
                    <input id={`help-item-${id}`} type="checkbox" checked={n > 0} onChange={(e) => setQty((q) => ({ ...q, [id]: e.target.checked ? 1 : 0 }))} />
                    <span className="grow">{i.name} <span className="muted">· ordered {i.quantity}</span></span>
                    {n > 0 && i.quantity > 1 && (
                      <input aria-label={`How many ${i.name}`} type="number" min={1} max={i.quantity} value={n} style={{ width: 64 }}
                        onChange={(e) => setQty((q) => ({ ...q, [id]: Math.max(1, Math.min(i.quantity, Number(e.target.value) || 1)) }))} />
                    )}
                  </label>
                );
              })}
            </fieldset>
          )}
          {needsItems(category) && (
            <div style={{ display: 'grid', gap: 6 }}>
              <b>{needsPhoto(category) ? 'Photo of the item and its label (needed)' : 'Photo (optional)'}</b>
              <div className="row" style={{ flexWrap: 'wrap', gap: 6, justifyContent: 'flex-start' }}>
                {photos.map((p) => (
                  <span key={p.name} className="pill" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                    {p.failed ? 'Upload failed' : p.key ? 'Photo added' : 'Uploading…'}
                    <button type="button" aria-label="Remove photo" onClick={() => setPhotos((all) => all.filter((x) => x.name !== p.name))} style={{ border: 0, background: 'transparent', cursor: 'pointer' }}><X size={14} aria-hidden="true" /></button>
                  </span>
                ))}
              </div>
              <label className="btn secondary" htmlFor="help-photo" style={{ justifySelf: 'start', display: 'inline-flex', gap: 6 }}>
                <ImagePlus size={16} aria-hidden="true" /> Add a photo
                <input id="help-photo" type="file" accept="image/jpeg,image/png" hidden onChange={(e) => { addPhoto(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            </div>
          )}
          <label htmlFor="help-text"><b>{category === 'OTHER' ? 'What happened?' : 'Anything else we should know? (optional)'}</b></label>
          <textarea id="help-text" className="mk-textarea" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
          {error && <div className="error" role="alert">{error}</div>}
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send to support'}</button>
        </form>
      )}
    </div>
  );
}
