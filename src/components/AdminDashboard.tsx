import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Download,
  GitCompare,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, downloadProtectedCsv } from '../lib/api';
import type {
  AuditLogRecord,
  ClaimRecord,
  ItemRecord,
  ItemStatus,
  MatchingSettings,
  User,
} from '../types';
import { MatchesView } from './MatchesView';

type AdminTab =
  | 'overview'
  | 'approvals'
  | 'users'
  | 'items'
  | 'claims'
  | 'matches'
  | 'evaluation'
  | 'audit'
  | 'settings';

type EvalVariationType =
  | 'original'
  | 'lighting'
  | 'angle'
  | 'distance'
  | 'compression'
  | 'incomplete_desc'
  | 'similar_distractor'
  | 'unrelated';

const VARIATION_LABELS: Record<EvalVariationType, string> = {
  original: 'Baseline Reference',
  lighting: 'Lighting Change',
  angle: 'Viewing Angle',
  distance: 'Distance Change',
  compression: 'Compression',
  incomplete_desc: 'Incomplete Desc',
  similar_distractor: 'Similar Distractor',
  unrelated: 'Unrelated Item',
};

const LIMITATION_LABELS: Record<string, string> = {
  visually_similar_distractor: 'Similar distractor',
  lighting_angle_drop: 'Angle/lighting drop',
  incomplete_description: 'Incomplete description',
  below_threshold_relevant: 'Low score / rank > 3',
};

interface EvalPairRow {
  id: number;
  queryGroup: string;
  rank: number;
  label: string;
  variationType: EvalVariationType;
  notes: string;
  lostItemName: string;
  foundItemName: string;
  lostImageUrl: string;
  foundImageUrl: string;
  isRelevant: boolean;
  hammingDistance: number;
  imageSimilarity: number;
  metadataScore: number;
  overallScore: number;
  similarityLabel: string;
  limitationFlags: string[];
}

interface EvalSummaryResponse {
  totalPairs: number;
  totalQueries: number;
  relevantPairs: number;
  nonRelevantPairs: number;
  eligibleQueriesForK3: number;
  eligibleQueriesForK5: number;
  meanPrecisionAt3: number | null;
  meanPrecisionAt5: number | null;
  top3HitRate: number;
  meanFirstRelevantRank: number | null;
  variationBreakdown: Record<string, number>;
  limitations: {
    visuallySimilarFalsePositives: Array<{
      id: number;
      queryGroup: string;
      label: string;
      foundItemName: string;
      rank: number;
      overallScore: number;
      imageSimilarity: number;
      metadataScore: number;
    }>;
    lightingAngleDrops: Array<{
      id: number;
      queryGroup: string;
      label: string;
      foundItemName: string;
      variationType: EvalVariationType;
      hammingDistance: number;
      imageSimilarity: number;
      rank: number;
    }>;
    incompleteDescriptionCases: Array<{
      id: number;
      queryGroup: string;
      label: string;
      foundItemName: string;
      metadataScore: number;
      overallScore: number;
      rank: number;
    }>;
    lowScoringRelevant: Array<{
      id: number;
      queryGroup: string;
      label: string;
      foundItemName: string;
      overallScore: number;
      rank: number;
    }>;
  };
  queries: Array<{
    queryGroup: string;
    totalCandidates: number;
    relevantCount: number;
    hasEnoughForK3: boolean;
    hasEnoughForK5: boolean;
    precisionAt3: number | null;
    precisionAt5: number | null;
    top3RelevantCount: number;
    top5RelevantCount: number;
    firstRelevantRank: number | null;
    pairs: EvalPairRow[];
  }>;
  rankedPairs: EvalPairRow[];
  activeConfig: MatchingSettings;
  savedConfig?: MatchingSettings;
  history: Array<{
    id: number;
    run_label: string;
    image_weight: number;
    metadata_weight: number;
    precision_at_3: number;
    precision_at_5: number;
    dataset_size: number;
    created_at: string;
  }>;
}

interface AdminDashboardProps {
  user: User;
  darkMode: boolean;
  onToggleDark: () => void;
  onLogout: () => void;
  onOpenClaim: (foundItem: ItemRecord, lostItem?: ItemRecord | null) => void;
  onNotify: (msg: string) => void;
}

