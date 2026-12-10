import { useCallback, useEffect, useRef, useState } from 'react';
import type { McpBridge } from '../mcp-client.js';

interface ImageLoadResponse {
  artId: string;
  dataUrl: string;
}

const MAX_CONCURRENT_IMAGE_CALLS = 4;

export function useImageCache(bridge: McpBridge | null, projectId: string | null) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const inFlightRef = useRef<Set<string>>(new Set());
  const queueRef = useRef<string[]>([]);
  const activeCountRef = useRef(0);
  const projectIdRef = useRef<string | null>(projectId);

  useEffect(() => {
    if (projectIdRef.current !== projectId) {
      projectIdRef.current = projectId;
      inFlightRef.current.clear();
      queueRef.current = [];
      activeCountRef.current = 0;
      setUrls({});
    }
  }, [projectId]);

  const pumpQueue = useCallback(() => {
    if (!bridge || !projectIdRef.current) return;
    while (activeCountRef.current < MAX_CONCURRENT_IMAGE_CALLS && queueRef.current.length > 0) {
      const nextId = queueRef.current.shift();
      if (!nextId) break;
      const targetProject = projectIdRef.current;
      activeCountRef.current += 1;

      bridge
        .callTool<ImageLoadResponse>('app_get_image', {
          projectId: targetProject,
          artId: nextId,
        })
        .then((res) => {
          if (projectIdRef.current === targetProject && res?.dataUrl) {
            setUrls((prev) => (prev[nextId] === res.dataUrl ? prev : { ...prev, [nextId]: res.dataUrl }));
          }
        })
        .catch(() => {
          // Missing image file; leave uncached
        })
        .finally(() => {
          inFlightRef.current.delete(nextId);
          activeCountRef.current -= 1;
          pumpQueue();
        });
    }
  }, [bridge]);

  const requestImages = useCallback(
    (artIds: string[]) => {
      if (!bridge || !projectIdRef.current) return;
      for (const id of artIds) {
        if (!id || urls[id] || inFlightRef.current.has(id)) continue;
        inFlightRef.current.add(id);
        queueRef.current.push(id);
      }
      pumpQueue();
    },
    [bridge, pumpQueue, urls],
  );

  const primeImage = useCallback((artId: string, dataUrl: string) => {
    setUrls((prev) => ({ ...prev, [artId]: dataUrl }));
  }, []);

  return { urls, requestImages, primeImage };
}
