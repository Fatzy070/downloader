import type {
  DownloadOption,
  DownloadOptionId,
  SupportedPlatform,
  VideoMetadata,
} from '../types/downloader';

export const DOWNLOAD_SESSION_STORAGE_KEY = 'fatzy-download-session';
export const FETCHING_SESSION_TTL_MS = 90 * 1000;
export const READY_SESSION_TTL_MS = 30 * 60 * 1000;
export const MAX_AUTO_FETCH_RESUMES = 2;

const SESSION_SCHEMA_VERSION = 1 as const;
const MAX_URL_LENGTH = 2048;

const VALID_PLATFORMS: ReadonlySet<SupportedPlatform> = new Set([
  'tiktok',
  'instagram',
  'x',
  'facebook',
  'linkedin',
  'snapchat',
  'direct',
]);

const VALID_OPTION_IDS: ReadonlySet<DownloadOptionId> = new Set([
  'best',
  'nowatermark',
  'hd_1080p',
  'hd_720p',
  'sd_480p',
  'audio',
]);

const VALID_EXTENSIONS: ReadonlySet<DownloadOption['ext']> = new Set([
  'mp4',
  'm4a',
  'mp3',
  'webm',
]);

export interface PersistedDownloadSession {
  version: typeof SESSION_SCHEMA_VERSION;
  phase: 'fetching' | 'ready';
  url: string;
  selectedOptionId: DownloadOptionId;
  videoInfo: VideoMetadata | null;
  downloadTriggeredAt: number | null;
  updatedAt: number;
  resumeCount: number;
}

export function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return false;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    return true;
  } catch {
    return false;
  }
}

function isDownloadOptionId(value: unknown): value is DownloadOptionId {
  return typeof value === 'string' && VALID_OPTION_IDS.has(value as DownloadOptionId);
}

function isSupportedPlatform(value: unknown): value is SupportedPlatform {
  return typeof value === 'string' && VALID_PLATFORMS.has(value as SupportedPlatform);
}

function sanitizeDownloadOption(raw: unknown): DownloadOption | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;

  if (!isDownloadOptionId(record.id)) return null;
  if (typeof record.label !== 'string' || !record.label.trim()) return null;
  if (typeof record.quality !== 'string' || !record.quality.trim()) return null;
  if (
    typeof record.ext !== 'string' ||
    !VALID_EXTENSIONS.has(record.ext as DownloadOption['ext'])
  ) {
    return null;
  }
  if (typeof record.hasAudio !== 'boolean') return null;

  const filesizeApprox =
    typeof record.filesizeApprox === 'number' &&
    Number.isFinite(record.filesizeApprox) &&
    record.filesizeApprox > 0
      ? record.filesizeApprox
      : null;

  const option: DownloadOption = {
    id: record.id,
    label: record.label.trim(),
    quality: record.quality.trim(),
    ext: record.ext as DownloadOption['ext'],
    hasAudio: record.hasAudio,
    filesizeApprox,
  };

  if (typeof record.watermarkFree === 'boolean') {
    option.watermarkFree = record.watermarkFree;
  }

  return option;
}

/**
 * Validates and sanitizes VideoMetadata for safe storage and UI hydration.
 * Always strips `previewUrl` (`null`) so short-lived signed upstream CDN stream URLs
 * are neither persisted in localStorage nor used after expiration.
 */
export function sanitizeVideoMetadataForStorage(raw: unknown): VideoMetadata | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;

  if (typeof record.id !== 'string' || !record.id.trim()) return null;
  if (!isSafeHttpsUrl(record.url)) return null;
  if (typeof record.title !== 'string' || !record.title.trim()) return null;
  if (!isSupportedPlatform(record.platform)) return null;
  if (typeof record.extractor !== 'string' || !record.extractor.trim()) return null;
  if (typeof record.watermarkFreeAvailable !== 'boolean') return null;
  if (!Array.isArray(record.options) || record.options.length === 0) return null;

  const validatedOptions: DownloadOption[] = [];
  for (const item of record.options) {
    const cleanOpt = sanitizeDownloadOption(item);
    if (!cleanOpt) return null;
    validatedOptions.push(cleanOpt);
  }

  const resolvedUrl = isSafeHttpsUrl(record.resolvedUrl)
    ? record.resolvedUrl.trim()
    : undefined;
  const thumbnail = isSafeHttpsUrl(record.thumbnail) ? record.thumbnail.trim() : null;
  const duration =
    typeof record.duration === 'number' &&
    Number.isFinite(record.duration) &&
    record.duration >= 0
      ? record.duration
      : null;
  const uploader =
    typeof record.uploader === 'string' && record.uploader.trim()
      ? record.uploader.trim()
      : null;

  return {
    id: record.id.trim(),
    url: record.url.trim(),
    ...(resolvedUrl ? { resolvedUrl } : {}),
    previewUrl: null,
    title: record.title.trim(),
    thumbnail,
    duration,
    uploader,
    platform: record.platform,
    extractor: record.extractor.trim(),
    watermarkFreeAvailable: record.watermarkFreeAvailable,
    options: validatedOptions,
  };
}

export function resolveValidOptionId(
  candidateId: unknown,
  videoInfo: VideoMetadata
): DownloadOptionId {
  if (
    isDownloadOptionId(candidateId) &&
    videoInfo.options.some((opt) => opt.id === candidateId)
  ) {
    return candidateId;
  }
  return videoInfo.options[0]?.id ?? 'best';
}

function safeSetStorageItem(value: PersistedDownloadSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DOWNLOAD_SESSION_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Ignore SecurityError / QuotaExceededError in restricted browser contexts
  }
}

