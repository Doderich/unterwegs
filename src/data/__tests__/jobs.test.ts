import type { Job } from '@/api/schemas';

import { JobFailedError, waitForJob } from '../jobs';

/** v0.14 background jobs (#35): the Trip Book is made by the server and polled until it is there. */

const job = (status: string, extra: Partial<Job> = {}): Job => ({ id: 'j1', status, ...extra });
const instant = { sleep: async () => undefined, intervalMs: 1000 };

it('polls until the job succeeded', async () => {
  const answers = [job('running'), job('succeeded', { download_url: '/api/jobs/j1/download' })];
  const seen: string[] = [];
  const done = await waitForJob(async () => answers.shift()!, job('queued'), {
    ...instant,
    onStatus: (s) => seen.push(s),
  });
  expect(done.download_url).toBe('/api/jobs/j1/download');
  expect(seen).toEqual(['queued', 'running', 'succeeded']);
});

it('rejects with the server’s words when the job failed', async () => {
  await expect(waitForJob(async () => job('failed', { error: 'No room' }), job('queued'), instant)).rejects.toEqual(
    new JobFailedError(job('failed', { error: 'No room' })),
  );
});

it('gives up after the timeout', async () => {
  await expect(waitForJob(async () => job('running'), job('queued'), { ...instant, timeoutMs: 3000 })).rejects.toThrow(
    'timeout',
  );
});
