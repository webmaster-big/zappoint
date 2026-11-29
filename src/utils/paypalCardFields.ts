/**
 * Minimal typing + loaders for the two PayPal SDKs the card form uses (ARCHITECTURE.md §14.2):
 *  - JS SDK v6 (`web-sdk/v6/core`): decides which card experience the account gets
 *    (`advanced_cards` vs `card`) and runs guest payments, PayPal's card form rendered inline
 *    under its "Debit or Credit Card" button, for accounts without Advanced Card Payments
 *    (e.g. the Brazilian account);
 *  - JS SDK v4 `card-fields`: hosted fields inside our own form, when the account has them.
 * No "Pay with PayPal" button is ever rendered.
 */

export interface PayPalFieldState {
  isFocused: boolean;
  isEmpty: boolean;
  isValid: boolean;
  isPotentiallyValid: boolean;
}

export interface PayPalCardFieldsState {
  cards?: { type?: string; niceType?: string }[];
  emittedBy?: 'number' | 'expiry' | 'cvv' | 'name';
  isFormValid: boolean;
  errors?: string[];
  fields: {
    cardNumberField?: PayPalFieldState;
    cardExpiryField?: PayPalFieldState;
    cardCvvField?: PayPalFieldState;
  };
}

interface PayPalField {
  render: (container: string | HTMLElement) => Promise<void>;
  close?: () => Promise<void>;
}

export interface PayPalCardFieldsInstance {
  isEligible: () => boolean;
  NumberField: (opts?: { placeholder?: string }) => PayPalField;
  ExpiryField: (opts?: { placeholder?: string }) => PayPalField;
  CVVField: (opts?: { placeholder?: string }) => PayPalField;
  submit: (opts?: { billingAddress?: Record<string, string | undefined> }) => Promise<void>;
  getState?: () => Promise<PayPalCardFieldsState>;
}

interface PayPalNamespace {
  CardFields: (opts: {
    createOrder: () => Promise<string>;
    onApprove: (data: { orderID: string }) => void | Promise<void>;
    onError: (err: unknown) => void;
    style?: Record<string, Record<string, string>>;
    inputEvents?: {
      onChange?: (state: PayPalCardFieldsState) => void;
      onFocus?: (state: PayPalCardFieldsState) => void;
      onBlur?: (state: PayPalCardFieldsState) => void;
    };
  }) => PayPalCardFieldsInstance;
}

declare global {
  interface Window {
    paypal?: PayPalNamespace;
  }
}

let loaded: { clientId: string; promise: Promise<PayPalNamespace> } | null = null;

export const loadPayPalCardFields = (clientId: string): Promise<PayPalNamespace> => {
  if (loaded && loaded.clientId === clientId) return loaded.promise;

  const promise = new Promise<PayPalNamespace>((resolve, reject) => {
    const params = new URLSearchParams({
      'client-id': clientId,
      components: 'card-fields',
      currency: 'USD',
      intent: 'capture',
    });
    const script = document.createElement('script');
    script.src = `https://www.paypal.com/sdk/js?${params.toString()}`;
    script.async = true;
    script.onload = () => (window.paypal ? resolve(window.paypal) : reject(new Error('Card form failed to load')));
    script.onerror = () => {
      loaded = null;
      reject(new Error('Card form failed to load'));
    };
    document.head.appendChild(script);
  });

  loaded = { clientId, promise };
  return promise;
};

/** Same names `getCardType` returns for the Authorize.Net form, so the hint under the field reads identically. */
export const cardTypeLabel = (paypalType?: string): string | null => {
  switch ((paypalType || '').toLowerCase()) {
    case 'visa':
      return 'Visa';
    case 'mastercard':
    case 'master-card':
      return 'Mastercard';
    case 'american-express':
    case 'amex':
      return 'American Express';
    case 'discover':
      return 'Discover';
    case '':
      return null;
    default:
      return 'Unknown';
  }
};

// ---------------------------------------------------------------------------------------------
// JS SDK v6

export interface PayPalGuestSession {
  /** Must run inside the click on <paypal-basic-card-button>; the order may resolve later. */
  start: (options: { presentationMode: 'auto'; targetElement?: HTMLElement }, order: Promise<{ orderId: string }>) => Promise<void>;
}

export interface PayPalWebSdkInstance {
  findEligibleMethods: (opts: { currencyCode: string }) => Promise<{ isEligible: (method: string) => boolean }>;
  createPayPalGuestOneTimePaymentSession: (opts: {
    onApprove: (data: { orderId: string }) => void | Promise<void>;
    onComplete: () => void;
    onCancel?: () => void;
    onError?: (err: unknown) => void;
    onWarn?: (data: unknown) => void;
  }) => Promise<PayPalGuestSession>;
}

interface PayPalWebSdkNamespace {
  createInstance: (opts: { clientId: string; components: string[]; pageType?: string }) => Promise<PayPalWebSdkInstance>;
}

let webSdk: { environment: string; promise: Promise<PayPalWebSdkNamespace> } | null = null;

export const loadPayPalWebSdk = (environment: 'sandbox' | 'live'): Promise<PayPalWebSdkNamespace> => {
  if (webSdk && webSdk.environment === environment) return webSdk.promise;

  const promise = new Promise<PayPalWebSdkNamespace>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = environment === 'live' ? 'https://www.paypal.com/web-sdk/v6/core' : 'https://www.sandbox.paypal.com/web-sdk/v6/core';
    script.async = true;
    script.onload = () => {
      const ns = (window as unknown as { paypal?: PayPalWebSdkNamespace }).paypal;
      if (!ns?.createInstance) {
        reject(new Error('Card form failed to load'));
        return;
      }
      // v6 keeps working through this reference; the global is left to the v4 Card Fields loader.
      (window as unknown as { paypal?: unknown }).paypal = undefined;
      resolve(ns);
    };
    script.onerror = () => {
      webSdk = null;
      reject(new Error('Card form failed to load'));
    };
    document.head.appendChild(script);
  });

  webSdk = { environment, promise };
  return promise;
};
