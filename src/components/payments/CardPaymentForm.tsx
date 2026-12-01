import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  assignProcessor,
  CardProcessorSwitchedError,
  createPayPalOrder,
  createStripeIntent,
  fallbackFromError,
  fallbackProcessor,
  type FallbackCause,
  type ProcessorAssignment,
} from '../../services/CardCheckoutService';
import { chargePayment, getCardType, isTestCardNumber, tokenizeCard, validateCardNumber } from '../../services/PaymentService';
import type { CardProcessor, PaymentChargeRequest, PaymentChargeResponse, PaymentPayableType } from '../../types/Payment.types';
import { clearStickyCheckoutKey, newCheckoutKey, stickyCheckoutKey } from '../../utils/checkoutKey';
import {
  cardTypeLabel,
  loadPayPalCardFields,
  loadPayPalWebSdk,
  type PayPalCardFieldsInstance,
  type PayPalCardFieldsState,
  type PayPalGuestSession,
} from '../../utils/paypalCardFields';
import { loadStripe, stripeBrandLabel, type StripeCardElement, type StripeConfirmResult, type StripeElementChange, type StripeInstance } from '../../utils/stripeCardElements';

/**
 * One card form for every online checkout (ARCHITECTURE.md §14).
 *
 * The server assigns a processor when the form mounts (round-robin, §7). Behind the exact same
 * markup, the form then runs either:
 *   - Authorize.Net: plain inputs tokenised by Accept.js, or
 *   - PayPal Card Fields: PayPal-hosted iframes mounted inside the same field containers, or,
 *     when the PayPal account cannot use Card Fields (no Advanced Card Payments, e.g. a Brazilian
 *     account), PayPal guest payments (JS SDK v6): PayPal's "Debit or Credit Card" button, whose
 *     card form opens inline right under it. No PayPal account is needed.
 *   - Stripe Elements: Stripe-hosted iframes in the same field containers. The server creates a
 *     PaymentIntent with manual capture, Stripe.js authorises the card (3-D Secure when the issuer
 *     asks), and /payments/charge captures it.
 *
 * In button mode the page's own Pay button is hidden (onProcessorPayChange) and PayPal's button
 * takes its place: clicking it runs the page's normal pay handler (onProcessorPay), which creates
 * the booking and calls `charge` exactly as before; `charge` hands the order to PayPal's form,
 * waits for the customer to confirm there, then captures.
 *
 * If the assigned processor fails before any money moves (its card form will not load, the
 * payment cannot be started, or the server reports the processor unavailable), the checkout moves
 * once to the other processor (§7.4). The fields are swapped, `charge` throws
 * CardProcessorSwitchedError, and the customer types the card again. Declines and charges with an
 * unknown outcome never switch.
 */

export type CardCustomerData = PaymentChargeRequest['customer'];

export interface CardPaymentFormHandle {
  /** Null when the card can be charged, otherwise the message to show (same texts as before). */
  validate: () => string | null;
  /** Charges the card for an already-created payable. Same contract as processCardPayment. */
  charge: (paymentData: Omit<PaymentChargeRequest, 'opaqueData'>, customer?: CardCustomerData) => Promise<PaymentChargeResponse>;
  processor: CardProcessor | null;
}

interface Props {
  locationId: number | null;
  authorizeApiLoginId: string;
  authorizeClientKey: string;
  disabled?: boolean;
  /** Fires whenever the card details become complete/valid or stop being so (drives the Pay button). */
  onCompleteChange?: (complete: boolean) => void;
  /** The page's pay handler. In button mode PayPal's card button calls it instead of the page's Pay button. */
  onProcessorPay?: () => unknown;
  /** True while the processor's own button replaces the page's Pay button (hide yours). */
  onProcessorPayChange?: (active: boolean) => void;
  /** The page's reasons to keep paying blocked (same as its Pay button, minus card completeness / in-progress). */
  payBlocked?: boolean;
  /**
   * Shown under the processor's own button while it is blocked for something the customer can fix
   * further down the page (e.g. the signature), with a link that scrolls to `payBlockedTargetId`.
   */
  payBlockedHint?: string | null;
  payBlockedTargetId?: string;
  /**
   * Sends the final charge somewhere other than /payments/charge (e.g. the gift card purchase).
   * Gets the same request (opaqueData for Authorize.Net, paypal_order_id for PayPal); a failure
   * whose response carries `fallback` still switches processors.
   */
  submitCharge?: (request: PaymentChargeRequest) => Promise<PaymentChargeResponse>;
  /** Which processor the form is showing (null while loading), e.g. for processor-specific copy. */
  onProcessorChange?: (processor: CardProcessor | null) => void;
  /** What this checkout pays for, when known up front (gift cards are never routed to Stripe). */
  payableType?: PaymentPayableType;
}

// How long PayPal's card form may stay open before the checkout gives up (nothing is charged).
const APPROVAL_TIMEOUT_MS = 15 * 60 * 1000;
const CANCELLED_MESSAGE = 'The card payment was cancelled. Your card was not charged.';

/**
 * PayPal's own form failed (SDK onError, or it could not open) before the customer approved, so
 * nothing was charged: the checkout moves to Authorize.Net. Card declines inside PayPal's form
 * arrive as onWarn instead and the customer retries there, on the same processor.
 */
