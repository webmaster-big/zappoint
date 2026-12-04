import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Calendar,
  Clock,
  MapPin,
  CheckCircle,
  ShoppingCart,
  Users,
  Star,
  Shield,
  Zap,
  Tag,
  DollarSign,
  Info,
} from 'lucide-react';
import { eventService } from '../../services/EventService';
import { eventPurchaseService } from '../../services/EventPurchaseService';
import { newCheckoutKey } from '../../utils/checkoutKey';
import { removeOrderedItems } from '../../utils/orderedCartItems';
import { dayOffService, type DayOff } from '../../services/DayOffService';
import { isSlotBlockedByClosure } from '../../utils/dayOffClosure';
import { customerService, type Customer } from '../../services/CustomerService';
import { getImageUrl, ASSET_URL, getStoredUser } from '../../utils/storage';
import { celebrate } from '../../utils/celebrate';
import ScheduleHelpModal from '../../components/customer/ScheduleHelpModal';
import CallToBookPanel from '../../components/customer/CallToBookPanel';
import CallToBookModal from '../../components/customer/CallToBookModal';
import { eventIsCallToBook } from '../../utils/callToBook';
import { getGuestIdentity } from '../../utils/guestIdentity';
import { useStorefrontLocations } from '../../hooks/useStorefrontLocations';
import { findLocationById } from '../../services/StorefrontLocationService';
import useAbandonedCheckout from '../../hooks/useAbandonedCheckout';
import { loadAcceptJS, PAYMENT_TYPE, PaymentOutcomeUnknownError } from '../../services/PaymentService';
import CardPaymentForm, { type CardPaymentFormHandle } from '../../components/payments/CardPaymentForm';
import type { CardProcessor } from '../../types/Payment.types';
import { getAuthorizeNetPublicKey } from '../../services/SettingsService';
import { extractIdFromSlug } from '../../utils/slug';
import { useCartSafe } from '../../contexts/CartContext';
import ticketOrderService, { OrderAlreadyPlacedError, type CartQuote as OrderQuote, type TicketOrder as PlacedOrder } from '../../services/TicketOrderService';
import { trackPageView } from '../../utils/analytics';
import { setNextTrackingId } from '../../utils/analyticsHeaders';
import Toast from '../../components/ui/Toast';
import LoadingSpinner from '../../components/ui/LoadingSpinner';
import SignatureCapture from '../../components/SignatureCapture';
import TermsAndConditionsCheckbox from '../../components/TermsAndConditionsCheckbox';
import StandardButton from '../../components/ui/StandardButton';
import EmailInput from '../../components/ui/EmailInput';
import type { FeeBreakdown } from '../../types/FeeSupport.types';
import { buildAppliedFees } from '../../utils/fees';
import { buildAppliedDiscounts, buildMembershipDiscount, perTicketLabel, perTicketOffLabel } from '../../utils/discounts';
import { feeSupportService } from '../../services/FeeSupportService';
import { resolveFeeBreakdown } from '../../utils/feeTotal';
import { specialPricingService } from '../../services/SpecialPricingService';
import SpecialDealNote from '../../components/SpecialDealNote';
import SpecialCheckAlert from '../../components/SpecialCheckAlert';
import { useSpecialDeals } from '../../hooks/useSpecialDeals';
import type { SpecialPricingBreakdown } from '../../types/SpecialPricing.types';
import type { Event, EventAddOn } from '../../types/event.types';
import { useMembershipBenefits } from '../../hooks/useMembershipBenefits';
import type { MembershipBenefitQuoteItem } from '../../types/Membership.types';
import { resolveBullets } from '../../utils/bullets';
import PurchaseInfoPanel from '../../components/customer/PurchaseInfoPanel';
import CustomFieldChecks from '../../components/customer/CustomFieldChecks';
import customFieldService, {
  pruneCustomFieldAnswers,
  firstMissingRequired,
  toCustomFieldPayload,
  type ApplicableCustomField,
} from '../../services/CustomFieldService';
import { generateOrderQRCode } from '../../utils/qrcode';
import { convertTo12Hour } from '../../utils/timeFormat';
import MobilePurchaseIntro from '../../components/customer/MobilePurchaseIntro';
import { useStorefrontBrand } from '../../hooks/useStorefrontBrand';
import LocationUnavailable from '../../components/customer/LocationUnavailable';
import StaffPreviewBanner from '../../components/customer/StaffPreviewBanner';
import { hasStaffSession } from '../../utils/staffSession';
import BookingFeeRow from '../../components/payments/BookingFeeRow';
import { bookingFeePercentLabel, isBookingFeeChanged, paymentFeesForOrder, paymentFeesForSingle, sumFeeLines, withBookingFee, withQuoteRates } from '../../utils/bookingFee';

