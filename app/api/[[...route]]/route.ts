import { getLocalD1Database } from '@/lib/local-d1';
import type { WorkerBindings } from '@/lib/types';
import { createHonoApp } from '@/worker/app';

const app = createHonoApp();

function getRuntimeEnv(): WorkerBindings {
  return {
    DB: getLocalD1Database(),
    APP_URL: process.env.APP_URL || '',
    APP_VERSION: process.env.APP_VERSION || '1.0.0',
    PACKAGE_SLUG: process.env.PACKAGE_SLUG || '',
    MASTER_PANEL_URL: process.env.MASTER_PANEL_URL || '',
    DEPLOYMENT_UPDATE_TOKEN: process.env.DEPLOYMENT_UPDATE_TOKEN || '',
    SESSION_ENCRYPTION_KEY: process.env.SESSION_ENCRYPTION_KEY,
    ENCRYPTION_KEY: process.env.ENCRYPTION_KEY,
    SESSION_SECRET: process.env.SESSION_SECRET,
    JWT_SECRET: process.env.JWT_SECRET,
    ADMIN_PASSCODE: process.env.ADMIN_PASSCODE,
    BRIDGE_URL: process.env.BRIDGE_URL,
    BRIDGE_SECRET: process.env.BRIDGE_SECRET,
    MASTER_BRIDGE_SECRET: process.env.MASTER_BRIDGE_SECRET,
    MTPROTO_BRIDGE_URL: process.env.MTPROTO_BRIDGE_URL,
    MTPROTO_BRIDGE_SECRET: process.env.MTPROTO_BRIDGE_SECRET,
    MTPROTO_BRIDGE_TIMEOUT_MS: process.env.MTPROTO_BRIDGE_TIMEOUT_MS || '3000',
    PAYMENT_GATEWAY_URL: process.env.PAYMENT_GATEWAY_URL,
    PAYMENT_GATEWAY_API_KEY: process.env.PAYMENT_GATEWAY_API_KEY,
    PAYMENT_GATEWAY_WEBHOOK_SECRET: process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET,
    CRON_SECRET: process.env.CRON_SECRET,
    R2_PREFIX: process.env.R2_PREFIX,
    R2_MEDIA_PREFIX: process.env.R2_MEDIA_PREFIX,
    MASTER_R2_BUCKET: process.env.MASTER_R2_BUCKET,
    DEPLOYMENT_ID: process.env.DEPLOYMENT_ID,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  };
}

async function handle(request: Request): Promise<Response> {
  return app.fetch(request, getRuntimeEnv());
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;
