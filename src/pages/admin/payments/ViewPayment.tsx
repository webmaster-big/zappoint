import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import { 
  DollarSign, 
  User,
  MapPin,
  CheckCircle,
  AlertCircle,
  ArrowLeft,
  Calendar,
  CreditCard,
  Clock,
  FileText,
  Package,
  Ticket,
  RefreshCw,
  Trash2
} from 'lucide-react';
import { useThemeColor } from '../../../hooks/useThemeColor';
import { getPayment, canRefund, canVoid, canManualRefund, deletePayment } from '../../../services/PaymentService';
import type { Payment } from '../../../types/Payment.types';
import type { PaymentsPagePayment } from '../../../types/Payments.types';
import { cardLabelFor } from '../../../utils/cardLabel';
import { paymentReference } from '../../../utils/paymentReference';
import { withBookingFee } from '../../../utils/bookingFee';
import StandardButton from '../../../components/ui/StandardButton';
import Toast from '../../../components/ui/Toast';
import { getImageUrl } from '../../../utils/storage';
import { formatLocalDateTime, parseLocalDate } from '../../../utils/timeFormat';
import RefundModal from '../../../components/admin/payments/RefundModal';
import VoidDialog from '../../../components/admin/payments/VoidDialog';
import ManualRefundModal from '../../../components/admin/payments/ManualRefundModal';

const toPaymentsPagePayment = (p: Payment): PaymentsPagePayment => ({
  id: p.id,
  payable_id: p.payable_id,
  payable_type: p.payable_type,
  customer_id: p.customer_id ?? undefined,
  location_id: p.location_id,
  amount: Number(p.amount),
  booking_fee: Number(p.booking_fee) || 0,
  currency: p.currency,
  method: p.method as PaymentsPagePayment['method'],
  status: p.status as PaymentsPagePayment['status'],
  transaction_id: p.transaction_id,
  internal_reference: p.internal_reference ?? null,
  display_reference: p.display_reference ?? null,
  payment_id: p.payment_id ?? undefined,
  notes: p.notes ?? undefined,
  paid_at: p.paid_at ?? undefined,
  refunded_at: p.refunded_at ?? undefined,
  created_at: p.created_at,
  updated_at: p.updated_at,
  booking: p.booking,
  attractionPurchase: p.attractionPurchase || p.attraction_purchase,
  customerName: p.customer ? `${p.customer.first_name} ${p.customer.last_name}` : p.booking?.guest_name || undefined,
  customerEmail: p.customer?.email || p.booking?.guest_email || undefined,
  signature_image: p.signature_image,
  terms_accepted: p.terms_accepted,
  card_last_four: p.card_last_four,
  card_type: p.card_type,
});

