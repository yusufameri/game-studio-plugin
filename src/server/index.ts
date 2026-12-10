import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  ArtCategorySchema,
  DocStatusSchema,
  FrameStatusSchema,
  GddSectionSchema,
  ShotTypeSchema,
  StudioTabSchema,
} from '../shared/schemas.js';
import { GameStudioStore } from './store.js';
import { generateImageWithGemini } from './gemini-image.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const APP_URI = 'ui://game-studio/app.html';

const PANE_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'Game Studio' },
      { type: 'global', title: 'Game Studio' },
    ],
  },
};

const APP_ONLY_META = {
  ui: { visibility: ['app'] },
};

function parseDataDirArg(argv: string[]): string {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg.startsWith('--data_dir=')) {
      return arg.slice('--data_dir='.length);
    }
    if (arg === '--data_dir' && argv[i + 1]) {
      return argv[i + 1]!;
    }
  }
  if (process.env.GAME_STUDIO_DATA_DIR) {
    return process.env.GAME_STUDIO_DATA_DIR;
  }
  return path.join(os.homedir(), '.gemini', 'config', 'plugin-data', 'game-studio');
}

function resolveAppHtmlPath(): string {
  if (process.env.GAME_STUDIO_APP_HTML) {
    return path.resolve(process.env.GAME_STUDIO_APP_HTML);
  }
  return path.resolve(__dirname, '../ui/index.html');
}

function summarizeSnapshot(snapshot: Awaited<ReturnType<GameStudioStore['getSnapshot']>>): string {
  if (!snapshot.activeProject) {
    return `Game Studio ready (${snapshot.projects.length} projects). Data directory: ${snapshot.dataDir}`;
  }
  const p = snapshot.activeProject;
  const totalFrames = p.storyboards.reduce((acc, s) => acc + s.frames.length, 0);
  return [
    `Game Studio — ${p.meta.title} (${p.meta.genre || 'Game Project'})`,
    `Project directory: ${p.projectDir}`,
    `GDD docs: ${p.gddDocs.length} | Storyboards: ${p.storyboards.length} (${totalFrames} frames) | Concept art: ${p.conceptArt.length}`,
    `Active tab: ${snapshot.activeTab}`,
  ].join('\n');
}

