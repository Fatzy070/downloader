import type {
  DownloadHistoryItem,
  SupportedPlatform,
} from '../types/downloader';
import { isSafeHttpsUrl } from './downloadSessionStorage';

export const DOWNLOAD_HISTORY_STORAGE_KEY = 'fatzy-download-history';
export const MAX_DOWNLOAD_HISTORY_ITEMS = 50;

const MAX_TITLE_LENGTH = 300;

const VALID_PLATFORMS: ReadonlySet<SupportedPlatform> = new Set([
  'tiktok',
  'instagram',
  'x',
  'facebook',
  'linkedin',
  'snapchat',
  'direct',
]);

function isSupportedPlatform(value: unknown): value is SupportedPlatform {
  return (
    typeof value === 'string' && VALID_PLATFORMS.has(value as SupportedPlatform)
  );
}

/**
 * Normalizes an HTTPS URL for duplicate detection (trims whitespace and normalizes
 * hostname/protocol casing via URL parsing while preserving path and query parameters).
 */
export function normalizeHistoryUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  try {
    return new URL(trimmed).toString();
  } catch {
    return trimmed;
  }
}

function generateHistoryId(now: number): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `hist-${now}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeHistoryItem(raw: unknown): DownloadHistoryItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;

  if (typeof record.id !== 'string' || !record.id.trim()) return null;
  if (!isSafeHttpsUrl(record.originalUrl)) return null;
  if (
    typeof record.downloadedAt !== 'number' ||
    !Number.isFinite(record.downloadedAt) ||
    record.downloadedAt <= 0
  ) {
    return null;
  }

  const item: DownloadHistoryItem = {
    id: record.id.trim(),
    originalUrl: record.originalUrl.trim(),
    downloadedAt: record.downloadedAt,
  };

  if (typeof record.title === 'string' && record.title.trim().length > 0) {
    item.title = record.title.trim().slice(0, MAX_TITLE_LENGTH);
  }

  if (isSafeHttpsUrl(record.thumbnail)) {
    item.thumbnail = record.thumbnail.trim();
  }

  if (isSupportedPlatform(record.platform)) {
    item.platform = record.platform;
  }

  return item;
}

function safeWriteHistory(items: DownloadHistoryItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      DOWNLOAD_HISTORY_STORAGE_KEY,
      JSON.stringify(items)
    );
  } catch {
    // Ignore SecurityError / QuotaExceededError so UI remains operational
  }
}

/**
 * Reads, validates, deduplicates, and caps persisted download history items.
 * Never throws if localStorage is unavailable or contains malformed JSON.
 */
export function readDownloadHistory(): DownloadHistoryItem[] {
  if (typeof window === 'undefined') return [];

  let rawText: string | null = null;
  try {
    rawText = window.localStorage.getItem(DOWNLOAD_HISTORY_STORAGE_KEY);
  } catch {
    return [];
  }

  if (!rawText) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    clearDownloadHistory();
    return [];
  }

  if (!Array.isArray(parsed)) {
    clearDownloadHistory();
    return [];
  }

  const sanitized: DownloadHistoryItem[] = [];
  for (const rawItem of parsed) {
    const clean = sanitizeHistoryItem(rawItem);
    if (clean) {
      sanitized.push(clean);
    }
  }

  // Sort newest first, deduplicate by normalized originalUrl, and enforce 50-item cap
  sanitized.sort((a, b) => b.downloadedAt - a.downloadedAt);

  const seenUrls = new Set<string>();
  const deduped: DownloadHistoryItem[] = [];

  for (const item of sanitized) {
    const key = normalizeHistoryUrl(item.originalUrl);
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    deduped.push(item);
    if (deduped.length >= MAX_DOWNLOAD_HISTORY_ITEMS) break;
  }

  return deduped;
}

export interface AddDownloadHistoryInput {
  originalUrl: string;
  title?: string | null;
  thumbnail?: string | null;
  platform?: SupportedPlatform | null;
  now?: number;
}

/**
 * Records a download attempt in browser history.
 * - Deduplicates matching URLs by updating the existing entry's metadata/timestamp and moving it to index 0.
 * - Enforces the latest-50-entries limit.
 * - Stores only the original media URL and reusable display metadata (never expiring CDN preview streams).
 */
export function addDownloadHistoryItem(
  input: AddDownloadHistoryInput,
  currentItems?: DownloadHistoryItem[]
): DownloadHistoryItem[] {
  const baseItems = currentItems ?? readDownloadHistory();
  if (!isSafeHttpsUrl(input.originalUrl)) {
    return baseItems;
  }

  const now = input.now ?? Date.now();
  const trimmedUrl = input.originalUrl.trim();
  const normalizedTarget = normalizeHistoryUrl(trimmedUrl);

  const existingMatch = baseItems.find(
    (item) => normalizeHistoryUrl(item.originalUrl) === normalizedTarget
  );

  const title =
    typeof input.title === 'string' && input.title.trim().length > 0
      ? input.title.trim().slice(0, MAX_TITLE_LENGTH)
      : existingMatch?.title;

  const thumbnail = isSafeHttpsUrl(input.thumbnail)
    ? input.thumbnail.trim()
    : existingMatch?.thumbnail;

  const platform = isSupportedPlatform(input.platform)
    ? input.platform
    : existingMatch?.platform;

  const nextEntry: DownloadHistoryItem = {
    id: existingMatch?.id ?? generateHistoryId(now),
    originalUrl: trimmedUrl,
    ...(title ? { title } : {}),
    ...(thumbnail ? { thumbnail } : {}),
    ...(platform ? { platform } : {}),
    downloadedAt: now,
  };

  const remaining = baseItems.filter(
    (item) => normalizeHistoryUrl(item.originalUrl) !== normalizedTarget
  );

  const updated = [nextEntry, ...remaining].slice(0, MAX_DOWNLOAD_HISTORY_ITEMS);
  safeWriteHistory(updated);
  return updated;
}

/**
 * Clears only the dedicated download history key (`fatzy-download-history`),
 * leaving theme preferences and active session state untouched.
 */
export function clearDownloadHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DOWNLOAD_HISTORY_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}
