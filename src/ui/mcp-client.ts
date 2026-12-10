import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';
import { StudioSnapshotSchema, type StudioSnapshot } from '../shared/schemas.js';

export interface HostCapabilitiesSummary {
  canMessage: boolean;
  canUpdateContext: boolean;
  isEmbedded: boolean;
}

export interface McpBridge {
  capabilities: HostCapabilitiesSummary;
  callTool: <T>(name: string, args?: Record<string, unknown>) => Promise<T>;
  sendAgentMessage: (text: string) => Promise<void>;
  attachModelContext: (text: string) => Promise<void>;
  openFileInAuxPane: (filePath: string) => Promise<boolean>;
}

const ToggleAuxResultSchema = z.object({ isError: z.boolean().optional() }).passthrough();

function extractStructured<T>(result: {
  isError?: boolean;
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
}): T {
  if (result.isError) {
    const errText = result.content?.find((c) => c.type === 'text')?.text ?? 'Tool call failed';
    throw new Error(errText);
  }
  if (result.structuredContent !== undefined) {
    return result.structuredContent as T;
  }
  const text = result.content?.find((c) => c.type === 'text')?.text;
  if (text) {
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  }
  return undefined as unknown as T;
}

export async function connectMcpBridge(handlers: {
  onSnapshot: (snapshot: StudioSnapshot) => void;
  onToolLoading?: (loading: boolean) => void;
}): Promise<McpBridge> {
  const isEmbedded = typeof window !== 'undefined' && window.parent !== window;

  // Apply system theme fallback when previewed outside host
  if (!isEmbedded && typeof window !== 'undefined') {
    const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    return createStandalonePreviewBridge(handlers.onSnapshot);
  }

  const app = new App({ name: 'Game Studio', version: '1.0.0' }, {});

  // Register handlers BEFORE connect() so no notification is missed
  app.ontoolinput = () => {
    handlers.onToolLoading?.(true);
  };

  app.ontoolresult = (result) => {
    handlers.onToolLoading?.(false);
    const parsed = StudioSnapshotSchema.safeParse(result.structuredContent);
    if (parsed.success) {
      handlers.onSnapshot(parsed.data);
    }
  };

  app.ontoolcancelled = () => {
    handlers.onToolLoading?.(false);
  };

  app.onhostcontextchanged = (ctx) => {
    if (ctx.theme) {
      applyDocumentTheme(ctx.theme);
      document.documentElement.dataset.theme = ctx.theme;
    }
    if (ctx.styles?.variables) {
      applyHostStyleVariables(ctx.styles.variables);
    }
  };

  await app.connect();

  const ctx = app.getHostContext();
  if (ctx?.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.dataset.theme = ctx.theme;
  }
  if (ctx?.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }

  const hostCaps = app.getHostCapabilities();
  const capabilities: HostCapabilitiesSummary = {
    canMessage: Boolean(hostCaps?.message),
    canUpdateContext: Boolean(hostCaps?.updateModelContext),
    isEmbedded: true,
  };

  const bridge: McpBridge = {
    capabilities,
    async callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      const result = await app.callServerTool({ name, arguments: args });
      return extractStructured<T>(result);
    },
    async sendAgentMessage(text: string): Promise<void> {
      if (!capabilities.canMessage) {
        throw new Error('Messaging is only available when Game Studio is open in the Side Pane.');
      }
      await app.sendMessage({
        role: 'user',
        content: [{ type: 'text', text }],
      });
    },
    async attachModelContext(text: string): Promise<void> {
      if (!capabilities.canUpdateContext) {
        return;
      }
      await app.updateModelContext({
        content: [{ type: 'text', text }],
      });
    },
    async openFileInAuxPane(filePath: string): Promise<boolean> {
      try {
        const uri = filePath.startsWith('file://') ? filePath : `file://${encodeURI(filePath)}`;
        // Antigravity host extension method outside upstream AppRequest union
        const sendCustomRequest = app.request.bind(app) as (
          req: { method: string; params?: Record<string, unknown> },
          schema: typeof ToggleAuxResultSchema,
        ) => Promise<z.infer<typeof ToggleAuxResultSchema>>;
        const result = await sendCustomRequest(
          {
            method: 'com.google.antigravity/toggle-aux-pane',
            params: { tabType: 'fileView', uri },
          },
          ToggleAuxResultSchema,
        );
        return !result.isError;
      } catch {
        return false;
      }
    },
  };

  // Fetch current snapshot if ontoolresult did not deliver one yet
  try {
    const initial = await bridge.callTool<StudioSnapshot>('app_get_state', {});
    const parsed = StudioSnapshotSchema.safeParse(initial);
    if (parsed.success) {
      handlers.onSnapshot(parsed.data);
    }
  } catch {
    // Wait for ontoolresult
  }

  return bridge;
}

