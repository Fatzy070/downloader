import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../lib/queryClient';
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
});

function cleanupReloadAndAssertClean(fetchSpy: unknown) {
  const rendered = renderWithQueryClient(<Home />);
  expect(fetchSpy).not.toHaveBeenCalled();
  expect((screen.getByLabelText(/Media URL/i) as HTMLInputElement).value).toBe('');
  expect(screen.queryByTestId('video-preview-card')).not.toBeInTheDocument();
  expect(window.localStorage.getItem(DOWNLOAD_SESSION_STORAGE_KEY)).toBeNull();
  rendered.unmount();
}
