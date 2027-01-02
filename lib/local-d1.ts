import type { D1DatabaseLike, D1PreparedStatementLike } from './types';

type Row = Record<string, unknown>;

interface StoreTables {
  plans: Row[];
  users: Row[];
  tg_accounts: Row[];
  post_templates: Row[];
  autopost_tasks: Row[];
  target_groups: Row[];
  post_logs: Row[];
  payment_orders: Row[];
  subscription_orders: Row[];
  settings: Row[];
  schedules: Row[];
  system_logs: Row[];
  group_folders: Row[];
}

function createInitialStore(): StoreTables {
  const now = new Date().toISOString();
  return {
    plans: [
      {
        id: 'plan_free',
        slug: 'free',
        name: 'Starter Free',
        description: 'Automated Telegram posting for solo channel owners',
        price_bdt: 0,
        max_accounts: 1,
        max_tasks: 2,
        max_groups_per_task: 5,
        allow_mtproto: 0,
        min_interval_minutes: 15,
        is_active: 1,
        created_at: now,
        updated_at: now,
      },
      {
        id: 'plan_pro',
        slug: 'pro',
        name: 'Growth Pro',
        description: 'Multi-group campaigns with personal account sync and 5-minute schedules',
        price_bdt: 490,
        max_accounts: 5,
        max_tasks: 15,
        max_groups_per_task: 30,
        allow_mtproto: 1,
        min_interval_minutes: 5,
        is_active: 1,
        created_at: now,
        updated_at: now,
      },
      {
        id: 'plan_agency',
        slug: 'agency',
        name: 'Agency Scale',
        description: 'High-volume Telegram network orchestration for teams and agencies',
        price_bdt: 1490,
        max_accounts: 20,
        max_tasks: 60,
        max_groups_per_task: 100,
        allow_mtproto: 1,
        min_interval_minutes: 5,
        is_active: 1,
        created_at: now,
        updated_at: now,
      },
    ],
    users: [],
    tg_accounts: [],
    post_templates: [],
    autopost_tasks: [],
    target_groups: [],
    post_logs: [],
    payment_orders: [],
    subscription_orders: [],
    settings: [
      { key: 'site_url', value: '', updated_at: now },
      { key: 'site_name', value: 'TeleSync Cloud', updated_at: now },
      { key: 'site_tagline', value: 'Automated Telegram Multi-Group Publishing', updated_at: now },
      { key: 'logo_url', value: '', updated_at: now },
      { key: 'favicon_url', value: '', updated_at: now },
      { key: 'google_login_enabled', value: '0', updated_at: now },
      { key: 'google_client_id', value: '', updated_at: now },
      { key: 'google_client_secret_enc', value: '', updated_at: now },
      { key: 'google_client_secret_preview', value: '', updated_at: now },
      { key: 'app_base_url', value: '', updated_at: now },
      { key: 'mtproto_bridge_url', value: '', updated_at: now },
      { key: 'bridge_secret_enc', value: '', updated_at: now },
      { key: 'bridge_secret_preview', value: '', updated_at: now },
      { key: 'bridge_last_status', value: 'unconfigured', updated_at: now },
      { key: 'bridge_last_latency_ms', value: '', updated_at: now },
      { key: 'bridge_last_ping_at', value: '', updated_at: now },
      { key: 'bridge_last_cron_result', value: '', updated_at: now },
      { key: 'mtproto_bridge_timeout_ms', value: '3000', updated_at: now },
      { key: 'payment_gateway_url', value: '', updated_at: now },
      { key: 'takapulse_enabled', value: '0', updated_at: now },
      { key: 'takapulse_base_url', value: '', updated_at: now },
      { key: 'takapulse_brand_key', value: '', updated_at: now },
      { key: 'default_flood_wait_pause', value: '1', updated_at: now },
      { key: 'max_cron_batch_size', value: '25', updated_at: now },
      { key: 'maintenance_mode', value: '0', updated_at: now },
    ],
    schedules: [],
    system_logs: [],
    group_folders: [],
  };
}

const globalForD1 = globalThis as unknown as { __telesyncLocalD1Store?: StoreTables };

function getStore(): StoreTables {
  if (!globalForD1.__telesyncLocalD1Store) {
    globalForD1.__telesyncLocalD1Store = createInitialStore();
  } else {
    if (!Array.isArray(globalForD1.__telesyncLocalD1Store.post_templates)) {
      globalForD1.__telesyncLocalD1Store.post_templates = [];
    }
    if (!Array.isArray(globalForD1.__telesyncLocalD1Store.schedules)) {
      globalForD1.__telesyncLocalD1Store.schedules = [];
    }
    if (!Array.isArray(globalForD1.__telesyncLocalD1Store.system_logs)) {
      globalForD1.__telesyncLocalD1Store.system_logs = [];
    }
    if (!Array.isArray(globalForD1.__telesyncLocalD1Store.group_folders)) {
      globalForD1.__telesyncLocalD1Store.group_folders = [];
    }
    if (!Array.isArray(globalForD1.__telesyncLocalD1Store.subscription_orders)) {
      globalForD1.__telesyncLocalD1Store.subscription_orders = [];
    }
  }
  return globalForD1.__telesyncLocalD1Store;
}

