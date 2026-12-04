
export const PAYMENT_TYPE = {
  BOOKING: 'booking',
  ATTRACTION_PURCHASE: 'attraction_purchase',
  EVENT_PURCHASE: 'event_purchase',
  TICKET_ORDER: 'ticket_order',
  GIFT_CARD: 'gift_card',
} as const;

export type PaymentPayableType = typeof PAYMENT_TYPE[keyof typeof PAYMENT_TYPE];

export interface BookingFeeLine {
  fee_support_id: number;
  fee_name: string;
  percent: string | number;
  amount: number;
}

export interface PaymentOpaqueData {
  dataDescriptor: string;
  dataValue: string;
}

export type CardProcessor = 'authorizenet' | 'paypal' | 'stripe';

export interface PaymentChargeRequest {
  location_id: number;
  /** Accept.js token; absent when the checkout was routed to PayPal Card Fields. */
  opaqueData?: PaymentOpaqueData;
  /** Which card driver produced this charge (ARCHITECTURE.md §7). */
  processor?: CardProcessor;
  /** Stable key of the processor assignment for this checkout form. */
  routing_key?: string;
  /** PayPal order approved by Card Fields; only with processor === 'paypal'. */
  paypal_order_id?: string;
  /** Stripe PaymentIntent authorised by Stripe.js; only with processor === 'stripe'. */
  stripe_payment_intent_id?: string;
  amount: number;
  order_id?: string;
  customer_id?: number;
  description?: string;
  customer?: {
    first_name?: string;
    last_name?: string;
    email?: string;
    phone?: string;
    address?: string;
    address2?: string; // Apartment, suite, unit number
    city?: string;
    state?: string;
    zip?: string;
    country?: string;
  };
  signature_image?: string; // base64 data URI of customer signature
  terms_accepted?: boolean; // Whether customer accepted Terms & Conditions
  payable_id?: number; // ID of booking or attraction purchase
  payable_type?: PaymentPayableType; // 'booking' | 'attraction_purchase'
  send_email?: boolean; // Whether to send confirmation email after successful charge
  qr_code?: string; // base64 data URI of QR code to include in email
  booking_fee?: number;
}

export interface LinkPayableRequest {
  payable_id: number;
  payable_type: PaymentPayableType;
}

export interface LinkPayableResponse {
  success: boolean;
  message: string;
  data: Payment;
  payable?: {
    id: number;
    amount_paid: number;
    total_amount: number;
    status: string;
  };
}

export interface PaymentChargeResponse {
  success: boolean;
  message: string;
  booking_fee?: number;
  charged_amount?: number;
  transaction_id?: string;
  auth_code?: string;
  payment?: Payment;
  email_sent?: boolean;
}

export interface PaymentBooking {
  id: number;
  reference_number?: string;
  guest_name?: string;
  guest_email?: string;
  guest_phone?: string;
  booking_date?: string;
  booking_time?: string;
  participants?: number;
  total_amount?: string | number;
  amount_paid?: string | number;
  status?: string;
  payment_status?: string;
  payment_method?: string;
  package_id?: number;
  location_id?: number;
  customer_id?: number;
  created_at?: string;
}

export interface PaymentAttractionPurchase {
  id: number;
  transaction_id?: string;
  guest_name?: string;
  guest_email?: string;
  guest_phone?: string;
  purchase_date?: string;
  quantity?: number;
  amount?: string | number;
  amount_paid?: string | number;
  status?: string;
  payment_method?: string;
  attraction_id?: number;
  location_id?: number;
  customer_id?: number;
  created_at?: string;
}

export interface PaymentEventPurchase {
  id: number;
  reference_number?: string;
  event_id?: number;
  guest_name?: string;
  guest_email?: string;
  guest_phone?: string;
  purchase_date?: string;
  purchase_time?: string;
  quantity?: number;
  total_amount?: string | number;
  amount_paid?: string | number;
  status?: string;
  payment_status?: string;
  payment_method?: string;
  location_id?: number;
  customer_id?: number;
  created_at?: string;
}

export type PaymentStatus = 'pending' | 'completed' | 'failed' | 'refunded' | 'voided';
export type PaymentMethod = 'card' | 'cash' | 'authorize.net' | 'in-store';

export interface PaymentTicketOrder {
  id: number;
  reference_number?: string;
  guest_name?: string | null;
  guest_email?: string | null;
  customer_name?: string;
  item_count?: number;
  ticket_count?: number;
  status?: string;
}

