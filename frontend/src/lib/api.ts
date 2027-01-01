import axios from 'axios';

export interface CrmAlertPayload {
  tone: 'access' | 'warning' | 'error';
  title: string;
  message: string;
}

export function emitCrmAlert(payload: CrmAlertPayload) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<CrmAlertPayload>('crm:alert', { detail: payload }));
  }
}

function extractErrorMessage(err: any): string {
  const raw = err?.response?.data?.message;
  if (Array.isArray(raw)) return raw.filter(Boolean).join(', ');
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return '';
}

const api = axios.create({
  baseURL: '/api',
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('ef_crm_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const status = Number(err?.response?.status || 0);
    const method = String(err?.config?.method || 'get').toLowerCase();
    const serverMsg = extractErrorMessage(err);

    if (status === 401 && window.location.pathname !== '/login') {
      localStorage.removeItem('ef_crm_token');
      window.location.href = '/login';
    } else if (status === 403) {
      emitCrmAlert({
        tone: 'access',
        title: 'No Access',
        message:
          serverMsg ||
          "You don't have permission for this action. Please contact your Admin if you need access.",
      });
    } else if (method !== 'get' && status >= 400) {
      emitCrmAlert({
        tone: status >= 500 ? 'error' : 'warning',
        title:
          status === 429
            ? 'Limit Reached'
            : status >= 500
              ? 'Something Went Wrong'
              : 'Action Not Completed',
        message: serverMsg || 'Could not complete that request. Please try again.',
      });
    }

    return Promise.reject(err);
  },
);

export default api;
