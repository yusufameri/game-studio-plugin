import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  ArtCategorySchema,
  ConceptArtItemSchema,
  DocStatusSchema,
  FrameStatusSchema,
  GameProjectMetaSchema,
  GddDocMetaSchema,
  GddSectionSchema,
  ShotTypeSchema,
  StoryboardFrameSchema,
  StoryboardSequenceSchema,
  type ArtCategory,
  type ConceptArtItem,
  type DocStatus,
  type FrameStatus,
  type GameProjectMeta,
  type GddDoc,
  type GddDocMeta,
  type GddSection,
  type ProjectDetail,
  type ShotType,
  type StoryboardFrame,
  type StoryboardSequence,
  type StudioSettingsPublic,
  type StudioSnapshot,
  type StudioTab,
} from '../shared/schemas.js';
import { getDefaultContentForSection } from '../shared/templates.js';
import { z } from 'zod';

const SettingsFileSchema = z.object({
  activeProjectId: z.string().nullable().default(null),
  imageModel: z.string().default('gemini-2.5-flash-image'),
});

const SecretsFileSchema = z.object({
  geminiApiKey: z.string().optional(),
});

const GddIndexSchema = z.array(GddDocMetaSchema);
const StoryboardIndexSchema = z.array(z.string());
const ArtCatalogSchema = z.array(ConceptArtItemSchema);

function nowIso(): string {
  return new Date().toISOString();
}

export function slugify(input: string, fallback = 'item'): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || fallback;
}

function shortId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

async function ensureDir(dirPath: string): Promise<void> {
  await fs.mkdir(dirPath, { recursive: true });
}

async function atomicWriteText(filePath: string, content: string, mode?: number): Promise<void> {
  await ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmpPath, content, { encoding: 'utf8', mode });
  await fs.rename(tmpPath, filePath);
}

async function atomicWriteBuffer(filePath: string, data: Buffer): Promise<void> {
  await ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmpPath, data);
  await fs.rename(tmpPath, filePath);
}

async function atomicWriteJson(filePath: string, value: unknown, mode?: number): Promise<void> {
  await atomicWriteText(filePath, `${JSON.stringify(value, null, 2)}\n`, mode);
}

async function readJsonFile<T>(
  filePath: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  fallback: T,
): Promise<T> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    const res = schema.safeParse(parsed);
    return res.success ? res.data : fallback;
  } catch {
    return fallback;
  }
}

function mimeToExt(mimeType: string): string {
  switch (mimeType.toLowerCase()) {
    case 'image/jpeg':
    case 'image/jpg':
      return '.jpg';
    case 'image/webp':
      return '.webp';
    case 'image/svg+xml':
      return '.svg';
    case 'image/gif':
      return '.gif';
    default:
      return '.png';
  }
}

function extToMime(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.svg':
      return 'image/svg+xml';
    case '.gif':
      return 'image/gif';
    default:
      return 'image/png';
  }
}

