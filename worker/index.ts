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
    ctx.waitUntil(runScheduledCronDispatch(env, event.cron || '* * * * *'));
  },
};

export default workerEntrypoint;
