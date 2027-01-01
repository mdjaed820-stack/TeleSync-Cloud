export type UserRole = 'user' | 'admin';
export type UserStatus = 'active' | 'suspended';
export type PlanStatus = 'active' | 'pending' | 'expired';
export type SubscriptionOrderStatus = 'pending' | 'approved' | 'rejected';
export type AccountType = 'bot' | 'mtproto';
export type AccountStatus = 'connected' | 'flood_wait' | 'error' | 'disconnected';
export type SourceType = 'channel' | 'bot' | 'saved_messages';
export type DispatchMode = 'forward' | 'copy';
export type TaskStatus = 'active' | 'paused' | 'flood_wait' | 'error';
export type LogStatus = 'sent' | 'failed' | 'flood_wait' | 'skipped';
export type TransportType = 'bot_api' | 'mtproto_bridge' | 'sandbox';
export type PaymentOrderStatus = 'pending' | 'paid' | 'failed' | 'cancelled';
export type MediaType = 'none' | 'image' | 'video';
export type TemplateCategory = 'promo' | 'announcement' | 'digest' | 'alert';
export type GroupHealthStatus = 'healthy' | 'slow_mode' | 'muted_failed';
export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type ScheduleType = 'interval' | 'daily_time';

export interface ScheduleRow {
  id: string;
  task_id: string;
  user_id: string;
  schedule_type: ScheduleType;
  interval_minutes: number;
  daily_time: string | null;
  timezone: string;
  cron_slot: string;
  status: TaskStatus;
  next_run_at: string;
  last_run_at: string | null;
  updated_at: string;
}

export interface PostButton {
  label: string;
  url: string;
}

export interface PostTemplate {
  id: string;
  user_id: string;
  name: string;
  category: TemplateCategory;
  body_template: string;
  media_type: MediaType;
  media_url: string;
  buttons: PostButton[];
  created_at: string;
  updated_at: string;
}

export interface Plan {
  id: string;
  slug: string;
  name: string;
  description: string;
  price_bdt: number;
  max_accounts: number;
  max_tasks: number;
  max_groups_per_task: number;
  allow_mtproto: number;
  min_interval_minutes: number;
  is_active: number;
  created_at?: string;
  updated_at?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  plan_id: string;
  plan_name?: string;
  plan_status?: PlanStatus;
  plan_started_at?: string | null;
  last_payment_ref?: string | null;
  days_remaining?: number;
  status: UserStatus;
  plan_expires_at: string | null;
  created_at: string;
  plan?: Plan;
}

