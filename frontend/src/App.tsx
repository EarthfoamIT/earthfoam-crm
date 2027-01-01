import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { canAccess, type CrmModuleKey } from '@/lib/permissions';
import { Button, Card } from '@/components/ui';
import { GlobalAlertToaster } from '@/components/GlobalAlertToaster';
import { Layout } from '@/components/Layout';
import { LoginPage } from '@/pages/LoginPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { CompaniesPage } from '@/pages/CompaniesPage';
import { PeoplePage } from '@/pages/PeoplePage';
import { OpportunitiesPage } from '@/pages/OpportunitiesPage';
import { CampaignsPage } from '@/pages/CampaignsPage';
import { GreetingsPage } from '@/pages/GreetingsPage';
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
    queries: {
      staleTime: 20_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, err: any) => {
        const status = err?.response?.status;
        if (status === 401 || status === 403 || status === 404) return false;
        return failureCount < 1;
      },
    },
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

const ModuleGuard: React.FC<{
  module: CrmModuleKey;
  label: string;
  children: React.ReactNode;
}> = ({ module, label, children }) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  if (canAccess(user, module, 'VIEW')) {
    return <>{children}</>;
  }
  return (
    <div className="max-w-md mx-auto py-12">
      <Card bodyClassName="p-6 text-center space-y-3">
        <div className="w-11 h-11 rounded-2xl bg-[#FFFBEB] border border-[#FCD34D] text-[#92400E] flex items-center justify-center mx-auto">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <h2 className="text-sm font-extrabold text-ink">
            You don&apos;t have access to {label}
          </h2>
          <p className="text-xs text-muted leading-relaxed">
            Your account currently has No Access for this section. Please contact your Admin if you
            need permission.
          </p>
        </div>
        <div className="pt-1">
          <Button variant="outlined" size="sm" onClick={() => navigate('/')}>
            Back to Dashboard
          </Button>
        </div>
      </Card>
    </div>
  );
};

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <GlobalAlertToaster />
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
              <Route
                path="companies"
                element={
                  <ModuleGuard module="companies" label="Companies">
                    <CompaniesPage />
                  </ModuleGuard>
                }
              />
              <Route
                path="prospecting"
                element={
                  <ModuleGuard module="companies" label="AI Prospecting">
                    <AiProspectingPage />
                  </ModuleGuard>
                }
              />
              <Route
                path="people"
                element={
                  <ModuleGuard module="people" label="People & Contacts">
                    <PeoplePage />
                  </ModuleGuard>
                }
              />
              <Route
                path="opportunities"
                element={
                  <ModuleGuard module="opportunities" label="Opportunities">
                    <OpportunitiesPage />
                  </ModuleGuard>
                }
              />
              <Route
                path="emails"
                element={
                  <ModuleGuard module="companies" label="Customer Emails">
                    <EmailsPage />
                  </ModuleGuard>
                }
              />
              <Route path="tasks" element={<TasksPage />} />
              <Route path="events" element={<EventsPage />} />
              <Route
                path="greetings"
                element={
                  <ModuleGuard module="campaigns" label="Greetings">
                    <GreetingsPage />
                  </ModuleGuard>
                }
              />
              <Route
                path="campaigns"
                element={
                  <ModuleGuard module="campaigns" label="Campaigns">
                    <CampaignsPage />
                  </ModuleGuard>
                }
              />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
