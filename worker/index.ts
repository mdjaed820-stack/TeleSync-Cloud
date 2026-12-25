import type { WorkerBindings } from '../lib/types';
import { createHonoApp } from './app';
import { runScheduledCronDispatch } from './dispatcher';

const app = createHonoApp();

interface ScheduledEventLike {
  cron: string;
  scheduledTime: number;
}

interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

const workerEntrypoint = {
  fetch(request: Request, env: WorkerBindings, ctx: ExecutionContextLike) {
    return app.fetch(request, env, ctx as never);
  },

  async scheduled(
    event: ScheduledEventLike,
    env: WorkerBindings,
    ctx: ExecutionContextLike
  ): Promise<void> {
    const cronExpr = event.cron || '*/5 * * * *';
    ctx.waitUntil(
      runScheduledCronDispatch(env, cronExpr).catch((err) => {
        console.error('[worker:scheduled] Cron dispatch failed', {
          cron: cronExpr,
          scheduledTime: event.scheduledTime,
          error: err instanceof Error ? err.message : String(err),
        });
      })
    );
  },
};

export default workerEntrypoint;
