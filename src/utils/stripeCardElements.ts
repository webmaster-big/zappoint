/**
 * Minimal typing + loader for Stripe.js v3, which the card form uses when a checkout is routed to
 * Stripe: three Elements (number, expiry, CVC) mounted inside the same field containers the other
 * processors use, and confirmCardPayment() to authorise the PaymentIntent the server created.
 * Stripe.js is always loaded from js.stripe.com (Stripe requires it; it is never bundled).
 */

export interface StripeElementChange {
  elementType: 'cardNumber' | 'cardExpiry' | 'cardCvc';
  empty: boolean;
  complete: boolean;
  error?: { message: string; code?: string };
  brand?: string;
}

export interface StripeCardElement {
  mount: (selector: string | HTMLElement) => void;
  destroy: () => void;
  on: (event: 'change' | 'focus' | 'blur' | 'ready', handler: (e: StripeElementChange) => void) => void;
}

interface StripeElements {
  create: (
    type: 'cardNumber' | 'cardExpiry' | 'cardCvc',
    options?: { style?: Record<string, Record<string, unknown>>; placeholder?: string; showIcon?: boolean; disableLink?: boolean },
  ) => StripeCardElement;
}

export interface StripeConfirmResult {
  paymentIntent?: { id: string; status: string };
  error?: { type: string; code?: string; decline_code?: string; message?: string };
}

export interface StripeInstance {
  elements: () => StripeElements;
  confirmCardPayment: (
    clientSecret: string,
    data: {
      payment_method: {
        card: StripeCardElement;
        billing_details?: {
          name?: string;
          email?: string;
          address?: { line1?: string; line2?: string; city?: string; state?: string; postal_code?: string; country?: string };
        };
      };
    },
  ) => Promise<StripeConfirmResult>;
}

declare global {
  interface Window {
    Stripe?: (publishableKey: string) => StripeInstance;
  }
}

let script: Promise<NonNullable<Window['Stripe']>> | null = null;
const instances = new Map<string, StripeInstance>();

export const loadStripe = async (publishableKey: string): Promise<StripeInstance> => {
  const cached = instances.get(publishableKey);
  if (cached) return cached;

  script ??= new Promise((resolve, reject) => {
    if (window.Stripe) return resolve(window.Stripe);
    const tag = document.createElement('script');
    tag.src = 'https://js.stripe.com/v3/';
    tag.async = true;
    tag.onload = () => (window.Stripe ? resolve(window.Stripe) : reject(new Error('Card form failed to load')));
    tag.onerror = () => {
      script = null;
      reject(new Error('Card form failed to load'));
    };
    document.head.appendChild(tag);
  });

  const instance = (await script)(publishableKey);
  instances.set(publishableKey, instance);
  return instance;
};

/** Stripe's brand names → the labels the Authorize.Net form shows under the card number. */
export const stripeBrandLabel = (brand?: string): string | null => {
  switch (brand) {
    case 'visa':
      return 'Visa';
    case 'mastercard':
      return 'Mastercard';
    case 'amex':
      return 'American Express';
    case 'discover':
      return 'Discover';
    case undefined:
    case '':
    case 'unknown':
      return null;
    default:
      return 'Unknown';
  }
};
