import { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Eye,
  Lock,
  Moon,
  Scale,
  Search,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import type { PublicStats } from '../types';

interface LandingPageProps {
  stats: PublicStats | null;
  darkMode: boolean;
  onToggleDark: () => void;
  onNavigate: (view: 'landing' | 'browse' | 'login' | 'register' | 'report-lost' | 'report-found') => void;
}

const FAQ_ITEMS = [
  {
    q: 'Who is allowed to register on FindIt?',
    a: 'Only verified University of Vavuniya community members — students, academic staff, and non-academic staff with a valid @vau.ac.lk email address. Every registration requires administrator approval before protected reporting features open.',
  },
  {
    q: 'Does perceptual image matching automatically prove ownership?',
    a: 'No. FindIt computes 64-bit Perceptual Hashes (pHash) combined with metadata similarity purely as ranking suggestions. It is not a deep-learning model, and final ownership handover is always decided by an authorized administrator.',
  },
  {
    q: 'How are my private ownership verification answers protected?',
    a: 'When you report a lost item, at least two private questions and answers are required. Answers are hashed with scrypt before being stored in SQLite and are never displayed on public pages or API responses.',
  },
  {
    q: 'Why must found item reports include a photograph?',
    a: 'Found-item photographs allow the system to generate a 64-bit perceptual hash immediately, enabling side-by-side comparison against lost reports and supporting the academic Precision@K evaluation module.',
  },
];

const HERO_IMAGE = '/src/assets/images/hero_campus_lost_found_1797684341085.jpg';

export function LandingPage({ stats, darkMode, onToggleDark, onNavigate }: LandingPageProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar Contract: [Brand wordmark] — [4-5 nav links] — [1 primary action] */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="font-display text-xl font-bold tracking-tight text-[#172554] dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            FindIt
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300" aria-label="Primary navigation">
            <a href="#top" className="hover:text-[#172554] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Home
            </a>
            <button
              type="button"
              onClick={() => onNavigate('browse')}
              className="hover:text-[#172554] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Browse Items
            </button>
            <a href="#how-it-works" className="hover:text-[#172554] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              How It Works
            </a>
            <a href="#about" className="hover:text-[#172554] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              About
            </a>
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="hover:text-[#172554] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Login
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('register')}
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Register
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="bg-gradient-to-br from-[#172554] via-[#1e2f6e] to-[#0f766e] dark:from-[#0f172a] dark:via-[#172554] dark:to-[#042f2e] text-white">
          <div className="max-w-7xl mx-auto px-6 py-14 lg:py-20">
            <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-sm font-medium text-[#5eead4] mb-4">
                  University of Vavuniya · ICT Expo 5.0
                </p>
                <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight leading-[1.08] text-white max-w-xl">
                  Lost Something? Let&apos;s Find It Together.
                </h1>
                <p className="mt-5 text-base sm:text-lg leading-relaxed text-indigo-100 max-w-xl">
                  Report misplaced belongings across campus, surface candidate matches using perceptual image hashing (pHash) and metadata ranking, and verify rightful ownership securely before handover.
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('report-lost')}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold bg-[#14B8A6] hover:bg-teal-400 text-[#0f172a] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Report Lost Item
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('report-found')}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Report Found Item
                  </button>
                </div>
                <div className="mt-6 flex flex-wrap items-center gap-2 text-xs text-indigo-200">
                  <span>Verified @vau.ac.lk access</span>
                  <span aria-hidden="true">·</span>
                  <span>pHash + metadata ranking</span>
                  <span aria-hidden="true">·</span>
                  <span>Admin-verified handover</span>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="h-full min-h-[280px] sm:min-h-[360px] rounded-2xl overflow-hidden bg-slate-900/30 border border-white/20 shadow-2xl">
                  {heroImgFailed ? (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#172554] via-[#4F46E5] to-[#14B8A6] p-8 text-white">
                      <div className="text-center">
                        <Search className="w-10 h-10 mx-auto mb-3 opacity-90" />
                        <p className="font-display text-lg font-semibold">Campus Recovery Desk</p>
                        <p className="text-sm text-indigo-100 mt-1">Perceptual matching &amp; verified ownership</p>
                      </div>
                    </div>
                  ) : (
                    <img
                      src={HERO_IMAGE}
                      alt="Neat overhead arrangement of university belongings including a navy backpack, teal water bottle, laptop, leather wallet, keys, and glasses"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live Database Statistics Strip (calculated directly from SQLite) */}
        <section className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-7xl mx-auto px-6 py-8 grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl p-5 bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/60">
              <p className="text-sm text-slate-600 dark:text-slate-300">Total Lost Items</p>
              <p className="mt-1 font-display text-3xl font-bold tabular-nums text-[#172554] dark:text-white">
                {stats ? stats.totalLost : '—'}
              </p>
            </div>
            <div className="rounded-xl p-5 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-900/60">
              <p className="text-sm text-indigo-900/75 dark:text-indigo-200">Total Found Items</p>
              <p className="mt-1 font-display text-3xl font-bold tabular-nums text-[#4F46E5] dark:text-indigo-300">
                {stats ? stats.totalFound : '—'}
              </p>
            </div>
            <div className="rounded-xl p-5 bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200/70 dark:border-emerald-900/60">
              <p className="text-sm text-emerald-900/75 dark:text-emerald-200">Successfully Returned</p>
              <p className="mt-1 font-display text-3xl font-bold tabular-nums text-[#16A34A] dark:text-emerald-300">
                {stats ? stats.returned : '—'}
              </p>
            </div>
            <div className="rounded-xl p-5 bg-teal-50 dark:bg-teal-950/35 border border-teal-200/70 dark:border-teal-900/60">
              <p className="text-sm text-teal-900/75 dark:text-teal-200">Active Reports</p>
              <p className="mt-1 font-display text-3xl font-bold tabular-nums text-[#0d9488] dark:text-teal-300">
                {stats ? stats.active : '—'}
              </p>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="bg-indigo-50/70 dark:bg-slate-900/70 border-b border-indigo-100/80 dark:border-slate-800">
          <div className="max-w-7xl mx-auto px-6 py-16">
            <div className="max-w-2xl mb-12">
              <h2 className="font-display text-3xl font-bold tracking-tight text-[#172554] dark:text-white">
                How FindIt Works
              </h2>
              <p className="mt-3 text-slate-600 dark:text-slate-300">
                A transparent, four-step campus recovery workflow built to protect both genuine owners and finders.
              </p>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                {
                  num: '01.',
                  title: 'Submit a Report',
                  desc: 'Lost reports store optional photos plus at least two private ownership questions. Found reports require a clear photograph.',
                  accent: 'text-[#0d9488] dark:text-teal-400',
                },
                {
                  num: '02.',
                  title: 'Perceptual Hashing',
                  desc: 'Every uploaded image is converted to a 32×32 grayscale DCT matrix to produce a deterministic 64-bit pHash fingerprint.',
                  accent: 'text-[#4F46E5] dark:text-indigo-400',
                },
                {
                  num: '03.',
                  title: 'Weighted Ranking',
                  desc: 'Candidate pairs combine Hamming-distance image similarity (70%) and metadata overlap (30%) — both configurable by admins.',
                  accent: 'text-[#172554] dark:text-slate-200',
                },
                {
                  num: '04.',
                  title: 'Verified Handover',
                  desc: 'Claimants answer hashed private questions without seeing stored answers. Administrators make every final handover decision.',
                  accent: 'text-[#16A34A] dark:text-emerald-400',
                },
              ].map((step) => (
                <div
                  key={step.num}
                  className="bg-white dark:bg-slate-900 border border-indigo-100 dark:border-slate-800 rounded-xl p-6 shadow-xs"
                >
                  <p className={`font-mono text-sm font-semibold tabular-nums ${step.accent}`}>
                    {step.num}
                  </p>
                  <h3 className="mt-3 font-display text-lg font-semibold text-[#172554] dark:text-white">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {step.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Features Asymmetric Bento Grid */}
        <section id="about" className="bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-7xl mx-auto px-6 py-16">
            <div className="max-w-2xl mb-12">
              <h2 className="font-display text-3xl font-bold tracking-tight text-[#172554] dark:text-white">
                Why Choose FindIt
              </h2>
              <p className="mt-3 text-slate-600 dark:text-slate-300">
                Engineered for academic rigor, privacy-preserving verification, and everyday university usability without paid external APIs.
              </p>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              <div className="md:col-span-2 bg-gradient-to-br from-indigo-50 via-white to-slate-50 dark:from-indigo-950/40 dark:via-slate-900 dark:to-slate-900 border border-indigo-200/70 dark:border-indigo-900/60 rounded-xl p-7">
                <Eye className="w-6 h-6 text-[#4F46E5] dark:text-indigo-400" aria-hidden="true" />
                <h3 className="mt-4 font-display text-xl font-semibold text-[#172554] dark:text-white">
                  Transparent Perceptual Matching (pHash)
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300 max-w-2xl">
                  Unlike opaque black-box classifiers, FindIt computes real 64-bit perceptual hashes directly from uploaded pixels and reports exact Hamming distances alongside category, brand, colour, location, and description matches. Users see why each suggestion appeared.
                </p>
              </div>

              <div className="bg-teal-50/80 dark:bg-teal-950/30 border border-teal-200/70 dark:border-teal-900/60 rounded-xl p-7">
                <Lock className="w-6 h-6 text-[#0d9488] dark:text-teal-400" aria-hidden="true" />
                <h3 className="mt-4 font-display text-xl font-semibold text-[#172554] dark:text-white">
                  Hashed Ownership Checks
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  Verification answers are salted and hashed via scrypt before storage. Public pages and APIs never return private answers.
                </p>
              </div>

              <div className="bg-emerald-50/75 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/60 rounded-xl p-7">
                <ShieldCheck className="w-6 h-6 text-[#16A34A] dark:text-emerald-400" aria-hidden="true" />
                <h3 className="mt-4 font-display text-xl font-semibold text-[#172554] dark:text-white">
                  University-Only Access
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  Role-based controls restrict reporting and claims to approved University of Vavuniya students, academic staff, and non-academic staff.
                </p>
              </div>

              <div className="md:col-span-2 bg-gradient-to-br from-slate-100 via-slate-50 to-indigo-50/70 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/30 border border-slate-200 dark:border-slate-800 rounded-xl p-7">
                <Scale className="w-6 h-6 text-[#172554] dark:text-slate-200" aria-hidden="true" />
                <h3 className="mt-4 font-display text-xl font-semibold text-[#172554] dark:text-white">
                  Academic Evaluation Suite (Precision@3 &amp; Precision@5)
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300 max-w-2xl">
                  Administrators can benchmark real perceptual matching accuracy against a labelled test dataset inside the Evaluation Dashboard, tune image vs. metadata weights, inspect ranked query tables, and export complete CSV evaluation reports.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="bg-teal-50/45 dark:bg-slate-900/50">
          <div className="max-w-4xl mx-auto px-6 py-16">
            <h2 className="font-display text-3xl font-bold tracking-tight text-[#172554] dark:text-white mb-8">
              Frequently Asked Questions
            </h2>
            <div className="divide-y divide-teal-200/60 dark:divide-slate-800 border-t border-b border-teal-200/60 dark:border-slate-800">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="w-full py-5 flex items-center justify-between gap-4 text-left cursor-pointer"
                    >
                      <span className="font-display font-semibold text-base text-[#172554] dark:text-white">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {isOpen && (
                      <p className="pb-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300 max-w-2xl">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Deep Navy Footer */}
      <footer className="bg-[#172554] dark:bg-slate-950 text-indigo-100 border-t border-white/10">
        <div className="max-w-7xl mx-auto px-6 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div>
            <p className="font-display text-lg font-bold text-white">FindIt</p>
            <p className="text-sm text-indigo-200 mt-1">
              Smart University Lost and Found System · ICT Expo 5.0, University of Vavuniya, Sri Lanka
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-sm text-indigo-100">
            <button type="button" onClick={() => onNavigate('browse')} className="hover:text-[#5eead4] transition-colors cursor-pointer">
              Browse Items
            </button>
            <button type="button" onClick={() => onNavigate('login')} className="hover:text-[#5eead4] transition-colors cursor-pointer">
              Login
            </button>
            <button type="button" onClick={() => onNavigate('register')} className="hover:text-[#5eead4] transition-colors cursor-pointer">
              Register
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
