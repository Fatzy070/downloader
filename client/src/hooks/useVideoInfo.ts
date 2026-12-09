import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { fetchVideoInfo } from '../services/api';
import type { VideoMetadata } from '../types/downloader';

export const VIDEO_INFO_QUERY_KEY = ['video-info'] as const;

export interface UseVideoInfoOptions {
  initialVideoInfo?: VideoMetadata | null;
  onSuccess?: (data: VideoMetadata, submittedUrl: string) => void;
  onError?: (error: Error, submittedUrl: string) => void;
}

export function useVideoInfo(options?: UseVideoInfoOptions) {
  const queryClient = useQueryClient();
  const [hydratedVideo, setHydratedVideo] = useState<VideoMetadata | null>(
    options?.initialVideoInfo ?? null
  );

  useEffect(() => {
    if (hydratedVideo) {
      queryClient.setQueryData(
        [...VIDEO_INFO_QUERY_KEY, hydratedVideo.url],
        hydratedVideo
      );
    }
  }, [hydratedVideo, queryClient]);

  const mutation = useMutation<VideoMetadata, Error, string>({
    mutationKey: VIDEO_INFO_QUERY_KEY,
    mutationFn: (url: string) => fetchVideoInfo(url),
    onMutate: () => {
      setHydratedVideo(null);
      // Clear any previous cached video metadata when fetching a new URL
      queryClient.removeQueries({ queryKey: VIDEO_INFO_QUERY_KEY });
    },
    onSuccess: (data, submittedUrl) => {
      queryClient.setQueryData([...VIDEO_INFO_QUERY_KEY, data.url], data);
      options?.onSuccess?.(data, submittedUrl);
    },
    onError: (err, submittedUrl) => {
      options?.onError?.(err, submittedUrl);
    },
  });

  const resetVideoInfo = useCallback(() => {
    setHydratedVideo(null);
    mutation.reset();
    queryClient.removeQueries({ queryKey: VIDEO_INFO_QUERY_KEY });
  }, [mutation, queryClient]);

  return {
    videoInfo: mutation.data ?? hydratedVideo ?? null,
    isLoading: mutation.isPending,
    isError: mutation.isError,
    isSuccess: mutation.isSuccess || Boolean(hydratedVideo),
    error: mutation.error,
    fetchInfo: mutation.mutate,
    fetchInfoAsync: mutation.mutateAsync,
    reset: resetVideoInfo,
  };
}
