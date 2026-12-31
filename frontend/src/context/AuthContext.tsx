import React, { createContext, useContext, useEffect, useState } from 'react';
import api from '@/lib/api';
import type { UserPermissions } from '@/lib/permissions';

export interface CrmUser {
  id: number;
  email: string;
  full_name: string;
  role: 'SUPER_ADMIN' | 'DIVISION_ADMIN' | 'MANAGER' | 'REP';
  erp_company_id: number | null;
  teams?: { id: number; name: string; region: string }[];
  permissions?: UserPermissions;
  signature_html?: string;
}

interface AuthContextValue {
  user: CrmUser | null;
  loading: boolean;
  division: number | null;
  setDivision: (div: number | null) => void;
  login: (email: string, password: string) => Promise<void>;
  loginWithToken: (token: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<CrmUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [division, setDivision] = useState<number | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('ef_crm_token');
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .get('/auth/me')
      .then((res) => {
        setUser(res.data);
        if (res.data.role !== 'SUPER_ADMIN') {
          setDivision(res.data.erp_company_id ?? 3);
        }
      })
      .catch(() => localStorage.removeItem('ef_crm_token'))
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    const { data } = await api.post('/auth/login', { email, password });
    localStorage.setItem('ef_crm_token', data.token);
    setUser(data.user);
    if (data.user.role !== 'SUPER_ADMIN') {
      setDivision(data.user.erp_company_id ?? 3);
    } else {
      setDivision(null);
    }
  };

  const loginWithToken = async (token: string) => {
    localStorage.setItem('ef_crm_token', token);
    const { data } = await api.get('/auth/me');
    setUser(data);
    if (data.role !== 'SUPER_ADMIN') {
      setDivision(data.erp_company_id ?? 3);
    } else {
      setDivision(null);
    }
  };

  const logout = () => {
    localStorage.removeItem('ef_crm_token');
    setUser(null);
    window.location.href = '/login';
  };

  return (
    <AuthContext.Provider value={{ user, loading, division, setDivision, login, loginWithToken, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
