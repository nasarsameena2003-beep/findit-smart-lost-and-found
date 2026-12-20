import { type ChangeEvent, type FormEvent, useState } from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ITEM_CATEGORIES, type ItemRecord, type MatchPair } from '../types';

interface ReportFormProps {
  type: 'lost' | 'found';
  onSubmitted: (result: { item: ItemRecord; matches: MatchPair[] }) => void;
}

export function ReportForm({ type, onSubmitted }: ReportFormProps) {
  const isLost = type === 'lost';
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>(ITEM_CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [brand, setBrand] = useState('');
  const [colour, setColour] = useState('');
  const [eventDate, setEventDate] = useState(new Date().toISOString().slice(0, 10));
  const [location, setLocation] = useState('');
  const [additionalDetails, setAdditionalDetails] = useState('');

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [questions, setQuestions] = useState<Array<{ question: string; answer: string }>>([
    { question: '', answer: '' },
    { question: '', answer: '' },
  ]);

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    if (!selected) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(selected.type)) {
      setError('Please upload a valid JPEG, PNG, or WebP image.');
      return;
    }
    if (selected.size > 5 * 1024 * 1024) {
      setError('Image size must not exceed 5 MB.');
      return;
    }
    setError('');
    setFile(selected);
    const reader = new FileReader();
    reader.onload = () => setPreviewUrl(typeof reader.result === 'string' ? reader.result : null);
    reader.readAsDataURL(selected);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (!isLost && !file) {
      setError('An item image is mandatory when reporting a found item.');
      return;
    }

    if (isLost) {
      const validQs = questions.filter((q) => q.question.trim().length >= 5 && q.answer.trim().length >= 1);
      if (validQs.length < 2) {
        setError('Please provide at least two private ownership verification questions and answers.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('name', name);
      formData.append('category', category);
      formData.append('description', description);
      formData.append('brand', brand);
      formData.append('colour', colour);
      formData.append('eventDate', eventDate);
      formData.append('location', location);
      formData.append('additionalDetails', additionalDetails);
      if (file) formData.append('image', file);
      if (isLost) formData.append('questions', JSON.stringify(questions));

      const res = await apiRequest<{ item: ItemRecord; matches: MatchPair[] }>(
        isLost ? '/api/items/lost' : '/api/items/found',
        { method: 'POST', body: formData }
      );
      onSubmitted(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
          {isLost ? 'Report Lost Item' : 'Report Found Item'}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {isLost
            ? 'Provide accurate details and at least two private verification questions. Images are optional but enable perceptual pHash matching.'
            : 'Upload a clear photograph (mandatory). FindIt will generate a 64-bit perceptual hash to suggest potential lost reports.'}
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-[#EF4444]">
          {error}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white">
          Item Details
        </h2>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1.5" htmlFor="rpt-name">Item Name *</label>
            <input id="rpt-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Matte Teal Water Bottle" className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" htmlFor="rpt-cat">Category *</label>
            <select id="rpt-cat" value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              {ITEM_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1.5" htmlFor="rpt-desc">Description *</label>
          <textarea id="rpt-desc" rows={3} required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe distinguishing appearance, size, stickers, or condition..." className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1.5" htmlFor="rpt-brand">Brand</label>
            <input id="rpt-brand" type="text" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Optional" className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" htmlFor="rpt-colour">Colour *</label>
            <input id="rpt-colour" type="text" required value={colour} onChange={(e) => setColour(e.target.value)} placeholder="e.g. Navy, Teal" className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" htmlFor="rpt-date">{isLost ? 'Lost Date *' : 'Found Date *'}</label>
            <input id="rpt-date" type="date" required value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1.5" htmlFor="rpt-loc">{isLost ? 'Approximate Lost Location *' : 'Found Location *'}</label>
          <input id="rpt-loc" type="text" required value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Main Library Reading Hall, LT-04, ICT Lab 02" className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
        </div>

        <div>
          <label className="block text-xs font-medium mb-1.5" htmlFor="rpt-extra">Additional Details</label>
          <input id="rpt-extra" type="text" value={additionalDetails} onChange={(e) => setAdditionalDetails(e.target.value)} placeholder={isLost ? 'Time last seen or desk number' : 'Where the item is currently stored safely'} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
        </div>
      </div>

      {/* Image Upload with Live Preview */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white">
            Item Photograph {isLost ? '(Optional)' : '(Mandatory)'}
          </h2>
          <span className="text-xs text-slate-500">JPEG, PNG, or WebP · Max 5 MB</span>
        </div>

        <label className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 cursor-pointer hover:border-[#4F46E5] transition-colors">
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleFileChange} className="sr-only" />
          <div className="w-28 h-20 rounded-lg bg-slate-200 dark:bg-slate-700 overflow-hidden flex items-center justify-center shrink-0">
            {previewUrl ? (
              <img src={previewUrl} alt="Upload preview" className="w-full h-full object-cover" />
            ) : (
              <Upload className="w-6 h-6 text-slate-400" />
            )}
          </div>
          <div className="text-center sm:text-left">
            <p className="text-sm font-medium text-[#172554] dark:text-white">
              {file ? file.name : 'Click to select an image'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              A 64-bit perceptual hash (pHash) is generated automatically on upload.
            </p>
          </div>
        </label>
      </div>

      {/* Private Ownership Verification Q&A (Lost reports only) */}
      {isLost && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-[#172554] dark:text-white">
                Private Ownership Verification Questions (min. 2)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Answers are hashed with scrypt and hidden from public pages and claimants.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setQuestions((qs) => [...qs, { question: '', answer: '' }])}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Question
            </button>
          </div>

          <div className="space-y-4">
            {questions.map((q, idx) => (
              <div key={idx} className="grid sm:grid-cols-2 gap-3 pb-4 border-b border-slate-100 dark:border-slate-800 last:border-b-0 last:pb-0">
                <div>
                  <label className="block text-xs font-medium mb-1" htmlFor={`vq-q-${idx}`}>
                    Question {idx + 1} *
                  </label>
                  <input
                    id={`vq-q-${idx}`}
                    type="text"
                    required
                    value={q.question}
                    onChange={(e) => {
                      const next = [...questions];
                      next[idx] = { ...next[idx], question: e.target.value };
                      setQuestions(next);
                    }}
                    placeholder="e.g. What sticker is on the back?"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div className="flex gap-2 items-end">
                  <div className="flex-1">
                    <label className="block text-xs font-medium mb-1" htmlFor={`vq-a-${idx}`}>
                      Private Answer {idx + 1} *
                    </label>
                    <input
                      id={`vq-a-${idx}`}
                      type="text"
                      required
                      value={q.answer}
                      onChange={(e) => {
                        const next = [...questions];
                        next[idx] = { ...next[idx], answer: e.target.value };
                        setQuestions(next);
                      }}
                      placeholder="Stored securely (hashed)"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  {questions.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setQuestions((qs) => qs.filter((_, i) => i !== idx))}
                      aria-label={`Remove question ${idx + 1}`}
                      className="p-2 text-slate-400 hover:text-[#EF4444] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={submitting}
          className="px-6 py-2.5 rounded-lg text-sm font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white disabled:opacity-50 cursor-pointer"
        >
          {submitting
            ? 'Processing & Hashing...'
            : isLost
            ? 'Submit Lost Item Report'
            : 'Submit Found Item Report'}
        </button>
      </div>
    </form>
  );
}
