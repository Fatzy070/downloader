import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../lib/queryClient';
import {
  addDownloadHistoryItem,
  DOWNLOAD_HISTORY_STORAGE_KEY,
  MAX_DOWNLOAD_HISTORY_ITEMS,
  readDownloadHistory,
} from '../lib/downloadHistoryStorage';
import {
  DOWNLOAD_SESSION_STORAGE_KEY,
  FETCHING_SESSION_TTL_MS,
  MAX_AUTO_FETCH_RESUMES,
  READY_SESSION_TTL_MS,
} from '../lib/downloadSessionStorage';
import { Home } from '../pages/Home';
import * as api from '../services/api';
import type { VideoMetadata } from '../types/downloader';

function renderWithQueryClient(ui: React.ReactElement) {
  const testQueryClient = createQueryClient();
  return render(
    <QueryClientProvider client={testQueryClient}>{ui}</QueryClientProvider>
  );
}

const MOCK_VIDEO_METADATA: VideoMetadata = {
  id: '7123456789',
  url: 'https://www.tiktok.com/@creator/video/7123456789',
  title: 'Morning Espresso Routine',
  thumbnail: 'https://p16-sign.tiktokcdn.com/espresso.jpg',
  duration: 34,
  uploader: '@coffee_creator',
  platform: 'tiktok',
  extractor: 'TikTok',
  watermarkFreeAvailable: true,
  options: [
    {
      id: 'nowatermark',
      label: 'MP4 (No Watermark)',
      quality: '1080p Clean',
      ext: 'mp4',
      watermarkFree: true,
      hasAudio: true,
      filesizeApprox: 5_242_880,
    },
    {
      id: 'best',
      label: 'Best Quality (MP4)',
      quality: '1080p',
      ext: 'mp4',
      watermarkFree: true,
      hasAudio: true,
      filesizeApprox: 5_242_880,
    },
  ],
};

