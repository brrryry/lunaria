'use client';

import React from 'react';
import { Shield, Database, CheckCircle2, ExternalLink } from 'lucide-react';

export const SystemPrivacySettings: React.FC = () => (
  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
    {/* Security Architecture Card */}
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      <h3 className="text-sm font-bold text-white flex items-center gap-2">
        <Shield className="w-4 h-4 text-emerald-400" />
        <span>Zero-Casual-Access Security Model</span>
      </h3>

      <div className="space-y-2.5 text-xs text-slate-400">
        <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/60 border border-slate-800">
          <span>PostgreSQL Transparent Encryption</span>
          <span className="text-emerald-400 font-semibold flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Active
          </span>
        </div>
        <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/60 border border-slate-800">
          <span>Plaid Access Token Encryption</span>
          <span className="text-indigo-300 font-semibold">AES-256-GCM</span>
        </div>
        <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/60 border border-slate-800">
          <span>Immutable Audit Logs Table</span>
          <span className="text-emerald-400 font-semibold flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Enforced
          </span>
        </div>
        <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/60 border border-slate-800">
          <span>Pino Financial Log Scrubbing</span>
          <span className="text-emerald-400 font-semibold flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Redacting
          </span>
        </div>
      </div>
    </div>

    {/* Database & Infrastructure Card */}
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      <h3 className="text-sm font-bold text-white flex items-center gap-2">
        <Database className="w-4 h-4 text-indigo-400" />
        <span>Infrastructure & Storage</span>
      </h3>

      <div className="space-y-2.5 text-xs text-slate-400">
        <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/60 border border-slate-800">
          <span>PostgreSQL / TimescaleDB</span>
          <span className="text-emerald-400 font-semibold flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Connected
          </span>
        </div>
        <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/60 border border-slate-800">
          <span>Redis Cache & Queues</span>
          <span className="text-emerald-400 font-semibold flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Active
          </span>
        </div>
      </div>
    </div>

    {/* Data Privacy & Policies Card */}
    <div className="glass-panel rounded-2xl p-5 space-y-4 md:col-span-2">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-purple-400" />
            <span>Consumer Privacy, Rights & Governance</span>
          </h3>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl leading-relaxed">
            Lunaria adheres to strict financial privacy standards. Your data is encrypted, never sold, never shared with third-party advertisers, and you maintain complete control to unlink accounts or purge records at any time.
          </p>
        </div>

        <a
          href="/privacy"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-purple-600/10 hover:bg-purple-600/20 border border-purple-500/30 text-purple-300 text-xs font-semibold transition-all shrink-0 self-start sm:self-auto"
        >
          <span>Read Full Privacy Policy</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  </div>
);