export function AdminDashboard({
  user,
  darkMode,
  onToggleDark,
  onLogout,
  onOpenClaim,
  onNotify,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [overview, setOverview] = useState<{
    stats: {
      totalUsers: number;
      pendingUsers: number;
      totalLost: number;
      totalFound: number;
      pendingClaims: number;
      approvedClaims: number;
      recoveredItems: number;
    };
    recentAudits: AuditLogRecord[];
  } | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [items, setItems] = useState<ItemRecord[]>([]);
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [audits, setAudits] = useState<AuditLogRecord[]>([]);
  const [evaluation, setEvaluation] = useState<EvalSummaryResponse | null>(null);
  const [evalSimImgWeight, setEvalSimImgWeight] = useState<number>(70);
  const [evalViewMode, setEvalViewMode] = useState<'cards' | 'table'>('cards');
  const [evalShowAddForm, setEvalShowAddForm] = useState(false);
  const [evalNewCase, setEvalNewCase] = useState<{
    queryGroup: string;
    label: string;
    lostItemId: string;
    foundItemId: string;
    variationType: EvalVariationType;
    isRelevant: boolean;
    notes: string;
  }>({
    queryGroup: 'Q1 · Water Bottle',
    label: '',
    lostItemId: '',
    foundItemId: '',
    variationType: 'original',
    isRelevant: true,
    notes: '',
  });
  const [settings, setSettings] = useState<MatchingSettings>({
    imageWeight: 0.7,
    metadataWeight: 0.3,
    minScoreThreshold: 45,
  });
  const [claimRemarks, setClaimRemarks] = useState<Record<number, string>>({});

  const loadEvaluationPreview = useCallback(
    async (imgPct?: number) => {
      const qs =
        imgPct !== undefined
          ? `?imageWeight=${(imgPct / 100).toFixed(2)}&metadataWeight=${((100 - imgPct) / 100).toFixed(2)}`
          : '';
      const res = await apiRequest<EvalSummaryResponse>(`/api/admin/evaluation${qs}`);
      setEvaluation(res);
      if (imgPct === undefined) {
        setEvalSimImgWeight(Math.round(res.activeConfig.imageWeight * 100));
      }
    },
    []
  );

  const loadTabData = useCallback(async () => {
    try {
      const ov = await apiRequest<NonNullable<typeof overview>>('/api/admin/overview');
      setOverview(ov);

      if (tab === 'approvals' || tab === 'users') {
        const res = await apiRequest<{ users: User[] }>('/api/admin/users');
        setUsers(res.users);
      } else if (tab === 'items') {
        const res = await apiRequest<{ items: ItemRecord[] }>('/api/items?limit=24&page=1');
        setItems(res.items);
      } else if (tab === 'claims') {
        const res = await apiRequest<{ claims: ClaimRecord[] }>('/api/admin/claims');
        setClaims(res.claims);
      } else if (tab === 'audit') {
        const res = await apiRequest<{ logs: AuditLogRecord[] }>('/api/admin/audit-logs');
        setAudits(res.logs);
      } else if (tab === 'evaluation') {
        const [itemRes] = await Promise.all([
          apiRequest<{ items: ItemRecord[] }>('/api/items?limit=50&page=1'),
          loadEvaluationPreview(),
        ]);
        setItems(itemRes.items);
      } else if (tab === 'settings') {
        const res = await apiRequest<MatchingSettings>('/api/admin/settings');
        setSettings(res);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load admin data.');
    }
  }, [tab, onNotify, loadEvaluationPreview]);

  useEffect(() => {
    loadTabData();
  }, [loadTabData]);

  async function updateUserStatus(targetId: number, status: 'approved' | 'rejected' | 'deactivated') {
    await apiRequest(`/api/admin/users/${targetId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    onNotify(`Account updated to ${status}.`);
    loadTabData();
  }

  async function decideClaim(claimId: number, decision: 'Approved' | 'Rejected') {
    const remarks = claimRemarks[claimId] ?? '';
    await apiRequest(`/api/admin/claims/${claimId}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, remarks }),
    });
    onNotify(`Claim ${decision.toLowerCase()}.`);
    loadTabData();
  }

  async function updateItemStatus(itemId: number, status: ItemStatus) {
    await apiRequest(`/api/admin/items/${itemId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status, remarks: `Status set to ${status} by administrator` }),
    });
    onNotify(`Item status updated to ${status}.`);
    loadTabData();
  }

  async function handleRunEval() {
    const imgW = evalSimImgWeight / 100;
    const metaW = (100 - evalSimImgWeight) / 100;
    const label = `Snapshot ${evalSimImgWeight}/${100 - evalSimImgWeight}`;
    await apiRequest('/api/admin/evaluation/run', {
      method: 'POST',
      body: JSON.stringify({ runLabel: label, imageWeight: imgW, metadataWeight: metaW }),
    });
    onNotify('Precision@K evaluation run recorded.');
    await loadEvaluationPreview(evalSimImgWeight);
  }

  async function handleExportCsv() {
    try {
      const imgW = (evalSimImgWeight / 100).toFixed(2);
      const metaW = ((100 - evalSimImgWeight) / 100).toFixed(2);
      await downloadProtectedCsv(
        `/api/admin/evaluation/export?imageWeight=${imgW}&metadataWeight=${metaW}`,
        'findit-evaluation-results.csv'
      );
      onNotify('Evaluation CSV report exported.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'CSV export failed.');
    }
  }

  async function handleSimWeightChange(pct: number) {
    setEvalSimImgWeight(pct);
    try {
      await loadEvaluationPreview(pct);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to preview weights.');
    }
  }

  async function handleAddEvalCase(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/evaluation/cases', {
        method: 'POST',
        body: JSON.stringify({
          queryGroup: evalNewCase.queryGroup,
          label: evalNewCase.label,
          lostItemId: Number(evalNewCase.lostItemId),
          foundItemId: Number(evalNewCase.foundItemId),
          variationType: evalNewCase.variationType,
          isRelevant: evalNewCase.isRelevant,
          notes: evalNewCase.notes,
        }),
      });
      setEvalNewCase((prev) => ({ ...prev, label: '', notes: '' }));
      setEvalShowAddForm(false);
      onNotify('Labelled evaluation test case added.');
      await loadEvaluationPreview(evalSimImgWeight);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to add test case.');
    }
  }

  async function handleDeleteEvalCase(caseId: number) {
    try {
      await apiRequest(`/api/admin/evaluation/cases/${caseId}`, { method: 'DELETE' });
      onNotify('Evaluation test case removed.');
      await loadEvaluationPreview(evalSimImgWeight);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to remove test case.');
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    const updated = await apiRequest<MatchingSettings>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    setSettings(updated);
    onNotify('Matching weights and threshold saved.');
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'approvals', label: 'Account Approvals', icon: UserCheck },
    { id: 'users', label: 'User Management', icon: Users },
    { id: 'items', label: 'Item Reports', icon: Package },
    { id: 'claims', label: 'Claims Management', icon: ShieldCheck },
    { id: 'matches', label: 'Match Management', icon: GitCompare },
    { id: 'evaluation', label: 'Evaluation Dashboard', icon: BarChart3 },
    { id: 'audit', label: 'Audit Logs', icon: Activity },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const chartData =
    evaluation?.queries.map((q) => ({
      query: q.hasEnoughForK3 ? q.queryGroup : `${q.queryGroup} (<3)`,
      'Precision@3': q.precisionAt3 !== null ? Math.round(q.precisionAt3 * 1000) / 10 : null,
      'Precision@5': q.precisionAt5 !== null ? Math.round(q.precisionAt5 * 1000) / 10 : null,
    })) ?? [];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-indigo-50/40 to-teal-50/30 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900 text-slate-800 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-gradient-to-b from-[#172554] to-[#0f172a] text-slate-100 sticky top-0 h-screen">
        <div className="h-16 px-6 flex items-center justify-between border-b border-white/10">
          <span className="font-display text-xl font-bold text-white">FindIt Admin</span>
          <button
            type="button"
            onClick={onToggleDark}
            aria-label="Toggle dark mode"
            className="p-1.5 rounded-lg text-indigo-200 hover:bg-white/10 cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Administrator navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active ? 'bg-[#4F46E5] text-white' : 'text-indigo-100/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'approvals' && (overview?.stats.pendingUsers ?? 0) > 0 && (
                  <span className="font-mono text-xs tabular-nums text-[#14B8A6]">
                    {overview?.stats.pendingUsers}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10">
          <p className="text-sm font-semibold text-white truncate">{user.full_name}</p>
          <p className="text-xs text-indigo-200/80 truncate">{user.email}</p>
          <button
            type="button"
            onClick={onLogout}
            className="mt-3 w-full inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-red-200 hover:bg-white/10 cursor-pointer"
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
          <aside className="relative w-64 max-w-[80vw] bg-[#172554] text-white h-full flex flex-col p-4 z-10">
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <span className="font-display text-lg font-bold">FindIt Admin</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close admin menu">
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
                      tab === item.id ? 'bg-[#4F46E5] text-white' : 'text-indigo-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-8 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open admin menu"
              className="lg:hidden p-2 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm text-slate-500 dark:text-slate-400 truncate">
              Administration / <span className="font-semibold text-[#172554] dark:text-white">{navItems.find((n) => n.id === tab)?.label}</span>
            </span>
          </div>
          {tab !== 'evaluation' && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Evaluation CSV
            </button>
          )}
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto space-y-6">
          {tab === 'overview' && overview && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#172554] dark:text-white">
                  Administration Overview
                </h1>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  University of Vavuniya · Live SQLite metrics across users, reports, claims, and perceptual matching.
                </p>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Registered Users', value: overview.stats.totalUsers, color: 'text-[#172554] dark:text-white', bg: 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800' },
                  { label: 'Pending Approvals', value: overview.stats.pendingUsers, color: 'text-[#d97706] dark:text-amber-300', bg: 'bg-amber-50/85 dark:bg-amber-950/30 border-amber-200/70 dark:border-amber-900/60' },
                  { label: 'Pending Claims', value: overview.stats.pendingClaims, color: 'text-[#4F46E5] dark:text-indigo-300', bg: 'bg-indigo-50/85 dark:bg-indigo-950/35 border-indigo-200/70 dark:border-indigo-900/60' },
                  { label: 'Recovered Items', value: overview.stats.recoveredItems, color: 'text-[#16A34A] dark:text-emerald-300', bg: 'bg-emerald-50/85 dark:bg-emerald-950/30 border-emerald-200/70 dark:border-emerald-900/60' },
                  { label: 'Total Lost Reports', value: overview.stats.totalLost, color: 'text-[#dc2626] dark:text-red-300', bg: 'bg-red-50/75 dark:bg-red-950/25 border-red-200/70 dark:border-red-900/60' },
                  { label: 'Total Found Reports', value: overview.stats.totalFound, color: 'text-[#0d9488] dark:text-teal-300', bg: 'bg-teal-50/85 dark:bg-teal-950/30 border-teal-200/70 dark:border-teal-900/60' },
                  { label: 'Approved Claims', value: overview.stats.approvedClaims, color: 'text-[#16A34A] dark:text-emerald-300', bg: 'bg-emerald-50/60 dark:bg-emerald-950/25 border-emerald-200/60 dark:border-emerald-900/50' },
                ].map((stat) => (
                  <div key={stat.label} className={`border rounded-xl p-5 ${stat.bg}`}>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{stat.label}</p>
                    <p className={`mt-2 font-display text-3xl font-bold tabular-nums ${stat.color}`}>{stat.value}</p>
                  </div>
                ))}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
                <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white mb-4">
                  Recent Audit Activity
                </h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {overview.recentAudits.map((log) => (
                    <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                      <div>
                        <span className="font-medium text-[#172554] dark:text-white">{log.user_label}</span>
                        <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
                        <span className="font-mono text-xs text-[#4F46E5] dark:text-indigo-400">{log.action}</span>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{log.description}</p>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-slate-400 shrink-0">{log.created_at}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {(tab === 'approvals' || tab === 'users') && (
            <div className="space-y-4">
              <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
                {tab === 'approvals' ? 'Pending Account Approvals' : 'User Management'}
              </h1>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Member</th>
                      <th className="py-3 px-4 font-semibold">ID / Role</th>
                      <th className="py-3 px-4 font-semibold">Department</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {users
                      .filter((u) => (tab === 'approvals' ? u.account_status === 'pending' : true))
                      .map((u) => (
                        <tr key={u.id}>
                          <td className="py-3 px-4">
                            <p className="font-medium text-[#172554] dark:text-white">{u.full_name}</p>
                            <p className="text-xs text-slate-500">{u.email}</p>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <span className="font-mono">{u.reg_number}</span> · {u.role}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-500">{u.department}</td>
                          <td className="py-3 px-4 text-xs font-semibold capitalize">{u.account_status}</td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            {u.role !== 'Administrator' && (
                              <>
                                {u.account_status !== 'approved' && (
                                  <button
                                    type="button"
                                    onClick={() => updateUserStatus(u.id, 'approved')}
                                    className="text-xs font-semibold text-[#16A34A] hover:underline cursor-pointer"
                                  >
                                    Approve
                                  </button>
                                )}
                                {u.account_status === 'pending' && (
                                  <button
                                    type="button"
                                    onClick={() => updateUserStatus(u.id, 'rejected')}
                                    className="text-xs font-semibold text-[#EF4444] hover:underline cursor-pointer"
                                  >
                                    Reject
                                  </button>
                                )}
                                {u.account_status === 'approved' && (
                                  <button
                                    type="button"
                                    onClick={() => updateUserStatus(u.id, 'deactivated')}
                                    className="text-xs font-semibold text-slate-500 hover:text-[#EF4444] cursor-pointer"
                                  >
                                    Deactivate
                                  </button>
                                )}
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    {tab === 'approvals' && users.filter((u) => u.account_status === 'pending').length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-sm text-slate-500">
                          No registrations are currently awaiting approval.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'items' && (
            <div className="space-y-4">
              <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
                Item Reports &amp; Status Management
              </h1>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Ref. ID</th>
                      <th className="py-3 px-4 font-semibold">Item</th>
                      <th className="py-3 px-4 font-semibold">Type</th>
                      <th className="py-3 px-4 font-semibold">Location</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {items.map((it) => (
                      <tr key={it.id}>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums">{it.reference_id}</td>
                        <td className="py-3 px-4 font-medium">{it.name}</td>
                        <td className="py-3 px-4 text-xs capitalize">{it.type}</td>
                        <td className="py-3 px-4 text-xs text-slate-500">{it.location}</td>
                        <td className="py-3 px-4">
                          <select
                            aria-label={`Status for ${it.reference_id}`}
                            value={it.status}
                            onChange={(e) => updateItemStatus(it.id, e.target.value as ItemStatus)}
                            className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                          >
                            <option value="Open">Open</option>
                            <option value="Claim Pending">Claim Pending</option>
                            <option value="Verified">Verified</option>
                            <option value="Returned">Returned</option>
                            <option value="Rejected">Rejected</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'claims' && (
            <div className="space-y-4">
              <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
                Ownership Claims Management
              </h1>
              <div className="space-y-4">
                {claims.length === 0 ? (
                  <p className="text-sm text-slate-500">No ownership claims recorded.</p>
                ) : (
                  claims.map((c) => (
                    <div
                      key={c.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-mono text-xs text-slate-500 tabular-nums">
                            {c.reference_id} · Found: {c.found_reference_id}
                            {c.lost_reference_id ? ` · Lost: ${c.lost_reference_id}` : ''}
                          </p>
                          <h2 className="font-display font-semibold text-[#172554] dark:text-white mt-0.5">
                            {c.found_item_name} — claimed by {c.claimant_name} ({c.claimant_reg})
                          </h2>
                        </div>
                        <span className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400">
                          {c.status} · {c.verification_passed_count}/{c.verification_total_count} verified
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Claimant note: {c.notes || 'None provided.'}
                      </p>
                      {c.status !== 'Approved' && c.status !== 'Rejected' ? (
                        <div className="flex flex-col sm:flex-row gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <input
                            type="text"
                            placeholder="Administrator handover remarks..."
                            value={claimRemarks[c.id] ?? ''}
                            onChange={(e) => setClaimRemarks((prev) => ({ ...prev, [c.id]: e.target.value }))}
                            className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => decideClaim(c.id, 'Approved')}
                              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#16A34A] text-white cursor-pointer"
                            >
                              Approve Handover
                            </button>
                            <button
                              type="button"
                              onClick={() => decideClaim(c.id, 'Rejected')}
                              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#EF4444] text-white cursor-pointer"
                            >
                              Reject Claim
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 pt-1">
                          Decision remarks: {c.admin_remarks || 'Recorded'} · Reviewed {c.reviewed_at}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'matches' && <MatchesView scope="all" onClaim={onOpenClaim} />}

          {tab === 'evaluation' && evaluation && (() => {
            const photoLostItems = items.filter((i) => i.type === 'lost' && Boolean(i.image_url) && Boolean(i.phash));
            const photoFoundItems = items.filter((i) => i.type === 'found' && Boolean(i.image_url) && Boolean(i.phash));
            return (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
                      Image-Matching Evaluation Plan
                    </h1>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                      {evaluation.totalPairs} labelled pairs across {evaluation.totalQueries} query groups ({evaluation.relevantPairs} relevant, {evaluation.nonRelevantPairs} distractors/unrelated).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEvalShowAddForm((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/40 text-[#4F46E5] dark:text-indigo-300 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Test Case
                    </button>
                    <button
                      type="button"
                      onClick={handleRunEval}
                      className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white cursor-pointer whitespace-nowrap"
                    >
                      Record Run
                    </button>
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export CSV Report
                    </button>
                  </div>
                </div>

                {/* Add Test Case Panel */}
                {evalShowAddForm && (
                  <form
                    onSubmit={handleAddEvalCase}
                    className="bg-indigo-50/70 dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900 rounded-xl p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
                        Add Labelled Lost/Found Test Pair
                      </h2>
                      <button
                        type="button"
                        onClick={() => setEvalShowAddForm(false)}
                        className="text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                      <label className="space-y-1">
                        <span className="font-medium text-slate-700 dark:text-slate-300">Query Group</span>
                        <input
                          type="text"
                          required
                          value={evalNewCase.queryGroup}
                          onChange={(e) => setEvalNewCase((p) => ({ ...p, queryGroup: e.target.value }))}
                          placeholder="e.g. Q1 · Water Bottle"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-medium text-slate-700 dark:text-slate-300">Test Case Label</span>
                        <input
                          type="text"
                          required
                          value={evalNewCase.label}
                          onChange={(e) => setEvalNewCase((p) => ({ ...p, label: e.target.value }))}
                          placeholder="e.g. Dim indoor lighting"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-medium text-slate-700 dark:text-slate-300">Variation Type</span>
                        <select
                          value={evalNewCase.variationType}
                          onChange={(e) =>
                            setEvalNewCase((p) => ({ ...p, variationType: e.target.value as EvalVariationType }))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        >
                          {Object.entries(VARIATION_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="font-medium text-slate-700 dark:text-slate-300">Lost Item (with photo)</span>
                        <select
                          required
                          value={evalNewCase.lostItemId}
                          onChange={(e) => setEvalNewCase((p) => ({ ...p, lostItemId: e.target.value }))}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        >
                          <option value="">Select lost item...</option>
                          {photoLostItems.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.reference_id} — {it.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="font-medium text-slate-700 dark:text-slate-300">Found Item (with photo)</span>
                        <select
                          required
                          value={evalNewCase.foundItemId}
                          onChange={(e) => setEvalNewCase((p) => ({ ...p, foundItemId: e.target.value }))}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        >
                          <option value="">Select found item...</option>
                          {photoFoundItems.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.reference_id} — {it.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="font-medium text-slate-700 dark:text-slate-300">Ground Truth</span>
                        <select
                          value={evalNewCase.isRelevant ? '1' : '0'}
                          onChange={(e) => setEvalNewCase((p) => ({ ...p, isRelevant: e.target.value === '1' }))}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        >
                          <option value="1">Relevant Match</option>
                          <option value="0">Not Relevant / Distractor</option>
                        </select>
                      </label>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-end gap-3 text-xs">
                      <label className="flex-1 space-y-1">
                        <span className="font-medium text-slate-700 dark:text-slate-300">Notes (optional)</span>
                        <input
                          type="text"
                          value={evalNewCase.notes}
                          onChange={(e) => setEvalNewCase((p) => ({ ...p, notes: e.target.value }))}
                          placeholder="Describe viewing angle, lighting, distance, or expected limitation..."
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                      </label>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg font-semibold bg-[#172554] dark:bg-[#4F46E5] text-white cursor-pointer whitespace-nowrap"
                      >
                        Save Test Pair
                      </button>
                    </div>
                  </form>
                )}

                {/* Methodology & Formula Strip */}
                <div className="rounded-xl bg-gradient-to-r from-[#172554] to-[#0f766e] text-white p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-teal-200">
                      Evaluation Formula
                    </p>
                    <p className="font-mono text-sm sm:text-base font-semibold">
                      Precision@K = (Relevant items among first K results) / K
                    </p>
                    <p className="text-xs text-indigo-100/90">
                      Reported only for query groups with enough candidates (K = 3 requires ≥ 3 results; K = 5 requires ≥ 5 results).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      { label: '70/30 Default', pct: 70 },
                      { label: '100/0 Image Only', pct: 100 },
                      { label: '50/50 Balanced', pct: 50 },
                      { label: '0/100 Metadata', pct: 0 },
                    ].map((preset) => (
                      <button
                        key={preset.pct}
                        type="button"
                        onClick={() => handleSimWeightChange(preset.pct)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                          evalSimImgWeight === preset.pct
                            ? 'bg-[#14B8A6] text-[#0f172a]'
                            : 'bg-white/15 hover:bg-white/25 text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Interactive Weight Slider */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="text-xs">
                    <p className="font-semibold text-[#172554] dark:text-white">
                      Interactive Ranking Simulator (Preview Only)
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">
                      Adjust pHash vs. metadata weights to inspect Precision@K and limitations without changing live settings.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 min-w-[260px]">
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#4F46E5] dark:text-indigo-300 w-16">
                      Img {evalSimImgWeight}%
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={evalSimImgWeight}
                      onChange={(e) => handleSimWeightChange(Number(e.target.value))}
                      className="flex-1 accent-[#4F46E5] cursor-pointer"
                      aria-label="Simulated image weight percentage"
                    />
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#0d9488] dark:text-teal-300 w-20 text-right">
                      Meta {100 - evalSimImgWeight}%
                    </span>
                  </div>
                </div>

                {/* KPI Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                  <div className="bg-indigo-50/85 dark:bg-indigo-950/35 border border-indigo-200/70 dark:border-indigo-900/60 rounded-xl p-5">
                    <p className="text-xs text-indigo-900/80 dark:text-indigo-200">Mean Precision@3</p>
                    <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#4F46E5] dark:text-indigo-300">
                      {evaluation.meanPrecisionAt3 !== null
                        ? `${(evaluation.meanPrecisionAt3 * 100).toFixed(1)}%`
                        : 'N/A'}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                      {evaluation.eligibleQueriesForK3} of {evaluation.totalQueries} queries (≥ 3)
                    </p>
                  </div>
                  <div className="bg-teal-50/85 dark:bg-teal-950/35 border border-teal-200/70 dark:border-teal-900/60 rounded-xl p-5">
                    <p className="text-xs text-teal-900/80 dark:text-teal-200">Mean Precision@5</p>
                    <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#0d9488] dark:text-teal-300">
                      {evaluation.meanPrecisionAt5 !== null
                        ? `${(evaluation.meanPrecisionAt5 * 100).toFixed(1)}%`
                        : 'N/A'}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                      {evaluation.eligibleQueriesForK5} of {evaluation.totalQueries} queries (≥ 5)
                    </p>
                  </div>
                  <div className="bg-emerald-50/85 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/60 rounded-xl p-5">
                    <p className="text-xs text-emerald-900/80 dark:text-emerald-200">Top-3 Hit Rate</p>
                    <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#16A34A] dark:text-emerald-300">
                      {(evaluation.top3HitRate * 100).toFixed(0)}%
                    </p>
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                      Relevant match in top 3
                    </p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                    <p className="text-xs text-slate-600 dark:text-slate-400">Avg. 1st Relevant Rank</p>
                    <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#172554] dark:text-white">
                      {evaluation.meanFirstRelevantRank !== null ? `#${evaluation.meanFirstRelevantRank.toFixed(1)}` : '—'}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">Lower is better (#1 best)</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                    <p className="text-xs text-slate-600 dark:text-slate-400">Dataset Size</p>
                    <p className="mt-2 font-display text-3xl font-bold tabular-nums text-[#172554] dark:text-white">
                      {evaluation.totalPairs}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {evaluation.relevantPairs} rel · {evaluation.nonRelevantPairs} non-rel
                    </p>
                  </div>
                </div>

                {/* Chart + Query Eligibility Summary */}
                <div className="grid lg:grid-cols-5 gap-6">
                  <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
                    <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white mb-4">
                      Precision@3 vs Precision@5 by Query Group (%)
                    </h2>
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" opacity={0.5} />
                          <XAxis dataKey="query" tick={{ fontSize: 11 }} />
                          <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                          <Tooltip
                            formatter={(val) => (val === null || val === undefined ? 'N/A (<K)' : `${val}%`)}
                          />
                          <Legend />
                          <Bar dataKey="Precision@3" fill="#4F46E5" radius={[6, 6, 0, 0]} />
                          <Bar dataKey="Precision@5" fill="#14B8A6" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                    <div>
                      <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white">
                        Dataset Coverage &amp; K Eligibility
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Variations included across {evaluation.totalPairs} labelled pairs.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {Object.entries(evaluation.variationBreakdown).map(([key, count]) => (
                        <div
                          key={key}
                          className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60"
                        >
                          <span className="text-slate-700 dark:text-slate-300 truncate">
                            {VARIATION_LABELS[key as EvalVariationType] ?? key}
                          </span>
                          <span className="font-mono font-semibold tabular-nums text-[#172554] dark:text-white">
                            {count}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
                      <table className="w-full text-[11px] text-left">
                        <thead className="text-slate-500">
                          <tr>
                            <th className="pb-1.5 font-semibold">Query</th>
                            <th className="pb-1.5 font-semibold text-right">N</th>
                            <th className="pb-1.5 font-semibold text-right">1st Rel</th>
                            <th className="pb-1.5 font-semibold text-right">P@3</th>
                            <th className="pb-1.5 font-semibold text-right">P@5</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums font-mono">
                          {evaluation.queries.map((q) => (
                            <tr key={q.queryGroup}>
                              <td className="py-1.5 font-sans text-slate-700 dark:text-slate-200 pr-2 truncate max-w-[130px]">
                                {q.queryGroup}
                              </td>
                              <td className="py-1.5 text-right">{q.totalCandidates}</td>
                              <td className="py-1.5 text-right">
                                {q.firstRelevantRank !== null ? `#${q.firstRelevantRank}` : '—'}
                              </td>
                              <td className="py-1.5 text-right text-[#4F46E5] dark:text-indigo-300">
                                {q.precisionAt3 !== null ? `${(q.precisionAt3 * 100).toFixed(0)}%` : 'N/A'}
                              </td>
                              <td className="py-1.5 text-right text-[#0d9488] dark:text-teal-300">
                                {q.precisionAt5 !== null ? `${(q.precisionAt5 * 100).toFixed(0)}%` : 'N/A'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* Identified Limitations Panel */}
                <div className="bg-amber-50/75 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/60 rounded-xl p-5 space-y-4">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white">
                        Identified Matching Limitations (Computed From Current Run)
                      </h2>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                        Highlights edge cases affecting pHash + metadata accuracy to document in your project report.
                      </p>
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div className="rounded-lg bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 p-4">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">
                        Visually Similar Distractors
                      </p>
                      <p className="mt-1 font-display text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
                        {evaluation.limitations.visuallySimilarFalsePositives.length}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {evaluation.limitations.visuallySimilarFalsePositives.length > 0
                          ? `Top example: ${evaluation.limitations.visuallySimilarFalsePositives[0].foundItemName} (${evaluation.limitations.visuallySimilarFalsePositives[0].overallScore.toFixed(1)}%)`
                          : 'No distractors exceeded threshold in this run.'}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 p-4">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">
                        Lighting / Angle / Distance
                      </p>
                      <p className="mt-1 font-display text-2xl font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                        {evaluation.limitations.lightingAngleDrops.length}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {evaluation.limitations.lightingAngleDrops.length > 0
                          ? `Worst drop: ${evaluation.limitations.lightingAngleDrops[0].label} (Img ${evaluation.limitations.lightingAngleDrops[0].imageSimilarity.toFixed(1)}%)`
                          : 'All transformed variants scored ≥ 82% visually.'}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 p-4">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">
                        Incomplete Descriptions
                      </p>
                      <p className="mt-1 font-display text-2xl font-bold tabular-nums text-teal-600 dark:text-teal-400">
                        {evaluation.limitations.incompleteDescriptionCases.length}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {evaluation.limitations.incompleteDescriptionCases.length > 0
                          ? `e.g. ${evaluation.limitations.incompleteDescriptionCases[0].foundItemName} (Meta ${evaluation.limitations.incompleteDescriptionCases[0].metadataScore.toFixed(1)}%)`
                          : 'All relevant items contain complete descriptions.'}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 p-4">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">
                        Low Score / Ranked &gt; 3
                      </p>
                      <p className="mt-1 font-display text-2xl font-bold tabular-nums text-red-600 dark:text-red-400">
                        {evaluation.limitations.lowScoringRelevant.length}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {evaluation.limitations.lowScoringRelevant.length > 0
                          ? `e.g. ${evaluation.limitations.lowScoringRelevant[0].label} (#${evaluation.limitations.lowScoringRelevant[0].rank}, ${evaluation.limitations.lowScoringRelevant[0].overallScore.toFixed(1)}%)`
                          : 'Every relevant match ranked inside Top 3.'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* View Mode Toggle for Test Cases */}
                <div className="flex items-center justify-between gap-4">
                  <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white">
                    Ranked Test Cases by Query Group
                  </h2>
                  <div className="inline-flex rounded-lg bg-indigo-100/80 dark:bg-slate-800 p-1 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setEvalViewMode('cards')}
                      className={`px-3 py-1 rounded-md cursor-pointer ${
                        evalViewMode === 'cards'
                          ? 'bg-white dark:bg-slate-900 text-[#172554] dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Image Pairs
                    </button>
                    <button
                      type="button"
                      onClick={() => setEvalViewMode('table')}
                      className={`px-3 py-1 rounded-md cursor-pointer ${
                        evalViewMode === 'table'
                          ? 'bg-white dark:bg-slate-900 text-[#172554] dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Report Table
                    </button>
                  </div>
                </div>

                {evalViewMode === 'cards' ? (
                  <div className="space-y-5">
                    {evaluation.queries.map((q) => (
                      <div
                        key={q.queryGroup}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                      >
                        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="font-display text-sm font-bold text-[#172554] dark:text-white">
                              {q.queryGroup}
                            </h3>
                            <p className="text-[11px] text-slate-500">
                              {q.totalCandidates} candidates · {q.relevantCount} ground-truth relevant
                              {q.firstRelevantRank !== null ? ` · First relevant at #${q.firstRelevantRank}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                            <span className="text-[#4F46E5] dark:text-indigo-300 font-semibold">
                              P@3: {q.precisionAt3 !== null ? `${(q.precisionAt3 * 100).toFixed(1)}% (${q.top3RelevantCount}/3)` : 'N/A (<3)'}
                            </span>
                            <span className="text-[#0d9488] dark:text-teal-300 font-semibold">
                              P@5: {q.precisionAt5 !== null ? `${(q.precisionAt5 * 100).toFixed(1)}% (${q.top5RelevantCount}/5)` : 'N/A (<5)'}
                            </span>
                          </div>
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                          {q.pairs.map((r) => (
                            <div
                              key={r.id}
                              className="p-4 flex flex-col md:flex-row md:items-center gap-4 hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                            >
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="w-7 text-center font-mono text-xs font-bold tabular-nums text-slate-500">
                                  #{r.rank}
                                </span>
                                <img
                                  src={r.lostImageUrl}
                                  alt={r.lostItemName}
                                  className="w-14 h-14 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                                />
                                <img
                                  src={r.foundImageUrl}
                                  alt={r.foundItemName}
                                  className="w-14 h-14 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                                />
                              </div>
                              <div className="flex-1 min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                                  <span className="font-semibold text-[#172554] dark:text-white">
                                    {r.foundItemName}
                                  </span>
                                  <span className="text-slate-400">·</span>
                                  <span className="text-slate-600 dark:text-slate-300">{r.label}</span>
                                  <span className="text-slate-400">·</span>
                                  <span
                                    className={`font-semibold ${
                                      r.isRelevant ? 'text-[#16A34A] dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    {r.isRelevant ? 'Relevant' : 'Not Relevant'}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  Variation: <strong className="font-medium text-slate-700 dark:text-slate-300">{VARIATION_LABELS[r.variationType]}</strong>
                                  {r.notes ? ` — ${r.notes}` : ''}
                                </p>
                                {r.limitationFlags.length > 0 && (
                                  <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                    Limitation flag: {r.limitationFlags.map((f) => LIMITATION_LABELS[f] ?? f).join(', ')}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-4 shrink-0 text-right font-mono tabular-nums text-xs">
                                <div>
                                  <p className="text-[10px] text-slate-400 font-sans">Hamming</p>
                                  <p className="font-medium">{r.hammingDistance}</p>
                                </div>
                                <div>
                                  <p className="text-[10px] text-slate-400 font-sans">Image</p>
                                  <p className="font-medium">{r.imageSimilarity.toFixed(1)}%</p>
                                </div>
                                <div>
                                  <p className="text-[10px] text-slate-400 font-sans">Meta</p>
                                  <p className="font-medium">{r.metadataScore.toFixed(1)}%</p>
                                </div>
                                <div>
                                  <p className="text-[10px] text-slate-400 font-sans">Overall</p>
                                  <p className="font-bold text-[#4F46E5] dark:text-indigo-300">
                                    {r.overallScore.toFixed(1)}%
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteEvalCase(r.id)}
                                  title="Remove test case"
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500">
                        <tr>
                          <th className="py-3 px-4 font-semibold">Query Group</th>
                          <th className="py-3 px-3 font-semibold">Rank</th>
                          <th className="py-3 px-3 font-semibold">Test Case &amp; Variation</th>
                          <th className="py-3 px-3 font-semibold">Ground Truth</th>
                          <th className="py-3 px-3 font-semibold text-right">Hamming</th>
                          <th className="py-3 px-3 font-semibold text-right">Img %</th>
                          <th className="py-3 px-3 font-semibold text-right">Meta %</th>
                          <th className="py-3 px-3 font-semibold text-right">Overall %</th>
                          <th className="py-3 px-4 font-semibold">Limitation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums font-mono">
                        {evaluation.rankedPairs.map((r) => (
                          <tr key={r.id}>
                            <td className="py-2.5 px-4 font-sans whitespace-nowrap">{r.queryGroup}</td>
                            <td className="py-2.5 px-3">#{r.rank}</td>
                            <td className="py-2.5 px-3 font-sans">
                              {r.foundItemName} <span className="text-slate-500">({VARIATION_LABELS[r.variationType]})</span>
                            </td>
                            <td
                              className={`py-2.5 px-3 font-sans font-semibold whitespace-nowrap ${
                                r.isRelevant ? 'text-[#16A34A] dark:text-emerald-400' : 'text-slate-500'
                              }`}
                            >
                              {r.isRelevant ? 'Relevant' : 'Not Relevant'}
                            </td>
                            <td className="py-2.5 px-3 text-right">{r.hammingDistance}</td>
                            <td className="py-2.5 px-3 text-right">{r.imageSimilarity.toFixed(1)}</td>
                            <td className="py-2.5 px-3 text-right">{r.metadataScore.toFixed(1)}</td>
                            <td className="py-2.5 px-3 text-right font-semibold text-[#4F46E5] dark:text-indigo-400">
                              {r.overallScore.toFixed(1)}
                            </td>
                            <td className="py-2.5 px-4 font-sans text-[11px] text-amber-700 dark:text-amber-300">
                              {r.limitationFlags.map((f) => LIMITATION_LABELS[f] ?? f).join(', ') || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {evaluation.history.length > 0 && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                    <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                      <h2 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
                        Saved Evaluation Runs
                      </h2>
                    </div>
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500">
                        <tr>
                          <th className="py-2.5 px-4 font-semibold">Run Label</th>
                          <th className="py-2.5 px-4 font-semibold">Weights</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Dataset</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Precision@3</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Precision@5</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Recorded</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums font-mono">
                        {evaluation.history.map((h) => (
                          <tr key={h.id}>
                            <td className="py-2.5 px-4 font-sans font-medium">{h.run_label}</td>
                            <td className="py-2.5 px-4">
                              {Math.round(h.image_weight * 100)}/{Math.round(h.metadata_weight * 100)}
                            </td>
                            <td className="py-2.5 px-4 text-right">{h.dataset_size}</td>
                            <td className="py-2.5 px-4 text-right text-[#4F46E5] dark:text-indigo-400">
                              {(h.precision_at_3 * 100).toFixed(1)}%
                            </td>
                            <td className="py-2.5 px-4 text-right text-[#0d9488] dark:text-teal-400">
                              {(h.precision_at_5 * 100).toFixed(1)}%
                            </td>
                            <td className="py-2.5 px-4 text-right text-slate-500 whitespace-nowrap">{h.created_at}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })()}

          {tab === 'audit' && (
            <div className="space-y-4">
              <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">Audit Logs</h1>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Date &amp; Time</th>
                      <th className="py-3 px-4 font-semibold">User</th>
                      <th className="py-3 px-4 font-semibold">Action</th>
                      <th className="py-3 px-4 font-semibold">Description</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {audits.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">{a.created_at}</td>
                        <td className="py-2.5 px-4 font-medium whitespace-nowrap">{a.user_label}</td>
                        <td className="py-2.5 px-4 font-mono text-[#4F46E5] dark:text-indigo-400 whitespace-nowrap">{a.action}</td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{a.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'settings' && (
            <form onSubmit={handleSaveSettings} className="max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div>
                <h1 className="font-display text-xl font-bold text-[#172554] dark:text-white">
                  Configurable Matching Weights
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                  Default academic configuration uses 70% perceptual image similarity (pHash) and 30% metadata similarity.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" htmlFor="set-img">
                  Image Similarity Weight ({Math.round(settings.imageWeight * 100)}%)
                </label>
                <input
                  id="set-img"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.imageWeight}
                  onChange={(e) => {
                    const iw = Number(e.target.value);
                    setSettings((s) => ({ ...s, imageWeight: iw, metadataWeight: Number((1 - iw).toFixed(2)) }));
                  }}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" htmlFor="set-meta">
                  Metadata Similarity Weight ({Math.round(settings.metadataWeight * 100)}%)
                </label>
                <input
                  id="set-meta"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.metadataWeight}
                  onChange={(e) => {
                    const mw = Number(e.target.value);
                    setSettings((s) => ({ ...s, metadataWeight: mw, imageWeight: Number((1 - mw).toFixed(2)) }));
                  }}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" htmlFor="set-thresh">
                  Minimum Score Threshold (%)
                </label>
                <input
                  id="set-thresh"
                  type="number"
                  min={0}
                  max={100}
                  value={settings.minScoreThreshold}
                  onChange={(e) => setSettings((s) => ({ ...s, minScoreThreshold: Number(e.target.value) }))}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white cursor-pointer"
              >
                Save Settings
              </button>
            </form>
          )}
        </main>
      </div>
    </div>
  );
}
