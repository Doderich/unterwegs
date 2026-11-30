import type { Job } from '@/api/schemas';

export class JobFailedError extends Error {
  constructor(readonly job: Job) {
    super(job.error || `job ${job.status}`);
    this.name = 'JobFailedError';
  }
}

/**
 * Polls a v0.14 background job until it is done: resolves with the finished job, rejects with `JobFailedError` when
 * it failed or was cancelled, and with a timeout error when it takes longer than `timeoutMs`.
 */
export async function waitForJob(
  read: (id: string) => Promise<Job>,
  first: Job,
  {
    intervalMs = 1500,
    timeoutMs = 5 * 60_000,
    sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
    onStatus,
  }: {
    intervalMs?: number;
    timeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
    onStatus?: (status: string) => void;
  } = {},
): Promise<Job> {
  let job = first;
  for (let waited = 0; ; waited += intervalMs) {
    onStatus?.(job.status);
    if (job.status === 'succeeded') return job;
    if (job.status === 'failed' || job.status === 'cancelled') throw new JobFailedError(job);
    if (waited >= timeoutMs) throw new Error('timeout');
    await sleep(intervalMs);
    job = await read(job.id);
  }
}
