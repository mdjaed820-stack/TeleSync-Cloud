'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  Clock,
  Edit3,
  FolderPlus,
  Folders,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import {
  ALL_WEEKDAYS,
  TIMEZONE_OPTIONS,
  WEEKDAY_LABELS,
  evaluateQuietHoursWindow,
  formatIntervalLabel,
  formatTime12h,
  getShortTimezoneTag,
} from '@/lib/spintax';
import {
  isPrivateChannelRef,
  parseTelegramSourceInput,
} from '@/lib/telegram-source';
import type {
  AutopostTask,
  DispatchMode,
  GroupFolder,
  LiveFolderSyncResult,
  LiveTelegramGroup,
  MediaType,
  PostButton,
  PostTemplate,
  ScheduleType,
  SourceType,
  TargetGroup,
  TelegramChatFolder,
  TgAccountPublic,
  UserProfile,
  WeekdayKey,
} from '@/lib/types';
import { ObsidianCard, ScrollReveal, StatusPulseDot } from './ObsidianMotion';
import PostPreviewCard from './PostPreviewCard';

interface TasksSectionProps {
  token: string;
  user: UserProfile;
  accounts: TgAccountPublic[];
  tasks: AutopostTask[];
  templates: PostTemplate[];
  openCreateModal: boolean;
  prefillTemplate: PostTemplate | null;
  onCloseCreateModal: () => void;
  onOpenCreateModal: () => void;
  onClearPrefillTemplate: () => void;
  onRefresh: () => Promise<void>;
}

const INTERVAL_OPTIONS = [
  { minutes: 5, label: '5m' },
  { minutes: 15, label: '15m' },
  { minutes: 30, label: '30m' },
  { minutes: 60, label: '1h' },
  { minutes: 360, label: '6h' },
  { minutes: 1440, label: '24h' },
];

const DEFAULT_SAMPLE_TEMPLATE =
  '{Hi|Hello|Hey} everyone! Check out today’s {latest|fresh|new} update right here.';

