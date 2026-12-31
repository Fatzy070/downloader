import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Copy, Film, RotateCcw, Trash2 } from 'lucide-react';
import type { DownloadHistoryItem, SupportedPlatform } from '../types/downloader';
import { PLATFORM_LABELS } from './PlatformBadge';

interface DownloadHistoryProps {
  items: DownloadHistoryItem[];
  isFetching: boolean;
  onDownloadAgain: (originalUrl: string) => void;
  onClearHistory: () => void;
}

function inferPlatformFromUrl(rawUrl: string): SupportedPlatform | null {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok';
    if (
      host === 'instagram.com' ||
      host.endsWith('.instagram.com') ||
      host === 'instagr.am'
    ) {
      return 'instagram';
    }
    if (
      host === 'x.com' ||
      host.endsWith('.x.com') ||
      host === 'twitter.com' ||
      host.endsWith('.twitter.com') ||
      host === 't.co'
    ) {
      return 'x';
    }
    if (
      host === 'facebook.com' ||
      host.endsWith('.facebook.com') ||
      host === 'fb.watch' ||
      host === 'fb.gg'
    ) {
      return 'facebook';
    }
    if (
      host === 'linkedin.com' ||
      host.endsWith('.linkedin.com') ||
      host === 'lnkd.in'
    ) {
      return 'linkedin';
    }
    if (host === 'snapchat.com' || host.endsWith('.snapchat.com')) {
      return 'snapchat';
    }
    if (/\.(mp4|webm|mov|m4v|mp3|m4a|ogg|wav)(\?|$)/i.test(rawUrl)) {
      return 'direct';
    }
  } catch {
    // Ignore malformed URLs
  }
  return null;
}

function formatDownloadTimestamp(epochMs: number): {
  label: string;
  iso: string;
} {
  const date = new Date(epochMs);
  if (Number.isNaN(date.getTime())) {
    return { label: 'Unknown time', iso: '' };
  }

  try {
    const formatted = new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
    return { label: formatted, iso: date.toISOString() };
  } catch {
    return { label: date.toLocaleString(), iso: date.toISOString() };
  }
}

interface HistoryThumbnailProps {
  thumbnail?: string;
}

const HistoryThumbnail: React.FC<HistoryThumbnailProps> = ({ thumbnail }) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [thumbnail]);

  const showImage = Boolean(thumbnail) && !hasError;

  return (
    <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded border border-line bg-ink/[0.04] sm:w-24">
      {showImage ? (
        <img
          src={thumbnail}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setHasError(true)}
          data-testid="history-item-thumbnail"
          className="h-full w-full object-cover"
        />
      ) : (
        <div
          data-testid="history-thumbnail-fallback"
          aria-hidden="true"
          className="flex h-full w-full items-center justify-center text-muted"
        >
          <Film className="h-4 w-4 stroke-[1.5]" />
        </div>
      )}
    </div>
  );
};

type CopyStatus = 'idle' | 'copied' | 'failed';

