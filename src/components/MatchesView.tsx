import { useCallback, useEffect, useState } from 'react';
import { GitCompare, Info } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ItemRecord, MatchingSettings, MatchPair } from '../types';
import { ItemImage } from './ItemImage';

interface MatchesViewProps {
  scope?: 'mine' | 'all';
  onClaim: (foundItem: ItemRecord, lostItem: ItemRecord) => void;
}

export function MatchesView({ scope = 'mine', onClaim }: MatchesViewProps) {
  const [matches, setMatches] = useState<MatchPair[]>([]);
  const [settings, setSettings] = useState<MatchingSettings | null>(null);
  const [fallbackUsed, setFallbackUsed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadMatches = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{
        matches: MatchPair[];
        settings: MatchingSettings;
        showingCommunityFallback: boolean;
      }>(`/api/matches?scope=${scope}`);
      setMatches(res.matches);
      setSettings(res.settings);
      setFallbackUsed(res.showingCommunityFallback);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to compute candidate matches.');
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    loadMatches();
  }, [loadMatches]);

  function labelColor(label: MatchPair['similarityLabel']): string {
    if (label === 'High Similarity') return 'text-[#16A34A] dark:text-emerald-400';
    if (label === 'Medium Similarity') return 'text-[#F59E0B] dark:text-amber-400';
    return 'text-slate-500 dark:text-slate-400';
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
            Possible Matches
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Side-by-side perceptual image hashing (pHash) and metadata comparison
            {settings
              ? ` · Weights: ${Math.round(settings.imageWeight * 100)}% Image / ${Math.round(settings.metadataWeight * 100)}% Metadata · Min threshold ${settings.minScoreThreshold}%`
              : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={loadMatches}
          className="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer self-start"
        >
          Refresh Ranking
        </button>
      </div>

      <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-start gap-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
        <Info className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400 shrink-0 mt-0.5" />
        <p>
          Perceptual hashing compares visual structure rather than using a trained deep-learning model. Similar images do not prove that two reports concern the same physical item — matches are ranking suggestions only, and ownership is never approved automatically.
          {fallbackUsed ? ' Showing recent campus lost/found comparisons because your account has no lost reports yet.' : ''}
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-[#EF4444]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-500">Computing perceptual hashes and ranking candidates...</div>
      ) : matches.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center">
          <GitCompare className="w-8 h-8 mx-auto text-slate-400 mb-3" />
          <h2 className="font-display text-lg font-semibold text-[#172554] dark:text-white">
            No candidate matches above threshold
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Matches will appear here automatically once lost and found reports meet the minimum similarity score.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {matches.map((pair) => (
            <article
              key={`${pair.lostItem.id}-${pair.foundItem.id}`}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-mono font-semibold text-[#172554] dark:text-white tabular-nums">
                    Rank #{pair.rank}
                  </span>
                  <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                  <span className={`font-semibold ${labelColor(pair.similarityLabel)}`}>
                    {pair.similarityLabel}
                  </span>
                  <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Matched: {pair.matchedFields.length > 0 ? pair.matchedFields.join(', ') : 'Visual structure'}
                  </span>
                </div>
                <div className="font-display text-2xl font-bold tabular-nums text-[#4F46E5] dark:text-indigo-400">
                  {pair.overallScore.toFixed(1)}%
                </div>
              </div>

              <div className="grid md:grid-cols-12 gap-6 items-center">
                {/* Lost item */}
                <div className="md:col-span-5 space-y-2.5">
                  <div className="aspect-[4/3] rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800">
                    <ItemImage src={pair.lostItem.image_url} alt={pair.lostItem.name} />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-[#EF4444]">
                      Lost · <span className="font-mono tabular-nums">{pair.lostItem.reference_id}</span>
                    </p>
                    <h2 className="font-display font-semibold text-[#172554] dark:text-white">
                      {pair.lostItem.name}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {pair.lostItem.category} · {pair.lostItem.colour} · {pair.lostItem.location}
                    </p>
                  </div>
                </div>

                {/* Score breakdown */}
                <div className="md:col-span-2 flex flex-col items-center text-center gap-3 py-2 border-y md:border-y-0 md:border-x border-slate-100 dark:border-slate-800 px-3">
                  <div>
                    <p className="text-[11px] text-slate-500">Image (pHash)</p>
                    <p className="font-mono text-sm font-semibold tabular-nums text-[#172554] dark:text-white">
                      {pair.imageSimilarity !== null ? `${pair.imageSimilarity.toFixed(1)}%` : 'No image'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Metadata</p>
                    <p className="font-mono text-sm font-semibold tabular-nums text-[#14B8A6] dark:text-teal-400">
                      {pair.metadataScore.toFixed(1)}%
                    </p>
                  </div>
                  {pair.hammingDistance !== null && (
                    <div>
                      <p className="text-[11px] text-slate-500">Hamming Dist.</p>
                      <p className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                        {pair.hammingDistance} / 64 bits
                      </p>
                    </div>
                  )}
                </div>

                {/* Found item */}
                <div className="md:col-span-5 space-y-2.5">
                  <div className="aspect-[4/3] rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800">
                    <ItemImage src={pair.foundItem.image_url} alt={pair.foundItem.name} />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-[#14B8A6] dark:text-teal-400">
                      Found · <span className="font-mono tabular-nums">{pair.foundItem.reference_id}</span>
                    </p>
                    <h2 className="font-display font-semibold text-[#172554] dark:text-white">
                      {pair.foundItem.name}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {pair.foundItem.category} · {pair.foundItem.colour} · {pair.foundItem.location}
                    </p>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Weights applied: {pair.usedImageWeight}% image / {pair.usedMetadataWeight}% metadata
                </p>
                {pair.foundItem.status !== 'Returned' && (
                  <button
                    type="button"
                    onClick={() => onClaim(pair.foundItem, pair.lostItem)}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white cursor-pointer"
                  >
                    Submit Ownership Claim
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