export default function TasksSection({
  token,
  user,
  accounts,
  tasks,
  templates,
  openCreateModal,
  prefillTemplate,
  onCloseCreateModal,
  onOpenCreateModal,
  onClearPrefillTemplate,
  onRefresh,
}: TasksSectionProps) {
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [templateId, setTemplateId] = useState<string>('');
  const [name, setName] = useState('');
  const [sourceType, setSourceType] = useState<SourceType>('channel');
  const [sourceRef, setSourceRef] = useState('@my_source_channel');
  const [sourceMessageId, setSourceMessageId] = useState('');
  const [mode, setMode] = useState<DispatchMode>('copy');
  const [messageTemplate, setMessageTemplate] = useState(DEFAULT_SAMPLE_TEMPLATE);
  const [mediaType, setMediaType] = useState<MediaType>('none');
  const [mediaUrl, setMediaUrl] = useState('');
  const [buttons, setButtons] = useState<PostButton[]>([]);
  const [btnLabel, setBtnLabel] = useState('');
  const [btnUrl, setBtnUrl] = useState('');

  const [spintaxEnabled, setSpintaxEnabled] = useState(true);
  const [scheduleType, setScheduleType] = useState<ScheduleType>('interval');
  const [intervalMinutes, setIntervalMinutes] = useState(
    Math.max(15, user.plan?.min_interval_minutes ?? 15)
  );
  const [dailyTime, setDailyTime] = useState('14:30');
  const [antiBanMinSec, setAntiBanMinSec] = useState(3);
  const [antiBanMaxSec, setAntiBanMaxSec] = useState(12);

  // Smart Quiet Hours & Active Days
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(true);
  const [activeStartTime, setActiveStartTime] = useState('09:00');
  const [activeEndTime, setActiveEndTime] = useState('23:30');
  const [scheduleTimezone, setScheduleTimezone] = useState('Asia/Dhaka');
  const [activeDays, setActiveDays] = useState<WeekdayKey[]>([...ALL_WEEKDAYS]);

  const [floodWaitPause, setFloodWaitPause] = useState(true);
  const [sandboxMode, setSandboxMode] = useState(false);
  const [groupChatId, setGroupChatId] = useState('');
  const [groupTitle, setGroupTitle] = useState('');
  const [groups, setGroups] = useState<Array<{ chatId: string; title: string }>>([
    { chatId: '-1001928374650', title: 'Community Deals Group' },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [retryingGroupId, setRetryingGroupId] = useState<string | null>(null);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
    retryAction?: () => void;
  } | null>(null);

  // Saved & Live Chat Folders state
  const [savedFolders, setSavedFolders] = useState<GroupFolder[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [syncingLive, setSyncingLive] = useState(false);
  const [liveGroups, setLiveGroups] = useState<LiveTelegramGroup[]>([]);
  const [liveFolders, setLiveFolders] = useState<TelegramChatFolder[]>([]);
  const [showLivePanel, setShowLivePanel] = useState(false);
  const [selectedLiveIds, setSelectedLiveIds] = useState<string[]>([]);
  const [newFolderName, setNewFolderName] = useState('');
  const [savingFolder, setSavingFolder] = useState(false);
  const [importingFolderId, setImportingFolderId] = useState<string | null>(null);
  const [folderFeedback, setFolderFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
    retryAction?: () => void;
  } | null>(null);

  const selectedAccountId = accountId || accounts[0]?.id || '';
  const selectedAccountObj = accounts.find((a) => a.id === selectedAccountId) || null;
  const minAllowedInterval = user.role === 'admin' ? 5 : user.plan?.min_interval_minutes ?? 15;
  const maxGroups = user.plan?.max_groups_per_task ?? 5;

  const loadFolders = useCallback(async () => {
    setLoadingFolders(true);
    try {
      const res = await apiRequest<{ folders: GroupFolder[] }>('/api/folders', token);
      setSavedFolders(res.folders || []);
    } catch {
      // Non-blocking
    } finally {
      setLoadingFolders(false);
    }
  }, [token]);

  useEffect(() => {
    if (!openCreateModal) return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadFolders();
    });
    return () => {
      active = false;
    };
  }, [openCreateModal, loadFolders]);

  useEffect(() => {
    if (!prefillTemplate || !openCreateModal) return;
    const timer = window.setTimeout(() => {
      setEditingTaskId(null);
      setTemplateId(prefillTemplate.id);
      setName(`${prefillTemplate.name} Campaign`);
      setMessageTemplate(prefillTemplate.body_template);
      setMediaType(prefillTemplate.media_type);
      setMediaUrl(prefillTemplate.media_url);
      setButtons(prefillTemplate.buttons);
      setMode('copy');
      onClearPrefillTemplate();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [prefillTemplate, openCreateModal, onClearPrefillTemplate]);

  function resetDrawerForm() {
    setEditingTaskId(null);
    setTemplateId('');
    setName('');
    setSourceType('channel');
    setSourceRef('@my_source_channel');
    setSourceMessageId('');
    setMode('copy');
    setMessageTemplate(DEFAULT_SAMPLE_TEMPLATE);
    setMediaType('none');
    setMediaUrl('');
    setButtons([]);
    setBtnLabel('');
    setBtnUrl('');
    setSpintaxEnabled(true);
    setIntervalMinutes(Math.max(15, minAllowedInterval));
    setAntiBanMinSec(3);
    setAntiBanMaxSec(12);
    setQuietHoursEnabled(true);
    setActiveStartTime('09:00');
    setActiveEndTime('23:30');
    setScheduleTimezone('Asia/Dhaka');
    setActiveDays([...ALL_WEEKDAYS]);
    setFloodWaitPause(true);
    setSandboxMode(true);
    setGroups([{ chatId: '-1001928374650', title: 'Community Deals Group' }]);
  }

  function handleOpenNewDrawer() {
    resetDrawerForm();
    onOpenCreateModal();
  }

  function handleOpenEditDrawer(task: AutopostTask) {
    setEditingTaskId(task.id);
    setAccountId(task.account_id);
    setTemplateId(task.template_id || '');
    setName(task.name);
    setSourceType(task.source_type);
    setSourceRef(task.source_ref);
    setSourceMessageId(task.source_message_id ? String(task.source_message_id) : '');
    setMode(task.mode);
    setMessageTemplate(task.message_template);
    setMediaType(task.media_type || 'none');
    setMediaUrl(task.media_url || '');
    setButtons(task.buttons || []);
    setSpintaxEnabled(task.spintax_enabled === 1);
    setScheduleType(task.schedule_type || 'interval');
    setIntervalMinutes(task.interval_minutes);
    setDailyTime(task.daily_time || '14:30');
    setAntiBanMinSec(task.anti_ban_min_sec);
    setAntiBanMaxSec(task.anti_ban_max_sec);
    setQuietHoursEnabled(task.quiet_hours_enabled === 1);
    setActiveStartTime(task.active_start_time || '09:00');
    setActiveEndTime(task.active_end_time || '23:30');
    setScheduleTimezone(task.schedule_timezone || 'Asia/Dhaka');
    setActiveDays(task.active_days?.length ? task.active_days : [...ALL_WEEKDAYS]);
    setFloodWaitPause(task.flood_wait_pause === 1);
    setSandboxMode(false);
    setGroups(task.groups.map((g) => ({ chatId: g.chat_id, title: g.title })));
    onOpenCreateModal();
  }

  function handleApplyTemplateSelect(tplId: string) {
    setTemplateId(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setMessageTemplate(tpl.body_template);
    setMediaType(tpl.media_type);
    setMediaUrl(tpl.media_url);
    setButtons(tpl.buttons);
    if (!name.trim()) {
      setName(`${tpl.name} Schedule`);
    }
  }

  function toggleWeekday(day: WeekdayKey) {
    setActiveDays((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((d) => d !== day) : prev;
      }
      return [...prev, day];
    });
  }

  function handleAddGroup() {
    const cleanId = groupChatId.trim();
    if (!cleanId) return;
    if (groups.length >= maxGroups) {
      setFeedback({
        type: 'err',
        text: `Your plan allows up to ${maxGroups} destination groups per task.`,
      });
      return;
    }
    const cleanTitle = groupTitle.trim() || cleanId;
    setGroups((prev) => [...prev, { chatId: cleanId, title: cleanTitle }]);
    setGroupChatId('');
    setGroupTitle('');
  }

  function applyGroupsIntoTask(incoming: LiveTelegramGroup[], sourceLabel: string) {
    const existingIds = new Set(groups.map((g) => g.chatId));
    const merged = [...groups];
    let added = 0;
    let capped = false;
    for (const item of incoming) {
      if (existingIds.has(item.id)) continue;
      if (merged.length >= maxGroups) {
        capped = true;
        break;
      }
      existingIds.add(item.id);
      merged.push({ chatId: item.id, title: item.title });
      added += 1;
    }
    setGroups(merged);
    setFolderFeedback({
      type: capped ? 'err' : 'ok',
      text: capped
        ? `Added ${added} group(s) from "${sourceLabel}" (plan cap of ${maxGroups} reached).`
        : added > 0
          ? `Loaded ${added} group(s) from "${sourceLabel}".`
          : `All groups from "${sourceLabel}" are already in this task.`,
    });
  }

  async function handleSyncLiveInDrawer() {
    if (!selectedAccountId || syncingLive) return;
    setSyncingLive(true);
    setShowLivePanel(true);
    setFolderFeedback(null);
    try {
      const res = await apiRequest<LiveFolderSyncResult>(
        `/api/accounts/${selectedAccountId}/sync-folders`,
        token,
        { method: 'POST' }
      );
      setLiveGroups(res.groups || []);
      setLiveFolders(res.folders || []);
      setSelectedLiveIds([]);
      setFolderFeedback({
        type: 'ok',
        text:
          res.message ||
          `Synced ${res.groups?.length || 0} live group(s) and ${res.folders?.length || 0} folder(s).`,
      });
    } catch (err) {
      setFolderFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to sync live groups and folders.',
        retryAction: () => void handleSyncLiveInDrawer(),
      });
    } finally {
      setSyncingLive(false);
    }
  }

  async function handleImportLiveFolderInDrawer(folder: TelegramChatFolder) {
    if (!selectedAccountId || importingFolderId || folder.groups.length === 0) return;
    setImportingFolderId(folder.id);
    setFolderFeedback(null);
    try {
      const res = await apiRequest<{ folder: GroupFolder }>('/api/folders', token, {
        method: 'POST',
        body: JSON.stringify({
          accountId: selectedAccountId,
          name: folder.title,
          sourceType: 'telegram',
          groups: folder.groups,
        }),
      });
      setSavedFolders((prev) => [res.folder, ...prev]);
      applyGroupsIntoTask(folder.groups, folder.title);
    } catch (err) {
      setFolderFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to import folder.',
        retryAction: () => void handleImportLiveFolderInDrawer(folder),
      });
    } finally {
      setImportingFolderId(null);
    }
  }

  async function handleSaveCustomFolderInDrawer() {
    if (!selectedAccountId || savingFolder) return;
    const cleanName = newFolderName.trim();
    const chosen = liveGroups.filter((g) => selectedLiveIds.includes(g.id));
    if (!cleanName || chosen.length === 0) {
      setFolderFeedback({
        type: 'err',
        text: 'Enter a folder name and select at least one live group.',
      });
      return;
    }
    setSavingFolder(true);
    setFolderFeedback(null);
    try {
      const res = await apiRequest<{ folder: GroupFolder }>('/api/folders', token, {
        method: 'POST',
        body: JSON.stringify({
          accountId: selectedAccountId,
          name: cleanName,
          sourceType: 'custom',
          groups: chosen,
        }),
      });
      setSavedFolders((prev) => [res.folder, ...prev]);
      setNewFolderName('');
      setSelectedLiveIds([]);
      applyGroupsIntoTask(chosen, cleanName);
    } catch (err) {
      setFolderFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save custom folder.',
      });
    } finally {
      setSavingFolder(false);
    }
  }

  function handleAddButton() {
    const label = btnLabel.trim();
    const url = btnUrl.trim();
    if (!label || !url) return;
    if (!url.startsWith('https://') && !url.startsWith('http://')) {
      setFeedback({ type: 'err', text: 'Button link must start with https:// or http://' });
      return;
    }
    if (buttons.length >= 6) return;
    setButtons((prev) => [...prev, { label, url }]);
    setBtnLabel('');
    setBtnUrl('');
  }

  function handleSourceRefInput(nextVal: string) {
    const parsed = parseTelegramSourceInput(nextVal, sourceMessageId);
    if (parsed.parsedFromLink) {
      setSourceRef(parsed.sourceRef);
      if (parsed.sourceMessageId) {
        setSourceMessageId(String(parsed.sourceMessageId));
      }
      if (messageTemplate.trim() === DEFAULT_SAMPLE_TEMPLATE) {
        setMessageTemplate('');
      }
      return;
    }
    setSourceRef(nextVal);
  }

  function handleSourceMessageInput(nextVal: string) {
    const parsed = parseTelegramSourceInput(sourceRef, nextVal);
    if (parsed.parsedFromLink) {
      if (parsed.sourceRef) {
        setSourceRef(parsed.sourceRef);
      }
      setSourceMessageId(parsed.sourceMessageId ? String(parsed.sourceMessageId) : nextVal);
      if (messageTemplate.trim() === DEFAULT_SAMPLE_TEMPLATE) {
        setMessageTemplate('');
      }
      return;
    }
    setSourceMessageId(nextVal);
    if (
      nextVal.trim() &&
      /^\d+$/.test(nextVal.trim()) &&
      messageTemplate.trim() === DEFAULT_SAMPLE_TEMPLATE
    ) {
      setMessageTemplate('');
    }
  }

  async function handleSaveTask(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!selectedAccountId) {
      setFeedback({ type: 'err', text: 'Connect a Telegram account slot first.' });
      return;
    }
    if (groups.length === 0) {
      setFeedback({ type: 'err', text: 'Add at least one destination Telegram group.' });
      return;
    }

    const parsedSource =
      sourceType === 'saved_messages'
        ? {
            sourceRef: 'me',
            sourceMessageId: parseTelegramSourceInput('me', sourceMessageId).sourceMessageId,
            parsedFromLink: false,
            isPrivateChannel: false,
          }
        : parseTelegramSourceInput(sourceRef, sourceMessageId);

    if (
      sourceType !== 'saved_messages' &&
      !parsedSource.sourceMessageId &&
      !messageTemplate.trim() &&
      !(mediaType !== 'none' && mediaUrl.trim())
    ) {
      setFeedback({
        type: 'err',
        text: 'Provide a valid Message ID or Telegram post link (e.g. https://t.me/c/4398589004/12), or enter custom message text.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        accountId: selectedAccountId,
        templateId: templateId || null,
        name,
        sourceType,
        sourceRef: sourceType === 'saved_messages' ? 'me' : parsedSource.sourceRef || sourceRef,
        sourceMessageId: parsedSource.sourceMessageId,
        mode,
        messageTemplate,
        mediaType,
        mediaUrl: mediaType === 'none' ? '' : mediaUrl,
        buttons,
        spintaxEnabled,
        scheduleType,
        intervalMinutes,
        dailyTime: scheduleType === 'daily_time' ? dailyTime : null,
        antiBanMinSec,
        antiBanMaxSec,
        quietHoursEnabled,
        activeStartTime,
        activeEndTime,
        scheduleTimezone,
        activeDays,
        floodWaitPause,
        sandboxMode,
        groups,
      };

      if (editingTaskId) {
        await apiRequest(`/api/tasks/${editingTaskId}`, token, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'ok', text: `Updated schedule "${name}".` });
      } else {
        await apiRequest('/api/tasks', token, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'ok', text: `Auto-post task "${name}" scheduled and active.` });
      }
      resetDrawerForm();
      onCloseCreateModal();
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save auto-post task.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(task: AutopostTask) {
    setTogglingId(task.id);
    setFeedback(null);
    try {
      const res = await apiRequest<{ status: string }>(`/api/tasks/${task.id}/toggle`, token, {
        method: 'POST',
      });
      setFeedback({
        type: 'ok',
        text: `${task.name} is now ${res.status === 'active' ? 'active' : 'paused'}.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update task state.',
      });
    } finally {
      setTogglingId(null);
    }
  }

  async function handleRunNow(task: AutopostTask) {
    setRunningId(task.id);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        outcome: {
          sent: number;
          failed: number;
          floodWaitTriggered: boolean;
          autoPausedGroups: number;
        };
      }>(`/api/tasks/${task.id}/run`, token, { method: 'POST' });
      const { sent, failed, floodWaitTriggered, autoPausedGroups } = res.outcome;
      setFeedback({
        type: failed > 0 || floodWaitTriggered ? 'err' : 'ok',
        text:
          autoPausedGroups > 0
            ? `${task.name}: ${sent} delivered, ${failed} failed (${autoPausedGroups} target group auto-paused for protection).`
            : floodWaitTriggered
              ? `${task.name} paused due to Slow Mode / Flood-Wait (${sent} delivered).`
              : `${task.name} dispatched: ${sent} delivered, ${failed} failed.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to dispatch task.',
      });
    } finally {
      setRunningId(null);
    }
  }

  async function handleRetryGroup(task: AutopostTask, group: TargetGroup) {
    setRetryingGroupId(group.id);
    setFeedback(null);
    try {
      const res = await apiRequest<{ outcome: { sent: number; failed: number } }>(
        `/api/tasks/${task.id}/groups/${group.id}/retry`,
        token,
        { method: 'POST' }
      );
      setFeedback({
        type: res.outcome.sent > 0 ? 'ok' : 'err',
        text:
          res.outcome.sent > 0
            ? `Re-enabled "${group.title}" and delivered a fresh test post — group is Healthy.`
            : `Retry to "${group.title}" failed again. Review the recovery tip below.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to retry target group.',
      });
    } finally {
      setRetryingGroupId(null);
    }
  }

  async function handleDelete(task: AutopostTask) {
    if (deletingId) return;
    setDeletingId(task.id);
    setFeedback(null);
    try {
      await apiRequest(`/api/tasks/${task.id}`, token, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: `Deleted task "${task.name}".` });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete task.',
      });
    } finally {
      setDeletingId(null);
    }
  }

  const validSelectedIds = useMemo(() => {
    const taskIdSet = new Set(tasks.map((t) => t.id));
    return selectedTaskIds.filter((id) => taskIdSet.has(id));
  }, [selectedTaskIds, tasks]);

  const allTasksSelected = tasks.length > 0 && validSelectedIds.length === tasks.length;

  function toggleSelectTask(taskId: string) {
    setSelectedTaskIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId]
    );
  }

  function toggleSelectAllTasks() {
    if (allTasksSelected) {
      setSelectedTaskIds([]);
    } else {
      setSelectedTaskIds(tasks.map((t) => t.id));
    }
  }

  async function handleBulkAction(action: 'pause' | 'resume' | 'delete') {
    if (validSelectedIds.length === 0 || bulkLoading) return;
    setBulkLoading(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; action: string; affected: number }>(
        '/api/tasks/bulk',
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            action,
            taskIds: validSelectedIds,
          }),
        }
      );
      setSelectedTaskIds([]);
      const verb =
        action === 'pause' ? 'Paused' : action === 'resume' ? 'Resumed' : 'Deleted';
      setFeedback({
        type: 'ok',
        text: `${verb} ${res.affected} selected task${res.affected === 1 ? '' : 's'}.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : `Unable to ${action} selected tasks.`,
      });
    } finally {
      setBulkLoading(false);
    }
  }

  const quietSummary = quietHoursEnabled
    ? `Active ${formatTime12h(activeStartTime)} – ${formatTime12h(activeEndTime)} ${getShortTimezoneTag(scheduleTimezone)} · ${activeDays.length === 7 ? 'Every day' : activeDays.map((d) => WEEKDAY_LABELS[d]).join(', ')}`
    : '24/7 continuous posting (Quiet Hours off)';

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">Auto-Post Schedules</h2>
          <p className="text-xs text-zinc-400 tabular-nums mt-0.5">
            {tasks.length} of {user.plan?.max_tasks ?? 2} tasks configured on{' '}
            {user.plan?.name ?? 'Starter Free'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenNewDrawer}
          className="px-4 py-2.5 min-h-[44px] rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 active:scale-[0.98] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-transform whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Create Auto-Post Task
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          <span>{feedback.text}</span>
          {feedback.type === 'err' && feedback.retryAction && (
            <button
              type="button"
              onClick={feedback.retryAction}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-semibold text-white inline-flex items-center gap-1 shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              Retry
            </button>
          )}
        </div>
      )}

      {/* Task List */}
      {tasks.length === 0 ? (
        <ObsidianCard accent="indigo" className="p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-white">No auto-post tasks configured</p>
          <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
            Set up Smart Quiet Hours, preview randomized Spintax posts live, attach saved templates,
            and monitor every destination group’s delivery health automatically.
          </p>
          <button
            type="button"
            onClick={handleOpenNewDrawer}
            className="mt-1 px-4 py-2.5 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98] text-white text-xs font-semibold inline-flex items-center gap-2 transition-transform"
          >
            <Plus className="w-4 h-4" />
            Create First Task
          </button>
        </ObsidianCard>
      ) : (
        <div className="space-y-3">
          {/* Bulk Selection Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#0f111a] border border-white/10 px-4 py-2.5">
            <label className="inline-flex items-center gap-2.5 text-xs font-medium text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allTasksSelected}
                onChange={toggleSelectAllTasks}
                aria-label="Select all auto-post tasks"
                className="h-4 w-4 rounded border-white/20 bg-[#0b0c12] accent-cyan-400 cursor-pointer"
              />
              <span>
                {validSelectedIds.length > 0
                  ? `${validSelectedIds.length} of ${tasks.length} selected`
                  : `Select all (${tasks.length})`}
              </span>
            </label>

            {validSelectedIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bulkLoading}
                  onClick={() => handleBulkAction('pause')}
                  className="px-3 py-1.5 min-h-[34px] rounded-lg border border-white/15 bg-[#0b0c12] hover:bg-white/5 disabled:opacity-50 text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5"
                >
                  {bulkLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Pause className="w-3.5 h-3.5" />
                  )}
                  Pause
                </button>
                <button
                  type="button"
                  disabled={bulkLoading}
                  onClick={() => handleBulkAction('resume')}
                  className="px-3 py-1.5 min-h-[34px] rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5"
                >
                  {bulkLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  Resume
                </button>
                <button
                  type="button"
                  disabled={bulkLoading}
                  onClick={() => handleBulkAction('delete')}
                  className="px-3 py-1.5 min-h-[34px] rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-50 text-xs font-semibold text-rose-300 inline-flex items-center gap-1.5"
                >
                  {bulkLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  Delete
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4">
          {tasks.map((task, idx) => {
            const isSelected = validSelectedIds.includes(task.id);
            const windowText =
              task.quiet_hours_enabled === 1
                ? `${formatTime12h(task.active_start_time)} – ${formatTime12h(task.active_end_time)} ${getShortTimezoneTag(task.schedule_timezone)}`
                : '24/7 Active';

            const quietCheck =
              task.status === 'active'
                ? evaluateQuietHoursWindow({
                    enabled: task.quiet_hours_enabled === 1,
                    startTime: task.active_start_time || '09:00',
                    endTime: task.active_end_time || '23:30',
                    timezone: task.schedule_timezone || 'Asia/Dhaka',
                    activeDays: task.active_days || ALL_WEEKDAYS,
                  })
                : { allowed: true, reason: '' };

            const inQuietHoursNow = task.status === 'active' && !quietCheck.allowed;

            return (
              <ScrollReveal key={task.id} delayMs={Math.min(idx * 45, 180)}>
                <ObsidianCard
                  accent={
                    task.status === 'flood_wait'
                      ? 'amber'
                      : inQuietHoursNow
                        ? 'cyan'
                        : task.status === 'active'
                          ? 'emerald'
                          : 'indigo'
                  }
                  hoverable
                  className={`p-5 sm:p-6 space-y-4 ${
                    isSelected ? 'ring-1 ring-cyan-400/55 border-cyan-400/40' : ''
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectTask(task.id)}
                        aria-label={`Select ${task.name}`}
                        className="mt-3 h-4 w-4 rounded border-white/20 bg-[#0b0c12] accent-cyan-400 cursor-pointer shrink-0"
                      />
                      <span className="h-10 w-10 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0 mt-0.5">
                        <Repeat className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-3">
                          <h3 className="text-base font-semibold text-white">{task.name}</h3>
                          <StatusPulseDot
                            variant={
                              task.status === 'flood_wait'
                                ? 'warning'
                                : inQuietHoursNow
                                  ? 'quiet'
                                  : task.status === 'active'
                                    ? 'active'
                                    : 'paused'
                            }
                            label={
                              task.status === 'flood_wait'
                                ? 'Flood-Wait Paused'
                                : inQuietHoursNow
                                  ? 'Quiet Hours'
                                  : task.status === 'active'
                                    ? 'Active'
                                    : 'Paused'
                            }
                          />
                        </div>

                        <p className="text-xs text-zinc-400 tabular-nums leading-relaxed">
                          {task.account_label} · Source:{' '}
                          <span className="font-mono text-zinc-200">
                            {task.source_type === 'saved_messages'
                              ? 'Saved Messages'
                              : task.source_ref}
                          </span>{' '}
                          · {task.mode === 'forward' ? 'Forward' : 'Copy'} ·{' '}
                          {task.schedule_type === 'daily_time' && task.daily_time
                            ? `Daily at ${formatTime12h(task.daily_time)}`
                            : `Every ${formatIntervalLabel(task.interval_minutes)}`}{' '}
                          · Anti-Ban {task.anti_ban_min_sec}–{task.anti_ban_max_sec}s
                        </p>

                        <p className="text-xs text-zinc-400 flex flex-wrap items-center gap-1.5 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                          <span>Window: {windowText}</span>
                          <span>·</span>
                          <span>
                            {task.active_days?.length === 7
                              ? 'Mon–Sun'
                              : (task.active_days || []).map((d) => WEEKDAY_LABELS[d]).join(', ')}
                          </span>
                          <span>·</span>
                          <span className="font-mono text-zinc-300">
                            {task.total_sent} sent · {task.total_failed} failed
                          </span>
                        </p>
                      </div>
                    </div>

                    {/* Task Actions */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRunNow(task)}
                        disabled={runningId === task.id}
                        aria-label={`Run ${task.name} now`}
                        className="px-3.5 py-2 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 active:scale-[0.98] text-white text-xs font-semibold flex items-center gap-1.5 transition-transform whitespace-nowrap"
                      >
                        {runningId === task.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        {runningId === task.id ? 'Sending...' : 'Run Now'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEditDrawer(task)}
                        aria-label={`Edit ${task.name}`}
                        className="px-3 py-2 min-h-[40px] rounded-xl border border-white/10 bg-[#0b0c12] hover:bg-white/5 active:scale-[0.98] text-zinc-200 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggle(task)}
                        disabled={togglingId === task.id}
                        aria-label={`${task.status === 'active' ? 'Pause' : 'Resume'} ${task.name}`}
                        className="px-3 py-2 min-h-[40px] rounded-xl border border-white/10 bg-[#0b0c12] hover:bg-white/5 disabled:opacity-60 active:scale-[0.98] text-zinc-200 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        {togglingId === task.id ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Updating...
                          </>
                        ) : task.status === 'active' ? (
                          <>
                            <Pause className="w-3.5 h-3.5" />
                            Pause
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5" />
                            Resume
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === task.id}
                        onClick={() => handleDelete(task)}
                        aria-label={`Delete ${task.name}`}
                        className="p-2 min-h-[40px] min-w-[40px] rounded-xl border border-white/10 bg-[#0b0c12] hover:border-rose-500/40 hover:bg-rose-500/10 disabled:opacity-50 text-zinc-400 hover:text-rose-300 flex items-center justify-center transition-colors active:scale-[0.98]"
                      >
                        {deletingId === task.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Target Group Health & Auto-Pause Section */}
                  <div className="pt-3.5 border-t border-white/10 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-zinc-200">
                        Destination Group Health ({task.groups.length})
                      </span>
                      <span className="text-[11px] text-zinc-500">
                        Auto-pauses failing targets after consecutive errors
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {task.groups.map((grp) => {
                        const health = grp.health_status || 'healthy';
                        const isAutoPaused = grp.auto_paused === 1 || grp.is_active === 0;
                        const needsAction = health !== 'healthy' || isAutoPaused;

                        return (
                          <div
                            key={grp.id}
                            className="relative overflow-hidden rounded-xl bg-[#0b0c12] border border-white/10 px-3.5 py-3 space-y-2"
                          >
                            <div
                              aria-hidden="true"
                              className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r ${
                                health === 'healthy' && !isAutoPaused
                                  ? 'from-emerald-400/60 via-cyan-400/40 to-transparent'
                                  : health === 'slow_mode'
                                    ? 'from-amber-400/70 via-orange-400/40 to-transparent'
                                    : 'from-rose-400/70 via-amber-400/30 to-transparent'
                              }`}
                            />
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">
                                  {grp.title}
                                </p>
                                <p className="font-mono text-[11px] text-zinc-500 truncate">
                                  {grp.chat_id}
                                </p>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {health === 'healthy' && !isAutoPaused && (
                                  <StatusPulseDot variant="active" label="Healthy" />
                                )}
                                {health === 'slow_mode' && (
                                  <StatusPulseDot
                                    variant="warning"
                                    label={isAutoPaused ? 'Slow · Paused' : 'Slow Mode'}
                                  />
                                )}
                                {health === 'muted_failed' && (
                                  <StatusPulseDot
                                    variant="danger"
                                    label={isAutoPaused ? 'Muted · Paused' : 'Muted/Failed'}
                                  />
                                )}

                                {needsAction && (
                                  <button
                                    type="button"
                                    disabled={retryingGroupId === grp.id}
                                    onClick={() => handleRetryGroup(task, grp)}
                                    className="px-2.5 py-1 min-h-[32px] rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 active:scale-[0.97] text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <RotateCcw
                                      className={`w-3 h-3 ${
                                        retryingGroupId === grp.id ? 'animate-spin' : ''
                                      }`}
                                    />
                                    {retryingGroupId === grp.id ? 'Retrying...' : 'Retry'}
                                  </button>
                                )}
                              </div>
                            </div>

                            {grp.last_error_tip && (
                              <p className="text-[11px] text-zinc-300 bg-[#0f111a] border border-white/10 rounded-lg px-2.5 py-1.5 leading-relaxed">
                                Tip: {grp.last_error_tip}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </ObsidianCard>
              </ScrollReveal>
            );
          })}
          </div>
        </div>
      )}

      {/* Animated Slide-Over Create / Edit Auto-Post Task Drawer */}
      <AnimatePresence>
        {openCreateModal && (
          <div
            className="fixed inset-0 z-50 flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-labelledby="task-drawer-heading"
          >
            <motion.button
              type="button"
              aria-label="Close task drawer"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={onCloseCreateModal}
              className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
            />

            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-full max-w-4xl h-full bg-[#0A0B10] border-l border-white/10 flex flex-col overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-4 bg-[#0b0c12]">
                <div>
                  <h2 id="task-drawer-heading" className="text-base font-bold text-white">
                    {editingTaskId ? 'Edit Auto-Post Task' : 'Create Auto-Post Task'}
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Configure Quiet Hours, saved templates, live Spintax preview, and target groups
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onCloseCreateModal}
                  aria-label="Close drawer"
                  className="p-2 min-h-[40px] min-w-[40px] rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 flex items-center justify-center"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form
                onSubmit={handleSaveTask}
                className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
              >
                {/* Left Column: Task Controls */}
                <div className="lg:col-span-7 space-y-5">
                  {/* 1-Click Saved Template Loader */}
                  {templates.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-400/30 space-y-1.5">
                      <label
                        htmlFor="drawer-template-picker"
                        className="flex items-center gap-1.5 text-xs font-semibold text-indigo-200"
                      >
                        <Bookmark className="w-3.5 h-3.5 text-indigo-300" />
                        Load from Saved Templates (1-Click)
                      </label>
                      <select
                        id="drawer-template-picker"
                        value={templateId}
                        onChange={(e) => handleApplyTemplateSelect(e.target.value)}
                        className="w-full h-10 px-3 text-xs bg-[#0b0c12] border border-white/10 text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="">Write custom post message...</option>
                        {templates.map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>
                            {tpl.name} ({tpl.buttons.length} button
                            {tpl.buttons.length === 1 ? '' : 's'})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="task-name" className="block text-xs font-semibold text-zinc-300">
                        Task Name
                      </label>
                      <input
                        id="task-name"
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Daily Offers Broadcast"
                        className="w-full h-11 px-3.5 text-sm bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="task-account"
                        className="block text-xs font-semibold text-zinc-300"
                      >
                        Connected Account Slot
                      </label>
                      <select
                        id="task-account"
                        required
                        value={selectedAccountId}
                        onChange={(e) => setAccountId(e.target.value)}
                        className="w-full h-11 px-3 text-sm bg-[#0b0c12] border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        {accounts.length === 0 ? (
                          <option value="">No accounts connected yet</option>
                        ) : (
                          accounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.label} ({acc.account_type === 'bot' ? 'Bot' : 'Personal'})
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  </div>

                  {/* Source */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="task-source-type"
                        className="block text-xs font-semibold text-zinc-300"
                      >
                        Source Type
                      </label>
                      <select
                        id="task-source-type"
                        value={sourceType}
                        onChange={(e) => setSourceType(e.target.value as SourceType)}
                        className="w-full h-11 px-3 text-sm bg-[#0b0c12] border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="channel">Channel</option>
                        <option value="bot">Bot Chat</option>
                        <option value="saved_messages">Saved Messages</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="task-source-ref"
                        className="block text-xs font-semibold text-zinc-300"
                      >
                        Source Chat / Channel
                      </label>
                      <input
                        id="task-source-ref"
                        type="text"
                        required={sourceType !== 'saved_messages'}
                        disabled={sourceType === 'saved_messages'}
                        value={sourceType === 'saved_messages' ? 'Saved Messages (me)' : sourceRef}
                        onChange={(e) => handleSourceRefInput(e.target.value)}
                        placeholder="@source_channel or -1004398589004"
                        className="w-full h-11 px-3 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white disabled:opacity-50"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="task-msg-id"
                        className="block text-xs font-semibold text-zinc-300"
                      >
                        Message ID / Post Link
                      </label>
                      <input
                        id="task-msg-id"
                        type="text"
                        value={sourceMessageId}
                        onChange={(e) => handleSourceMessageInput(e.target.value)}
                        placeholder="12 or https://t.me/c/4398589004/12"
                        className="w-full h-11 px-3 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white"
                      />
                    </div>
                  </div>

                  {sourceType !== 'saved_messages' &&
                    (isPrivateChannelRef(sourceRef) || sourceRef.trim().startsWith('-100')) && (
                      <p className="text-[11px] leading-relaxed text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                        Make sure your connected Bot (as Admin) or Personal Account has access to this private channel, and provide the exact Message ID / Post Link.
                      </p>
                    )}

                  {/* Delivery Mode & Posting Interval */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <span className="block text-xs font-semibold text-zinc-300">
                        Delivery Mode
                      </span>
                      <div className="grid grid-cols-2 gap-1 p-1 bg-[#0b0c12] border border-white/10 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setMode('copy')}
                          className={`py-2 px-2 min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                            mode === 'copy'
                              ? 'bg-indigo-600 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          Copy (Clean)
                        </button>
                        <button
                          type="button"
                          onClick={() => setMode('forward')}
                          className={`py-2 px-2 min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                            mode === 'forward'
                              ? 'bg-indigo-600 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          Forward (Tag)
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="block text-xs font-semibold text-zinc-300">
                          Schedule Timing
                        </span>
                        <div className="inline-flex p-0.5 rounded-lg bg-[#0b0c12] border border-white/10">
                          <button
                            type="button"
                            onClick={() => setScheduleType('interval')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                              scheduleType === 'interval'
                                ? 'bg-indigo-600 text-white'
                                : 'text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            Interval
                          </button>
                          <button
                            type="button"
                            onClick={() => setScheduleType('daily_time')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                              scheduleType === 'daily_time'
                                ? 'bg-indigo-600 text-white'
                                : 'text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            Daily Time
                          </button>
                        </div>
                      </div>

                      {scheduleType === 'interval' ? (
                        <div className="space-y-2">
                          <div className="grid grid-cols-6 gap-1 p-1 bg-[#0b0c12] border border-white/10 rounded-xl">
                            {INTERVAL_OPTIONS.map((opt) => {
                              const locked = opt.minutes < minAllowedInterval;
                              return (
                                <button
                                  key={opt.minutes}
                                  type="button"
                                  disabled={locked}
                                  onClick={() => setIntervalMinutes(opt.minutes)}
                                  className={`py-2 min-h-[38px] rounded-lg text-xs font-semibold tabular-nums transition-colors ${
                                    intervalMinutes === opt.minutes
                                      ? 'bg-indigo-600 text-white'
                                      : locked
                                        ? 'text-slate-600 cursor-not-allowed'
                                        : 'text-zinc-300 hover:bg-white/5'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                            <span>Custom minutes:</span>
                            <input
                              type="number"
                              min={minAllowedInterval}
                              max={1440}
                              value={intervalMinutes}
                              onChange={(e) =>
                                setIntervalMinutes(
                                  Math.max(minAllowedInterval, Math.min(1440, Number(e.target.value) || minAllowedInterval))
                                )
                              }
                              className="w-20 h-8 px-2 bg-[#0b0c12] border border-white/10 rounded-lg text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                            />
                            <span className="text-zinc-500">min (e.g., 5, 7, 15, 60)</span>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-3 p-2.5 bg-[#0b0c12] border border-white/10 rounded-xl">
                          <input
                            type="time"
                            value={dailyTime}
                            onChange={(e) => setDailyTime(e.target.value)}
                            className="h-9 px-2.5 bg-[#0f111a] text-white font-mono text-xs border border-white/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                          <span className="text-[11px] text-zinc-400 leading-snug">
                            Runs once daily at <strong className="text-zinc-200">{formatTime12h(dailyTime)}</strong> ({getShortTimezoneTag(scheduleTimezone)}) via the shared scheduler.
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Smart Quiet Hours & Schedule Window */}
                  <div className="p-4 rounded-xl border border-white/10 bg-[#0b0c12] space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-indigo-400" />
                        <span className="text-xs font-bold text-white">
                          Smart Quiet Hours & Active Days
                        </span>
                      </div>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={quietHoursEnabled}
                          onChange={(e) => setQuietHoursEnabled(e.target.checked)}
                          className="h-4 w-4 rounded border-white/15 bg-[#0f111a] text-indigo-500"
                        />
                        <span>Enabled</span>
                      </label>
                    </div>

                    {quietHoursEnabled && (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          <label className="space-y-1 text-xs">
                            <span className="font-semibold text-zinc-400">Start Time</span>
                            <input
                              type="time"
                              value={activeStartTime}
                              onChange={(e) => setActiveStartTime(e.target.value)}
                              className="w-full h-10 px-2.5 bg-[#0f111a] text-white font-mono border border-white/10 rounded-xl"
                            />
                          </label>
                          <label className="space-y-1 text-xs">
                            <span className="font-semibold text-zinc-400">End Time</span>
                            <input
                              type="time"
                              value={activeEndTime}
                              onChange={(e) => setActiveEndTime(e.target.value)}
                              className="w-full h-10 px-2.5 bg-[#0f111a] text-white font-mono border border-white/10 rounded-xl"
                            />
                          </label>
                          <label className="col-span-2 sm:col-span-1 space-y-1 text-xs">
                            <span className="font-semibold text-zinc-400">Timezone</span>
                            <select
                              value={scheduleTimezone}
                              onChange={(e) => setScheduleTimezone(e.target.value)}
                              className="w-full h-10 px-2 bg-[#0f111a] text-white border border-white/10 rounded-xl text-xs"
                            >
                              {TIMEZONE_OPTIONS.map((tz) => (
                                <option key={tz.value} value={tz.value}>
                                  {tz.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <div className="space-y-1.5">
                          <span className="block text-[11px] font-semibold text-zinc-400">
                            Active Days of Week
                          </span>
                          <div className="grid grid-cols-7 gap-1">
                            {ALL_WEEKDAYS.map((day) => {
                              const selected = activeDays.includes(day);
                              return (
                                <button
                                  key={day}
                                  type="button"
                                  onClick={() => toggleWeekday(day)}
                                  className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                                    selected
                                      ? 'bg-indigo-600 text-white'
                                      : 'bg-[#0f111a] border border-white/10 text-zinc-400 hover:text-white'
                                  }`}
                                >
                                  {WEEKDAY_LABELS[day]}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Message, Media & Inline Buttons */}
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="task-template"
                        className="block text-xs font-semibold text-zinc-300"
                      >
                        Message / Caption with Spintax
                      </label>
                      <textarea
                        id="task-template"
                        rows={3}
                        value={messageTemplate}
                        onChange={(e) => setMessageTemplate(e.target.value)}
                        placeholder="Optional custom caption/text (leave empty to copy or forward the exact source post)"
                        className="w-full p-3 text-sm font-mono bg-[#0b0c12] border border-white/10 text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <p className="text-[11px] text-zinc-500">
                        Leave empty to copy or forward the exact source post (text &amp; media) from the Message ID above.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label
                          htmlFor="task-media-type"
                          className="block text-xs font-semibold text-zinc-300"
                        >
                          Media Format
                        </label>
                        <select
                          id="task-media-type"
                          value={mediaType}
                          onChange={(e) => setMediaType(e.target.value as MediaType)}
                          className="w-full h-10 px-2.5 text-xs bg-[#0b0c12] border border-white/10 text-white rounded-xl"
                        >
                          <option value="none">Text Only</option>
                          <option value="photo">Photo</option>
                          <option value="video">Video</option>
                          <option value="document">Document</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2 space-y-1">
                        <label
                          htmlFor="task-media-url"
                          className="block text-xs font-semibold text-zinc-300"
                        >
                          Media URL (optional)
                        </label>
                        <input
                          id="task-media-url"
                          type="url"
                          disabled={mediaType === 'none'}
                          value={mediaUrl}
                          onChange={(e) => setMediaUrl(e.target.value)}
                          placeholder="https://cdn.example.com/offer.jpg"
                          className="w-full h-10 px-3 text-xs font-mono bg-[#0b0c12] border border-white/10 text-white rounded-xl disabled:opacity-40"
                        />
                      </div>
                    </div>

                    {/* Inline Buttons */}
                    <div className="space-y-2">
                      <span className="block text-xs font-semibold text-zinc-300">
                        Inline Link Buttons ({buttons.length} / 6)
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={btnLabel}
                          onChange={(e) => setBtnLabel(e.target.value)}
                          placeholder="Button label"
                          className="sm:col-span-5 h-9 px-3 text-xs bg-[#0b0c12] border border-white/10 text-white rounded-xl"
                        />
                        <input
                          type="url"
                          value={btnUrl}
                          onChange={(e) => setBtnUrl(e.target.value)}
                          placeholder="https://..."
                          className="sm:col-span-5 h-9 px-3 text-xs font-mono bg-[#0b0c12] border border-white/10 text-white rounded-xl"
                        />
                        <button
                          type="button"
                          onClick={handleAddButton}
                          className="sm:col-span-2 h-9 px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/15 text-white text-xs font-semibold"
                        >
                          Add
                        </button>
                      </div>
                      {buttons.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {buttons.map((b, i) => (
                            <div
                              key={`${b.label}-${i}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/10 text-xs text-zinc-200"
                            >
                              <span>{b.label}</span>
                              <button
                                type="button"
                                aria-label={`Remove button ${b.label}`}
                                onClick={() =>
                                  setButtons((prev) => prev.filter((_, idx) => idx !== i))
                                }
                                className="text-zinc-400 hover:text-rose-400"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Target Destination Groups & 1-Click Folders */}
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="block text-xs font-semibold text-zinc-300">
                        Destination Groups ({groups.length} / {maxGroups})
                      </span>
                      {selectedAccountObj?.account_type === 'mtproto' && (
                        <button
                          type="button"
                          disabled={syncingLive}
                          onClick={() => void handleSyncLiveInDrawer()}
                          className="h-8 px-3 rounded-lg border border-indigo-400/30 bg-indigo-500/15 hover:bg-indigo-500/25 disabled:opacity-60 text-[11px] font-semibold text-indigo-100 inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
                        >
                          {syncingLive ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          {syncingLive
                            ? 'Syncing live folders...'
                            : 'Load Live Groups & Chat Folders'}
                        </button>
                      )}
                    </div>

                    {/* Saved Folders 1-Click Selector */}
                    {loadingFolders && savedFolders.length === 0 ? (
                      <div className="h-12 rounded-xl bg-white/[0.03] border border-white/10 animate-pulse" />
                    ) : (
                      savedFolders.length > 0 && (
                        <div className="p-3 rounded-xl bg-[#0b0c12] border border-indigo-400/20 space-y-2">
                          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-200">
                            <Folders className="w-3.5 h-3.5 text-indigo-300" />
                            Saved Folders (1-Click Populate)
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {savedFolders.map((fld) => (
                              <button
                                key={fld.id}
                                type="button"
                                onClick={() => applyGroupsIntoTask(fld.groups, fld.name)}
                                className="px-2.5 py-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-400/25 text-[11px] font-semibold text-indigo-100 inline-flex items-center gap-1.5 transition-colors"
                              >
                                <span>{fld.name}</span>
                                <span className="font-mono text-[10px] text-indigo-300">
                                  ({fld.groups.length})
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )
                    )}

                    {folderFeedback && (
                      <div
                        role="status"
                        className={`p-2.5 rounded-xl border text-[11px] font-medium flex flex-wrap items-center justify-between gap-2 ${
                          folderFeedback.type === 'ok'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                        }`}
                      >
                        <span>{folderFeedback.text}</span>
                        {folderFeedback.type === 'err' && folderFeedback.retryAction && (
                          <button
                            type="button"
                            onClick={folderFeedback.retryAction}
                            className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/15 border border-white/15 text-[10px] font-semibold text-white inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            Retry
                          </button>
                        )}
                      </div>
                    )}

                    {/* Inline Live Sync Drawer Panel */}
                    {showLivePanel && (
                      <div className="p-3.5 rounded-xl bg-[#0b0c12] border border-white/10 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-zinc-200">
                            Synced Telegram Folders &amp; Live Groups
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowLivePanel(false)}
                            className="text-[11px] text-zinc-400 hover:text-white"
                          >
                            Hide
                          </button>
                        </div>

                        {syncingLive ? (
                          <div className="space-y-2" aria-busy="true">
                            <div className="h-9 rounded-lg bg-white/[0.04] animate-pulse" />
                            <div className="h-9 rounded-lg bg-white/[0.04] animate-pulse" />
                          </div>
                        ) : (
                          <>
                            {liveFolders.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {liveFolders.map((lf) => (
                                  <button
                                    key={lf.id}
                                    type="button"
                                    disabled={importingFolderId === lf.id}
                                    onClick={() => void handleImportLiveFolderInDrawer(lf)}
                                    className="px-2.5 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/30 disabled:opacity-50 text-[11px] font-semibold text-indigo-100 inline-flex items-center gap-1.5"
                                  >
                                    {importingFolderId === lf.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <FolderPlus className="w-3 h-3" />
                                    )}
                                    Import {lf.title} ({lf.groups.length})
                                  </button>
                                ))}
                              </div>
                            )}

                            {liveGroups.length > 0 && (
                              <div className="space-y-2">
                                <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                                  {liveGroups.map((lg) => {
                                    const checked = selectedLiveIds.includes(lg.id);
                                    return (
                                      <label
                                        key={lg.id}
                                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0f111a] border border-white/10 text-[11px] cursor-pointer"
                                      >
                                        <span className="flex items-center gap-2 min-w-0">
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() =>
                                              setSelectedLiveIds((prev) =>
                                                prev.includes(lg.id)
                                                  ? prev.filter((x) => x !== lg.id)
                                                  : [...prev, lg.id]
                                              )
                                            }
                                            className="h-3.5 w-3.5 accent-indigo-500 shrink-0"
                                          />
                                          <span className="text-zinc-100 truncate">{lg.title}</span>
                                        </span>
                                        <span className="font-mono text-zinc-500 shrink-0">
                                          {lg.member_count > 0
                                            ? `${lg.member_count.toLocaleString()}`
                                            : lg.username || lg.id}
                                        </span>
                                      </label>
                                    );
                                  })}
                                </div>
                                <div className="flex flex-col sm:flex-row gap-2">
                                  <input
                                    type="text"
                                    value={newFolderName}
                                    onChange={(e) => setNewFolderName(e.target.value)}
                                    placeholder="New custom folder name"
                                    className="flex-1 h-9 px-3 text-[11px] bg-[#0f111a] border border-white/10 rounded-lg text-white placeholder:text-zinc-500"
                                  />
                                  <button
                                    type="button"
                                    disabled={savingFolder || selectedLiveIds.length === 0}
                                    onClick={() => void handleSaveCustomFolderInDrawer()}
                                    className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap"
                                  >
                                    {savingFolder ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <FolderPlus className="w-3 h-3" />
                                    )}
                                    {savingFolder ? 'Saving folder...' : 'Save & Add Selected'}
                                  </button>
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="text"
                        value={groupChatId}
                        onChange={(e) => setGroupChatId(e.target.value)}
                        placeholder="@target_group or -100..."
                        className="sm:col-span-5 h-10 px-3 text-xs font-mono bg-[#0b0c12] border border-white/10 text-white rounded-xl"
                      />
                      <input
                        type="text"
                        value={groupTitle}
                        onChange={(e) => setGroupTitle(e.target.value)}
                        placeholder="Group display name"
                        className="sm:col-span-5 h-10 px-3 text-xs bg-[#0b0c12] border border-white/10 text-white rounded-xl"
                      />
                      <button
                        type="button"
                        onClick={handleAddGroup}
                        className="sm:col-span-2 h-10 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/15 text-white text-xs font-semibold"
                      >
                        Add
                      </button>
                    </div>

                    {groups.length > 0 && (
                      <div className="divide-y divide-white/10 border border-white/10 bg-[#0b0c12] rounded-xl">
                        {groups.map((grp, idx) => (
                          <div
                            key={`${grp.chatId}-${idx}`}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-semibold text-zinc-200">{grp.title}</span>{' '}
                              <span className="font-mono text-zinc-500">({grp.chatId})</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setGroups((prev) => prev.filter((_, i) => i !== idx))}
                              aria-label={`Remove ${grp.title}`}
                              className="text-zinc-400 hover:text-rose-400 p-1"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Anti-Ban Random Delay & Safety Toggles */}
                  <div className="grid grid-cols-2 gap-4">
                    <label className="space-y-1 text-xs">
                      <span className="font-semibold text-zinc-300">Anti-Ban Min Delay (sec)</span>
                      <input
                        type="number"
                        min={0}
                        max={180}
                        value={antiBanMinSec}
                        onChange={(e) => setAntiBanMinSec(Number(e.target.value))}
                        className="w-full h-10 px-3 font-mono bg-[#0b0c12] border border-white/10 text-white rounded-xl"
                      />
                    </label>
                    <label className="space-y-1 text-xs">
                      <span className="font-semibold text-zinc-300">Anti-Ban Max Delay (sec)</span>
                      <input
                        type="number"
                        min={0}
                        max={300}
                        value={antiBanMaxSec}
                        onChange={(e) => setAntiBanMaxSec(Number(e.target.value))}
                        className="w-full h-10 px-3 font-mono bg-[#0b0c12] border border-white/10 text-white rounded-xl"
                      />
                    </label>
                  </div>

                  <div className="space-y-2.5 text-xs text-zinc-400">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={spintaxEnabled}
                        onChange={(e) => setSpintaxEnabled(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-white/15 bg-[#0b0c12] text-indigo-500"
                      />
                      <span>
                        <strong className="text-zinc-200">Enable Spintax Engine</strong> —
                        randomize {'{Option A|Option B}'} text per group
                      </span>
                    </label>
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={floodWaitPause}
                        onChange={(e) => setFloodWaitPause(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-white/15 bg-[#0b0c12] text-indigo-500"
                      />
                      <span>
                        <strong className="text-zinc-200">Auto-Pause on Flood-Wait</strong> —
                        pause schedule cleanly if Telegram requests a cooldown
                      </span>
                    </label>
                  </div>
                </div>

                {/* Right Column: Sticky Live Preview Post Box */}
                <div className="lg:col-span-5 lg:sticky lg:top-0 space-y-4">
                  <PostPreviewCard
                    templateText={messageTemplate}
                    spintaxEnabled={spintaxEnabled}
                    mode={mode}
                    sourceLabel={sourceType === 'saved_messages' ? 'Saved Messages' : sourceRef}
                    mediaType={mediaType}
                    mediaUrl={mediaUrl}
                    buttons={buttons}
                    scheduleSummary={quietSummary}
                  />

                  <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={onCloseCreateModal}
                      className="h-11 px-4 rounded-xl border border-white/10 text-xs font-semibold text-zinc-300 hover:bg-white/5"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || accounts.length === 0}
                      className="h-11 px-5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 disabled:cursor-not-allowed active:scale-[0.98] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-transform"
                    >
                      {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>
                        {submitting
                          ? 'Saving Task...'
                          : editingTaskId
                            ? 'Save Changes'
                            : 'Activate Auto-Post'}
                      </span>
                    </button>
                  </div>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
