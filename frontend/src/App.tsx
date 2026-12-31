import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { Layout } from '@/components/Layout';
import { LoginPage } from '@/pages/LoginPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { CompaniesPage } from '@/pages/CompaniesPage';
import { PeoplePage } from '@/pages/PeoplePage';
import { OpportunitiesPage } from '@/pages/OpportunitiesPage';
import { CampaignsPage } from '@/pages/CampaignsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { TasksPage } from '@/pages/TasksPage';
import { EmailsPage } from '@/pages/EmailsPage';
import { EventsPage } from '@/pages/EventsPage';
import { AiProspectingPage } from '@/pages/AiProspectingPage';
import {
  CrmServiceHomePage,
  PrivacyPolicyPage,
  TermsOfServicePage,
} from '@/pages/PublicLegalPages';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 20_000, retry: 1 },
  },
});

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center text-sm font-semibold text-muted">
        Loading Earthfoam CRM...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
};

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/crm-service" element={<CrmServiceHomePage />} />
            <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
            <Route path="/terms-of-service" element={<TermsOfServicePage />} />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              <Route index element={<DashboardPage />} />
              <Route path="companies" element={<CompaniesPage />} />
              <Route path="prospecting" element={<AiProspectingPage />} />
              <Route path="people" element={<PeoplePage />} />
              <Route path="opportunities" element={<OpportunitiesPage />} />
              <Route path="emails" element={<EmailsPage />} />
              <Route path="tasks" element={<TasksPage />} />
              <Route path="events" element={<EventsPage />} />
              <Route path="campaigns" element={<CampaignsPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
