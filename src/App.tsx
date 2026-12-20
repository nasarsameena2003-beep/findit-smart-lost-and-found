import { useCallback, useEffect, useState } from 'react';
import { apiRequest, setAuthToken } from './lib/api';
import type { ItemRecord, PublicStats, User } from './types';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthView } from './components/AuthView';
import { BrowseItems } from './components/BrowseItems';
import { ClaimModal } from './components/ClaimModal';
import { LandingPage } from './components/LandingPage';
import { UserDashboard } from './components/UserDashboard';

type AppRoute = 'landing' | 'browse' | 'login' | 'register' | 'dashboard';

export default function App() {
  const [route, setRoute] = useState<AppRoute>('landing');
  const [pendingUserTab, setPendingUserTab] = useState<'overview' | 'report-lost' | 'report-found'>('overview');
  const [user, setUser] = useState<User | null>(null);
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('findit_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [toast, setToast] = useState<string>('');
  const [claimTarget, setClaimTarget] = useState<{ foundItem: ItemRecord; lostItem?: ItemRecord | null } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('findit_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  const loadStats = useCallback(() => {
    apiRequest<PublicStats>('/api/stats/public')
      .then(setStats)
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? '' : curr));
    }, 4500);
  }, []);

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    }
    setAuthToken(null);
    setUser(null);
    setRoute('landing');
    loadStats();
    showToast('You have been signed out.');
  }

  function handleLandingNavigate(target: 'landing' | 'browse' | 'login' | 'register' | 'report-lost' | 'report-found') {
    if (target === 'report-lost' || target === 'report-found') {
      setPendingUserTab(target);
      if (user) {
        setRoute('dashboard');
      } else {
        setRoute('login');
        showToast('Please sign in with an approved university account to submit a report.');
      }
      return;
    }
    setRoute(target);
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100">
      {route === 'landing' && (
        <LandingPage
          stats={stats}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          onNavigate={handleLandingNavigate}
        />
      )}

      {route === 'browse' && (
        <BrowseItems
          user={user}
          onBack={() => setRoute('landing')}
          onRequireLogin={() => setRoute('login')}
          onOpenClaim={(foundItem, lostItem) => setClaimTarget({ foundItem, lostItem })}
        />
      )}

      {(route === 'login' || route === 'register') && (
        <AuthView
          initialMode={route}
          onBack={() => setRoute('landing')}
          onSuccess={(signedInUser) => {
            setUser(signedInUser);
            setRoute('dashboard');
            showToast(`Signed in as ${signedInUser.full_name}.`);
          }}
        />
      )}

      {route === 'dashboard' && user && user.role === 'Administrator' && (
        <AdminDashboard
          user={user}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          onLogout={handleLogout}
          onOpenClaim={(foundItem, lostItem) => setClaimTarget({ foundItem, lostItem })}
          onNotify={showToast}
        />
      )}

      {route === 'dashboard' && user && user.role !== 'Administrator' && (
        <UserDashboard
          user={user}
          initialTab={pendingUserTab}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          onLogout={handleLogout}
          onUserUpdated={setUser}
          onOpenClaim={(foundItem, lostItem) => setClaimTarget({ foundItem, lostItem })}
          onNotify={showToast}
        />
      )}

      {claimTarget && (
        <ClaimModal
          foundItem={claimTarget.foundItem}
          lostItem={claimTarget.lostItem}
          onClose={() => setClaimTarget(null)}
          onSubmitted={(summary) => {
            setClaimTarget(null);
            loadStats();
            showToast(
              `Claim ${summary.reference_id} submitted (${summary.status} · ${summary.verification_passed_count}/${summary.verification_total_count} verified). Awaiting administrator decision.`
            );
          }}
        />
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 max-w-sm bg-[#172554] dark:bg-slate-800 text-white text-sm px-4 py-3 rounded-xl shadow-lg border border-white/10"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
