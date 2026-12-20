import { type FormEvent, useEffect, useState } from 'react';
import { Lock, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ItemRecord } from '../types';

interface ClaimModalProps {
  foundItem: ItemRecord;
  lostItem?: ItemRecord | null;
  onClose: () => void;
  onSubmitted: (summary: { reference_id: string; status: string; verification_passed_count: number; verification_total_count: number }) => void;
}

export function ClaimModal({ foundItem, lostItem, onClose, onSubmitted }: ClaimModalProps) {
  const [questions, setQuestions] = useState<Array<{ id: number; question_text: string }>>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(Boolean(lostItem));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!lostItem) {
      setLoading(false);
      return;
    }
    apiRequest<{ questions: Array<{ id: number; question_text: string }> }>(
      `/api/claims/questions/${lostItem.id}`
    )
      .then((res) => {
        setQuestions(res.questions);
        setAnswers(res.questions.map(() => ''));
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load verification questions.'))
      .finally(() => setLoading(false));
  }, [lostItem]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        claim: { reference_id: string; status: string; verification_passed_count: number; verification_total_count: number };
      }>('/api/claims', {
        method: 'POST',
        body: JSON.stringify({
          foundItemId: foundItem.id,
          lostItemId: lostItem?.id ?? null,
          notes,
          answers,
        }),
      });
      onSubmitted(res.claim);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit ownership claim.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Submit Ownership Claim"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <p className="text-xs font-medium text-[#14B8A6] dark:text-teal-400">
              Secure Ownership Verification
            </p>
            <h2 className="font-display text-xl font-bold text-[#172554] dark:text-white mt-0.5">
              Claim {foundItem.name}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              Found Report: {foundItem.reference_id}
              {lostItem ? ` · Linked Lost Report: ${lostItem.reference_id}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close claim dialog"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mb-5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <Lock className="w-4 h-4 text-[#4F46E5] shrink-0 mt-0.5" />
          <p>
            Correct answers are hashed on the server and never revealed. Passing verification does not automatically approve handover — an administrator reviews every claim before returning the item.
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-[#EF4444]">
            {error}
          </div>
        )}

        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">Loading private verification prompts...</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {questions.map((q, idx) => (
              <div key={q.id}>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5" htmlFor={`claim-q-${q.id}`}>
                  Question {idx + 1}: {q.question_text}
                </label>
                <input
                  id={`claim-q-${q.id}`}
                  type="text"
                  required
                  value={answers[idx] ?? ''}
                  onChange={(e) => {
                    const copy = [...answers];
                    copy[idx] = e.target.value;
                    setAnswers(copy);
                  }}
                  placeholder="Enter your answer"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            ))}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5" htmlFor="claim-notes">
                Additional Proof / Collection Notes
              </label>
              <textarea
                id="claim-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Describe any unique marks, time misplaced, or supporting proof for the administrator..."
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-lg text-sm font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Verifying & Submitting...' : 'Submit Ownership Claim'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
