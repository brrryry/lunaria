'use client';

import React, { useEffect, useState } from 'react';
import { User } from '@lunaria/types';
import { API_BASE } from '@/lib/apiClient';
import { USER_STORAGE_KEYS, writeRawStorage } from '@/lib/storage';

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  oauth_failed: 'Google sign-in failed. Please try again.',
  access_denied: 'Sign-in was cancelled. Please grant access to continue.',
  session_expired: 'Your session has expired. Please sign in again.',
  invalid_state: 'Sign-in verification expired or was invalid. Please try again.',
  unauthorized_email: 'This email address is not authorized to access Lunaria.',
};

interface LoginViewProps {
  onSuccess?: (token: string, user: User) => void;
}

export const LoginView: React.FC<LoginViewProps> = () => {
  const [error, setError] = useState<string | null>(null);
  const [emailConsent, setEmailConsent] = useState<boolean>(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const errorCode = new URLSearchParams(window.location.search).get('error');
    if (errorCode) {
      setError(
        OAUTH_ERROR_MESSAGES[errorCode] || 'Unable to sign in. Please try again.',
      );
    }
  }, []);

  const handleGoogleLogin = () => {
    // Store user's explicit email consent choice in localStorage
    writeRawStorage(
      USER_STORAGE_KEYS.emailConsent,
      emailConsent ? 'true' : 'false',
    );
    const base = API_BASE.replace(/\/+$/, '');
    window.location.href = `${base}/auth/google`;
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#07090e] flex flex-col items-center justify-center p-4 transition-colors duration-200">
      {/* Main Container */}
      <div className="w-full max-w-md">
        {/* Brand Header */}
        <div className="text-center mb-7">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm mb-3 p-2.5">
            <img
              src="/logo.png"
              alt="Lunaria"
              className="w-full h-full object-contain"
            />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white mb-1.5">
            Lunaria
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
            Personal finance, budgeting, and portfolio tracking.
          </p>
        </div>

        {/* Login Card */}
        <div className="bg-white dark:bg-[#0e121b] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 md:p-7 shadow-sm">
          <div className="space-y-4">
            {error && (
              <div className="p-3.5 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-600 dark:text-rose-400 text-center">
                {error}
              </div>
            )}

            {/* Google OAuth Button */}
            <button
              onClick={handleGoogleLogin}
              className="w-full flex items-center justify-center gap-3 bg-white hover:bg-slate-50 text-slate-900 font-medium py-3 px-4 rounded-xl border border-slate-200 dark:border-transparent transition-all duration-200 shadow-sm hover:shadow-md active:scale-[0.98] cursor-pointer"
            >
              {/* Google G Logo SVG */}
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              <span>Continue with Google</span>
            </button>

            {/* Email Consent Checkbox */}
            <div className="pt-2">
              <label className="flex items-start gap-2.5 cursor-pointer select-none group">
                <input
                  type="checkbox"
                  checked={emailConsent}
                  onChange={(e) => setEmailConsent(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-purple-600 focus:ring-purple-500/30 focus:ring-offset-0 focus:ring-2 transition-all cursor-pointer"
                />
                <span className="text-[11px] text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-300 leading-normal transition-colors">
                  I consent to receive account activity, transaction alerts, and budget notifications via email. You can change this anytime in Settings.
                </span>
              </label>
            </div>

            {/* Privacy Policy & Terms Disclosure */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 text-center">
              <p className="text-[11px] text-slate-500 leading-relaxed">
                By continuing, you agree to Lunaria&apos;s{' '}
                <a
                  href="/privacy"
                  className="text-purple-600 dark:text-purple-400 hover:text-purple-700 dark:hover:text-purple-300 underline underline-offset-2 transition-colors font-medium"
                >
                  Privacy Policy
                </a>
                . Your financial data is encrypted and never sold.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
