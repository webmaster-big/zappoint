import type { CardBearingPayment } from '../utils/cardLabel';
import axios from 'axios';
import { installBlockedPeriodRetry } from '../utils/blockedPeriodPrompt';
import { API_BASE_URL, getStoredUser } from '../utils/storage';
import { fetchAllPages } from '../utils/fetchAllPages';
import { rememberCheckoutToken, checkoutTokenBody } from '../utils/checkoutTokens';

const getBestToken = (): string | null => {
  const adminToken = getStoredUser()?.token;
  if (adminToken) return adminToken;
  try {
    const stored = localStorage.getItem('zapzone_customer');
    if (stored) {
      const customer = JSON.parse(stored);
      return customer?.token || null;
    }
  } catch {
    return null;
  }
  return null;
};

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  },
});

api.interceptors.request.use(
  (config) => {
    const token = getBestToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

installBlockedPeriodRetry(api);

export interface AttractionPurchase {
  payments?: CardBearingPayment[] | null;
  id: number;
  attraction_id: number;
  ticket_order_id?: number | null;
  order_booking_fee?: number | string | null;
  line_position?: number | null;
  customer_id?: number;
  location_id?: number;
  guest_name?: string;
  guest_email?: string;
  guest_phone?: string;
  quantity: number;
  total_amount: number;
  amount_paid?: number | string;
  payment_method: 'card' | 'in-store' | 'paylater' | 'authorize.net';
  status: 'pending' | 'confirmed' | 'checked-in' | 'cancelled' | 'refunded';
  purchase_date: string;
  scheduled_date?: string; // Customer's chosen date to use the ticket
  scheduled_time?: string; // Customer's chosen time slot
  notes?: string;
  checked_in_at?: string;
  checked_in_by?: number;
  checked_in_by_user?: {
    id: number;
    name: string;
  };
  created_by?: number;
  created_at: string;
  updated_at: string;
  deleted_at?: string; // Soft delete timestamp
  attraction?: {
    id: number;
    name: string;
    price: number;
    pricing_type: string;
    category?: string;
    duration?: number;
    duration_unit?: string;
    image?: string | string[];
    location_id?: number;
    location?: { id: number; name: string };
    availability?: Array<{
      day: string;
      start_time: string;
      end_time: string;
    }>;
  };
  customer?: {
    id: number;
    first_name: string;
    last_name: string;
    email: string;
    phone?: string;
  };
  add_ons?: Array<{
    id: number;
    name: string;
    price?: number;
    pivot?: {
      quantity?: number;
      price_at_purchase?: number;
    };
  }>;
  applied_fees?: Array<{
    fee_name: string;
    fee_amount: number;
    fee_application_type: 'additive' | 'inclusive';
  }> | null;
  applied_discounts?: Array<{
    discount_name: string;
    discount_amount: number;
    discount_type: 'fixed' | 'percentage';
    original_price: number;
    special_pricing_id: number | null;
  }> | null;
}

export interface CreatePurchaseData {
  checkout_key?: string;
  gift_card_code?: string | null;
  attraction_id: number;
  customer_id?: number;
  guest_name?: string;
  guest_email?: string;
  guest_phone?: string | null;
  quantity: number;
  payment_method: 'card' | 'in-store' | 'paylater' | 'authorize.net';
  purchase_date: string;
  scheduled_date?: string; // Customer's chosen date
  scheduled_time?: string; // Customer's chosen time slot
  notes?: string | null;
  amount?: number;
  total_amount?: number; // Total amount including fees
  amount_paid?: number;
  discount_amount?: number;
  currency?: string;
  method?: string;
  status?: 'pending' | 'confirmed' | 'checked-in' | 'cancelled' | 'refunded';
  payment_id?: string;
  location_id?: number;
  additional_addons?: Array<{
    addon_id: number;
    quantity: number;
    price_at_purchase: number;
  }>;
  applied_fees?: Array<{
    fee_name: string;
    fee_amount: number;
    fee_application_type: 'additive' | 'inclusive';
  }> | null;
  applied_discounts?: Array<{
    discount_name: string;
    discount_amount: number;
    discount_type: 'fixed' | 'percentage';
    original_price: number;
    special_pricing_id: number | null;
  }> | null;
  membership_id?: number | null;
  membership_applied?: Array<{
    membership_plan_benefit_id: number | null;
    benefit_type: string;
    value_mode: string;
    value_applied: number;
  }> | null;
  sms_consent?: boolean;
  custom_fields?: { id: number; value: boolean }[];
}

export interface UpdatePurchaseData extends Partial<CreatePurchaseData> {
  status?: 'pending' | 'confirmed' | 'checked-in' | 'cancelled' | 'refunded';
}

export interface PurchaseFilters {
  attraction_id?: number;
  customer_id?: number;
  status?: string;
  payment_method?: string;
  start_date?: string;
  end_date?: string;
  scheduled_from?: string;
  scheduled_to?: string;
  search?: string;
  sort_by?: 'purchase_date' | 'total_amount' | 'quantity' | 'status' | 'created_at' | 'deleted_at' | 'id';
  sort_order?: 'asc' | 'desc';
  per_page?: number;
  page?: number;
  user_id?: number;
  location_id?: number;
}

export interface TrashedFilters {
  search?: string;
  location_id?: number;
  user_id?: number;
  sort_by?: string;
  sort_order?: 'asc' | 'desc';
  per_page?: number;
  page?: number;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}

export interface PaginatedResponse<T> {
  success: boolean;
  data: {
    purchases: T[];
    pagination: {
      current_page: number;
      last_page: number;
      per_page: number;
      total: number;
      from: number;
      to: number;
    };
  };
}

export interface PurchaseStatistics {
  total_purchases: number;
  total_revenue: number;
  pending_purchases: number;
  confirmed_purchases: number;
  checked_in_purchases: number;
  cancelled_purchases: number;
  refunded_purchases: number;
  total_quantity_sold: number;
  by_payment_method: Array<{
    payment_method: string;
    count: number;
    revenue: number;
  }>;
  top_attractions: Array<{
    attraction_id: number;
    purchase_count: number;
    total_quantity: number;
    total_revenue: number;
    attraction?: {
      id: number;
      name: string;
    };
  }>;
}

class AttractionPurchaseService {
  private _createPurchaseInFlight: boolean = false;
  private _lastCreatePurchaseTime: number = 0;
  private _lastCreatePurchaseKey: string = '';

  async getPurchases(filters?: PurchaseFilters): Promise<PaginatedResponse<AttractionPurchase>> {
    const response = await api.get('/attraction-purchases', { params: filters });
    return response.data;
  }

  async getAllPurchases(filters?: PurchaseFilters): Promise<AttractionPurchase[]> {
    return fetchAllPages<AttractionPurchase>(async (page) => {
      const response = await this.getPurchases({ ...filters, sort_by: 'id', sort_order: 'desc', per_page: 100, page });
      return { items: response.data?.purchases || [], lastPage: response.data?.pagination?.last_page ?? 1 };
    }, 1000);
  }

  async getPurchase(id: number): Promise<ApiResponse<AttractionPurchase>> {
    const response = await api.get(`/attraction-purchases/${id}`);
    return response.data;
  }

  async getPurchaseById(id: number): Promise<ApiResponse<AttractionPurchase>> {
    return this.getPurchase(id);
  }

  async createPurchase(data: CreatePurchaseData): Promise<ApiResponse<AttractionPurchase>> {
    const dedupKey = `${data.attraction_id}-${data.guest_email || data.customer_id || ''}-${data.quantity}-${data.amount}-${data.purchase_date}`;
    const now = Date.now();

    if (this._createPurchaseInFlight && dedupKey === this._lastCreatePurchaseKey) {
      console.warn('⚠️ Duplicate createPurchase blocked (in-flight)');
      throw new Error('Purchase is already being processed. Please wait.');
    }

    if (dedupKey === this._lastCreatePurchaseKey && now - this._lastCreatePurchaseTime < 60000) {
      console.warn('⚠️ Duplicate createPurchase blocked (cooldown)');
      throw new Error('A similar purchase was just created. Please wait a moment before trying again.');
    }

    this._createPurchaseInFlight = true;
    this._lastCreatePurchaseKey = dedupKey;

    try {
      const response = await api.post('/attraction-purchases', data);
      this._lastCreatePurchaseTime = Date.now();
      rememberCheckoutToken('attraction_purchase', response.data?.data?.id, response.data?.checkout_token);
      return response.data;
    } finally {
      this._createPurchaseInFlight = false;
    }
  }

  async updatePurchase(id: number, data: UpdatePurchaseData): Promise<ApiResponse<AttractionPurchase>> {
    const response = await api.put(`/attraction-purchases/${id}`, data);
    return response.data;
  }

  async deletePurchase(id: number): Promise<ApiResponse<null>> {
    const response = await api.delete(`/attraction-purchases/${id}`, { data: checkoutTokenBody('attraction_purchase', id) });
    return response.data;
  }

  async markAsConfirmed(id: number): Promise<ApiResponse<AttractionPurchase>> {
    const response = await api.patch(`/attraction-purchases/${id}/confirm`);
    return response.data;
  }

  async cancelPurchase(id: number): Promise<ApiResponse<AttractionPurchase>> {
    const response = await api.patch(`/attraction-purchases/${id}/cancel`);
    return response.data;
  }

  async getStatistics(filters?: { start_date?: string; end_date?: string }): Promise<ApiResponse<PurchaseStatistics>> {
    const response = await api.get('/attraction-purchases/statistics', { params: filters });
    return response.data;
  }

  async getPurchasesByCustomer(customerId: number): Promise<ApiResponse<AttractionPurchase[]>> {
    const response = await api.get(`/attraction-purchases/customer/${customerId}`);
    return response.data;
  }

  async getPurchasesByAttraction(attractionId: number): Promise<ApiResponse<AttractionPurchase[]>> {
    const response = await api.get(`/attraction-purchases/attraction/${attractionId}`);
    return response.data;
  }

  async getCustomerPurchasesByEmail(email: string, filters?: Record<string, unknown>): Promise<{ success: boolean; data: { purchases: AttractionPurchase[]; pagination: { current_page: number; last_page: number; per_page: number; total: number } } }> {
    const response = await api.get('/attraction-purchases/customer', { params: { guest_email: email, ...filters } });
    return response.data;
  }

  async sendReceipt(id: number, qrCode: string, sendEmail: boolean = true): Promise<ApiResponse<{ email_sent_to: string }>> {
    const response = await api.post(`/attraction-purchases/${id}/qrcode`, {
      qr_code: qrCode,
      send_email: sendEmail,
    });
    return response.data;
  }

  async checkInPurchase(id: number, userId?: number): Promise<ApiResponse<AttractionPurchase>> {
    const payload: { user_id?: number } = {};
    if (userId) {
      payload.user_id = userId;
    }
    const response = await api.patch(`/attraction-purchases/${id}/check-in`, payload);
    return response.data;
  }

  async verifyPurchase(purchaseId: number): Promise<ApiResponse<AttractionPurchase>> {
    const user = getStoredUser();
    const params = user?.id ? { user_id: user.id } : {};
    const response = await api.get(`/attraction-purchases/${purchaseId}/verify`, { params });
    return response.data;
  }

  async bulkDelete(ids: number[]): Promise<ApiResponse<null>> {
    const response = await api.post('/attraction-purchases/bulk-delete', { ids });
    return response.data;
  }


  async getTrashedPurchases(filters?: TrashedFilters): Promise<PaginatedResponse<AttractionPurchase>> {
    const response = await api.get('/attraction-purchases/trashed', { params: filters });
    return response.data;
  }

  async restorePurchase(id: number): Promise<ApiResponse<AttractionPurchase>> {
    const response = await api.post(`/attraction-purchases/${id}/restore`);
    return response.data;
  }

  async forceDeletePurchase(id: number): Promise<ApiResponse<null>> {
    const response = await api.delete(`/attraction-purchases/${id}/force-delete`, { data: checkoutTokenBody('attraction_purchase', id) });
    return response.data;
  }

  async bulkRestore(ids: number[]): Promise<ApiResponse<{ restored_count: number }>> {
    const response = await api.post('/attraction-purchases/bulk-restore', { ids });
    return response.data;
  }
}

export const attractionPurchaseService = new AttractionPurchaseService();
export default attractionPurchaseService;