describe('Personal Universal Video Downloader Frontend', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the main downloader page with branding, URL input, and platform indicators', () => {
    renderWithQueryClient(<Home />);

    expect(
      screen.getByRole('heading', { level: 1, name: /Paste a link/i })
    ).toBeInTheDocument();
    expect(screen.getByTestId('github-link')).toHaveAttribute(
      'href',
      'https://github.com/Fatzy070/downloader'
    );
    expect(screen.getByLabelText(/Media URL/i)).toBeInTheDocument();
    expect(screen.getByTestId('fetch-button')).toBeInTheDocument();
    expect(screen.getByTestId('platform-badge-tiktok')).toBeInTheDocument();
    expect(screen.getByTestId('platform-badge-instagram')).toBeInTheDocument();
    expect(screen.getByTestId('platform-badge-x')).toBeInTheDocument();
    expect(screen.getByTestId('platform-badge-facebook')).toBeInTheDocument();
    expect(screen.getByTestId('platform-badge-linkedin')).toBeInTheDocument();
    expect(screen.getByTestId('platform-badge-snapchat')).toBeInTheDocument();
    expect(screen.getByTestId('platform-badge-direct')).toBeInTheDocument();
  });

  it('accepts text in the URL input field', async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<Home />);

    const input = screen.getByLabelText(/Media URL/i) as HTMLInputElement;
    await user.type(input, 'https://x.com/nasa/status/123456');

    expect(input.value).toBe('https://x.com/nasa/status/123456');
  });

  it('prevents empty submission and displays a validation error without calling the API', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(api, 'fetchVideoInfo');

    renderWithQueryClient(<Home />);

    await user.click(screen.getByTestId('fetch-button'));

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('error-message')).toHaveTextContent(
      /Please paste or enter a media URL/i
    );
  });

  it('displays loading state during metadata retrieval and renders the preview card on success', async () => {
    const user = userEvent.setup();

    let resolvePromise!: (val: VideoMetadata) => void;
    vi.spyOn(api, 'fetchVideoInfo').mockImplementation(
      () =>
        new Promise<VideoMetadata>((resolve) => {
          resolvePromise = resolve;
        })
    );

    renderWithQueryClient(<Home />);

    const input = screen.getByLabelText(/Media URL/i);
    await user.type(input, MOCK_VIDEO_METADATA.url);
    await user.click(screen.getByTestId('fetch-button'));

    // Verify loading indicator is shown and Fetch button is disabled
    expect(screen.getByTestId('loading-state')).toBeInTheDocument();
    expect(screen.getByTestId('fetch-button')).toBeDisabled();

    // Resolve the API call
    resolvePromise(MOCK_VIDEO_METADATA);

    await waitFor(() => {
      expect(screen.getByTestId('video-preview-card')).toBeInTheDocument();
    });

    expect(screen.getByText('Morning Espresso Routine')).toBeInTheDocument();
    expect(screen.getByText('@coffee_creator')).toBeInTheDocument();
    expect(screen.getByText('0:34')).toBeInTheDocument();

    const downloadBtn = screen.getByTestId('download-button') as HTMLAnchorElement;
    expect(downloadBtn).toHaveAttribute(
      'href',
      expect.stringContaining('/api/download?')
    );
    expect(downloadBtn).toHaveAttribute(
      'href',
      expect.stringContaining('option=nowatermark')
    );
  });

  it('displays API error messages in the interface when extraction fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'fetchVideoInfo').mockRejectedValue(
      new api.ApiClientError(
        'This content is private or requires platform authentication and cannot be downloaded.',
        403,
        'CONTENT_PRIVATE_OR_RESTRICTED'
      )
    );

    renderWithQueryClient(<Home />);

    const input = screen.getByLabelText(/Media URL/i);
    await user.type(input, 'https://www.instagram.com/reel/Cprivate123/');
    await user.click(screen.getByTestId('fetch-button'));

    await waitFor(() => {
      expect(screen.getByTestId('error-message')).toBeInTheDocument();
    });

    expect(screen.getByTestId('error-message')).toHaveTextContent(
      /private or requires platform authentication/i
    );
  });

  it('clears the current preview card and input when the Clear button is clicked', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'fetchVideoInfo').mockResolvedValue(MOCK_VIDEO_METADATA);

    renderWithQueryClient(<Home />);

    const input = screen.getByLabelText(/Media URL/i) as HTMLInputElement;
    await user.type(input, MOCK_VIDEO_METADATA.url);
    await user.click(screen.getByTestId('fetch-button'));

    await waitFor(() => {
      expect(screen.getByTestId('video-preview-card')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('clear-button'));

    expect(input.value).toBe('');
    expect(screen.queryByTestId('video-preview-card')).not.toBeInTheDocument();
  });

  it('plays inline video preview when previewUrl is available and falls back gracefully on playback error', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'fetchVideoInfo').mockResolvedValue({
      ...MOCK_VIDEO_METADATA,
      platform: 'x',
      previewUrl: 'https://video.twimg.com/ext_tw_video/123/pu/vid/720x1280/clip.mp4',
    });

    renderWithQueryClient(<Home />);

    const input = screen.getByLabelText(/Media URL/i);
    await user.type(input, 'https://x.com/nasa/status/123456');
    await user.click(screen.getByTestId('fetch-button'));

    const playBtn = await screen.findByTestId('play-preview-button');
    expect(playBtn).toBeInTheDocument();

    await user.click(playBtn);

    const videoPlayer = screen.getByTestId('video-preview-player') as HTMLVideoElement;
    expect(videoPlayer).toBeInTheDocument();
    expect(videoPlayer).toHaveAttribute(
      'src',
      'https://video.twimg.com/ext_tw_video/123/pu/vid/720x1280/clip.mp4'
    );
    expect(videoPlayer).toHaveAttribute('controls');

    // Direct CDN stream fails, so the player falls back to the server-proxied inline stream
    fireEvent.error(videoPlayer);

    const proxiedPlayer = screen.getByTestId('video-preview-player') as HTMLVideoElement;
    expect(proxiedPlayer.getAttribute('src')).toContain('/api/download?');
    expect(proxiedPlayer.getAttribute('src')).toContain('inline=1');

    // Proxied stream also fails: fall back to thumbnail + download controls
    fireEvent.error(proxiedPlayer);

    await waitFor(() => {
      expect(screen.queryByTestId('video-preview-player')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('preview-error-notice')).toHaveTextContent(
      /Preview playback unavailable/i
    );
    expect(screen.getByTestId('download-button')).toBeInTheDocument();
  });

  it('offers a playable preview for TikTok by streaming through the server when no direct previewUrl exists', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'fetchVideoInfo').mockResolvedValue({
      ...MOCK_VIDEO_METADATA,
      previewUrl: null,
    });

    renderWithQueryClient(<Home />);

    await user.type(screen.getByLabelText(/Media URL/i), MOCK_VIDEO_METADATA.url);
    await user.click(screen.getByTestId('fetch-button'));

    await user.click(await screen.findByTestId('play-preview-button'));

    const player = screen.getByTestId('video-preview-player') as HTMLVideoElement;
    const src = player.getAttribute('src') ?? '';
    expect(src).toContain('/api/download?');
    expect(src).toContain('option=best');
    expect(src).toContain('inline=1');
    expect(src).toContain(encodeURIComponent(MOCK_VIDEO_METADATA.url));
  });

  describe('Lightweight Frontend Download-State Persistence', () => {
    it('reconnects to in-flight POST /api/info after a page refresh during fetching without auto-downloading', async () => {
      const user = userEvent.setup();

      let resolveFirstFetch!: (val: VideoMetadata) => void;
      let resolveSecondFetch!: (val: VideoMetadata) => void;
      const fetchSpy = vi
        .spyOn(api, 'fetchVideoInfo')
        .mockImplementationOnce(
          () =>
            new Promise<VideoMetadata>((resolve) => {
              resolveFirstFetch = resolve;
            })
        )
        .mockImplementationOnce(
          () =>
            new Promise<VideoMetadata>((resolve) => {
              resolveSecondFetch = resolve;
            })
        );

      const firstRender = renderWithQueryClient(<Home />);

      await user.type(screen.getByLabelText(/Media URL/i), MOCK_VIDEO_METADATA.url);
      await user.click(screen.getByTestId('fetch-button'));

      expect(screen.getByTestId('loading-state')).toBeInTheDocument();
      const savedDuringFetch = JSON.parse(
        window.localStorage.getItem(DOWNLOAD_SESSION_STORAGE_KEY) ?? '{}'
      );
      expect(savedDuringFetch.phase).toBe('fetching');
      expect(savedDuringFetch.url).toBe(MOCK_VIDEO_METADATA.url);

      // Simulate browser refresh mid-fetch before first request settles in old tab
      firstRender.unmount();
      void resolveFirstFetch;

      renderWithQueryClient(<Home />);

      // URL input is restored, loading state resumes, and POST /api/info is re-triggered automatically
      expect((screen.getByLabelText(/Media URL/i) as HTMLInputElement).value).toBe(
        MOCK_VIDEO_METADATA.url
      );
      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledTimes(2);
        expect(screen.getByTestId('loading-state')).toBeInTheDocument();
      });
      expect(fetchSpy).toHaveBeenLastCalledWith(MOCK_VIDEO_METADATA.url);

      resolveSecondFetch(MOCK_VIDEO_METADATA);

      await waitFor(() => {
        expect(screen.getByTestId('video-preview-card')).toBeInTheDocument();
      });

      expect(screen.getByText('Morning Espresso Routine')).toBeInTheDocument();
      expect(screen.queryByTestId('download-started-feedback')).not.toBeInTheDocument();

      const savedAfterResolve = JSON.parse(
        window.localStorage.getItem(DOWNLOAD_SESSION_STORAGE_KEY) ?? '{}'
      );
      expect(savedAfterResolve.phase).toBe('ready');
    });

    it('restores ready preview card and selected format option on refresh without network requests or auto-download', async () => {
      const user = userEvent.setup();
      const metadataWithSignedPreview: VideoMetadata = {
        ...MOCK_VIDEO_METADATA,
        previewUrl: 'https://cdn.example.com/signed-clip.mp4?token=expiring_secret',
        options: [
          ...MOCK_VIDEO_METADATA.options,
          {
            id: 'audio',
            label: 'Audio Only (M4A)',
            quality: 'Best Audio',
            ext: 'm4a',
            hasAudio: true,
            filesizeApprox: 1_048_576,
          },
        ],
      };

      const fetchSpy = vi
        .spyOn(api, 'fetchVideoInfo')
        .mockResolvedValue(metadataWithSignedPreview);

      const firstRender = renderWithQueryClient(<Home />);

      await user.type(screen.getByLabelText(/Media URL/i), MOCK_VIDEO_METADATA.url);
      await user.click(screen.getByTestId('fetch-button'));

      await waitFor(() => {
        expect(screen.getByTestId('video-preview-card')).toBeInTheDocument();
      });

      // Switch selected format to Audio Only (M4A)
      const audioRadio = screen.getByRole('radio', { name: /Audio Only \(M4A\)/i });
      await user.click(audioRadio);
      expect(audioRadio).toBeChecked();

      // Verify signed previewUrl was stripped before persisting to localStorage
      const rawPersisted = JSON.parse(
        window.localStorage.getItem(DOWNLOAD_SESSION_STORAGE_KEY) ?? '{}'
      );
      expect(rawPersisted.videoInfo.previewUrl).toBeNull();
      expect(rawPersisted.selectedOptionId).toBe('audio');

      // Simulate page refresh
      firstRender.unmount();
      fetchSpy.mockClear();

      renderWithQueryClient(<Home />);

      expect(fetchSpy).not.toHaveBeenCalled();
      expect((screen.getByLabelText(/Media URL/i) as HTMLInputElement).value).toBe(
        MOCK_VIDEO_METADATA.url
      );
      expect(screen.getByTestId('video-preview-card')).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: /Audio Only \(M4A\)/i })).toBeChecked();

      const downloadBtn = screen.getByTestId('download-button') as HTMLAnchorElement;
      expect(downloadBtn.getAttribute('href')).toContain('option=audio');
      expect(downloadBtn).toHaveTextContent(/Download M4A/i);
      expect(screen.queryByTestId('download-started-feedback')).not.toBeInTheDocument();

      // Playing preview on restored card streams fresh via /api/download?...&inline=1 rather than expired CDN previewUrl
      await user.click(screen.getByTestId('play-preview-button'));
      const player = screen.getByTestId('video-preview-player') as HTMLVideoElement;
      expect(player.getAttribute('src')).toContain('/api/download?');
      expect(player.getAttribute('src')).toContain('inline=1');
    });

    it('clears persisted fetching state on extraction failure and caps auto-resumes to prevent infinite retry loops', async () => {
      // Simulate a page refresh during a fetch whose URL now fails on reconnect
      window.localStorage.setItem(
        DOWNLOAD_SESSION_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          phase: 'fetching',
          url: 'https://www.instagram.com/reel/Cdeleted999/',
          selectedOptionId: 'best',
          videoInfo: null,
          downloadTriggeredAt: null,
          updatedAt: Date.now(),
          resumeCount: 0,
        })
      );

      const fetchSpy = vi.spyOn(api, 'fetchVideoInfo').mockRejectedValue(
        new api.ApiClientError('Media could not be found.', 404, 'MEDIA_NOT_FOUND')
      );

      const firstReload = renderWithQueryClient(<Home />);

      await waitFor(() => {
        expect(screen.getByTestId('error-message')).toBeInTheDocument();
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(window.localStorage.getItem(DOWNLOAD_SESSION_STORAGE_KEY)).toBeNull();

      // Refreshing again must NOT re-trigger fetchVideoInfo
      firstReload.unmount();
      fetchSpy.mockClear();

      renderWithQueryClient(<Home />);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect((screen.getByLabelText(/Media URL/i) as HTMLInputElement).value).toBe('');

      // Also verify hard cap if a tab crashes/reloads repeatedly before fetch settles
      window.localStorage.setItem(
        DOWNLOAD_SESSION_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          phase: 'fetching',
          url: MOCK_VIDEO_METADATA.url,
          selectedOptionId: 'best',
          videoInfo: null,
          downloadTriggeredAt: null,
          updatedAt: Date.now(),
          resumeCount: MAX_AUTO_FETCH_RESUMES,
        })
      );

      cleanupReloadAndAssertClean(fetchSpy);
    });

    it('expires stale fetching (90s) and ready (30m) sessions and handles invalid or corrupted storage safely', () => {
      const fetchSpy = vi.spyOn(api, 'fetchVideoInfo');

      // 1. Expired fetching session (> 90s)
      window.localStorage.setItem(
        DOWNLOAD_SESSION_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          phase: 'fetching',
          url: MOCK_VIDEO_METADATA.url,
          selectedOptionId: 'best',
          videoInfo: null,
          downloadTriggeredAt: null,
          updatedAt: Date.now() - FETCHING_SESSION_TTL_MS - 1000,
          resumeCount: 0,
        })
      );
      cleanupReloadAndAssertClean(fetchSpy);

      // 2. Expired ready session (> 30m)
      window.localStorage.setItem(
        DOWNLOAD_SESSION_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          phase: 'ready',
          url: MOCK_VIDEO_METADATA.url,
          selectedOptionId: 'nowatermark',
          videoInfo: MOCK_VIDEO_METADATA,
          downloadTriggeredAt: null,
          updatedAt: Date.now() - READY_SESSION_TTL_MS - 1000,
          resumeCount: 0,
        })
      );
      cleanupReloadAndAssertClean(fetchSpy);

      // 3. Corrupted JSON & unavailable metadata (phase: 'ready' with null videoInfo)
      window.localStorage.setItem(DOWNLOAD_SESSION_STORAGE_KEY, '{corrupted-json');
      cleanupReloadAndAssertClean(fetchSpy);

      window.localStorage.setItem(
        DOWNLOAD_SESSION_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          phase: 'ready',
          url: MOCK_VIDEO_METADATA.url,
          selectedOptionId: 'best',
          videoInfo: null,
          downloadTriggeredAt: null,
          updatedAt: Date.now(),
          resumeCount: 0,
        })
      );
      cleanupReloadAndAssertClean(fetchSpy);

      // 4. Ready session with unavailable selectedOptionId falls back to first valid option
      window.localStorage.setItem(
        DOWNLOAD_SESSION_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          phase: 'ready',
          url: MOCK_VIDEO_METADATA.url,
          selectedOptionId: 'hd_4k_nonexistent',
          videoInfo: MOCK_VIDEO_METADATA,
          downloadTriggeredAt: null,
          updatedAt: Date.now(),
          resumeCount: 0,
        })
      );
      const fallbackView = renderWithQueryClient(<Home />);
      expect(screen.getByTestId('video-preview-card')).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: /MP4 \(No Watermark\)/i })).toBeChecked();
      fallbackView.unmount();
    });

    it('removes persisted session when Clear is clicked and degrades gracefully when localStorage throws', async () => {
      const user = userEvent.setup();
      vi.spyOn(api, 'fetchVideoInfo').mockResolvedValue(MOCK_VIDEO_METADATA);

      const view = renderWithQueryClient(<Home />);
      await user.type(screen.getByLabelText(/Media URL/i), MOCK_VIDEO_METADATA.url);
      await user.click(screen.getByTestId('fetch-button'));

      await waitFor(() => {
        expect(screen.getByTestId('video-preview-card')).toBeInTheDocument();
      });
      expect(window.localStorage.getItem(DOWNLOAD_SESSION_STORAGE_KEY)).not.toBeNull();

      await user.click(screen.getByTestId('clear-button'));
      expect(window.localStorage.getItem(DOWNLOAD_SESSION_STORAGE_KEY)).toBeNull();
      expect(screen.queryByTestId('video-preview-card')).not.toBeInTheDocument();
      view.unmount();

      // Simulate restricted browser context where localStorage throws SecurityError on session storage operations
      const getItemSpy = vi
        .spyOn(Storage.prototype, 'getItem')
        .mockImplementation((key: string) => {
          if (key === DOWNLOAD_SESSION_STORAGE_KEY) {
            throw new DOMException('Blocked', 'SecurityError');
          }
          return null;
        });
      const setItemSpy = vi
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation((key: string) => {
          if (key === DOWNLOAD_SESSION_STORAGE_KEY) {
            throw new DOMException('Blocked', 'QuotaExceededError');
          }
        });
      const removeItemSpy = vi
        .spyOn(Storage.prototype, 'removeItem')
        .mockImplementation((key: string) => {
          if (key === DOWNLOAD_SESSION_STORAGE_KEY) {
            throw new DOMException('Blocked', 'SecurityError');
          }
        });

      renderWithQueryClient(<Home />);
      await user.type(screen.getByLabelText(/Media URL/i), MOCK_VIDEO_METADATA.url);
      await user.click(screen.getByTestId('fetch-button'));

      await waitFor(() => {
        expect(screen.getByTestId('video-preview-card')).toBeInTheDocument();
      });

      await user.click(screen.getByTestId('clear-button'));
      expect(screen.queryByTestId('video-preview-card')).not.toBeInTheDocument();

      getItemSpy.mockRestore();
      setItemSpy.mockRestore();
      removeItemSpy.mockRestore();
    });
  });

  describe('Browser-Based Download History', () => {
    it('shows empty state initially, does not record history on metadata fetch or preview alone, and records an entry only when Download is clicked', async () => {
      const user = userEvent.setup();
      vi.spyOn(api, 'fetchVideoInfo').mockResolvedValue({
        ...MOCK_VIDEO_METADATA,
        previewUrl: 'https://cdn.example.com/expiring-preview.mp4?sig=temp123',
      });

      const firstRender = renderWithQueryClient(<Home />);

      // Empty state is visible and Clear History button is hidden
      expect(
        screen.getByRole('heading', { level: 2, name: /Recent Downloads/i })
      ).toBeInTheDocument();
      expect(screen.getByTestId('history-empty-state')).toBeInTheDocument();
      expect(screen.queryByTestId('clear-history-button')).not.toBeInTheDocument();

      // Fetching metadata and playing preview must NOT create a history entry
      await user.type(screen.getByLabelText(/Media URL/i), MOCK_VIDEO_METADATA.url);
      await user.click(screen.getByTestId('fetch-button'));

      await waitFor(() => {
        expect(screen.getByTestId('video-preview-card')).toBeInTheDocument();
      });
      await user.click(screen.getByTestId('play-preview-button'));

      expect(screen.getByTestId('history-empty-state')).toBeInTheDocument();
      expect(window.localStorage.getItem(DOWNLOAD_HISTORY_STORAGE_KEY)).toBeNull();

      // Prevent JSDOM anchor navigation noise while allowing normal click handler execution
      const preventAnchorNav = (e: MouseEvent) => {
        if ((e.target as HTMLElement | null)?.closest?.('a[data-testid="download-button"]')) {
          e.preventDefault();
        }
      };
      window.addEventListener('click', preventAnchorNav);

      try {
        await user.click(screen.getByTestId('download-button'));
      } finally {
        window.removeEventListener('click', preventAnchorNav);
      }

      // Entry appears immediately in UI and is saved without expiring previewUrl or /api/download stream URL
      expect(screen.queryByTestId('history-empty-state')).not.toBeInTheDocument();
      expect(screen.getAllByTestId('history-item')).toHaveLength(1);
      expect(screen.getByTestId('history-item-title')).toHaveTextContent(
        'Morning Espresso Routine'
      );
      expect(screen.getByTestId('history-item-platform')).toHaveTextContent('TikTok');
      expect(screen.getByTestId('history-item-url')).toHaveTextContent(
        MOCK_VIDEO_METADATA.url
      );

      const rawHistory = window.localStorage.getItem(DOWNLOAD_HISTORY_STORAGE_KEY) ?? '';
      expect(rawHistory).not.toContain('expiring-preview.mp4');
      expect(rawHistory).not.toContain('/api/download');
      const storedItems = JSON.parse(rawHistory);
      expect(storedItems).toHaveLength(1);
      expect(storedItems[0]).toMatchObject({
        originalUrl: MOCK_VIDEO_METADATA.url,
        title: MOCK_VIDEO_METADATA.title,
        thumbnail: MOCK_VIDEO_METADATA.thumbnail,
        platform: 'tiktok',
      });

      // Clicking the URL input's Clear button must NOT erase download history, and history survives page refresh
      await user.click(screen.getByTestId('clear-button'));
      expect(screen.getAllByTestId('history-item')).toHaveLength(1);

      firstRender.unmount();
      renderWithQueryClient(<Home />);

      expect(screen.getAllByTestId('history-item')).toHaveLength(1);
      expect(screen.getByTestId('history-item-title')).toHaveTextContent(
        'Morning Espresso Routine'
      );
    });

    it('re-fetches fresh metadata when Download Again is clicked without automatically starting a file download', async () => {
      const user = userEvent.setup();
      const savedUrl = 'https://x.com/nasa/status/987654321';
      addDownloadHistoryItem({
        originalUrl: savedUrl,
        title: 'Artemis Launch Highlights',
        thumbnail: 'https://pbs.twimg.com/media/artemis.jpg',
        platform: 'x',
        now: Date.now() - 60_000,
      });

      const refreshedMetadata: VideoMetadata = {
        ...MOCK_VIDEO_METADATA,
        id: '987654321',
        url: savedUrl,
        title: 'Artemis Launch Highlights (Fresh Metadata)',
        platform: 'x',
        extractor: 'twitter',
      };
      const fetchSpy = vi
        .spyOn(api, 'fetchVideoInfo')
        .mockResolvedValue(refreshedMetadata);

      renderWithQueryClient(<Home />);

      expect((screen.getByLabelText(/Media URL/i) as HTMLInputElement).value).toBe('');
      await user.click(screen.getByTestId('history-download-again-button'));

      expect((screen.getByLabelText(/Media URL/i) as HTMLInputElement).value).toBe(
        savedUrl
      );
      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(fetchSpy).toHaveBeenCalledWith(savedUrl);
        expect(screen.getByTestId('video-preview-card')).toBeInTheDocument();
      });

      expect(
        screen.getByText('Artemis Launch Highlights (Fresh Metadata)')
      ).toBeInTheDocument();
      expect(screen.queryByTestId('download-started-feedback')).not.toBeInTheDocument();
      expect(screen.getAllByTestId('history-item')).toHaveLength(1);
    });

    it('copies original URL via Copy Link with visible feedback and handles clipboard failures gracefully', async () => {
      const user = userEvent.setup();
      const targetUrl = 'https://www.instagram.com/reel/Ccoffee123/';
      addDownloadHistoryItem({
        originalUrl: targetUrl,
        title: 'Latte Art Pour',
        platform: 'instagram',
      });

      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: writeTextMock },
        configurable: true,
      });

      renderWithQueryClient(<Home />);

      const copyBtn = screen.getByTestId('history-copy-button');
      await user.click(copyBtn);

      expect(writeTextMock).toHaveBeenCalledWith(targetUrl);
      expect(copyBtn).toHaveTextContent(/Copied/i);

      // Simulate clipboard rejection (e.g. permission denied)
      writeTextMock.mockRejectedValueOnce(new Error('Clipboard blocked'));
      await user.click(copyBtn);

      await waitFor(() => {
        expect(copyBtn).toHaveTextContent(/Copy failed/i);
      });
    });

    it('requires confirmation before Clear History deletes entries and preserves unrelated localStorage keys', async () => {
      const user = userEvent.setup();
      window.localStorage.setItem('fatzy-theme', 'dark');
      window.localStorage.setItem(
        DOWNLOAD_SESSION_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          phase: 'ready',
          url: MOCK_VIDEO_METADATA.url,
          selectedOptionId: 'nowatermark',
          videoInfo: MOCK_VIDEO_METADATA,
          downloadTriggeredAt: null,
          updatedAt: Date.now(),
          resumeCount: 0,
        })
      );
      addDownloadHistoryItem({
        originalUrl: MOCK_VIDEO_METADATA.url,
        title: MOCK_VIDEO_METADATA.title,
        platform: 'tiktok',
      });

      renderWithQueryClient(<Home />);
      expect(screen.getAllByTestId('history-item')).toHaveLength(1);

      // Clicking Clear History opens confirmation without deleting anything yet
      await user.click(screen.getByTestId('clear-history-button'));
      expect(screen.getByTestId('clear-history-confirm-group')).toBeInTheDocument();
      expect(screen.getAllByTestId('history-item')).toHaveLength(1);

      // Canceling confirmation keeps history intact
      await user.click(screen.getByTestId('cancel-clear-history-button'));
      expect(
        screen.queryByTestId('clear-history-confirm-group')
      ).not.toBeInTheDocument();
      expect(screen.getAllByTestId('history-item')).toHaveLength(1);

      // Confirming Clear History deletes fatzy-download-history and shows empty state while keeping unrelated keys
      await user.click(screen.getByTestId('clear-history-button'));
      await user.click(screen.getByTestId('confirm-clear-history-button'));

      expect(screen.queryByTestId('history-item')).not.toBeInTheDocument();
      expect(screen.getByTestId('history-empty-state')).toBeInTheDocument();
      expect(window.localStorage.getItem(DOWNLOAD_HISTORY_STORAGE_KEY)).toBeNull();
      expect(window.localStorage.getItem('fatzy-theme')).toBe('dark');
      expect(window.localStorage.getItem(DOWNLOAD_SESSION_STORAGE_KEY)).not.toBeNull();
    });

    it('deduplicates repeated URLs by moving them to the top, enforces the 50-item limit, and handles broken thumbnails and malformed storage', () => {
      // 1. Seed 52 unique URLs and verify strict 50-item cap ordered newest first
      for (let i = 1; i <= 52; i++) {
        addDownloadHistoryItem({
          originalUrl: `https://www.tiktok.com/@creator/video/${1000 + i}`,
          title: `Clip #${i}`,
          platform: 'tiktok',
          now: 1_700_000_000_000 + i * 1000,
        });
      }

      let stored = readDownloadHistory();
      expect(stored).toHaveLength(MAX_DOWNLOAD_HISTORY_ITEMS);
      expect(stored[0]?.title).toBe('Clip #52');
      expect(stored[49]?.title).toBe('Clip #3');

      // 2. Re-downloading an existing URL updates its metadata/timestamp and moves it to index 0 without adding a duplicate
      const existingId = stored[10]!.id;
      const existingUrl = stored[10]!.originalUrl;
      addDownloadHistoryItem({
        originalUrl: `  ${existingUrl}  `,
        title: 'Updated Clip Title',
        thumbnail: 'https://cdn.example.com/broken-thumb.jpg',
        platform: 'tiktok',
        now: 1_700_000_999_000,
      });

      stored = readDownloadHistory();
      expect(stored).toHaveLength(MAX_DOWNLOAD_HISTORY_ITEMS);
      expect(stored[0]?.id).toBe(existingId);
      expect(stored[0]?.title).toBe('Updated Clip Title');
      expect(stored.filter((item) => item.originalUrl === existingUrl)).toHaveLength(1);

      // 3. Broken thumbnail image falls back cleanly in the UI
      const firstMount = renderWithQueryClient(<Home />);
      const thumbImg = screen.getAllByTestId('history-item-thumbnail')[0]!;
      fireEvent.error(thumbImg);
      expect(
        screen.getAllByTestId('history-thumbnail-fallback').length
      ).toBeGreaterThan(0);
      firstMount.unmount();

      // 4. Malformed localStorage JSON or mixed invalid items never crash the UI
      window.localStorage.setItem(DOWNLOAD_HISTORY_STORAGE_KEY, '{not-valid-json[');
      const corruptMount = renderWithQueryClient(<Home />);
      expect(screen.getByTestId('history-empty-state')).toBeInTheDocument();
      expect(window.localStorage.getItem(DOWNLOAD_HISTORY_STORAGE_KEY)).toBeNull();
      corruptMount.unmount();

      window.localStorage.setItem(
        DOWNLOAD_HISTORY_STORAGE_KEY,
        JSON.stringify([
          null,
          { id: 'bad-http', originalUrl: 'http://insecure.example.com/v.mp4', downloadedAt: 123 },
          {
            id: 'valid-no-thumb',
            originalUrl: 'https://www.snapchat.com/spotlight/W7_valid',
            title: 'Valid Spotlight Without Thumbnail',
            downloadedAt: 1_700_001_000_000,
          },
        ])
      );

      renderWithQueryClient(<Home />);
      expect(screen.getAllByTestId('history-item')).toHaveLength(1);
      expect(screen.getByTestId('history-item-title')).toHaveTextContent(
        'Valid Spotlight Without Thumbnail'
      );
      expect(screen.getByTestId('history-item-platform')).toHaveTextContent('Snapchat');
      expect(screen.getByTestId('history-thumbnail-fallback')).toBeInTheDocument();
    });
  });
});

function cleanupReloadAndAssertClean(fetchSpy: unknown) {
  const rendered = renderWithQueryClient(<Home />);
  expect(fetchSpy).not.toHaveBeenCalled();
  expect((screen.getByLabelText(/Media URL/i) as HTMLInputElement).value).toBe('');
  expect(screen.queryByTestId('video-preview-card')).not.toBeInTheDocument();
  expect(window.localStorage.getItem(DOWNLOAD_SESSION_STORAGE_KEY)).toBeNull();
  rendered.unmount();
}
