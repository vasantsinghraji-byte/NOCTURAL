import type { DeliveryQuote } from './types';

export interface DeliveryFeeExtra { label: 'busy-hours fee' | 'late-night fee'; amount: number }

/**
 * The extra charges inside a delivery fee, for the "Includes ₹20 late-night fee"
 * note under the bill. The quote's breakdown lists busy-hours and night charges
 * even when the fee is waived (Nabz Plus), so the note shows only when the
 * customer actually pays a fee: "FREE" next to "Includes ₹20" contradicted itself.
 */
export function deliveryFeeExtras(quote: Pick<DeliveryQuote, 'deliveryFee' | 'breakdown'> | null | undefined): DeliveryFeeExtra[] {
  if (!quote || !(quote.deliveryFee > 0)) return [];
  const extras: DeliveryFeeExtra[] = [];
  if (quote.breakdown.surgeAmount > 0) extras.push({ label: 'busy-hours fee', amount: quote.breakdown.surgeAmount });
  if (quote.breakdown.nightSurcharge > 0) extras.push({ label: 'late-night fee', amount: quote.breakdown.nightSurcharge });
  return extras;
}
