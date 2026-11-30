interface PaymentReferenceSource {
  display_reference?: string | null;
  internal_reference?: string | null;
  transaction_id?: string | null;
}

/**
 * Reference shown to people. The accounting-facing internal reference wins
 * over the processor transaction id (ch_..., pi_...), which stays technical.
 */
export const paymentReference = (payment: PaymentReferenceSource, fallback = ''): string =>
  payment.display_reference || payment.internal_reference || payment.transaction_id || fallback;
