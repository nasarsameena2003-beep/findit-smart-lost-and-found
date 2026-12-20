import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ITEM_CATEGORIES, type ItemRecord, type MatchPair, type User } from '../types';
import { ItemImage } from './ItemImage';

interface BrowseItemsProps {
  user: User | null;
  embedded?: boolean;
  onBack?: () => void;
  onOpenClaim: (foundItem: ItemRecord, lostItem?: ItemRecord | null) => void;
  onRequireLogin: () => void;
}

interface ItemDetailResponse {
  item: ItemRecord;
  questionPrompts: Array<{ id: number; question_text: string; sort_order: number }>;
  statusHistory: Array<{
    id: number;
    previous_status: string | null;
    new_status: string;
    remarks: string;
    created_at: string;
    changed_by_name: string | null;
  }>;
  possibleMatches: MatchPair[];
}

export function BrowseItems({ user, embedded = false, onBack, onOpenClaim, onRequireLogin }: BrowseItemsProps) {
  const [items, setItems] = useState<ItemRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [typeFilter, setTypeFilter] = useState<'all' | 'lost' | 'found'>('all');
  const [location, setLocation] = useState('');
  const [dateFrom, setDateFrom] = useState('');

  const [selectedDetail, setSelectedDetail] = useState<ItemDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '9');
      if (query.trim()) params.set('q', query.trim());
      if (category !== 'All') params.set('category', category);
      if (typeFilter !== 'all') params.set('type', typeFilter);
      if (location.trim()) params.set('location', location.trim());
      if (dateFrom) params.set('dateFrom', dateFrom);

      const data = await apiRequest<{ items: ItemRecord[]; total: number; totalPages: number }>(
        `/api/items?${params.toString()}`
      );
      setItems(data.items);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load campus items.');
    } finally {
      setLoading(false);
    }
  }, [page, query, category, typeFilter, location, dateFrom]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  async function openDetail(id: number) {
    setDetailLoading(true);
    try {
      const detail = await apiRequest<ItemDetailResponse>(`/api/items/${id}`);
      setSelectedDetail(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load item details.');
    } finally {
      setDetailLoading(false);
    }
  }

  function statusColorClass(status: string): string {
    if (status === 'Returned') return 'text-[#16A34A] dark:text-emerald-400';
    if (status === 'Claim Pending' || status === 'Verified') return 'text-[#F59E0B] dark:text-amber-400';
    if (status === 'Rejected') return 'text-[#EF4444] dark:text-red-400';
    return 'text-[#4F46E5] dark:text-indigo-400';
  }

  return (
    <div className={embedded ? '' : 'min-h-screen bg-gradient-to-b from-indigo-50/70 via-slate-50 to-teal-50/30 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900 text-slate-800 dark:text-slate-100'}>
      {!embedded && (
        <header className="sticky top-0 z-20 bg-[#172554] dark:bg-slate-950/95 text-white border-b border-white/10">
          <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
            <button
              type="button"
              onClick={onBack}
              className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              FindIt
            </button>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={onBack}
                className="text-sm font-medium text-indigo-100 hover:text-white whitespace-nowrap cursor-pointer"
              >
                Back to Home
              </button>
              {!user && (
                <button
                  type="button"
                  onClick={onRequireLogin}
                  className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#14B8A6] hover:bg-teal-400 text-[#0f172a] whitespace-nowrap cursor-pointer"
                >
                  Login
                </button>
              )}
            </div>
          </div>
        </header>
      )}

      <div className={embedded ? 'space-y-6' : 'max-w-7xl mx-auto px-6 py-10 space-y-6'}>
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#172554] dark:text-white">
              Browse Campus Items
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {total} {total === 1 ? 'report' : 'reports'} indexed · Private verification answers are never displayed publicly.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-indigo-100/80 dark:bg-slate-800 self-start">
            {(['all', 'lost', 'found'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTypeFilter(t);
                  setPage(1);
                }}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold capitalize transition-colors whitespace-nowrap cursor-pointer ${
                  typeFilter === t
                    ? 'bg-white dark:bg-slate-900 text-[#172554] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t === 'all' ? 'All Reports' : t}
              </button>
            ))}
          </div>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="relative flex items-center">
            <span className="sr-only">Search by item name</span>
            <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, brand, or ID..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="block">
            <span className="sr-only">Filter by category</span>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            >
              <option value="All">All Categories</option>
              {ITEM_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="sr-only">Filter by location</span>
            <input
              type="text"
              value={location}
              onChange={(e) => {
                setLocation(e.target.value);
                setPage(1);
              }}
              placeholder="Location (e.g. Library, LT-04)"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="block">
            <span className="sr-only">Filter from date</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </label>
        </div>

        {error && (
          <div className="p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-sm text-[#EF4444]">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/3] bg-slate-200 dark:bg-slate-800" />
                <div className="p-5 space-y-3">
                  <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
                  <div className="h-5 bg-slate-200 dark:bg-slate-800 rounded w-3/4" />
                  <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center">
            <SlidersHorizontal className="w-8 h-8 mx-auto text-slate-400 mb-3" />
            <h2 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
              No matching reports found
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Try widening your search query, location, or date filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCategory('All');
                setTypeFilter('all');
                setLocation('');
                setDateFrom('');
                setPage(1);
              }}
              className="mt-4 px-4 py-2 rounded-lg text-sm font-medium bg-[#4F46E5] text-white hover:bg-indigo-700 cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {items.map((item) => (
              <article
                key={item.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col hover:border-[#4F46E5]/50 transition-colors"
              >
                <div className="aspect-[4/3] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <ItemImage src={item.image_url} alt={item.name} />
                </div>
                <div className="p-5 flex-1 flex flex-col">
                  <div className="flex items-center gap-2 text-xs font-medium">
                    <span className={item.type === 'lost' ? 'text-[#EF4444]' : 'text-[#14B8A6] dark:text-teal-400'}>
                      {item.type === 'lost' ? 'Lost Item' : 'Found Item'}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                    <span className={statusColorClass(item.status)}>{item.status}</span>
                    <span className="ml-auto font-mono text-[11px] text-slate-400 tabular-nums">
                      {item.reference_id}
                    </span>
                  </div>
                  <h2 className="mt-2 font-display text-base font-semibold text-[#172554] dark:text-white line-clamp-1">
                    {item.name}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                    {item.category} · {item.colour} · {item.location}
                  </p>
                  <p className="mt-2 text-xs text-slate-400 dark:text-slate-500 tabular-nums">
                    Reported date: {item.event_date}
                  </p>
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openDetail(item.id)}
                      className="text-sm font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      View Details
                    </button>
                    {item.type === 'found' && item.status !== 'Returned' && (
                      <button
                        type="button"
                        onClick={() => (user ? onOpenClaim(item) : onRequireLogin())}
                        className="text-xs font-semibold text-[#172554] dark:text-slate-200 hover:text-[#14B8A6] cursor-pointer"
                      >
                        Claim Item
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Page {page} of {totalPages}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Item Details Modal */}
      {(selectedDetail || detailLoading) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Item details"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6">
            {detailLoading || !selectedDetail ? (
              <div className="py-12 text-center text-sm text-slate-500">Loading report details...</div>
            ) : (
              <div className="space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">{selectedDetail.item.reference_id}</span>
                      <span className="mx-2" aria-hidden="true">·</span>
                      <span>{selectedDetail.item.type === 'lost' ? 'Lost Item' : 'Found Item'}</span>
                      <span className="mx-2" aria-hidden="true">·</span>
                      <span className={statusColorClass(selectedDetail.item.status)}>{selectedDetail.item.status}</span>
                    </p>
                    <h2 className="mt-1 font-display text-2xl font-bold text-[#172554] dark:text-white">
                      {selectedDetail.item.name}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedDetail(null)}
                    aria-label="Close item details"
                    className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="grid md:grid-cols-2 gap-6">
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-800">
                    <ItemImage src={selectedDetail.item.image_url} alt={selectedDetail.item.name} />
                  </div>
                  <div className="space-y-3 text-sm">
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {selectedDetail.item.description}
                    </p>
                    <dl className="divide-y divide-slate-100 dark:divide-slate-800 pt-2">
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">Category</dt>
                        <dd className="font-medium text-slate-900 dark:text-slate-100">{selectedDetail.item.category}</dd>
                      </div>
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">Colour / Brand</dt>
                        <dd className="font-medium text-slate-900 dark:text-slate-100">
                          {selectedDetail.item.colour} · {selectedDetail.item.brand || 'Unbranded'}
                        </dd>
                      </div>
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">Location</dt>
                        <dd className="font-medium text-slate-900 dark:text-slate-100">{selectedDetail.item.location}</dd>
                      </div>
                      <div className="py-2 flex justify-between gap-4">
                        <dt className="text-slate-500">Date</dt>
                        <dd className="font-medium tabular-nums text-slate-900 dark:text-slate-100">{selectedDetail.item.event_date}</dd>
                      </div>
                      {selectedDetail.item.phash && (
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-500">64-bit pHash</dt>
                          <dd className="font-mono text-xs text-[#4F46E5] dark:text-indigo-400">
                            {selectedDetail.item.phash}
                          </dd>
                        </div>
                      )}
                    </dl>

                    {selectedDetail.item.type === 'found' && selectedDetail.item.status !== 'Returned' && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = selectedDetail.item;
                          setSelectedDetail(null);
                          if (user) {
                            onOpenClaim(target, selectedDetail.possibleMatches[0]?.lostItem ?? null);
                          } else {
                            onRequireLogin();
                          }
                        }}
                        className="w-full mt-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white cursor-pointer"
                      >
                        Submit Ownership Claim
                      </button>
                    )}
                  </div>
                </div>

                {selectedDetail.questionPrompts.length > 0 && (
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
                    <h3 className="font-display text-sm font-semibold text-[#172554] dark:text-white">
                      Ownership Verification Questions ({selectedDetail.questionPrompts.length} registered · answers hidden)
                    </h3>
                    <ul className="mt-2 space-y-1 text-sm text-slate-600 dark:text-slate-400 list-disc pl-5">
                      {selectedDetail.questionPrompts.map((q) => (
                        <li key={q.id}>{q.question_text}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {selectedDetail.statusHistory.length > 0 && (
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
                    <h3 className="font-display text-sm font-semibold text-[#172554] dark:text-white mb-2">
                      Status History
                    </h3>
                    <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
                      {selectedDetail.statusHistory.map((h) => (
                        <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800/60">
                          <span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">{h.new_status}</span>
                            {h.remarks ? ` · ${h.remarks}` : ''}
                          </span>
                          <span className="font-mono tabular-nums text-slate-400">{h.created_at}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
