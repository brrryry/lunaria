import React from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';

export default function OfflinePage() {
  return (
    <div className="min-h-[100dvh] bg-slate-50 dark:bg-[#08090d] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl bg-white dark:bg-[#0e121b] border border-slate-200 dark:border-slate-800 p-8 text-center shadow-xl space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center mx-auto">
          <WifiOff className="w-8 h-8 text-purple-500" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            You&apos;re Offline
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
            Lunaria doesn&apos;t cache private financial data offline for security.
            Reconnect to your network or self-hosted server to reload your accounts,
            budgets, and transactions.
          </p>
        </div>
        <a
          href="/"
          className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-xl text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Retry Connection</span>
        </a>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "window.addEventListener('online', function(){ window.location.replace('/'); });",
          }}
        />
      </div>
    </div>
  );
}
