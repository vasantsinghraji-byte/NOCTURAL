'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import type { SupportTicketView } from '@medrush/shared';
import { api } from '@/lib/api';
import { problem } from '@/lib/care';
import { CATEGORY_LABEL, STATUS_LABEL, isOpenTicket, when } from '../../_components/OrderHelp';

const RESOLUTION: Record<string, string> = {
  REFUND: 'Refund', WALLET_CREDIT: 'Nabz credit', REPLACEMENT: 'Replacement', CANCELLED: 'Order cancelled', INFO: 'Answered', NO_ACTION: 'No change needed'
};

/** One help request on the website: what was reported, the conversation, how it ended. */
export default function HelpRequest() {
  const { id } = useParams<{ id: string }>();
  const [t, setT] = useState<SupportTicketView | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [rating, setRating] = useState(0);
  const load = useCallback(() => { if (id) api.myTicket(id).then((r) => { setT(r.ticket); setError(''); }).catch((e) => setError(problem(e).message)); }, [id]);
  useEffect(() => { load(); const iv = setInterval(load, 20000); return () => clearInterval(iv); }, [load]);

  if (!t) return error ? <div className="notice" style={{ marginTop: 20 }}>{error}</div> : <p className="muted" style={{ marginTop: 20 }}>Loading…</p>;
  const open = isOpenTicket(t.status);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy('reply');
    try { setT((await api.replyTicket(t._id, text.trim())).ticket); setText(''); } catch (err) { setError(problem(err).message); } finally { setBusy(''); }
  };
  const close = async () => {
    setBusy('close');
    try { setT((await api.closeTicket(t._id, rating || undefined)).ticket); } catch (err) { setError(problem(err).message); } finally { setBusy(''); }
  };

  return (
    <>
      <div className="row" style={{ marginTop: 16 }}>
        <div className="section-title" style={{ margin: 0 }}>{CATEGORY_LABEL[t.category]}</div>
        <span className="pill status-badge">{STATUS_LABEL[t.status]}</span>
      </div>
      <p className="muted">Request {t.number} · about {t.context.label || 'your order'} · reported {when(t.createdAt)}</p>
      {open && <p><b>We’ll reply by {when(t.dueAt)}</b></p>}
      {error && <div className="error" role="alert">{error}</div>}
      {t.items.length > 0 && <p className="muted">{t.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}</p>}
      {t.resolution && (
        <div className="notice">
          <b>{RESOLUTION[t.resolution.kind] || 'Resolved'}{t.resolution.amount ? ` · ₹${t.resolution.amount}` : ''}</b>
          {t.resolution.note && <div>{t.resolution.note}</div>}
          {t.resolution.kind === 'REFUND' && <div className="muted">Refunds reach your account in 5–7 working days.</div>}
        </div>
      )}

      <div className="card" style={{ marginTop: 12, display: 'grid', gap: 8 }}>
        <h3 style={{ margin: 0 }}>Messages</h3>
        {t.description && <Bubble from="CUSTOMER" text={t.description} at={t.createdAt} />}
        {t.messages.map((m, i) => <Bubble key={i} from={m.from} text={m.text} at={m.at} />)}
        {open && (
          <form onSubmit={send} style={{ display: 'grid', gap: 8 }}>
            <label htmlFor="help-reply" className="muted">Write to support</label>
            <textarea id="help-reply" className="mk-textarea" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
            <button className="btn" type="submit" disabled={!text.trim() || busy === 'reply'}>{busy === 'reply' ? 'Sending…' : 'Send'}</button>
          </form>
        )}
      </div>

      {t.status !== 'CLOSED' ? (
        <div className="card" style={{ marginTop: 12, display: 'grid', gap: 8 }}>
          <h3 style={{ margin: 0 }}>{t.status === 'RESOLVED' ? 'How did we do?' : 'Sorted it out yourself?'}</h3>
          {t.status === 'RESOLVED' && (
            <div role="radiogroup" aria-label="Rating" style={{ display: 'flex', gap: 4 }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => setRating(n)} style={{ border: 0, background: 'transparent', cursor: 'pointer' }}>
                  <Star size={28} fill={n <= rating ? 'currentColor' : 'none'} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
          <button className="btn secondary" onClick={close} disabled={busy === 'close'}>{busy === 'close' ? 'Closing…' : 'Close this request'}</button>
        </div>
      ) : t.rating ? <p className="muted">You rated this {t.rating} of 5. Thank you.</p> : null}

      <div style={{ marginTop: 14 }}>
        {t.context.kind === 'PHARMACY_ORDER' && <Link href={`/orders/${t.context.id}`} className="btn secondary">Back to the order</Link>}
      </div>
    </>
  );
}

function Bubble({ from, text, at }: { from: 'CUSTOMER' | 'SUPPORT' | 'SYSTEM'; text: string; at: string }) {
  const mine = from === 'CUSTOMER';
  return (
    <div className="mk-card" style={{ padding: '8px 12px', justifySelf: mine ? 'end' : 'start', maxWidth: '85%' }}>
      <div className="muted" style={{ fontSize: 12 }}>{mine ? 'You' : from === 'SYSTEM' ? 'Nabz' : 'Nabz support'} · {when(at)}</div>
      <div style={{ whiteSpace: 'pre-wrap' }}>{text}</div>
    </div>
  );
}
