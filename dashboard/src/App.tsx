import React, { Suspense, useEffect, useLayoutEffect } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { PageErrorBoundary } from './components/layout/PageErrorBoundary';
import { useThemeStore } from './stores';
import './index.css';

const ScannerPage = React.lazy(() => import('./pages/ScannerPage').then(m => ({ default: m.ScannerPage })));
const DashboardPage = React.lazy(() => import('./pages/DashboardPage').then(m => ({ default: m.DashboardPage })));
const PipelinesPage = React.lazy(() => import('./pages/PipelinesPage').then(m => ({ default: m.PipelinesPage })));
const MetricsPage = React.lazy(() => import('./pages/MetricsPage').then(m => ({ default: m.MetricsPage })));
const SearchAnalyticsPage = React.lazy(() => import('./pages/SearchAnalyticsPage').then(m => ({ default: m.SearchAnalyticsPage })));
const SettingsPage = React.lazy(() => import('./pages/SettingsPage').then(m => ({ default: m.SettingsPage })));
const UsersPage = React.lazy(() => import('./pages/UsersPage').then(m => ({ default: m.UsersPage })));
const NotFoundPage = React.lazy(() => import('./pages/NotFoundPage').then(m => ({ default: m.NotFoundPage })));
const UserProfilePage = React.lazy(() => import('./pages/UserProfilePage').then(m => ({ default: m.UserProfilePage })));

/** An empty belt that rolls only while a page is on its way */
function LoadingFallback() {
  return <div className="arriving" role="status"><span className="sr-only">Loading</span><i /></div>;
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // The sample data needs no network
      networkMode: 'always',
      retry: 2,
      staleTime: 5000,
    },
  },
});

function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { resolvedTheme } = useThemeStore();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', resolvedTheme === 'dark');
  }, [resolvedTheme]);

  return <>{children}</>;
}

/** Sits inside the keyed page wrapper, so it runs once for every page, after the previous one has faded out */
function ScrollToTop() {
  useLayoutEffect(() => { window.scrollTo(0, 0); }, []);
  return null;
}

export function AnimatedRoutes() {
  const location = useLocation();
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={location.pathname}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.15, ease: [0.2, 0, 0, 1] }}
      >
        <ScrollToTop />
        <PageErrorBoundary>
          <Suspense fallback={<LoadingFallback />}>
            <Routes location={location}>
              <Route path="/" element={<ScannerPage />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/pipelines" element={<PipelinesPage />} />
              <Route path="/metrics" element={<MetricsPage />} />
              <Route path="/search" element={<SearchAnalyticsPage />} />
              <Route path="/users" element={<UsersPage />} />
              <Route path="/users/:userId" element={<UserProfilePage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </PageErrorBoundary>
      </motion.div>
    </AnimatePresence>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <BrowserRouter>
          <AnimatedRoutes />
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