export function clearDownloadSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DOWNLOAD_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function readDownloadSession(now = Date.now()): PersistedDownloadSession | null {
  if (typeof window === 'undefined') return null;

  let rawText: string | null = null;
  try {
    rawText = window.localStorage.getItem(DOWNLOAD_SESSION_STORAGE_KEY);
  } catch {
    return null;
  }

  if (!rawText) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    clearDownloadSession();
    return null;
  }

  if (!parsed || typeof parsed !== 'object') {
    clearDownloadSession();
    return null;
  }

  const record = parsed as Record<string, unknown>;
  if (record.version !== SESSION_SCHEMA_VERSION) {
    clearDownloadSession();
    return null;
  }

  if (record.phase !== 'fetching' && record.phase !== 'ready') {
    clearDownloadSession();
    return null;
  }

  if (!isSafeHttpsUrl(record.url)) {
    clearDownloadSession();
    return null;
  }

  if (
    typeof record.updatedAt !== 'number' ||
    !Number.isFinite(record.updatedAt) ||
    record.updatedAt <= 0
  ) {
    clearDownloadSession();
    return null;
  }

  const ageMs = now - record.updatedAt;
  const maxTtlMs =
    record.phase === 'fetching' ? FETCHING_SESSION_TTL_MS : READY_SESSION_TTL_MS;

  if (ageMs < 0 || ageMs > maxTtlMs) {
    clearDownloadSession();
    return null;
  }

  const resumeCount =
    typeof record.resumeCount === 'number' &&
    Number.isInteger(record.resumeCount) &&
    record.resumeCount >= 0
      ? record.resumeCount
      : 0;

  const downloadTriggeredAt =
    typeof record.downloadTriggeredAt === 'number' &&
    Number.isFinite(record.downloadTriggeredAt) &&
    record.downloadTriggeredAt > 0
      ? record.downloadTriggeredAt
      : null;

  if (record.phase === 'fetching') {
    if (resumeCount >= MAX_AUTO_FETCH_RESUMES) {
      clearDownloadSession();
      return null;
    }

    return {
      version: SESSION_SCHEMA_VERSION,
      phase: 'fetching',
      url: record.url.trim(),
      selectedOptionId: isDownloadOptionId(record.selectedOptionId)
        ? record.selectedOptionId
        : 'best',
      videoInfo: null,
      downloadTriggeredAt: null,
      updatedAt: record.updatedAt,
      resumeCount,
    };
  }

  const sanitizedVideo = sanitizeVideoMetadataForStorage(record.videoInfo);
  if (!sanitizedVideo) {
    clearDownloadSession();
    return null;
  }

  const validatedOptionId = resolveValidOptionId(record.selectedOptionId, sanitizedVideo);

  return {
    version: SESSION_SCHEMA_VERSION,
    phase: 'ready',
    url: record.url.trim(),
    selectedOptionId: validatedOptionId,
    videoInfo: sanitizedVideo,
    downloadTriggeredAt,
    updatedAt: record.updatedAt,
    resumeCount: 0,
  };
}

export function writeFetchingSession(url: string, now = Date.now()): void {
  if (!isSafeHttpsUrl(url)) return;

  safeSetStorageItem({
    version: SESSION_SCHEMA_VERSION,
    phase: 'fetching',
    url: url.trim(),
    selectedOptionId: 'best',
    videoInfo: null,
    downloadTriggeredAt: null,
    updatedAt: now,
    resumeCount: 0,
  });
}

/**
 * Records an automatic fetch resume attempt on page load while preserving the original
 * `updatedAt` timestamp so repeated reloads cannot extend the 90-second TTL or loop endlessly.
 */
export function markFetchingSessionResumed(session: PersistedDownloadSession): boolean {
  if (session.phase !== 'fetching' || session.resumeCount >= MAX_AUTO_FETCH_RESUMES) {
    clearDownloadSession();
    return false;
  }

  safeSetStorageItem({
    ...session,
    resumeCount: session.resumeCount + 1,
  });
  return true;
}

export function writeReadySession(params: {
  url: string;
  videoInfo: VideoMetadata;
  selectedOptionId?: DownloadOptionId;
  downloadTriggeredAt?: number | null;
  now?: number;
}): void {
  const sanitizedVideo = sanitizeVideoMetadataForStorage(params.videoInfo);
  if (!sanitizedVideo) return;

  const effectiveUrl = isSafeHttpsUrl(params.url) ? params.url.trim() : sanitizedVideo.url;
  const validatedOptionId = resolveValidOptionId(params.selectedOptionId, sanitizedVideo);

  safeSetStorageItem({
    version: SESSION_SCHEMA_VERSION,
    phase: 'ready',
    url: effectiveUrl,
    selectedOptionId: validatedOptionId,
    videoInfo: sanitizedVideo,
    downloadTriggeredAt: params.downloadTriggeredAt ?? null,
    updatedAt: params.now ?? Date.now(),
    resumeCount: 0,
  });
}

export function updateReadySessionSelection(
  selectedOptionId: DownloadOptionId,
  now = Date.now()
): void {
  const current = readDownloadSession(now);
  if (!current || current.phase !== 'ready' || !current.videoInfo) return;

  const validatedOptionId = resolveValidOptionId(selectedOptionId, current.videoInfo);
  safeSetStorageItem({
    ...current,
    selectedOptionId: validatedOptionId,
    updatedAt: now,
  });
}

export function markSessionDownloadTriggered(now = Date.now()): void {
  const current = readDownloadSession(now);
  if (!current || current.phase !== 'ready' || !current.videoInfo) return;

  safeSetStorageItem({
    ...current,
    downloadTriggeredAt: now,
    updatedAt: now,
  });
}
