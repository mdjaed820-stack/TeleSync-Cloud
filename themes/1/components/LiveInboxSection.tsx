'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Loader2,
  Megaphone,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Smartphone,
  User,
  Users,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type {
  LiveDialog,
  LiveDialogType,
  LiveMessage,
  LiveSendResult,
  TgAccountPublic,
} from '@/lib/types';
import { ObsidianCard, StatusPulseDot, formatRelativeTime } from './ObsidianMotion';

interface LiveInboxSectionProps {
  token: string;
  accounts: TgAccountPublic[];
  initialAccountId?: string | null;
  onNavigateAccounts: () => void;
}

type DialogFilter = 'all' | LiveDialogType;

function formatMessageTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function LiveInboxSection({
  token,
  accounts,
  initialAccountId,
  onNavigateAccounts,
}: LiveInboxSectionProps) {
  const mtprotoAccounts = useMemo(
    () => accounts.filter((a) => a.account_type === 'mtproto'),
    [accounts]
  );

  const [selectedAccountId, setSelectedAccountId] = useState<string>(() => {
    if (initialAccountId && accounts.some((a) => a.id === initialAccountId)) {
      return initialAccountId;
    }
    return mtprotoAccounts[0]?.id || accounts[0]?.id || '';
  });

  useEffect(() => {
    if (initialAccountId && accounts.some((a) => a.id === initialAccountId)) {
      setSelectedAccountId(initialAccountId);
    }
  }, [initialAccountId, accounts]);

  const effectiveAccountId = useMemo(() => {
    if (selectedAccountId && accounts.some((a) => a.id === selectedAccountId)) {
      return selectedAccountId;
    }
    return mtprotoAccounts[0]?.id || accounts[0]?.id || '';
  }, [selectedAccountId, accounts, mtprotoAccounts]);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === effectiveAccountId) || null,
    [accounts, effectiveAccountId]
  );

  const [dialogs, setDialogs] = useState<LiveDialog[]>([]);
  const [loadingDialogs, setLoadingDialogs] = useState(false);
  const [dialogsError, setDialogsError] = useState<string | null>(null);
  const [dialogFilter, setDialogFilter] = useState<DialogFilter>('all');
  const [dialogSearch, setDialogSearch] = useState('');

  const [selectedDialogId, setSelectedDialogId] = useState<string>('');
  const [manualChatId, setManualChatId] = useState<string>('');
  const [messages, setMessages] = useState<LiveMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);

  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const selectedDialog = useMemo(
    () => dialogs.find((d) => d.id === selectedDialogId) || null,
    [dialogs, selectedDialogId]
  );

  const loadDialogs = useCallback(
    async (accountId: string) => {
      if (!accountId) return;
      const acct = accounts.find((a) => a.id === accountId);
      if (!acct || acct.account_type !== 'mtproto') {
        setDialogs([]);
        setSelectedDialogId('');
        setMessages([]);
        setDialogsError(null);
        return;
      }

      setLoadingDialogs(true);
      setDialogsError(null);
      setSendFeedback(null);
      try {
        const res = await apiRequest<{ ok: boolean; dialogs: LiveDialog[] }>(
          `/api/accounts/${accountId}/dialogs`,
          token,
          {
            method: 'POST',
            body: JSON.stringify({ limit: 50 }),
          }
        );
        const list = res.dialogs || [];
        setDialogs(list);
        setSelectedDialogId((prev) =>
          prev && list.some((d) => d.id === prev) ? prev : list[0]?.id || ''
        );
      } catch (err) {
        setDialogs([]);
        setSelectedDialogId('');
        setMessages([]);
        setDialogsError(
          err instanceof Error ? err.message : 'Unable to load live Telegram dialogs.'
        );
      } finally {
        setLoadingDialogs(false);
      }
    },
    [accounts, token]
  );

  const loadMessages = useCallback(
    async (accountId: string, chatId: string) => {
      if (!accountId || !chatId) return;
      const acct = accounts.find((a) => a.id === accountId);
      if (!acct || acct.account_type !== 'mtproto') return;

      setLoadingMessages(true);
      setMessagesError(null);
      try {
        const res = await apiRequest<{
          ok: boolean;
          chat_id: string;
          messages: LiveMessage[];
        }>(`/api/accounts/${accountId}/messages`, token, {
          method: 'POST',
          body: JSON.stringify({ chatId, limit: 25 }),
        });
        setMessages(res.messages || []);
      } catch (err) {
        setMessages([]);
        setMessagesError(
          err instanceof Error ? err.message : 'Unable to load recent live messages.'
        );
      } finally {
        setLoadingMessages(false);
      }
    },
    [accounts, token]
  );

  useEffect(() => {
    if (effectiveAccountId && activeAccount?.account_type === 'mtproto') {
      void loadDialogs(effectiveAccountId);
    } else {
      setDialogs([]);
      setSelectedDialogId('');
      setMessages([]);
      setDialogsError(null);
    }
  }, [effectiveAccountId, activeAccount?.account_type, loadDialogs]);

  useEffect(() => {
    if (
      effectiveAccountId &&
      activeAccount?.account_type === 'mtproto' &&
      selectedDialogId
    ) {
      void loadMessages(effectiveAccountId, selectedDialogId);
    } else {
      setMessages([]);
      setMessagesError(null);
    }
  }, [effectiveAccountId, activeAccount?.account_type, selectedDialogId, loadMessages]);

  useEffect(() => {
    if (messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, selectedDialogId]);

  const filteredDialogs = useMemo(() => {
    const q = dialogSearch.trim().toLowerCase();
    return dialogs.filter((d) => {
      if (dialogFilter !== 'all' && d.type !== dialogFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.id.toLowerCase().includes(q) ||
        (d.username || '').toLowerCase().includes(q) ||
        d.last_message.toLowerCase().includes(q)
      );
    });
  }, [dialogs, dialogFilter, dialogSearch]);

  async function handleSendInstantMessage(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!effectiveAccountId || sending) return;

    const targetChatId =
      activeAccount?.account_type === 'bot' ? manualChatId.trim() : selectedDialogId;
    const text = draftText.trim();

    if (!targetChatId) {
      setSendFeedback({
        type: 'err',
        text:
          activeAccount?.account_type === 'bot'
            ? 'Enter a target @username or numeric chat ID (e.g. -1001234567890).'
            : 'Select a Telegram group, channel, or chat first.',
      });
      return;
    }
    if (!text) {
      setSendFeedback({ type: 'err', text: 'Type a message before sending.' });
      return;
    }

    setSending(true);
    setSendFeedback(null);
    try {
      const res = await apiRequest<LiveSendResult>(
        `/api/accounts/${effectiveAccountId}/send`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ chatId: targetChatId, text }),
        }
      );

      setDraftText('');
      setSendFeedback({
        type: 'ok',
        text: `Live message delivered to ${targetChatId} (Telegram Msg #${res.telegram_message_id}).`,
      });

      if (activeAccount?.account_type === 'mtproto') {
        const sentEntry: LiveMessage = {
          id: res.telegram_message_id,
          sender: activeAccount.label || 'You',
          is_outgoing: true,
          text,
          date: res.date || new Date().toISOString(),
        };
        setMessages((prev) => [...prev, sentEntry]);
        setDialogs((prev) =>
          prev.map((d) =>
            d.id === targetChatId
              ? { ...d, last_message: text.slice(0, 180), last_message_date: sentEntry.date }
              : d
          )
        );
      }
    } catch (err) {
      setSendFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to deliver live Telegram message.',
      });
    } finally {
      setSending(false);
    }
  }

  function renderDialogIcon(type: LiveDialogType) {
    if (type === 'channel') return <Megaphone className="w-4 h-4 text-cyan-300 shrink-0" />;
    if (type === 'group') return <Users className="w-4 h-4 text-indigo-300 shrink-0" />;
    return <User className="w-4 h-4 text-violet-300 shrink-0" />;
  }

  if (accounts.length === 0) {
    return (
      <ObsidianCard accent="indigo" className="p-8 text-center space-y-4">
        <span className="h-12 w-12 mx-auto rounded-2xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center">
          <MessageSquare className="w-6 h-6" />
        </span>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h2 className="text-base font-semibold text-white">No Telegram accounts connected yet</h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Connect a Phone + OTP personal account in the Accounts tab to browse live Telegram
            groups, read recent messages, and send instant posts directly from your dashboard.
          </p>
        </div>
        <button
          type="button"
          onClick={onNavigateAccounts}
          className="h-10 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
        >
          <Smartphone className="w-4 h-4" />
          Connect Telegram Account
        </button>
      </ObsidianCard>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Account Bar */}
      <ObsidianCard
        accent="cyan"
        className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3 min-w-0">
          <span className="h-10 w-10 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-white">Live Telegram Web Access</h2>
              {activeAccount && (
                <StatusPulseDot
                  variant={activeAccount.status === 'connected' ? 'active' : 'warning'}
                  label={
                    activeAccount.account_type === 'mtproto'
                      ? 'Personal Session'
                      : 'Bot Instant Send'
                  }
                />
              )}
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Browse live groups &amp; channels, inspect recent messages, and send verified posts
              directly via Telegram.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <select
            aria-label="Select Telegram account"
            value={effectiveAccountId}
            onChange={(e) => {
              setSelectedAccountId(e.target.value);
              setSendFeedback(null);
            }}
            className="h-10 px-3 text-xs bg-[#0b0c12] border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
          >
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.label} · {acc.account_type === 'mtproto' ? 'Phone + OTP' : 'Bot'}{' '}
                {acc.telegram_username || acc.phone_masked
                  ? `(${acc.telegram_username || acc.phone_masked})`
                  : ''}
              </option>
            ))}
          </select>

          {activeAccount?.account_type === 'mtproto' && (
            <button
              type="button"
              disabled={loadingDialogs || !effectiveAccountId}
              onClick={() => void loadDialogs(effectiveAccountId)}
              className="h-10 px-3.5 rounded-xl border border-indigo-400/30 bg-indigo-500/15 hover:bg-indigo-500/25 disabled:opacity-60 text-xs font-semibold text-indigo-100 inline-flex items-center justify-center gap-2 whitespace-nowrap active:scale-[0.98] transition-colors"
            >
              {loadingDialogs ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {loadingDialogs ? 'Loading Chats...' : 'Refresh Chats'}
            </button>
          )}
        </div>
      </ObsidianCard>

      {/* Bot Account Direct Send View vs Full Personal Account Live Inbox */}
      {activeAccount?.account_type === 'bot' ? (
        <ObsidianCard accent="indigo" className="p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-400/25 text-xs text-indigo-200 leading-relaxed">
            <Bot className="w-4 h-4 text-indigo-300 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-white">Telegram Bot Direct Sender</p>
              <p className="mt-0.5 text-indigo-200/85">
                Telegram Bots cannot list account chat history. Enter any target group/channel
                <span className="font-mono text-white"> @username</span> or numeric chat ID below
                to send a live message, or switch to a Phone + OTP account above to browse live
                dialogs and read messages.
              </p>
            </div>
          </div>

          <form onSubmit={handleSendInstantMessage} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="bot-direct-chat-id" className="block text-xs font-semibold text-zinc-300">
                Target Chat ID or @username
              </label>
              <input
                id="bot-direct-chat-id"
                type="text"
                value={manualChatId}
                onChange={(e) => setManualChatId(e.target.value)}
                placeholder="-1001928374650 or @your_channel"
                className="w-full h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="bot-direct-message" className="block text-xs font-semibold text-zinc-300">
                Instant Message
              </label>
              <textarea
                id="bot-direct-message"
                rows={4}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="Write a live announcement or test message..."
                className="w-full p-3.5 text-sm bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
              />
            </div>

            {sendFeedback && (
              <div
                role="status"
                className={`p-3 rounded-xl border text-xs font-medium flex items-start gap-2 ${
                  sendFeedback.type === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                {sendFeedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{sendFeedback.text}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={sending || !manualChatId.trim() || !draftText.trim()}
              className="h-11 px-5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-2 active:scale-[0.98] transition-transform"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {sending ? 'Delivering to Telegram...' : 'Send Live Bot Message'}
            </button>
          </form>
        </ObsidianCard>
      ) : (
        /* Two-Pane Live Chat Viewer & Instant Sender */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left Pane: Dialogs List */}
          <ObsidianCard
            accent="indigo"
            className="lg:col-span-5 xl:col-span-4 flex flex-col h-[640px] overflow-hidden"
          >
            <div className="p-3.5 border-b border-white/10 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={dialogSearch}
                  onChange={(e) => setDialogSearch(e.target.value)}
                  placeholder="Search groups, channels, or chats..."
                  aria-label="Search live Telegram chats"
                  className="w-full h-9 pl-9 pr-3 text-xs bg-[#0b0c12] border border-white/10 text-white placeholder:text-zinc-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-4 gap-1 p-1 bg-[#0b0c12] border border-white/10 rounded-xl">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'group', label: 'Groups' },
                    { id: 'channel', label: 'Channels' },
                    { id: 'user', label: 'Direct' },
                  ] as const
                ).map((tab) => {
                  const active = dialogFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDialogFilter(tab.id)}
                      className={`py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-indigo-600/90 text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/5">
              {loadingDialogs ? (
                <div className="p-6 flex flex-col items-center justify-center gap-3 text-center h-full">
                  <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
                  <p className="text-xs font-medium text-zinc-300">
                    Fetching live Telegram dialogs...
                  </p>
                </div>
              ) : dialogsError ? (
                <div className="p-5 space-y-3">
                  <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 leading-relaxed space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{dialogsError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadDialogs(effectiveAccountId)}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-semibold text-white inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Retry
                    </button>
                  </div>
                </div>
              ) : filteredDialogs.length === 0 ? (
                <div className="p-8 text-center space-y-1.5">
                  <p className="text-xs font-semibold text-zinc-300">No matching live chats</p>
                  <p className="text-[11px] text-zinc-500">
                    Try clearing your filter or click Refresh Chats.
                  </p>
                </div>
              ) : (
                filteredDialogs.map((dialog) => {
                  const isSelected = dialog.id === selectedDialogId;
                  return (
                    <button
                      key={dialog.id}
                      type="button"
                      onClick={() => {
                        setSelectedDialogId(dialog.id);
                        setSendFeedback(null);
                      }}
                      className={`w-full p-3.5 text-left transition-colors flex items-start gap-3 ${
                        isSelected
                          ? 'bg-indigo-500/15 border-l-2 border-l-indigo-400'
                          : 'hover:bg-white/[0.035]'
                      }`}
                    >
                      <span className="h-9 w-9 rounded-xl bg-[#0b0c12] border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                        {renderDialogIcon(dialog.type)}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-white truncate">
                            {dialog.title}
                          </p>
                          {dialog.unread_count > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-indigo-500 text-[10px] font-bold text-white tabular-nums shrink-0">
                              {dialog.unread_count > 99 ? '99+' : dialog.unread_count}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {dialog.last_message || dialog.username || `Chat ID ${dialog.id}`}
                        </p>
                        <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-500 font-mono">
                          <span className="truncate">{dialog.id}</span>
                          {dialog.last_message_date && (
                            <span className="shrink-0">
                              {formatRelativeTime(dialog.last_message_date)}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </ObsidianCard>

          {/* Right Pane: Live Message History + Instant Sender */}
          <ObsidianCard
            accent="violet"
            className="lg:col-span-7 xl:col-span-8 flex flex-col h-[640px] overflow-hidden"
          >
            {/* Chat Header */}
            <div className="px-4 py-3.5 border-b border-white/10 bg-[#0b0c12]/70 flex items-center justify-between gap-3">
              {selectedDialog ? (
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-400/25 flex items-center justify-center shrink-0">
                    {renderDialogIcon(selectedDialog.type)}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {selectedDialog.title}
                    </p>
                    <p className="text-[11px] font-mono text-zinc-400 truncate">
                      {selectedDialog.type.toUpperCase()} · {selectedDialog.id}
                      {selectedDialog.username ? ` · ${selectedDialog.username}` : ''}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-zinc-300">Select a chat</p>
                  <p className="text-[11px] text-zinc-500">
                    Choose a group, channel, or dialog from the list to read &amp; send live
                    messages.
                  </p>
                </div>
              )}

              {selectedDialog && (
                <button
                  type="button"
                  disabled={loadingMessages}
                  onClick={() => void loadMessages(effectiveAccountId, selectedDialog.id)}
                  className="h-9 px-3 rounded-xl border border-white/10 bg-[#0f111a] hover:bg-white/5 disabled:opacity-60 text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                >
                  {loadingMessages ? (
                    <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-indigo-400" />
                  )}
                  {loadingMessages ? 'Syncing...' : 'Refresh'}
                </button>
              )}
            </div>

            {/* Message Feed */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#08090d]/60">
              {!selectedDialog ? (
                <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-zinc-500">
                  <MessageSquare className="w-8 h-8 text-zinc-600" />
                  <p className="text-xs font-medium text-zinc-400">
                    Select any live Telegram chat on the left to inspect messages.
                  </p>
                </div>
              ) : loadingMessages ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-center">
                  <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
                  <p className="text-xs font-medium text-zinc-300">
                    Loading latest messages from Telegram...
                  </p>
                </div>
              ) : messagesError ? (
                <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{messagesError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadMessages(effectiveAccountId, selectedDialog.id)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-semibold text-white inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Retry Messages
                  </button>
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center gap-1.5">
                  <p className="text-xs font-semibold text-zinc-300">No recent text messages</p>
                  <p className="text-[11px] text-zinc-500">
                    Send an instant message below to test live delivery in this chat.
                  </p>
                </div>
              ) : (
                <>
                  {messages.map((msg) => {
                    const outgoing = Boolean(msg.is_outgoing);
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${outgoing ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 border space-y-1 ${
                            outgoing
                              ? 'bg-indigo-600/20 border-indigo-400/35 text-indigo-50 rounded-br-sm'
                              : 'bg-[#121420] border-white/10 text-zinc-100 rounded-bl-sm'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3 text-[10px]">
                            <span
                              className={`font-semibold truncate ${
                                outgoing ? 'text-indigo-200' : 'text-cyan-300'
                              }`}
                            >
                              {msg.sender}
                            </span>
                            <span className="font-mono text-zinc-400 shrink-0 tabular-nums">
                              #{msg.id}
                              {msg.date ? ` · ${formatMessageTime(msg.date)}` : ''}
                            </span>
                          </div>
                          <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">
                            {msg.text || '[Empty message]'}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </>
              )}
            </div>

            {/* Instant Message Composer */}
            <form
              onSubmit={handleSendInstantMessage}
              className="p-3.5 border-t border-white/10 bg-[#0b0c12] space-y-2.5"
            >
              {sendFeedback && (
                <div
                  role="status"
                  className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-start gap-2 ${
                    sendFeedback.type === 'ok'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  }`}
                >
                  {sendFeedback.type === 'ok' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  <span>{sendFeedback.text}</span>
                </div>
              )}

              <div className="flex items-end gap-2.5">
                <textarea
                  rows={2}
                  value={draftText}
                  disabled={!selectedDialog || sending}
                  onChange={(e) => setDraftText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void handleSendInstantMessage();
                    }
                  }}
                  placeholder={
                    selectedDialog
                      ? `Write a live message to ${selectedDialog.title}... (Ctrl+Enter to send)`
                      : 'Select a chat above to compose a message...'
                  }
                  className="flex-1 px-3.5 py-2.5 text-xs bg-[#09090b] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 resize-none"
                />
                <button
                  type="submit"
                  disabled={!selectedDialog || sending || !draftText.trim()}
                  className="h-[58px] px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 active:scale-[0.98] transition-transform"
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>{sending ? 'Sending...' : 'Send'}</span>
                </button>
              </div>
            </form>
          </ObsidianCard>
        </div>
      )}
    </div>
  );
}