export interface Payment {
  id: number;
  payable_id?: number;
  payable_type?: PaymentPayableType;
  booking_id?: number;
  customer_id?: number;
  location_id: number;
  amount: number;
  booking_fee?: number | string | null;
  booking_fee_lines?: BookingFeeLine[] | null;
  reverses_payment_id?: number | null;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  transaction_id: string;
  internal_reference?: string | null;
  display_reference?: string | null;
  payment_id?: string;
  external_reference?: string | null;
  notes?: string;
  paid_at?: string;
  refunded_at?: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  booking?: PaymentBooking | null;
  attractionPurchase?: PaymentAttractionPurchase | null;
  attraction_purchase?: PaymentAttractionPurchase | null;
  eventPurchase?: PaymentEventPurchase | null;
  ticketOrder?: PaymentTicketOrder | null;
  ticket_order?: PaymentTicketOrder | null;
  event_purchase?: PaymentEventPurchase | null;
  customer?: {
    id: number;
    first_name: string;
    last_name: string;
    email?: string;
    phone?: string;
  } | null;
  location?: {
    id: number;
    name: string;
  } | null;
  payable?: PaymentBooking | PaymentAttractionPurchase | PaymentEventPurchase | null;
  signature_image?: string | null;
  terms_accepted?: boolean | null;
  card_last_four?: string | null;
  card_type?: string | null;
  card_label?: string | null;
}

export interface CreatePaymentRequest {
  external_reference?: string;
  payable_id?: number;
  payable_type?: PaymentPayableType;
  booking_id?: number;
  attraction_purchase_id?: number;
  customer_id?: number | null;
  amount: number;
  currency?: string;
  method: PaymentMethod;
  status?: PaymentStatus;
  notes?: string;
  payment_id?: string;
  location_id?: number;
  signature_image?: string; // base64 data URI of customer signature
  terms_accepted?: boolean; // Whether customer accepted Terms & Conditions
}

export interface PaymentFilters {
  payable_id?: number;
  payable_type?: PaymentPayableType;
  booking_id?: number;
  attraction_purchase_id?: number;
  event_purchase_id?: number;
  customer_id?: number;
  location_id?: number;
  status?: PaymentStatus;
  method?: PaymentMethod;
  start_date?: string;
  end_date?: string;
  per_page?: number;
  page?: number;
  sort_by?: 'created_at' | 'amount' | 'status' | 'method' | 'paid_at' | 'updated_at' | 'id' | 'deleted_at';
  sort_order?: 'asc' | 'desc';
}

export interface RefundRequest {
  amount?: number;
  notes?: string;
  cancel?: boolean;
}

export interface RefundResponse {
  success: boolean;
  message: string;
  data: {
    original_payment: Payment;
    refund_payment: Payment;
  };
  refund_transaction_id: string;
  refund_amount: number;
  booking_fee_refunded?: number;
  card_refund_amount?: number;
  total_refunded: number;
  remaining_balance: number;
  is_full_refund: boolean;
  payable_cancelled: boolean;
  payable: PaymentBooking | PaymentAttractionPurchase | PaymentEventPurchase | null;
}

export interface VoidResponse {
  success: boolean;
  message: string;
  data: {
    original_payment: Payment;
    void_payment: Payment;
  };
  void_amount: number;
  booking_fee_voided?: number;
  payable_cancelled: boolean;
  payable: PaymentBooking | PaymentAttractionPurchase | PaymentEventPurchase | null;
}

export interface RefundVoidedInsteadResponse extends VoidResponse {
  was_void_fallback: true;
}

export interface RefundErrorData {
  original_amount: number;
  total_already_refunded: number;
  max_refundable: number;
}

export interface ManualRefundRequest {
  amount?: number;
  notes: string;
  cancel?: boolean;
}

export interface ManualRefundResponse {
  success: boolean;
  message: string;
  data: {
    original_payment: Payment;
    refund_payment: Payment;
  };
  refund_amount: number;
  total_refunded: number;
  remaining_balance: number;
  is_full_refund: boolean;
  payable_cancelled: boolean;
}

export interface PaginatedPaymentsResponse {
  success: boolean;
  data: {
    payments: Payment[];
    pagination: {
      current_page: number;
      last_page: number;
      per_page: number;
      total: number;
    };
  };
}

export interface PaymentApiResponse<T = any> {
  success: boolean;
  message: string;
  data?: T;
}

export interface AcceptJSAuthData {
  clientKey: string;
  apiLoginID: string;
}

export interface AcceptJSCardData {
  cardNumber: string;
  month: string;
  year: string;
  cardCode: string;
}

export interface AcceptJSSecureData {
  authData: AcceptJSAuthData;
  cardData: AcceptJSCardData;
}

export interface AcceptJSResponse {
  opaqueData: PaymentOpaqueData;
  messages: {
    resultCode: string;
    message: Array<{
      code: string;
      text: string;
    }>;
  };
}

declare global {
  interface Window {
    Accept?: {
      dispatchData: (
        secureData: AcceptJSSecureData,
        callback: (response: AcceptJSResponse) => void
      ) => void;
    };
  }
}