class PayPalFormError extends Error {}

const FIELD_BASE = 'w-full rounded-lg border text-sm transition';
const FIELD_PAD = 'px-4 py-3';
const FIELD_IDLE = 'border-gray-300';
const FIELD_FOCUS = 'ring-2 ring-blue-600 border-blue-600';
const FIELD_VALID = 'border-green-400 bg-green-50';
const FIELD_INVALID = 'border-red-400';
const LABEL = 'block font-medium mb-2 text-gray-800 text-sm';

// Tailwind's text-sm / font-mono / gray-900, passed into the PayPal iframes so typed text matches.
const SYSTEM_MONO = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';
// Same text style inside the Stripe iframes (the container supplies the padding).
// Pseudo-classes such as ::placeholder must be objects: a plain string leaves the field blank.
const STRIPE_STYLE = {
  base: { fontSize: '14px', lineHeight: '20px', fontFamily: SYSTEM_MONO, color: '#111827', '::placeholder': { color: '#9ca3af' } },
  invalid: { color: '#111827' },
};
// Stripe refusals caused by what the customer typed: they stay on Stripe and fix it there. Stripe
// sends the reason as `code` or, for issuer declines, as `decline_code` (e.g. invalid_cvc).
const STRIPE_INPUT_ERRORS = new Set([
  'incorrect_cvc', 'invalid_cvc', 'incorrect_number', 'invalid_number', 'expired_card',
  'invalid_expiry_month', 'invalid_expiry_year', 'incorrect_zip',
]);
// Stripe's fields must report ready within this time, otherwise the checkout moves to Authorize.Net.
const STRIPE_READY_TIMEOUT_MS = 10_000;
const PAYPAL_STYLE: Record<string, Record<string, string>> = {
  input: {
    'font-size': '14px',
    'line-height': '20px',
    'font-family': SYSTEM_MONO,
    color: '#111827',
    padding: '12px 16px',
  },
  '.invalid': { color: '#111827' },
  ':focus': { outline: 'none' },
};

type SlotState = { focused: boolean; empty: boolean; valid: boolean; potentiallyValid: boolean };
const EMPTY_SLOT: SlotState = { focused: false, empty: true, valid: false, potentiallyValid: true };

function slotClass(s: SlotState, extra = ''): string {
  const state = s.focused ? FIELD_FOCUS : !s.empty && s.valid ? FIELD_VALID : !s.empty && !s.potentiallyValid ? FIELD_INVALID : FIELD_IDLE;
  return `${FIELD_BASE} ${state} ${extra}`;
}

// Accept.js codes about what the customer typed (E_WC_04-08 fields/number/expiry, 15 CVV, 16 zip,
// 17 name). Any other tokenisation failure means the card form itself is broken.
const CARD_INPUT_ERROR = /\bE_WC_(0[4-8]|1[5-7])\b/;
const isCardInputError = (err: unknown): boolean => CARD_INPUT_ERROR.test((err as Error)?.message ?? '');

function parseExpiry(value: string): { month: string; year: string } | null {
  const m = /^(\d{2})\s*\/\s*(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const month = Number(m[1]);
  if (month < 1 || month > 12) return null;
  const year = 2000 + Number(m[2]);
  const now = new Date();
  if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) return null;
  return { month: m[1]!, year: String(year) };
}

const CheckIcon = () => (
  <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
    <svg className="w-5 h-5 text-green-600" fill="currentColor" viewBox="0 0 20 20">
      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd"></path>
    </svg>
  </div>
);