export function createGameStudioServer(store: GameStudioStore): McpServer {
  const server = new McpServer({
    name: 'game-studio',
    version: '1.0.0',
  });

  // ---- UI Resource ----
  server.registerResource(
    'game-studio-app',
    APP_URI,
    {
      title: 'Game Studio',
      description: 'Interactive storyboard timeline, game design document editor, and concept art gallery.',
      mimeType: 'text/html;profile=mcp-app',
      _meta: {
        ui: {
          prefersBorder: false,
        },
      },
    },
    async () => {
      const htmlPath = resolveAppHtmlPath();
      const html = await fs.readFile(htmlPath, 'utf8');
      return {
        contents: [
          {
            uri: APP_URI,
            mimeType: 'text/html;profile=mcp-app',
            text: html,
            _meta: {
              ui: {
                prefersBorder: false,
              },
            },
          },
        ],
      };
    },
  );

  // =========================================================================
  // Model + App Entrypoint Tools
  // =========================================================================

  server.registerTool(
    'open_studio',
    {
      title: 'Game Studio',
      description:
        'Open or refresh the interactive Game Studio workspace (storyboards, game design documents, and concept art gallery). Call with empty arguments for the default view, or specify projectId, tab, and focusItemId to jump straight to updated content.',
      inputSchema: {
        projectId: z.string().optional().describe('Optional project slug to activate.'),
        tab: StudioTabSchema.optional().describe('Tab to display: storyboard, gdd, or art.'),
        focusItemId: z.string().optional().describe('Optional GDD doc ID, storyboard sequence/frame ID, or art ID to focus.'),
      },
      _meta: PANE_META,
    },
    async ({ projectId, tab, focusItemId }) => {
      const snapshot = await store.getSnapshot({
        projectId,
        activeTab: tab,
        focusItemId: focusItemId ?? null,
      });
      return {
        content: [{ type: 'text', text: summarizeSnapshot(snapshot) }],
        structuredContent: snapshot,
      };
    },
  );

  server.registerTool(
    'list_projects',
    {
      title: 'List Game Projects',
      description: 'List all game design projects stored in Game Studio along with counts of GDD docs, storyboards, and concept art.',
      inputSchema: {},
    },
    async () => {
      await store.init();
      const projects = await store.listProjects();
      const settings = await store.getSettingsRaw();
      const lines = projects.map(
        (p) =>
          `- ${p.title} (id: ${p.id})${p.id === settings.activeProjectId ? ' [active]' : ''} — ${p.genre || 'Unassigned'} · ${p.engine}`,
      );
      return {
        content: [
          {
            type: 'text',
            text: lines.length > 0 ? lines.join('\n') : 'No game projects yet.',
          },
        ],
        structuredContent: {
          activeProjectId: settings.activeProjectId,
          projects,
        },
      };
    },
  );

  server.registerTool(
    'create_project',
    {
      title: 'Create Game Project',
      description: 'Create a new game planning project with GDD, storyboards, and concept art directories on disk.',
      inputSchema: {
        title: z.string().min(1).describe('Game title.'),
        genre: z.string().optional().describe('Genre, e.g. Metroidvania, Cozy Sim, Tactical RPG.'),
        logline: z.string().optional().describe('One-sentence high concept pitch.'),
        engine: z.string().optional().describe('Target game engine (Godot, Unity, Unreal, etc.).'),
        platforms: z.array(z.string()).optional().describe('Target platforms.'),
        artDirection: z.string().optional().describe('Global visual style direction appended to AI concept art prompts.'),
      },
    },
    async (args) => {
      const detail = await store.createProject(args);
      return {
        content: [
          {
            type: 'text',
            text: `Created game project "${detail.meta.title}" (id: ${detail.meta.id}) at ${detail.projectDir}`,
          },
        ],
        structuredContent: detail,
      };
    },
  );

  server.registerTool(
    'get_gdd_doc',
    {
      title: 'Read GDD Document',
      description: 'Read the full Markdown text and metadata of a Game Design Document.',
      inputSchema: {
        projectId: z.string().optional().describe('Project slug (defaults to active project).'),
        docId: z.string().min(1).describe('Document ID from the project GDD list.'),
      },
    },
    async ({ projectId, docId }) => {
      const snap = await store.getSnapshot({ projectId });
      const pid = snap.activeProject?.meta.id;
      if (!pid) throw new Error('No active game project.');
      const doc = await store.getGddDoc(pid, docId);
      return {
        content: [
          {
            type: 'text',
            text: `# ${doc.title}\nSection: ${doc.section} | Status: ${doc.status}\nFile: ${doc.filePath}\n\n${doc.content}`,
          },
        ],
        structuredContent: doc,
      };
    },
  );

  server.registerTool(
    'save_gdd_doc',
    {
      title: 'Create or Update GDD Document',
      description: 'Create a new Game Design Document or update an existing one by docId. Writes a real Markdown file in the project gdd/ folder.',
      inputSchema: {
        projectId: z.string().optional().describe('Project slug (defaults to active project).'),
        docId: z.string().optional().describe('Existing docId to update; omit to create a new document.'),
        title: z.string().optional().describe('Document title (required when creating).'),
        section: GddSectionSchema.optional().describe('GDD section category.'),
        status: DocStatusSchema.optional().describe('draft, review, or approved.'),
        summary: z.string().optional().describe('Short summary shown in sidebar.'),
        content: z.string().optional().describe('Full Markdown body of the document.'),
        linkedArtIds: z.array(z.string()).optional().describe('Concept art IDs linked to this document.'),
        linkedSequenceIds: z.array(z.string()).optional().describe('Storyboard sequence IDs linked to this document.'),
      },
    },
    async (args) => {
      const snap = await store.getSnapshot({ projectId: args.projectId });
      const pid = snap.activeProject?.meta.id;
      if (!pid) throw new Error('No active game project.');

      const doc = args.docId
        ? await store.saveGddDoc(pid, args.docId, {
            title: args.title,
            section: args.section,
            status: args.status,
            summary: args.summary,
            content: args.content,
            linkedArtIds: args.linkedArtIds,
            linkedSequenceIds: args.linkedSequenceIds,
          })
        : await store.createGddDoc(pid, {
            title: args.title || 'Untitled Design Doc',
            section: args.section ?? 'mechanics',
            status: args.status ?? 'draft',
            summary: args.summary,
            content: args.content,
            linkedArtIds: args.linkedArtIds,
            linkedSequenceIds: args.linkedSequenceIds,
          });

      return {
        content: [{ type: 'text', text: `Saved GDD "${doc.title}" (${doc.id}) to ${doc.filePath}` }],
        structuredContent: doc,
      };
    },
  );

  server.registerTool(
    'upsert_storyboard_frame',
    {
      title: 'Create or Update Storyboard Sequence & Frame',
      description:
        'Create a storyboard sequence or add/update a storyboard frame with shot type, camera movement, duration, action, dialogue, audio cue, and AI image prompt.',
      inputSchema: {
        projectId: z.string().optional().describe('Project slug (defaults to active project).'),
        sequenceId: z.string().optional().describe('Existing sequence ID; omit to create a new sequence.'),
        sequenceTitle: z.string().optional().describe('Sequence title when creating a new sequence.'),
        act: z.string().optional().describe('Act or chapter label, e.g. Act I.'),
        sequenceDescription: z.string().optional().describe('Short sequence goal.'),
        frameId: z.string().optional().describe('Existing frame ID to update; omit to add a new frame.'),
        title: z.string().optional().describe('Frame / shot title.'),
        shotType: ShotTypeSchema.optional().describe('Shot framing type.'),
        cameraMove: z.string().optional().describe('Camera movement note.'),
        durationSec: z.number().min(0.5).max(300).optional().describe('Beat duration in seconds.'),
        action: z.string().optional().describe('Visual action beat.'),
        dialogue: z.string().optional().describe('Dialogue or VO line.'),
        audioCue: z.string().optional().describe('SFX or music note.'),
        imageAssetId: z.string().nullable().optional().describe('Linked concept art asset ID.'),
        imagePrompt: z.string().optional().describe('AI prompt for generating this frame.'),
        status: FrameStatusSchema.optional().describe('idea, rough, or final.'),
      },
    },
    async (args) => {
      const snap = await store.getSnapshot({ projectId: args.projectId });
      const pid = snap.activeProject?.meta.id;
      if (!pid) throw new Error('No active game project.');

      let seqId = args.sequenceId;
      if (!seqId) {
        const createdSeq = await store.createStoryboardSequence(pid, {
          title: args.sequenceTitle || 'New Sequence',
          act: args.act,
          description: args.sequenceDescription,
          frames: args.title
            ? [
                {
                  title: args.title,
                  shotType: args.shotType,
                  cameraMove: args.cameraMove,
                  durationSec: args.durationSec,
                  action: args.action,
                  dialogue: args.dialogue,
                  audioCue: args.audioCue,
                  imageAssetId: args.imageAssetId,
                  imagePrompt: args.imagePrompt,
                  status: args.status,
                },
              ]
            : [],
        });
        return {
          content: [
            {
              type: 'text',
              text: `Created storyboard sequence "${createdSeq.title}" (${createdSeq.id}) with ${createdSeq.frames.length} frame(s).`,
            },
          ],
          structuredContent: { sequence: createdSeq },
        };
      }

      if (args.frameId) {
        const updated = await store.updateStoryboardFrame(pid, seqId, args.frameId, {
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.shotType !== undefined ? { shotType: args.shotType } : {}),
          ...(args.cameraMove !== undefined ? { cameraMove: args.cameraMove } : {}),
          ...(args.durationSec !== undefined ? { durationSec: args.durationSec } : {}),
          ...(args.action !== undefined ? { action: args.action } : {}),
          ...(args.dialogue !== undefined ? { dialogue: args.dialogue } : {}),
          ...(args.audioCue !== undefined ? { audioCue: args.audioCue } : {}),
          ...(args.imageAssetId !== undefined ? { imageAssetId: args.imageAssetId } : {}),
          ...(args.imagePrompt !== undefined ? { imagePrompt: args.imagePrompt } : {}),
          ...(args.status !== undefined ? { status: args.status } : {}),
        });
        return {
          content: [{ type: 'text', text: `Updated frame "${updated.frame.title}" (${updated.frame.id}) in "${updated.sequence.title}".` }],
          structuredContent: updated,
        };
      }

      const added = await store.addStoryboardFrame(pid, seqId, {
        title: args.title || 'New Shot',
        shotType: args.shotType,
        cameraMove: args.cameraMove,
        durationSec: args.durationSec,
        action: args.action,
        dialogue: args.dialogue,
        audioCue: args.audioCue,
        imageAssetId: args.imageAssetId,
        imagePrompt: args.imagePrompt,
        status: args.status,
      });
      return {
        content: [{ type: 'text', text: `Added frame "${added.frame.title}" (${added.frame.id}) to "${added.sequence.title}".` }],
        structuredContent: added,
      };
    },
  );

  server.registerTool(
    'save_concept_art',
    {
      title: 'Save Concept Art Image',
      description:
        'Import an existing image file from disk (such as a PNG generated by Antigravity image-generator) into the active game project concept-art library. Optionally attaches it directly to a storyboard frame or GDD doc.',
      inputSchema: {
        projectId: z.string().optional().describe('Project slug (defaults to active project).'),
        sourcePath: z.string().min(1).describe('Absolute path to the generated or local image file on disk.'),
        title: z.string().min(1).describe('Title of the artwork.'),
        category: ArtCategorySchema.optional().describe('character, environment, prop, creature, ui, mood, or storyboard-frame.'),
        tags: z.array(z.string()).optional().describe('Searchable tags.'),
        description: z.string().optional().describe('Design notes for this piece.'),
        prompt: z.string().optional().describe('AI image prompt used to generate this asset.'),
        attachToSequenceId: z.string().optional().describe('Optional storyboard sequence ID to attach this image to.'),
        attachToFrameId: z.string().optional().describe('Optional storyboard frame ID to attach this image to.'),
        linkToGddDocId: z.string().optional().describe('Optional GDD doc ID to link this art asset to.'),
      },
    },
    async (args) => {
      const snap = await store.getSnapshot({ projectId: args.projectId });
      const pid = snap.activeProject?.meta.id;
      if (!pid) throw new Error('No active game project.');

      const item = await store.addConceptArtFromFile(pid, {
        sourcePath: args.sourcePath,
        title: args.title,
        category: args.category ?? (args.attachToFrameId ? 'storyboard-frame' : 'environment'),
        tags: args.tags,
        description: args.description,
        prompt: args.prompt,
        source: 'ai',
      });

      let attachedMsg = '';
      if (args.attachToSequenceId && args.attachToFrameId) {
        await store.updateStoryboardFrame(pid, args.attachToSequenceId, args.attachToFrameId, {
          imageAssetId: item.id,
          ...(args.prompt ? { imagePrompt: args.prompt } : {}),
        });
        attachedMsg += ` Attached to storyboard frame ${args.attachToFrameId}.`;
      }
      if (args.linkToGddDocId) {
        const doc = await store.getGddDoc(pid, args.linkToGddDocId);
        if (!doc.linkedArtIds.includes(item.id)) {
          await store.saveGddDoc(pid, doc.id, { linkedArtIds: [...doc.linkedArtIds, item.id] });
          attachedMsg += ` Linked to GDD ${doc.title}.`;
        }
      }

      return {
        content: [
          {
            type: 'text',
            text: `Saved concept art "${item.title}" (id: ${item.id}, file: ${item.filename}).${attachedMsg} Call open_studio to refresh the visual panel.`,
          },
        ],
        structuredContent: { art: item, projectId: pid },
      };
    },
  );

  server.registerTool(
    'export_game_bible',
    {
      title: 'Export Game Bible Markdown',
      description: 'Compile all GDD docs, storyboard shot lists, and concept art references into GAME_BIBLE_EXPORT.md inside the project folder.',
      inputSchema: {
        projectId: z.string().optional().describe('Project slug (defaults to active project).'),
      },
    },
    async ({ projectId }) => {
      const snap = await store.getSnapshot({ projectId });
      const pid = snap.activeProject?.meta.id;
      if (!pid) throw new Error('No active game project.');
      const res = await store.exportProjectBundle(pid);
      return {
        content: [
          {
            type: 'text',
            text: `Exported Game Bible (${res.wordCount} words) to ${res.exportPath}`,
          },
        ],
        structuredContent: res,
      };
    },
  );

  // =========================================================================
  // App-Only Tools (hidden from model, fast UI CRUD + image I/O)
  // =========================================================================

  server.registerTool(
    'app_get_state',
    {
      title: 'Get Studio State',
      inputSchema: {
        projectId: z.string().optional(),
        tab: StudioTabSchema.optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, tab }) => {
      const snapshot = await store.getSnapshot({ projectId, activeTab: tab });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snapshot };
    },
  );

  server.registerTool(
    'app_select_project',
    {
      title: 'Select Project',
      inputSchema: { projectId: z.string().min(1) },
      _meta: APP_ONLY_META,
    },
    async ({ projectId }) => {
      await store.setActiveProject(projectId);
      const snapshot = await store.getSnapshot({ projectId });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snapshot };
    },
  );

  server.registerTool(
    'app_create_project',
    {
      title: 'Create Project (App)',
      inputSchema: {
        title: z.string().min(1),
        genre: z.string().optional(),
        logline: z.string().optional(),
        engine: z.string().optional(),
        platforms: z.array(z.string()).optional(),
        artDirection: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const created = await store.createProject(args);
      const snapshot = await store.getSnapshot({ projectId: created.meta.id });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snapshot };
    },
  );

  server.registerTool(
    'app_update_project',
    {
      title: 'Update Project (App)',
      inputSchema: {
        projectId: z.string().min(1),
        title: z.string().optional(),
        genre: z.string().optional(),
        logline: z.string().optional(),
        engine: z.string().optional(),
        platforms: z.array(z.string()).optional(),
        artDirection: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, ...patch }) => {
      await store.updateProject(projectId, patch);
      const snapshot = await store.getSnapshot({ projectId });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snapshot };
    },
  );

  server.registerTool(
    'app_delete_project',
    {
      title: 'Delete Project (App)',
      inputSchema: { projectId: z.string().min(1) },
      _meta: APP_ONLY_META,
    },
    async ({ projectId }) => {
      await store.deleteProject(projectId);
      const snapshot = await store.getSnapshot();
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snapshot };
    },
  );

  server.registerTool(
    'app_get_gdd',
    {
      title: 'Get GDD Content (App)',
      inputSchema: { projectId: z.string().min(1), docId: z.string().min(1) },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, docId }) => {
      const doc = await store.getGddDoc(projectId, docId);
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: doc };
    },
  );

  server.registerTool(
    'app_create_gdd',
    {
      title: 'Create GDD Doc (App)',
      inputSchema: {
        projectId: z.string().min(1),
        title: z.string().min(1),
        section: GddSectionSchema,
        summary: z.string().optional(),
        content: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, ...rest }) => {
      const doc = await store.createGddDoc(projectId, rest);
      const snapshot = await store.getSnapshot({ projectId, activeTab: 'gdd', focusItemId: doc.id });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: { doc, snapshot } };
    },
  );

  server.registerTool(
    'app_save_gdd',
    {
      title: 'Save GDD Doc (App)',
      inputSchema: {
        projectId: z.string().min(1),
        docId: z.string().min(1),
        title: z.string().optional(),
        section: GddSectionSchema.optional(),
        status: DocStatusSchema.optional(),
        summary: z.string().optional(),
        content: z.string().optional(),
        linkedArtIds: z.array(z.string()).optional(),
        linkedSequenceIds: z.array(z.string()).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, docId, ...patch }) => {
      const doc = await store.saveGddDoc(projectId, docId, patch);
      const snapshot = await store.getSnapshot({ projectId, activeTab: 'gdd' });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: { doc, snapshot } };
    },
  );

  server.registerTool(
    'app_delete_gdd',
    {
      title: 'Delete GDD Doc (App)',
      inputSchema: { projectId: z.string().min(1), docId: z.string().min(1) },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, docId }) => {
      await store.deleteGddDoc(projectId, docId);
      const snapshot = await store.getSnapshot({ projectId, activeTab: 'gdd' });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snapshot };
    },
  );

  server.registerTool(
    'app_create_sequence',
    {
      title: 'Create Storyboard Sequence (App)',
      inputSchema: {
        projectId: z.string().min(1),
        title: z.string().min(1),
        act: z.string().optional(),
        description: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, ...rest }) => {
      const sequence = await store.createStoryboardSequence(projectId, {
        ...rest,
        frames: [
          {
            title: 'Opening Beat',
            shotType: 'wide',
            cameraMove: 'Static',
            durationSec: 4,
            action: 'Establish scene geography and focal point.',
            status: 'idea',
          },
        ],
      });
      const snapshot = await store.getSnapshot({ projectId, activeTab: 'storyboard', focusItemId: sequence.id });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: { sequence, snapshot } };
    },
  );

  server.registerTool(
    'app_update_sequence',
    {
      title: 'Update Storyboard Sequence (App)',
      inputSchema: {
        projectId: z.string().min(1),
        sequenceId: z.string().min(1),
        title: z.string().optional(),
        act: z.string().optional(),
        description: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, sequenceId, title, act, description }) => {
      const sequences = await store.listStoryboardSequences(projectId);
      const current = sequences.find((s) => s.id === sequenceId);
      if (!current) throw new Error(`Sequence not found: ${sequenceId}`);
      await store.saveStoryboardSequence(projectId, {
        ...current,
        title: title !== undefined ? title.trim() || current.title : current.title,
        act: act !== undefined ? act : current.act,
        description: description !== undefined ? description : current.description,
      });
      const snapshot = await store.getSnapshot({ projectId, activeTab: 'storyboard' });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snapshot };
    },
  );

  server.registerTool(
    'app_delete_sequence',
    {
      title: 'Delete Storyboard Sequence (App)',
      inputSchema: { projectId: z.string().min(1), sequenceId: z.string().min(1) },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, sequenceId }) => {
      await store.deleteStoryboardSequence(projectId, sequenceId);
      const snapshot = await store.getSnapshot({ projectId, activeTab: 'storyboard' });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snapshot };
    },
  );

  server.registerTool(
    'app_add_frame',
    {
      title: 'Add Storyboard Frame (App)',
      inputSchema: {
        projectId: z.string().min(1),
        sequenceId: z.string().min(1),
        title: z.string().min(1),
        shotType: ShotTypeSchema.optional(),
        cameraMove: z.string().optional(),
        durationSec: z.number().optional(),
        action: z.string().optional(),
        dialogue: z.string().optional(),
        audioCue: z.string().optional(),
        imageAssetId: z.string().nullable().optional(),
        imagePrompt: z.string().optional(),
        status: FrameStatusSchema.optional(),
        insertAt: z.number().int().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, sequenceId, ...rest }) => {
      const result = await store.addStoryboardFrame(projectId, sequenceId, rest);
      const snapshot = await store.getSnapshot({ projectId, activeTab: 'storyboard' });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: { frame: result.frame, snapshot } };
    },
  );

  server.registerTool(
    'app_update_frame',
    {
      title: 'Update Storyboard Frame (App)',
      inputSchema: {
        projectId: z.string().min(1),
        sequenceId: z.string().min(1),
        frameId: z.string().min(1),
        title: z.string().optional(),
        shotType: ShotTypeSchema.optional(),
        cameraMove: z.string().optional(),
        durationSec: z.number().optional(),
        action: z.string().optional(),
        dialogue: z.string().optional(),
        audioCue: z.string().optional(),
        imageAssetId: z.string().nullable().optional(),
        imagePrompt: z.string().optional(),
        status: FrameStatusSchema.optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, sequenceId, frameId, ...patch }) => {
      const result = await store.updateStoryboardFrame(projectId, sequenceId, frameId, patch);
      const snapshot = await store.getSnapshot({ projectId, activeTab: 'storyboard' });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: { frame: result.frame, snapshot } };
    },
  );

  server.registerTool(
    'app_reorder_frames',
    {
      title: 'Reorder Storyboard Frames (App)',
      inputSchema: {
        projectId: z.string().min(1),
        sequenceId: z.string().min(1),
        orderedFrameIds: z.array(z.string()),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, sequenceId, orderedFrameIds }) => {
      await store.reorderStoryboardFrames(projectId, sequenceId, orderedFrameIds);
      const snapshot = await store.getSnapshot({ projectId, activeTab: 'storyboard' });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snapshot };
    },
  );

  server.registerTool(
    'app_delete_frame',
    {
      title: 'Delete Storyboard Frame (App)',
      inputSchema: {
        projectId: z.string().min(1),
        sequenceId: z.string().min(1),
        frameId: z.string().min(1),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, sequenceId, frameId }) => {
      await store.deleteStoryboardFrame(projectId, sequenceId, frameId);
      const snapshot = await store.getSnapshot({ projectId, activeTab: 'storyboard' });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snapshot };
    },
  );

  server.registerTool(
    'app_get_image',
    {
      title: 'Load Concept Art Image (App)',
      inputSchema: {
        projectId: z.string().min(1),
        artId: z.string().min(1),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, artId }) => {
      const img = await store.getImageDataUrl(projectId, artId);
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: img };
    },
  );

  server.registerTool(
    'app_upload_art',
    {
      title: 'Upload Concept Art (App)',
      inputSchema: {
        projectId: z.string().min(1),
        title: z.string().min(1),
        category: ArtCategorySchema.optional(),
        tags: z.array(z.string()).optional(),
        description: z.string().optional(),
        prompt: z.string().optional(),
        mimeType: z.string().min(1),
        base64Data: z.string().min(1),
        attachToSequenceId: z.string().optional(),
        attachToFrameId: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const buffer = Buffer.from(args.base64Data, 'base64');
      const art = await store.addConceptArtFromBuffer(args.projectId, {
        title: args.title,
        category: args.category ?? (args.attachToFrameId ? 'storyboard-frame' : 'environment'),
        tags: args.tags,
        description: args.description,
        prompt: args.prompt,
        mimeType: args.mimeType,
        buffer,
        source: 'import',
      });
      if (args.attachToSequenceId && args.attachToFrameId) {
        await store.updateStoryboardFrame(args.projectId, args.attachToSequenceId, args.attachToFrameId, {
          imageAssetId: art.id,
        });
      }
      const snapshot = await store.getSnapshot({ projectId: args.projectId });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: { art, snapshot } };
    },
  );

  server.registerTool(
    'app_update_art',
    {
      title: 'Update Concept Art (App)',
      inputSchema: {
        projectId: z.string().min(1),
        artId: z.string().min(1),
        title: z.string().optional(),
        category: ArtCategorySchema.optional(),
        tags: z.array(z.string()).optional(),
        description: z.string().optional(),
        prompt: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, artId, ...patch }) => {
      const art = await store.updateConceptArt(projectId, artId, patch);
      const snapshot = await store.getSnapshot({ projectId, activeTab: 'art' });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: { art, snapshot } };
    },
  );

  server.registerTool(
    'app_delete_art',
    {
      title: 'Delete Concept Art (App)',
      inputSchema: { projectId: z.string().min(1), artId: z.string().min(1) },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, artId }) => {
      await store.deleteConceptArt(projectId, artId);
      const snapshot = await store.getSnapshot({ projectId, activeTab: 'art' });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snapshot };
    },
  );

  server.registerTool(
    'app_generate_image',
    {
      title: 'Generate Image via Gemini API (App)',
      inputSchema: {
        projectId: z.string().min(1),
        title: z.string().min(1),
        prompt: z.string().min(1),
        category: ArtCategorySchema.optional(),
        tags: z.array(z.string()).optional(),
        description: z.string().optional(),
        aspectRatio: z.enum(['16:9', '1:1', '4:3', '3:4']).optional(),
        attachToSequenceId: z.string().optional(),
        attachToFrameId: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const apiKey = await store.getGeminiApiKey();
      if (!apiKey) {
        throw new Error(
          'No Gemini API key configured. Either open Game Studio in the Side Pane to generate via Antigravity AI, or add a Gemini API key in Settings.',
        );
      }
      const settings = await store.getSettingsRaw();
      const project = await store.getProjectDetail(args.projectId);
      const fullPrompt = project.meta.artDirection
        ? `${args.prompt}\n\nProject Art Direction: ${project.meta.artDirection}`
        : args.prompt;

      const generated = await generateImageWithGemini({
        apiKey,
        model: settings.imageModel,
        prompt: fullPrompt,
        aspectRatio: args.aspectRatio ?? '16:9',
      });

      const art = await store.addConceptArtFromBuffer(args.projectId, {
        title: args.title,
        category: args.category ?? (args.attachToFrameId ? 'storyboard-frame' : 'environment'),
        tags: args.tags ?? ['ai-generated'],
        description: args.description ?? '',
        prompt: args.prompt,
        mimeType: generated.mimeType,
        buffer: generated.buffer,
        source: 'ai',
      });

      if (args.attachToSequenceId && args.attachToFrameId) {
        await store.updateStoryboardFrame(args.projectId, args.attachToSequenceId, args.attachToFrameId, {
          imageAssetId: art.id,
          imagePrompt: args.prompt,
        });
      }

      const dataUrl = `data:${generated.mimeType};base64,${generated.buffer.toString('base64')}`;
      const snapshot = await store.getSnapshot({ projectId: args.projectId });
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { art, dataUrl, snapshot },
      };
    },
  );

  server.registerTool(
    'app_save_settings',
    {
      title: 'Save Studio Settings (App)',
      inputSchema: {
        geminiApiKey: z.string().nullable().optional(),
        imageModel: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ geminiApiKey, imageModel }) => {
      if (geminiApiKey !== undefined) {
        await store.setGeminiApiKey(geminiApiKey, imageModel);
      } else if (imageModel !== undefined) {
        await store.saveSettingsRaw({ imageModel });
      }
      const snapshot = await store.getSnapshot();
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snapshot };
    },
  );

  server.registerTool(
    'app_export_bundle',
    {
      title: 'Export Game Bible (App)',
      inputSchema: { projectId: z.string().min(1) },
      _meta: APP_ONLY_META,
    },
    async ({ projectId }) => {
      const res = await store.exportProjectBundle(projectId);
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: res };
    },
  );

  return server;
}

async function main(): Promise<void> {
  const dataDir = parseDataDirArg(process.argv.slice(2));
  const store = new GameStudioStore(dataDir);
  await store.init();
  const server = createGameStudioServer(store);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isEntry) {
  main().catch((err: unknown) => {
    process.stderr.write(`game-studio server error: ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
    process.exit(1);
  });
}
