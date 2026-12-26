'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  Bell,
  LogOut,
  ShieldCheck,
  CheckCheck,
  Landmark,
  TrendingUp,
  AlertCircle,
  ArrowDownRight,
  Sparkles,
  X,
  Trash2,
  Settings,
  Menu,
  Sun,
  Moon,
} from 'lucide-react';
import { User } from '@lunaria/types';
import { useTheme } from '@/context/ThemeContext';
import { apiFetch } from '@/lib/api';

interface HeaderNotification {
  id: string;
  title: string;
  message: string;
  createdAt: string;
  type: string;
  isRead: boolean;
}

interface HeaderProps {
  activeTab?: string;
  user: User | null;
  onSignOut?: () => void;
  onSelectTab?: (tab: string) => void;
  onToggleSidebar?: () => void;
  onOpenCopilot?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab = 'dashboard',
  user,
  onSignOut,
  onSelectTab,
  onToggleSidebar,
  onOpenCopilot,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [dbNotifications, setDbNotifications] = useState<HeaderNotification[]>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const { resolvedTheme, toggleTheme } = useTheme();

  const fetchDbNotifications = async () => {
    try {
      const res = await apiFetch('/notifications');
      if (res.ok) {
        const data = await res.json();
        setDbNotifications(data.items || []);
      }
    } catch (err) {
      console.warn('Could not fetch stored notifications:', err);
    }
  };

  useEffect(() => {
    fetchDbNotifications();
  }, [notificationsOpen]);