export class GameStudioStore {
  private readonly dataDir: string;
  private readonly projectsRoot: string;
  private revision = 1;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    this.projectsRoot = path.join(this.dataDir, 'projects');
  }

  getDataDir(): string {
    return this.dataDir;
  }

  getRevision(): number {
    return this.revision;
  }

  private bumpRevision(): void {
    this.revision += 1;
  }

  private projectDir(projectId: string): string {
    const safe = slugify(projectId, 'project');
    const full = path.resolve(this.projectsRoot, safe);
    if (!full.startsWith(this.projectsRoot + path.sep)) {
      throw new Error(`Invalid project id: ${projectId}`);
    }
    return full;
  }

  async init(): Promise<void> {
    await ensureDir(this.projectsRoot);
    const existing = await this.listProjects();
    if (existing.length === 0) {
      await this.seedStarterProject();
    }
  }

  async getSettingsRaw(): Promise<{ activeProjectId: string | null; imageModel: string }> {
    return readJsonFile(
      path.join(this.dataDir, 'settings.json'),
      SettingsFileSchema,
      { activeProjectId: null, imageModel: 'gemini-2.5-flash-image' },
    );
  }

  async saveSettingsRaw(patch: Partial<{ activeProjectId: string | null; imageModel: string }>): Promise<void> {
    const current = await this.getSettingsRaw();
    await atomicWriteJson(path.join(this.dataDir, 'settings.json'), { ...current, ...patch });
  }

  async getGeminiApiKey(): Promise<string | null> {
    if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0) {
      return process.env.GEMINI_API_KEY.trim();
    }
    const secrets = await readJsonFile(path.join(this.dataDir, 'secrets.json'), SecretsFileSchema, {});
    return secrets.geminiApiKey && secrets.geminiApiKey.trim().length > 0
      ? secrets.geminiApiKey.trim()
      : null;
  }

  async setGeminiApiKey(apiKey: string | null, imageModel?: string): Promise<StudioSettingsPublic> {
    const secretsPath = path.join(this.dataDir, 'secrets.json');
    if (apiKey === null || apiKey.trim() === '') {
      await atomicWriteJson(secretsPath, {}, 0o600);
    } else {
      await atomicWriteJson(secretsPath, { geminiApiKey: apiKey.trim() }, 0o600);
    }
    if (imageModel && imageModel.trim()) {
      await this.saveSettingsRaw({ imageModel: imageModel.trim() });
    }
    this.bumpRevision();
    return this.getPublicSettings();
  }

  async getPublicSettings(): Promise<StudioSettingsPublic> {
    const [settings, key] = await Promise.all([this.getSettingsRaw(), this.getGeminiApiKey()]);
    return {
      geminiApiKeySet: Boolean(key),
      imageModel: settings.imageModel,
    };
  }

  async listProjects(): Promise<GameProjectMeta[]> {
    await ensureDir(this.projectsRoot);
    const entries = await fs.readdir(this.projectsRoot, { withFileTypes: true });
    const projects: GameProjectMeta[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const metaPath = path.join(this.projectsRoot, entry.name, 'project.json');
      try {
        const raw = await fs.readFile(metaPath, 'utf8');
        const parsed = GameProjectMetaSchema.safeParse(JSON.parse(raw));
        if (parsed.success) {
          projects.push(parsed.data);
        }
      } catch {
        // Ignore incomplete folders
      }
    }
    return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async createProject(input: {
    title: string;
    genre?: string;
    logline?: string;
    engine?: string;
    platforms?: string[];
    artDirection?: string;
    includeStarterDocs?: boolean;
  }): Promise<ProjectDetail> {
    const baseSlug = slugify(input.title, 'game-project');
    let id = baseSlug;
    let counter = 2;
    while (true) {
      try {
        await fs.access(path.join(this.projectsRoot, id));
        id = `${baseSlug}-${counter}`;
        counter += 1;
      } catch {
        break;
      }
    }

    const dir = this.projectDir(id);
    await ensureDir(path.join(dir, 'gdd'));
    await ensureDir(path.join(dir, 'storyboards'));
    await ensureDir(path.join(dir, 'concept-art'));

    const ts = nowIso();
    const meta: GameProjectMeta = GameProjectMetaSchema.parse({
      id,
      title: input.title.trim(),
      genre: input.genre?.trim() ?? '',
      logline: input.logline?.trim() ?? '',
      engine: input.engine?.trim() || 'Undecided',
      platforms: input.platforms && input.platforms.length > 0 ? input.platforms : ['macOS', 'PC'],
      artDirection: input.artDirection?.trim() ?? '',
      createdAt: ts,
      updatedAt: ts,
    });

    await atomicWriteJson(path.join(dir, 'project.json'), meta);
    await atomicWriteJson(path.join(dir, 'gdd', 'index.json'), []);
    await atomicWriteJson(path.join(dir, 'storyboards', 'index.json'), []);
    await atomicWriteJson(path.join(dir, 'concept-art', 'catalog.json'), []);

    if (input.includeStarterDocs !== false) {
      await this.createGddDoc(id, {
        title: 'Game Overview & Vision',
        section: 'vision',
        summary: 'Core fantasy, design pillars, and vertical slice guardrails.',
        content: getDefaultContentForSection('vision', `${meta.title} — Overview & Vision`),
      });
      await this.createGddDoc(id, {
        title: 'Core Gameplay Loop',
        section: 'gameplay',
        summary: 'Moment-to-moment play, session cadence, and progression goals.',
        content: getDefaultContentForSection('gameplay', 'Core Gameplay Loop'),
      });
      await this.createStoryboardSequence(id, {
        title: 'Opening Sequence',
        act: 'Act I',
        description: 'First playable minutes and opening camera beats.',
        frames: [
          {
            title: 'Establishing Vista',
            shotType: 'wide',
            cameraMove: 'Slow Push-In',
            durationSec: 5,
            action: 'Open on the primary landmark to set tone and spatial orientation.',
            dialogue: '',
            audioCue: 'Ambient wind and low harmonic swell',
            imagePrompt: `${meta.title} opening wide establishing shot, ${meta.artDirection || 'atmospheric game concept art'}`,
            status: 'idea',
          },
        ],
      });
    }

    await this.saveSettingsRaw({ activeProjectId: id });
    this.bumpRevision();
    return this.getProjectDetail(id);
  }

  async updateProject(
    projectId: string,
    patch: Partial<Pick<GameProjectMeta, 'title' | 'genre' | 'logline' | 'engine' | 'platforms' | 'artDirection'>>,
  ): Promise<GameProjectMeta> {
    const dir = this.projectDir(projectId);
    const metaPath = path.join(dir, 'project.json');
    const raw = await fs.readFile(metaPath, 'utf8');
    const current = GameProjectMetaSchema.parse(JSON.parse(raw));
    const updated: GameProjectMeta = GameProjectMetaSchema.parse({
      ...current,
      ...patch,
      id: current.id,
      updatedAt: nowIso(),
    });
    await atomicWriteJson(metaPath, updated);
    this.bumpRevision();
    return updated;
  }

  async deleteProject(projectId: string): Promise<void> {
    const dir = this.projectDir(projectId);
    await fs.rm(dir, { recursive: true, force: true });
    const settings = await this.getSettingsRaw();
    if (settings.activeProjectId === projectId) {
      const remaining = await this.listProjects();
      await this.saveSettingsRaw({ activeProjectId: remaining[0]?.id ?? null });
    }
    this.bumpRevision();
  }

  async setActiveProject(projectId: string): Promise<ProjectDetail> {
    const detail = await this.getProjectDetail(projectId);
    await this.saveSettingsRaw({ activeProjectId: detail.meta.id });
    this.bumpRevision();
    return detail;
  }

  async getProjectDetail(projectId: string): Promise<ProjectDetail> {
    const dir = this.projectDir(projectId);
    const metaRaw = await fs.readFile(path.join(dir, 'project.json'), 'utf8');
    const meta = GameProjectMetaSchema.parse(JSON.parse(metaRaw));

    const gddDocs = await this.listGddDocs(projectId);
    const storyboards = await this.listStoryboardSequences(projectId);
    const conceptArt = await this.listConceptArt(projectId);

    return {
      meta,
      projectDir: dir,
      gddDocs,
      storyboards,
      conceptArt,
    };
  }

  async getSnapshot(options?: {
    projectId?: string;
    activeTab?: StudioTab;
    focusItemId?: string | null;
  }): Promise<StudioSnapshot> {
    await this.init();
    const projects = await this.listProjects();
    const settings = await this.getSettingsRaw();
    const publicSettings = await this.getPublicSettings();

    let resolvedId = options?.projectId ?? settings.activeProjectId ?? projects[0]?.id ?? null;
    if (resolvedId && !projects.some((p) => p.id === resolvedId)) {
      resolvedId = projects[0]?.id ?? null;
    }

    let activeProject: ProjectDetail | null = null;
    if (resolvedId) {
      activeProject = await this.getProjectDetail(resolvedId);
      if (settings.activeProjectId !== resolvedId) {
        await this.saveSettingsRaw({ activeProjectId: resolvedId });
      }
    }

    return {
      projects,
      activeProject,
      activeTab: options?.activeTab ?? 'storyboard',
      focusItemId: options?.focusItemId ?? null,
      dataDir: this.dataDir,
      revision: this.revision,
      settings: publicSettings,
    };
  }

  private async touchProject(projectId: string): Promise<void> {
    try {
      const dir = this.projectDir(projectId);
      const metaPath = path.join(dir, 'project.json');
      const raw = await fs.readFile(metaPath, 'utf8');
      const current = GameProjectMetaSchema.parse(JSON.parse(raw));
      await atomicWriteJson(metaPath, { ...current, updatedAt: nowIso() });
    } catch {
      // Ignore if project was removed
    }
  }

  // ---- GDD Documents ----

  async listGddDocs(projectId: string): Promise<GddDocMeta[]> {
    const dir = this.projectDir(projectId);
    const docs = await readJsonFile(path.join(dir, 'gdd', 'index.json'), GddIndexSchema, []);
    return [...docs].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  }

  async getGddDoc(projectId: string, docId: string): Promise<GddDoc> {
    const dir = this.projectDir(projectId);
    const docs = await this.listGddDocs(projectId);
    const meta = docs.find((d) => d.id === docId);
    if (!meta) {
      throw new Error(`GDD document not found: ${docId}`);
    }
    const filePath = path.join(dir, 'gdd', `${meta.id}.md`);
    let content = '';
    try {
      content = await fs.readFile(filePath, 'utf8');
    } catch {
      content = `# ${meta.title}\n`;
    }
    return { ...meta, content, filePath };
  }

  async createGddDoc(
    projectId: string,
    input: {
      title: string;
      section: GddSection;
      status?: DocStatus;
      summary?: string;
      content?: string;
      linkedArtIds?: string[];
      linkedSequenceIds?: string[];
    },
  ): Promise<GddDoc> {
    const dir = this.projectDir(projectId);
    const docs = await this.listGddDocs(projectId);
    const baseSlug = slugify(input.title, 'doc');
    let id = baseSlug;
    let n = 2;
    while (docs.some((d) => d.id === id)) {
      id = `${baseSlug}-${n}`;
      n += 1;
    }

    const section = GddSectionSchema.parse(input.section);
    const status = DocStatusSchema.parse(input.status ?? 'draft');
    const maxOrder = docs.reduce((acc, d) => Math.max(acc, d.order), -1);
    const meta: GddDocMeta = GddDocMetaSchema.parse({
      id,
      title: input.title.trim(),
      section,
      status,
      summary: input.summary?.trim() ?? '',
      linkedArtIds: input.linkedArtIds ?? [],
      linkedSequenceIds: input.linkedSequenceIds ?? [],
      order: maxOrder + 1,
      updatedAt: nowIso(),
    });

    const content = input.content ?? getDefaultContentForSection(section, meta.title);
    const filePath = path.join(dir, 'gdd', `${id}.md`);

    await atomicWriteText(filePath, content);
    await atomicWriteJson(path.join(dir, 'gdd', 'index.json'), [...docs, meta]);
    await this.touchProject(projectId);
    this.bumpRevision();

    return { ...meta, content, filePath };
  }

  async saveGddDoc(
    projectId: string,
    docId: string,
    patch: Partial<{
      title: string;
      section: GddSection;
      status: DocStatus;
      summary: string;
      content: string;
      linkedArtIds: string[];
      linkedSequenceIds: string[];
    }>,
  ): Promise<GddDoc> {
    const dir = this.projectDir(projectId);
    const docs = await this.listGddDocs(projectId);
    const idx = docs.findIndex((d) => d.id === docId);
    if (idx === -1) {
      throw new Error(`GDD document not found: ${docId}`);
    }
    const existing = docs[idx]!;
    const updatedMeta: GddDocMeta = GddDocMetaSchema.parse({
      ...existing,
      title: patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
      section: patch.section ?? existing.section,
      status: patch.status ?? existing.status,
      summary: patch.summary !== undefined ? patch.summary : existing.summary,
      linkedArtIds: patch.linkedArtIds ?? existing.linkedArtIds,
      linkedSequenceIds: patch.linkedSequenceIds ?? existing.linkedSequenceIds,
      updatedAt: nowIso(),
    });

    const filePath = path.join(dir, 'gdd', `${docId}.md`);
    let finalContent: string;
    if (patch.content !== undefined) {
      finalContent = patch.content;
      await atomicWriteText(filePath, finalContent);
    } else {
      try {
        finalContent = await fs.readFile(filePath, 'utf8');
      } catch {
        finalContent = `# ${updatedMeta.title}\n`;
      }
    }

    const nextDocs = [...docs];
    nextDocs[idx] = updatedMeta;
    await atomicWriteJson(path.join(dir, 'gdd', 'index.json'), nextDocs);
    await this.touchProject(projectId);
    this.bumpRevision();

    return { ...updatedMeta, content: finalContent, filePath };
  }

  async deleteGddDoc(projectId: string, docId: string): Promise<void> {
    const dir = this.projectDir(projectId);
    const docs = await this.listGddDocs(projectId);
    const filtered = docs.filter((d) => d.id !== docId);
    await atomicWriteJson(path.join(dir, 'gdd', 'index.json'), filtered);
    await fs.rm(path.join(dir, 'gdd', `${docId}.md`), { force: true });
    await this.touchProject(projectId);
    this.bumpRevision();
  }

  // ---- Storyboard Sequences & Frames ----

  async listStoryboardSequences(projectId: string): Promise<StoryboardSequence[]> {
    const dir = this.projectDir(projectId);
    const ids = await readJsonFile(path.join(dir, 'storyboards', 'index.json'), StoryboardIndexSchema, []);
    const sequences: StoryboardSequence[] = [];
    for (const seqId of ids) {
      const seqPath = path.join(dir, 'storyboards', `${seqId}.json`);
      try {
        const raw = await fs.readFile(seqPath, 'utf8');
        const parsed = StoryboardSequenceSchema.safeParse(JSON.parse(raw));
        if (parsed.success) {
          sequences.push(parsed.data);
        }
      } catch {
        // Ignore missing sequence file
      }
    }
    return sequences.sort((a, b) => a.order - b.order);
  }

  async createStoryboardSequence(
    projectId: string,
    input: {
      title: string;
      act?: string;
      description?: string;
      frames?: Array<{
        title: string;
        shotType?: ShotType;
        cameraMove?: string;
        durationSec?: number;
        action?: string;
        dialogue?: string;
        audioCue?: string;
        imageAssetId?: string | null;
        imagePrompt?: string;
        status?: FrameStatus;
      }>;
    },
  ): Promise<StoryboardSequence> {
    const dir = this.projectDir(projectId);
    const existing = await this.listStoryboardSequences(projectId);
    const baseSlug = slugify(input.title, 'sequence');
    let id = baseSlug;
    let n = 2;
    while (existing.some((s) => s.id === id)) {
      id = `${baseSlug}-${n}`;
      n += 1;
    }

    const frames: StoryboardFrame[] = (input.frames ?? []).map((f) =>
      StoryboardFrameSchema.parse({
        id: shortId('frame'),
        title: f.title.trim() || 'Untitled Shot',
        shotType: f.shotType ?? 'wide',
        cameraMove: f.cameraMove ?? 'Static',
        durationSec: f.durationSec ?? 4,
        action: f.action ?? '',
        dialogue: f.dialogue ?? '',
        audioCue: f.audioCue ?? '',
        imageAssetId: f.imageAssetId ?? null,
        imagePrompt: f.imagePrompt ?? '',
        status: f.status ?? 'idea',
      }),
    );

    const sequence: StoryboardSequence = StoryboardSequenceSchema.parse({
      id,
      title: input.title.trim(),
      act: input.act?.trim() || 'Act I',
      description: input.description?.trim() ?? '',
      order: existing.length,
      frames,
      updatedAt: nowIso(),
    });

    await atomicWriteJson(path.join(dir, 'storyboards', `${id}.json`), sequence);
    await atomicWriteJson(
      path.join(dir, 'storyboards', 'index.json'),
      [...existing.map((s) => s.id), id],
    );
    await this.touchProject(projectId);
    this.bumpRevision();
    return sequence;
  }

  async saveStoryboardSequence(projectId: string, sequence: StoryboardSequence): Promise<StoryboardSequence> {
    const dir = this.projectDir(projectId);
    const validated = StoryboardSequenceSchema.parse({
      ...sequence,
      updatedAt: nowIso(),
    });
    const ids = await readJsonFile(path.join(dir, 'storyboards', 'index.json'), StoryboardIndexSchema, []);
    if (!ids.includes(validated.id)) {
      await atomicWriteJson(path.join(dir, 'storyboards', 'index.json'), [...ids, validated.id]);
    }
    await atomicWriteJson(path.join(dir, 'storyboards', `${validated.id}.json`), validated);
    await this.touchProject(projectId);
    this.bumpRevision();
    return validated;
  }

  async deleteStoryboardSequence(projectId: string, sequenceId: string): Promise<void> {
    const dir = this.projectDir(projectId);
    const ids = await readJsonFile(path.join(dir, 'storyboards', 'index.json'), StoryboardIndexSchema, []);
    await atomicWriteJson(
      path.join(dir, 'storyboards', 'index.json'),
      ids.filter((id) => id !== sequenceId),
    );
    await fs.rm(path.join(dir, 'storyboards', `${sequenceId}.json`), { force: true });
    await this.touchProject(projectId);
    this.bumpRevision();
  }

  async addStoryboardFrame(
    projectId: string,
    sequenceId: string,
    input: {
      title: string;
      shotType?: ShotType;
      cameraMove?: string;
      durationSec?: number;
      action?: string;
      dialogue?: string;
      audioCue?: string;
      imageAssetId?: string | null;
      imagePrompt?: string;
      status?: FrameStatus;
      insertAt?: number;
    },
  ): Promise<{ sequence: StoryboardSequence; frame: StoryboardFrame }> {
    const sequences = await this.listStoryboardSequences(projectId);
    const seq = sequences.find((s) => s.id === sequenceId);
    if (!seq) {
      throw new Error(`Storyboard sequence not found: ${sequenceId}`);
    }

    const frame: StoryboardFrame = StoryboardFrameSchema.parse({
      id: shortId('frame'),
      title: input.title.trim() || 'New Shot',
      shotType: ShotTypeSchema.parse(input.shotType ?? 'wide'),
      cameraMove: input.cameraMove ?? 'Static',
      durationSec: input.durationSec ?? 4,
      action: input.action ?? '',
      dialogue: input.dialogue ?? '',
      audioCue: input.audioCue ?? '',
      imageAssetId: input.imageAssetId ?? null,
      imagePrompt: input.imagePrompt ?? '',
      status: FrameStatusSchema.parse(input.status ?? 'idea'),
    });

    const frames = [...seq.frames];
    if (input.insertAt !== undefined && input.insertAt >= 0 && input.insertAt <= frames.length) {
      frames.splice(input.insertAt, 0, frame);
    } else {
      frames.push(frame);
    }

    const saved = await this.saveStoryboardSequence(projectId, { ...seq, frames });
    return { sequence: saved, frame };
  }

  async updateStoryboardFrame(
    projectId: string,
    sequenceId: string,
    frameId: string,
    patch: Partial<Omit<StoryboardFrame, 'id'>>,
  ): Promise<{ sequence: StoryboardSequence; frame: StoryboardFrame }> {
    const sequences = await this.listStoryboardSequences(projectId);
    const seq = sequences.find((s) => s.id === sequenceId);
    if (!seq) {
      throw new Error(`Storyboard sequence not found: ${sequenceId}`);
    }
    const idx = seq.frames.findIndex((f) => f.id === frameId);
    if (idx === -1) {
      throw new Error(`Storyboard frame not found: ${frameId}`);
    }
    const existing = seq.frames[idx]!;
    const updatedFrame = StoryboardFrameSchema.parse({
      ...existing,
      ...patch,
      id: existing.id,
    });
    const frames = [...seq.frames];
    frames[idx] = updatedFrame;
    const saved = await this.saveStoryboardSequence(projectId, { ...seq, frames });
    return { sequence: saved, frame: updatedFrame };
  }

  async reorderStoryboardFrames(
    projectId: string,
    sequenceId: string,
    orderedFrameIds: string[],
  ): Promise<StoryboardSequence> {
    const sequences = await this.listStoryboardSequences(projectId);
    const seq = sequences.find((s) => s.id === sequenceId);
    if (!seq) {
      throw new Error(`Storyboard sequence not found: ${sequenceId}`);
    }
    const map = new Map(seq.frames.map((f) => [f.id, f]));
    const reordered: StoryboardFrame[] = [];
    for (const id of orderedFrameIds) {
      const f = map.get(id);
      if (f) {
        reordered.push(f);
        map.delete(id);
      }
    }
    for (const remaining of map.values()) {
      reordered.push(remaining);
    }
    return this.saveStoryboardSequence(projectId, { ...seq, frames: reordered });
  }

  async deleteStoryboardFrame(
    projectId: string,
    sequenceId: string,
    frameId: string,
  ): Promise<StoryboardSequence> {
    const sequences = await this.listStoryboardSequences(projectId);
    const seq = sequences.find((s) => s.id === sequenceId);
    if (!seq) {
      throw new Error(`Storyboard sequence not found: ${sequenceId}`);
    }
    const frames = seq.frames.filter((f) => f.id !== frameId);
    return this.saveStoryboardSequence(projectId, { ...seq, frames });
  }

  // ---- Concept Art ----

  async listConceptArt(projectId: string): Promise<ConceptArtItem[]> {
    const dir = this.projectDir(projectId);
    const items = await readJsonFile(path.join(dir, 'concept-art', 'catalog.json'), ArtCatalogSchema, []);
    return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async addConceptArtFromBuffer(
    projectId: string,
    input: {
      title: string;
      category?: ArtCategory;
      tags?: string[];
      description?: string;
      prompt?: string;
      mimeType: string;
      buffer: Buffer;
      source?: 'ai' | 'import' | 'starter';
    },
  ): Promise<ConceptArtItem> {
    const dir = this.projectDir(projectId);
    const catalog = await this.listConceptArt(projectId);
    const id = shortId('art');
    const ext = mimeToExt(input.mimeType);
    const filename = `${slugify(input.title, 'art')}-${id.slice(-4)}${ext}`;
    const artPath = path.join(dir, 'concept-art', filename);

    await atomicWriteBuffer(artPath, input.buffer);

    const item: ConceptArtItem = ConceptArtItemSchema.parse({
      id,
      title: input.title.trim() || 'Untitled Artwork',
      category: ArtCategorySchema.parse(input.category ?? 'environment'),
      tags: (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
      description: input.description?.trim() ?? '',
      prompt: input.prompt?.trim() ?? '',
      filename,
      mimeType: input.mimeType || 'image/png',
      source: input.source ?? 'ai',
      createdAt: nowIso(),
    });

    await atomicWriteJson(path.join(dir, 'concept-art', 'catalog.json'), [item, ...catalog]);
    await this.touchProject(projectId);
    this.bumpRevision();
    return item;
  }

  async addConceptArtFromFile(
    projectId: string,
    input: {
      sourcePath: string;
      title: string;
      category?: ArtCategory;
      tags?: string[];
      description?: string;
      prompt?: string;
      source?: 'ai' | 'import' | 'starter';
    },
  ): Promise<ConceptArtItem> {
    const absPath = path.resolve(input.sourcePath);
    const buffer = await fs.readFile(absPath);
    const mimeType = extToMime(path.extname(absPath));
    return this.addConceptArtFromBuffer(projectId, {
      title: input.title,
      category: input.category,
      tags: input.tags,
      description: input.description,
      prompt: input.prompt,
      mimeType,
      buffer,
      source: input.source ?? 'ai',
    });
  }

  async updateConceptArt(
    projectId: string,
    artId: string,
    patch: Partial<Pick<ConceptArtItem, 'title' | 'category' | 'tags' | 'description' | 'prompt'>>,
  ): Promise<ConceptArtItem> {
    const dir = this.projectDir(projectId);
    const catalog = await this.listConceptArt(projectId);
    const idx = catalog.findIndex((item) => item.id === artId);
    if (idx === -1) {
      throw new Error(`Concept art not found: ${artId}`);
    }
    const existing = catalog[idx]!;
    const updated = ConceptArtItemSchema.parse({
      ...existing,
      title: patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
      category: patch.category ?? existing.category,
      tags:
        patch.tags !== undefined
          ? patch.tags.map((t) => t.trim().toLowerCase()).filter(Boolean)
          : existing.tags,
      description: patch.description !== undefined ? patch.description : existing.description,
      prompt: patch.prompt !== undefined ? patch.prompt : existing.prompt,
    });
    const next = [...catalog];
    next[idx] = updated;
    await atomicWriteJson(path.join(dir, 'concept-art', 'catalog.json'), next);
    await this.touchProject(projectId);
    this.bumpRevision();
    return updated;
  }

  async deleteConceptArt(projectId: string, artId: string): Promise<void> {
    const dir = this.projectDir(projectId);
    const catalog = await this.listConceptArt(projectId);
    const target = catalog.find((item) => item.id === artId);
    const filtered = catalog.filter((item) => item.id !== artId);
    await atomicWriteJson(path.join(dir, 'concept-art', 'catalog.json'), filtered);
    if (target) {
      const safeName = path.basename(target.filename);
      await fs.rm(path.join(dir, 'concept-art', safeName), { force: true });
    }
    // Clear references in storyboards & GDD docs
    const sequences = await this.listStoryboardSequences(projectId);
    for (const seq of sequences) {
      if (seq.frames.some((f) => f.imageAssetId === artId)) {
        await this.saveStoryboardSequence(projectId, {
          ...seq,
          frames: seq.frames.map((f) => (f.imageAssetId === artId ? { ...f, imageAssetId: null } : f)),
        });
      }
    }
    const gdds = await this.listGddDocs(projectId);
    let gddChanged = false;
    const nextGdds = gdds.map((d) => {
      if (d.linkedArtIds.includes(artId)) {
        gddChanged = true;
        return { ...d, linkedArtIds: d.linkedArtIds.filter((id) => id !== artId) };
      }
      return d;
    });
    if (gddChanged) {
      await atomicWriteJson(path.join(dir, 'gdd', 'index.json'), nextGdds);
    }
    await this.touchProject(projectId);
    this.bumpRevision();
  }

  async getImageDataUrl(
    projectId: string,
    artId: string,
  ): Promise<{ artId: string; dataUrl: string; mimeType: string; byteSize: number; filePath: string }> {
    const dir = this.projectDir(projectId);
    const catalog = await this.listConceptArt(projectId);
    const item = catalog.find((c) => c.id === artId);
    if (!item) {
      throw new Error(`Concept art not found: ${artId}`);
    }
    const safeName = path.basename(item.filename);
    const filePath = path.join(dir, 'concept-art', safeName);
    const buf = await fs.readFile(filePath);
    const mime = item.mimeType || extToMime(path.extname(safeName));
    return {
      artId,
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
      mimeType: mime,
      byteSize: buf.byteLength,
      filePath,
    };
  }

  async exportProjectBundle(projectId: string): Promise<{ exportPath: string; wordCount: number }> {
    const detail = await this.getProjectDetail(projectId);
    const lines: string[] = [
      `# ${detail.meta.title}`,
      '',
      `> ${detail.meta.logline || 'Game Design Document & Storyboard Bible'}`,
      '',
      `- **Genre:** ${detail.meta.genre || 'Unassigned'}`,
      `- **Engine:** ${detail.meta.engine}`,
      `- **Platforms:** ${detail.meta.platforms.join(', ')}`,
      `- **Art Direction:** ${detail.meta.artDirection || 'Not set'}`,
      '',
      '---',
      '',
      '## Game Design Documents',
      '',
    ];

    for (const meta of detail.gddDocs) {
      const doc = await this.getGddDoc(projectId, meta.id);
      lines.push(`<!-- section: ${doc.section} | status: ${doc.status} -->`);
      lines.push(doc.content.trim());
      lines.push('');
      lines.push('---');
      lines.push('');
    }

    lines.push('## Storyboard Shot Lists', '');
    for (const seq of detail.storyboards) {
      lines.push(`### ${seq.title} (${seq.act})`);
      if (seq.description) lines.push('', seq.description);
      lines.push('', '| # | Shot | Type | Camera | Dur | Action | Dialogue | Audio |');
      lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
      seq.frames.forEach((f, idx) => {
        const clean = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
        lines.push(
          `| ${String(idx + 1).padStart(2, '0')} | ${clean(f.title)} | ${f.shotType} | ${clean(f.cameraMove)} | ${f.durationSec}s | ${clean(f.action)} | ${clean(f.dialogue)} | ${clean(f.audioCue)} |`,
        );
      });
      lines.push('');
    }

    lines.push('## Concept Art Index', '');
    for (const art of detail.conceptArt) {
      lines.push(
        `- **${art.title}** (${art.category}) — \`concept-art/${art.filename}\`${art.tags.length ? ` · Tags: ${art.tags.join(', ')}` : ''}`,
      );
    }

    const content = `${lines.join('\n')}\n`;
    const exportPath = path.join(detail.projectDir, 'GAME_BIBLE_EXPORT.md');
    await atomicWriteText(exportPath, content);
    const wordCount = content.split(/\s+/).filter(Boolean).length;
    return { exportPath, wordCount };
  }

  private async seedStarterProject(): Promise<void> {
    const detail = await this.createProject({
      title: 'Cinderwatch',
      genre: 'Atmospheric Action-Adventure',
      logline: 'A lone lighthouse keeper restores dormant tide-beacons across a flooded archipelago before the endless winter returns.',
      engine: 'Godot 4',
      platforms: ['macOS', 'PC', 'Steam Deck'],
      artDirection: 'Painterly gouache lighting, weathered Nordic basalt cliffs, warm lantern amber against slate ocean fog, crisp silhouettes',
      includeStarterDocs: false,
    });

    const pid = detail.meta.id;

    // Seed clean geometric starter palette/composition cards (strictly architectural/geometric study frames so no amateur pseudo-drawings)
    const starterArt1 = await this.addConceptArtFromBuffer(pid, {
      title: 'Tide-Beacon Color Script',
      category: 'mood',
      tags: ['lighting', 'palette', 'lighthouse', 'act-1'],
      description: 'Key value and color script balancing slate sea mist against warm sodium-amber beacon glow.',
      prompt: 'Atmospheric painterly concept art of a stone tide-beacon lighthouse on basalt sea cliffs at dusk, warm amber lantern glow cutting through deep slate ocean fog, crisp silhouette',
      mimeType: 'image/svg+xml',
      source: 'starter',
      buffer: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#17202A"/>
      <stop offset="58%" stop-color="#2C3E50"/>
      <stop offset="100%" stop-color="#4A6070"/>
    </linearGradient>
    <radialGradient id="glow" cx="62%" cy="38%" r="36%">
      <stop offset="0%" stop-color="#F6B26B" stop-opacity="0.92"/>
      <stop offset="42%" stop-color="#D97736" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#17202A" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="960" height="540" fill="url(#sky)"/>
  <rect width="960" height="540" fill="url(#glow)"/>
  <rect y="365" width="960" height="175" fill="#141C24"/>
  <rect x="0" y="364" width="960" height="2" fill="#6A8294" opacity="0.45"/>
  <rect x="578" y="182" width="34" height="184" fill="#1C252E"/>
  <rect x="583" y="162" width="24" height="20" fill="#F9D59B"/>
  <rect x="0" y="480" width="960" height="60" fill="#0F151B"/>
  <rect x="44" y="498" width="44" height="22" rx="3" fill="#17202A"/>
  <rect x="98" y="498" width="44" height="22" rx="3" fill="#2C3E50"/>
  <rect x="152" y="498" width="44" height="22" rx="3" fill="#4A6070"/>
  <rect x="206" y="498" width="44" height="22" rx="3" fill="#D97736"/>
  <rect x="260" y="498" width="44" height="22" rx="3" fill="#F9D59B"/>
  <text x="328" y="514" fill="#9EB0BD" font-family="system-ui, sans-serif" font-size="13" letter-spacing="1.2">COLOR SCRIPT 01  ·  SLATE FOG / AMBER BEACON</text>
</svg>`,
        'utf8',
      ),
    });

    const starterArt2 = await this.addConceptArtFromBuffer(pid, {
      title: 'Archipelago HUD & Compass Spec',
      category: 'ui',
      tags: ['hud', 'compass', 'diegetic', 'interface'],
      description: 'Minimal top-edge bearing strip and beacon charge gauge designed to leave 90% of viewport open.',
      prompt: 'Clean minimal diegetic game UI layout study for a maritime adventure game, thin brass compass ribbon and subtle amber lantern fuel meter on dark oceanic slate',
      mimeType: 'image/svg+xml',
      source: 'starter',
      buffer: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540">
  <rect width="960" height="540" fill="#151B22"/>
  <line x1="220" y1="68" x2="740" y2="68" stroke="#4D6070" stroke-width="1.5"/>
  <line x1="480" y1="54" x2="480" y2="82" stroke="#EB8846" stroke-width="2.5"/>
  <line x1="340" y1="61" x2="340" y2="75" stroke="#6E8496" stroke-width="1.5"/>
  <line x1="620" y1="61" x2="620" y2="75" stroke="#6E8496" stroke-width="1.5"/>
  <text x="480" y="44" text-anchor="middle" fill="#EB8846" font-family="system-ui, sans-serif" font-size="13" font-weight="600">N · BEACON IV</text>
  <text x="340" y="48" text-anchor="middle" fill="#7D92A3" font-family="system-ui, sans-serif" font-size="11">NW</text>
  <text x="620" y="48" text-anchor="middle" fill="#7D92A3" font-family="system-ui, sans-serif" font-size="11">NE</text>
  <rect x="64" y="446" width="220" height="44" rx="8" fill="#1D2630" stroke="#303E4D"/>
  <rect x="80" y="463" width="142" height="10" rx="5" fill="#EB8846"/>
  <rect x="226" y="463" width="42" height="10" rx="5" fill="#2A3744"/>
  <text x="64" y="434" fill="#9BB0C1" font-family="system-ui, sans-serif" font-size="12" letter-spacing="0.8">LANTERN CHARGE · 76%</text>
  <rect x="748" y="446" width="148" height="44" rx="8" fill="#1D2630" stroke="#303E4D"/>
  <text x="822" y="473" text-anchor="middle" fill="#DCE6EE" font-family="system-ui, sans-serif" font-size="13">4 / 7 BEACONS</text>
</svg>`,
        'utf8',
      ),
    });

    const seq = await this.createStoryboardSequence(pid, {
      title: 'Opening — The Cold Tide',
      act: 'Act I',
      description: 'Player awakens on the southern seawall, spots the darkened north beacon, and lights the starter lantern.',
      frames: [
        {
          title: 'Darkened Archipelago',
          shotType: 'wide',
          cameraMove: 'Slow Aerial Push-In',
          durationSec: 6,
          action: 'Fog rolls across three basalt sea stacks. Only one faint amber spark pulses on the closest tower.',
          dialogue: '',
          audioCue: 'Distant buoy bell, cold surf swell',
          imageAssetId: starterArt1.id,
          imagePrompt: 'Wide establishing shot of a flooded Nordic archipelago in slate mist, dark basalt cliffs and one distant warm amber lighthouse spark, painterly game storyboard frame',
          status: 'rough',
        },
        {
          title: 'Lighting the Hand Lantern',
          shotType: 'close-up',
          cameraMove: 'Handheld Hold',
          durationSec: 4,
          action: 'The keeper strikes flint against brass. Warm light floods across gloved fingers and maps etched into the lantern casing.',
          dialogue: '"Three beacons left before the ice locks the strait."',
          audioCue: 'Sharp flint strike, warm flame ignition',
          imageAssetId: null,
          imagePrompt: 'Close-up storyboard frame of weathered gloved hands igniting an ornate brass tide-lantern, warm amber sparks illuminating etched brass compass markings, moody slate shadows',
          status: 'idea',
        },
        {
          title: 'First Playable Overlook',
          shotType: 'gameplay-hud',
          cameraMove: 'Orbit into Third-Person',
          durationSec: 5,
          action: 'Camera settles behind the keeper on the stone causeway. Minimal compass HUD fades in pointing north toward Beacon IV.',
          dialogue: '',
          audioCue: 'Soft cello ostinato enters as player takes control',
          imageAssetId: starterArt2.id,
          imagePrompt: 'Third-person gameplay view looking down a rain-slicked basalt causeway toward an ancient cliffside lighthouse, minimal brass compass ribbon at top edge, painterly atmospheric lighting',
          status: 'rough',
        },
      ],
    });

    await this.createGddDoc(pid, {
      title: 'Cinderwatch — Vision & Pillars',
      section: 'vision',
      status: 'review',
      summary: 'High concept, three core design pillars, and vertical slice scope.',
      linkedArtIds: [starterArt1.id],
      linkedSequenceIds: [seq.id],
      content: `# Cinderwatch — Vision & Pillars

## High Concept
A lone lighthouse keeper restores dormant tide-beacons across a flooded archipelago before the endless winter seals the strait.

## Design Pillars
1. **Readable Landmarks:** Every island silhouette and beacon beam doubles as navigation without map clutter.
2. **Fire vs. Tide:** Managing lantern warmth against rising water drives both puzzles and tension.
3. **Quiet Craft:** Exploration breathes; combat and hazards arrive in sharp, purposeful bursts.

## Vertical Slice Scope
- **Region:** Southern Seawall + Beacon IV Tower (20–25 minutes of play).
- **Mechanics:** Skiff sailing, lantern ignition/tethering, rising-tide timing puzzles.
- **Audio & UI:** Minimal brass compass ribbon, adaptive weather stems.
`,
    });

    await this.createGddDoc(pid, {
      title: 'Lantern & Tide Mechanics',
      section: 'mechanics',
      status: 'draft',
      summary: 'Heat radius, oil economy, water extinguishment rules, and beacon tethering.',
      linkedArtIds: [starterArt2.id],
      linkedSequenceIds: [seq.id],
      content: `# Lantern & Tide Mechanics

## Lantern Charge
The keeper carries a refillable oil lantern with **100 units** of charge.

- **Standard Glow:** Burns \`1 unit / 4s\`, illuminates fog up to 12m.
- **Flare Pulse (\`E\` / \`RB\`):** Burns \`15 units\`, ignites distant braziers and reveals submerged stone paths for 6s.
- **Submersion Penalty:** Wading above chest depth cuts lantern radius by 70% and triples oil burn.

## Tide Cycle
Each island alternates between **Low Ebb (90s)** and **High Surge (60s)**.
- Low Ebb exposes ruined causeways and salvage caches.
- High Surge opens vertical skiff routes to upper tower arches.
`,
    });

    await this.createGddDoc(pid, {
      title: 'Art & Lighting Bible',
      section: 'art-audio',
      status: 'draft',
      summary: 'Palette discipline, fog depth cues, and diegetic HUD proportions.',
      linkedArtIds: [starterArt1.id, starterArt2.id],
      linkedSequenceIds: [],
      content: `# Art & Lighting Bible

## Value & Color Discipline
- **Environment Base (60%):** Wet basalt charcoal, slate blues, desaturated sea-foam.
- **Architecture (30%):** Weathered timber, salt-stained limestone, oxidized bronze.
- **Interactive Signal (10%):** Sodium amber (\`#EB8846\`) reserved strictly for fire, beacons, and active switches.

## Prompt Style Suffix
Use the project art direction field so AI-generated concept art and storyboard frames stay consistent across sequences.
`,
    });
  }
}
