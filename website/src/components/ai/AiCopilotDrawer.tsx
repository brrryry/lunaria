'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Sparkles,
  X,
  Send,
  Square,
  Loader2,
  Trash2,
  KeyRound,
  ExternalLink,
  ChevronRight,
  TrendingUp,
  Target,
  ReceiptText,
  ShieldCheck,
  RefreshCw,
  Check,
  Copy,
  AlertCircle,
} from 'lucide-react';

import { apiFetch, apiFetchRaw, ApiError } from '@/lib/apiClient';
import {
  USER_SESSION_KEYS,
  readStorage,
  writeStorage,
  removeStorage,
} from '@/lib/storage';
import {
  CopilotMessage,
  CopilotProposedAction,
  parseSseStream,
  sanitizeHistory,
  sanitizeRestoredMessages,
} from '@/lib/copilotStream';
import { Overlay } from '@/components/ui/Overlay';
import { MarkdownMessage } from '@/components/ai/MarkdownMessage';

type CopilotStatus = 'checking' | 'ready' | 'unconfigured' | 'error';

interface AiCopilotDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  userCurrency?: string;
}

const MAX_INPUT_CHARS = 4000;

const STARTER_PROMPTS = [
  {
    icon: TrendingUp,
    label: 'Net worth & asset breakdown',
    prompt: 'What is my current net worth and account breakdown?',
  },
  {
    icon: Target,
    label: 'Budget status this month',
    prompt: 'How am I doing on my budget this month? Show remaining amounts.',
  },
  {
    icon: ReceiptText,
    label: 'Top expenses last 30 days',
    prompt: 'What are my top 5 largest expenses from the past 30 days?',
  },
  {
    icon: Sparkles,
    label: 'Financial health check',
    prompt: 'Analyze my recent spending patterns and suggest 2-3 areas to optimize.',
  },
];