export const DownloadHistory: React.FC<DownloadHistoryProps> = ({
  items,
  isFetching,
  onDownloadAgain,
  onClearHistory,
}) => {
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [copyState, setCopyState] = useState<{
    id: string;
    status: CopyStatus;
  } | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (items.length === 0 && confirmingClear) {
      setConfirmingClear(false);
    }
  }, [items.length, confirmingClear]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const scheduleCopyReset = () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopyState(null);
      copyTimerRef.current = null;
    }, 2500);
  };

  const handleCopyLink = async (item: DownloadHistoryItem) => {
    if (!navigator.clipboard?.writeText) {
      setCopyState({ id: item.id, status: 'failed' });
      scheduleCopyReset();
      return;
    }

    try {
      await navigator.clipboard.writeText(item.originalUrl);
      setCopyState({ id: item.id, status: 'copied' });
      scheduleCopyReset();
    } catch {
      setCopyState({ id: item.id, status: 'failed' });
      scheduleCopyReset();
    }
  };

  const handleConfirmClear = () => {
    onClearHistory();
    setConfirmingClear(false);
  };

  return (
    <section
      aria-labelledby="recent-downloads-heading"
      data-testid="download-history-section"
      className="mt-12 border-t border-line pt-8 sm:mt-14"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-baseline gap-2.5">
            <h2
              id="recent-downloads-heading"
              className="text-base font-semibold tracking-tight sm:text-lg"
            >
              Recent Downloads
            </h2>
            {items.length > 0 && (
              <span
                data-testid="history-count"
                className="font-mono text-[12px] text-muted"
              >
                {items.length}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[13px] text-muted">
            Saved locally in this browser when you start a download.
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex items-center">
            {confirmingClear ? (
              <div
                role="group"
                aria-label="Confirm clearing download history"
                data-testid="clear-history-confirm-group"
                className="flex flex-wrap items-center gap-2"
              >
                <span className="text-[13px] text-muted">Clear all history?</span>
                <button
                  type="button"
                  onClick={handleConfirmClear}
                  data-testid="confirm-clear-history-button"
                  className="inline-flex h-8 items-center rounded-md bg-accent px-2.5 text-[13px] font-medium text-accent-ink transition-opacity hover:opacity-90"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingClear(false)}
                  data-testid="cancel-clear-history-button"
                  className="inline-flex h-8 items-center rounded-md border border-line px-2.5 text-[13px] text-muted transition-colors hover:border-ink hover:text-ink"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingClear(true)}
                data-testid="clear-history-button"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-[13px] text-muted transition-colors hover:border-ink hover:text-ink"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear History
              </button>
            )}
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <div
          data-testid="history-empty-state"
          className="mt-4 rounded-md border border-dashed border-line bg-surface px-4 py-6 text-[13px] text-muted"
        >
          No recent downloads in this browser yet. Start a download above and the
          link will stay here for quick access.
        </div>
      ) : (
        <ul
          data-testid="history-list"
          className="mt-4 divide-y divide-line overflow-hidden rounded-md border border-line bg-surface"
        >
          {items.map((item) => {
            const effectivePlatform =
              item.platform ?? inferPlatformFromUrl(item.originalUrl);
            const platformLabel = effectivePlatform
              ? PLATFORM_LABELS[effectivePlatform]
              : null;
            const { label: dateLabel, iso: isoDate } = formatDownloadTimestamp(
              item.downloadedAt
            );
            const displayTitle = item.title?.trim() || 'Media download';
            const itemCopyStatus: CopyStatus =
              copyState?.id === item.id ? copyState.status : 'idle';

            return (
              <li
                key={item.id}
                data-testid="history-item"
                className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-ink/[0.015] sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                  <HistoryThumbnail thumbnail={item.thumbnail} />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-muted">
                      {platformLabel && (
                        <>
                          <span
                            data-testid="history-item-platform"
                            className="font-mono text-[11px] uppercase tracking-wider text-muted"
                          >
                            {platformLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <time
                        dateTime={isoDate || undefined}
                        data-testid="history-item-timestamp"
                        className="font-mono text-[12px] text-muted"
                      >
                        {dateLabel}
                      </time>
                    </div>

                    <p
                      title={displayTitle}
                      data-testid="history-item-title"
                      className="mt-0.5 truncate text-[14px] font-medium text-ink"
                    >
                      {displayTitle}
                    </p>

                    <p
                      title={item.originalUrl}
                      data-testid="history-item-url"
                      className="mt-0.5 truncate font-mono text-[12px] text-muted"
                    >
                      {item.originalUrl}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2 sm:pl-2">
                  <button
                    type="button"
                    onClick={() => handleCopyLink(item)}
                    aria-label={`Copy link for ${displayTitle}`}
                    data-testid="history-copy-button"
                    className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border border-line px-2.5 text-[13px] text-muted transition-colors hover:border-ink hover:text-ink sm:flex-initial"
                  >
                    {itemCopyStatus === 'copied' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-ink" />
                        <span className="text-ink">Copied</span>
                      </>
                    ) : itemCopyStatus === 'failed' ? (
                      <>
                        <AlertCircle className="h-3.5 w-3.5 text-accent" />
                        <span className="text-accent">Copy failed</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={isFetching}
                    onClick={() => onDownloadAgain(item.originalUrl)}
                    aria-label={`Download ${displayTitle} again`}
                    data-testid="history-download-again-button"
                    className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border border-line bg-ink/[0.03] px-3 text-[13px] font-medium text-ink transition-colors hover:border-ink hover:bg-ink/[0.06] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-initial"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Download Again</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div role="status" aria-live="polite" className="sr-only">
        {copyState?.status === 'copied' && 'Original media URL copied to clipboard.'}
        {copyState?.status === 'failed' && 'Unable to copy link to clipboard.'}
      </div>
    </section>
  );
};
