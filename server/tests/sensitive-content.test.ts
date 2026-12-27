import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMediaDownloadStream,
  extractMediaInfo,
  mapExtractorStderrToAppError,
} from '../src/adapters/ytdlp.adapter.js';

const NSFW_ERROR =
  'ERROR: [twitter] 1: NSFW tweet requires authentication. Use --cookies, --cookies-from-browser';
const PROTECTED_ERROR =
  'ERROR: [twitter] 1: You are not authorized to view this protected tweet. Use --cookies';
const URL_X = 'https://x.com/user/status/1';

describe('Sensitive X posts', () => {
  let dir: string;
  let cookies: string;

  /** Fake yt-dlp: fails as guest with `error`, succeeds with --cookies; logs the jar path per run. */
  function installFakeYtDlp(error: string) {
    const bin = path.join(dir, 'yt-dlp');
    fs.writeFileSync(
      bin,
      `#!/bin/sh
jar=""
while [ $# -gt 0 ]; do
  if [ "$1" = "--cookies" ]; then jar="$2"; fi
  shift
done
echo "run:$jar" >> "${dir}/runs"
if [ -z "$jar" ]; then echo "${error}" >&2; exit 1; fi
grep -q secret "$jar" || exit 1
echo rewritten > "$jar"
echo '{"id":"1"}'
`,
      { mode: 0o755 }
    );
    vi.stubEnv('YTDLP_PATH', bin);
  }

  const runs = () => fs.readFileSync(path.join(dir, 'runs'), 'utf8').trim().split('\n');

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sensitive-test-'));
    cookies = path.join(dir, 'x-cookies.txt');
    fs.writeFileSync(cookies, 'secret');
    vi.stubEnv('X_COOKIES_FILE', cookies);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('maps sensitive and protected posts to different errors', () => {
    expect(mapExtractorStderrToAppError(NSFW_ERROR).code).toBe('SENSITIVE_CONTENT');
    expect(mapExtractorStderrToAppError(PROTECTED_ERROR).code).toBe(
      'CONTENT_PRIVATE_OR_RESTRICTED'
    );
  });

  it('retries metadata with a temporary cookie copy, then removes it', async () => {
    installFakeYtDlp(NSFW_ERROR);
    await expect(extractMediaInfo(URL_X)).resolves.toEqual({ id: '1' });

    const [guest, authed] = runs();
    expect(guest).toBe('run:');
    const jar = authed!.slice('run:'.length);
    expect(jar).not.toBe(cookies);
    expect(fs.existsSync(path.dirname(jar))).toBe(false);
    expect(fs.readFileSync(cookies, 'utf8')).toBe('secret');
  });

  it('retries downloads with cookies', async () => {
    installFakeYtDlp(NSFW_ERROR);
    const handle = await createMediaDownloadStream(URL_X, 'best', 'x');
    const chunks: Buffer[] = [];
    for await (const chunk of handle.stream) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString()).toContain('"id":"1"');
    expect(runs()).toHaveLength(2);
  });

  it('never uses cookies for protected posts', async () => {
    installFakeYtDlp(PROTECTED_ERROR);
    await expect(extractMediaInfo(URL_X)).rejects.toMatchObject({
      code: 'CONTENT_PRIVATE_OR_RESTRICTED',
    });
    expect(runs()).toEqual(['run:']);
  });

  it('returns SENSITIVE_CONTENT without a retry when no cookies are configured', async () => {
    vi.stubEnv('X_COOKIES_FILE', '');
    installFakeYtDlp(NSFW_ERROR);
    await expect(extractMediaInfo(URL_X)).rejects.toMatchObject({ code: 'SENSITIVE_CONTENT' });
    expect(runs()).toEqual(['run:']);
  });

  it('reports an unreadable cookies file', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('X_COOKIES_FILE', path.join(dir, 'missing.txt'));
    installFakeYtDlp(NSFW_ERROR);
    await expect(extractMediaInfo(URL_X)).rejects.toMatchObject({ code: 'X_COOKIES_UNAVAILABLE' });
  });
});