export interface SubscriptionOrder {
  id: string;
  user_id: string;
  user_email?: string;
  user_display_name?: string;
  plan_id: string;
  plan_name: string;
  duration_days: number;
  amount: number;
  trx_id: string;
  note: string;
  status: SubscriptionOrderStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface TgAccountPublic {
  id: string;
  user_id: string;
  account_type: AccountType;
  label: string;
  telegram_username: string;
  phone_masked: string;
  api_id: string;
  credential_preview: string;
  status: AccountStatus;
  flood_wait_until: string | null;
  last_checked_at: string | null;
  created_at: string;
}

export interface TargetGroup {
  id: string;
  task_id: string;
  user_id: string;
  chat_id: string;
  title: string;
  is_active: number;
  last_post_at: string | null;
  last_status: 'idle' | 'sent' | 'failed' | 'flood_wait';
  health_status?: GroupHealthStatus;
  consecutive_failures?: number;
  auto_paused?: number;
  last_error_tip?: string | null;
  created_at: string;
}

export interface LiveTelegramGroup {
  id: string;
  title: string;
  username: string;
  member_count: number;
  is_channel?: boolean;
}

export interface TelegramChatFolder {
  id: string;
  title: string;
  group_ids: string[];
  groups: LiveTelegramGroup[];
}

export interface GroupFolder {
  id: string;
  user_id: string;
  account_id: string;
  name: string;
  source_type: 'telegram' | 'custom';
  groups: LiveTelegramGroup[];
  created_at: string;
}

export interface LiveFolderSyncResult {
  ok: boolean;
  previewMode?: boolean;
  groups: LiveTelegramGroup[];
  folders: TelegramChatFolder[];
  message?: string;
}

export type LiveDialogType = 'group' | 'channel' | 'user';

export interface LiveDialog {
  id: string;
  title: string;
  type: LiveDialogType;
  username?: string;
  unread_count: number;
  last_message: string;
  last_message_date?: string;
}

export interface LiveMessage {
  id: string;
  sender: string;
  is_outgoing?: boolean;
  text: string;
  date: string;
}

export interface LiveSendResult {
  ok: boolean;
  chat_id: string;
  telegram_message_id: string;
  date?: string;
}

export interface AutopostTask {
  id: string;
  user_id: string;
  account_id: string;
  account_label?: string;
  account_type?: AccountType;
  template_id?: string | null;
  name: string;
  source_type: SourceType;
  source_ref: string;
  source_message_id: number | null;
  mode: DispatchMode;
  message_template: string;
  media_type?: MediaType;
  media_url?: string;
  buttons?: PostButton[];
  spintax_enabled: number;
  interval_minutes: number;
  schedule_type?: ScheduleType;
  daily_time?: string | null;
  cron_slot?: string;
  anti_ban_min_sec: number;
  anti_ban_max_sec: number;
  quiet_hours_enabled?: number;
  active_start_time?: string;
  active_end_time?: string;
  schedule_timezone?: string;
  active_days?: WeekdayKey[];
  flood_wait_pause: number;
  sandbox_mode: number;
  status: TaskStatus;
  last_run_at: string | null;
  next_run_at: string;
  total_sent: number;
  total_failed: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  groups: TargetGroup[];
}

export interface PostLog {
  id: string;
  user_id: string;
  task_id: string;
  task_name?: string;
  account_id: string;
  target_chat_id: string;
  target_title: string;
  dispatch_mode: DispatchMode;
  transport: TransportType;
  status: LogStatus;
  rendered_preview: string;
  anti_ban_delay_sec: number;
  telegram_message_id: string | null;
  error_code: string | null;
  error_message: string | null;
  duration_ms: number;
  created_at: string;
}

export interface PaymentOrder {
  id: string;
  user_id: string;
  user_email?: string;
  plan_id: string;
  plan_name?: string;
  gateway: string;
  gateway_payment_id: string;
  checkout_url: string;
  amount_bdt: number;
  status: PaymentOrderStatus;
  gateway_response_note: string;
  created_at: string;
  updated_at: string;
}

export interface SiteBranding {
  site_name: string;
  site_tagline: string;
  logo_url: string;
  favicon_url: string;
  site_url: string;
  google_login_enabled: boolean;
}

export interface PlatformSettings {
  site_url: string;
  detected_origin?: string;
  site_name: string;
  site_tagline: string;
  logo_url: string;
  favicon_url: string;
  google_login_enabled: '0' | '1' | string;
  google_client_id: string;
  google_client_secret?: string;
  google_client_secret_configured?: boolean;
  google_client_secret_preview?: string;
  bridge_last_status?: 'connected' | 'offline' | 'unconfigured' | string;
  bridge_last_latency_ms?: string;
  bridge_last_ping_at?: string;
  bridge_last_cron_result?: string;
  mtproto_bridge_timeout_ms: string;
  payment_gateway_url: string;
  default_flood_wait_pause: string;
  max_cron_batch_size: string;
  maintenance_mode: string;
}

export interface BridgeHealthPublic {
  ok: boolean;
  status: 'connected' | 'offline';
  latencyMs: number;
  lastCheckedAt: string;
}

export interface TakaPulsePaymentSettings {
  takapulse_enabled: '0' | '1' | string;
  takapulse_base_url: string;
  has_brand_key: boolean;
  brand_key_preview?: string;
  detected_origin?: string;
}

export interface KeepAlivePingResult {
  ok: boolean;
  status: 'connected' | 'offline' | 'online' | 'unconfigured';
  httpStatus?: number;
  latencyMs: number;
  lastPingAt: string;
  message: string;
}

export interface AdminUpdateStatus {
  configured: boolean;
  update_available: boolean;
  current_version: string;
  latest_version: string;
  release_notes: string;
  checked_at: string;
  can_trigger_update: boolean;
}

export type SystemLogLevel = 'info' | 'warn' | 'error';
export type SystemLogCategory = 'general' | 'auth' | 'dispatch' | 'bridge' | 'admin' | 'cron';

export interface SystemLog {
  id: number;
  level: SystemLogLevel;
  category: SystemLogCategory;
  message: string;
  meta_json: string | null;
  user_id: string | null;
  created_at: string;
}

export interface AuthSessionPayload {
  sub: string;
  email: string;
  role: UserRole;
  iat: number;
  exp: number;
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<{ success: boolean; meta?: Record<string, unknown> }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch?<T = Record<string, unknown>>(
    statements: D1PreparedStatementLike[]
  ): Promise<Array<{ results: T[]; success: boolean }>>;
}

export interface R2ObjectBodyLike {
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: { contentType?: string };
}

export interface R2BucketLike {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  delete?(key: string): Promise<void>;
}

export interface FetcherLike {
  fetch(input: Request | string | URL, init?: RequestInit): Promise<Response>;
}

export interface WorkerBindings {
  DB: D1DatabaseLike;
  ASSETS?: FetcherLike;
  MEDIA_BUCKET?: R2BucketLike;
  APP_URL?: string;
  APP_VERSION?: string;
  PACKAGE_SLUG?: string;
  MASTER_PANEL_URL?: string;
  DEPLOYMENT_UPDATE_TOKEN?: string;
  SESSION_ENCRYPTION_KEY?: string;
  ENCRYPTION_KEY?: string;
  SESSION_SECRET?: string;
  JWT_SECRET?: string;
  ADMIN_PASSCODE?: string;
  BRIDGE_URL?: string;
  BRIDGE_SECRET?: string;
  MASTER_BRIDGE_SECRET?: string;
  MTPROTO_BRIDGE_URL?: string;
  MTPROTO_BRIDGE_SECRET?: string;
  MTPROTO_BRIDGE_TIMEOUT_MS?: string;
  PAYMENT_GATEWAY_URL?: string;
  PAYMENT_GATEWAY_API_KEY?: string;
  PAYMENT_GATEWAY_WEBHOOK_SECRET?: string;
  CRON_SECRET?: string;
  R2_PREFIX?: string;
  R2_MEDIA_PREFIX?: string;
  MASTER_R2_BUCKET?: string;
  DEPLOYMENT_ID?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

export interface HonoAppEnv {
  Bindings: WorkerBindings;
  Variables: {
    authUser?: UserProfile;
    sessionPayload?: AuthSessionPayload;
  };
}