const CardPaymentForm = forwardRef<CardPaymentFormHandle, Props>(function CardPaymentForm(
  { locationId, authorizeApiLoginId, authorizeClientKey, disabled = false, onCompleteChange, onProcessorPay, onProcessorPayChange, payBlocked = false, payBlockedHint = null, payBlockedTargetId, submitCharge, onProcessorChange, payableType },
  ref,
) {
  // The server assigns the processor per key. The key is kept in the browser per location (and per
  // kind of purchase) for a while, so a reload or a new tab keeps the customer on the processor they
  // were given; only a processor failure moves them. Cleared after a successful payment.
  // Parents remount the form (via `key`) for another location.
  const stickyScope = payableType ?? 'any';
  const [routingKey] = useState(() => (locationId ? stickyCheckoutKey(locationId, stickyScope) : newCheckoutKey()));
  const [assignment, setAssignment] = useState<ProcessorAssignment | null>(null);

  // Authorize.Net inputs
  const [cardNumber, setCardNumber] = useState('');
  // Month and year menus (the layout the checkout pages always had); `expiry` is MM/YY for parsing.
  const [expMonth, setExpMonth] = useState('');
  const [expYear, setExpYear] = useState('');
  const expiry = expMonth && expYear ? `${expMonth}/${expYear.slice(2)}` : '';
  const [cvv, setCvv] = useState('');

  // PayPal Card Fields
  const cardFieldsRef = useRef<PayPalCardFieldsInstance | null>(null);
  const approvalRef = useRef<{ resolve: (orderId: string) => void; reject: (e: unknown) => void } | null>(null);
  const orderParamsRef = useRef<Parameters<typeof createPayPalOrder>[0] | null>(null);
  const orderErrorRef = useRef<unknown>(null);
  const [ppNumber, setPpNumber] = useState<SlotState>(EMPTY_SLOT);
  const [ppExpiry, setPpExpiry] = useState<SlotState>(EMPTY_SLOT);
  const [ppCvv, setPpCvv] = useState<SlotState>(EMPTY_SLOT);
  const [ppCardType, setPpCardType] = useState<string | null>(null);
  const [ppValid, setPpValid] = useState(false);
  const [ppMounted, setPpMounted] = useState(false);
  // 'fields' = Card Fields; 'button' = PayPal guest payments (no ACDC on the account).
  const [ppMode, setPpMode] = useState<'fields' | 'button' | null>(null);
  const guestSessionRef = useRef<PayPalGuestSession | null>(null);

  // Stripe Elements
  const stripeRef = useRef<{ stripe: StripeInstance; number: StripeCardElement; elements: StripeCardElement[] } | null>(null);
  const [stNumber, setStNumber] = useState<SlotState>(EMPTY_SLOT);
  const [stExpiry, setStExpiry] = useState<SlotState>(EMPTY_SLOT);
  const [stCvc, setStCvc] = useState<SlotState>(EMPTY_SLOT);
  const [stBrand, setStBrand] = useState<string | undefined>(undefined);
  const [stMounted, setStMounted] = useState(false);
  const guestHostRef = useRef<HTMLDivElement | null>(null);
  const guestButtonRef = useRef<HTMLElement | null>(null);
  // The order PayPal's button is waiting for, and whether the page's handler reached `charge`.
  const buttonOrderRef = useRef<{ resolve: (orderId: string) => void; reject: (e: unknown) => void } | null>(null);
  const chargeStartedRef = useRef(false);
  const onProcessorPayRef = useRef(onProcessorPay);
  onProcessorPayRef.current = onProcessorPay;
  const submitChargeRef = useRef(submitCharge);
  submitChargeRef.current = submitCharge;

  const idBase = `cf-${routingKey.replace(/[^A-Za-z0-9]/g, '').slice(0, 12)}`;
  const processor = assignment?.processor ?? null;

  // 1. Ask the server which processor this checkout uses.
  useEffect(() => {
    let cancelled = false;
    setAssignment(null);
    setPpMounted(false);
    setPpMode(null);
    setStMounted(false);
    if (!locationId) return;
    assignProcessor(locationId, routingKey, payableType)
      .then((a) => !cancelled && setAssignment(a))
      .catch(() => !cancelled && setAssignment({ processor: 'authorizenet' }));
    return () => {
      cancelled = true;
    };
  }, [locationId, routingKey, payableType]);

  // Swaps the card driver. Typed card data never carries over: the other driver cannot read it.
  const moveTo = useCallback((next: ProcessorAssignment) => {
    setCardNumber('');
    setExpMonth('');
    setExpYear('');
    setCvv('');
    setPpMounted(false);
    setPpMode(null);
    setStMounted(false);
    setAssignment(next);
  }, []);

  /**
   * Moves the checkout off `from` after a failure that charged nothing. `known` is the assignment
   * the server already moved it to; otherwise the server is asked. True when it moved.
   */
  const switchFrom = useCallback(
    async (from: CardProcessor, cause: FallbackCause, known?: ProcessorAssignment | null): Promise<boolean> => {
      const next = known ?? (await fallbackProcessor(routingKey, from, cause).catch(() => null));
      if (!next || next.processor === from) return false;
      moveTo(next);
      return true;
    },
    [routingKey, moveTo],
  );

  // 2. PayPal: JS SDK v6 says which card experience this account gets. With Advanced Card
  //    Payments: Card Fields inside our containers. Without (e.g. the Brazilian account): guest
  //    payments. Neither: the checkout falls back to Authorize.Net.
  useEffect(() => {
    if (processor !== 'paypal' || !assignment?.paypal?.client_id) return;
    let cancelled = false;
    const clientId = assignment.paypal.client_id;
    const environment = assignment.paypal.environment;

    const toSlot = (f?: { isFocused: boolean; isEmpty: boolean; isValid: boolean; isPotentiallyValid: boolean }): SlotState =>
      f ? { focused: f.isFocused, empty: f.isEmpty, valid: f.isValid, potentiallyValid: f.isPotentiallyValid } : EMPTY_SLOT;
    const sync = (state: PayPalCardFieldsState) => {
      setPpNumber(toSlot(state.fields.cardNumberField));
      setPpExpiry(toSlot(state.fields.cardExpiryField));
      setPpCvv(toSlot(state.fields.cardCvvField));
      setPpCardType(state.fields.cardNumberField?.isEmpty ? null : cardTypeLabel(state.cards?.[0]?.type));
      setPpValid(Boolean(state.isFormValid));
    };

    const fallBack = async () => {
      const fallback = await fallbackProcessor(routingKey, 'paypal').catch(() => ({ processor: 'authorizenet' as const }));
      if (!cancelled) setAssignment(fallback);
    };

    /** v4 Card Fields; false when the account cannot use them after all. */
    const mountCardFields = async (): Promise<boolean> => {
      const paypal = await loadPayPalCardFields(clientId);
      if (cancelled) return true;
      const fields = paypal.CardFields({
        style: PAYPAL_STYLE,
        createOrder: async () => {
          if (!orderParamsRef.current) throw new Error('No order to pay');
          try {
            return await createPayPalOrder(orderParamsRef.current);
          } catch (err) {
            orderErrorRef.current = err;
            throw err;
          }
        },
        onApprove: ({ orderID }) => approvalRef.current?.resolve(orderID),
        onError: (err) => approvalRef.current?.reject(err),
        inputEvents: { onChange: sync, onFocus: sync, onBlur: sync },
      });
      if (!fields.isEligible()) return false;

      setPpMode('fields');
      cardFieldsRef.current = fields;
      // The containers only render once the mode is set; wait for them before rendering into them.
      for (let i = 0; i < 40 && !document.getElementById(`${idBase}-number`); i++) {
        await new Promise((r) => setTimeout(r, 50));
      }
      await fields.NumberField({ placeholder: '1234 5678 9012 3456' }).render(`#${idBase}-number`);
      await fields.ExpiryField({ placeholder: 'MM/YY' }).render(`#${idBase}-expiry`);
      await fields.CVVField({ placeholder: '123' }).render(`#${idBase}-cvv`);
      if (!cancelled) setPpMounted(true);
      return true;
    };

    (async () => {
      const sdk = await (await loadPayPalWebSdk(environment)).createInstance({ clientId, components: ['paypal-guest-payments'], pageType: 'checkout' });
      const methods = await sdk.findEligibleMethods({ currencyCode: 'USD' });
      if (cancelled) return;

      if (methods.isEligible('advanced_cards') && (await mountCardFields())) return;
      if (cancelled) return;

      if (methods.isEligible('card')) {
        guestSessionRef.current = await sdk.createPayPalGuestOneTimePaymentSession({
          onApprove: ({ orderId }) => approvalRef.current?.resolve(orderId),
          onComplete: () => undefined,
          onCancel: () => approvalRef.current?.reject(new Error(CANCELLED_MESSAGE)),
          onError: (err) => approvalRef.current?.reject(new PayPalFormError(String((err as { code?: string; message?: string })?.code ?? (err as Error)?.message ?? 'PayPal form error'))),
        });
        if (!cancelled) setPpMode('button');
        return;
      }

      await fallBack();
    })().catch(fallBack);

    return () => {
      cancelled = true;
      cardFieldsRef.current = null;
      guestSessionRef.current = null;
    };
  }, [processor, assignment?.paypal?.client_id, assignment?.paypal?.environment, routingKey, idBase]);

  // 2c. Stripe: mount the three Elements into the field containers. If Stripe.js will not load,
  //     the checkout falls back to Authorize.Net (nothing can have been charged).
  useEffect(() => {
    const publishableKey = assignment?.stripe?.publishable_key;
    if (processor !== 'stripe' || !publishableKey) return;
    let cancelled = false;
    const mounted: StripeCardElement[] = [];

    const slotFrom = (set: (s: SlotState) => void) => {
      let state: SlotState = EMPTY_SLOT;
      const update = (patch: Partial<SlotState>) => {
        state = { ...state, ...patch };
        if (!cancelled) set(state);
      };
      return {
        change: (e: StripeElementChange) => update({ empty: e.empty, valid: e.complete && !e.error, potentiallyValid: !e.error }),
        focus: () => update({ focused: true }),
        blur: () => update({ focused: false }),
      };
    };

    (async () => {
      const stripe = await loadStripe(publishableKey);
      if (cancelled) return;
      for (let i = 0; i < 40 && !document.getElementById(`${idBase}-number`); i++) {
        await new Promise((r) => setTimeout(r, 50));
      }
      const elements = stripe.elements();
      const fields: [Parameters<typeof elements.create>[0], string, (s: SlotState) => void, string][] = [
        ['cardNumber', `#${idBase}-number`, setStNumber, '1234 5678 9012 3456'],
        ['cardExpiry', `#${idBase}-expiry`, setStExpiry, 'MM/YY'],
        ['cardCvc', `#${idBase}-cvv`, setStCvc, '123'],
      ];
      let number: StripeCardElement | null = null;
      let ready = 0;
      let allReady: () => void = () => undefined;
      const readyAll = new Promise<void>((resolve) => {
        allReady = resolve;
      });
      for (const [type, selector, set, placeholder] of fields) {
        // No Link button: the card is always typed in the three fields, like on Authorize.Net.
        const el = elements.create(type, { style: STRIPE_STYLE, placeholder, ...(type === 'cardNumber' ? { showIcon: false, disableLink: true } : {}) });
        const slot = slotFrom(set);
        el.on('change', (e) => {
          slot.change(e);
          if (type === 'cardNumber' && !cancelled) setStBrand(e.empty ? undefined : e.brand);
        });
        el.on('focus', slot.focus);
        el.on('blur', slot.blur);
        el.on('ready', () => {
          ready += 1;
          if (ready === fields.length) allReady();
        });
        el.mount(selector);
        mounted.push(el);
        if (type === 'cardNumber') number = el;
      }
      // A field that never becomes usable (blocked, misconfigured, Stripe down) must not leave the
      // customer with empty boxes: nothing can have been charged, so the checkout moves over.
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        readyAll,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Stripe card fields did not load')), STRIPE_READY_TIMEOUT_MS);
        }),
      ]).finally(() => clearTimeout(timer));
      if (cancelled) return;
      stripeRef.current = { stripe, number: number!, elements: mounted };
      setStMounted(true);
    })().catch(async () => {
      const fallback = await fallbackProcessor(routingKey, 'stripe').catch(() => ({ processor: 'authorizenet' as const }));
      if (!cancelled) setAssignment(fallback);
    });

    return () => {
      cancelled = true;
      mounted.forEach((el) => el.destroy());
      stripeRef.current = null;
      setStNumber(EMPTY_SLOT);
      setStExpiry(EMPTY_SLOT);
      setStCvc(EMPTY_SLOT);
      setStBrand(undefined);
    };
  }, [processor, assignment?.stripe?.publishable_key, routingKey, idBase]);

  // 2b. Guest payments: PayPal's <paypal-basic-card-button>; its card form opens inline below it.
  //     A click runs the page's pay handler, which creates the booking and calls `charge`;
  //     `charge` resolves the order PayPal is waiting for. If the handler stops before `charge`
  //     (validation error), the order is refused and PayPal closes its form.
  useEffect(() => {
    const host = guestHostRef.current;
    const session = guestSessionRef.current;
    if (processor !== 'paypal' || ppMode !== 'button' || !host || !session) return;

    const container = document.createElement('paypal-basic-card-container');
    const button = document.createElement('paypal-basic-card-button');
    // Full width like the rest of the form (PayPal's default is a narrow fixed width).
    container.style.display = 'block';
    container.style.width = '100%';
    button.style.display = 'block';
    button.style.width = '100%';
    container.appendChild(button);
    host.appendChild(container);
    guestButtonRef.current = button;

    const onClick = () => {
      if (button.hasAttribute('disabled')) return;
      const order = new Promise<{ orderId: string }>((resolve, reject) => {
        buttonOrderRef.current = { resolve: (orderId) => resolve({ orderId }), reject };
        chargeStartedRef.current = false;
        const pay = onProcessorPayRef.current;
        Promise.resolve(pay ? pay() : undefined)
          .catch(() => undefined)
          .finally(() => {
            if (!chargeStartedRef.current && buttonOrderRef.current) {
              buttonOrderRef.current.reject(new Error('Checkout was not started'));
              buttonOrderRef.current = null;
            }
          });
      });
      order.catch(() => undefined);
      session.start({ presentationMode: 'auto', targetElement: button }, order).catch(() => {
        // PayPal could not open its form: a charge waiting on it must not hang.
        approvalRef.current?.reject(new PayPalFormError('PayPal form did not open'));
      });
    };

    button.addEventListener('click', onClick);
    setPpMounted(true);
    return () => {
      button.removeEventListener('click', onClick);
      host.replaceChildren();
      guestButtonRef.current = null;
    };
  }, [processor, ppMode]);

  useEffect(() => {
    guestButtonRef.current?.toggleAttribute('disabled', payBlocked);
  }, [payBlocked, ppMounted]);

  const anetComplete = Boolean(cardNumber && validateCardNumber(cardNumber) && parseExpiry(expiry) && /^\d{3,4}$/.test(cvv));
  const stripeComplete = stMounted && stNumber.valid && stExpiry.valid && stCvc.valid;
  const complete =
    processor === 'paypal' ? ppMode === 'fields' && ppMounted && ppValid : processor === 'stripe' ? stripeComplete : processor === 'authorizenet' ? anetComplete : false;
  const processorPays = processor === 'paypal' && ppMode === 'button' && ppMounted;

  useEffect(() => {
    onCompleteChange?.(complete);
  }, [complete, onCompleteChange]);

  useEffect(() => {
    onProcessorPayChange?.(processorPays);
  }, [processorPays, onProcessorPayChange]);

  useEffect(() => {
    onProcessorChange?.(processor);
  }, [processor, onProcessorChange]);

  const validate = useCallback((): string | null => {
    if (!processor) return 'Payment system is still loading. Please wait a moment and try again.';
    if (processor === 'paypal') {
      if (!ppMounted) return 'Payment system is still loading. Please wait a moment and try again.';
      // In button mode PayPal's own form checks the card after the order exists.
      if (ppMode === 'button') return null;
      return ppValid ? null : 'Please fill in all card details';
    }
    if (processor === 'stripe') {
      if (!stMounted) return 'Payment system is still loading. Please wait a moment and try again.';
      return stripeComplete ? null : 'Please fill in all card details';
    }
    if (!cardNumber || !expiry || !cvv) return 'Please fill in all card details';
    if (!validateCardNumber(cardNumber)) return 'Invalid card number';
    if (isTestCardNumber(cardNumber)) return 'Test card numbers are not allowed. Please use a real card.';
    if (!parseExpiry(expiry)) return 'Invalid expiration date';
    return null;
  }, [processor, ppMounted, ppMode, ppValid, stMounted, stripeComplete, cardNumber, expiry, cvv]);

  // The server moved the checkout because this processor is unavailable (nothing was charged).
  const chargeOrSwitch = useCallback(
    async (from: CardProcessor, request: PaymentChargeRequest): Promise<PaymentChargeResponse> => {
      try {
        const res = await (submitChargeRef.current ?? chargePayment)(request);
        // Paid: the next purchase from this browser takes its own turn in the rotation.
        if (res?.success && locationId) clearStickyCheckoutKey(locationId, stickyScope);
        return res;
      } catch (err) {
        const known = fallbackFromError(err);
        if (known && (await switchFrom(from, 'card_form_unavailable', known))) throw new CardProcessorSwitchedError();
        throw err;
      }
    },
    [switchFrom, locationId, stickyScope],
  );

  const charge = useCallback(
    async (paymentData: Omit<PaymentChargeRequest, 'opaqueData'>, customer?: CardCustomerData): Promise<PaymentChargeResponse> => {
      if (processor === 'paypal' && ppMode === 'button') {
        const pending = buttonOrderRef.current;
        if (!pending || !paymentData.payable_type || !paymentData.payable_id) {
          throw new Error('Please use the card button above to pay.');
        }
        chargeStartedRef.current = true;
        buttonOrderRef.current = null;
        const approved = new Promise<string>((resolve, reject) => {
          approvalRef.current = { resolve, reject };
        });
        approved.catch(() => undefined);

        let orderId: string;
        try {
          orderId = await createPayPalOrder({
            routingKey,
            locationId: paymentData.location_id,
            payableType: paymentData.payable_type,
            payableId: paymentData.payable_id,
            amount: paymentData.amount,
            description: paymentData.description,
            flow: 'card_button',
          });
        } catch (err) {
          pending.reject(err);
          approvalRef.current = null;
          const orderError = err as { response?: { data?: { message?: string } } };
          const known = fallbackFromError(err);
          if ((known || !orderError.response) && (await switchFrom('paypal', 'order_create_failed', known))) throw new CardProcessorSwitchedError();
          throw new Error(orderError.response?.data?.message || 'We could not start the card payment. No charges were made. Please try again.');
        }

        // PayPal's form now shows the card fields; wait for the customer to pay there (or close it).
        pending.resolve(orderId);
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          orderId = await Promise.race([
            approved,
            new Promise<string>((_, reject) => {
              timer = setTimeout(() => reject(new Error(CANCELLED_MESSAGE)), APPROVAL_TIMEOUT_MS);
            }),
          ]);
        } catch (err) {
          // The customer closed PayPal's form, gave up in it (e.g. the card was refused there) or ran
          // out of time: nothing was approved, so the checkout moves to Authorize.Net once.
          if (!(err instanceof PayPalFormError)) {
            if (await switchFrom('paypal', 'paypal_not_completed')) throw new CardProcessorSwitchedError();
            throw new Error(CANCELLED_MESSAGE);
          }
          if (await switchFrom('paypal', 'card_form_unavailable')) throw new CardProcessorSwitchedError();
          throw new Error('Your payment could not be processed. No charges were made to your card. Please try again.');
        } finally {
          clearTimeout(timer);
          approvalRef.current = null;
        }
        return chargeOrSwitch('paypal', { ...paymentData, processor: 'paypal', routing_key: routingKey, paypal_order_id: orderId, customer });
      }

      if (processor === 'paypal') {
        const fields = cardFieldsRef.current;
        if (!fields || !paymentData.payable_type || !paymentData.payable_id) {
          throw new Error('Payment system not initialized. Please refresh the page.');
        }
        orderParamsRef.current = {
          routingKey,
          locationId: paymentData.location_id,
          payableType: paymentData.payable_type,
          payableId: paymentData.payable_id,
          amount: paymentData.amount,
          description: paymentData.description,
        };
        orderErrorRef.current = null;
        const approved = new Promise<string>((resolve, reject) => {
          approvalRef.current = { resolve, reject };
        });
        // Awaited below; this only keeps a rejection that lands after submit() failed from going unhandled.
        approved.catch(() => undefined);
        let orderId: string;
        try {
          await fields.submit({
            billingAddress: {
              addressLine1: customer?.address,
              addressLine2: customer?.address2,
              adminArea2: customer?.city,
              adminArea1: customer?.state,
              postalCode: customer?.zip,
              countryCode: 'US',
            },
          });
          orderId = await approved;
        } catch {
          approvalRef.current = null;
          const orderError = orderErrorRef.current as { response?: { data?: { message?: string } } } | null;
          orderErrorRef.current = null;
          // The payment could not be started: the server already moved the checkout, or it was
          // unreachable. A rejection with an answer (amount changed, checkout expired) is not a
          // processor failure and keeps the processor.
          const known = orderError ? fallbackFromError(orderError) : null;
          if (orderError && (known || !orderError.response) && (await switchFrom('paypal', 'order_create_failed', known))) {
            throw new CardProcessorSwitchedError();
          }
          // The order existed but the card was not approved in the hosted fields: move to Authorize.Net once.
          if (!orderError && (await switchFrom('paypal', 'paypal_not_completed'))) {
            throw new CardProcessorSwitchedError();
          }
          throw new Error(
            orderError?.response?.data?.message ||
              'Your payment could not be processed. No charges were made to your card. Please check your card details and try again.',
          );
        }
        approvalRef.current = null;
        return chargeOrSwitch('paypal', { ...paymentData, processor: 'paypal', routing_key: routingKey, paypal_order_id: orderId, customer });
      }

      if (processor === 'stripe') {
        const st = stripeRef.current;
        if (!st || !paymentData.payable_type || !paymentData.payable_id) {
          throw new Error('Payment system not initialized. Please refresh the page.');
        }
        let intent: { clientSecret: string; paymentIntentId: string };
        try {
          intent = await createStripeIntent({
            routingKey,
            locationId: paymentData.location_id,
            payableType: paymentData.payable_type,
            payableId: paymentData.payable_id,
            amount: paymentData.amount,
            description: paymentData.description,
          });
        } catch (err) {
          // The payment could not be started: the server already moved the checkout, or it was
          // unreachable. A rejection with an answer (amount changed, checkout expired) keeps Stripe.
          const startError = err as { response?: { data?: { message?: string } } };
          const known = fallbackFromError(err);
          if ((known || !startError.response) && (await switchFrom('stripe', 'order_create_failed', known))) throw new CardProcessorSwitchedError();
          throw new Error(startError.response?.data?.message || 'We could not start the card payment. No charges were made. Please try again.');
        }

        const name = [customer?.first_name, customer?.last_name].filter(Boolean).join(' ') || undefined;
        const result: StripeConfirmResult = await st.stripe
          .confirmCardPayment(intent.clientSecret, {
            payment_method: {
              card: st.number,
              billing_details: {
                name,
                email: customer?.email || undefined,
                address: {
                  line1: customer?.address || undefined,
                  line2: customer?.address2 || undefined,
                  city: customer?.city || undefined,
                  state: customer?.state || undefined,
                  postal_code: customer?.zip || undefined,
                  country: customer?.zip ? 'US' : undefined,
                },
              },
            },
          })
          .catch((e: unknown): StripeConfirmResult => ({ error: { type: 'api_connection_error', message: (e as Error)?.message } }));

        if (result.error) {
          // A typo the customer can fix stays on Stripe: incomplete fields, or a wrong CVC, number,
          // expiry or ZIP reported by Stripe or the bank. The same payment can be confirmed again.
          const reason = [result.error.code, result.error.decline_code];
          if (result.error.type === 'validation_error' || reason.some((r) => r && STRIPE_INPUT_ERRORS.has(r))) {
            throw new Error(result.error.message || 'Please check your card details and try again.');
          }
          // Any other refusal, 3-D Secure not completed, or Stripe.js failed: nothing was captured, so
          // the checkout moves to Authorize.Net once (same rule as PayPal). An authorisation that did
          // happen is released by the server and never captured.
          if (await switchFrom('stripe', 'stripe_not_completed')) throw new CardProcessorSwitchedError();
          throw new Error(result.error.message || 'Your payment could not be processed. No charges were made to your card. Please check your card details and try again.');
        }
        if (result.paymentIntent?.status !== 'requires_capture' && result.paymentIntent?.status !== 'succeeded') {
          throw new Error('Your payment could not be processed. No charges were made to your card. Please try again.');
        }
        return chargeOrSwitch('stripe', { ...paymentData, processor: 'stripe', routing_key: routingKey, stripe_payment_intent_id: intent.paymentIntentId, customer });
      }

      // The page could not load this location's Authorize.Net keys: that processor is unusable here.
      // Customers move to the alternate processor; staff checkouts are pinned to Authorize.Net, so the move is refused.
      if (!authorizeApiLoginId) {
        if (await switchFrom('authorizenet', 'card_form_unavailable')) throw new CardProcessorSwitchedError();
        throw new Error('Payment system not initialized. Please refresh the page.');
      }
      const parsed = parseExpiry(expiry);
      if (!parsed) throw new Error('Invalid expiration date');
      let opaqueData: PaymentChargeRequest['opaqueData'];
      try {
        opaqueData = await tokenizeCard(
          { cardNumber: cardNumber.replace(/\s/g, ''), month: parsed.month, year: parsed.year, cardCode: cvv },
          authorizeApiLoginId,
          authorizeClientKey,
        );
      } catch (err) {
        // Nothing reaches the gateway without a token, so a broken card form can safely switch.
        if (!isCardInputError(err) && (await switchFrom('authorizenet', 'card_form_unavailable'))) throw new CardProcessorSwitchedError();
        throw err;
      }
      return chargeOrSwitch('authorizenet', { ...paymentData, processor: 'authorizenet', routing_key: routingKey, opaqueData, customer });
    },
    [processor, ppMode, routingKey, expiry, cardNumber, cvv, authorizeApiLoginId, authorizeClientKey, switchFrom, chargeOrSwitch],
  );

  useImperativeHandle(ref, () => ({ validate, charge, processor }), [validate, charge, processor]);

  const onCardNumber = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 16);
    setCardNumber(digits.replace(/(.{4})/g, '$1 ').trim());
  };

  const anetNumberState: SlotState = {
    focused: false,
    empty: !cardNumber,
    valid: Boolean(cardNumber && validateCardNumber(cardNumber)),
    potentiallyValid: !cardNumber || validateCardNumber(cardNumber),
  };
  const showPayPal = processor === 'paypal';
  const showStripe = processor === 'stripe';
  // PayPal Card Fields and Stripe Elements both render as iframes inside the same containers.
  const hosted = showPayPal || showStripe;
  const numberSlot = showPayPal ? ppNumber : stNumber;
  const numberValid = hosted ? !numberSlot.empty && numberSlot.valid : anetNumberState.valid;
  const cardTypeText = showPayPal ? ppCardType : showStripe ? stripeBrandLabel(stBrand) : cardNumber ? getCardType(cardNumber) : null;

  // Hosted-field containers: same box as the inputs. PayPal's iframe supplies the inner padding;
  // Stripe's does not, so the container pads it.
  const hostedSlot = (id: string, state: SlotState) => (
    <div
      id={id}
      className={`${slotClass(state, `overflow-hidden h-[46px] bg-white${showStripe ? ` ${FIELD_PAD}` : ''}`)} ${disabled ? 'opacity-60 pointer-events-none' : ''}`}
    />
  );

  // Until the processor and its card experience are known, a neutral placeholder: otherwise a
  // PayPal checkout would briefly show disabled card inputs that are then swapped for its button.
  if (!processor || (showPayPal && ppMode === null)) {
    return (
      <div>
        <label className={LABEL}>Card Details</label>
        <div data-card-loading className={`${FIELD_BASE} ${FIELD_IDLE} ${FIELD_PAD} bg-gray-50 text-gray-400 animate-pulse`}>
          Loading secure card form...
        </div>
      </div>
    );
  }

  if (showPayPal && ppMode === 'button') {
    // PayPal guest payments: the "Debit or Credit Card" button; its card form opens inline here.
    // The page's processing state never blocks it: the customer finishes in PayPal's form.
    return (
      <div>
        <label className={LABEL}>Card Details</label>
        {!ppMounted && <p className="text-sm text-gray-500 mb-2">Loading secure card form...</p>}
        <div ref={guestHostRef} className={payBlocked ? 'opacity-50 pointer-events-none' : ''} />
        {ppMounted && payBlocked && payBlockedHint ? (
          <p className="text-sm mt-2 text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            {payBlockedHint}
            {payBlockedTargetId && (
              <>
                {' '}
                <button
                  type="button"
                  className="underline font-medium"
                  onClick={() => document.getElementById(payBlockedTargetId)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                >
                  Go to signature
                </button>
              </>
            )}
          </p>
        ) : (
          ppMounted && <p className="text-xs mt-2 text-gray-600">Click the button above to enter your card in PayPal's secure form. No PayPal account needed.</p>
        )}
      </div>
    );
  }

  return (
    <>
      <div>
        <label className={LABEL}>Card Number</label>
        <div className="relative">
          {hosted ? (
            hostedSlot(`${idBase}-number`, numberSlot)
          ) : (
            <input
              type="text"
              inputMode="numeric"
              autoComplete="cc-number"
              value={cardNumber}
              onChange={(e) => onCardNumber(e.target.value)}
              placeholder="1234 5678 9012 3456"
              className={`${slotClass(anetNumberState, `${FIELD_PAD} font-mono`)} focus:ring-2 focus:ring-blue-600 focus:border-blue-600`}
              maxLength={19}
              disabled={disabled || !processor}
            />
          )}
          {numberValid && <CheckIcon />}
        </div>
        {cardTypeText && <p className="text-xs mt-2 text-gray-600">{cardTypeText}</p>}
      </div>

      {hosted ? (
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={LABEL}>Expiration (MM/YY)</label>
            {hostedSlot(`${idBase}-expiry`, showPayPal ? ppExpiry : stExpiry)}
          </div>
          <div>
            <label className={LABEL}>CVV</label>
            {hostedSlot(`${idBase}-cvv`, showPayPal ? ppCvv : stCvc)}
          </div>
        </div>
      ) : (
        // Authorize.Net keeps the checkout's original layout: month and year menus, then CVV.
        <div className="grid grid-cols-3 gap-2 md:gap-4">
          <div>
            <label className={LABEL}>Exp Month</label>
            <select
              autoComplete="cc-exp-month"
              value={expMonth}
              onChange={(e) => setExpMonth(e.target.value)}
              className={`${FIELD_BASE} ${FIELD_IDLE} px-2 md:px-4 py-2.5 md:py-3 bg-white focus:ring-2 focus:ring-blue-600 focus:border-blue-600`}
              disabled={disabled || !processor}
            >
              <option value="">MM</option>
              {Array.from({ length: 12 }, (_, i) => {
                const m = String(i + 1).padStart(2, '0');
                return <option key={m} value={m}>{m}</option>;
              })}
            </select>
          </div>
          <div>
            <label className={LABEL}>Exp Year</label>
            <select
              autoComplete="cc-exp-year"
              value={expYear}
              onChange={(e) => setExpYear(e.target.value)}
              className={`${FIELD_BASE} ${FIELD_IDLE} px-2 md:px-4 py-2.5 md:py-3 bg-white focus:ring-2 focus:ring-blue-600 focus:border-blue-600`}
              disabled={disabled || !processor}
            >
              <option value="">YYYY</option>
              {Array.from({ length: 10 }, (_, i) => {
                const y = String(new Date().getFullYear() + i);
                return <option key={y} value={y}>{y}</option>;
              })}
            </select>
          </div>
          <div>
            <label className={LABEL}>CVV</label>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="cc-csc"
              value={cvv}
              onChange={(e) => setCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="123"
              className={`${FIELD_BASE} ${FIELD_IDLE} px-2 md:px-4 py-2.5 md:py-3 font-mono focus:ring-2 focus:ring-blue-600 focus:border-blue-600`}
              maxLength={4}
              disabled={disabled || !processor}
            />
          </div>
        </div>
      )}
    </>
  );
});

export default CardPaymentForm;