const ViewPayment: React.FC = () => {
  const { themeColor, fullColor } = useThemeColor();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const from = searchParams.get('from');
  const getBackPath = () => {
    switch (from) {
      case 'notifications': return '/notifications';
      case 'dashboard': return -1 as any;
      case 'bookings': return '/bookings';
      default: return '/payments';
    }
  };
  const getBackLabel = () => {
    switch (from) {
      case 'notifications': return 'Notifications';
      case 'dashboard': return 'Dashboard';
      case 'bookings': return 'Bookings';
      default: return 'Payments';
    }
  };
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const [showRefundModal, setShowRefundModal] = useState(false);
  const [showVoidDialog, setShowVoidDialog] = useState(false);
  const [showManualRefundModal, setShowManualRefundModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleSoftDelete = async () => {
    if (!payment) return;
    try {
      setDeleting(true);
      const response = await deletePayment(payment.id);
      if (response.success) {
        setToast({ message: 'Payment deleted successfully. It can be restored from the Deleted Payments tab.', type: 'success' });
        setTimeout(() => navigate('/payments'), 1500);
      } else {
        setToast({ message: 'Failed to delete payment', type: 'error' });
      }
    } catch (error) {
      console.error('Error deleting payment:', error);
      setToast({ message: 'Failed to delete payment', type: 'error' });
    } finally {
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  };


  const handleRefundComplete = () => {
    setShowRefundModal(false);
    reloadPayment();
  };

  const handleVoidComplete = () => {
    setShowVoidDialog(false);
    reloadPayment();
  };

  const handleManualRefundComplete = () => {
    setShowManualRefundModal(false);
    setToast({ message: 'Manual refund processed successfully', type: 'success' });
    reloadPayment();
  };

  const reloadPayment = async () => {
    if (!id) return;
    try {
      const response = await getPayment(Number(id));
      if (response.success && response.data) {
        setPayment(response.data);
      }
    } catch (error) {
      console.error('Error reloading payment:', error);
    }
  };

  useEffect(() => {
    const loadPayment = async () => {
      if (!id) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      try {
        const response = await getPayment(Number(id));
        if (response.success && response.data) {
          setPayment(response.data);
        } else {
          setNotFound(true);
        }
      } catch (error) {
        console.error('Error loading payment:', error);
        setNotFound(true);
      } finally {
        setLoading(false);
      }
    };

    loadPayment();
  }, [id]);

  const dialogPayment = useMemo(() => (payment ? toPaymentsPagePayment(payment) : null), [payment]);

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className={`animate-spin rounded-full h-12 w-12 border-b-2 border-${fullColor}`}></div>
      </div>
    );
  }

  if (notFound || !payment) {
    return (
      <div className="px-6 py-8">
        <div className="max-w-4xl mx-auto">
          <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-center">
            <AlertCircle className="h-12 w-12 text-red-600 mx-auto mb-4" />
            <h2 className="text-xl font-semibold text-red-800 mb-2">Payment Not Found</h2>
            <p className="text-red-600 mb-4">The payment you're looking for doesn't exist.</p>
            <StandardButton
              variant="primary"
              onClick={() => navigate(getBackPath())}
            >
              Back to {getBackLabel()}
            </StandardButton>
          </div>
        </div>
      </div>
    );
  }

  const cardLabel = cardLabelFor(payment);
  const bookingFee = Number(payment.booking_fee) || 0;
  const isReturnedPayment = payment.status === 'refunded' || payment.status === 'voided';

  const statusColors: Record<string, string> = {
    pending: 'bg-yellow-100 text-yellow-800',
    completed: 'bg-green-100 text-green-800',
    failed: 'bg-red-100 text-red-800',
    refunded: 'bg-purple-100 text-purple-800',
    voided: 'bg-gray-100 text-gray-800'
  };

  const methodLabels: Record<string, string> = {
    card: 'Credit Card',
    cash: 'Cash',
    'authorize.net': 'Authorize.Net',
    'in-store': 'In-Store'
  };

  const formatDate = (dateString: string) => formatLocalDateTime(dateString, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const payableType = payment.payable_type || (payment.booking_id ? 'App\\Models\\Booking' : null);
  const isBooking = payableType?.includes('Booking') && !payableType?.includes('Event');
  const isPurchase = payableType?.includes('AttractionPurchase');
  const isEventPurchase = payableType?.includes('EventPurchase') || payableType?.includes('event_purchase');
  const payableData = payment.booking || payment.attractionPurchase || payment.attraction_purchase || payment.eventPurchase || payment.event_purchase || payment.payable;

  return (
    <div className="px-6 py-8 animate-fade-in-up">
      <style>{`
        @keyframes fade-in-up {
          from {
            opacity: 0;
            transform: translateY(20px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .animate-fade-in-up {
          animation: fade-in-up 0.4s ease-out;
        }
      `}</style>
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-6">
          <div className="flex items-center gap-4">
            <StandardButton
              variant="ghost"
              size="sm"
              icon={ArrowLeft}
              onClick={() => navigate(getBackPath())}
            >
              {''}
            </StandardButton>
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Payment Details</h1>
              <p className="text-gray-600 mt-1">Reference: {paymentReference(payment, 'N/A')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
            {isBooking && payableData && (
              <Link
                to={`/bookings/${payment.payable_id || payment.booking_id}`}
                className={`flex items-center gap-2 px-4 py-2 bg-${themeColor}-600 text-white rounded-lg hover:bg-${themeColor}-700`}
              >
                <Package className="h-4 w-4" />
                View Booking
              </Link>
            )}
            {isPurchase && payableData && (
              <Link
                to={`/attractions/purchases/${payment.payable_id}`}
                className={`flex items-center gap-2 px-4 py-2 bg-${themeColor}-600 text-white rounded-lg hover:bg-${themeColor}-700`}
              >
                <Ticket className="h-4 w-4" />
                View Purchase
              </Link>
            )}
            {isEventPurchase && payableData && (
              <Link
                to={`/events/purchases/${payment.payable_id}`}
                className={`flex items-center gap-2 px-4 py-2 bg-${themeColor}-600 text-white rounded-lg hover:bg-${themeColor}-700`}
              >
                <Calendar className="h-4 w-4" />
                View Event Purchase
              </Link>
            )}
          </div>
        </div>

        {payment.status === 'refunded' && (
          <div className="mb-6 p-4 bg-purple-50 border border-purple-200 rounded-lg flex items-start gap-3">
            <RefreshCw className="h-5 w-5 text-purple-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-purple-800">Refunded Payment</p>
              <p className="text-sm text-purple-600">
                This payment was refunded{payment.refunded_at ? ` on ${formatDate(payment.refunded_at)}` : ''}.
              </p>
            </div>
          </div>
        )}

        {payment.status === 'voided' && (
          <div className="mb-6 p-4 bg-gray-100 border border-gray-300 rounded-lg flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-gray-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-gray-800">Voided Payment</p>
              <p className="text-sm text-gray-600">This payment has been voided.</p>
            </div>
          </div>
        )}

        {payment.status === 'failed' && (
          <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-red-800">Failed Payment</p>
              <p className="text-sm text-red-600">This payment failed to process.</p>
            </div>
          </div>
        )}

        {payment.status === 'completed' && (
          <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-lg flex items-start gap-3">
            <CheckCircle className="h-5 w-5 text-green-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-green-800">Completed Payment</p>
              <p className="text-sm text-green-600">This payment was processed successfully.</p>
            </div>
          </div>
        )}

        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="p-6 border-b border-gray-100">
            <h2 className="text-xl font-semibold text-gray-900 mb-4">Payment Information</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="flex items-start gap-3">
                <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                  <DollarSign className={`h-5 w-5 text-${fullColor}`} />
                </div>
                <div>
                  <p className="text-sm text-gray-500">Amount</p>
                  <p className="font-medium text-gray-900 text-2xl">
                    ${Number(payment.amount).toFixed(2)} {payment.currency}
                  </p>
                  {bookingFee > 0 && (
                    <>
                      <p className="text-sm text-gray-600 mt-1">
                        {isReturnedPayment ? 'Booking fee returned' : 'Booking fee'} ${bookingFee.toFixed(2)}
                      </p>
                      <p className="text-sm text-gray-600">
                        {isReturnedPayment ? 'Returned to card' : 'Charged to card'} ${withBookingFee(Number(payment.amount), bookingFee).toFixed(2)}
                      </p>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                  <CheckCircle className={`h-5 w-5 text-${fullColor}`} />
                </div>
                <div>
                  <p className="text-sm text-gray-500">Status</p>
                  <span className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${statusColors[payment.status]}`}>
                    {payment.status.charAt(0).toUpperCase() + payment.status.slice(1)}
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                  <CreditCard className={`h-5 w-5 text-${fullColor}`} />
                </div>
                <div>
                  <p className="text-sm text-gray-500">Payment Method</p>
                  <p className="font-medium text-gray-900">{methodLabels[payment.method] || payment.method}</p>
                </div>
              </div>

              {cardLabel && (
                <div className="flex items-start gap-3">
                  <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                    <CreditCard className={`h-5 w-5 text-${fullColor}`} />
                  </div>
                  <div>
                    <p className="text-sm text-gray-500">Card Used</p>
                    <p className="font-medium text-gray-900">{cardLabel}</p>
                    <p className="text-xs text-gray-500 mt-0.5">Ask the guest to confirm the last four digits.</p>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-3">
                <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                  <FileText className={`h-5 w-5 text-${fullColor}`} />
                </div>
                <div>
                  <p className="text-sm text-gray-500">Reference</p>
                  <p className="font-medium text-gray-900 font-mono text-sm">{paymentReference(payment, 'N/A')}</p>
                </div>
              </div>

              {payment.external_reference && (
                <div className="flex items-start gap-3">
                  <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                    <FileText className={`h-5 w-5 text-${fullColor}`} />
                  </div>
                  <div>
                    <p className="text-sm text-gray-500">Receipt Number</p>
                    <p className="font-medium text-gray-900 font-mono text-sm">{payment.external_reference}</p>
                  </div>
                </div>
              )}

              {!payment.internal_reference && payment.payment_id && payment.payment_id !== payment.transaction_id && (
                <div className="flex items-start gap-3">
                  <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                    <FileText className={`h-5 w-5 text-${fullColor}`} />
                  </div>
                  <div>
                    <p className="text-sm text-gray-500">Payment ID</p>
                    <p className="font-medium text-gray-900 font-mono text-sm">{payment.payment_id}</p>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-3">
                <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                  <Calendar className={`h-5 w-5 text-${fullColor}`} />
                </div>
                <div>
                  <p className="text-sm text-gray-500">Payment Date</p>
                  <p className="font-medium text-gray-900">{formatDate(payment.paid_at || payment.created_at)}</p>
                </div>
              </div>

              {payment.location && (
                <div className="flex items-start gap-3">
                  <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                    <MapPin className={`h-5 w-5 text-${fullColor}`} />
                  </div>
                  <div>
                    <p className="text-sm text-gray-500">Location</p>
                    <p className="font-medium text-gray-900">{payment.location.name}</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {(() => {
            const customerName = payment.customer 
              ? `${payment.customer.first_name} ${payment.customer.last_name}`
              : payment.booking?.guest_name || (payment.attractionPurchase || payment.attraction_purchase)?.guest_name;
            
            const customerEmail = payment.customer?.email 
              || payment.booking?.guest_email 
              || (payment.attractionPurchase || payment.attraction_purchase)?.guest_email;
            
            const customerPhone = payment.customer?.phone 
              || payment.booking?.guest_phone 
              || (payment.attractionPurchase || payment.attraction_purchase)?.guest_phone;

            if (!customerName) return null;

            return (
              <div className="p-6 border-b border-gray-100 bg-gray-50">
                <h2 className="text-xl font-semibold text-gray-900 mb-4">Customer Information</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="flex items-start gap-3">
                    <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                      <User className={`h-5 w-5 text-${fullColor}`} />
                    </div>
                    <div>
                      <p className="text-sm text-gray-500">Customer</p>
                      <p className="font-medium text-gray-900">{customerName}</p>
                      {customerEmail && (
                        <p className="text-sm text-gray-600">{customerEmail}</p>
                      )}
                      {customerPhone && (
                        <p className="text-sm text-gray-600">{customerPhone}</p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {payableData && (
            <div className="p-6 border-b border-gray-100">
              <h2 className="text-xl font-semibold text-gray-900 mb-4">
                {isBooking ? 'Booking Information' : isEventPurchase ? 'Event Purchase Information' : 'Purchase Information'}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {isBooking && payment.booking && (
                  <>
                    <div className="flex items-start gap-3">
                      <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                        <Package className={`h-5 w-5 text-${fullColor}`} />
                      </div>
                      <div>
                        <p className="text-sm text-gray-500">Reference Number</p>
                        <p className="font-medium text-gray-900">{payment.booking.reference_number || 'N/A'}</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                        <User className={`h-5 w-5 text-${fullColor}`} />
                      </div>
                      <div>
                        <p className="text-sm text-gray-500">Guest Name</p>
                        <p className="font-medium text-gray-900">{payment.booking.guest_name || 'N/A'}</p>
                      </div>
                    </div>
                    {payment.booking.booking_date && (
                      <div className="flex items-start gap-3">
                        <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                          <Calendar className={`h-5 w-5 text-${fullColor}`} />
                        </div>
                        <div>
                          <p className="text-sm text-gray-500">Booking Date</p>
                          <p className="font-medium text-gray-900">
                            {parseLocalDate(payment.booking.booking_date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}
                          </p>
                        </div>
                      </div>
                    )}
                    <div className="flex items-start gap-3">
                      <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                        <DollarSign className={`h-5 w-5 text-${fullColor}`} />
                      </div>
                      <div>
                        <p className="text-sm text-gray-500">Booking Total</p>
                        <p className="font-medium text-gray-900">
                          ${Number(payment.booking.total_amount || 0).toFixed(2)}
                        </p>
                      </div>
                    </div>
                  </>
                )}
                {isPurchase && (payment.attractionPurchase || payment.attraction_purchase) && (
                  <>
                    {(() => {
                      const purchase = payment.attractionPurchase || payment.attraction_purchase;
                      return (
                        <>
                          <div className="flex items-start gap-3">
                            <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                              <Ticket className={`h-5 w-5 text-${fullColor}`} />
                            </div>
                            <div>
                              <p className="text-sm text-gray-500">Transaction ID</p>
                              <p className="font-medium text-gray-900">{purchase?.transaction_id || 'N/A'}</p>
                            </div>
                          </div>
                          <div className="flex items-start gap-3">
                            <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                              <User className={`h-5 w-5 text-${fullColor}`} />
                            </div>
                            <div>
                              <p className="text-sm text-gray-500">Guest Name</p>
                              <p className="font-medium text-gray-900">{purchase?.guest_name || 'N/A'}</p>
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </>
                )}
                {isEventPurchase && (payment.eventPurchase || payment.event_purchase) && (
                  <>
                    {(() => {
                      const purchase = payment.eventPurchase || payment.event_purchase;
                      return (
                        <>
                          <div className="flex items-start gap-3">
                            <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                              <Calendar className={`h-5 w-5 text-${fullColor}`} />
                            </div>
                            <div>
                              <p className="text-sm text-gray-500">Reference Number</p>
                              <p className="font-medium text-gray-900">{purchase?.reference_number || 'N/A'}</p>
                            </div>
                          </div>
                          <div className="flex items-start gap-3">
                            <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                              <User className={`h-5 w-5 text-${fullColor}`} />
                            </div>
                            <div>
                              <p className="text-sm text-gray-500">Guest Name</p>
                              <p className="font-medium text-gray-900">{purchase?.guest_name || 'N/A'}</p>
                            </div>
                          </div>
                          {purchase?.purchase_date && (
                            <div className="flex items-start gap-3">
                              <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                                <Calendar className={`h-5 w-5 text-${fullColor}`} />
                              </div>
                              <div>
                                <p className="text-sm text-gray-500">Purchase Date</p>
                                <p className="font-medium text-gray-900">
                                  {parseLocalDate(purchase.purchase_date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}
                                </p>
                              </div>
                            </div>
                          )}
                          <div className="flex items-start gap-3">
                            <div className={`p-2 bg-${themeColor}-100 rounded-lg`}>
                              <DollarSign className={`h-5 w-5 text-${fullColor}`} />
                            </div>
                            <div>
                              <p className="text-sm text-gray-500">Purchase Total</p>
                              <p className="font-medium text-gray-900">
                                ${Number(purchase?.total_amount || 0).toFixed(2)}
                              </p>
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </>
                )}
              </div>
            </div>
          )}

          {payment.notes && (
            <div className="p-6 border-b border-gray-100 bg-gray-50">
              <h2 className="text-xl font-semibold text-gray-900 mb-4">Notes</h2>
              <p className="text-gray-700 whitespace-pre-wrap">{payment.notes}</p>
            </div>
          )}

          {(payment.signature_image || payment.terms_accepted) && (
            <div className="p-6 border-b border-gray-100">
              <h2 className="text-xl font-semibold text-gray-900 mb-4">Signature & Terms</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {payment.terms_accepted && (
                  <div className="flex items-center gap-2">
                    <CheckCircle className="h-5 w-5 text-green-600" />
                    <span className="text-gray-700">Terms & Conditions Accepted</span>
                  </div>
                )}
                {payment.signature_image && (
                  <div>
                    <p className="text-sm text-gray-500 mb-2">Customer Signature</p>
                    <div className="border border-gray-200 rounded-lg p-4 bg-white inline-block">
                      <img 
                        src={getImageUrl(payment.signature_image)} 
                        alt="Customer Signature" 
                        className="max-h-24"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="p-6 bg-gray-50">
            <h2 className="text-xl font-semibold text-gray-900 mb-4">Actions</h2>
            <div className="flex flex-wrap gap-3">
              {canRefund(payment) && (
                <StandardButton variant="secondary" icon={RefreshCw} onClick={() => setShowRefundModal(true)}>
                  Refund Payment
                </StandardButton>
              )}
              {canVoid(payment) && (
                <StandardButton variant="secondary" icon={AlertCircle} onClick={() => setShowVoidDialog(true)}>
                  Void Payment
                </StandardButton>
              )}
              {canManualRefund(payment) && (
                <StandardButton variant="secondary" icon={RefreshCw} onClick={() => setShowManualRefundModal(true)}>
                  Manual Refund
                </StandardButton>
              )}
              {payment.status === 'completed' && (
                <button
                  onClick={() => setShowDeleteConfirm(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-600 bg-white hover:bg-red-50 border border-red-200 rounded-lg transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete Payment
                </button>
              )}
              {!canRefund(payment) && !canVoid(payment) && !canManualRefund(payment) && payment.status !== 'completed' && (
                <p className="text-gray-500 text-sm">No actions available for this payment.</p>
              )}
            </div>
          </div>

          <div className="p-6 bg-gray-100 border-t border-gray-200">
            <div className="flex items-center gap-6 text-sm text-gray-500">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4" />
                <span>Created: {formatDate(payment.created_at)}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4" />
                <span>Updated: {formatDate(payment.updated_at)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <RefundModal
        payment={dialogPayment}
        open={showRefundModal}
        onClose={() => setShowRefundModal(false)}
        onRefundComplete={handleRefundComplete}
        onVoidedInstead={() => {
          setShowRefundModal(false);
          reloadPayment();
        }}
        onToast={(message, type) => setToast({ message, type })}
      />

      <VoidDialog
        payment={dialogPayment}
        open={showVoidDialog}
        onClose={() => setShowVoidDialog(false)}
        onVoidComplete={handleVoidComplete}
        onToast={(message, type) => setToast({ message, type })}
      />

      <ManualRefundModal
        payment={dialogPayment}
        open={showManualRefundModal}
        onClose={() => setShowManualRefundModal(false)}
        onRefundComplete={handleManualRefundComplete}
        onToast={(message, type) => setToast({ message, type })}
      />

      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl p-6 max-w-md w-full mx-4">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2 bg-red-100 rounded-full">
                <Trash2 className="w-5 h-5 text-red-600" />
              </div>
              <h3 className="text-lg font-semibold text-gray-900">Delete Payment</h3>
            </div>
            <p className="text-gray-600 mb-3">
              Are you sure you want to delete this payment?
            </p>
            <div className="bg-gray-50 rounded-lg p-4 mb-4 text-sm space-y-2">
              <div className="flex justify-between">
                <span className="text-gray-500">Payment ID</span>
                <span className="font-medium text-gray-900">#{payment.id}</span>
              </div>
              {payment.customer && (
                <div className="flex justify-between">
                  <span className="text-gray-500">Customer</span>
                  <span className="font-medium text-gray-900">{payment.customer.first_name} {payment.customer.last_name}</span>
                </div>
              )}
              {payment.customer?.email && (
                <div className="flex justify-between">
                  <span className="text-gray-500">Email</span>
                  <span className="font-medium text-gray-900">{payment.customer.email}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-gray-500">Amount</span>
                <span className="font-semibold text-gray-900">${Number(payment.amount).toFixed(2)} {payment.currency}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Method</span>
                <span className="font-medium text-gray-900">{payment.method}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Status</span>
                <span className="font-medium text-gray-900 capitalize">{payment.status}</span>
              </div>
              {payment.transaction_id && (
                <div className="flex justify-between">
                  <span className="text-gray-500">Reference</span>
                  <span className="font-medium text-gray-900 font-mono text-xs">{paymentReference(payment)}</span>
                </div>
              )}
            </div>
            <p className="text-sm text-gray-500 mb-6">
              This payment will be moved to trash and can be restored later. Linked totals will be recalculated.
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                onClick={handleSoftDelete}
                disabled={deleting}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete Payment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed top-4 right-4 z-50 animate-fade-in-up">
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        </div>
      )}
    </div>
  );
};

export default ViewPayment;
