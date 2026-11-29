import { request as httpRequest } from 'http';
import { request as httpsRequest } from 'https';

/**
 * Node's own HTTP(S) for the live tests (the jest preset replaces global fetch with a mock). Enough of fetch for the
 * API client; plain HTTP is for staging servers on the LAN.
 */
export const nodeFetch = ((
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
) =>
  new Promise((resolve, reject) => {
    const request = url.startsWith('http://') ? httpRequest : httpsRequest;
    const req = request(url, { method: init.method ?? 'GET', headers: init.headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const bytes = Buffer.concat(chunks);
        const body = bytes.toString('utf8');
        const status = res.statusCode ?? 0;
        resolve({
          status,
          ok: status >= 200 && status < 300,
          headers: { get: (h: string) => (res.headers[h.toLowerCase()] as string | undefined) ?? null },
          json: async () => JSON.parse(body),
          text: async () => body,
          arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        });
      });
    });
    req.on('error', reject);
    if (init.body) req.write(init.body);
    req.end();
  })) as unknown as typeof fetch;
