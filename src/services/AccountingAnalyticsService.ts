import axios from 'axios';
import { API_BASE_URL, getStoredUser } from '../utils/storage';
import type {
  AccountingReportResponse,
  SummaryTrendResponse,
  AccountingReportParams,
  SummaryTrendParams,
  ExportParams,
  ReceiptsGroupBy,
  CardDetailParams,
  CardDetailResponse,
  CardPreferencesResponse,
} from '../types/AccountingAnalytics.types';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  },
});

api.interceptors.request.use(
  (config) => {
    const token = getStoredUser()?.token;
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

const buildReportQuery = (params: AccountingReportParams): URLSearchParams => {
  const queryParams = new URLSearchParams();

  queryParams.append('location_id', params.location_id === null ? 'all' : params.location_id.toString());
  queryParams.append('start_date', params.start_date);

  if (params.end_date) {
    queryParams.append('end_date', params.end_date);
  }
  if (params.compare_start_date) {
    queryParams.append('compare_start_date', params.compare_start_date);
  }
  if (params.compare_end_date) {
    queryParams.append('compare_end_date', params.compare_end_date);
  }
  if (params.view_mode) {
    queryParams.append('view_mode', params.view_mode);
  }
  if (params.payment_status) {
    queryParams.append('payment_status', params.payment_status);
  }
  if (params.include_addons_breakdown !== undefined) {
    queryParams.append('include_addons_breakdown', params.include_addons_breakdown.toString());
  }
  if (params.category_filter) {
    queryParams.append('category_filter', params.category_filter);
  }
  if (params.receipts_group_by) {
    queryParams.append('receipts_group_by', params.receipts_group_by);
  }

  return queryParams;
};

export const accountingAnalyticsService = {
  async getReport(params: AccountingReportParams): Promise<AccountingReportResponse> {
    const queryParams = buildReportQuery(params);

    const response = await api.get<AccountingReportResponse>(
      `/accounting-analytics/report?${queryParams.toString()}`
    );
    return response.data;
  },

  async getCardDetail(params: CardDetailParams): Promise<CardDetailResponse> {
    const { card, ...scope } = params;
    const queryParams = buildReportQuery(scope);
    queryParams.append('card', card);

    const response = await api.get<CardDetailResponse>(
      `/accounting-analytics/card-detail?${queryParams.toString()}`
    );
    return response.data;
  },

  async getCardPreferences(): Promise<CardPreferencesResponse> {
    const response = await api.get<CardPreferencesResponse>('/accounting-analytics/card-preferences');
    return response.data;
  },

  async saveCardPreferences(hidden: string[]): Promise<CardPreferencesResponse> {
    const response = await api.put<CardPreferencesResponse>('/accounting-analytics/card-preferences', { hidden });
    return response.data;
  },

  async getSummaryTrend(params: SummaryTrendParams): Promise<SummaryTrendResponse> {
    const queryParams = new URLSearchParams();
    
    queryParams.append('location_id', params.location_id === null ? 'all' : params.location_id.toString());
    queryParams.append('start_date', params.start_date);
    queryParams.append('end_date', params.end_date);
    
    if (params.view_mode) {
      queryParams.append('view_mode', params.view_mode);
    }
    
    const response = await api.get<SummaryTrendResponse>(
      `/accounting-analytics/summary-trend?${queryParams.toString()}`
    );
    return response.data;
  },

  async exportReport(params: ExportParams): Promise<Blob | object> {
    const queryParams = new URLSearchParams();
    
    queryParams.append('location_id', params.location_id === null ? 'all' : params.location_id.toString());
    queryParams.append('start_date', params.start_date);
    if (params.end_date) {
      queryParams.append('end_date', params.end_date);
    }
    queryParams.append('format', params.format);
    
    if (params.view_mode) {
      queryParams.append('view_mode', params.view_mode);
    }
    
    if (params.format === 'csv') {
      const response = await api.get(
        `/accounting-analytics/export?${queryParams.toString()}`,
        { responseType: 'blob' }
      );
      return response.data;
    }
    
    const response = await api.get(
      `/accounting-analytics/export?${queryParams.toString()}`
    );
    return response.data;
  },

  downloadCSV(locationId: number | null, startDate: string, endDate: string | undefined, viewMode: 'booked_on' | 'booked_for' = 'booked_for', categoryFilter?: string, receiptsGroupBy: ReceiptsGroupBy = 'location'): void {
    const queryParams = new URLSearchParams({
      location_id: locationId === null ? 'all' : locationId.toString(),
      start_date: startDate,
      view_mode: viewMode,
      format: 'csv',
      receipts_group_by: receiptsGroupBy,
    });
    if (endDate) {
      queryParams.append('end_date', endDate);
    }
    if (categoryFilter) {
      queryParams.append('category_filter', categoryFilter);
    }

    api.get(`/accounting-analytics/export?${queryParams.toString()}`, {
      responseType: 'blob',
    }).then((response) => {
      const blob = new Blob([response.data], { type: 'text/csv' });
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      const filename = endDate && endDate !== startDate ? `accounting-report-${startDate}-to-${endDate}.csv` : `accounting-report-${startDate}.csv`;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(downloadUrl);
    }).catch((error) => {
      console.error('Failed to download CSV:', error);
    });
  },
};

export default accountingAnalyticsService;
