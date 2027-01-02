import type { PlanStatus } from './types';

export const BULK_PLAN_CYCLE_MS = 30 * 24 * 60 * 60 * 1000;

export function toggleUserSelection(selectedIds: string[], userId: string): string[] {
  if (!userId) return selectedIds;
  return selectedIds.includes(userId)
    ? selectedIds.filter((id) => id !== userId)
    : [...selectedIds, userId];
}

export function sanitizeSelectedUserIds(selectedIds: string[], validUserIds: string[]): string[] {
  if (selectedIds.length === 0 || validUserIds.length === 0) return [];
  const validSet = new Set(validUserIds);
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const id of selectedIds) {
    if (validSet.has(id) && !seen.has(id)) {
      seen.add(id);
      cleaned.push(id);
    }
  }
  return cleaned;
}

export function toggleSelectAllUsers(selectedIds: string[], visibleUserIds: string[]): string[] {
  if (visibleUserIds.length === 0) return [];
  const sanitized = sanitizeSelectedUserIds(selectedIds, visibleUserIds);
  return sanitized.length === visibleUserIds.length ? [] : [...visibleUserIds];
}

export interface PlanAssignmentInput {
  existingPlanStatus?: string | null;
  existingStartedAt?: string | null;
  existingExpiresAt?: string | null;
  isPaidPlan: boolean;
  nowMs?: number;
}

export interface PlanAssignmentResult {
  planStatus: PlanStatus;
  planStartedAt: string | null;
  planExpiresAt: string | null;
}

export function computePlanAssignmentState(input: PlanAssignmentInput): PlanAssignmentResult {
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const rawStatus = input.existingPlanStatus;
  let planStatus: PlanStatus =
    rawStatus === 'active' || rawStatus === 'pending' || rawStatus === 'expired'
      ? rawStatus
      : 'expired';
  let planStartedAt = input.existingStartedAt || null;
  let planExpiresAt = input.existingExpiresAt || null;

  if (input.isPaidPlan) {
    const expiresMs = input.existingExpiresAt ? Date.parse(input.existingExpiresAt) : NaN;
    const hasFutureExpiry = Number.isFinite(expiresMs) && expiresMs > nowMs;
    const isAlreadyActive = rawStatus === 'active' && hasFutureExpiry;

    planStatus = 'active';
    planStartedAt = isAlreadyActive && input.existingStartedAt ? input.existingStartedAt : nowIso;
    planExpiresAt =
      isAlreadyActive && input.existingExpiresAt
        ? input.existingExpiresAt
        : new Date(nowMs + BULK_PLAN_CYCLE_MS).toISOString();
  }

  return {
    planStatus,
    planStartedAt,
    planExpiresAt,
  };
}