// Standalone preview bridge for local Vite dev/visual inspection outside Antigravity
function createStandalonePreviewBridge(
  onSnapshot: (snapshot: StudioSnapshot) => void,
): McpBridge {
  const previewSvg1 = `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#17202A"/><stop offset="60%" stop-color="#2C3E50"/><stop offset="100%" stop-color="#4A6070"/></linearGradient><radialGradient id="g" cx="62%" cy="38%" r="36%"><stop offset="0%" stop-color="#F6B26B" stop-opacity="0.9"/><stop offset="45%" stop-color="#D97736" stop-opacity="0.3"/><stop offset="100%" stop-color="#17202A" stop-opacity="0"/></radialGradient></defs><rect width="960" height="540" fill="url(#s)"/><rect width="960" height="540" fill="url(#g)"/><rect y="365" width="960" height="175" fill="#141C24"/><rect x="578" y="182" width="34" height="184" fill="#1C252E"/><rect x="583" y="162" width="24" height="20" fill="#F9D59B"/></svg>`)}`;
  const previewSvg2 = `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540"><rect width="960" height="540" fill="#151B22"/><line x1="220" y1="68" x2="740" y2="68" stroke="#4D6070" stroke-width="1.5"/><line x1="480" y1="54" x2="480" y2="82" stroke="#EB8846" stroke-width="2.5"/><rect x="64" y="446" width="220" height="44" rx="8" fill="#1D2630" stroke="#303E4D"/><rect x="80" y="463" width="142" height="10" rx="5" fill="#EB8846"/></svg>`)}`;

  const now = new Date().toISOString();
  let state: StudioSnapshot = {
    projects: [
      {
        id: 'cinderwatch',
        title: 'Cinderwatch',
        genre: 'Atmospheric Action-Adventure',
        logline: 'A lone lighthouse keeper restores dormant tide-beacons across a flooded archipelago.',
        engine: 'Godot 4',
        platforms: ['macOS', 'PC'],
        artDirection: 'Painterly gouache lighting, weathered Nordic basalt cliffs, warm lantern amber against slate fog',
        createdAt: now,
        updatedAt: now,
      },
    ],
    activeProject: {
      meta: {
        id: 'cinderwatch',
        title: 'Cinderwatch',
        genre: 'Atmospheric Action-Adventure',
        logline: 'A lone lighthouse keeper restores dormant tide-beacons across a flooded archipelago.',
        engine: 'Godot 4',
        platforms: ['macOS', 'PC'],
        artDirection: 'Painterly gouache lighting, weathered Nordic basalt cliffs, warm lantern amber against slate fog',
        createdAt: now,
        updatedAt: now,
      },
      projectDir: '~/.gemini/config/plugin-data/game-studio/projects/cinderwatch',
      gddDocs: [
        {
          id: 'vision',
          title: 'Cinderwatch — Vision & Pillars',
          section: 'vision',
          status: 'review',
          summary: 'High concept, three design pillars, and vertical slice guardrails.',
          linkedArtIds: ['art-1'],
          linkedSequenceIds: ['opening'],
          order: 0,
          updatedAt: now,
        },
        {
          id: 'lantern-tide',
          title: 'Lantern & Tide Mechanics',
          section: 'mechanics',
          status: 'draft',
          summary: 'Heat radius, oil economy, and rising-tide timing rules.',
          linkedArtIds: ['art-2'],
          linkedSequenceIds: ['opening'],
          order: 1,
          updatedAt: now,
        },
      ],
      storyboards: [
        {
          id: 'opening',
          title: 'Opening — The Cold Tide',
          act: 'Act I',
          description: 'Player awakens on the southern seawall and ignites the starter lantern.',
          order: 0,
          updatedAt: now,
          frames: [
            {
              id: 'f-1',
              title: 'Darkened Archipelago',
              shotType: 'wide',
              cameraMove: 'Slow Aerial Push-In',
              durationSec: 6,
              action: 'Fog rolls across basalt sea stacks. One amber spark pulses on the tower.',
              dialogue: '',
              audioCue: 'Distant buoy bell, cold surf',
              imageAssetId: 'art-1',
              imagePrompt: 'Wide establishing shot of a flooded Nordic archipelago in slate mist',
              status: 'rough',
            },
            {
              id: 'f-2',
              title: 'Lighting the Hand Lantern',
              shotType: 'close-up',
              cameraMove: 'Handheld Hold',
              durationSec: 4,
              action: 'Keeper strikes flint against brass. Warm glow illuminates etched compass marks.',
              dialogue: '"Three beacons left before the ice locks the strait."',
              audioCue: 'Sharp flint strike, warm flame ignition',
              imageAssetId: null,
              imagePrompt: 'Close-up of gloved hands lighting a brass tide-lantern, amber sparks',
              status: 'idea',
            },
            {
              id: 'f-3',
              title: 'First Playable Overlook',
              shotType: 'gameplay-hud',
              cameraMove: 'Orbit into Third-Person',
              durationSec: 5,
              action: 'Camera settles behind the keeper on the stone causeway as compass HUD fades in.',
              dialogue: '',
              audioCue: 'Soft cello ostinato enters',
              imageAssetId: 'art-2',
              imagePrompt: 'Third-person gameplay view looking down a basalt causeway toward a lighthouse',
              status: 'rough',
            },
          ],
        },
      ],
      conceptArt: [
        {
          id: 'art-1',
          title: 'Tide-Beacon Color Script',
          category: 'mood',
          tags: ['lighting', 'palette', 'lighthouse'],
          description: 'Slate sea mist balanced against warm sodium-amber lantern glow.',
          prompt: 'Painterly gouache concept art of a stone tide-beacon lighthouse on basalt sea cliffs at dusk',
          filename: 'tide-beacon.svg',
          mimeType: 'image/svg+xml',
          source: 'starter',
          createdAt: now,
        },
        {
          id: 'art-2',
          title: 'Archipelago HUD & Compass Spec',
          category: 'ui',
          tags: ['hud', 'compass', 'diegetic'],
          description: 'Minimal top-edge bearing strip and lantern charge gauge.',
          prompt: 'Minimal diegetic maritime game HUD with brass compass ribbon',
          filename: 'hud-spec.svg',
          mimeType: 'image/svg+xml',
          source: 'starter',
          createdAt: now,
        },
      ],
    },
    activeTab: 'storyboard',
    focusItemId: null,
    dataDir: '~/.gemini/config/plugin-data/game-studio',
    revision: 1,
    settings: { geminiApiKeySet: false, imageModel: 'gemini-2.5-flash-image' },
  };

  const docContents: Record<string, string> = {
    vision: '# Cinderwatch — Vision & Pillars\n\n## High Concept\nA lone lighthouse keeper restores dormant tide-beacons across a flooded archipelago.\n\n## Design Pillars\n1. **Readable Landmarks:** Every silhouette doubles as navigation.\n2. **Fire vs. Tide:** Managing lantern warmth against rising water drives puzzles.\n',
    'lantern-tide': '# Lantern & Tide Mechanics\n\n## Lantern Charge\nThe keeper carries a refillable oil lantern with **100 units** of charge.\n\n- **Standard Glow:** Burns `1 unit / 4s`, illuminates fog up to 12m.\n- **Flare Pulse:** Burns `15 units`, reveals submerged paths for 6s.\n',
  };

  queueMicrotask(() => onSnapshot(state));

  return {
    capabilities: { canMessage: true, canUpdateContext: true, isEmbedded: false },
    async callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      if (name === 'app_get_state') return state as unknown as T;
      if (name === 'app_get_image') {
        const artId = String(args.artId ?? '');
        const dataUrl = artId === 'art-2' ? previewSvg2 : previewSvg1;
        return { artId, dataUrl, mimeType: 'image/svg+xml', byteSize: dataUrl.length, filePath: '' } as unknown as T;
      }
      if (name === 'app_get_gdd') {
        const docId = String(args.docId ?? 'vision');
        const meta = state.activeProject!.gddDocs.find((d) => d.id === docId) ?? state.activeProject!.gddDocs[0]!;
        return { ...meta, content: docContents[meta.id] ?? '', filePath: `/tmp/${meta.id}.md` } as unknown as T;
      }
      if (name === 'app_save_gdd') {
        const docId = String(args.docId);
        if (typeof args.content === 'string') docContents[docId] = args.content;
        const meta = state.activeProject!.gddDocs.find((d) => d.id === docId)!;
        return { doc: { ...meta, content: docContents[docId] ?? '', filePath: `/tmp/${docId}.md` }, snapshot: state } as unknown as T;
      }
      if (name === 'app_add_frame' && state.activeProject) {
        const seqId = String(args.sequenceId);
        const seq = state.activeProject.storyboards.find((s) => s.id === seqId)!;
        const frame = {
          id: `f-${Date.now()}`,
          title: String(args.title ?? 'New Shot'),
          shotType: 'wide' as const,
          cameraMove: 'Static',
          durationSec: 4,
          action: '',
          dialogue: '',
          audioCue: '',
          imageAssetId: null,
          imagePrompt: '',
          status: 'idea' as const,
        };
        seq.frames = [...seq.frames, frame];
        state = { ...state, revision: state.revision + 1 };
        return { frame, snapshot: state } as unknown as T;
      }
      if (name === 'app_update_frame' && state.activeProject) {
        const seq = state.activeProject.storyboards.find((s) => s.id === String(args.sequenceId))!;
        const idx = seq.frames.findIndex((f) => f.id === String(args.frameId));
        if (idx >= 0) {
          seq.frames[idx] = { ...seq.frames[idx]!, ...(args as Record<string, never>) };
        }
        state = { ...state, revision: state.revision + 1 };
        return { frame: seq.frames[idx], snapshot: state } as unknown as T;
      }
      return state as unknown as T;
    },
    async sendAgentMessage(): Promise<void> {
      // No-op in standalone preview
    },
    async attachModelContext(): Promise<void> {
      // No-op in standalone preview
    },
    async openFileInAuxPane(): Promise<boolean> {
      return false;
    },
  };
}
