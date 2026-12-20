'use client';

import { useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Edit3,
  FileText,
  Link2,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type {
  AutopostTask,
  MediaType,
  PostButton,
  PostTemplate,
  TemplateCategory,
} from '@/lib/types';
import { ObsidianCard, ScrollReveal } from './ObsidianMotion';
import PostPreviewCard from './PostPreviewCard';

interface TemplatesSectionProps {
  token: string;
  templates: PostTemplate[];
  tasks: AutopostTask[];
  onRefresh: () => Promise<void>;
  onUseTemplateInNewTask: (template: PostTemplate) => void;
}

const CATEGORY_LABELS: Record<TemplateCategory, string> = {
  promo: 'Promo Offer',
  announcement: 'Announcement',
  digest: 'Daily Digest',
  alert: 'Flash Alert',
};

export default function TemplatesSection({
  token,
  templates,
  tasks,
  onRefresh,
  onUseTemplateInNewTask,
}: TemplatesSectionProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<TemplateCategory>('promo');
  const [bodyTemplate, setBodyTemplate] = useState(
    '{Hi|Hello|Hey} everyone! Grab our {limited|weekend|exclusive} offer before midnight.'
  );
  const [mediaType, setMediaType] = useState<MediaType>('none');
  const [mediaUrl, setMediaUrl] = useState('');
  const [buttons, setButtons] = useState<PostButton[]>([
    { label: 'View Offer Details', url: 'https://t.me/yourchannel' },
  ]);
  const [newBtnLabel, setNewBtnLabel] = useState('');
  const [newBtnUrl, setNewBtnUrl] = useState('');

  const [attachSelection, setAttachSelection] = useState<Record<string, string>>({});
  const [attachingId, setAttachingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  function resetForm() {
    setEditingId(null);
    setName('');
    setCategory('promo');
    setBodyTemplate(
      '{Hi|Hello|Hey} everyone! Grab our {limited|weekend|exclusive} offer before midnight.'
    );
    setMediaType('none');
    setMediaUrl('');
    setButtons([{ label: 'View Offer Details', url: 'https://t.me/yourchannel' }]);
    setNewBtnLabel('');
    setNewBtnUrl('');
  }

  function startEditing(tpl: PostTemplate) {
    setEditingId(tpl.id);
    setName(tpl.name);
    setCategory(tpl.category);
    setBodyTemplate(tpl.body_template);
    setMediaType(tpl.media_type);
    setMediaUrl(tpl.media_url);
    setButtons(tpl.buttons);
    setFeedback(null);
  }

  function handleAddButton() {
    const label = newBtnLabel.trim();
    const url = newBtnUrl.trim();
    if (!label || !url) return;
    if (!url.startsWith('https://') && !url.startsWith('http://')) {
      setFeedback({ type: 'err', text: 'Button link must start with https:// or http://' });
      return;
    }
    if (buttons.length >= 6) {
      setFeedback({ type: 'err', text: 'Up to 6 inline buttons are supported per template.' });
      return;
    }
    setButtons((prev) => [...prev, { label, url }]);
    setNewBtnLabel('');
    setNewBtnUrl('');
    setFeedback(null);
  }

  async function handleSaveTemplate(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);

    try {
      const payload = {
        name,
        category,
        bodyTemplate,
        mediaType,
        mediaUrl: mediaType === 'none' ? '' : mediaUrl,
        buttons,
      };
      if (editingId) {
        await apiRequest(`/api/templates/${editingId}`, token, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'ok', text: `Updated template "${name}".` });
      } else {
        await apiRequest('/api/templates', token, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'ok', text: `Saved reusable template "${name}".` });
      }
      resetForm();
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save template.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAttachToTask(tpl: PostTemplate) {
    const targetTaskId = attachSelection[tpl.id] || tasks[0]?.id;
    if (!targetTaskId) {
      setFeedback({ type: 'err', text: 'Create a task first or use "Use in New Task".' });
      return;
    }
    setAttachingId(tpl.id);
    setFeedback(null);
    try {
      await apiRequest(`/api/templates/${tpl.id}/attach`, token, {
        method: 'POST',
        body: JSON.stringify({ taskId: targetTaskId }),
      });
      const taskName = tasks.find((t) => t.id === targetTaskId)?.name || 'task';
      setFeedback({
        type: 'ok',
        text: `Attached "${tpl.name}" to "${taskName}" with 1 click.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to attach template.',
      });
    } finally {
      setAttachingId(null);
    }
  }

  async function handleDelete(tpl: PostTemplate) {
    setFeedback(null);
    try {
      await apiRequest(`/api/templates/${tpl.id}`, token, { method: 'DELETE' });
      if (editingId === tpl.id) resetForm();
      setFeedback({ type: 'ok', text: `Removed template "${tpl.name}".` });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete template.',
      });
    }
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Template Composer + Live Preview */}
      <ScrollReveal>
        <ObsidianCard accent="indigo" className="p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#1F2230]">
            <div className="flex items-center gap-3">
              <span className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-white">
                  {editingId ? 'Edit Saved Template' : 'Create Reusable Post Template'}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Save promo captions, Spintax drafts, media links, and button layouts once — attach
                  to multiple tasks in 1 click.
                </p>
              </div>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-3 py-1.5 rounded-xl border border-[#242838] text-xs font-semibold text-slate-300 hover:bg-white/5"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form onSubmit={handleSaveTemplate} className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="tpl-name" className="block text-xs font-semibold text-slate-300">
                    Template Name
                  </label>
                  <input
                    id="tpl-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Weekend Flash Sale Caption"
                    className="w-full h-11 px-3.5 text-sm bg-[#07080C] border border-[#242838] rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="tpl-category"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Category
                  </label>
                  <select
                    id="tpl-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as TemplateCategory)}
                    className="w-full h-11 px-3 text-sm bg-[#07080C] border border-[#242838] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="promo">Promo Offer</option>
                    <option value="announcement">Announcement</option>
                    <option value="digest">Daily Digest</option>
                    <option value="alert">Flash Alert</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="tpl-body" className="block text-xs font-semibold text-slate-300">
                  Message Draft & Spintax Caption
                </label>
                <textarea
                  id="tpl-body"
                  rows={4}
                  required
                  value={bodyTemplate}
                  onChange={(e) => setBodyTemplate(e.target.value)}
                  placeholder="{Hi|Hello|Hey} team! Check out our {latest|new|featured} announcement."
                  className="w-full p-3 text-sm font-mono bg-[#07080C] border border-[#242838] rounded-xl text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="tpl-media-type"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Media Attachment
                  </label>
                  <select
                    id="tpl-media-type"
                    value={mediaType}
                    onChange={(e) => setMediaType(e.target.value as MediaType)}
                    className="w-full h-11 px-3 text-sm bg-[#07080C] border border-[#242838] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="none">Text Only</option>
                    <option value="image">Image + Caption</option>
                    <option value="video">Video + Caption</option>
                  </select>
                </div>

                <div className="sm:col-span-2 space-y-1.5">
                  <label
                    htmlFor="tpl-media-url"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Media Link (https://)
                  </label>
                  <input
                    id="tpl-media-url"
                    type="url"
                    disabled={mediaType === 'none'}
                    value={mediaUrl}
                    onChange={(e) => setMediaUrl(e.target.value)}
                    placeholder="https://cdn.example.com/banner.jpg"
                    className="w-full h-11 px-3.5 text-sm font-mono bg-[#07080C] border border-[#242838] rounded-xl text-white placeholder:text-slate-500 disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Inline Button Layout Builder */}
              <div className="space-y-2.5 pt-1">
                <span className="block text-xs font-semibold text-slate-300">
                  Inline Buttons ({buttons.length} / 6)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={newBtnLabel}
                    onChange={(e) => setNewBtnLabel(e.target.value)}
                    placeholder="Button text (e.g. Shop Now)"
                    className="sm:col-span-5 h-10 px-3 text-xs bg-[#07080C] border border-[#242838] rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <input
                    type="url"
                    value={newBtnUrl}
                    onChange={(e) => setNewBtnUrl(e.target.value)}
                    placeholder="https://yourstore.com/deal"
                    className="sm:col-span-5 h-10 px-3 text-xs font-mono bg-[#07080C] border border-[#242838] rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddButton}
                    className="sm:col-span-2 h-10 px-3 rounded-xl bg-[#1A1E2B] hover:bg-[#23283A] border border-[#2A3044] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 active:scale-[0.98]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>

                {buttons.length > 0 && (
                  <div className="divide-y divide-[#1F2230] border border-[#1F2230] bg-[#07080C] rounded-xl">
                    {buttons.map((btn, idx) => (
                      <div
                        key={`${btn.label}-${idx}`}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-semibold text-slate-200">{btn.label}</span>{' '}
                          <span className="font-mono text-slate-500">· {btn.url}</span>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove button ${btn.label}`}
                          onClick={() => setButtons((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-400"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="h-11 px-5 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-60 active:scale-[0.98] text-white text-xs font-semibold inline-flex items-center gap-2 transition-transform"
              >
                <BookmarkPlus className="w-4 h-4" />
                {submitting
                  ? 'Saving Template...'
                  : editingId
                    ? 'Update Template'
                    : 'Save to Templates Library'}
              </button>
            </form>

            <div className="lg:col-span-5">
              <PostPreviewCard
                templateText={bodyTemplate}
                spintaxEnabled={true}
                mediaType={mediaType}
                mediaUrl={mediaUrl}
                buttons={buttons}
              />
            </div>
          </div>
        </ObsidianCard>
      </ScrollReveal>

      {/* Saved Templates Library */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white">Saved Templates Library</h2>
          <p className="text-xs text-slate-400 tabular-nums mt-0.5">
            {templates.length} reusable draft{templates.length === 1 ? '' : 's'} ready for 1-click
            attachment
          </p>
        </div>

        {templates.length === 0 ? (
          <ObsidianCard accent="cyan" className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-200">No saved templates yet</p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Create your first reusable promo caption or announcement above, then apply it across
              multiple auto-post tasks with a single click.
            </p>
          </ObsidianCard>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {templates.map((tpl, index) => {
              const attachedCount = tasks.filter((task) => task.template_id === tpl.id).length;
              return (
              <ScrollReveal key={tpl.id} delayMs={Math.min(index * 45, 180)}>
                <ObsidianCard
                  accent={tpl.category === 'alert' ? 'amber' : 'cyan'}
                  hoverable
                  className="p-5 flex flex-col justify-between space-y-4 h-full"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-white truncate">{tpl.name}</h3>
                        <p className="text-xs text-slate-400 tabular-nums mt-0.5">
                          {CATEGORY_LABELS[tpl.category]}
                          {tpl.media_type !== 'none' ? ` · ${tpl.media_type}` : ''}
                          {tpl.buttons.length > 0
                            ? ` · ${tpl.buttons.length} button${tpl.buttons.length === 1 ? '' : 's'}`
                            : ''}
                          {' · '}Attached {attachedCount} time{attachedCount === 1 ? '' : 's'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditing(tpl)}
                          aria-label={`Edit ${tpl.name}`}
                          className="p-2 min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-white/5 flex items-center justify-center"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(tpl)}
                          aria-label={`Delete ${tpl.name}`}
                          className="p-2 min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs font-mono text-slate-300 bg-[#07080C] border border-[#1F2230] rounded-xl p-3 line-clamp-3">
                      {tpl.body_template}
                    </p>
                  </div>

                  {/* 1-Click Attach / Use Controls */}
                  <div className="pt-3 border-t border-[#1F2230] space-y-2.5">
                    <button
                      type="button"
                      onClick={() => onUseTemplateInNewTask(tpl)}
                      className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-transform whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Use in New Task
                    </button>

                    {tasks.length > 0 && (
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Select task to attach ${tpl.name}`}
                          value={attachSelection[tpl.id] || tasks[0]?.id || ''}
                          onChange={(e) =>
                            setAttachSelection((prev) => ({ ...prev, [tpl.id]: e.target.value }))
                          }
                          className="flex-1 h-9 px-2.5 text-xs bg-[#07080C] border border-[#242838] text-slate-200 rounded-xl"
                        >
                          {tasks.map((t) => (
                            <option key={t.id} value={t.id}>
                              Attach to: {t.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={attachingId === tpl.id}
                          onClick={() => handleAttachToTask(tpl)}
                          className="h-9 px-3 rounded-xl border border-[#242838] bg-[#07080C] hover:bg-white/5 text-xs font-semibold text-cyan-300 inline-flex items-center gap-1 active:scale-[0.98] whitespace-nowrap shrink-0"
                        >
                          {attachingId === tpl.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Link2 className="w-3.5 h-3.5" />
                          )}
                          Apply
                        </button>
                      </div>
                    )}
                  </div>
                </ObsidianCard>
              </ScrollReveal>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
