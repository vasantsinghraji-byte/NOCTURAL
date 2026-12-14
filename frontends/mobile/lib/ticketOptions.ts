import type { TicketCategory, TicketStatus } from '@medrush/shared';

/** What a customer can report about a medicine order, by where the order is. */
export function categoriesFor(status: string, hasRider: boolean): TicketCategory[] {
  if (['CANCELLED', 'REJECTED'].includes(status)) return ['PAYMENT_REFUND', 'OTHER'];
  if (['OUT_FOR_DELIVERY', 'DELIVERED'].includes(status)) {
    return [...(status === 'OUT_FOR_DELIVERY' ? ['WHERE_IS_ORDER' as const] : []), 'MISSING_ITEM', 'WRONG_ITEM', 'DAMAGED_ITEM', 'RIDER_PROBLEM', 'PAYMENT_REFUND', 'OTHER'];
  }
  return ['WHERE_IS_ORDER', ...(hasRider ? ['RIDER_PROBLEM' as const] : []), 'PAYMENT_REFUND', 'OTHER'];
}

export const CATEGORY_LABEL: Record<TicketCategory, string> = {
  WHERE_IS_ORDER: 'Where is my order?',
  MISSING_ITEM: 'An item is missing',
  WRONG_ITEM: 'Wrong item delivered',
  DAMAGED_ITEM: 'Item damaged, leaking or expired',
  RIDER_PROBLEM: 'Problem with the delivery partner',
  PAYMENT_REFUND: 'Payment or refund',
  OTHER: 'Something else'
};

export const needsItems = (c: TicketCategory) => c === 'MISSING_ITEM' || c === 'WRONG_ITEM' || c === 'DAMAGED_ITEM';
export const needsPhoto = (c: TicketCategory) => c === 'WRONG_ITEM' || c === 'DAMAGED_ITEM';
export const needsText = (c: TicketCategory) => c === 'OTHER';

export const STATUS_LABEL: Record<TicketStatus, string> = {
  OPEN: 'Received',
  IN_PROGRESS: 'Being looked at',
  WAITING_CUSTOMER: 'Waiting for your reply',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed'
};

export const isOpenTicket = (s: TicketStatus) => s === 'OPEN' || s === 'IN_PROGRESS' || s === 'WAITING_CUSTOMER';
