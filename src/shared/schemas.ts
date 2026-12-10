import { z } from 'zod';

export const GddSectionSchema = z.enum([
  'vision',
  'gameplay',
  'mechanics',
  'characters',
  'world',
  'levels',
  'art-audio',
  'production',
]);
export type GddSection = z.infer<typeof GddSectionSchema>;

export const DocStatusSchema = z.enum(['draft', 'review', 'approved']);
export type DocStatus = z.infer<typeof DocStatusSchema>;

export const ShotTypeSchema = z.enum([
  'wide',
  'medium',
  'close-up',
  'over-shoulder',
  'isometric',
  'gameplay-hud',
  'cutscene',
]);
export type ShotType = z.infer<typeof ShotTypeSchema>;

export const FrameStatusSchema = z.enum(['idea', 'rough', 'final']);
export type FrameStatus = z.infer<typeof FrameStatusSchema>;

export const ArtCategorySchema = z.enum([
  'character',
  'environment',
  'prop',
  'ui',
  'creature',
  'mood',
  'storyboard-frame',
]);
export type ArtCategory = z.infer<typeof ArtCategorySchema>;

export const StudioTabSchema = z.enum(['storyboard', 'gdd', 'art']);
export type StudioTab = z.infer<typeof StudioTabSchema>;

export const GameProjectMetaSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  genre: z.string().default(''),
  logline: z.string().default(''),
  engine: z.string().default('Undecided'),
  platforms: z.array(z.string()).default(['macOS', 'PC']),
  artDirection: z.string().default(''),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type GameProjectMeta = z.infer<typeof GameProjectMetaSchema>;

export const GddDocMetaSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  section: GddSectionSchema,
  status: DocStatusSchema.default('draft'),
  summary: z.string().default(''),
  linkedArtIds: z.array(z.string()).default([]),
  linkedSequenceIds: z.array(z.string()).default([]),
  order: z.number().int().default(0),
  updatedAt: z.string(),
});
export type GddDocMeta = z.infer<typeof GddDocMetaSchema>;

export const GddDocSchema = GddDocMetaSchema.extend({
  content: z.string(),
  filePath: z.string(),
});
export type GddDoc = z.infer<typeof GddDocSchema>;

export const StoryboardFrameSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  shotType: ShotTypeSchema.default('wide'),
  cameraMove: z.string().default('Static'),
  durationSec: z.number().min(0.5).max(300).default(4),
  action: z.string().default(''),
  dialogue: z.string().default(''),
  audioCue: z.string().default(''),
  imageAssetId: z.string().nullable().default(null),
  imagePrompt: z.string().default(''),
  status: FrameStatusSchema.default('idea'),
});
export type StoryboardFrame = z.infer<typeof StoryboardFrameSchema>;

export const StoryboardSequenceSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  act: z.string().default('Act I'),
  description: z.string().default(''),
  order: z.number().int().default(0),
  frames: z.array(StoryboardFrameSchema).default([]),
  updatedAt: z.string(),
});
export type StoryboardSequence = z.infer<typeof StoryboardSequenceSchema>;

export const ConceptArtItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  category: ArtCategorySchema.default('environment'),
  tags: z.array(z.string()).default([]),
  description: z.string().default(''),
  prompt: z.string().default(''),
  filename: z.string().min(1),
  mimeType: z.string().default('image/png'),
  source: z.enum(['ai', 'import', 'starter']).default('ai'),
  createdAt: z.string(),
});
export type ConceptArtItem = z.infer<typeof ConceptArtItemSchema>;

export const ProjectDetailSchema = z.object({
  meta: GameProjectMetaSchema,
  projectDir: z.string(),
  gddDocs: z.array(GddDocMetaSchema),
  storyboards: z.array(StoryboardSequenceSchema),
  conceptArt: z.array(ConceptArtItemSchema),
});
export type ProjectDetail = z.infer<typeof ProjectDetailSchema>;

export const StudioSettingsPublicSchema = z.object({
  geminiApiKeySet: z.boolean(),
  imageModel: z.string(),
});
export type StudioSettingsPublic = z.infer<typeof StudioSettingsPublicSchema>;

export const StudioSnapshotSchema = z.object({
  projects: z.array(GameProjectMetaSchema),
  activeProject: ProjectDetailSchema.nullable(),
  activeTab: StudioTabSchema.default('storyboard'),
  focusItemId: z.string().nullable().default(null),
  dataDir: z.string(),
  revision: z.number().int(),
  settings: StudioSettingsPublicSchema,
});
export type StudioSnapshot = z.infer<typeof StudioSnapshotSchema>;

export const GDD_SECTIONS: ReadonlyArray<{
  id: GddSection;
  label: string;
  description: string;
}> = [
  { id: 'vision', label: 'Vision & Pillar', description: 'High concept, target audience, and design pillars' },
  { id: 'gameplay', label: 'Core Loop', description: 'Moment-to-moment play, session cadence, and goals' },
  { id: 'mechanics', label: 'Mechanics & Systems', description: 'Controls, combat, economy, and progression rules' },
  { id: 'characters', label: 'Characters', description: 'Protagonists, allies, factions, and enemy rosters' },
  { id: 'world', label: 'World & Lore', description: 'Setting, history, factions, and environmental storytelling' },
  { id: 'levels', label: 'Levels & Biomes', description: 'Regions, encounters, pacing, and spatial layouts' },
  { id: 'art-audio', label: 'Art & Audio', description: 'Visual palette, lighting, UI style, music, and SFX' },
  { id: 'production', label: 'Production', description: 'Milestones, vertical slice scope, and risks' },
];

export const SHOT_TYPES: ReadonlyArray<{ id: ShotType; label: string }> = [
  { id: 'wide', label: 'Wide' },
  { id: 'medium', label: 'Medium' },
  { id: 'close-up', label: 'Close-Up' },
  { id: 'over-shoulder', label: 'Over Shoulder' },
  { id: 'isometric', label: 'Isometric' },
  { id: 'gameplay-hud', label: 'Gameplay HUD' },
  { id: 'cutscene', label: 'Cutscene' },
];

export const ART_CATEGORIES: ReadonlyArray<{ id: ArtCategory; label: string }> = [
  { id: 'character', label: 'Character' },
  { id: 'environment', label: 'Environment' },
  { id: 'prop', label: 'Prop' },
  { id: 'creature', label: 'Creature' },
  { id: 'ui', label: 'UI / HUD' },
  { id: 'mood', label: 'Mood / Color' },
  { id: 'storyboard-frame', label: 'Storyboard Frame' },
];
