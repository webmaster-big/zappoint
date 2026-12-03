export interface BookingFeeRate {
  percent: number;
  applies: boolean;
}

type FeeEntry = { fee_amount?: number | string | null };

const toCents = (amount: number | string | null | undefined): number => Math.round((Number(amount) || 0) * 100);

export const bookingFeeCents = (baseCents: number, percent: number): number => {
  const basisPoints = Math.round((Number(percent) || 0) * 100);
  if (baseCents <= 0 || basisPoints <= 0) return 0;
  return Math.floor((baseCents * basisPoints + 5000) / 10000);
};

export const amountBeforeFees = (orderTotal: number, fees: FeeEntry[] | null | undefined): number => {
  const feeCents = (fees ?? []).reduce((sum, fee) => sum + Math.max(0, toCents(fee?.fee_amount ?? 0)), 0);
  return Math.max(0, toCents(orderTotal) - feeCents) / 100;
};

export const bookingFeeFor = (
  rate: BookingFeeRate | null | undefined,
  amountNow: number,
  orderTotal: number,
  fees: FeeEntry[] | null | undefined,
  alreadyPaid = 0,
): number => {
  if (!rate?.applies || !(rate.percent > 0)) return 0;
  const baseCents = Math.max(0, Math.min(toCents(amountNow), toCents(amountBeforeFees(orderTotal, fees)) - Math.max(0, toCents(alreadyPaid))));
  return bookingFeeCents(baseCents, rate.percent) / 100;
};

export const withBookingFee = (amount: number, fee: number): number => (toCents(amount) + toCents(fee)) / 100;

export const bookingFeePercentLabel = (percent: number): string => `${Number((Number(percent) || 0).toFixed(2))}%`;

export const isBookingFeeChanged = (error: unknown): boolean =>
  (error as { response?: { data?: { error_code?: string } } })?.response?.data?.error_code === 'BOOKING_FEE_CHANGED';

export const bookingFeeRefundShare = (paymentAmount: number, paymentFee: number, refundAmount: number, alreadyRefunded = 0, feeAlreadyRefunded = 0): number => {
  const paymentCents = toCents(paymentAmount);
  const feeCents = toCents(paymentFee);
  const refundedCents = toCents(alreadyRefunded);
  const feeRefundedCents = toCents(feeAlreadyRefunded);
  const refundCents = toCents(refundAmount);
  const feeLeft = Math.max(0, feeCents - feeRefundedCents);
  if (feeLeft === 0 || paymentCents <= 0 || refundCents <= 0) return 0;
  const refundedAfter = refundedCents + refundCents;
  const feeRefundedAfter = refundedAfter >= paymentCents
    ? feeCents
    : Math.floor((2 * feeCents * refundedAfter + paymentCents) / (2 * paymentCents));
  return Math.max(0, Math.min(feeLeft, feeRefundedAfter - feeRefundedCents)) / 100;
};

export const netBookingFee = (payments: Array<{ status?: string | null; booking_fee?: number | string | null }> | null | undefined): number => {
  const cents = (payments ?? []).reduce((sum, payment) => {
    const fee = toCents(payment.booking_fee ?? 0);
    if (payment.status === 'completed') return sum + fee;
    if (payment.status === 'refunded') return sum - fee;
    return sum;
  }, 0);
  return Math.max(0, cents) / 100;
};

export const purchaseBookingFee = (purchase: {
  payments?: Array<{ status?: string | null; booking_fee?: number | string | null }> | null;
  order_booking_fee?: number | string | null;
} | null | undefined): number => (toCents(netBookingFee(purchase?.payments)) + Math.max(0, toCents(purchase?.order_booking_fee))) / 100;
