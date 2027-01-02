import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BULK_PLAN_CYCLE_MS,
  computePlanAssignmentState,
  sanitizeSelectedUserIds,
  toggleSelectAllUsers,
  toggleUserSelection,
} from './admin-users';

test('toggleUserSelection adds and removes user IDs cleanly', () => {
  const first = toggleUserSelection([], 'usr_1');
  assert.deepEqual(first, ['usr_1']);

  const second = toggleUserSelection(first, 'usr_2');
  assert.deepEqual(second, ['usr_1', 'usr_2']);

  const removed = toggleUserSelection(second, 'usr_1');
  assert.deepEqual(removed, ['usr_2']);
});

test('sanitizeSelectedUserIds deduplicates and removes unknown IDs', () => {
  const cleaned = sanitizeSelectedUserIds(
    ['usr_2', 'usr_missing', 'usr_2', 'usr_1'],
    ['usr_1', 'usr_2', 'usr_3']
  );
  assert.deepEqual(cleaned, ['usr_2', 'usr_1']);
});

test('toggleSelectAllUsers selects all when partial or empty and clears when all selected', () => {
  const visible = ['usr_1', 'usr_2', 'usr_3'];
  assert.deepEqual(toggleSelectAllUsers([], visible), visible);
  assert.deepEqual(toggleSelectAllUsers(['usr_1'], visible), visible);
  assert.deepEqual(toggleSelectAllUsers(visible, visible), []);
});

test('computePlanAssignmentState activates 30-day cycle for expired or free users assigned a paid plan', () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const result = computePlanAssignmentState({
    existingPlanStatus: 'expired',
    existingStartedAt: null,
    existingExpiresAt: null,
    isPaidPlan: true,
    nowMs,
  });

  assert.equal(result.planStatus, 'active');
  assert.equal(result.planStartedAt, new Date(nowMs).toISOString());
  assert.equal(result.planExpiresAt, new Date(nowMs + BULK_PLAN_CYCLE_MS).toISOString());
});

test('computePlanAssignmentState preserves existing active future expiry when switching paid plans', () => {
  const nowMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const existingStarted = '2026-12-20T00:00:00.000Z';
  const existingFutureExpiry = '2027-01-20T00:00:00.000Z';
  const result = computePlanAssignmentState({
    existingPlanStatus: 'active',
    existingStartedAt: existingStarted,
    existingExpiresAt: existingFutureExpiry,
    isPaidPlan: true,
    nowMs,
  });

  assert.equal(result.planStatus, 'active');
  assert.equal(result.planStartedAt, existingStarted);
  assert.equal(result.planExpiresAt, existingFutureExpiry);
});

test('computePlanAssignmentState preserves status when assigning a free plan', () => {
  const result = computePlanAssignmentState({
    existingPlanStatus: 'expired',
    existingStartedAt: '2026-11-01T00:00:00.000Z',
    existingExpiresAt: '2026-12-01T00:00:00.000Z',
    isPaidPlan: false,
    nowMs: Date.UTC(2027, 0, 1, 12, 0, 0),
  });

  assert.equal(result.planStatus, 'expired');
  assert.equal(result.planStartedAt, '2026-11-01T00:00:00.000Z');
  assert.equal(result.planExpiresAt, '2026-12-01T00:00:00.000Z');
});
