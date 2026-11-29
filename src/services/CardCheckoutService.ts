import axios from 'axios';
import { API_BASE_URL, getStoredUser } from '../utils/storage';
import type { CardProcessor, PaymentPayableType } from '../types/Payment.types';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = getStoredUser()?.token;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  } else {
    try {
      const customer = JSON.parse(localStorage.getItem('zapzone_customer') || 'null');
      if (customer?.token) config.headers.Authorization = `Bearer ${customer.token}`;
    } catch {
      // ignore unreadable storage
    }
  }
  return config;
});

export interface ProcessorAssignment {
  processor: CardProcessor;
  paypal?: { client_id: string | null; environment: 'sandbox' | 'live' };
}

/** Which card processor this checkout form uses (round-robin on the server, sticky per key). */
export const assignProcessor = async (locationId: number, routingKey: string): Promise<ProcessorAssignment> => {
  const { data } = await api.post<ProcessorAssignment>('/payments/processor-assignment', {
    location_id: locationId,
    routing_key: routingKey,
  });
  return data;
};

/**
 * The assigned processor failed before any money moved (its card form would not load, or the
 * payment could not be started): ask the server to move this checkout to the other processor.
 * The server allows this once per checkout and answers with the assignment to use either way.
 */
export const fallbackProcessor = async (
  routingKey: string,
  from: CardProcessor,
  cause: 'card_form_unavailable' | 'order_create_failed' | 'paypal_not_completed' = 'card_form_unavailable',
): Promise<ProcessorAssignment> => {
  const { data } = await api.post<ProcessorAssignment>('/payments/processor-assignment/fallback', { routing_key: routingKey, from, cause });
  return data;
};

/**
 * The checkout moved to the other processor because the first one failed before charging. The
 * card fields were swapped, so the customer has to type the card again; nothing was charged.
 * Pages treat it like any other failed (not unknown) payment.
 */
export class CardProcessorSwitchedError extends Error {
  constructor() {
    super('Your card was not charged. Please enter your card again to finish your purchase.');
    this.name = 'CardProcessorSwitchedError';
  }
}

/** The assignment the server moved this checkout to, when a failed request carries one. */
export const fallbackFromError = (error: unknown): ProcessorAssignment | null =>
  (error as { response?: { data?: { error_code?: string; fallback?: ProcessorAssignment } } })?.response?.data?.fallback ?? null;

export const createPayPalOrder = async (params: {
  routingKey: string;
  locationId: number;
  payableType: PaymentPayableType;
  payableId: number;
  amount: number;
  description?: string;
  /** card_button: PayPal's own "Debit or Credit Card" button; default: Card Fields. */
  flow?: 'card_fields' | 'card_button';
}): Promise<string> => {
  const { data } = await api.post<{ success: boolean; paypal_order_id: string; message?: string }>('/payments/paypal/orders', {
    routing_key: params.routingKey,
    location_id: params.locationId,
    payable_type: params.payableType,
    payable_id: params.payableId,
    amount: params.amount,
    description: params.description,
    flow: params.flow ?? 'card_fields',
  });
  if (!data.success || !data.paypal_order_id) {
    throw new Error(data.message || 'We could not start the card payment. No charges were made. Please try again.');
  }
  return data.paypal_order_id;
};
