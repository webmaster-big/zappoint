export interface PaymentFeeRate {
  fee_support_id: number;
  fee_name: string;
  percent: number | string;
}

export interface PaymentFeeLine {
  fee_support_id: number;
  fee_name: string;
  percent: number;
  amount: number;
}

type FeeEntry = { fee_amount?: number | string | null };

type PaymentFeeSourceLine = {
  id?: number | null;
  type?: string | null;
  position?: number | null;
  total_amount: number | string;
  applied_fees?: FeeEntry[] | null;
  payment_fees?: PaymentFeeRate[] | null;
};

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

export const allocateCents = (total: number, weights: number[]): number[] => {
  if (weights.length === 0) return [];
  const sign = total < 0 ? -1 : 1;
  const amount = Math.abs(total);
  let parts = weights.map(weight => Math.max(0, Math.trunc(Number(weight) || 0)));
  let weightTotal = parts.reduce((sum, weight) => sum + weight, 0);
  if (weightTotal === 0) {
    parts = parts.map(() => 1);
    weightTotal = parts.length;
  }
  const remainders = parts.map(weight => (amount * weight) % weightTotal);
  const shares = parts.map((weight, index) => (amount * weight - remainders[index]) / weightTotal);
  let left = amount - shares.reduce((sum, share) => sum + share, 0);
  const byRemainder = remainders
    .map((remainder, index) => ({ remainder, index }))
    .sort((a, b) => b.remainder - a.remainder);
  for (const { index } of byRemainder) {
    if (left <= 0) break;
    shares[index] += 1;
    left -= 1;
  }
  return shares.map(share => (share === 0 ? 0 : sign * share));
};

export const paymentFeeLines = (
  lines: Array<{ weightCents: number; rates: PaymentFeeRate[] }>,
  amountNowCents: number,
  preFeeTotalCents: number,
  alreadyPaidCents: number,
): PaymentFeeLine[] => {
  const baseCents = Math.max(0, Math.min(amountNowCents, preFeeTotalCents - Math.max(0, alreadyPaidCents)));
  if (baseCents <= 0 || !lines.some(line => line.rates.length > 0)) return [];
  const shares = lines.length === 1 ? [baseCents] : allocateCents(baseCents, lines.map(line => line.weightCents));
  const fees = new Map<string, { fee_support_id: number; fee_name: string; percent: number; numerator: number }>();
  lines.forEach((line, index) => {
    const seen = new Set<string>();
    line.rates.forEach(rate => {
      const basisPoints = Math.round((Number(rate.percent) || 0) * 100);
      const key = `${String(rate.fee_name ?? '').trim().toLowerCase()}|${basisPoints}`;
      if (seen.has(key)) return;
      seen.add(key);
      const feeSupportId = Number(rate.fee_support_id);
      const fee = fees.get(key);
      if (!fee) {
        fees.set(key, { fee_support_id: feeSupportId, fee_name: rate.fee_name, percent: Number(rate.percent) || 0, numerator: shares[index] * basisPoints });
        return;
      }
      if (feeSupportId < fee.fee_support_id) {
        fee.fee_support_id = feeSupportId;
        fee.fee_name = rate.fee_name;
      }
      fee.numerator += shares[index] * basisPoints;
    });
  });
  return [...fees.values()]
    .map(fee => ({
      fee_support_id: fee.fee_support_id,
      fee_name: fee.fee_name,
      percent: fee.percent,
      amount: Math.floor((fee.numerator + 5000) / 10000) / 100,
    }))
    .filter(line => line.amount > 0)
    .sort((a, b) => a.fee_support_id - b.fee_support_id);
};

export const paymentFeesForSingle = (
  rates: PaymentFeeRate[] | null | undefined,
  apply: boolean,
  amountNow: number,
  orderTotal: number,
  orderFees: FeeEntry[] | null | undefined,
  alreadyPaid = 0,
): PaymentFeeLine[] => {
  if (!apply) return [];
  const preFeeTotalCents = toCents(amountBeforeFees(orderTotal, orderFees));
  return paymentFeeLines([{ weightCents: preFeeTotalCents, rates: rates ?? [] }], toCents(amountNow), preFeeTotalCents, toCents(alreadyPaid));
};

const lineTypeRank = (line: PaymentFeeSourceLine): number => (line.type === 'event' ? 1 : 0);

export const paymentFeesForOrder = (
  lines: PaymentFeeSourceLine[] | null | undefined,
  apply: boolean,
  amountNow: number,
  orderTotal: number,
  alreadyPaid = 0,
): PaymentFeeLine[] => {
  if (!apply) return [];
  const ordered = [...(lines ?? [])].sort((a, b) =>
    lineTypeRank(a) - lineTypeRank(b)
    || (a.id != null && b.id != null ? a.id - b.id : (a.position ?? 0) - (b.position ?? 0)));
  const preFeeTotalCents = toCents(amountBeforeFees(orderTotal, ordered.flatMap(line => line.applied_fees ?? [])));
  return paymentFeeLines(
    ordered.map(line => ({
      weightCents: toCents(amountBeforeFees(Number(line.total_amount), line.applied_fees)),
      rates: line.payment_fees ?? [],
    })),
    toCents(amountNow),
    preFeeTotalCents,
    toCents(alreadyPaid),
  );
};

export const withQuoteRates = <T extends { type?: string | null; entity_id?: number | null }>(
  lines: T[] | null | undefined,
  quoteLines: Array<{ type?: string | null; entity_id?: number | null; payment_fees?: PaymentFeeRate[] | null }> | null | undefined,
): Array<T & { payment_fees: PaymentFeeRate[] }> =>
  (lines ?? []).map(line => ({
    ...line,
    payment_fees: (quoteLines ?? []).find(quote => quote.type === line.type && Number(quote.entity_id) === Number(line.entity_id))?.payment_fees ?? [],
  }));

export const sumFeeLines = (lines: PaymentFeeLine[] | null | undefined): number =>
  (lines ?? []).reduce((sum, line) => sum + toCents(line.amount), 0) / 100;

export const feeLinesLabel = (lines: PaymentFeeLine[] | null | undefined): string => {
  const shown = lines ?? [];
  if (shown.length === 0) return '';
  if (shown.length === 1) return `${shown[0].fee_name} (${bookingFeePercentLabel(shown[0].percent)})`;
  return `fees (${shown.map(line => `${line.fee_name} ${bookingFeePercentLabel(line.percent)}`).join(', ')})`;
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
