import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Bell,
  FilePlus,
  FileSearch,
  GitCompare,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Search,
  ShieldCheck,
  Sun,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  UNIVERSITY_DEPARTMENTS,
  type ClaimRecord,
  type ItemRecord,
  type NotificationRecord,
  type User,
} from '../types';
import { BrowseItems } from './BrowseItems';
import { MatchesView } from './MatchesView';
import { ReportForm } from './ReportForm';

type UserTab =
  | 'overview'
  | 'report-lost'
  | 'report-found'
  | 'browse'
  | 'my-reports'
  | 'my-claims'
  | 'matches'
  | 'notifications'
  | 'profile';

interface UserDashboardProps {
  user: User;
  initialTab?: UserTab;
  darkMode: boolean;
  onToggleDark: () => void;
  onLogout: () => void;
  onUserUpdated: (user: User) => void;
  onOpenClaim: (foundItem: ItemRecord, lostItem?: ItemRecord | null) => void;
  onNotify: (msg: string) => void;
}

export function UserDashboard({
  user,
  initialTab = 'overview',
  darkMode,
  onToggleDark,
  onLogout,
  onUserUpdated,
  onOpenClaim,
  onNotify,
}: UserDashboardProps) {
  const [tab, setTab] = useState<UserTab>(initialTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [stats, setStats] = useState({ myLost: 0, myFound: 0, pendingClaims: 0, recovered: 0, unreadNotifications: 0 });
  const [recentItems, setRecentItems] = useState<ItemRecord[]>([]);
  const [myItems, setMyItems] = useState<ItemRecord[]>([]);
  const [myClaims, setMyClaims] = useState<ClaimRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  // Profile state
  const [fullName, setFullName] = useState(user.full_name);
  const [department, setDepartment] = useState(user.department);
  const [contactNumber, setContactNumber] = useState(user.contact_number);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');

  const refreshData = useCallback(async () => {
    try {
      const dash = await apiRequest<{
        stats: typeof stats;
        recentItems: ItemRecord[];
        recentNotifications: NotificationRecord[];
      }>('/api/dashboard/me');
      setStats(dash.stats);
      setRecentItems(dash.recentItems);

      if (tab === 'my-reports') {
        const res = await apiRequest<{ items: ItemRecord[] }>('/api/my/items');
        setMyItems(res.items);
      } else if (tab === 'my-claims') {
        const res = await apiRequest<{ claims: ClaimRecord[] }>('/api/my/claims');
        setMyClaims(res.claims);
      } else if (tab === 'notifications') {
        const res = await apiRequest<{ notifications: NotificationRecord[] }>('/api/notifications');
        setNotifications(res.notifications);
      }
    } catch {
      // Keep current state
    }
  }, [tab]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  async function handleDeleteItem(item: ItemRecord) {
    try {
      await apiRequest(`/api/items/${item.id}`, { method: 'DELETE' });
      onNotify(`Deleted report ${item.reference_id}.`);
      refreshData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete report.');
    }
  }

  async function handleMarkRead(id: number) {
    await apiRequest(`/api/notifications/${id}/read`, { method: 'POST' });
    refreshData();
  }

  async function handleMarkAllRead() {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    refreshData();
  }

  async function handleUpdateProfile(e: FormEvent) {
    e.preventDefault();
    setProfileErr('');
    setProfileMsg('');
    try {
      const res = await apiRequest<{ user: User }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ fullName, department, contactNumber }),
      });
      onUserUpdated(res.user);
      setProfileMsg('Profile updated.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Update failed.');
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setProfileErr('');
    setProfileMsg('');
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      setProfileMsg(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Password change failed.');
    }
  }

  const navItems: Array<{ id: UserTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'report-lost', label: 'Report Lost Item', icon: FilePlus },
    { id: 'report-found', label: 'Report Found Item', icon: FileSearch },
    { id: 'browse', label: 'Browse Items', icon: Search },
    { id: 'my-reports', label: 'My Reports', icon: Package },
    { id: 'my-claims', label: 'My Claims', icon: ShieldCheck },
    { id: 'matches', label: 'Possible Matches', icon: GitCompare },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'profile', label: 'My Profile', icon: UserIcon },
  ];

  const pendingApproval = user.account_status !== 'approved';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-indigo-50/40 to-teal-50/30 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900 text-slate-800 dark:text-slate-100 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-gradient-to-b from-[#eef2ff] to-[#f8fafc] dark:from-slate-900 dark:to-slate-950 border-r border-indigo-100 dark:border-slate-800 sticky top-0 h-screen">
        <div className="h-16 px-6 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <span className="font-display text-xl font-bold text-[#172554] dark:text-white">FindIt</span>
          <button
            type="button"
            onClick={onToggleDark}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Dashboard navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#172554] text-white dark:bg-[#4F46E5]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'notifications' && stats.unreadNotifications > 0 && (
                  <span className={`font-mono text-xs tabular-nums ${active ? 'text-teal-200' : 'text-[#4F46E5] dark:text-indigo-400'}`}>
                    {stats.unreadNotifications}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800">
          <p className="text-sm font-semibold text-[#172554] dark:text-white truncate">{user.full_name}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.role} · {user.reg_number}</p>
          <button
            type="button"
            onClick={onLogout}
            className="mt-3 w-full inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Logout
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-slate-900 h-full flex flex-col p-4 z-10">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <span className="font-display text-lg font-bold text-[#172554] dark:text-white">FindIt</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation menu">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 py-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      tab === item.id ? 'bg-[#172554] text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <button type="button" onClick={onLogout} className="py-2 text-sm text-[#EF4444] font-medium flex items-center gap-2">
              <LogOut className="w-4 h-4" />
              Logout
            </button>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-8 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm text-slate-500 dark:text-slate-400 truncate">
              Portal / <span className="font-semibold text-[#172554] dark:text-white">{navItems.find((n) => n.id === tab)?.label}</span>
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Toggle color theme"
              className="lg:hidden p-2 rounded-lg text-slate-500"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setTab('report-lost')}
              className="hidden sm:inline-flex px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white whitespace-nowrap cursor-pointer"
            >
              Report Lost
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto space-y-6">
          {pendingApproval && tab !== 'profile' && tab !== 'browse' && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-sm text-amber-800 dark:text-amber-200">
              Your account status is <strong>{user.account_status}</strong>. Protected actions (reporting lost/found items, viewing possible matches, and submitting claims) unlock once an administrator approves your registration.
            </div>
          )}

          {tab === 'overview' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#172554] dark:text-white">
                  Welcome back, {user.full_name}
                </h1>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  {user.department} · {user.role} · Account status: <span className="capitalize font-medium">{user.account_status}</span>
                </p>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'My Lost Reports', value: stats.myLost, color: 'text-[#172554] dark:text-white', bg: 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800' },
                  { label: 'My Found Reports', value: stats.myFound, color: 'text-[#4F46E5] dark:text-indigo-300', bg: 'bg-indigo-50/80 dark:bg-indigo-950/35 border-indigo-200/70 dark:border-indigo-900/60' },
                  { label: 'Pending Claims', value: stats.pendingClaims, color: 'text-[#d97706] dark:text-amber-300', bg: 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/70 dark:border-amber-900/60' },
                  { label: 'Recovered Items', value: stats.recovered, color: 'text-[#16A34A] dark:text-emerald-300', bg: 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/70 dark:border-emerald-900/60' },
                ].map((k) => (
                  <div key={k.label} className={`border rounded-xl p-5 ${k.bg}`}>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{k.label}</p>
                    <p className={`mt-2 font-display text-3xl font-bold tabular-nums ${k.color}`}>{k.value}</p>
                  </div>
                ))}
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <button
                  type="button"
                  onClick={() => setTab('report-lost')}
                  className="text-left p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#4F46E5] transition-colors cursor-pointer"
                >
                  <p className="font-display font-semibold text-[#172554] dark:text-white">Report Lost Item</p>
                  <p className="text-xs text-slate-500 mt-1">Include 2+ private verification questions</p>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('report-found')}
                  className="text-left p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#14B8A6] transition-colors cursor-pointer"
                >
                  <p className="font-display font-semibold text-[#172554] dark:text-white">Report Found Item</p>
                  <p className="text-xs text-slate-500 mt-1">Upload mandatory photo for pHash matching</p>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('matches')}
                  className="text-left p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#4F46E5] transition-colors cursor-pointer"
                >
                  <p className="font-display font-semibold text-[#172554] dark:text-white">Check Possible Matches</p>
                  <p className="text-xs text-slate-500 mt-1">Review ranked side-by-side comparisons</p>
                </button>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
                <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white mb-4">
                  Recent Reports
                </h2>
                {recentItems.length === 0 ? (
                  <p className="text-sm text-slate-500">You have not submitted any lost or found reports yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {recentItems.map((it) => (
                      <div key={it.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-[#172554] dark:text-white truncate">{it.name}</p>
                          <p className="text-xs text-slate-500">
                            <span className="font-mono tabular-nums">{it.reference_id}</span> · {it.type} · {it.location}
                          </p>
                        </div>
                        <span className="text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0">{it.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'report-lost' && !pendingApproval && (
            <ReportForm
              type="lost"
              onSubmitted={({ item, matches }) => {
                onNotify(`Lost report ${item.reference_id} created (${matches.length} possible match${matches.length === 1 ? '' : 'es'} suggested).`);
                setTab('matches');
              }}
            />
          )}

          {tab === 'report-found' && !pendingApproval && (
            <ReportForm
              type="found"
              onSubmitted={({ item, matches }) => {
                onNotify(`Found report ${item.reference_id} saved with pHash (${matches.length} possible lost match${matches.length === 1 ? '' : 'es'}).`);
                setTab('my-reports');
              }}
            />
          )}

          {tab === 'browse' && (
            <BrowseItems
              user={user}
              embedded
              onOpenClaim={onOpenClaim}
              onRequireLogin={() => {}}
            />
          )}

          {tab === 'my-reports' && (
            <div className="space-y-4">
              <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">My Reports</h1>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Ref. ID</th>
                      <th className="py-3 px-4 font-semibold">Item</th>
                      <th className="py-3 px-4 font-semibold">Type</th>
                      <th className="py-3 px-4 font-semibold">Location</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {myItems.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 px-4 text-center text-slate-500">No reports submitted yet.</td>
                      </tr>
                    ) : (
                      myItems.map((it) => (
                        <tr key={it.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-mono text-xs tabular-nums">{it.reference_id}</td>
                          <td className="py-3 px-4 font-medium text-[#172554] dark:text-white">{it.name}</td>
                          <td className="py-3 px-4 capitalize text-xs">{it.type}</td>
                          <td className="py-3 px-4 text-xs text-slate-500">{it.location}</td>
                          <td className="py-3 px-4 text-xs font-medium">{it.status}</td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(it)}
                              aria-label={`Delete report ${it.reference_id}`}
                              className="inline-flex items-center gap-1 text-xs text-[#EF4444] hover:underline cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'my-claims' && (
            <div className="space-y-4">
              <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">My Claims</h1>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Claim ID</th>
                      <th className="py-3 px-4 font-semibold">Found Item</th>
                      <th className="py-3 px-4 font-semibold">Verification</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold">Admin Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {myClaims.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 px-4 text-center text-slate-500">You have not submitted any ownership claims yet.</td>
                      </tr>
                    ) : (
                      myClaims.map((c) => (
                        <tr key={c.id}>
                          <td className="py-3 px-4 font-mono text-xs tabular-nums">{c.reference_id}</td>
                          <td className="py-3 px-4 font-medium">{c.found_item_name}</td>
                          <td className="py-3 px-4 font-mono text-xs tabular-nums">
                            {c.verification_passed_count}/{c.verification_total_count} matched
                          </td>
                          <td className="py-3 px-4 text-xs font-semibold">{c.status}</td>
                          <td className="py-3 px-4 text-xs text-slate-500">{c.admin_remarks || 'Awaiting review'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'matches' && !pendingApproval && (
            <MatchesView scope="mine" onClaim={onOpenClaim} />
          )}

          {tab === 'notifications' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">Notifications</h1>
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Mark all as read
                </button>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
                {notifications.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">No notifications yet.</p>
                ) : (
                  notifications.map((n) => (
                    <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${n.is_read ? 'opacity-70' : ''}`}>
                      <div>
                        <p className="text-sm font-semibold text-[#172554] dark:text-white">{n.title}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{n.message}</p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-1">{n.created_at}</p>
                      </div>
                      {!n.is_read && (
                        <button
                          type="button"
                          onClick={() => handleMarkRead(n.id)}
                          className="text-xs font-medium text-[#4F46E5] whitespace-nowrap cursor-pointer"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'profile' && (
            <div className="max-w-2xl space-y-6">
              <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">My Profile</h1>
              {profileErr && <div className="p-3 rounded-lg bg-red-50 text-xs text-[#EF4444]">{profileErr}</div>}
              {profileMsg && <div className="p-3 rounded-lg bg-emerald-50 text-xs text-[#16A34A]">{profileMsg}</div>}

              <form onSubmit={handleUpdateProfile} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <h2 className="font-display font-semibold text-base text-[#172554] dark:text-white">Account Information</h2>
                <div>
                  <label className="block text-xs font-medium mb-1">Full Name</label>
                  <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Faculty / Department</label>
                  <select value={department} onChange={(e) => setDepartment(e.target.value)} className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                    {UNIVERSITY_DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Contact Number</label>
                  <input type="tel" required value={contactNumber} onChange={(e) => setContactNumber(e.target.value)} className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                </div>
                <button type="submit" className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#4F46E5] text-white cursor-pointer">
                  Save Profile
                </button>
              </form>

              <form onSubmit={handleChangePassword} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <h2 className="font-display font-semibold text-base text-[#172554] dark:text-white">Change Password</h2>
                <div>
                  <label className="block text-xs font-medium mb-1">Current Password</label>
                  <input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">New Password</label>
                    <input type="password" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Confirm New Password</label>
                    <input type="password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                </div>
                <button type="submit" className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#172554] dark:bg-[#4F46E5] text-white cursor-pointer">
                  Update Password
                </button>
              </form>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