function normalizeSql(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

function cloneRow<T>(row: Row | undefined): T | null {
  if (!row) return null;
  return { ...row } as T;
}

function sortByDesc(rows: Row[], col: string): Row[] {
  return [...rows].sort((a, b) => String(b[col] ?? '').localeCompare(String(a[col] ?? '')));
}

function sortByAsc(rows: Row[], col: string): Row[] {
  return [...rows].sort((a, b) => String(a[col] ?? '').localeCompare(String(b[col] ?? '')));
}

function executeLocalQuery(sqlRaw: string, params: unknown[]): Row[] {
  const sql = normalizeSql(sqlRaw);
  const store = getStore();

  // --- SETTINGS ---
  if (sql === 'SELECT value FROM settings WHERE key = ?') {
    const row = store.settings.find((s) => s.key === params[0]);
    return row ? [{ value: row.value }] : [];
  }
  if (sql === 'SELECT key, value FROM settings') {
    return store.settings.map((s) => ({ key: s.key, value: s.value }));
  }
  if (
    sql.startsWith(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE'
    )
  ) {
    const [key, value, updatedAt] = params;
    const existing = store.settings.find((s) => s.key === key);
    if (existing) {
      existing.value = String(value ?? '');
      existing.updated_at = String(updatedAt);
    } else {
      store.settings.push({
        key: String(key),
        value: String(value ?? ''),
        updated_at: String(updatedAt),
      });
    }
    return [];
  }

  // --- PLANS ---
  if (sql === 'SELECT * FROM plans WHERE is_active = 1 ORDER BY price_bdt ASC') {
    return [...store.plans]
      .filter((p) => Number(p.is_active) === 1)
      .sort((a, b) => Number(a.price_bdt) - Number(b.price_bdt));
  }
  if (sql === 'SELECT * FROM plans ORDER BY price_bdt ASC') {
    return [...store.plans].sort((a, b) => Number(a.price_bdt) - Number(b.price_bdt));
  }
  if (sql === 'SELECT * FROM plans WHERE id = ?') {
    const p = store.plans.find((x) => x.id === params[0]);
    return p ? [p] : [];
  }
  if (sql === 'SELECT * FROM plans WHERE id = ? OR slug = ?') {
    const p = store.plans.find((x) => x.id === params[0] || x.slug === params[1]);
    return p ? [p] : [];
  }
  if (sql.startsWith('UPDATE plans SET name = ?, description = ?, price_bdt = ?')) {
    const [
      name,
      description,
      price_bdt,
      max_accounts,
      max_tasks,
      max_groups_per_task,
      allow_mtproto,
      min_interval_minutes,
      updated_at,
      id,
    ] = params;
    const plan = store.plans.find((p) => p.id === id);
    if (plan) {
      plan.name = name;
      plan.description = description;
      plan.price_bdt = Number(price_bdt);
      plan.max_accounts = Number(max_accounts);
      plan.max_tasks = Number(max_tasks);
      plan.max_groups_per_task = Number(max_groups_per_task);
      plan.allow_mtproto = Number(allow_mtproto);
      plan.min_interval_minutes = Number(min_interval_minutes);
      plan.updated_at = updated_at;
    }
    return [];
  }

  // --- USERS ---
  if (sql === "SELECT COUNT(*) as count FROM users WHERE role = 'admin'") {
    return [{ count: store.users.filter((u) => u.role === 'admin').length }];
  }
  if (sql === 'SELECT COUNT(*) as count FROM users') {
    return [{ count: store.users.length }];
  }
  if (sql === 'SELECT * FROM users WHERE email = ?') {
    const u = store.users.find(
      (x) => String(x.email).toLowerCase() === String(params[0]).toLowerCase()
    );
    return u ? [u] : [];
  }
  if (sql === 'SELECT * FROM users WHERE id = ?') {
    const u = store.users.find((x) => x.id === params[0]);
    return u ? [u] : [];
  }
  if (sql.startsWith('SELECT * FROM users WHERE id IN (')) {
    const idSet = new Set(params.map((p) => String(p)));
    return store.users.filter((u) => idSet.has(String(u.id)));
  }
  if (sql === 'SELECT id, role, plan_status, plan_expires_at FROM users WHERE id = ?') {
    const u = store.users.find((x) => x.id === params[0]);
    return u
      ? [
          {
            id: u.id,
            role: u.role,
            plan_status: u.plan_status ?? 'expired',
            plan_expires_at: u.plan_expires_at ?? null,
          },
        ]
      : [];
  }
  if (
    sql ===
    'SELECT id, email, display_name, role, plan_id, plan_name, plan_status, plan_started_at, last_payment_ref, status, plan_expires_at, created_at FROM users ORDER BY created_at DESC'
  ) {
    return sortByDesc(store.users, 'created_at').map((u) => ({
      id: u.id,
      email: u.email,
      display_name: u.display_name,
      role: u.role,
      plan_id: u.plan_id,
      plan_name: u.plan_name ?? 'Free',
      plan_status: u.plan_status ?? 'expired',
      plan_started_at: u.plan_started_at ?? null,
      last_payment_ref: u.last_payment_ref ?? null,
      status: u.status,
      plan_expires_at: u.plan_expires_at,
      created_at: u.created_at,
    }));
  }
  if (
    sql ===
    'SELECT id, email, display_name, role, plan_id, status, plan_expires_at, created_at FROM users ORDER BY created_at DESC'
  ) {
    return sortByDesc(store.users, 'created_at').map((u) => ({
      id: u.id,
      email: u.email,
      display_name: u.display_name,
      role: u.role,
      plan_id: u.plan_id,
      status: u.status,
      plan_expires_at: u.plan_expires_at,
      created_at: u.created_at,
    }));
  }
  if (
    sql.startsWith(
      'INSERT INTO users (id, email, display_name, password_hash, role, plan_id, plan_name, plan_status, plan_started_at, plan_expires_at, status, created_at, updated_at)'
    )
  ) {
    const [
      id,
      email,
      display_name,
      password_hash,
      role,
      plan_id,
      plan_name,
      plan_status,
      plan_started_at,
      plan_expires_at,
      status,
      created_at,
      updated_at,
    ] = params;
    store.users.push({
      id,
      email,
      display_name,
      password_hash,
      role,
      plan_id,
      plan_name,
      plan_status,
      plan_started_at,
      plan_expires_at,
      last_payment_ref: null,
      status,
      created_at,
      updated_at,
    });
    return [];
  }
  if (
    sql.startsWith(
      'INSERT INTO users (id, email, display_name, password_hash, role, plan_id, status, created_at, updated_at)'
    )
  ) {
    const [id, email, display_name, password_hash, role, plan_id, status, created_at, updated_at] =
      params;
    store.users.push({
      id,
      email,
      display_name,
      password_hash,
      role,
      plan_id,
      plan_name: role === 'admin' ? 'Agency Scale' : 'Free',
      plan_status: role === 'admin' ? 'active' : 'expired',
      plan_started_at: role === 'admin' ? created_at : null,
      plan_expires_at: null,
      last_payment_ref: null,
      status,
      created_at,
      updated_at,
    });
    return [];
  }
  if (sql === 'UPDATE users SET plan_status = ?, updated_at = ? WHERE id = ?') {
    const [plan_status, updated_at, id] = params;
    const u = store.users.find((x) => x.id === id);
    if (u) {
      u.plan_status = plan_status;
      u.updated_at = updated_at;
    }
    return [];
  }
  if (sql === 'UPDATE users SET plan_status = ?, last_payment_ref = ?, updated_at = ? WHERE id = ?') {
    const [plan_status, last_payment_ref, updated_at, id] = params;
    const u = store.users.find((x) => x.id === id);
    if (u) {
      u.plan_status = plan_status;
      u.last_payment_ref = last_payment_ref;
      u.updated_at = updated_at;
    }
    return [];
  }
  if (sql === 'UPDATE users SET plan_status = ?, plan_expires_at = ?, updated_at = ? WHERE id = ?') {
    const [plan_status, plan_expires_at, updated_at, id] = params;
    const u = store.users.find((x) => x.id === id);
    if (u) {
      u.plan_status = plan_status;
      u.plan_expires_at = plan_expires_at;
      u.updated_at = updated_at;
    }
    return [];
  }
  if (sql === 'UPDATE users SET plan_id = ?, plan_expires_at = ?, updated_at = ? WHERE id = ?') {
    const [plan_id, plan_expires_at, updated_at, id] = params;
    const u = store.users.find((x) => x.id === id);
    if (u) {
      u.plan_id = plan_id;
      u.plan_expires_at = plan_expires_at;
      u.updated_at = updated_at;
    }
    return [];
  }
  if (
    sql ===
    'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_expires_at = ?, updated_at = ? WHERE id = ?'
  ) {
    const [plan_id, plan_name, plan_status, plan_expires_at, updated_at, id] = params;
    const u = store.users.find((x) => x.id === id);
    if (u) {
      u.plan_id = plan_id;
      u.plan_name = plan_name;
      u.plan_status = plan_status;
      u.plan_expires_at = plan_expires_at;
      u.updated_at = updated_at;
    }
    return [];
  }
  if (
    sql ===
    'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_started_at = ?, plan_expires_at = ?, last_payment_ref = ?, updated_at = ? WHERE id = ?'
  ) {
    const [
      plan_id,
      plan_name,
      plan_status,
      plan_started_at,
      plan_expires_at,
      last_payment_ref,
      updated_at,
      id,
    ] = params;
    const u = store.users.find((x) => x.id === id);
    if (u) {
      u.plan_id = plan_id;
      u.plan_name = plan_name;
      u.plan_status = plan_status;
      u.plan_started_at = plan_started_at;
      u.plan_expires_at = plan_expires_at;
      u.last_payment_ref = last_payment_ref;
      u.updated_at = updated_at;
    }
    return [];
  }
  if (
    sql ===
    'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_started_at = ?, plan_expires_at = ?, updated_at = ? WHERE id = ?'
  ) {
    const [plan_id, plan_name, plan_status, plan_started_at, plan_expires_at, updated_at, id] = params;
    const u = store.users.find((x) => x.id === id);
    if (u) {
      u.plan_id = plan_id;
      u.plan_name = plan_name;
      u.plan_status = plan_status;
      u.plan_started_at = plan_started_at;
      u.plan_expires_at = plan_expires_at;
      u.updated_at = updated_at;
    }
    return [];
  }
  if (
    sql ===
    'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_started_at = ?, plan_expires_at = ?, role = ?, status = ?, updated_at = ? WHERE id = ?'
  ) {
    const [
      plan_id,
      plan_name,
      plan_status,
      plan_started_at,
      plan_expires_at,
      role,
      status,
      updated_at,
      id,
    ] = params;
    const u = store.users.find((x) => x.id === id);
    if (u) {
      u.plan_id = plan_id;
      u.plan_name = plan_name;
      u.plan_status = plan_status;
      u.plan_started_at = plan_started_at;
      u.plan_expires_at = plan_expires_at;
      u.role = role;
      u.status = status;
      u.updated_at = updated_at;
    }
    return [];
  }
  if (sql === 'UPDATE users SET plan_id = ?, plan_name = ?, role = ?, status = ?, updated_at = ? WHERE id = ?') {
    const [plan_id, plan_name, role, status, updated_at, id] = params;
    const u = store.users.find((x) => x.id === id);
    if (u) {
      u.plan_id = plan_id;
      u.plan_name = plan_name;
      u.role = role;
      u.status = status;
      u.updated_at = updated_at;
    }
    return [];
  }
  if (sql === 'UPDATE users SET plan_id = ?, role = ?, status = ?, updated_at = ? WHERE id = ?') {
    const [plan_id, role, status, updated_at, id] = params;
    const u = store.users.find((x) => x.id === id);
    if (u) {
      u.plan_id = plan_id;
      u.role = role;
      u.status = status;
      u.updated_at = updated_at;
    }
    return [];
  }

  // --- TG ACCOUNTS ---
  if (sql === 'SELECT COUNT(*) as count FROM tg_accounts WHERE user_id = ?') {
    return [{ count: store.tg_accounts.filter((a) => a.user_id === params[0]).length }];
  }
  if (sql === 'SELECT COUNT(*) as count FROM tg_accounts') {
    return [{ count: store.tg_accounts.length }];
  }
  if (sql === 'SELECT * FROM tg_accounts WHERE id = ?') {
    const a = store.tg_accounts.find((x) => x.id === params[0]);
    return a ? [a] : [];
  }
  if (sql === 'SELECT * FROM tg_accounts WHERE id = ? AND user_id = ?') {
    const a = store.tg_accounts.find((x) => x.id === params[0] && x.user_id === params[1]);
    return a ? [a] : [];
  }
  if (
    sql.startsWith(
      'SELECT id, user_id, account_type, label, telegram_username, phone_masked, api_id, credential_preview, status, flood_wait_until, last_checked_at, created_at FROM tg_accounts WHERE user_id = ? ORDER BY created_at DESC'
    )
  ) {
    return sortByDesc(
      store.tg_accounts.filter((a) => a.user_id === params[0]),
      'created_at'
    ).map((a) => ({
      id: a.id,
      user_id: a.user_id,
      account_type: a.account_type,
      label: a.label,
      telegram_username: a.telegram_username,
      phone_masked: a.phone_masked,
      api_id: a.api_id,
      credential_preview: a.credential_preview,
      status: a.status,
      flood_wait_until: a.flood_wait_until,
      last_checked_at: a.last_checked_at,
      created_at: a.created_at,
    }));
  }
  if (sql.startsWith('INSERT INTO tg_accounts (')) {
    const [
      id,
      user_id,
      account_type,
      label,
      telegram_username,
      phone_masked,
      api_id,
      bot_token_enc,
      api_hash_enc,
      session_string_enc,
      credential_preview,
      status,
      last_checked_at,
      created_at,
      updated_at,
    ] = params;
    store.tg_accounts.push({
      id,
      user_id,
      account_type,
      label,
      telegram_username,
      phone_masked,
      api_id,
      bot_token_enc,
      api_hash_enc,
      session_string_enc,
      credential_preview,
      status,
      flood_wait_until: null,
      last_checked_at,
      created_at,
      updated_at,
    });
    return [];
  }
  if (
    sql === 'UPDATE tg_accounts SET status = ?, flood_wait_until = ?, updated_at = ? WHERE id = ?'
  ) {
    const [status, flood_wait_until, updated_at, id] = params;
    const a = store.tg_accounts.find((x) => x.id === id);
    if (a) {
      a.status = status;
      a.flood_wait_until = flood_wait_until;
      a.updated_at = updated_at;
    }
    return [];
  }
  if (
    sql ===
    'UPDATE tg_accounts SET status = ?, telegram_username = ?, last_checked_at = ?, updated_at = ? WHERE id = ?'
  ) {
    const [status, telegram_username, last_checked_at, updated_at, id] = params;
    const a = store.tg_accounts.find((x) => x.id === id);
    if (a) {
      a.status = status;
      a.telegram_username = telegram_username;
      a.last_checked_at = last_checked_at;
      a.updated_at = updated_at;
    }
    return [];
  }
  if (sql === 'DELETE FROM tg_accounts WHERE id = ? AND user_id = ?') {
    const [id, userId] = params;
    const taskIdsToRemove = new Set(
      store.autopost_tasks
        .filter((t) => t.account_id === id && t.user_id === userId)
        .map((t) => t.id)
    );
    store.tg_accounts = store.tg_accounts.filter((a) => !(a.id === id && a.user_id === userId));
    store.autopost_tasks = store.autopost_tasks.filter((t) => !taskIdsToRemove.has(t.id));
    store.target_groups = store.target_groups.filter((g) => !taskIdsToRemove.has(g.task_id));
    return [];
  }

  // --- POST TEMPLATES ---
  if (sql === 'SELECT * FROM post_templates WHERE user_id = ? ORDER BY updated_at DESC') {
    return sortByDesc(
      store.post_templates.filter((tpl) => tpl.user_id === params[0]),
      'updated_at'
    );
  }
  if (sql === 'SELECT * FROM post_templates WHERE id = ? AND user_id = ?') {
    const tpl = store.post_templates.find((x) => x.id === params[0] && x.user_id === params[1]);
    return tpl ? [tpl] : [];
  }
  if (sql.startsWith('INSERT INTO post_templates (')) {
    const [
      id,
      user_id,
      name,
      category,
      body_template,
      media_type,
      media_url,
      buttons_json,
      created_at,
      updated_at,
    ] = params;
    store.post_templates.push({
      id,
      user_id,
      name,
      category,
      body_template,
      media_type,
      media_url,
      buttons_json,
      created_at,
      updated_at,
    });
    return [];
  }
  if (sql.startsWith('UPDATE post_templates SET name = ?, category = ?, body_template = ?')) {
    const [
      name,
      category,
      body_template,
      media_type,
      media_url,
      buttons_json,
      updated_at,
      id,
      user_id,
    ] = params;
    const tpl = store.post_templates.find((x) => x.id === id && x.user_id === user_id);
    if (tpl) {
      tpl.name = name;
      tpl.category = category;
      tpl.body_template = body_template;
      tpl.media_type = media_type;
      tpl.media_url = media_url;
      tpl.buttons_json = buttons_json;
      tpl.updated_at = updated_at;
    }
    return [];
  }
  if (sql === 'DELETE FROM post_templates WHERE id = ? AND user_id = ?') {
    const [id, user_id] = params;
    store.post_templates = store.post_templates.filter(
      (x) => !(x.id === id && x.user_id === user_id)
    );
    return [];
  }

  // --- AUTOPOST TASKS ---
  if (sql === 'SELECT COUNT(*) as count FROM autopost_tasks WHERE user_id = ?') {
    return [{ count: store.autopost_tasks.filter((t) => t.user_id === params[0]).length }];
  }
  if (sql === 'SELECT COUNT(*) as count FROM autopost_tasks') {
    return [{ count: store.autopost_tasks.length }];
  }
  if (sql === "SELECT COUNT(*) as count FROM autopost_tasks WHERE status = 'active'") {
    return [{ count: store.autopost_tasks.filter((t) => t.status === 'active').length }];
  }
  if (sql === "SELECT COUNT(*) as count FROM autopost_tasks WHERE status = 'flood_wait'") {
    return [{ count: store.autopost_tasks.filter((t) => t.status === 'flood_wait').length }];
  }
  if (sql === 'SELECT * FROM autopost_tasks WHERE id = ?') {
    const t = store.autopost_tasks.find((x) => x.id === params[0]);
    return t ? [t] : [];
  }
  if (sql === 'SELECT * FROM autopost_tasks WHERE id = ? AND user_id = ?') {
    const t = store.autopost_tasks.find((x) => x.id === params[0] && x.user_id === params[1]);
    return t ? [t] : [];
  }
  if (sql === 'SELECT * FROM autopost_tasks WHERE user_id = ? ORDER BY created_at DESC') {
    return sortByDesc(
      store.autopost_tasks.filter((t) => t.user_id === params[0]),
      'created_at'
    );
  }
  if (sql === 'SELECT * FROM autopost_tasks ORDER BY updated_at DESC LIMIT 40') {
    return sortByDesc(store.autopost_tasks, 'updated_at').slice(0, 40);
  }
  if (sql === 'SELECT id, status, name FROM autopost_tasks WHERE id = ?') {
    const t = store.autopost_tasks.find((x) => x.id === params[0]);
    return t ? [{ id: t.id, status: t.status, name: t.name }] : [];
  }
  if (
    sql ===
    "SELECT id FROM autopost_tasks WHERE status = 'active' AND next_run_at <= ? ORDER BY next_run_at ASC LIMIT ?"
  ) {
    const [nowIso, limit] = params;
    return sortByAsc(
      store.autopost_tasks.filter(
        (t) => t.status === 'active' && String(t.next_run_at) <= String(nowIso)
      ),
      'next_run_at'
    )
      .slice(0, Number(limit))
      .map((t) => ({ id: t.id }));
  }
  if (sql.startsWith('INSERT INTO autopost_tasks (')) {
    const [
      id,
      user_id,
      account_id,
      template_id,
      name,
      source_type,
      source_ref,
      source_message_id,
      mode,
      message_template,
      media_type,
      media_url,
      buttons_json,
      spintax_enabled,
      interval_minutes,
      anti_ban_min_sec,
      anti_ban_max_sec,
      quiet_hours_enabled,
      active_start_time,
      active_end_time,
      schedule_timezone,
      active_days_json,
      flood_wait_pause,
      sandbox_mode,
      status,
      next_run_at,
      created_at,
      updated_at,
    ] = params;
    store.autopost_tasks.push({
      id,
      user_id,
      account_id,
      template_id,
      name,
      source_type,
      source_ref,
      source_message_id,
      mode,
      message_template,
      media_type,
      media_url,
      buttons_json,
      spintax_enabled,
      interval_minutes,
      anti_ban_min_sec,
      anti_ban_max_sec,
      quiet_hours_enabled,
      active_start_time,
      active_end_time,
      schedule_timezone,
      active_days_json,
      flood_wait_pause,
      sandbox_mode,
      status,
      last_run_at: null,
      next_run_at,
      total_sent: 0,
      total_failed: 0,
      last_error: null,
      created_at,
      updated_at,
    });
    return [];
  }
  if (
    sql.startsWith(
      'UPDATE autopost_tasks SET template_id = ?, message_template = ?, media_type = ?, media_url = ?, buttons_json = ?'
    )
  ) {
    const [template_id, message_template, media_type, media_url, buttons_json, updated_at, id, user_id] =
      params;
    const t = store.autopost_tasks.find((x) => x.id === id && x.user_id === user_id);
    if (t) {
      t.template_id = template_id;
      t.message_template = message_template;
      t.media_type = media_type;
      t.media_url = media_url;
      t.buttons_json = buttons_json;
      t.updated_at = updated_at;
    }
    return [];
  }
  if (sql.startsWith('UPDATE autopost_tasks SET template_id = ?, name = ?')) {
    const [
      template_id,
      name,
      source_type,
      source_ref,
      source_message_id,
      mode,
      message_template,
      media_type,
      media_url,
      buttons_json,
      spintax_enabled,
      interval_minutes,
      anti_ban_min_sec,
      anti_ban_max_sec,
      quiet_hours_enabled,
      active_start_time,
      active_end_time,
      schedule_timezone,
      active_days_json,
      flood_wait_pause,
      sandbox_mode,
      next_run_at,
      updated_at,
      id,
      user_id,
    ] = params;
    const t = store.autopost_tasks.find((x) => x.id === id && x.user_id === user_id);
    if (t) {
      t.template_id = template_id;
      t.name = name;
      t.source_type = source_type;
      t.source_ref = source_ref;
      t.source_message_id = source_message_id;
      t.mode = mode;
      t.message_template = message_template;
      t.media_type = media_type;
      t.media_url = media_url;
      t.buttons_json = buttons_json;
      t.spintax_enabled = Number(spintax_enabled);
      t.interval_minutes = Number(interval_minutes);
      t.anti_ban_min_sec = Number(anti_ban_min_sec);
      t.anti_ban_max_sec = Number(anti_ban_max_sec);
      t.quiet_hours_enabled = Number(quiet_hours_enabled);
      t.active_start_time = active_start_time;
      t.active_end_time = active_end_time;
      t.schedule_timezone = schedule_timezone;
      t.active_days_json = active_days_json;
      t.flood_wait_pause = Number(flood_wait_pause);
      t.sandbox_mode = Number(sandbox_mode);
      t.next_run_at = next_run_at;
      t.updated_at = updated_at;
    }
    return [];
  }
  if (
    sql ===
    'UPDATE autopost_tasks SET status = ?, last_error = ?, next_run_at = ?, updated_at = ? WHERE id = ?'
  ) {
    const [status, last_error, next_run_at, updated_at, id] = params;
    const t = store.autopost_tasks.find((x) => x.id === id);
    if (t) {
      t.status = status;
      t.last_error = last_error;
      t.next_run_at = next_run_at;
      t.updated_at = updated_at;
    }
    return [];
  }
  if (
    sql ===
    'UPDATE autopost_tasks SET last_run_at = ?, next_run_at = ?, last_error = ?, updated_at = ? WHERE id = ?'
  ) {
    const [last_run_at, next_run_at, last_error, updated_at, id] = params;
    const t = store.autopost_tasks.find((x) => x.id === id);
    if (t) {
      t.last_run_at = last_run_at;
      t.next_run_at = next_run_at;
      t.last_error = last_error;
      t.updated_at = updated_at;
    }
    return [];
  }
  if (
    sql.startsWith(
      'UPDATE autopost_tasks SET status = ?, last_run_at = ?, next_run_at = ?, total_sent = total_sent + ?'
    )
  ) {
    const [status, last_run_at, next_run_at, sentInc, failInc, last_error, updated_at, id] = params;
    const t = store.autopost_tasks.find((x) => x.id === id);
    if (t) {
      t.status = status;
      t.last_run_at = last_run_at;
      t.next_run_at = next_run_at;
      t.total_sent = Number(t.total_sent || 0) + Number(sentInc || 0);
      t.total_failed = Number(t.total_failed || 0) + Number(failInc || 0);
      t.last_error = last_error;
      t.updated_at = updated_at;
    }
    return [];
  }
  if (
    sql ===
    "UPDATE autopost_tasks SET status = 'paused', last_error = ?, updated_at = ? WHERE user_id = ? AND status = 'active'"
  ) {
    const [last_error, updated_at, user_id] = params;
    for (const t of store.autopost_tasks) {
      if (t.user_id === user_id && t.status === 'active') {
        t.status = 'paused';
        t.last_error = last_error;
        t.updated_at = updated_at;
      }
    }
    return [];
  }
  if (sql === 'DELETE FROM autopost_tasks WHERE id = ? AND user_id = ?') {
    const [id, user_id] = params;
    store.autopost_tasks = store.autopost_tasks.filter(
      (t) => !(t.id === id && t.user_id === user_id)
    );
    store.target_groups = store.target_groups.filter((g) => g.task_id !== id);
    return [];
  }

  // --- TARGET GROUPS ---
  if (sql === 'SELECT COUNT(*) as count FROM target_groups WHERE user_id = ?') {
    return [{ count: store.target_groups.filter((g) => g.user_id === params[0]).length }];
  }
  if (sql === 'SELECT * FROM target_groups WHERE id = ? AND task_id = ? AND user_id = ?') {
    const g = store.target_groups.find(
      (x) => x.id === params[0] && x.task_id === params[1] && x.user_id === params[2]
    );
    return g ? [g] : [];
  }
  if (
    sql === 'SELECT * FROM target_groups WHERE task_id = ? AND is_active = 1 ORDER BY created_at ASC'
  ) {
    return sortByAsc(
      store.target_groups.filter((g) => g.task_id === params[0] && Number(g.is_active) === 1),
      'created_at'
    );
  }
  if (sql === 'SELECT * FROM target_groups WHERE user_id = ? ORDER BY created_at ASC') {
    return sortByAsc(
      store.target_groups.filter((g) => g.user_id === params[0]),
      'created_at'
    );
  }
  if (sql === 'SELECT * FROM target_groups ORDER BY created_at ASC') {
    return sortByAsc(store.target_groups, 'created_at');
  }
  if (
    sql ===
    'INSERT INTO target_groups (id, task_id, user_id, chat_id, title, is_active, last_status, health_status, consecutive_failures, auto_paused, last_error_tip, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, 0, 0, NULL, ?)'
  ) {
    const [id, task_id, user_id, chat_id, title, last_status, health_status, created_at] = params;
    store.target_groups.push({
      id,
      task_id,
      user_id,
      chat_id,
      title,
      is_active: 1,
      last_post_at: null,
      last_status,
      health_status,
      consecutive_failures: 0,
      auto_paused: 0,
      last_error_tip: null,
      created_at,
    });
    return [];
  }
  if (
    sql ===
    'UPDATE target_groups SET is_active = ?, last_post_at = ?, last_status = ?, health_status = ?, consecutive_failures = ?, auto_paused = ?, last_error_tip = ? WHERE id = ?'
  ) {
    const [
      is_active,
      last_post_at,
      last_status,
      health_status,
      consecutive_failures,
      auto_paused,
      last_error_tip,
      id,
    ] = params;
    const g = store.target_groups.find((x) => x.id === id);
    if (g) {
      g.is_active = Number(is_active);
      g.last_post_at = last_post_at;
      g.last_status = last_status;
      g.health_status = health_status;
      g.consecutive_failures = Number(consecutive_failures);
      g.auto_paused = Number(auto_paused);
      g.last_error_tip = last_error_tip;
    }
    return [];
  }
  if (
    sql ===
    'UPDATE target_groups SET is_active = 1, auto_paused = 0, consecutive_failures = 0, health_status = ?, last_error_tip = NULL WHERE id = ?'
  ) {
    const [health_status, id] = params;
    const g = store.target_groups.find((x) => x.id === id);
    if (g) {
      g.is_active = 1;
      g.auto_paused = 0;
      g.consecutive_failures = 0;
      g.health_status = health_status;
      g.last_error_tip = null;
    }
    return [];
  }
  if (sql === 'DELETE FROM target_groups WHERE task_id = ? AND user_id = ?') {
    const [task_id, user_id] = params;
    store.target_groups = store.target_groups.filter(
      (g) => !(g.task_id === task_id && g.user_id === user_id)
    );
    return [];
  }

  // --- POST LOGS ---
  if (sql.startsWith('INSERT INTO post_logs (')) {
    const [
      id,
      user_id,
      task_id,
      account_id,
      target_chat_id,
      target_title,
      dispatch_mode,
      transport,
      status,
      rendered_preview,
      anti_ban_delay_sec,
      telegram_message_id,
      error_code,
      error_message,
      duration_ms,
      created_at,
    ] = params;
    store.post_logs.push({
      id,
      user_id,
      task_id,
      account_id,
      target_chat_id,
      target_title,
      dispatch_mode,
      transport,
      status,
      rendered_preview,
      anti_ban_delay_sec,
      telegram_message_id,
      error_code,
      error_message,
      duration_ms,
      created_at,
    });
    return [];
  }
  if (sql === 'SELECT * FROM post_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 100') {
    return sortByDesc(
      store.post_logs.filter((l) => l.user_id === params[0]),
      'created_at'
    ).slice(0, 100);
  }
  if (sql === 'SELECT * FROM post_logs ORDER BY created_at DESC LIMIT 100') {
    return sortByDesc(store.post_logs, 'created_at').slice(0, 100);
  }
  if (sql === 'SELECT COUNT(*) as count FROM post_logs WHERE user_id = ? AND status = ?') {
    return [
      {
        count: store.post_logs.filter((l) => l.user_id === params[0] && l.status === params[1])
          .length,
      },
    ];
  }
  if (sql === 'SELECT COUNT(*) as count FROM post_logs WHERE status = ?') {
    return [{ count: store.post_logs.filter((l) => l.status === params[0]).length }];
  }

  // --- PAYMENT ORDERS (TakaPulse) ---
  if (sql === 'SELECT * FROM payment_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 30') {
    return sortByDesc(
      store.payment_orders.filter((o) => o.user_id === params[0]),
      'created_at'
    ).slice(0, 30);
  }
  if (sql === 'SELECT * FROM payment_orders ORDER BY created_at DESC LIMIT 50') {
    return sortByDesc(store.payment_orders, 'created_at').slice(0, 50);
  }
  if (sql === 'SELECT * FROM payment_orders WHERE id = ?') {
    const o = store.payment_orders.find((x) => x.id === params[0]);
    return o ? [o] : [];
  }
  if (sql === 'SELECT * FROM payment_orders WHERE id = ? AND user_id = ?') {
    const o = store.payment_orders.find((x) => x.id === params[0] && x.user_id === params[1]);
    return o ? [o] : [];
  }
  if (sql.startsWith('INSERT INTO payment_orders (')) {
    const [
      id,
      user_id,
      plan_id,
      gateway,
      gateway_payment_id,
      checkout_url,
      amount_bdt,
      status,
      gateway_response_note,
      created_at,
      updated_at,
    ] = params;
    store.payment_orders.push({
      id,
      user_id,
      plan_id,
      gateway,
      gateway_payment_id,
      checkout_url,
      amount_bdt: Number(amount_bdt),
      status,
      gateway_response_note,
      created_at,
      updated_at,
    });
    return [];
  }
  if (
    sql ===
    'UPDATE payment_orders SET status = ?, gateway_response_note = ?, updated_at = ? WHERE id = ?'
  ) {
    const [status, gateway_response_note, updated_at, id] = params;
    const o = store.payment_orders.find((x) => x.id === id);
    if (o) {
      o.status = status;
      o.gateway_response_note = gateway_response_note;
      o.updated_at = updated_at;
    }
    return [];
  }

  // --- SUBSCRIPTION ORDERS (30-Day Plan / Support Requests) ---
  if (sql === 'SELECT * FROM subscription_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 20') {
    return sortByDesc(
      store.subscription_orders.filter((o) => o.user_id === params[0]),
      'created_at'
    ).slice(0, 20);
  }
  if (sql === 'SELECT * FROM subscription_orders ORDER BY created_at DESC LIMIT 80') {
    return sortByDesc(store.subscription_orders, 'created_at').slice(0, 80);
  }
  if (sql === 'SELECT * FROM subscription_orders WHERE id = ?') {
    const found = store.subscription_orders.find((x) => x.id === params[0]);
    return found ? [found] : [];
  }
  if (sql.startsWith('INSERT INTO subscription_orders (')) {
    const [id, user_id, plan_id, plan_name, duration_days, amount, trx_id, note, status, created_at] =
      params;
    store.subscription_orders.push({
      id,
      user_id,
      plan_id,
      plan_name,
      duration_days: Number(duration_days),
      amount: Number(amount),
      trx_id,
      note,
      status,
      reviewed_by: null,
      reviewed_at: null,
      created_at,
    });
    return [];
  }
  if (sql === 'UPDATE subscription_orders SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?') {
    const [status, reviewed_by, reviewed_at, id] = params;
    const o = store.subscription_orders.find((x) => x.id === id);
    if (o) {
      o.status = status;
      o.reviewed_by = reviewed_by;
      o.reviewed_at = reviewed_at;
    }
    return [];
  }

  // system_logs
  if (sql.startsWith('INSERT INTO system_logs (')) {
    const [level, category, message, meta_json, user_id, created_at] = params;
    const nextId =
      store.system_logs.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1;
    store.system_logs.push({
      id: nextId,
      level,
      category,
      message,
      meta_json: meta_json ?? null,
      user_id: user_id ?? null,
      created_at: created_at || new Date().toISOString(),
    });
    if (store.system_logs.length > 500) {
      store.system_logs = store.system_logs.slice(-500);
    }
    return [];
  }
  if (sql.startsWith('SELECT * FROM system_logs')) {
    let rows = [...store.system_logs];
    let pIdx = 0;
    if (sql.includes('level = ?')) {
      const level = params[pIdx++];
      rows = rows.filter((r) => r.level === level);
    }
    if (sql.includes('category = ?')) {
      const category = params[pIdx++];
      rows = rows.filter((r) => r.category === category);
    }
    rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    const limit = Number(params[pIdx] ?? 100);
    return rows.slice(0, Number.isFinite(limit) && limit > 0 ? limit : 100);
  }
  if (sql === 'DELETE FROM system_logs') {
    store.system_logs = [];
    return [];
  }
  if (sql === 'DELETE FROM system_logs WHERE created_at < ?') {
    const cutoff = String(params[0] || '');
    store.system_logs = store.system_logs.filter((r) => String(r.created_at || '') >= cutoff);
    return [];
  }

  // --- SCHEDULES (SHARED */5 CRON) ---
  if (sql.includes("FROM schedules WHERE status = 'active' AND next_run_at <= ?")) {
    const cutoffSqlite = String(params[0] || '');
    const limit = Number(params[1] ?? 25);
    return sortByAsc(
      store.schedules.filter(
        (s) => s.status === 'active' && String(s.next_run_at || '') <= cutoffSqlite
      ),
      'next_run_at'
    ).slice(0, Number.isFinite(limit) && limit > 0 ? limit : 25);
  }
  if (sql.includes("FROM schedules WHERE status = 'active' AND next_run_at <= datetime('now')")) {
    const pad = (n: number) => String(n).padStart(2, '0');
    const d = new Date();
    const nowSqlite = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    const limit = Number(params[0] ?? 25);
    return sortByAsc(
      store.schedules.filter(
        (s) => s.status === 'active' && String(s.next_run_at || '') <= nowSqlite
      ),
      'next_run_at'
    ).slice(0, Number.isFinite(limit) && limit > 0 ? limit : 25);
  }
  if (sql === 'SELECT * FROM schedules WHERE task_id = ?') {
    const s = store.schedules.find((x) => x.task_id === params[0]);
    return s ? [s] : [];
  }
  if (sql === 'SELECT * FROM schedules WHERE user_id = ?') {
    return store.schedules.filter((x) => x.user_id === params[0]);
  }
  if (sql === 'SELECT * FROM schedules') {
    return [...store.schedules];
  }
  if (sql.startsWith('INSERT INTO schedules (')) {
    const [
      id,
      task_id,
      user_id,
      schedule_type,
      interval_minutes,
      daily_time,
      timezone,
      cron_slot,
      status,
      next_run_at,
      updated_at,
    ] = params;
    const existing = store.schedules.find((x) => x.task_id === task_id);
    if (existing) {
      existing.schedule_type = schedule_type;
      existing.interval_minutes = Number(interval_minutes);
      existing.daily_time = daily_time ?? null;
      existing.timezone = timezone || 'UTC';
      existing.cron_slot = cron_slot;
      existing.status = status;
      existing.next_run_at = next_run_at;
      existing.updated_at = updated_at;
    } else {
      store.schedules.push({
        id,
        task_id,
        user_id,
        schedule_type,
        interval_minutes: Number(interval_minutes),
        daily_time: daily_time ?? null,
        timezone: timezone || 'UTC',
        cron_slot,
        status,
        next_run_at,
        last_run_at: null,
        updated_at,
      });
    }
    return [];
  }
  if (sql === 'UPDATE schedules SET status = ?, next_run_at = ?, last_run_at = ?, updated_at = ? WHERE task_id = ?') {
    const [status, next_run_at, last_run_at, updated_at, task_id] = params;
    const s = store.schedules.find((x) => x.task_id === task_id);
    if (s) {
      s.status = status;
      s.next_run_at = next_run_at;
      s.last_run_at = last_run_at;
      s.updated_at = updated_at;
    }
    return [];
  }
  if (sql === 'UPDATE schedules SET status = ?, next_run_at = ?, updated_at = ? WHERE task_id = ?') {
    const [status, next_run_at, updated_at, task_id] = params;
    const s = store.schedules.find((x) => x.task_id === task_id);
    if (s) {
      s.status = status;
      s.next_run_at = next_run_at;
      s.updated_at = updated_at;
    }
    return [];
  }
  if (sql === "UPDATE schedules SET status = 'paused', updated_at = ? WHERE user_id = ? AND status = 'active'") {
    const [updated_at, user_id] = params;
    for (const s of store.schedules) {
      if (s.user_id === user_id && s.status === 'active') {
        s.status = 'paused';
        s.updated_at = updated_at;
      }
    }
    return [];
  }
  if (sql === 'DELETE FROM schedules WHERE task_id = ? AND user_id = ?') {
    const [task_id, user_id] = params;
    store.schedules = store.schedules.filter((s) => !(s.task_id === task_id && s.user_id === user_id));
    return [];
  }
  if (sql === 'DELETE FROM schedules WHERE task_id = ?') {
    const [task_id] = params;
    store.schedules = store.schedules.filter((s) => s.task_id !== task_id);
    return [];
  }

  // --- GROUP FOLDERS ---
  if (sql === 'SELECT * FROM group_folders WHERE user_id = ? ORDER BY created_at DESC') {
    return sortByDesc(
      store.group_folders.filter((f) => f.user_id === params[0]),
      'created_at'
    );
  }
  if (
    sql ===
    'SELECT * FROM group_folders WHERE user_id = ? AND account_id = ? ORDER BY created_at DESC'
  ) {
    return sortByDesc(
      store.group_folders.filter((f) => f.user_id === params[0] && f.account_id === params[1]),
      'created_at'
    );
  }
  if (sql === 'SELECT * FROM group_folders WHERE id = ? AND user_id = ?') {
    const found = store.group_folders.find((f) => f.id === params[0] && f.user_id === params[1]);
    return found ? [found] : [];
  }
  if (
    sql.startsWith(
      'INSERT INTO group_folders (id, user_id, account_id, name, source_type, group_ids_json, created_at)'
    )
  ) {
    const [id, user_id, account_id, name, source_type, group_ids_json, created_at] = params;
    store.group_folders.push({
      id,
      user_id,
      account_id,
      name,
      source_type,
      group_ids_json,
      created_at,
    });
    return [];
  }
  if (sql === 'DELETE FROM group_folders WHERE id = ? AND user_id = ?') {
    const [id, user_id] = params;
    store.group_folders = store.group_folders.filter(
      (f) => !(f.id === id && f.user_id === user_id)
    );
    return [];
  }

  return [];
}

class LocalD1Statement implements D1PreparedStatementLike {
  private readonly sql: string;
  private params: unknown[] = [];

  constructor(sql: string) {
    this.sql = sql;
  }

  bind(...values: unknown[]): D1PreparedStatementLike {
    this.params = values;
    return this;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const rows = executeLocalQuery(this.sql, this.params);
    const firstRow = rows[0];
    if (!firstRow) return null;
    if (colName) {
      return (firstRow[colName] ?? null) as T | null;
    }
    return cloneRow<T>(firstRow);
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }> {
    const rows = executeLocalQuery(this.sql, this.params);
    return {
      results: rows.map((r) => ({ ...r }) as T),
      success: true,
    };
  }

  async run(): Promise<{ success: boolean; meta?: Record<string, unknown> }> {
    executeLocalQuery(this.sql, this.params);
    return { success: true };
  }
}

export function getLocalD1Database(): D1DatabaseLike {
  return {
    prepare(query: string): D1PreparedStatementLike {
      return new LocalD1Statement(query);
    },
    async batch<T = Record<string, unknown>>(
      statements: D1PreparedStatementLike[]
    ): Promise<Array<{ results: T[]; success: boolean }>> {
      const out: Array<{ results: T[]; success: boolean }> = [];
      for (const stmt of statements) {
        out.push(await stmt.all<T>());
      }
      return out;
    },
  };
}
