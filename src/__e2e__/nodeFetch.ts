import { readFileSync } from 'fs';
import { request as httpRequest } from 'http';
import { request as httpsRequest } from 'https';

import type { MultipartUpload } from '@/api/upload';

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

/** Multipart uploads for the live tests: the file (a path, or a `file://` URI) read from disk and sent by hand. */
export const nodeUpload = (async (
  url: string,
  {
    file,
    fieldName,
    fields,
    headers,
    method = 'POST',
  }: {
    file: { uri: string; name: string; type: string };
    fieldName: string;
    fields: Record<string, string>;
    headers: Record<string, string>;
    method?: 'POST' | 'PATCH';
  },
) => {
  const boundary = `----unterwegs${Date.now()}`;
  const parts: Buffer[] = [];
  for (const [name, value] of Object.entries(fields))
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`,
    ),
    readFileSync(file.uri.replace(/^file:\/\//, '')),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  );
  const body = Buffer.concat(parts);
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const request = url.startsWith('http://') ? httpRequest : httpsRequest;
    const req = request(
      url,
      {
        method,
        headers: {
          ...headers,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': String(body.length),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}) satisfies MultipartUpload;