  const notifications = dbNotifications.map((dbItem) => ({
    id: dbItem.id,
    title: dbItem.title,
    message: dbItem.message,
    time: new Date(dbItem.createdAt).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    }),
    type: dbItem.type,
    isRead: Boolean(dbItem.isRead),
  }));

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const markAsRead = async (id: string) => {
    setDbNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
    try {
      await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
    } catch {}
  };

  const markAllAsRead = async () => {
    setDbNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    try {
      await apiFetch('/notifications/mark-all-read', { method: 'POST' });
    } catch {}
  };

  const dismissNotification = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setDbNotifications((prev) => prev.filter((n) => n.id !== id));
    try {
      await apiFetch(`/notifications/${id}`, { method: 'DELETE' });
    } catch {}
  };

  const clearAllNotifications = async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setDbNotifications([]);
    try {
      await apiFetch('/notifications', { method: 'DELETE' });
    } catch {}
  };

  const handleNotificationClick = (item: (typeof notifications)[0]) => {
    if (!item.isRead) {
      markAsRead(item.id);
    }
    setNotificationsOpen(false);
  };

  // Close dropdowns on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
      if (
        notificationsRef.current &&
        !notificationsRef.current.contains(e.target as Node)
      ) {
        setNotificationsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getInitials = (name?: string) => {
    if (!name) return 'LU';
    const parts = name.trim().split(' ');
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
  };

  const renderNotificationIcon = (type: string) => {
    switch (type) {
      case 'sync':
        return (
          <div className="w-8 h-8 rounded-xl bg-sky-500/10 text-sky-400 flex items-center justify-center border border-sky-500/20 flex-shrink-0">
            <Landmark className="w-4 h-4" />
          </div>
        );
      case 'income':
        return (
          <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center border border-emerald-500/20 flex-shrink-0">
            <ArrowDownRight className="w-4 h-4" />
          </div>
        );
      case 'expense':
        return (
          <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center border border-amber-500/20 flex-shrink-0">
            <AlertCircle className="w-4 h-4" />
          </div>
        );
      case 'summary':
        return (
          <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-400 flex items-center justify-center border border-indigo-500/20 flex-shrink-0">
            <TrendingUp className="w-4 h-4" />
          </div>
        );
      default:
        return (
          <div className="w-8 h-8 rounded-xl bg-purple-500/10 text-purple-400 flex items-center justify-center border border-purple-500/20 flex-shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
        );
    }
  };

  const tabTitles: Record<string, string> = {
    dashboard: 'Dashboard',
    transactions: 'Transactions',
    recurring: 'Recurring Transactions',
    investments: 'Investments & Portfolio',
    budget: 'Monthly Budget',
    cashflow: 'Cash Flow Analytics',
    accounts: 'Connected Accounts',
    settings: 'Settings',
  };

  return (
    <header className="h-16 shrink-0 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-[#0a0d14]/90 backdrop-blur-md px-3 sm:px-6 flex items-center justify-between z-20 transition-colors duration-150">
      {/* Left side: Section Title */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="md:hidden p-1.5 -ml-1 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60 border border-slate-200 dark:border-slate-800/80 transition-colors shrink-0"
            aria-label="Open navigation menu"
          >
            <Menu className="w-4 h-4" />
          </button>
        )}
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight truncate">
            {tabTitles[activeTab] || 'Dashboard'}
          </h2>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* AI Copilot Button */}
        {onOpenCopilot && (
          <button
            type="button"
            onClick={onOpenCopilot}
            aria-label="Open Lunaria Copilot"
            title="Open Lunaria Copilot (⌘K)"
            className="h-9 px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold bg-gradient-brand-subtle hover:brightness-105 text-[var(--brand-active-text)] border border-[var(--brand-active-border)] transition-all shadow-sm group"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--gradient-accent)] group-hover:rotate-12 transition-transform" />
            <span className="hidden sm:inline">Copilot</span>
            <span className="hidden md:inline-flex px-1.5 py-0.5 rounded text-[10px] font-mono bg-black/10 dark:bg-white/10 text-[var(--brand-active-text)] font-medium">
              ⌘K
            </span>
          </button>
        )}

        {/* Theme Toggle Button */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
          title={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
          className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60 border border-slate-200 dark:border-slate-800 transition-all cursor-pointer relative focus:outline-none"
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400 transition-transform duration-300 hover:rotate-45" />
          ) : (
            <Moon className="w-4 h-4 text-indigo-500 transition-transform duration-300 hover:-rotate-12" />
          )}
        </button>

        {/* Notifications Button & Dropdown */}
        <div className="relative" ref={notificationsRef}>
          <button
            type="button"
            onClick={() => {
              setNotificationsOpen(!notificationsOpen);
              setDropdownOpen(false);
            }}
            aria-label="Notifications"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60 border border-slate-200 dark:border-slate-800 transition-colors relative focus:outline-none"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="min-w-[17px] h-[17px] px-1 rounded-full bg-indigo-500 text-[10px] font-bold text-white absolute -top-1 -right-1 flex items-center justify-center ring-2 ring-white dark:ring-[#0a0d14]">
                {unreadCount}
              </span>
            )}
          </button>

          {/* Notifications Dropdown Panel */}
          {notificationsOpen && (
            <div className="fixed sm:absolute left-2 right-2 sm:left-auto sm:right-0 top-16 sm:top-auto sm:mt-2 sm:w-96 max-w-sm bg-white dark:bg-[#0e121b] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl backdrop-blur-xl z-50 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-150">
              {/* Header */}
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">Notifications</span>
                  {unreadCount > 0 ? (
                    <span className="px-1.5 py-0.2 rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 text-[10px] font-semibold">
                      {unreadCount} new
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-500">All caught up</span>
                  )}
                </div>

                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllAsRead}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 font-medium flex items-center gap-1 transition-colors"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    Mark all read
                  </button>
                )}
              </div>

              {/* List */}
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/40">
                {notifications.length === 0 ? (
                  <div className="py-8 px-4 text-center">
                    <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500 flex items-center justify-center mx-auto mb-2">
                      <Bell className="w-5 h-5 opacity-40" />
                    </div>
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">No notifications</div>
                    <p className="text-[11px] text-slate-500 mt-0.5">You're all caught up!</p>
                  </div>
                ) : (
                  notifications.map((item) => {
                    const isUnread = !item.isRead;
                    return (
                      <div
                        key={item.id}
                        className={`w-full p-3.5 flex items-start gap-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 group relative ${
                          isUnread ? 'bg-indigo-50/60 dark:bg-indigo-950/20' : ''
                        }`}
                      >
                        <div
                          className="flex-1 flex items-start gap-3 min-w-0 cursor-pointer"
                          onClick={() => handleNotificationClick(item)}
                        >
                          {renderNotificationIcon(item.type)}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1 mb-0.5">
                              <span
                                className={`text-xs truncate ${
                                  isUnread
                                    ? 'font-bold text-slate-900 dark:text-white'
                                    : 'font-medium text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {item.title}
                              </span>
                              <span className="text-[10px] text-slate-400 dark:text-slate-500 flex-shrink-0">
                                {item.time}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                              {item.message}
                            </p>
                          </div>
                        </div>

                        {/* Actions: Unread dot & Remove button */}
                        <div className="flex items-center gap-1 flex-shrink-0 mt-0.5">
                          {isUnread && (
                            <span className="w-2 h-2 rounded-full bg-indigo-500" />
                          )}
                          <button
                            type="button"
                            onClick={(e) => dismissNotification(item.id, e)}
                            title="Remove notification"
                            className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-all"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Footer */}
              <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800/60 bg-slate-50/80 dark:bg-slate-950/30 flex items-center justify-between">
                <span className="text-[10px] text-slate-500">
                  {notifications.length} alert{notifications.length === 1 ? '' : 's'}
                </span>
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={clearAllNotifications}
                    className="text-[11px] text-slate-500 hover:text-rose-500 font-medium flex items-center gap-1 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear all
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Profile Avatar with Dropdown */}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => {
              setDropdownOpen(!dropdownOpen);
              setNotificationsOpen(false);
            }}
            className="w-9 h-9 rounded-xl overflow-hidden bg-gradient-brand flex items-center justify-center text-xs font-bold text-white border border-slate-300 dark:border-slate-700 shadow-sm transition-transform active:scale-95 focus:outline-none ring-2 ring-transparent focus:ring-purple-500/50"
          >
            {user?.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={user.avatarUrl}
                alt={user.fullName || 'User'}
                className="w-full h-full object-cover"
              />
            ) : (
              <span>{getInitials(user?.fullName)}</span>
            )}
          </button>

          {/* User Profile Dropdown Menu */}
          {dropdownOpen && (
            <div className="fixed sm:absolute left-2 right-2 sm:left-auto sm:right-0 top-16 sm:top-auto sm:mt-2 sm:w-64 max-w-xs bg-white dark:bg-[#0e121b] border border-slate-200 dark:border-slate-800 rounded-2xl p-2 shadow-2xl backdrop-blur-xl z-50 animate-in fade-in slide-in-from-top-2 duration-150">
              <div className="px-3 py-2.5 border-b border-slate-100 dark:border-slate-800/80 mb-1">
                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {user?.fullName || 'User'}
                </p>
                {user?.email && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {user.email}
                  </p>
                )}
                <div className="mt-2 flex items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                    <ShieldCheck className="w-3 h-3" />
                    {user?.authProvider === 'google' ? 'Google Account' : 'Authenticated'}
                  </span>
                </div>
              </div>

              <div className="p-1 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    if (onSelectTab) onSelectTab('settings');
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60 rounded-xl transition-colors text-left"
                >
                  <Settings className="w-4 h-4 text-purple-500" />
                  <span>Settings</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    if (onSignOut) onSignOut();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-rose-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 rounded-xl transition-colors text-left"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
