import { type FormEvent, useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, ShieldAlert } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import { UNIVERSITY_DEPARTMENTS, type User } from '../types';

interface AuthViewProps {
  initialMode: 'login' | 'register';
  onSuccess: (user: User) => void;
  onBack: () => void;
}

export function AuthView({ initialMode, onSuccess, onBack }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'setup-admin'>(initialMode);
  const [adminNeedsSetup, setAdminNeedsSetup] = useState(false);
  const [envOverrideActive, setEnvOverrideActive] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Login fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register fields
  const [regName, setRegName] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDepartment, setRegDepartment] = useState<string>(UNIVERSITY_DEPARTMENTS[0]);
  const [regRole, setRegRole] = useState<'Student' | 'Academic Staff' | 'Non-Academic Staff'>('Student');
  const [regContact, setRegContact] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');

  // Forgot password local prototype fields
  const [fpEmail, setFpEmail] = useState('');
  const [fpRegNumber, setFpRegNumber] = useState('');
  const [issuedToken, setIssuedToken] = useState('');
  const [fpTokenInput, setFpTokenInput] = useState('');
  const [fpNewPassword, setFpNewPassword] = useState('');

  // First-run Admin Setup fields
  const [adminName, setAdminName] = useState('University Administrator');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirm, setAdminConfirm] = useState('');

  useEffect(() => {
    apiRequest<{ adminNeedsSetup: boolean; envOverrideActive?: boolean }>('/api/auth/setup-status')
      .then((res) => {
        setAdminNeedsSetup(res.adminNeedsSetup);
        setEnvOverrideActive(Boolean(res.envOverrideActive));
      })
      .catch(() => {});
  }, []);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const data = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      setAuthToken(data.token);
      onSuccess(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const data = await apiRequest<{ message: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: regName,
          regNumber,
          email: regEmail,
          department: regDepartment,
          role: regRole,
          contactNumber: regContact,
          password: regPassword,
          confirmPassword: regConfirm,
        }),
      });
      setNotice(data.message);
      setMode('login');
      setLoginEmail(regEmail);
      setRegPassword('');
      setRegConfirm('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestReset(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const data = await apiRequest<{ message: string; prototypeResetToken: string }>(
        '/api/auth/forgot-password',
        {
          method: 'POST',
          body: JSON.stringify({ email: fpEmail, regNumber: fpRegNumber }),
        }
      );
      setIssuedToken(data.prototypeResetToken);
      setFpTokenInput(data.prototypeResetToken);
      setNotice(data.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not issue reset token.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompleteReset(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const data = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email: fpEmail, token: fpTokenInput, newPassword: fpNewPassword }),
      });
      setNotice(data.message);
      setIssuedToken('');
      setMode('login');
      setLoginEmail(fpEmail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleClaimAdmin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const data = await apiRequest<{ token: string; user: User }>('/api/auth/claim-admin', {
        method: 'POST',
        body: JSON.stringify({
          fullName: adminName,
          password: adminPassword,
          confirmPassword: adminConfirm,
        }),
      });
      setAuthToken(data.token);
      setAdminNeedsSetup(false);
      onSuccess(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not configure administrator password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#172554] via-[#1e3a8a] to-[#0f766e] dark:from-[#0b1120] dark:via-[#172554] dark:to-[#042f2e] text-slate-800 dark:text-slate-100 flex flex-col">
      <div className="max-w-6xl w-full mx-auto px-6 py-6 flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-indigo-100 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to FindIt
        </button>
        <span className="font-display text-lg font-bold text-white">FindIt</span>
      </div>

      <div className="flex-1 flex items-center justify-center px-6 py-8">
        <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-white/20 dark:border-slate-800 rounded-2xl p-8 shadow-2xl">
          {/* Mode Tabs */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`flex-1 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-900 text-[#172554] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`flex-1 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white dark:bg-slate-900 text-[#172554] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Register (@vau.ac.lk)
            </button>
          </div>

          {adminNeedsSetup && mode !== 'setup-admin' && (
            <div className="mb-5 p-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-[#4F46E5] dark:text-indigo-400 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <p className="font-semibold text-[#172554] dark:text-white">First-run administrator setup available</p>
                <p className="mt-0.5">Claim the administrator account with your chosen password to review registrations, claims, and Precision@K metrics.</p>
                <button
                  type="button"
                  onClick={() => {
                    setMode('setup-admin');
                    setError('');
                  }}
                  className="mt-2 font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Set up Administrator Account
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-medium text-[#EF4444]">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-4 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-[#16A34A] dark:text-emerald-400">
              {notice}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
                  Sign in to FindIt
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  University of Vavuniya community portal
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5" htmlFor="login-email">
                  University Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="name@student.vau.ac.lk"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5" htmlFor="login-password">
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-lg text-sm font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Signing in...' : 'Sign In'}
              </button>
              <div className="pt-2 space-y-2 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  New to FindIt?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError('');
                      setNotice('');
                      if (loginEmail) setRegEmail(loginEmail);
                    }}
                    className="font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    Register (@vau.ac.lk)
                  </button>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setError('');
                    setNotice('');
                  }}
                  className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#4F46E5] hover:underline cursor-pointer"
                >
                  Forgot password? Use local reset workflow
                </button>
                {envOverrideActive && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 pt-1">
                    Administrator login uses <span className="font-mono">admin@vau.ac.lk</span> with your configured <span className="font-mono">ADMIN_PASSWORD</span> secret.
                  </p>
                )}
              </div>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
                  University Registration
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Restricted to @vau.ac.lk members. Accounts start pending admin approval.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1" htmlFor="reg-name">Full Name</label>
                  <input id="reg-name" type="text" required value={regName} onChange={(e) => setRegName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" htmlFor="reg-id">Reg. No. / Staff ID</label>
                  <input id="reg-id" type="text" required value={regNumber} onChange={(e) => setRegNumber(e.target.value)} placeholder="2022/ICT/015" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" htmlFor="reg-email">University Email</label>
                <input id="reg-email" type="email" required value={regEmail} onChange={(e) => setRegEmail(e.target.value)} placeholder="student@student.vau.ac.lk" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1" htmlFor="reg-dept">Faculty / Department</label>
                  <select id="reg-dept" value={regDepartment} onChange={(e) => setRegDepartment(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                    {UNIVERSITY_DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" htmlFor="reg-role">User Role</label>
                  <select id="reg-role" value={regRole} onChange={(e) => setRegRole(e.target.value as typeof regRole)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                    <option value="Student">Student</option>
                    <option value="Academic Staff">Academic Staff</option>
                    <option value="Non-Academic Staff">Non-Academic Staff</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" htmlFor="reg-phone">Contact Number</label>
                <input id="reg-phone" type="tel" required value={regContact} onChange={(e) => setRegContact(e.target.value)} placeholder="+94 77 123 4567" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1" htmlFor="reg-pw">Password</label>
                  <input id="reg-pw" type="password" required value={regPassword} onChange={(e) => setRegPassword(e.target.value)} placeholder="8+ chars, A-z, 0-9" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" htmlFor="reg-pw2">Confirm Password</label>
                  <input id="reg-pw2" type="password" required value={regConfirm} onChange={(e) => setRegConfirm(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-lg text-sm font-semibold bg-[#172554] hover:bg-[#1e3a8a] dark:bg-[#4F46E5] dark:hover:bg-indigo-700 text-white disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Submitting...' : 'Submit Registration'}
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <div className="space-y-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
                  Reset Password
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Secure local prototype workflow — verifies your email and registration number before issuing a single-use token.
                </p>
              </div>
              {!issuedToken ? (
                <form onSubmit={handleRequestReset} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium mb-1" htmlFor="fp-email">University Email</label>
                    <input id="fp-email" type="email" required value={fpEmail} onChange={(e) => setFpEmail(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1" htmlFor="fp-reg">Registration Number / Staff ID</label>
                    <input id="fp-reg" type="text" required value={fpRegNumber} onChange={(e) => setFpRegNumber(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                  <button type="submit" disabled={submitting} className="w-full py-2.5 rounded-lg text-sm font-semibold bg-[#4F46E5] text-white cursor-pointer">
                    Issue Local Reset Token
                  </button>
                </form>
              ) : (
                <form onSubmit={handleCompleteReset} className="space-y-3">
                  <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs">
                    <span className="text-slate-500">Prototype reset token: </span>
                    <span className="font-mono font-semibold text-[#4F46E5] dark:text-indigo-400">{issuedToken}</span>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1" htmlFor="fp-token">Reset Token</label>
                    <input id="fp-token" type="text" required value={fpTokenInput} onChange={(e) => setFpTokenInput(e.target.value)} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1" htmlFor="fp-new">New Password</label>
                    <input id="fp-new" type="password" required value={fpNewPassword} onChange={(e) => setFpNewPassword(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                  <button type="submit" disabled={submitting} className="w-full py-2.5 rounded-lg text-sm font-semibold bg-[#16A34A] text-white cursor-pointer">
                    Update Password
                  </button>
                </form>
              )}
              <button type="button" onClick={() => setMode('login')} className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer">
                Return to Sign In
              </button>
            </div>
          )}

          {mode === 'setup-admin' && (
            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <div className="flex items-start gap-3">
                <KeyRound className="w-6 h-6 text-[#4F46E5] shrink-0 mt-1" />
                <div>
                  <h1 className="font-display text-2xl font-bold text-[#172554] dark:text-white">
                    Claim Administrator Account
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Sets your scrypt-hashed password for <span className="font-mono">admin@vau.ac.lk</span>. This one-time setup locks immediately once saved.
                  </p>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" htmlFor="adm-name">Administrator Name</label>
                <input id="adm-name" type="text" required value={adminName} onChange={(e) => setAdminName(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" htmlFor="adm-pw">Choose Password</label>
                <input id="adm-pw" type="password" required value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} placeholder="8+ chars, uppercase, lowercase, number" className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" htmlFor="adm-pw2">Confirm Password</label>
                <input id="adm-pw2" type="password" required value={adminConfirm} onChange={(e) => setAdminConfirm(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              </div>
              <button type="submit" disabled={submitting} className="w-full py-2.5 rounded-lg text-sm font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white cursor-pointer">
                {submitting ? 'Securing account...' : 'Save Administrator Credentials'}
              </button>
              <button type="button" onClick={() => setMode('login')} className="w-full text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer">
                Cancel
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