const countries: { code: string; name: string }[] = [
  { code: 'US', name: 'United States' },
  { code: 'CA', name: 'Canada' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'AU', name: 'Australia' },
  { code: 'DE', name: 'Germany' },
  { code: 'FR', name: 'France' },
  { code: 'IT', name: 'Italy' },
  { code: 'ES', name: 'Spain' },
  { code: 'MX', name: 'Mexico' },
  { code: 'BR', name: 'Brazil' },
  { code: 'JP', name: 'Japan' },
  { code: 'CN', name: 'China' },
  { code: 'IN', name: 'India' },
  { code: 'KR', name: 'South Korea' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'BE', name: 'Belgium' },
  { code: 'CH', name: 'Switzerland' },
  { code: 'AT', name: 'Austria' },
  { code: 'SE', name: 'Sweden' },
  { code: 'NO', name: 'Norway' },
  { code: 'DK', name: 'Denmark' },
  { code: 'FI', name: 'Finland' },
  { code: 'IE', name: 'Ireland' },
  { code: 'PT', name: 'Portugal' },
  { code: 'PL', name: 'Poland' },
  { code: 'NZ', name: 'New Zealand' },
  { code: 'SG', name: 'Singapore' },
  { code: 'HK', name: 'Hong Kong' },
  { code: 'PH', name: 'Philippines' },
  { code: 'TH', name: 'Thailand' },
  { code: 'MY', name: 'Malaysia' },
  { code: 'ID', name: 'Indonesia' },
  { code: 'VN', name: 'Vietnam' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'SA', name: 'Saudi Arabia' },
  { code: 'IL', name: 'Israel' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'AR', name: 'Argentina' },
  { code: 'CL', name: 'Chile' },
  { code: 'CO', name: 'Colombia' },
  { code: 'PE', name: 'Peru' },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const getPaymentErrorMessage = (error: any): string => {
  const errorMessage = error?.message?.toLowerCase() || '';
  const responseMessage = error?.response?.data?.message?.toLowerCase() || '';
  const combinedMessage = `${errorMessage} ${responseMessage}`;

  if (combinedMessage.includes('declined') || combinedMessage.includes('decline')) {
    return 'Your card was declined. Please check your card details or try a different payment method.';
  }
  if (combinedMessage.includes('expired') || combinedMessage.includes('expiration')) {
    return 'Your card has expired. Please use a different card.';
  }
  if (combinedMessage.includes('cvv') || combinedMessage.includes('security code') || combinedMessage.includes('cvc')) {
    return 'Invalid security code (CVV). Please check the 3 or 4 digit code on your card.';
  }
  if (combinedMessage.includes('authentication') || combinedMessage.includes('3d secure')) {
    return 'Card authentication failed. Please try again or use a different card.';
  }
  if (combinedMessage.includes('network') || combinedMessage.includes('connection') || combinedMessage.includes('timeout')) {
    return 'Connection error. Please check your internet and try again.';
  }
  if (combinedMessage.includes('fraud') || combinedMessage.includes('suspicious')) {
    return 'Transaction blocked for security reasons. Please contact your bank or try a different card.';
  }
  if (combinedMessage.includes('too many') || combinedMessage.includes('rate limit')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  // The server's wording first — a rejected purchase (capacity, a required
  // confirmation) otherwise reads as "Request failed with status code 422".
  return error?.response?.data?.message
    || error?.message
    || 'Payment could not be processed. Please check your card details and try again.';
};



const PurchaseEvent = () => {
  const brand = useStorefrontBrand();
  const { eventId: rawEventId, slug } = useParams<{ eventId?: string; slug?: string }>();
  const cart = useCartSafe();
  const orderMode = !slug && !rawEventId && (cart?.items.length ?? 0) > 0;
  const anchorItem = orderMode ? (cart?.items.find(i => i.type === 'event') ?? null) : null;
  const eventId = rawEventId
    ?? (slug ? String(extractIdFromSlug(slug)) : undefined)
    ?? (anchorItem ? String(anchorItem.id) : undefined);
  const navigate = useNavigate();

  const [event, setEvent] = useState<Event | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [partialClosureDates, setPartialClosureDates] = useState<Set<string>>(new Set());
  const [fullyBlockedDates, setFullyBlockedDates] = useState<Set<string>>(new Set());
  const [selectedDate, setSelectedDate] = useState('');
  const [timeSlots, setTimeSlots] = useState<string[]>([]);
  const [slotRemaining, setSlotRemaining] = useState<Record<string, number> | null>(null);
  const [customFields, setCustomFields] = useState<ApplicableCustomField[]>([]);
  const [customFieldAnswers, setCustomFieldAnswers] = useState<Record<number, boolean>>({});
  const [customFieldsUnavailable, setCustomFieldsUnavailable] = useState(false);
  const [selectedTime, setSelectedTime] = useState('');
  const [loadingSlots, setLoadingSlots] = useState(false);

  const [quantity, setQuantity] = useState(1);
  const [selectedAddOns, setSelectedAddOns] = useState<Record<number, number>>({});

  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');

  const cardFormRef = useRef<CardPaymentFormHandle>(null);
  const [cardComplete, setCardComplete] = useState(false);
  // PayPal's own card button replaces the Pay button for accounts without Card Fields.
  const [processorPays, setProcessorPays] = useState(false);
  // The processor the card form shows; its name only appears in the copy for Authorize.Net checkouts.
  const [cardProcessor, setCardProcessor] = useState<CardProcessor | null>(null);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [authorizeApiLoginId, setAuthorizeApiLoginId] = useState('');
  const [authorizeClientKey, setAuthorizeClientKey] = useState('');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [_authorizeEnvironment, setAuthorizeEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [authorizeLocationId, setAuthorizeLocationId] = useState<number | null>(null);
  // The location's Authorize.Net keys failed to load (or it has none): the card form moves the
  // checkout to PayPal instead of the page waiting forever for keys that will not come.
  const [authorizeUnavailable, setAuthorizeUnavailable] = useState(false);

  const [signatureImage, setSignatureImage] = useState<string | null>(null);
  const [termsAccepted, setTermsAccepted] = useState<boolean>(false);
  const [signatureTermsErrors, setSignatureTermsErrors] = useState<Record<string, string>>({});

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const isSubmittingRef = useRef(false);
  const lastSubmitTimeRef = useRef(0);
  const checkoutKeyRef = useRef(newCheckoutKey());

  const pageViewFiredRef = useRef(false);

  const formStartedRef = useRef(false);
  const handleFormStarted = () => {
    if (formStartedRef.current) return;
    formStartedRef.current = true;
    void trackPageView({
      event_type: 'engagement',
      event_name: 'form_started',
      page_type: 'event_buy',
      entity_type: 'event',
      entity_id: eventId ? Number(eventId) : undefined,
    });
  };

  const [billingAddress, setBillingAddress] = useState('');
  const [billingAddress2, setBillingAddress2] = useState('');
  const [billingCity, setBillingCity] = useState('');
  const [billingState, setBillingState] = useState('');
  const [billingZip, setBillingZip] = useState('');
  const [billingCountry, setBillingCountry] = useState('US');

  const [currentStep, setCurrentStep] = useState(1);
  const [purchaseComplete, setPurchaseComplete] = useState(false);
  const [orderQuote, setOrderQuote] = useState<OrderQuote | null>(null);
  const [orderQuoteLoading, setOrderQuoteLoading] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<PlacedOrder | null>(null);
  const [existingPurchase, setExistingPurchase] = useState<{ date: string; time: string; quantity: number; paid: number } | null>(null);
  const [paidBookingFee, setPaidBookingFee] = useState(0);
  const [orderQrImage, setOrderQrImage] = useState<string | null>(null);
  const [orderPrefilled, setOrderPrefilled] = useState(false);

  const [showCallToBook, setShowCallToBook] = useState(false);
  const [showMobileSummary, setShowMobileSummary] = useState(false);
  const [showSavingsBreakdown, setShowSavingsBreakdown] = useState(false);

  const [foundCustomers, setFoundCustomers] = useState<Customer[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [searchingCustomer, setSearchingCustomer] = useState(false);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);

  const [countrySearch, setCountrySearch] = useState('');
  const [showCountrySuggestions, setShowCountrySuggestions] = useState(false);

  const [smsConsent, setSmsConsent] = useState(false);

  const [feeBreakdown, setFeeBreakdown] = useState<FeeBreakdown | null>(null);
  const [feeBreakdownLoading, setFeeBreakdownLoading] = useState(true);
  const [feeRefresh, setFeeRefresh] = useState(0);
  const [specialPricingBreakdown, setSpecialPricingBreakdown] = useState<SpecialPricingBreakdown | null>(null);
  const [specialChecking, setSpecialChecking] = useState(false);
  const [specialCheckFailed, setSpecialCheckFailed] = useState(false);
  const [specialAttempt, setSpecialAttempt] = useState(0);

  const customerData = (() => {
    try {
      const data = localStorage.getItem('zapzone_customer');
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  })();

  useEffect(() => {
    if (eventId) loadEvent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, slug]);

  useEffect(() => {
    if (selectedDate && event) loadTimeSlots(selectedDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  useEffect(() => {
    if (!customerData) {
      const guest = getGuestIdentity();
      if (guest) {
        setGuestName(prev => prev || guest.name);
        setGuestPhone(prev => prev || guest.phone);
        setGuestEmail(prev => prev || guest.email || '');
      }
    }
    if (customerData) {
      setGuestName(customerData.name || `${customerData.first_name || ''} ${customerData.last_name || ''}`.trim() || '');
      setGuestEmail(customerData.email || '');
      setGuestPhone(customerData.phone || '');
      if (customerData.id) setSelectedCustomerId(customerData.id);
      if (customerData.address) setBillingAddress(customerData.address);
      if (customerData.address2) setBillingAddress2(customerData.address2);
      if (customerData.city) setBillingCity(customerData.city);
      if (customerData.state) setBillingState(customerData.state);
      if (customerData.zip) setBillingZip(customerData.zip);
      if (customerData.country) {
        setBillingCountry(customerData.country);
        const match = countries.find(c => c.code === customerData.country);
        if (match) setCountrySearch(match.name);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const staffSession = useMemo(() => !!getStoredUser(), []);

  useEffect(() => {
    if (!staffSession) {
      return;
    }

    const searchCustomer = async () => {
      const email = guestEmail.trim();
      if (!email || email.length < 3) {
        setFoundCustomers([]);
        setShowCustomerDropdown(false);
        setSelectedCustomerId(null);
        return;
      }
      try {
        setSearchingCustomer(true);
        const response = await customerService.searchCustomers(email);
        setFoundCustomers(response.data);
        setShowCustomerDropdown(response.data.length > 0);
        const exactMatch = response.data.find((c: Customer) => c.email.toLowerCase() === email.toLowerCase());
        if (exactMatch) {
          setSelectedCustomerId(exactMatch.id);
          setGuestName(`${exactMatch.first_name} ${exactMatch.last_name}`);
          setGuestPhone(exactMatch.phone || guestPhone);
        } else {
          setSelectedCustomerId(null);
        }
      } catch {
        setFoundCustomers([]);
        setShowCustomerDropdown(false);
      } finally {
        setSearchingCustomer(false);
      }
    };
    const timeoutId = setTimeout(searchCustomer, 500);
    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guestEmail, staffSession]);

  useEffect(() => {
    let cancelled = false;
    const locationId = event?.location_id ? Number(event.location_id) : null;

    const initializeAuthorizeNet = async () => {
      setAuthorizeApiLoginId('');
      setAuthorizeClientKey('');
      setAuthorizeLocationId(null);
      setAuthorizeUnavailable(false);

      if (!locationId) return;

      try {
        const response = await getAuthorizeNetPublicKey(locationId);
        if (cancelled) return;

        const apiLoginId = response.api_login_id;
        const clientKey = response.client_key;
        const environment = response.environment || 'sandbox';

        if (apiLoginId) {
          setAuthorizeApiLoginId(apiLoginId);
          setAuthorizeClientKey(clientKey || apiLoginId);
          setAuthorizeLocationId(locationId);
          setAuthorizeEnvironment(environment as 'sandbox' | 'production');
          await loadAcceptJS(environment as 'sandbox' | 'production');
        } else {
          setAuthorizeUnavailable(true);
        }
      } catch (error) {
        if (cancelled) return;
        console.error('Failed to load Authorize.Net settings:', error);
        setAuthorizeUnavailable(true);
      }
    };
    initializeAuthorizeNet();

    return () => {
      cancelled = true;
    };
  }, [event?.location_id]);

  useEffect(() => {
    if (!event) {
      setFeeBreakdown(null);
      setFeeBreakdownLoading(false);
      return;
    }
    let cancelled = false;
    setFeeBreakdownLoading(true);
    const timeoutId = setTimeout(async () => {
      try {
        const basePrice = (parseFloat(event.price) * quantity) +
          Object.entries(selectedAddOns).reduce((sum, [id, qty]) => {
            const addon = event.add_ons?.find(a => a.id === parseInt(id));
            return sum + (addon ? parseFloat(addon.price) * qty : 0);
          }, 0);
        const response = await feeSupportService.getForEntity({
          entity_type: 'event',
          entity_id: event.id,
          base_price: basePrice,
          location_id: event.location_id,
        });
        if (cancelled) return;
        if (response.success && response.data) {
          setFeeBreakdown(response.data);
        }
      } catch {
        if (cancelled) return;
        setFeeBreakdown(null);
      } finally {
        if (!cancelled) setFeeBreakdownLoading(false);
      }
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [event, quantity, selectedAddOns, feeRefresh]);

  useEffect(() => {
    if (!event || !selectedDate) {
      setSpecialPricingBreakdown(null);
      setSpecialChecking(false);
      setSpecialCheckFailed(false);
      return;
    }
    let cancelled = false;
    setSpecialChecking(true);
    setSpecialCheckFailed(false);
    const timeoutId = setTimeout(async () => {
      try {
        const breakdown = await specialPricingService.getPriceBreakdown({
          entity_type: 'event',
          entity_id: event.id,
          base_price: parseFloat(event.price),
          quantity,
          date: selectedDate,
          time: selectedTime || undefined,
          location_id: event.location_id,
        });
        if (cancelled) return;
        setSpecialChecking(false);
        if (breakdown.has_special_pricing) {
          setSpecialPricingBreakdown(breakdown);
        } else {
          setSpecialPricingBreakdown(null);
        }
      } catch {
        if (cancelled) return;
        setSpecialChecking(false);
        setSpecialCheckFailed(true);
        setSpecialPricingBreakdown(null);
      }
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [event, quantity, selectedDate, selectedTime, specialAttempt]);

  const { deals: specialDeals, dealDates } = useSpecialDeals('event', event?.id ?? null, event?.location_id ?? null);

  const loadEvent = async () => {
    setLoading(true);
    try {
      const res = await eventService.getPublicEvent(parseInt(eventId!));
      if (!res.success || !res.data) {
        setError('Event not found');
        setLoading(false);
        return;
      }

      const eventData = res.data;
      if (!eventData.is_active) {
        setError('This event is no longer available');
        setLoading(false);
        return;
      }
      const endDate = eventData.end_date || eventData.start_date;
      if (new Date(endDate) < new Date(new Date().toISOString().split('T')[0])) {
        setError('This event has already ended');
        setLoading(false);
        return;
      }

      setEvent(res.data);

      if (!pageViewFiredRef.current) {
        pageViewFiredRef.current = true;
        void trackPageView({
          page_type: 'event_buy',
          entity_type: 'event',
          entity_id: res.data.id,
        });
      }

      const dateRes = await eventService.getAvailableDates(parseInt(eventId!));
      setAvailableDates(dateRes.dates || []);

      if (res.data.date_type === 'one_time' && dateRes.dates?.length === 1) {
        setSelectedDate(dateRes.dates[0]);
      }
    } catch {
      setError('Failed to load event details');
    } finally {
      setLoading(false);
    }
  };

  const loadTimeSlots = async (date: string) => {
    setLoadingSlots(true);
    try {
      const res = await eventService.getAvailableTimeSlots(parseInt(eventId!), date);
      setTimeSlots(res.time_slots || []);
      setSlotRemaining(res.remaining_tickets ?? null);
      setSelectedTime(prev => (res.time_slots || []).includes(prev) ? prev : '');
    } catch {
      setTimeSlots([]);
      setSlotRemaining(null);
    } finally {
      setLoadingSlots(false);
    }
  };

  useEffect(() => {
    const computeClosures = async () => {
      if (!event?.location_id) return;
      try {
        const response = await dayOffService.getDayOffsByLocation(event.location_id);
        if (!response.success || !response.data) return;
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        const toDateStr = (d: Date) => {
          const y = d.getFullYear();
          const m = (d.getMonth() + 1).toString().padStart(2, '0');
          const day = d.getDate().toString().padStart(2, '0');
          return `${y}-${m}-${day}`;
        };
        const toMinutes = (t: string) => {
          const [h, m] = t.split(':').map(Number);
          return h * 60 + (m || 0);
        };
        const fromMinutes = (total: number) => {
          const h = Math.floor(total / 60);
          const m = total % 60;
          return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
        };
        const interval = event.interval_minutes || 60;
        const startM = toMinutes(event.time_start ?? '00:00');
        const rawEndM = toMinutes(event.time_end ?? '00:00');
        const endM = rawEndM <= startM ? rawEndM + 24 * 60 : rawEndM;
        const eventSlots: string[] = [];
        if (event.time_start && event.time_end) {
          for (let cur = startM; cur < endM; cur += interval) {
            if (cur + interval > endM) break;
            eventSlots.push(fromMinutes(cur));
          }
        }
        const wrapsPastMidnight = rawEndM <= startM && rawEndM > 0;
        const tonight = (time?: string | null) => {
          if (!time || !wrapsPastMidnight) return time ?? null;
          const minutes = toMinutes(time);
          return minutes <= rawEndM ? fromMinutes(minutes + 24 * 60) : time;
        };
        const isSlotBlocked = (slotStart: string, slotEnd: string, closures: Array<{ time_start?: string | null; time_end?: string | null }>) =>
          isSlotBlockedByClosure(slotStart, slotEnd, closures.map(closure => (
            closure.time_start && closure.time_end && toMinutes(closure.time_end) > rawEndM
              ? closure
              : { time_start: tonight(closure.time_start), time_end: tonight(closure.time_end) }
          )));
        const partialByDate: Record<string, Array<{ time_start?: string | null; time_end?: string | null }>> = {};
        const fullDay = new Set<string>();
        response.data.forEach((dayOff: DayOff) => {
          const isLocationWide = !dayOff.package_ids?.length && !dayOff.room_ids?.length && !dayOff.attraction_ids?.length && !dayOff.event_ids?.length;
          const appliesToEvent = !!dayOff.event_ids?.includes(event.id);
          if (!isLocationWide && !appliesToEvent) return;
          const rawDate = dayOff.date.split('T')[0];
          const offDate = new Date(rawDate + 'T00:00:00');
          const hasTimeRestriction = !!(dayOff.time_start || dayOff.time_end);
          const targetDates: string[] = [];
          if (dayOff.is_recurring) {
            const currYear = new Date(now.getFullYear(), offDate.getMonth(), offDate.getDate());
            const nextYear = new Date(now.getFullYear() + 1, offDate.getMonth(), offDate.getDate());
            if (currYear >= now) targetDates.push(toDateStr(currYear));
            targetDates.push(toDateStr(nextYear));
          } else if (offDate >= now) {
            targetDates.push(rawDate);
          }
          targetDates.forEach((dateStr) => {
            if (hasTimeRestriction) {
              if (!partialByDate[dateStr]) partialByDate[dateStr] = [];
              partialByDate[dateStr].push({ time_start: dayOff.time_start, time_end: dayOff.time_end });
            } else {
              fullDay.add(dateStr);
            }
          });
        });
        const partial = new Set<string>();
        const blocked = new Set<string>(fullDay);
        Object.entries(partialByDate).forEach(([dateStr, closures]) => {
          if (fullDay.has(dateStr)) return;
          const openSlots = eventSlots.filter(slot => !isSlotBlocked(slot, fromMinutes(toMinutes(slot) + interval), closures));
          if (eventSlots.length > 0 && openSlots.length === 0) {
            blocked.add(dateStr);
          } else {
            partial.add(dateStr);
          }
        });
        setPartialClosureDates(partial);
        setFullyBlockedDates(blocked);
      } catch {
      }
    };
    computeClosures();
  }, [event]);

  useEffect(() => {
    if (selectedDate && fullyBlockedDates.has(selectedDate)) {
      setSelectedDate('');
    }
  }, [fullyBlockedDates, selectedDate]);

  const selectableDates = useMemo(
    () => availableDates.filter(d => !fullyBlockedDates.has(d)),
    [availableDates, fullyBlockedDates]
  );

  const included = useMemo(
    () => resolveBullets(event?.features, event?.description),
    [event?.features, event?.description]
  );

  const eventPrice = event ? parseFloat(event.price) : 0;
  const ticketSubtotal = eventPrice * quantity;
  const addOnTotal = event?.add_ons
    ? Object.entries(selectedAddOns).reduce((sum, [id, qty]) => {
        const addon = event.add_ons!.find(a => a.id === parseInt(id));
        return sum + (addon ? parseFloat(addon.price) * qty : 0);
      }, 0)
    : 0;
  const baseTotal = ticketSubtotal + addOnTotal;
  const specialPricingDiscount = specialPricingBreakdown?.has_special_pricing ? specialPricingBreakdown.total_discount : 0;
  const totalAfterSpecialPricing = Math.max(0, baseTotal - specialPricingDiscount);
  const totalBeforeMembership = feeBreakdown ? feeBreakdown.total - specialPricingDiscount : totalAfterSpecialPricing;

  const benefitItems = useMemo<MembershipBenefitQuoteItem[]>(() => {
    if (!event) return [];
    const list: MembershipBenefitQuoteItem[] = [
      { type: 'event', id: event.id, unit_price: eventPrice, quantity },
    ];
    if (event.add_ons) {
      Object.entries(selectedAddOns).forEach(([idStr, qty]) => {
        const id = parseInt(idStr);
        const addon = event.add_ons!.find((a) => a.id === id);
        if (addon && qty > 0) list.push({ type: 'addon', id, unit_price: parseFloat(addon.price), quantity: qty });
      });
    }
    return list;
  }, [event, eventPrice, quantity, selectedAddOns]);

  const membershipBenefits = useMembershipBenefits(customerData?.id ?? null, event?.location_id ?? null, benefitItems, { self: true });
  const membershipDiscount = membershipBenefits.discount;
  const totalAmount = Math.max(0, totalBeforeMembership - membershipDiscount);
  const singleDueEstimate = Math.max(0, Math.round(totalAmount * 100) / 100);

  const checkoutLocationId = (event?.location_id ? Number(event.location_id) : null) ?? cart?.items[0]?.locationId ?? null;
  const orderPreDue = orderQuote ? Number(orderQuote.total_amount) : null;
  const displayDue = orderMode
    ? Math.max(0, orderPreDue ?? 0)
    : singleDueEstimate;
  const cardEntryRequired = displayDue > 0;
  const { locations: storefrontLocations } = useStorefrontLocations();
  const orderFeesApply = orderQuote?.payment_fees_apply === true;
  const singleBookingFeeLines = paymentFeesForSingle(feeBreakdown?.payment_fees, feeBreakdown?.payment_fees_apply === true, singleDueEstimate, singleDueEstimate, feeBreakdown?.fees);
  const sidebarBookingFeeLines = placedOrder ? [] : singleBookingFeeLines;
  const sidebarBookingFee = sumFeeLines(sidebarBookingFeeLines);
  const orderBookingFeeLines = orderQuote
    ? paymentFeesForOrder(orderQuote.lines, orderFeesApply, displayDue, Number(orderQuote.total_amount))
    : [];
  const bookingFeeLines = orderMode ? orderBookingFeeLines : singleBookingFeeLines;
  const bookingFeeNow = sumFeeLines(bookingFeeLines);
  const bookingFeeLoading = orderMode ? orderQuoteLoading : feeBreakdownLoading;
  const payNowTotal = withBookingFee(displayDue, bookingFeeNow);
  const callToBookVenue = checkoutLocationId ? findLocationById(storefrontLocations, checkoutLocationId) : undefined;
  const eventCallToBook = Boolean(event) && eventIsCallToBook(event);

  useAbandonedCheckout({
    enabled: true,
    locationId: checkoutLocationId,
    name: guestName,
    phone: guestPhone,
    email: guestEmail,
    entityType: 'event',
    entityId: event?.id ?? null,
    entityName: event?.name ?? null,
    preferredDate: selectedDate,
    preferredTime: selectedTime,
    reachedDetails: currentStep >= 2,
    stepLabel: currentStep === 1 ? 'Tickets' : currentStep === 2 ? 'Your details' : 'Payment',
    estimatedTotal: totalAmount,
    items: orderMode && cart
      ? cart.items.map(item => ({ name: item.name, quantity: item.quantity }))
      : event
        ? [{ name: event.name, quantity }]
        : undefined,
    completed: purchaseComplete,
  });

  // Resolve human-readable item names for membership discount labels.
  const eventItemName = (type: string, id: number | null | undefined): string | undefined => {
    if (type === 'event') return event?.name ?? undefined;
    if (type === 'addon') return event?.add_ons?.find((a) => a.id === id)?.name ?? undefined;
    return undefined;
  };

  const formatTime = (t: string) => {
    const [h, m] = t.split(':');
    const hour = parseInt(h);
    return `${hour % 12 || 12}:${m} ${hour >= 12 ? 'PM' : 'AM'}`;
  };

  const formatDate = (d: string) =>
    new Date(d.substring(0, 10) + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

  useEffect(() => {
    if (!slug && !rawEventId && (cart?.items.length ?? 0) === 0 && !purchaseComplete) {
      navigate('/cart', { replace: true });
    }
  }, [slug, rawEventId, cart?.items.length, purchaseComplete, navigate]);

  useEffect(() => {
    if (!orderMode || orderPrefilled || !event || !anchorItem) return;
    setQuantity(anchorItem.quantity);
    if (anchorItem.scheduledDate) setSelectedDate(anchorItem.scheduledDate);
    if (anchorItem.scheduledTime) setSelectedTime(anchorItem.scheduledTime);
    setOrderPrefilled(true);
  }, [orderMode, orderPrefilled, event, anchorItem]);

  const orderItemsPayload = useMemo(() => {
    if (!orderMode || !event || !cart || !anchorItem) return null;
    const rest = cart.items.filter(i => i.key !== anchorItem.key);
    return [
      {
        key: anchorItem.key,
        type: 'event' as const,
        id: Number(event.id),
        name: event.name,
        locationId: event.location_id,
        unitPrice: Number(event.price),
        quantity,
        scheduledDate: selectedDate || null,
        scheduledTime: selectedTime || null,
        addOns: Object.entries(selectedAddOns)
          .filter(([, qty]) => qty > 0)
          .map(([idStr, qty]) => ({ id: Number(idStr), name: '', price: 0, quantity: qty })),
      },
      ...rest,
    ];
  }, [orderMode, event, cart, anchorItem, quantity, selectedDate, selectedTime, selectedAddOns]);

  useEffect(() => {
    if (!orderMode || !orderItemsPayload || !selectedDate || !selectedTime) {
      setOrderQuote(null);
      setOrderQuoteLoading(false);
      return;
    }
    let cancelled = false;
    setOrderQuoteLoading(true);
    const t = setTimeout(() => {
      ticketOrderService
        .quote(orderItemsPayload, true, true)
        .then(q => { if (!cancelled) setOrderQuote(q); })
        .catch(() => {})
        .finally(() => { if (!cancelled) setOrderQuoteLoading(false); });
    }, 400);
    return () => { cancelled = true; clearTimeout(t); };
  }, [orderMode, orderItemsPayload, selectedDate, selectedTime, feeRefresh]);

  const customFieldItems = useMemo(() => {
    const items: { type: 'package' | 'attraction' | 'event'; id: number }[] = [];
    if (event?.id) items.push({ type: 'event', id: Number(event.id) });
    if (orderMode && cart) cart.items.forEach(item => items.push({ type: item.type, id: Number(item.id) }));
    return items.filter((item, i, all) => all.findIndex(x => x.type === item.type && x.id === item.id) === i);
  }, [event?.id, orderMode, cart]);

  const customFieldKey = customFieldItems.map(item => `${item.type}:${item.id}`).sort().join(',');

  useEffect(() => {
    if (!customFieldItems.length) {
      setCustomFields([]);
      return;
    }
    let cancelled = false;
    customFieldService
      .applicableForItems(customFieldItems)
      .then(list => {
        if (cancelled) return;
        setCustomFieldsUnavailable(list === null);
        const fields = list ?? [];
        setCustomFields(fields);
        setCustomFieldAnswers(prev => pruneCustomFieldAnswers(prev, fields));
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customFieldKey]);

  const handlePurchase = async (e?: React.MouseEvent) => {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    setError('');
    setPaymentError('');

    if (!selectedDate || !selectedTime) {
      setError('Please select a date and time slot');
      return;
    }
    if (!guestName.trim()) {
      setError('Please enter your name');
      return;
    }
    if (!guestEmail.trim()) {
      setError('Please enter your email');
      return;
    }

    const now = Date.now();
    if (isSubmittingRef.current) return;
    if (purchaseComplete) return;
    if (now - lastSubmitTimeRef.current < 3000) {
      setError('Please wait a moment before trying again.');
      return;
    }

    const dedupFingerprint = `${eventId}-${guestEmail}-${quantity}-${totalAmount.toFixed(2)}`;
    const lastPurchaseKey = localStorage.getItem('_lastEventPurchaseKey');
    const lastPurchaseTime = Number(localStorage.getItem('_lastEventPurchaseTime') || '0');
    if (dedupFingerprint === lastPurchaseKey && now - lastPurchaseTime < 60000) {
      setToast({ message: 'This purchase was already submitted. Please wait before trying again.', type: 'error' });
      return;
    }

    const stErrors: Record<string, string> = {};
    if (!signatureImage) {
      stErrors.signature = 'Please provide your signature before proceeding.';
    }
    if (!termsAccepted) {
      stErrors.terms = 'You must agree to the Terms & Conditions to proceed.';
    }
    if (Object.keys(stErrors).length > 0) {
      setSignatureTermsErrors(stErrors);
      isSubmittingRef.current = false;
      return;
    }
    setSignatureTermsErrors({});

    const dueBeforeCharge = orderMode && orderQuote
      ? Math.max(0, orderQuote.total_amount)
      : singleDueEstimate;
    const cardRequired = dueBeforeCharge > 0;

    // validate() answers null when the card can be charged, so only a missing form means "still loading".
    const cardError = cardRequired ? (cardFormRef.current ? cardFormRef.current.validate() : 'Payment system is still loading. Please wait a moment and try again.') : null;
    if (cardError) {
      setPaymentError(cardError);
      isSubmittingRef.current = false;
      return;
    }
    if (cardRequired && (!event?.location_id || (cardFormRef.current?.processor === 'authorizenet' && !authorizeUnavailable && authorizeLocationId !== Number(event.location_id)))) {
      setPaymentError('Payment system is still loading for this location. Please wait a moment and try again.');
      isSubmittingRef.current = false;
      return;
    }

    isSubmittingRef.current = true;
    lastSubmitTimeRef.current = now;

    try {
      setSubmitting(true);
      setIsProcessingPayment(true);
      setPaymentError('');

      const addOnsPayload = Object.entries(selectedAddOns).map(([id, qty]) => {
        const addon = event!.add_ons!.find(a => a.id === parseInt(id));
        return {
          add_on_id: parseInt(id),
          quantity: qty,
          price_at_purchase: addon ? parseFloat(addon.price) : 0,
        };
      });



      const [firstName, ...rest] = guestName.trim().split(' ');
      const customerBillingData = {
        first_name: firstName || guestName,
        last_name: rest.join(' ') || '',
        email: guestEmail,
        phone: guestPhone,
        address: billingAddress,
        address2: billingAddress2,
        city: billingCity,
        state: billingState,
        zip: billingZip,
        country: billingCountry,
      };

      if (orderMode && orderItemsPayload && cart) {
        let order: PlacedOrder | null = null;

        try {
          setNextTrackingId();
          order = await ticketOrderService.checkout(orderItemsPayload, {
            customer_id: selectedCustomerId || customerData?.id || undefined,
            guest_name: guestName,
            guest_email: guestEmail,
            guest_phone: guestPhone || undefined,
            guest_address: billingAddress || undefined,
            guest_city: billingCity || undefined,
            guest_state: billingState || undefined,
            guest_zip: billingZip || undefined,
            guest_country: billingCountry || undefined,
            sms_consent: smsConsent,
            custom_fields: toCustomFieldPayload(customFieldAnswers),
            payment_method: 'authorize.net',
            notes: specialRequests || `Bulk order — ${orderItemsPayload.length} items`,
            checkout_key: checkoutKeyRef.current,
          });
        } catch (createErr) {
          if (createErr instanceof OrderAlreadyPlacedError) {
            setPlacedOrder(createErr.order);
            setPaidBookingFee(createErr.bookingFee);
            checkoutKeyRef.current = newCheckoutKey();
            const stillInCart = removeOrderedItems(cart, createErr.order);
            setToast({ message: stillInCart > 0 ? `${createErr.message} The other items in your cart still need checking out.` : createErr.message, type: 'success' });
            setPurchaseComplete(true);
            if (!staffSession) celebrate();
            setCurrentStep(4);
            return;
          }
          throw new Error(
            createErr instanceof Error && createErr.message
              ? createErr.message
              : "We couldn't process your order right now. No charges were made.",
          );
        }

        try {
          const orderQr = await generateOrderQRCode(order.id);
          setOrderQrImage(orderQr);
          void ticketOrderService.storeQrCode(order.id, orderQr);
        } catch { void 0; }

        if (Number(order.total_amount) <= 0) {
          setPlacedOrder(await ticketOrderService.get(order.id).catch(() => ({ ...order, amount_paid: 0, remaining_balance: 0, status: 'confirmed' })));
          checkoutKeyRef.current = newCheckoutKey();
          cart.clear();
          setToast({ message: 'Order confirmed!', type: 'success' });
          setPurchaseComplete(true);
          if (!staffSession) celebrate();
          setCurrentStep(4);
          return;
        }

        const orderChargeBookingFee = sumFeeLines(paymentFeesForOrder(
          withQuoteRates(order.lines, orderQuote?.lines),
          orderFeesApply,
          Number(order.total_amount),
          Number(order.total_amount),
          Number(order.amount_paid) || 0,
        ));

        if (!cardComplete && !processorPays) {
          await ticketOrderService.rollback(order.id).catch(() => void 0);
          throw new Error(`This order still owes $${withBookingFee(Number(order.total_amount), orderChargeBookingFee).toFixed(2)}${orderChargeBookingFee > 0 ? ` (including a $${orderChargeBookingFee.toFixed(2)} booking fee)` : ''}. Please enter your card details and try again.`);
        }


        let orderPayment;
        try {
          orderPayment = await cardFormRef.current!.charge({
              location_id: event!.location_id,
              amount: order.total_amount,
              booking_fee: orderChargeBookingFee,
              order_id: order.reference_number.slice(0, 20),
              description: `ZapZone order ${order.reference_number}`,
              customer_id: selectedCustomerId || customerData?.id || undefined,
              signature_image: signatureImage || undefined,
              terms_accepted: termsAccepted,
              payable_id: order.id,
              payable_type: PAYMENT_TYPE.TICKET_ORDER,
              send_email: false,
            }, customerBillingData);
        } catch (paymentErr) {
          if (!(paymentErr instanceof PaymentOutcomeUnknownError)) {
            await ticketOrderService.rollback(order.id);
          }
          throw paymentErr;
        }

        if (!orderPayment.success) {
          await ticketOrderService.rollback(order.id);
          throw new Error(orderPayment.message || 'Your payment could not be processed. No charges were made to your card.');
        }

        setPlacedOrder(await ticketOrderService.get(order.id).catch(() => ({ ...order, amount_paid: order.total_amount, remaining_balance: 0, status: 'confirmed' })));
        setPaidBookingFee(Number(orderPayment.booking_fee ?? orderChargeBookingFee) || 0);
        checkoutKeyRef.current = newCheckoutKey();
        cart.clear();
        setPurchaseComplete(true);
        if (!staffSession) celebrate();
        setCurrentStep(4);
        return;
      }

      let response;
      let submitBreakdown: FeeBreakdown | null = feeBreakdown;
      try {
        setNextTrackingId();
        const submitBasePrice = event
          ? (parseFloat(event.price) * quantity) +
            Object.entries(selectedAddOns).reduce((sum, [id, qty]) => {
              const addon = event.add_ons?.find(a => a.id === parseInt(id));
              return sum + (addon ? parseFloat(addon.price) * qty : 0);
            }, 0)
          : 0;
        const freshBreakdown = event
          ? await resolveFeeBreakdown('event', event.id, submitBasePrice, event.location_id)
          : null;
        const freshFeeTotal = freshBreakdown ? freshBreakdown.total : null;
        submitBreakdown = freshBreakdown ?? feeBreakdown;
        const submitTotalBeforeMembership = freshFeeTotal !== null
          ? freshFeeTotal - specialPricingDiscount
          : totalBeforeMembership;
        const submitTotalAmount = Math.max(0, submitTotalBeforeMembership - membershipDiscount);

        response = await eventPurchaseService.createPurchase({
          event_id: parseInt(eventId!),
          customer_id: selectedCustomerId || customerData?.id || undefined,
          location_id: event!.location_id,
          guest_name: guestName,
          guest_email: guestEmail,
          guest_phone: guestPhone || undefined,
          sms_consent: smsConsent,
          custom_fields: toCustomFieldPayload(customFieldAnswers),
          purchase_date: selectedDate,
          purchase_time: selectedTime,
          quantity,
          total_amount: submitTotalAmount,
          amount_paid: 0,
          discount_amount: (specialPricingDiscount + membershipDiscount) > 0 ? (specialPricingDiscount + membershipDiscount) : undefined,
          membership_id: membershipBenefits.membershipId ?? undefined,
          membership_applied: membershipBenefits.applied.length > 0 ? membershipBenefits.applied : undefined,
          payment_method: 'authorize.net',
          payment_status: 'pending',
          special_requests: specialRequests || undefined,
          send_email: false,
          applied_fees: buildAppliedFees(submitBreakdown).length > 0 ? buildAppliedFees(submitBreakdown) : undefined,
          applied_discounts: (() => {
            const items = [
              ...buildAppliedDiscounts(specialPricingBreakdown),
              ...buildMembershipDiscount(membershipBenefits, submitTotalBeforeMembership, eventItemName),
            ];
            return items.length > 0 ? items : undefined;
          })(),
          add_ons: addOnsPayload.length > 0 ? addOnsPayload : undefined,
          checkout_key: checkoutKeyRef.current,
        });
      } catch (createErr) {
        const refusal = (createErr as { response?: { status?: number; data?: { code?: string; message?: string; booking_fee?: number; data?: { purchase_date?: string | null; purchase_time?: string | null; quantity?: number; amount_paid?: number } } } })?.response;
        if (refusal?.status === 409 && refusal.data?.code === 'ALREADY_PURCHASED') {
          const earlier = refusal.data.data;
          if (earlier) {
            setExistingPurchase({
              date: String(earlier.purchase_date ?? selectedDate).split('T')[0],
              time: String(earlier.purchase_time ?? selectedTime).slice(0, 5),
              quantity: Number(earlier.quantity ?? quantity),
              paid: Number(earlier.amount_paid ?? 0),
            });
          }
          setPaidBookingFee(Number(refusal.data.booking_fee ?? 0) || 0);
          setToast({ message: refusal.data.message || 'This purchase already went through, so your card was not charged again.', type: 'success' });
          checkoutKeyRef.current = newCheckoutKey();
          setPurchaseComplete(true);
          if (!staffSession) celebrate();
          setCurrentStep(4);
          return;
        }
        console.error('Purchase creation failed:', createErr);
        const sentByServer = refusal?.data?.message;
        const raisedHere = !(createErr as { isAxiosError?: boolean })?.isAxiosError && createErr instanceof Error ? createErr.message : '';
        throw new Error(sentByServer || raisedHere || 'We couldn\'t process your order right now. No charges were made. Please try again.');
      }

      const createdPurchase = response.data || response;
      const serverTotal = Number(createdPurchase.total_amount ?? totalAmount);
      const serverPaid = Number(createdPurchase.amount_paid ?? 0);
      const serverDue = Math.max(0, Math.round((serverTotal - serverPaid) * 100) / 100);

      if (serverDue <= 0 && createdPurchase.status === 'confirmed') {
        checkoutKeyRef.current = newCheckoutKey();
        setToast({ message: 'Purchase confirmed!', type: 'success' });
        setPurchaseComplete(true);
        if (!staffSession) celebrate();
        setCurrentStep(4);
        return;
      }

      if (serverDue <= 0) {
        try {
          await eventPurchaseService.forceDeletePurchase(createdPurchase.id);
        } catch { void 0; }
        throw new Error('The price of this order changed while you were checking out. Nothing was charged — please try again.');
      }

      const chargeBookingFee = sumFeeLines(paymentFeesForSingle(
        feeBreakdown?.payment_fees,
        feeBreakdown?.payment_fees_apply === true,
        serverDue,
        serverTotal,
        Array.isArray(createdPurchase.applied_fees) ? createdPurchase.applied_fees : [],
        serverPaid,
      ));

      if (!cardComplete && !processorPays) {
        try {
          await eventPurchaseService.forceDeletePurchase(createdPurchase.id);
        } catch { void 0; }
        throw new Error(`This order still owes $${withBookingFee(serverDue, chargeBookingFee).toFixed(2)}${chargeBookingFee > 0 ? ` (including a $${chargeBookingFee.toFixed(2)} booking fee)` : ''}. Please enter your card details and try again.`);
      }

      const paymentData = {
        location_id: event!.location_id,
        amount: serverDue,
        booking_fee: chargeBookingFee,
        order_id: `E${event!.id}-${Date.now().toString().slice(-8)}`,
        description: `Event Purchase: ${event!.name}`,
        customer_id: selectedCustomerId || customerData?.id || undefined,
        signature_image: signatureImage || undefined,
        terms_accepted: termsAccepted,
        payable_id: createdPurchase.id,
        payable_type: PAYMENT_TYPE.EVENT_PURCHASE,
        send_email: true,
        applied_fees: buildAppliedFees(submitBreakdown).length > 0 ? buildAppliedFees(submitBreakdown) : null,
      };

      let paymentResponse;
      try {
        paymentResponse = await cardFormRef.current!.charge(paymentData, customerBillingData);
      } catch (paymentErr) {
        if (!(paymentErr instanceof PaymentOutcomeUnknownError)) {
          console.error('❌ Payment processing error, force deleting purchase:', createdPurchase.id);
          try {
            await eventPurchaseService.forceDeletePurchase(createdPurchase.id);
            console.log('🗑️ Purchase force deleted due to payment processing error');
          } catch (deleteErr) {
            console.error('⚠️ Failed to delete purchase after payment error:', deleteErr);
          }
        }
        throw paymentErr;
      }

      if (!paymentResponse.success) {
        console.error('❌ Payment failed, force deleting purchase:', createdPurchase.id);
        try {
          await eventPurchaseService.forceDeletePurchase(createdPurchase.id);
          console.log('🗑️ Purchase force deleted due to payment failure');
        } catch (deleteErr) {
          console.error('⚠️ Failed to delete purchase after payment failure:', deleteErr);
        }
        throw new Error(paymentResponse.message || 'Your payment could not be processed. No charges were made. Please check your card details and try again.');
      }

      checkoutKeyRef.current = newCheckoutKey();
      setToast({ message: 'Purchase confirmed! Receipt sent to your email.', type: 'success' });

      localStorage.setItem('_lastEventPurchaseKey', dedupFingerprint);
      localStorage.setItem('_lastEventPurchaseTime', Date.now().toString());

      setPaidBookingFee(Number(paymentResponse.booking_fee ?? chargeBookingFee) || 0);
      setPurchaseComplete(true);
      if (!staffSession) celebrate();
      setCurrentStep(4);
    } catch (err: unknown) {
      if (isBookingFeeChanged(err)) {
        setFeeRefresh(n => n + 1);
      }
      const errorMsg = getPaymentErrorMessage(err);
      setPaymentError(errorMsg);
      setToast({ message: errorMsg, type: 'error' });
    } finally {
      setSubmitting(false);
      setIsProcessingPayment(false);
      isSubmittingRef.current = false;
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <LoadingSpinner size="medium" logoSrc={brand.logoPath} />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-500 text-lg">Event not found</p>
          <button onClick={() => navigate('/')} className="mt-4 text-blue-600 hover:underline">Go Home</button>
        </div>
      </div>
    );
  }

  const hiddenFromGuests = callToBookVenue?.show_on_main_page === false;
  if (callToBookVenue && hiddenFromGuests && !hasStaffSession()) {
    return <LocationUnavailable name={callToBookVenue.name} city={callToBookVenue.city} phone={callToBookVenue.phone} />;
  }

  const orderedAddOns: EventAddOn[] = event
    ? (event.add_ons_order && event.add_ons
        ? event.add_ons_order.map(id => event.add_ons!.find(a => a.id === id)).filter(Boolean) as EventAddOn[]
        : event.add_ons || [])
    : [];

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-blue-50/40">
      {hiddenFromGuests && <StaffPreviewBanner name={callToBookVenue?.name} city={callToBookVenue?.city} />}

      <style>{`
        @keyframes mobile-summary-fade-in { from { opacity: 0; } to { opacity: 1; } }
        @keyframes mobile-summary-slide-in { from { transform: translateX(-100%); } to { transform: translateX(0); } }
        .animate-mobile-summary-fade-in { animation: mobile-summary-fade-in 0.25s ease-out both; }
        .animate-mobile-summary-slide-in { animation: mobile-summary-slide-in 0.3s cubic-bezier(0.32,0.72,0,1) both; }
      `}</style>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 md:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 md:gap-8">

          <div className="lg:col-span-2">
            <div className="lg:hidden mb-4 px-1 pt-12">
              <h1 className="text-2xl font-bold text-gray-900 leading-tight">{event.name}</h1>
              {event.location && (
                <div className="flex items-center gap-1.5 mt-1.5 text-sm text-gray-600">
                  <MapPin className="h-4 w-4 text-blue-600 flex-shrink-0" />
                  <span className="font-medium">{event.location.name}</span>
                </div>
              )}
            </div>
            {orderMode && cart && currentStep >= 2 && currentStep < 4 && (
              <div className="bg-white shadow-md rounded-2xl p-4 md:p-5 mb-4">
                <div className="flex items-center justify-between mb-2">
                  <h2 className="text-sm md:text-base font-bold text-gray-900">Your order — {cart.items.length} items · {cart.items.reduce((n, i) => n + i.quantity, 0)} tickets</h2>
                  <button type="button" onClick={() => navigate('/cart')} className="text-xs font-semibold text-blue-800 hover:text-blue-900">
                    Edit cart
                  </button>
                </div>
                <div className="divide-y divide-gray-100">
                  {(orderItemsPayload ?? []).map((line, i) => {
                    const priced = orderQuote?.lines.find(l => l.position === i + 1);
                    return (
                      <div key={line.key ?? i} className="py-2 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <span className="min-w-0 truncate font-semibold text-gray-900">
                            {line.quantity}× {line.name}
                            {line.scheduledDate ? ` · ${line.scheduledDate}` : ''}
                            {line.scheduledTime ? ` ${convertTo12Hour(line.scheduledTime)}` : ''}
                          </span>
                          <span className="tabular-nums font-semibold text-gray-900 flex-shrink-0">
                            {priced ? `$${priced.total_amount.toFixed(2)}` : '—'}
                          </span>
                        </div>
                        {priced && (
                          <div className="mt-0.5 space-y-0.5 text-xs text-gray-600">
                            <p>{priced.quantity} × ${priced.unit_price.toFixed(2)}</p>
                            {priced.applied_discounts.map((d, di) => (
                              <p key={di} className="text-emerald-700">− ${(d.discount_amount ?? 0).toFixed(2)} {d.name ?? 'Special pricing'}{d.discount_label ? ` (${perTicketLabel(d)})` : ''}</p>
                            ))}
                            {(priced.add_ons ?? []).map((ao, ai) => (
                              <p key={`a${ai}`}>+ {ao.quantity}× {ao.name} · ${(ao.line_total ?? ao.price_at_purchase * ao.quantity).toFixed(2)}</p>
                            ))}
                            {priced.fee_total > 0 && <p>+ ${priced.fee_total.toFixed(2)} fees</p>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="pt-2 mt-1 border-t border-gray-200 space-y-1 text-sm">
                  <div className="flex items-center justify-between"><span className="text-gray-500">Subtotal</span><span className="tabular-nums text-gray-900">{orderQuote ? `$${orderQuote.subtotal.toFixed(2)}` : '—'}</span></div>
                  {orderQuote && orderQuote.discount_amount > 0 && (
                    <div className="flex items-center justify-between"><span className="text-emerald-700">Discounts</span><span className="tabular-nums text-emerald-700">−${orderQuote.discount_amount.toFixed(2)}</span></div>
                  )}
                  {orderQuote && orderQuote.fee_total > 0 && (
                    <div className="flex items-center justify-between"><span className="text-gray-500">Fees</span><span className="tabular-nums text-gray-900">${orderQuote.fee_total.toFixed(2)}</span></div>
                  )}
                  <BookingFeeRow lines={bookingFeeLines} />
                  <div className="flex items-center justify-between pt-1">
                    <span className="font-bold text-gray-900">Order total</span>
                    <span className="font-extrabold text-gray-900 tabular-nums">
                      {orderQuote ? `$${payNowTotal.toFixed(2)}` : 'pricing…'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="bg-white shadow-md rounded-2xl overflow-hidden">
              {currentStep === 1 && (
                <MobilePurchaseIntro
                  className="lg:hidden border-b border-gray-100"
                  name={event.name}
                  image={event.image ? getImageUrl(event.image) : null}
                  price={eventPrice}
                  priceUnit="per ticket"
                  priceNote="Add-ons, fees and any discounts are applied at checkout."
                  description={event.description}
                  bullets={included.bullets}
                  bulletsFromDescription={included.fromDescription}
                />
              )}

              <div className="bg-gradient-to-r from-gray-50 to-white">
                <div className="px-4 md:px-6 py-4 md:py-5">
                  <div className="flex items-center justify-between mb-2">
                    {[1, 2, 3, 4].map(step => (
                      <div key={step} className="flex items-center">
                        <div className={`w-8 h-8 md:w-9 md:h-9 rounded-full flex items-center justify-center text-xs md:text-sm font-semibold transition-all ${
                          currentStep >= step
                            ? 'bg-gradient-to-br from-blue-700 to-blue-900 text-white shadow-md'
                            : 'bg-gray-100 text-gray-400'
                        }`}>
                          {currentStep > step ? '✓' : step}
                        </div>
                        {step < 4 && (
                          <div className={`w-8 md:w-16 h-1 mx-1 md:mx-2 rounded-full transition-all ${currentStep > step ? 'bg-blue-600' : 'bg-gray-200'}`} />
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between text-xs text-gray-500">
                    <span className="hidden sm:inline truncate max-w-[45%]">{orderMode ? 'Review order' : `Tickets ${event.name}`}</span><span className="sm:hidden">{orderMode ? 'Review' : 'Qty'}</span>
                    <span className="hidden sm:inline">Your Info</span><span className="sm:hidden">Info</span>
                    <span>Payment</span>
                    <span className="hidden sm:inline">Confirmation</span><span className="sm:hidden">Done</span>
                  </div>
                </div>
              </div>

              {currentStep === 1 && (
                <div className="p-4 md:p-6 space-y-4 md:space-y-6">
                  <div>
                    {orderMode ? (
                      <>
                        <h2 className="text-lg md:text-xl font-semibold text-gray-900 mb-1">Review your <span className="text-xl md:text-2xl font-extrabold text-blue-800">order</span></h2>
                        <p className="text-xs md:text-sm text-gray-600">Check your items and quantities, then continue to your info.</p>
                      </>
                    ) : (
                      <>
                        <h2 className="text-lg md:text-xl font-semibold text-gray-900 mb-1">Select Tickets of <span className="text-xl md:text-2xl font-extrabold text-blue-800">{event.name}</span></h2>
                        <p className="text-xs md:text-sm text-gray-600">Choose your date, time, and quantity</p>
                      </>
                    )}
                  </div>

                  {orderMode && (
                    <p className="text-sm font-semibold text-gray-800">
                      Pick the date &amp; time for {event.name} — the rest of your order is listed above.
                    </p>
                  )}
                  {eventCallToBook ? (
                    <>
                      <CallToBookPanel
                        venueName={callToBookVenue?.name ?? event.location?.name ?? null}
                        venuePhone={callToBookVenue?.phone ?? null}
                        onRequestCall={() => setShowCallToBook(true)}
                      />
                      <CallToBookModal
                        open={showCallToBook}
                        onClose={() => setShowCallToBook(false)}
                        locationId={checkoutLocationId}
                        venueName={callToBookVenue?.name ?? event.location?.name ?? null}
                        venuePhone={callToBookVenue?.phone ?? null}
                        entityType="event"
                        entityId={event.id}
                        entityName={event.name}
                      />
                    </>
                  ) : (
                  <>
                  {event.date_type === 'date_range' && (
                    <div>
                      <label className="block text-sm font-medium text-gray-900 mb-2 flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-blue-500" /> Select Date
                      </label>
                      <select
                        value={selectedDate}
                        onChange={e => setSelectedDate(e.target.value)}
                        className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition"
                      >
                        <option value="">Choose a date…</option>
                        {selectableDates.map(d => (
                          <option key={d} value={d}>{formatDate(d)}{partialClosureDates.has(d) ? ' — limited hours' : ''}{dealDates?.[d] ? ` — ${dealDates[d]}` : ''}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {!orderMode && (
                    <SpecialDealNote
                      checkFailed={specialCheckFailed}
                      onRetry={() => setSpecialAttempt((n) => n + 1)}
                      deals={specialDeals}
                      selectedDate={selectedDate}
                      applied={!!specialPricingBreakdown?.has_special_pricing}
                    />
                  )}

                  {selectableDates.length === 0 && (
                    <p className="text-sm text-orange-600 bg-orange-50 rounded-lg p-3 border border-orange-100">
                      This event is not available on any upcoming dates (closed for day off).
                    </p>
                  )}

                  {selectedDate && (
                    <div>
                      <label className="block text-sm font-medium text-gray-900 mb-2 flex items-center gap-2">
                        <Clock className="h-4 w-4 text-blue-500" /> Select Time
                      </label>
                      {loadingSlots ? (
                        <div className="flex items-center gap-2 text-sm text-gray-400 py-4">
                          <div className="w-4 h-4 border-2 border-gray-200 border-t-blue-500 rounded-full animate-spin" />
                          Loading…
                        </div>
                      ) : timeSlots.length === 0 ? (
                        <p className="text-sm text-gray-400 py-4">No available time slots for this date.</p>
                      ) : (
                        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                          {timeSlots.map(slot => {
                            const left = slotRemaining?.[slot];
                            const soldOut = left != null && left <= 0;
                            return (
                            <button
                              key={slot}
                              type="button"
                              disabled={soldOut}
                              onClick={() => {
                                if (soldOut) return;
                                setSelectedTime(slot);
                                if (left != null) setQuantity(prev => Math.min(prev, Math.max(1, left)));
                              }}
                              className={`px-3 py-2.5 text-sm rounded-lg border transition disabled:opacity-50 disabled:cursor-not-allowed ${
                                selectedTime === slot
                                  ? 'bg-blue-700 text-white border-blue-700 shadow-sm'
                                  : 'bg-white text-gray-700 border-gray-300 hover:border-blue-400'
                              }`}
                            >
                              {formatTime(slot)}
                              {left != null && (
                                <span className={`block text-[10px] font-semibold ${selectedTime === slot ? 'text-blue-100' : soldOut ? 'text-red-600' : left <= 3 ? 'text-amber-600' : 'text-emerald-600'}`}>
                                  {soldOut ? 'Sold out' : `${left} left`}
                                </span>
                              )}
                            </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="pt-1">
                    <ScheduleHelpModal
                      locationId={checkoutLocationId}
                      entityType="event"
                      entityId={event.id}
                      entityName={event.name}
                      preferredDate={selectedDate}
                      preferredTime={selectedTime ? formatTime(selectedTime) : ''}
                      defaultName={guestName}
                      defaultPhone={guestPhone}
                      defaultEmail={guestEmail}
                    />
                  </div>
                  </>
                  )}

                  {!orderMode && (<>
                  <div className="bg-gradient-to-br from-blue-50 to-blue-100 rounded-xl p-6 md:p-8 shadow-sm">
                    <div className="flex items-center justify-center mb-4">
                      <ShoppingCart className="h-8 w-8 md:h-10 md:w-10 text-blue-600" />
                    </div>
                    <div className="flex items-center justify-center space-x-6 md:space-x-8">
                      <button
                        type="button"
                        onClick={() => setQuantity(Math.max(1, quantity - 1))}
                        disabled={quantity <= 1}
                        className="w-12 h-12 md:w-14 md:h-14 rounded-full bg-white shadow-md text-gray-800 flex items-center justify-center text-xl md:text-2xl font-bold hover:bg-gray-50 hover:shadow-lg transition-all active:scale-95 disabled:opacity-40"
                      >−</button>
                      <div className="text-center">
                        <input
                          type="number"
                          value={quantity}
                          onChange={e => {
                            const left = selectedTime && slotRemaining?.[selectedTime] != null ? Math.max(1, slotRemaining[selectedTime]) : Number.MAX_SAFE_INTEGER;
                            setQuantity(Math.min(left, Math.max(1, parseInt(e.target.value) || 1)));
                          }}
                          onWheel={e => (e.target as HTMLInputElement).blur()}
                          min="1"
                          className="w-20 md:w-24 text-4xl md:text-5xl font-bold text-blue-800 text-center bg-transparent border-2 border-transparent hover:border-blue-300 focus:border-blue-500 focus:outline-none rounded-lg transition-colors mb-1"
                        />
                        <div className="text-xs md:text-sm text-gray-600">{quantity === 1 ? 'ticket' : 'tickets'}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setQuantity(Math.min(selectedTime && slotRemaining?.[selectedTime] != null ? Math.max(1, slotRemaining[selectedTime]) : Number.MAX_SAFE_INTEGER, quantity + 1))}
                        className="w-12 h-12 md:w-14 md:h-14 rounded-full bg-white shadow-md text-gray-800 flex items-center justify-center text-xl md:text-2xl font-bold hover:bg-gray-50 hover:shadow-lg transition-all active:scale-95"
                      >+</button>
                    </div>
                  </div>
                  </>)}

                  {orderMode && cart && (
                    <div className="space-y-3">
                      {(orderItemsPayload ?? []).map((line, i) => {
                        const priced = orderQuote?.lines.find(l => l.position === i + 1);
                        const isAnchorLine = anchorItem != null && line.key === anchorItem.key;
                        const cartItem = cart.items.find(ci => ci.key === line.key);
                        const qty = isAnchorLine ? quantity : (cartItem?.quantity ?? line.quantity);
                        const setQty = (q: number) => {
                          const next = Math.max(1, q);
                          if (isAnchorLine) setQuantity(next);
                          if (cartItem) cart.updateQuantity(cartItem.key, next);
                        };
                        const removeLine = () => {
                          if (!cartItem) return;
                          if (isAnchorLine) {
                            setSelectedAddOns({});
                            setOrderPrefilled(false);
                          }
                          cart.removeItem(cartItem.key);
                        };
                        return (
                          <div key={line.key ?? i} className="bg-gray-50/80 border border-gray-100 rounded-xl p-4">
                            <div className="flex flex-wrap items-center gap-3">
                              <div className="min-w-0 flex-1">
                                <p className="font-bold text-gray-900">{line.name}</p>
                                <p className="text-xs text-gray-500 mt-0.5">
                                  {line.scheduledDate ?? ''}
                                  {line.scheduledTime ? ` at ${convertTo12Hour(line.scheduledTime)}` : ''}
                                </p>
                                {priced?.applied_discounts.map((d, di) => (
                                  <p key={di} className="text-xs font-semibold text-emerald-700 mt-0.5">
                                    {d.name ?? 'Special pricing'}{d.discount_label ? ` (${perTicketOffLabel(d)})` : ''}
                                  </p>
                                ))}
                              </div>
                              <div className="flex items-center gap-2">
                                <button type="button" onClick={() => setQty(qty - 1)} disabled={qty <= 1} className="w-9 h-9 rounded-full bg-white shadow text-gray-800 text-lg font-bold hover:bg-gray-50 disabled:opacity-40" aria-label={`Fewer ${line.name} tickets`}>−</button>
                                <span className="w-8 text-center text-lg font-bold text-blue-800 tabular-nums">{qty}</span>
                                <button type="button" onClick={() => setQty(qty + 1)} className="w-9 h-9 rounded-full bg-white shadow text-gray-800 text-lg font-bold hover:bg-gray-50" aria-label={`More ${line.name} tickets`}>+</button>
                              </div>
                              <div className="text-right min-w-[5rem]">
                                <p className="font-extrabold text-gray-900 tabular-nums">{priced ? `$${priced.total_amount.toFixed(2)}` : '—'}</p>
                                {priced && priced.discount_amount > 0 && (
                                  <p className="text-[11px] text-gray-400 line-through tabular-nums">${priced.subtotal.toFixed(2)}</p>
                                )}
                              </div>
                              <button type="button" onClick={removeLine} className="text-xs font-semibold text-red-500 hover:text-red-700">Remove</button>
                            </div>
                          </div>
                        );
                      })}
                      <BookingFeeRow lines={bookingFeeLines} className="px-1" />
                      <div className="flex flex-wrap items-center justify-between gap-2 text-sm px-1">
                        <button type="button" onClick={() => navigate('/cart')} className="font-semibold text-blue-800 hover:text-blue-900">Edit cart — change dates &amp; times</button>
                        <span className="font-bold text-gray-900">
                          Order total: <span className="tabular-nums">{orderQuote ? `$${payNowTotal.toFixed(2)}` : 'pricing…'}</span>
                        </span>
                      </div>
                    </div>
                  )}

                  {orderedAddOns.length > 0 && (
                    <div className="bg-gray-50/80 rounded-xl p-4 md:p-5">
                      <label className="block font-medium mb-3 text-gray-800 text-xs md:text-sm uppercase tracking-wide">{orderMode ? `Add-ons for ${event.name}` : 'Add-ons'}</label>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {orderedAddOns.map(addon => {
                          const maxQty = addon.max_quantity ?? 99;
                          const minQty = Math.max(1, addon.min_quantity ?? 1);
                          const currentQty = selectedAddOns[addon.id] || 0;
                          return (
                            <div key={addon.id} className="flex items-center gap-2 p-2 md:p-3 rounded-lg bg-white">
                              {addon.image && (
                                <div className="w-10 h-10 md:w-12 md:h-12 flex-shrink-0 rounded-md overflow-hidden bg-gray-100">
                                  <img src={ASSET_URL + addon.image} alt={addon.name} className="object-cover w-full h-full" />
                                </div>
                              )}
                              <div className="flex-1 min-w-0">
                                <span className="font-medium text-gray-800 text-xs md:text-sm truncate block">{addon.name}</span>
                                <span className="text-[10px] md:text-xs text-gray-500">+${parseFloat(addon.price).toFixed(2)} each</span>
                                {minQty > 1 && <span className="text-[10px] md:text-xs text-gray-400 ml-1">Min {minQty}</span>}
                              </div>
                              <div className="flex items-center gap-1 flex-shrink-0">
                                <button
                                  type="button"
                                  className="w-6 h-6 md:w-7 md:h-7 rounded-md bg-white border border-gray-300 flex items-center justify-center text-xs shadow-sm disabled:opacity-50"
                                  onClick={() => {
                                    const newQty = currentQty - 1;
                                    setSelectedAddOns(prev => {
                                      const copy = { ...prev };
                                      if (newQty < minQty) delete copy[addon.id]; else copy[addon.id] = newQty;
                                      return copy;
                                    });
                                  }}
                                  disabled={currentQty <= 0}
                                >−</button>
                                <span className="w-6 md:w-8 text-center text-xs md:text-sm font-medium">{currentQty}</span>
                                <button
                                  type="button"
                                  className="w-6 h-6 md:w-7 md:h-7 rounded-md bg-white border border-gray-300 flex items-center justify-center text-xs shadow-sm disabled:opacity-50"
                                  onClick={() => setSelectedAddOns(prev => ({ ...prev, [addon.id]: Math.min(maxQty, currentQty === 0 ? minQty : currentQty + 1) }))}
                                  disabled={currentQty >= maxQty}
                                >+</button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end">
                    <StandardButton
                      variant="primary"
                      size="md"
                      onClick={() => {
                        if (!selectedDate || !selectedTime) {
                          setError(eventCallToBook
                            ? 'This event is booked by phone — call the venue or request a call back above.'
                            : 'Please select a date and time slot before continuing.');
                          return;
                        }
                        setError('');
                        setCurrentStep(2);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      Continue →
                    </StandardButton>
                  </div>
                  {error && (
                    <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-700">{error}</div>
                  )}
                </div>
              )}

              {currentStep === 2 && (
                <div className="p-4 md:p-6 space-y-4 md:space-y-6" onFocusCapture={handleFormStarted}>
                  <div>
                    <h2 className="text-lg md:text-xl font-semibold text-gray-900 mb-1">Your Information</h2>
                    <p className="text-xs md:text-sm text-gray-600">Please provide your contact details for ticket delivery</p>
                  </div>

                  <div className="space-y-4">
                    <div className="relative">
                      <label className="block text-sm font-medium text-gray-900 mb-2">
                        Email Address <span className="text-red-500">*</span>
                        {selectedCustomerId && <span className="ml-2 text-emerald-600 text-xs font-normal">✓ Existing customer found</span>}
                      </label>
                      <EmailInput
                        value={guestEmail}
                        onChange={e => setGuestEmail(e.target.value)}
                        onFocus={() => foundCustomers.length > 0 && setShowCustomerDropdown(true)}
                        onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 200)}
                        placeholder="john.doe@example.com"
                        className={`w-full border rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition ${selectedCustomerId ? 'border-emerald-400 bg-emerald-50' : 'border-gray-300'}`}
                        required
                        suppressSuggestions={showCustomerDropdown && foundCustomers.length > 0}
                      />
                      {searchingCustomer && (
                        <div className="absolute right-3 top-11 text-gray-400">
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-400" />
                        </div>
                      )}
                      {showCustomerDropdown && foundCustomers.length > 0 && (
                        <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                          {foundCustomers.map(customer => (
                            <div
                              key={customer.id}
                              onClick={() => {
                                setSelectedCustomerId(customer.id);
                                setGuestName(`${customer.first_name} ${customer.last_name}`);
                                setGuestEmail(customer.email);
                                setGuestPhone(customer.phone || '');
                                setShowCustomerDropdown(false);
                              }}
                              className={`p-3 hover:bg-blue-50 cursor-pointer border-b border-gray-100 last:border-b-0 transition ${selectedCustomerId === customer.id ? 'bg-emerald-50' : ''}`}
                            >
                              <div className="font-medium text-gray-900">{customer.first_name} {customer.last_name}</div>
                              <div className="text-sm text-gray-600">{customer.email}</div>
                              {customer.phone && <div className="text-xs text-gray-500">{customer.phone}</div>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-900 mb-2">First Name <span className="text-red-500">*</span></label>
                        <input
                          type="text"
                          value={guestName.split(' ')[0] || ''}
                          onChange={e => setGuestName(`${e.target.value} ${guestName.split(' ').slice(1).join(' ')}`.trim())}
                          placeholder="John"
                          className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-900 mb-2">Last Name <span className="text-red-500">*</span></label>
                        <input
                          type="text"
                          value={guestName.split(' ').slice(1).join(' ') || ''}
                          onChange={e => setGuestName(`${guestName.split(' ')[0] || ''} ${e.target.value}`.trim())}
                          placeholder="Doe"
                          className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition"
                          required
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-900 mb-2">Phone Number</label>
                      <input
                        type="tel"
                        value={guestPhone}
                        onChange={e => setGuestPhone(e.target.value)}
                        placeholder="+1 (555) 123-4567"
                        className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition"
                      />
                      <label className="flex items-start gap-2 cursor-pointer mt-2">
                        <input type="checkbox" checked={smsConsent} onChange={e => setSmsConsent(e.target.checked)} className="mt-1" />
                        <span className="text-xs text-gray-500">
                          I agree to receive text messages from Zap Zone at the phone number provided above. I
                          understand that consent is not a condition of purchase. Message and data rates may apply.
                          Message frequency varies. Text STOP to cancel or HELP for assistance.
                          <span className="block mt-1">
                            <a
                              href="https://zap-zone.com/privacy-policy/"
                              className="text-blue-600 underline"
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Privacy Policy
                            </a>
                            {' | '}
                            <a
                              href="https://zap-zone.com/terms-conditions/"
                              className="text-blue-600 underline"
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Terms &amp; Conditions
                            </a>
                          </span>
                        </span>
                      </label>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-900 mb-2">Special Requests <span className="text-gray-400 text-xs">(Optional)</span></label>
                      <textarea
                        value={specialRequests}
                        onChange={e => setSpecialRequests(e.target.value)}
                        rows={2}
                        placeholder="Any special requirements…"
                        className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition"
                      />
                    </div>
                  </div>

                  <div className="mt-6 pt-6 border-t border-gray-100">
                    <h4 className="text-base font-semibold text-gray-900 mb-4">Billing Information</h4>
                    <div className="space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-900 mb-2">Street Address <span className="text-red-500">*</span></label>
                        <input type="text" value={billingAddress} onChange={e => setBillingAddress(e.target.value)} placeholder="123 Main Street" className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition" required />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-900 mb-2">Apartment, Suite <span className="text-gray-400 text-xs">(Optional)</span></label>
                        <input type="text" value={billingAddress2} onChange={e => setBillingAddress2(e.target.value)} placeholder="Apt 4B, Suite 200, etc." className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition" />
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-900 mb-2">City <span className="text-red-500">*</span></label>
                          <input type="text" value={billingCity} onChange={e => setBillingCity(e.target.value)} placeholder="City" className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition" required />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-900 mb-2">State / Province <span className="text-red-500">*</span></label>
                          <input type="text" value={billingState} onChange={e => setBillingState(e.target.value)} placeholder="State / Province" className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition" required />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-900 mb-2">ZIP / Postal Code <span className="text-red-500">*</span></label>
                          <input type="text" value={billingZip} onChange={e => setBillingZip(e.target.value)} placeholder="12345" className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition" required />
                        </div>
                        <div className="relative">
                          <label className="block text-sm font-medium text-gray-900 mb-2">Country <span className="text-red-500">*</span></label>
                          <input
                            type="text"
                            value={countrySearch}
                            onChange={e => {
                              setCountrySearch(e.target.value);
                              setShowCountrySuggestions(true);
                              const exact = countries.find(c => c.name.toLowerCase() === e.target.value.toLowerCase());
                              if (exact) setBillingCountry(exact.code);
                            }}
                            onFocus={() => {
                              if (!countrySearch && billingCountry) {
                                const sel = countries.find(c => c.code === billingCountry);
                                if (sel) setCountrySearch(sel.name);
                              }
                              setShowCountrySuggestions(true);
                            }}
                            onBlur={() => {
                              setTimeout(() => {
                                setShowCountrySuggestions(false);
                                const matched = countries.find(c => c.name.toLowerCase() === countrySearch.toLowerCase());
                                if (matched) { setBillingCountry(matched.code); setCountrySearch(matched.name); }
                                else if (billingCountry) {
                                  const sel = countries.find(c => c.code === billingCountry);
                                  if (sel) setCountrySearch(sel.name);
                                }
                              }, 200);
                            }}
                            placeholder="Type to search countries…"
                            className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition"
                            autoComplete="off"
                          />
                          {showCountrySuggestions && countrySearch && (
                            <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                              {countries.filter(c => c.name.toLowerCase().includes(countrySearch.toLowerCase())).slice(0, 10).map(c => (
                                <button
                                  key={c.code}
                                  type="button"
                                  className={`w-full text-left px-4 py-2 hover:bg-blue-50 text-sm transition-colors ${c.code === billingCountry ? 'bg-blue-50 font-medium' : ''}`}
                                  onMouseDown={e => {
                                    e.preventDefault();
                                    setBillingCountry(c.code);
                                    setCountrySearch(c.name);
                                    setShowCountrySuggestions(false);
                                  }}
                                >{c.name}</button>
                              ))}
                              {countries.filter(c => c.name.toLowerCase().includes(countrySearch.toLowerCase())).length === 0 && (
                                <div className="px-4 py-2 text-sm text-gray-500">No countries found</div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-between gap-2 pt-4">
                    <StandardButton variant="secondary" size="md" onClick={() => setCurrentStep(1)}>
                      <span className="sm:hidden">←</span><span className="hidden sm:inline">← Back</span>
                    </StandardButton>
                    <StandardButton
                      variant="primary"
                      size="md"
                      onClick={() => {
                        setCurrentStep(3);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      disabled={!guestName.trim() || !guestEmail.trim() || !billingAddress || !billingCity || !billingState || !billingZip || !billingCountry}
                    >
                      Continue to Payment →
                    </StandardButton>
                  </div>
                  {(() => {
                    const missing = !guestName.trim() ? 'name'
                      : !guestEmail.trim() ? 'email'
                      : !billingAddress ? 'street address'
                      : !billingCity ? 'city'
                      : !billingState ? 'state'
                      : !billingZip ? 'ZIP code'
                      : !billingCountry ? 'country (pick one from the list)'
                      : null;
                    return missing ? (
                      <p className="text-xs text-amber-700 mt-2 text-right">Add your {missing} to continue.</p>
                    ) : null;
                  })()}
                </div>
              )}

              {currentStep === 3 && (
                <div className="p-4 md:p-6 space-y-4 md:space-y-6">
                  {orderMode && cart && (
                    <div className="border border-blue-100 bg-blue-50/50 rounded-xl p-4">
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="text-sm font-bold text-gray-900">Order summary</h3>
                        <button type="button" onClick={() => navigate('/cart')} className="text-xs font-semibold text-blue-800 hover:text-blue-900">Edit cart</button>
                      </div>
                      <div className="divide-y divide-blue-100">
                        {(orderItemsPayload ?? []).map((line, i) => {
                          const priced = orderQuote?.lines.find(l => l.position === i + 1);
                          return (
                            <div key={line.key ?? i} className="py-2 text-sm">
                              <div className="flex items-center justify-between gap-3">
                                <span className="min-w-0 truncate font-semibold text-gray-900">
                                  {line.quantity}× {line.name}
                                  {line.scheduledDate ? ` · ${line.scheduledDate}` : ''}
                                  {line.scheduledTime ? ` ${convertTo12Hour(line.scheduledTime)}` : ''}
                                </span>
                                <span className="tabular-nums font-semibold text-gray-900 flex-shrink-0">{priced ? `$${priced.total_amount.toFixed(2)}` : '—'}</span>
                              </div>
                              {priced && (
                                <div className="mt-0.5 space-y-0.5 text-xs text-gray-600">
                                  <p>{priced.quantity} × ${priced.unit_price.toFixed(2)}</p>
                                  {priced.applied_discounts.map((d, di) => (
                                    <p key={di} className="text-emerald-700">− ${(d.discount_amount ?? 0).toFixed(2)} {d.name ?? 'Special pricing'}{d.discount_label ? ` (${perTicketLabel(d)})` : ''}</p>
                                  ))}
                                  {(priced.add_ons ?? []).map((a, ai) => (
                                    <p key={`a${ai}`}>+ {a.quantity}× {a.name} · ${(a.line_total ?? a.price_at_purchase * a.quantity).toFixed(2)}</p>
                                  ))}
                                  {priced.fee_total > 0 && <p>+ ${priced.fee_total.toFixed(2)} fees</p>}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      <div className="pt-2 mt-1 border-t border-blue-100 space-y-1 text-sm">
                        <div className="flex items-center justify-between"><span className="text-gray-600">Subtotal</span><span className="tabular-nums text-gray-900">{orderQuote ? `$${orderQuote.subtotal.toFixed(2)}` : '—'}</span></div>
                        {orderQuote && orderQuote.discount_amount > 0 && (
                          <div className="flex items-center justify-between"><span className="text-emerald-700">Discounts</span><span className="tabular-nums text-emerald-700">−${orderQuote.discount_amount.toFixed(2)}</span></div>
                        )}
                        {orderQuote && orderQuote.fee_total > 0 && (
                          <div className="flex items-center justify-between"><span className="text-gray-600">Fees</span><span className="tabular-nums text-gray-900">${orderQuote.fee_total.toFixed(2)}</span></div>
                        )}
                        <BookingFeeRow lines={bookingFeeLines} />
                        <div className="flex items-center justify-between pt-1">
                          <span className="font-bold text-gray-900">Order total ({orderQuote?.ticket_count ?? '…'} tickets)</span>
                          <span className="font-extrabold text-gray-900 tabular-nums">{orderQuote ? `$${withBookingFee(orderQuote.total_amount, bookingFeeNow).toFixed(2)}` : 'pricing…'}</span>
                        </div>
                      </div>
                    </div>
                  )}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base md:text-lg font-semibold text-gray-900">Payment Information</h2>
                      {orderMode && !authorizeApiLoginId ? (
                        <p className="text-xs md:text-sm font-semibold text-amber-700 mt-0.5">Online payment is temporarily unavailable — please refresh or try again shortly.</p>
                      ) : (
                        <p className="text-xs md:text-sm text-gray-600 mt-0.5">{cardProcessor === 'authorizenet' ? 'Secure payment powered by Authorize.Net' : 'Secure card payment'}</p>
                      )}
                    </div>
                    <div className="flex gap-1.5 md:gap-2">
                      <div className="h-5 md:h-6 lg:h-7 px-1.5 md:px-2 bg-gradient-to-br from-blue-800 to-blue-950 rounded flex items-center justify-center" title="Visa">
                        <span className="text-white text-[9px] md:text-[10px] lg:text-[11px] font-extrabold italic">VISA</span>
                      </div>
                      <div className="h-5 md:h-6 lg:h-7 w-8 md:w-10 lg:w-11 bg-gray-100 rounded flex items-center justify-center" title="Mastercard">
                        <svg viewBox="0 0 32 20" className="h-3.5 md:h-4 lg:h-5"><circle cx="12" cy="10" r="7" fill="#EB001B"/><circle cx="20" cy="10" r="7" fill="#F79E1B"/><path d="M16 4.6a7 7 0 010 10.8 7 7 0 010-10.8z" fill="#FF5F00"/></svg>
                      </div>
                      <div className="h-5 md:h-6 lg:h-7 px-1 md:px-1.5 bg-orange-500 rounded flex items-center justify-center" title="Discover">
                        <span className="text-white text-[6px] md:text-[7px] lg:text-[8px] font-bold">DISC</span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <CardPaymentForm
                      key={String(event?.location_id ?? '')}
                      ref={cardFormRef}
                      locationId={event?.location_id ? Number(event?.location_id) : null}
                      authorizeApiLoginId={authorizeApiLoginId}
                      authorizeClientKey={authorizeClientKey}
                      disabled={isProcessingPayment}
                      onCompleteChange={setCardComplete}
                      onProcessorPay={() => handlePurchase()}
                      onProcessorPayChange={setProcessorPays}
                      onProcessorChange={setCardProcessor}
                      payBlocked={purchaseComplete || (!orderMode && (specialChecking || specialCheckFailed)) || firstMissingRequired(customFields, customFieldAnswers) !== null || !signatureImage || !termsAccepted}
                      payBlockedHint={!signatureImage || !termsAccepted ? 'Sign and accept the Terms & Conditions below to enable payment.' : null}
                      payBlockedTargetId="signature-agreement"
                    />

                    {paymentError && (
                      <div className="bg-red-50 border border-red-200 rounded-lg p-2.5 md:p-3 text-xs md:text-sm text-red-800 flex items-start gap-2">
                        <svg className="w-4 h-4 md:w-5 md:h-5 flex-shrink-0 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                        </svg>
                        <span>{paymentError}</span>
                      </div>
                    )}

                    <div className="bg-blue-50 rounded-lg p-2.5 md:p-3 flex items-start gap-2">
                      <svg className="w-4 h-4 md:w-5 md:h-5 text-blue-600 flex-shrink-0 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd" />
                      </svg>
                      <div className="text-xs md:text-sm text-blue-900">
                        <p className="font-semibold">Secure Payment</p>
                        <p className="text-[10px] md:text-xs text-blue-800 mt-0.5">256-bit SSL encrypted • PCI compliant{cardProcessor === 'authorizenet' ? ' • Powered by Authorize.Net' : ''}</p>
                      </div>
                    </div>
                  </div>

                  <div id="signature-agreement" className="space-y-4 mt-6 pt-6 border-t border-gray-100">
                    <h3 className="text-lg font-semibold">Signature & Agreement</h3>
                    <SignatureCapture
                      onSignatureChange={base64 => {
                        setSignatureImage(base64);
                        if (base64) setSignatureTermsErrors(prev => ({ ...prev, signature: '' }));
                      }}
                      required
                      error={signatureTermsErrors.signature}
                    />
                    <TermsAndConditionsCheckbox
                      checked={termsAccepted}
                      onChange={checked => {
                        setTermsAccepted(checked);
                        if (checked) setSignatureTermsErrors(prev => ({ ...prev, terms: '' }));
                      }}
                      required
                      error={signatureTermsErrors.terms}
                    />
                  </div>

                  {(customFields.length > 0 || customFieldsUnavailable) && (
                    <div className="border border-gray-200 rounded-xl p-4">
                      <h3 className="text-sm font-bold text-gray-900 mb-2.5">Before you continue</h3>
                      <CustomFieldChecks
                        fields={customFields}
                        unavailable={customFieldsUnavailable}
                        answers={customFieldAnswers}
                        onChange={(id, value) => setCustomFieldAnswers(prev => ({ ...prev, [id]: value }))}
                      />
                    </div>
                  )}

                  <SpecialCheckAlert failed={specialCheckFailed && !orderMode} onRetry={() => setSpecialAttempt((n) => n + 1)} className="mt-2" />
                  <div className="flex justify-between gap-2 pt-2">
                    <StandardButton variant="secondary" size="md" onClick={() => setCurrentStep(2)} disabled={submitting}>
                      <span className="sm:hidden">←</span><span className="hidden sm:inline">← Back</span>
                    </StandardButton>
                    {!(processorPays && cardEntryRequired) && (
                    <button
                      type="button"
                      onClick={handlePurchase}
                      disabled={purchaseComplete || submitting || isProcessingPayment || bookingFeeLoading || (!orderMode && (specialChecking || specialCheckFailed)) || (cardEntryRequired && !cardComplete) || firstMissingRequired(customFields, customFieldAnswers) !== null}
                      className="py-2.5 md:py-3 px-3 md:px-6 rounded-lg bg-blue-800 text-white font-medium hover:bg-blue-900 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center text-xs md:text-base shadow-sm hover:shadow-md"
                    >
                      {isProcessingPayment ? (
                        <>
                          <div className="animate-spin rounded-full h-4 w-4 md:h-5 md:w-5 border-b-2 border-white mr-1.5 md:mr-2" />
                          <span className="hidden sm:inline">Processing Payment…</span><span className="sm:hidden">Processing…</span>
                        </>
                      ) : (
                        <>
                          <svg className="w-4 h-4 md:w-5 md:h-5 mr-1.5 md:mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                          </svg>
                          {submitting ? (
                            <><span className="hidden sm:inline">Processing…</span><span className="sm:hidden">Wait…</span></>
                          ) : (
                            <><span className="hidden sm:inline">{displayDue > 0 ? `Pay $${payNowTotal.toFixed(2)}` : 'Complete Purchase'}</span><span className="sm:hidden">{displayDue > 0 ? `$${payNowTotal.toFixed(2)}` : 'Complete'}</span></>
                          )}
                        </>
                      )}
                    </button>
                    )}
                  </div>
                </div>
              )}

              {currentStep === 4 && purchaseComplete && (
                <div className="p-4 md:p-6">
                  <div className="text-center mb-6">
                    <CheckCircle className="h-16 w-16 text-emerald-500 mx-auto mb-4" />
                    <h2 className="text-2xl font-bold text-gray-900 mb-2">Purchase Confirmed!</h2>
                    {placedOrder && (
                      <p className="text-sm text-gray-600 mb-2">
                        Order reference: <span className="font-mono font-bold text-gray-900">{placedOrder.reference_number}</span> · {placedOrder.item_count} items · {placedOrder.ticket_count} tickets
                      </p>
                    )}
                    <p className="text-gray-600 mb-2">Your tickets for <span className="font-semibold text-gray-900">{event.name}</span> have been confirmed.</p>
                    <p className="text-sm text-gray-500">A confirmation email has been sent to <span className="font-medium text-gray-700">{guestEmail}</span></p>
                  </div>

                  {placedOrder && orderQrImage && (
                    <div className="flex flex-col items-center mb-4">
                      <img src={orderQrImage} alt="Order check-in code" className="w-44 h-44 border border-gray-200 rounded-xl" />
                      <p className="text-xs text-gray-500 mt-2">One code for the whole order — show this at the venue.</p>
                    </div>
                  )}
                  {placedOrder && (
                    <div className="border border-gray-200 rounded-lg divide-y divide-gray-100 mb-4">
                      {placedOrder.lines.map(line => (
                        <div key={line.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                          <span className="min-w-0 truncate text-gray-800">
                            {line.quantity}× {line.name}
                            {line.scheduled_date ? ` · ${formatDate(String(line.scheduled_date).split('T')[0])}` : ''}
                            {line.scheduled_time ? ` ${convertTo12Hour(line.scheduled_time)}` : ''}
                          </span>
                          <span className="tabular-nums font-semibold text-gray-900">${line.total_amount.toFixed(2)}</span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between px-4 py-2.5 bg-gray-50 text-sm">
                        <span className="font-bold text-gray-900">Order total</span>
                        <span className="font-extrabold text-gray-900 tabular-nums">${placedOrder.total_amount.toFixed(2)}</span>
                      </div>
                      {paidBookingFee > 0 && (
                        <div className="flex items-center justify-between px-4 py-2.5 text-sm">
                          <span className="text-gray-600">Booking fee</span>
                          <span className="font-semibold text-gray-900 tabular-nums">${paidBookingFee.toFixed(2)}</span>
                        </div>
                      )}
                      {placedOrder.amount_paid < placedOrder.total_amount ? (
                        <div className="flex items-center justify-between px-4 py-2.5 bg-amber-50 text-sm">
                          <span className="font-bold text-amber-800">Due at the venue</span>
                          <span className="font-extrabold text-amber-800 tabular-nums">${(placedOrder.total_amount - placedOrder.amount_paid).toFixed(2)}</span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between px-4 py-2.5 bg-emerald-50 text-sm">
                          <span className="font-bold text-emerald-800">Paid in full</span>
                          <span className="font-extrabold text-emerald-800 tabular-nums">${withBookingFee(placedOrder.amount_paid, paidBookingFee).toFixed(2)}</span>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-4">
                    <h3 className="font-semibold text-blue-900 mb-3 flex items-center">
                      <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                      Customer Information
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                      <p><span className="text-gray-600">Name:</span> <span className="font-medium text-gray-900">{guestName}</span></p>
                      <p><span className="text-gray-600">Email:</span> <span className="font-medium text-gray-900">{guestEmail}</span></p>
                      {guestPhone && <p><span className="text-gray-600">Phone:</span> <span className="font-medium text-gray-900">{guestPhone}</span></p>}
                    </div>
                  </div>

                  <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 mb-4">
                    <h3 className="font-semibold text-gray-900 mb-3 flex items-center">
                      <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg>
                      Purchase Details
                    </h3>
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between"><span className="text-gray-600">Event:</span><span className="font-medium text-gray-900">{event.name}</span></div>
                      {event.location && <div className="flex justify-between"><span className="text-gray-600">Location:</span><span className="font-medium text-gray-900">{event.location.name}</span></div>}
                      <div className="flex justify-between"><span className="text-gray-600">Date:</span><span className="font-medium text-gray-900">{formatDate(existingPurchase?.date ?? selectedDate)}</span></div>
                      <div className="flex justify-between"><span className="text-gray-600">Time:</span><span className="font-medium text-gray-900">{formatTime(existingPurchase?.time ?? selectedTime)}</span></div>
                      <div className="flex justify-between"><span className="text-gray-600">Tickets:</span><span className="font-medium text-gray-900">{existingPurchase?.quantity ?? quantity}</span></div>
                      <div className="flex justify-between"><span className="text-gray-600">Payment Method:</span><span className="font-medium text-gray-900">{placedOrder && placedOrder.payment_method !== 'authorize.net' ? 'Pay on arrival' : 'Credit/Debit Card'}</span></div>
                      {paidBookingFee > 0 && (
                        <div className="flex justify-between" data-testid="confirmation-booking-fee"><span className="text-gray-600">Booking Fee:</span><span className="font-medium text-gray-900">${paidBookingFee.toFixed(2)}</span></div>
                      )}
                      {placedOrder ? (
                        <>
                          <div className="pt-3 mt-3 flex justify-between"><span className="text-gray-900 font-semibold">Total Paid:</span><span className="text-lg font-bold text-emerald-600">${withBookingFee(placedOrder.amount_paid, paidBookingFee).toFixed(2)}</span></div>
                          {placedOrder.amount_paid < placedOrder.total_amount && (
                            <div className="flex justify-between"><span className="text-gray-900 font-semibold">Due at the venue:</span><span className="text-lg font-bold text-amber-600">${(placedOrder.total_amount - placedOrder.amount_paid).toFixed(2)}</span></div>
                          )}
                        </>
                      ) : (
                        <div className="pt-3 mt-3 flex justify-between"><span className="text-gray-900 font-semibold">Total Paid:</span><span className="text-lg font-bold text-emerald-600">${withBookingFee(existingPurchase ? existingPurchase.paid : totalAmount, paidBookingFee).toFixed(2)}</span></div>
                      )}
                    </div>
                  </div>

                  <div className="bg-gray-50 rounded-xl p-4 mb-6">
                    <h3 className="font-semibold text-gray-900 mb-3 flex items-center">
                      <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                      Billing Address
                    </h3>
                    <div className="text-sm text-gray-700">
                      <p className="font-medium">{billingAddress}</p>
                      {billingAddress2 && <p>{billingAddress2}</p>}
                      <p>{billingCity}, {billingState} {billingZip}</p>
                      <p>{countries.find(c => c.code === billingCountry)?.name || billingCountry}</p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row justify-center gap-3">
                    <StandardButton variant="secondary" size="md" onClick={() => navigate('/')}>Back to Home</StandardButton>
                    <StandardButton variant="primary" size="md" onClick={() => navigate('/customer/events')}>View My Events</StandardButton>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-1 hidden lg:block">
            <div className="bg-white shadow-md rounded-2xl overflow-hidden lg:sticky lg:top-8">
              {!orderMode && event.image && (
                <div className="h-48 overflow-hidden bg-gray-100">
                  <img src={getImageUrl(event.image)} alt={event.name} className="w-full h-full object-cover" />
                </div>
              )}
              <div className="p-4 md:p-6">
                {orderMode && cart ? (
                  <div>
                    <h2 className="text-lg md:text-xl font-bold text-gray-900 mb-1">Your order</h2>
                    <p className="text-xs text-gray-500 mb-3">
                      {cart.items.length} {cart.items.length === 1 ? 'item' : 'items'} · {orderQuote?.ticket_count ?? cart.ticketCount} tickets
                      {event.location ? ` · ${event.location.name}` : ''}
                    </p>
                    <div className="divide-y divide-gray-100">
                      {(orderItemsPayload ?? []).map((line, i) => {
                        const priced = orderQuote?.lines.find(l => l.position === i + 1);
                        return (
                          <div key={line.key ?? i} className="py-2 text-sm">
                            <div className="flex items-start justify-between gap-2">
                              <span className="min-w-0 font-semibold text-gray-900">{line.quantity}× {line.name}</span>
                              <span className="tabular-nums font-semibold text-gray-900 flex-shrink-0">{priced ? `$${priced.total_amount.toFixed(2)}` : '—'}</span>
                            </div>
                            <p className="text-xs text-gray-500">
                              {line.scheduledDate ?? ''}{line.scheduledTime ? ` at ${convertTo12Hour(line.scheduledTime)}` : ''}
                            </p>
                            {priced && (
                              <div className="mt-0.5 space-y-0.5 text-xs text-gray-600">
                                <p>{priced.quantity} × ${priced.unit_price.toFixed(2)}</p>
                                {priced.applied_discounts.map((d, di) => (
                                  <p key={di} className="text-emerald-700">− ${(d.discount_amount ?? 0).toFixed(2)} {d.name ?? 'Special pricing'}{d.discount_label ? ` (${perTicketLabel(d)})` : ''}</p>
                                ))}
                                {(priced.add_ons ?? []).map((ao, ai) => (
                                  <p key={`a${ai}`}>+ {ao.quantity}× {ao.name} · ${(ao.line_total ?? ao.price_at_purchase * ao.quantity).toFixed(2)}</p>
                                ))}
                                {priced.fee_total > 0 && <p>+ ${priced.fee_total.toFixed(2)} fees</p>}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <div className="pt-2 mt-1 border-t border-gray-200 space-y-1 text-sm">
                      <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span className="tabular-nums text-gray-900">{orderQuote ? `$${orderQuote.subtotal.toFixed(2)}` : '—'}</span></div>
                      {orderQuote && orderQuote.discount_amount > 0 && (
                        <div className="flex justify-between"><span className="text-emerald-700">Discounts</span><span className="tabular-nums text-emerald-700">−${orderQuote.discount_amount.toFixed(2)}</span></div>
                      )}
                      {orderQuote && orderQuote.fee_total > 0 && (
                        <div className="flex justify-between"><span className="text-gray-500">Fees</span><span className="tabular-nums text-gray-900">${orderQuote.fee_total.toFixed(2)}</span></div>
                      )}
                      <BookingFeeRow lines={bookingFeeLines} />
                    </div>
                    <div className="bg-gradient-to-r from-blue-800 to-blue-900 rounded-xl p-3.5 mt-4">
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-white text-sm">Order total</span>
                        <span className="text-xl md:text-2xl font-extrabold text-white">
                          {orderQuote ? `$${withBookingFee(orderQuote.total_amount, bookingFeeNow).toFixed(2)}` : '…'}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (<>
                <div className="mb-4">
                  <h2 className="text-lg md:text-xl font-bold text-gray-900 mb-1">{event.name}</h2>
                  <div className="flex flex-wrap gap-2 mb-3">
                    {event.location && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                        <MapPin className="h-3 w-3 mr-1" />{event.location.name}
                      </span>
                    )}
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700">
                      <Calendar className="h-3 w-3 mr-1" />
                      {event.date_type === 'one_time' ? formatDate(event.start_date) : `${formatDate(event.start_date)} – ${formatDate(event.end_date!)}`}
                    </span>
                  </div>
                  {event.description && <p className="text-sm text-gray-500 leading-relaxed whitespace-pre-line">{event.description}</p>}
                </div>

                <div className="grid grid-cols-2 gap-3 mb-5">
                  <div className="flex items-start gap-2">
                    <div className="p-2 bg-blue-50 rounded-xl"><Clock className="h-4 w-4 text-blue-600" /></div>
                    <div><p className="text-xs text-gray-400">Time</p><p className="text-sm font-medium text-gray-900">{event.time_start && event.time_end ? `${formatTime(event.time_start)} – ${formatTime(event.time_end)}` : 'Call to book'}</p></div>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="p-2 bg-blue-50 rounded-xl"><DollarSign className="h-4 w-4 text-blue-600" /></div>
                    <div><p className="text-xs text-gray-400">Price</p><p className="text-sm font-medium text-gray-900">${eventPrice.toFixed(2)} / ticket</p></div>
                  </div>
                  {event.max_bookings_per_slot && (
                    <div className="flex items-start gap-2">
                      <div className="p-2 bg-blue-50 rounded-xl"><Users className="h-4 w-4 text-blue-600" /></div>
                      <div><p className="text-xs text-gray-400">Groups per time slot</p><p className="text-sm font-medium text-gray-900">Up to {event.max_bookings_per_slot}</p></div>
                    </div>
                  )}
                </div>

                {event.features && event.features.length > 0 && (
                  <div className="mb-5">
                    <div className="flex items-center gap-2 mb-2">
                      <Tag className="h-4 w-4 text-blue-600" />
                      <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Features</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {event.features.map((feature, i) => (
                        <span key={i} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-100">
                          <CheckCircle className="h-3 w-3 flex-shrink-0" />
                          {feature}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-gray-100">
                  <h3 className="font-bold text-gray-900 mb-3 text-sm md:text-base">Order Summary</h3>
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-xs md:text-sm text-gray-500">Price per ticket</span>
                      <span className="font-medium text-sm md:text-base">${eventPrice.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs md:text-sm text-gray-500">Quantity</span>
                      <span className="font-medium text-sm md:text-base">{quantity}</span>
                    </div>
                    {selectedDate && (
                      <div className="flex justify-between items-center">
                        <span className="text-xs md:text-sm text-gray-500">Date</span>
                        <span className="font-medium text-xs md:text-sm">{formatDate(selectedDate)}</span>
                      </div>
                    )}
                    {selectedTime && (
                      <div className="flex justify-between items-center">
                        <span className="text-xs md:text-sm text-gray-500">Time</span>
                        <span className="font-medium text-xs md:text-sm">{formatTime(selectedTime)}</span>
                      </div>
                    )}
                    {Object.entries(selectedAddOns).filter(([, qty]) => qty > 0).length > 0 && (
                      <div className="mt-2 pt-2 border-t border-gray-200 space-y-1.5">
                        <span className="text-xs font-medium text-gray-600 uppercase tracking-wide">Add-ons</span>
                        {Object.entries(selectedAddOns).filter(([, qty]) => qty > 0).map(([idStr, qty]) => {
                          const addon = event.add_ons?.find(a => a.id === Number(idStr));
                          if (!addon) return null;
                          return (
                            <div key={idStr} className="flex justify-between items-center">
                              <span className="text-xs text-gray-500 truncate pr-2">{addon.name} × {qty}</span>
                              <span className="font-medium text-xs md:text-sm">${(parseFloat(addon.price) * qty).toFixed(2)}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  {!orderMode && specialPricingBreakdown?.has_special_pricing && (
                    <div className="mt-3 space-y-1">
                      {specialPricingBreakdown.discounts_applied.map((d) => (
                        <div key={d.special_pricing_id} className="flex justify-between text-emerald-600 text-xs md:text-sm">
                          <span className="truncate pr-2">{d.name}</span>
                          <span className="flex-shrink-0">-${d.discount_amount.toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {membershipBenefits.membershipId && membershipBenefits.planName && membershipDiscount === 0 && (
                    <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-xs">
                      <span className="text-emerald-500">✓</span>
                      <span className="font-medium text-emerald-800">{membershipBenefits.planName} membership</span>
                      <span className="text-emerald-600">— no discounts apply to this event</span>
                    </div>
                  )}
                  {membershipBenefits.lines.filter((l) => l.discount > 0).length > 0 ? (
                    <div className="mt-3 space-y-1">
                      {membershipBenefits.lines.filter((l) => l.discount > 0).map((line, i) => (
                        <div key={i} className="flex justify-between text-emerald-600 text-xs">
                          <span className="truncate pr-2">{eventItemName(line.type, line.id) ?? (line.type.charAt(0).toUpperCase() + line.type.slice(1))} — Member Savings</span>
                          <span className="flex-shrink-0">-${line.discount.toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  ) : membershipDiscount > 0 ? (
                    <div className="mt-3 flex justify-between text-emerald-600 text-xs">
                      <span>Member Savings</span>
                      <span>-${membershipDiscount.toFixed(2)}</span>
                    </div>
                  ) : null}
                  {(membershipBenefits.lines.some((l) => l.discount > 0) || membershipDiscount > 0) && (
                    <div className="mt-1.5">
                      <button
                        type="button"
                        onClick={() => setShowSavingsBreakdown((v) => !v)}
                        className="flex items-center gap-1 text-emerald-600 text-xs hover:text-emerald-800"
                      >
                        <span>{showSavingsBreakdown ? '▲' : '▼'}</span>
                        <span>Savings breakdown</span>
                      </button>
                      {showSavingsBreakdown && (
                        <div className="mt-2 rounded-lg bg-emerald-50 border border-emerald-100 p-2.5 space-y-2 text-xs">
                          {membershipBenefits.planName && (
                            <p className="font-semibold text-emerald-800">{membershipBenefits.planName} — Member Benefits</p>
                          )}
                          {membershipBenefits.lines.filter((l) => l.discount > 0).map((line, i) => {
                            const name = eventItemName(line.type, line.id) ?? (line.type.charAt(0).toUpperCase() + line.type.slice(1));
                            return (
                              <div key={i} className="border-t border-emerald-100 pt-1.5 first:border-t-0 first:pt-0">
                                <div className="flex justify-between font-medium text-emerald-800">
                                  <span className="truncate pr-2">{name}</span>
                                  <span className="flex-shrink-0">${line.line_total.toFixed(2)}</span>
                                </div>
                                {line.benefits.map((b, j) => (
                                  <div key={j} className="flex justify-between text-emerald-600 pl-2 mt-0.5">
                                    <span>{b.label ? b.label : b.value_mode === 'percent' ? `${((b.amount / line.line_total) * 100).toFixed(0)}% off` : b.value_mode === 'free' ? 'Free' : 'Discount'}</span>
                                    <span className="flex-shrink-0">−${b.amount.toFixed(2)}</span>
                                  </div>
                                ))}
                                <div className="flex justify-between font-medium text-emerald-700 mt-0.5 pt-0.5 border-t border-emerald-100">
                                  <span>You pay</span>
                                  <span>${(line.line_total - line.discount).toFixed(2)}</span>
                                </div>
                              </div>
                            );
                          })}
                          <div className="border-t border-emerald-200 pt-1 flex justify-between font-bold text-emerald-800">
                            <span>Total Saved</span>
                            <span>−${membershipDiscount.toFixed(2)}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  <BookingFeeRow lines={sidebarBookingFeeLines} className="mt-3" />
                  <div className="bg-gradient-to-r from-blue-800 to-blue-900 rounded-xl p-3.5 mt-4">
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-white text-sm">Total</span>
                      <span className="text-xl md:text-2xl font-extrabold text-white">${withBookingFee(singleDueEstimate, sidebarBookingFee).toFixed(2)}</span>
                    </div>
                  </div>
                </div>
                </>)}

                <div className="mt-5 bg-gray-50 rounded-xl p-3">
                  <div className="flex items-center justify-around text-xs text-gray-500">
                    <div className="text-center"><Shield className="h-4 w-4 mx-auto mb-1" /><span>Secure</span></div>
                    <div className="text-center"><Zap className="h-4 w-4 mx-auto mb-1" /><span>Instant</span></div>
                    <div className="text-center"><Star className="h-4 w-4 mx-auto mb-1" /><span>Best Price</span></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <button
        onClick={() => setShowMobileSummary(true)}
        className="fixed top-20 left-4 z-40 lg:hidden bg-gradient-to-r from-blue-800 to-blue-900 text-white px-4 py-2.5 rounded-full shadow-lg flex items-center gap-2 hover:from-blue-900 hover:to-blue-950 active:scale-95 transition-all duration-200"
        aria-label="View Order Summary"
      >
        <Info className="w-4 h-4" />
        <span className="text-sm font-medium">Info</span>
      </button>

      {showMobileSummary && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50 animate-mobile-summary-fade-in" onClick={() => setShowMobileSummary(false)} />
          <div className="absolute top-0 left-0 h-full w-[85vw] max-w-sm bg-white shadow-2xl animate-mobile-summary-slide-in overflow-y-auto rounded-r-2xl">
            <div className="sticky top-0 bg-gradient-to-r from-blue-800 to-blue-900 px-4 py-4 flex items-center justify-between z-10 rounded-tr-2xl">
              <h3 className="font-bold text-lg text-white">Order Summary</h3>
              <button onClick={() => setShowMobileSummary(false)} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-white/20 transition-colors">
                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="p-4">
              {event.image && (
                <div className="relative h-48 rounded-xl overflow-hidden mb-4">
                  <img src={getImageUrl(event.image)} alt={event.name} className="w-full h-full object-cover" />
                </div>
              )}
              <div className="mb-4">
                <h2 className="text-lg font-bold text-gray-900 mb-1">{event.name}</h2>
                {event.location && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                    <MapPin className="h-3 w-3 mr-1" />{event.location.name}
                  </span>
                )}
              </div>
              <div className="pt-4 border-t border-gray-100">
                <div className="space-y-2">
                  <div className="flex justify-between items-center"><span className="text-xs text-gray-500">Price per ticket</span><span className="font-medium text-sm">${eventPrice.toFixed(2)}</span></div>

              <PurchaseInfoPanel
                description={event.description}
                bullets={included.bullets}
                facts={[
                  { label: 'Price', value: `$${eventPrice.toFixed(2)} per ticket` },
                  ...(selectedDate ? [{ label: 'Date', value: formatDate(selectedDate) }] : []),
                  ...(selectedTime ? [{ label: 'Time', value: formatTime(selectedTime) }] : []),
                  ...(orderMode ? [] : [{ label: 'Tickets', value: String(quantity) }]),
                  ...(event.location?.name ? [{ label: 'Venue', value: event.location.name }] : []),
                ]}
                lines={orderMode && cart ? cart.items.map(item => ({
                  key: item.key,
                  name: item.name,
                  quantity: item.quantity,
                  when: item.scheduledDate
                    ? `${item.scheduledDate}${item.scheduledTime ? ` at ${convertTo12Hour(item.scheduledTime)}` : ''}`
                    : null,
                  amount: item.unitPrice * item.quantity,
                  addOns: (item.addOns ?? []).map(a => ({ name: a.name, quantity: a.quantity })),
                })) : []}
                total={orderMode ? (orderQuote ? withBookingFee(orderQuote.total_amount, bookingFeeNow) : null) : null}
              />

                  <div className="flex justify-between items-center"><span className="text-xs text-gray-500">Quantity</span><span className="font-medium text-sm">{quantity}</span></div>
                  {selectedDate && <div className="flex justify-between items-center"><span className="text-xs text-gray-500">Date</span><span className="font-medium text-xs">{formatDate(selectedDate)}</span></div>}
                  {selectedTime && <div className="flex justify-between items-center"><span className="text-xs text-gray-500">Time</span><span className="font-medium text-xs">{formatTime(selectedTime)}</span></div>}
                  {Object.entries(selectedAddOns).filter(([, qty]) => qty > 0).length > 0 && (
                    <div className="mt-2 pt-2 border-t border-gray-200 space-y-1.5">
                      <span className="text-xs font-medium text-gray-600 uppercase tracking-wide">Add-ons</span>
                      {Object.entries(selectedAddOns).filter(([, qty]) => qty > 0).map(([idStr, qty]) => {
                        const addon = event.add_ons?.find(a => a.id === Number(idStr));
                        if (!addon) return null;
                        return (
                          <div key={idStr} className="flex justify-between items-center">
                            <span className="text-xs text-gray-500 truncate pr-2">{addon.name} × {qty}</span>
                            <span className="font-medium text-xs">${(parseFloat(addon.price) * qty).toFixed(2)}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                {!orderMode && specialPricingBreakdown?.has_special_pricing && (
                  <div className="mt-3 space-y-1">
                    {specialPricingBreakdown.discounts_applied.map((d) => (
                      <div key={d.special_pricing_id} className="flex justify-between text-emerald-600 text-xs">
                        <span className="truncate pr-2">{d.name}</span>
                        <span className="flex-shrink-0">-${d.discount_amount.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {membershipBenefits.lines.filter((l) => l.discount > 0).length > 0 ? (
                  <div className="mt-3 space-y-1">
                    {membershipBenefits.lines.filter((l) => l.discount > 0).map((line, i) => (
                      <div key={i} className="flex justify-between text-emerald-600 text-xs">
                        <span className="truncate pr-2">{eventItemName(line.type, line.id) ?? (line.type.charAt(0).toUpperCase() + line.type.slice(1))} — Member Savings</span>
                        <span className="flex-shrink-0">-${line.discount.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                ) : membershipDiscount > 0 ? (
                  <div className="mt-3 flex justify-between text-emerald-600 text-xs">
                    <span>Member Savings</span>
                    <span>-${membershipDiscount.toFixed(2)}</span>
                  </div>
                ) : null}
                {(membershipBenefits.lines.some((l) => l.discount > 0) || membershipDiscount > 0) && (
                  <div className="mt-1.5">
                    <button
                      type="button"
                      onClick={() => setShowSavingsBreakdown((v) => !v)}
                      className="flex items-center gap-1 text-emerald-600 text-xs hover:text-emerald-800"
                    >
                      <span>{showSavingsBreakdown ? '▲' : '▼'}</span>
                      <span>Savings breakdown</span>
                    </button>
                    {showSavingsBreakdown && (
                      <div className="mt-2 rounded-lg bg-emerald-50 border border-emerald-100 p-2.5 space-y-2 text-xs">
                        {membershipBenefits.planName && (
                          <p className="font-semibold text-emerald-800">{membershipBenefits.planName} — Member Benefits</p>
                        )}
                        {membershipBenefits.lines.filter((l) => l.discount > 0).map((line, i) => {
                          const name = eventItemName(line.type, line.id) ?? (line.type.charAt(0).toUpperCase() + line.type.slice(1));
                          return (
                            <div key={i} className="border-t border-emerald-100 pt-1.5 first:border-t-0 first:pt-0">
                              <div className="flex justify-between font-medium text-emerald-800">
                                <span className="truncate pr-2">{name}</span>
                                <span className="flex-shrink-0">${line.line_total.toFixed(2)}</span>
                              </div>
                              {line.benefits.map((b, j) => (
                                <div key={j} className="flex justify-between text-emerald-600 pl-2 mt-0.5">
                                  <span>{b.label ? b.label : b.value_mode === 'percent' ? `${((b.amount / line.line_total) * 100).toFixed(0)}% off` : b.value_mode === 'free' ? 'Free' : 'Discount'}</span>
                                  <span className="flex-shrink-0">−${b.amount.toFixed(2)}</span>
                                </div>
                              ))}
                              <div className="flex justify-between font-medium text-emerald-700 mt-0.5 pt-0.5 border-t border-emerald-100">
                                <span>You pay</span>
                                <span>${(line.line_total - line.discount).toFixed(2)}</span>
                              </div>
                            </div>
                          );
                        })}
                        <div className="border-t border-emerald-200 pt-1 flex justify-between font-bold text-emerald-800">
                          <span>Total Saved</span>
                          <span>−${membershipDiscount.toFixed(2)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {!orderMode && <BookingFeeRow lines={sidebarBookingFeeLines} className="mt-3" />}
                <div className="bg-gradient-to-r from-blue-800 to-blue-900 rounded-xl p-3.5 mt-4">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-white text-sm">{orderMode ? 'This item' : 'Total'}</span>
                    <span className="text-xl font-extrabold text-white">${(orderMode ? singleDueEstimate : withBookingFee(singleDueEstimate, sidebarBookingFee)).toFixed(2)}</span>
                  </div>
                  {orderMode && bookingFeeLines.map(line => (
                    <div key={line.fee_support_id} className="flex justify-between items-center mt-1.5 pt-1.5 border-t border-white/20 text-xs text-blue-100" data-testid="booking-fee-row">
                      <span>{line.fee_name} ({bookingFeePercentLabel(line.percent)})</span>
                      <span>+${line.amount.toFixed(2)}</span>
                    </div>
                  ))}
                  {orderMode && (
                    <div className="flex justify-between items-center mt-1.5 pt-1.5 border-t border-white/20">
                      <span className="font-bold text-white text-sm">Order total</span>
                      <span className="text-xl font-extrabold text-white">
                        {orderQuote ? `$${payNowTotal.toFixed(2)}` : '…'}
                      </span>
                    </div>
                  )}
                </div>
              </div>
              <div className="mt-5 bg-gray-50 rounded-xl p-3">
                <div className="flex items-center justify-around text-xs text-gray-500">
                  <div className="text-center"><Shield className="h-4 w-4 mx-auto mb-1" /><span>Secure</span></div>
                  <div className="text-center"><Zap className="h-4 w-4 mx-auto mb-1" /><span>Instant</span></div>
                  <div className="text-center"><Star className="h-4 w-4 mx-auto mb-1" /><span>Best Price</span></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}
    </div>
  );
};

export default PurchaseEvent;