function formatTimeNow(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AiCopilotDrawer: React.FC<AiCopilotDrawerProps> = ({
  isOpen,
  onClose,
}) => {
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [status, setStatus] = useState<CopilotStatus>('checking');
  const [modelName, setModelName] = useState<string>('gemini-2.5-flash');
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const hasHydratedRef = useRef(false);

  const abortActiveRequest = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort(
        new DOMException('Generation stopped by user', 'AbortError'),
      );
      abortControllerRef.current = null;
    }
  }, []);

  const handleClose = useCallback(() => {
    abortActiveRequest();
    onClose();
  }, [abortActiveRequest, onClose]);

  const checkStatus = useCallback(async () => {
    setStatus('checking');
    try {
      const data = await apiFetch<{ configured?: boolean; model?: string }>(
        '/ai/status',
      );
      if (data?.model) {
        setModelName(data.model);
      }
      setStatus(data?.configured ? 'ready' : 'unconfigured');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      checkStatus();
      const timer = window.setTimeout(() => inputRef.current?.focus(), 150);
      return () => window.clearTimeout(timer);
    }
    abortActiveRequest();
  }, [isOpen, checkStatus, abortActiveRequest]);

  useEffect(() => {
    return () => {
      abortActiveRequest();
    };
  }, [abortActiveRequest]);

  // Restore chat history from sessionStorage
  useEffect(() => {
    const raw = readStorage<unknown>(USER_SESSION_KEYS.copilotChat, [], 'session');
    const restored = sanitizeRestoredMessages(raw);
    if (restored.length > 0) {
      setMessages(restored);
    }
    hasHydratedRef.current = true;
  }, []);

  // Persist chat history to sessionStorage
  useEffect(() => {
    if (!hasHydratedRef.current) return;
    if (messages.length > 0) {
      writeStorage(USER_SESSION_KEYS.copilotChat, messages, 'session');
    } else {
      removeStorage(USER_SESSION_KEYS.copilotChat, 'session');
    }
  }, [messages]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activeTool, isLoading]);

  // Auto-resize textarea height
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [input]);

  const handleClearHistory = () => {
    abortActiveRequest();
    setIsLoading(false);
    setActiveTool(null);
    setMessages([]);
    removeStorage(USER_SESSION_KEYS.copilotChat, 'session');
  };

  const handleCopyMessage = async (messageId: string, text: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessageId(messageId);
      window.setTimeout(() => {
        setCopiedMessageId((prev) => (prev === messageId ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const updateActionState = (
    messageId: string,
    actionId: string,
    patch: Partial<CopilotProposedAction>,
  ) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? {
              ...m,
              proposedActions: (m.proposedActions || []).map((a) =>
                a.actionId === actionId ? { ...a, ...patch } : a,
              ),
            }
          : m,
      ),
    );
  };

  const handleConfirmAction = async (
    messageId: string,
    action: CopilotProposedAction,
  ) => {
    if (!action.endpoint.startsWith('/') || action.endpoint.startsWith('//')) {
      updateActionState(messageId, action.actionId, {
        status: 'error',
        error: 'Invalid action endpoint.',
      });
      return;
    }

    updateActionState(messageId, action.actionId, {
      status: 'applying',
      error: undefined,
    });

    try {
      await apiFetch(action.endpoint, {
        method: action.method,
        body: action.payload,
      });

      updateActionState(messageId, action.actionId, { status: 'applied' });
      if (typeof window !== 'undefined') {
        if (action.tool === 'categorize_transaction') {
          window.dispatchEvent(new CustomEvent('lunaria:transactions_updated'));
        } else if (
          action.tool === 'update_budget_target' ||
          action.tool === 'set_monthly_budget'
        ) {
          window.dispatchEvent(new CustomEvent('lunaria:budget_updated'));
        }
      }
    } catch (err: unknown) {
      const errorMessage =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Network error while applying action.';
      updateActionState(messageId, action.actionId, {
        status: 'error',
        error: errorMessage,
      });
    }
  };

  const handleDismissAction = (messageId: string, actionId: string) => {
    updateActionState(messageId, actionId, { status: 'dismissed' });
  };

  const handleSendMessage = async (textToSend?: string) => {
    const messageContent = (textToSend ?? input).trim();
    if (!messageContent || inFlightRef.current) return;
    if (messageContent.length > MAX_INPUT_CHARS) return;

    inFlightRef.current = true;
    setInput('');

    const historyPayload = sanitizeHistory(messages);
    const now = Date.now();
    const userMsgId = `msg-${now}`;
    const assistantMsgId = `msg-${now + 1}`;
    const timestamp = formatTimeNow();

    const userMessage: CopilotMessage = {
      id: userMsgId,
      role: 'user',
      text: messageContent,
      timestamp,
    };

    const assistantMessage: CopilotMessage = {
      id: assistantMsgId,
      role: 'model',
      text: '',
      timestamp,
    };

    setMessages((prev) => [...prev, userMessage, assistantMessage]);
    setIsLoading(true);
    setActiveTool(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let streamedText = '';
    let receivedProposedAction = false;
    let streamError = false;

    try {
      const res = await apiFetchRaw('/ai/chat', {
        method: 'POST',
        body: {
          message: messageContent,
          history: historyPayload,
        },
        signal: controller.signal,
        timeoutMs: 60000,
      });

      const reader = res.body?.getReader();
      if (reader) {
        await parseSseStream(reader, (event) => {
          if (event.type === 'tool_start') {
            setActiveTool(event.message || `Running ${event.tool || 'tool'}...`);
          } else if (event.type === 'tool_end') {
            setActiveTool('Analyzing results...');
          } else if (
            event.type === 'proposed_action' &&
            event.actionId &&
            event.endpoint &&
            (event.method === 'PATCH' || event.method === 'PUT')
          ) {
            receivedProposedAction = true;
            const proposed: CopilotProposedAction = {
              actionId: event.actionId,
              tool: event.tool || '',
              summary: event.summary || '',
              endpoint: event.endpoint,
              method: event.method,
              payload: event.payload || {},
              status: 'pending',
            };
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      proposedActions: [...(m.proposedActions || []), proposed],
                    }
                  : m,
              ),
            );
          } else if (event.type === 'chunk' && event.text) {
            setActiveTool(null);
            streamedText += event.text;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, text: streamedText } : m,
              ),
            );
          } else if (event.type === 'error') {
            setActiveTool(null);
            streamError = true;
            const errNotice = event.message || 'An unexpected error occurred.';
            streamedText = streamedText
              ? `${streamedText}\n\n⚠️ *${errNotice}*`
              : `⚠️ **Error:** ${errNotice}`;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      text: streamedText,
                      isError: true,
                      failedPrompt: messageContent,
                    }
                  : m,
              ),
            );
          } else if (event.type === 'done') {
            setActiveTool(null);
          }
        });
      }

      if (!streamedText.trim() && !receivedProposedAction && !streamError) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId && !m.text.trim()
              ? { ...m, text: 'Done! Let me know if you need any further details.' }
              : m,
          ),
        );
      }
    } catch (err: unknown) {
      let friendlyError = 'Could not reach server.';
      if (err instanceof DOMException && err.name === 'TimeoutError') {
        friendlyError = 'Request timed out. Please try again.';
      } else if (err instanceof Error && err.name === 'TimeoutError') {
        friendlyError = 'Request timed out. Please try again.';
      } else if (
        (err instanceof DOMException || err instanceof Error) &&
        err.name === 'AbortError'
      ) {
        friendlyError = 'Generation stopped.';
      } else if (err instanceof ApiError) {
        friendlyError = err.message;
      } else if (err instanceof Error && err.message) {
        friendlyError = err.message;
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                text: streamedText.trim()
                  ? `${streamedText}\n\n*${friendlyError}*`
                  : friendlyError,
                isError: true,
                failedPrompt: messageContent,
              }
            : m,
        ),
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      inFlightRef.current = false;
      setIsLoading(false);
      setActiveTool(null);
    }
  };

  const handleKeyDownInput = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const statusDotClass =
    status === 'ready'
      ? 'bg-emerald-500 animate-pulse'
      : status === 'unconfigured'
        ? 'bg-amber-500'
        : status === 'error'
          ? 'bg-rose-500'
          : 'bg-slate-400 animate-pulse';

  const statusLabel =
    status === 'ready'
      ? 'Ready & connected'
      : status === 'unconfigured'
        ? 'API Key needed'
        : status === 'error'
          ? 'Connection issue'
          : 'Checking status...';

  return (
    <Overlay
      open={isOpen}
      onClose={handleClose}
      variant="drawer-right"
      titleId="copilot-drawer-title"
      maxWidthClass="max-w-md"
    >
      <div className="flex flex-col h-full w-full bg-white dark:bg-[#0c0f17] border-l border-slate-200/80 dark:border-slate-800/80 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/40 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-purple-600 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-purple-500/25 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  id="copilot-drawer-title"
                  className="text-base font-bold text-slate-900 dark:text-white tracking-tight truncate"
                >
                  Lunaria Copilot
                </h2>
                <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-purple-500/10 dark:bg-purple-500/20 text-purple-600 dark:text-purple-300 border border-purple-500/20 shrink-0">
                  {modelName}
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                <span className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass}`} />
                <span className="truncate">{statusLabel}</span>
                <span className="mx-1">•</span>
                <ShieldCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">Confirmation Required</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearHistory}
                title="Clear conversation"
                aria-label="Clear conversation"
                className="p-2 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              title="Close (ESC)"
              aria-label="Close Copilot"
              className="p-2 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* API Key Missing Notice */}
        {status === 'unconfigured' && (
          <div className="mx-5 mt-4 p-4 rounded-xl bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent border border-amber-500/30">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 flex items-center justify-center text-amber-500 shrink-0 mt-0.5">
                <KeyRound className="w-4 h-4" />
              </div>
              <div className="flex-1 text-xs min-w-0">
                <h4 className="font-semibold text-slate-900 dark:text-white mb-1">
                  Gemini API Key Required
                </h4>
                <p className="text-slate-600 dark:text-slate-400 mb-2 leading-relaxed">
                  To activate your AI Financial Copilot, add your Google Gemini
                  key to your root{' '}
                  <code className="px-1.5 py-0.5 bg-slate-200 dark:bg-slate-800 rounded font-mono text-[11px]">
                    .env
                  </code>{' '}
                  file:
                </p>
                <div className="p-2 rounded bg-slate-900 text-slate-200 font-mono text-[11px] select-all mb-2.5 overflow-x-auto">
                  GEMINI_API_KEY=your_key_here
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <a
                    href="https://aistudio.google.com/app/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-purple-600 dark:text-purple-400 hover:underline"
                  >
                    <span>Get a free key from Google AI Studio</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    onClick={checkStatus}
                    className="inline-flex items-center gap-1 font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Check again</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Status Error Notice */}
        {status === 'error' && (
          <div className="mx-5 mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Could not verify Copilot status.</span>
            </div>
            <button
              type="button"
              onClick={checkStatus}
              className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-300 hover:underline shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Message Thread */}
        <div
          aria-live="polite"
          className="flex-1 overflow-y-auto overflow-x-hidden p-5 space-y-4"
        >
          {messages.length === 0 ? (
            <div className="h-full flex flex-col justify-center items-center text-center px-4 max-w-md mx-auto">
              <div className="w-14 h-14 rounded-2xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-600 dark:text-purple-400 mb-4 shadow-xl shadow-purple-500/10">
                <Sparkles className="w-7 h-7" />
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">
                Your Personal Financial Intelligence
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
                Ask about account balances, spending trends, monthly budgets, or
                have me recategorize transactions on the fly.
              </p>

              <div className="w-full space-y-2 text-left">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 px-1">
                  Suggested Questions
                </span>
                {STARTER_PROMPTS.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSendMessage(item.prompt)}
                      className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 hover:border-purple-500/40 hover:bg-purple-500/5 dark:hover:bg-purple-500/5 transition-all text-xs font-medium text-slate-700 dark:text-slate-300 group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            messages.map((m) => {
              const isUser = m.role === 'user';
              const isCopied = copiedMessageId === m.id;

              return (
                <div
                  key={m.id}
                  className={`flex gap-3 min-w-0 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && (
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-purple-600 to-indigo-600 flex items-center justify-center text-white shrink-0 shadow-md shadow-purple-500/20 text-xs">
                      <Sparkles className="w-4 h-4" />
                    </div>
                  )}

                  <div
                    className={`max-w-[85%] min-w-0 break-words overflow-x-hidden rounded-2xl p-4 text-sm leading-relaxed ${
                      isUser
                        ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-md shadow-purple-500/15'
                        : 'bg-slate-50 dark:bg-[#131722] border border-slate-200/80 dark:border-slate-800/80 text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap break-words">{m.text}</p>
                    ) : (
                      <div className="min-w-0">
                        {m.text ? (
                          <MarkdownMessage content={m.text} />
                        ) : !m.proposedActions?.length ? (
                          <div className="flex items-center gap-2 text-slate-400 py-1">
                            <Loader2 className="w-4 h-4 animate-spin text-purple-500" />
                            <span className="text-xs">Thinking...</span>
                          </div>
                        ) : null}

                        {m.proposedActions && m.proposedActions.length > 0 && (
                          <div className="mt-3 space-y-2">
                            {m.proposedActions.map((action) => (
                              <div
                                key={action.actionId}
                                className="rounded-xl border border-purple-500/30 bg-white dark:bg-[#0c0f17] p-3 text-xs"
                              >
                                <p className="font-medium text-slate-800 dark:text-slate-100 leading-snug">
                                  {action.summary}
                                </p>
                                {action.status === 'error' && action.error && (
                                  <div className="mt-1.5 flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                    <span>{action.error}</span>
                                  </div>
                                )}
                                <div className="mt-2.5 flex items-center gap-2">
                                  {action.status === 'applied' ? (
                                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                                      <Check className="w-3.5 h-3.5" />
                                      Applied
                                    </span>
                                  ) : action.status === 'dismissed' ? (
                                    <span className="text-slate-400 font-medium">
                                      Dismissed
                                    </span>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        disabled={action.status === 'applying'}
                                        onClick={() =>
                                          handleConfirmAction(m.id, action)
                                        }
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-medium disabled:opacity-50"
                                      >
                                        {action.status === 'applying' && (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        )}
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        disabled={action.status === 'applying'}
                                        onClick={() =>
                                          handleDismissAction(m.id, action.actionId)
                                        }
                                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium disabled:opacity-50"
                                      >
                                        Dismiss
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div
                      className={`flex items-center gap-2 mt-2 ${
                        isUser ? 'justify-end' : 'justify-between'
                      }`}
                    >
                      <span
                        className={`text-[10px] ${
                          isUser ? 'text-purple-200' : 'text-slate-400'
                        }`}
                      >
                        {m.timestamp}
                      </span>

                      {!isUser && (
                        <div className="flex items-center gap-2">
                          {m.isError && m.failedPrompt && !isLoading && (
                            <button
                              type="button"
                              onClick={() => handleSendMessage(m.failedPrompt)}
                              aria-label="Retry message"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-purple-600 dark:text-purple-400 hover:underline"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Retry</span>
                            </button>
                          )}
                          {m.text.trim() && !m.isError && (
                            <button
                              type="button"
                              onClick={() => handleCopyMessage(m.id, m.text)}
                              aria-label={isCopied ? 'Copied message' : 'Copy message'}
                              className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-500" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {/* Active Tool Execution Indicator */}
          {activeTool && (
            <div
              role="status"
              className="flex items-center gap-2.5 p-3 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-600 dark:text-purple-300 text-xs font-medium animate-pulse"
            >
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{activeTool}</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <div className="p-4 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/40 backdrop-blur-md">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="flex items-end gap-2 bg-white dark:bg-[#0c0f17] border border-slate-200 dark:border-slate-800 rounded-2xl p-2 shadow-sm focus-within:border-purple-500/60 focus-within:ring-2 focus-within:ring-purple-500/15 transition-all"
          >
            <textarea
              ref={inputRef}
              rows={1}
              maxLength={MAX_INPUT_CHARS}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDownInput}
              aria-label="Message Lunaria Copilot"
              placeholder="Ask Lunaria about your finances or budgets..."
              className="flex-1 max-h-32 min-h-[36px] bg-transparent resize-none border-0 px-2 py-1.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
            />
            {isLoading ? (
              <button
                type="button"
                onClick={abortActiveRequest}
                aria-label="Stop generating"
                title="Stop generating"
                className="w-9 h-9 rounded-xl bg-rose-600 hover:bg-rose-500 flex items-center justify-center text-white shadow-sm transition-all shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label="Send message"
                title="Send (Enter)"
                className="w-9 h-9 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 flex items-center justify-center text-white disabled:opacity-40 disabled:cursor-not-allowed hover:shadow-lg hover:shadow-purple-500/25 transition-all shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </form>
          <div className="flex items-center justify-between mt-2 px-1 text-[11px] text-slate-400">
            <span>Enter to send • Shift+Enter for new line</span>
            <div className="flex items-center gap-2">
              <span
                className={
                  input.length >= MAX_INPUT_CHARS
                    ? 'text-rose-500 font-medium'
                    : ''
                }
              >
                {input.length}/{MAX_INPUT_CHARS}
              </span>
              <span className="font-mono">⌘K</span>
            </div>
          </div>
        </div>
      </div>
    </Overlay>
  );
};
