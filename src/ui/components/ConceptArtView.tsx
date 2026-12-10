import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Film,
  Grid2x2,
  Grid3x3,
  Image as ImageIcon,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ART_CATEGORIES,
  type ArtCategory,
  type ConceptArtItem,
  type ProjectDetail,
  type StudioSettingsPublic,
} from '../../shared/schemas.js';
import type { HostCapabilitiesSummary } from '../mcp-client.js';

interface ConceptArtViewProps {
  project: ProjectDetail;
  settings: StudioSettingsPublic;
  capabilities: HostCapabilitiesSummary;
  imageUrls: Record<string, string>;
  requestImages: (artIds: string[]) => void;
  focusItemId: string | null;
  onUploadArt: (file: File, meta: { title: string; category: ArtCategory; tags: string[] }) => Promise<void>;
  onUpdateArt: (
    artId: string,
    patch: Partial<Pick<ConceptArtItem, 'title' | 'category' | 'tags' | 'description' | 'prompt'>>,
  ) => Promise<void>;
  onDeleteArt: (artId: string) => Promise<void>;
  onAttachArtToFrame: (sequenceId: string, frameId: string, artId: string) => Promise<void>;
  onGenerateArtDirect: (input: {
    title: string;
    category: ArtCategory;
    tags: string[];
    prompt: string;
    aspectRatio: '16:9' | '1:1' | '4:3' | '3:4';
  }) => Promise<ConceptArtItem | null>;
  onRequestAiViaAgent: (promptText: string) => Promise<void>;
}

const CATEGORY_LABELS: Record<ArtCategory, string> = Object.fromEntries(
  ART_CATEGORIES.map((c) => [c.id, c.label]),
) as Record<ArtCategory, string>;

export function ConceptArtView({
  project,
  settings,
  capabilities,
  imageUrls,
  requestImages,
  focusItemId,
  onUploadArt,
  onUpdateArt,
  onDeleteArt,
  onAttachArtToFrame,
  onGenerateArtDirect,
  onRequestAiViaAgent,
}: ConceptArtViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<ArtCategory | 'all'>('all');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [compact, setCompact] = useState(false);
  const [selectedArtId, setSelectedArtId] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [generatingDirect, setGeneratingDirect] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // AI Composer fields
  const [genTitle, setGenTitle] = useState('');
  const [genCategory, setGenCategory] = useState<ArtCategory>('environment');
  const [genTags, setGenTags] = useState('');
  const [genAspect, setGenAspect] = useState<'16:9' | '1:1' | '4:3' | '3:4'>('16:9');
  const [genPrompt, setGenPrompt] = useState('');

  // Attach to storyboard selector inside inspector
  const [targetFrameKey, setTargetFrameKey] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (focusItemId && project.conceptArt.some((a) => a.id === focusItemId)) {
      setSelectedArtId(focusItemId);
    }
  }, [focusItemId, project.conceptArt]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of project.conceptArt) {
      for (const t of item.tags) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 14);
  }, [project.conceptArt]);

  const filteredArt = useMemo(() => {
    const q = search.trim().toLowerCase();
    return project.conceptArt.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (tagFilter && !item.tags.includes(tagFilter)) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.prompt.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [categoryFilter, project.conceptArt, search, tagFilter]);

  useEffect(() => {
    if (filteredArt.length > 0) {
      requestImages(filteredArt.map((a) => a.id));
    }
  }, [filteredArt, requestImages]);

  const selectedArt = useMemo(
    () => project.conceptArt.find((a) => a.id === selectedArtId) ?? null,
    [project.conceptArt, selectedArtId],
  );

  // Local draft for inspector
  const [draft, setDraft] = useState<ConceptArtItem | null>(null);
  const [tagsInput, setTagsInput] = useState('');
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(selectedArt);
    setTagsInput(selectedArt ? selectedArt.tags.join(', ') : '');
    setTargetFrameKey('');
  }, [selectedArt?.id]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const scheduleArtSave = (next: ConceptArtItem) => {
    setDraft(next);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void onUpdateArt(next.id, {
        title: next.title,
        category: next.category,
        tags: next.tags,
        description: next.description,
        prompt: next.prompt,
      });
    }, 350);
  };

  const allFramesList = useMemo(() => {
    const out: Array<{ key: string; seqId: string; frameId: string; label: string }> = [];
    for (const seq of project.storyboards) {
      seq.frames.forEach((f, idx) => {
        out.push({
          key: `${seq.id}::${f.id}`,
          seqId: seq.id,
          frameId: f.id,
          label: `${seq.title} · #${String(idx + 1).padStart(2, '0')} ${f.title}`,
        });
      });
    }
    return out;
  }, [project.storyboards]);

  const handleFileImport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Imported Art';
      await onUploadArt(file, {
        title: baseTitle,
        category: categoryFilter === 'all' ? 'environment' : categoryFilter,
        tags: tagFilter ? [tagFilter] : [],
      });
    }
  };

  const buildArtAgentPrompt = (opts: {
    title: string;
    category: ArtCategory;
    tags: string[];
    prompt: string;
    aspect: string;
  }): string => {
    return [
      `Generate concept art for my Game Studio project "${project.meta.title}" (projectId: "${project.meta.id}").`,
      `Title: "${opts.title || 'New Concept Art'}" | Category: ${opts.category} | Aspect Ratio: ${opts.aspect}`,
      opts.tags.length > 0 ? `Tags: ${opts.tags.join(', ')}` : '',
      `Visual brief: ${opts.prompt}`,
      project.meta.artDirection ? `Project Art Direction: ${project.meta.artDirection}` : '',
      `Use image-generator to produce this artwork, then call save_concept_art(projectId="${project.meta.id}", sourcePath=<generated path>, title="${opts.title || 'Concept Art'}", category="${opts.category}", tags=${JSON.stringify(opts.tags)}, prompt=${JSON.stringify(opts.prompt)}), and finally call open_studio(projectId="${project.meta.id}", tab="art") to display it in the gallery.`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const parsedComposerTags = genTags
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  return (
    <div
      className="workspace-body"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDraggingFiles(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingFiles(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length > 0) {
          e.preventDefault();
          setDraggingFiles(false);
          void handleFileImport(e.dataTransfer.files);
        }
      }}
    >
      <main className="main-stage">
        {/* Top Filter & Action Toolbar */}
        <div className="stage-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: '220px' }}>
            <div style={{ position: 'relative', flex: '0 1 230px' }}>
              <Search
                size={13}
                style={{
                  position: 'absolute',
                  left: '8px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-tertiary)',
                }}
              />
              <input
                className="input"
                style={{ paddingLeft: '27px' }}
                placeholder="Search art, tags, prompts..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="art-filter-row">
              <button
                type="button"
                className={`pill ${categoryFilter === 'all' ? 'active' : ''}`}
                onClick={() => setCategoryFilter('all')}
              >
                All ({project.conceptArt.length})
              </button>
              {ART_CATEGORIES.map((cat) => {
                const count = project.conceptArt.filter((a) => a.category === cat.id).length;
                if (count === 0 && categoryFilter !== cat.id) return null;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    className={`pill ${categoryFilter === cat.id ? 'active' : ''}`}
                    onClick={() => setCategoryFilter(cat.id)}
                  >
                    {cat.label} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                void handleFileImport(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              title={compact ? 'Comfortable grid' : 'Compact grid'}
              onClick={() => setCompact((v) => !v)}
            >
              {compact ? <Grid2x2 size={14} /> : <Grid3x3 size={14} />}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={13} />
              <span>Import</span>
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setComposerOpen((v) => !v)}
            >
              <Sparkles size={13} />
              <span>{composerOpen ? 'Close Generator' : 'Generate Art'}</span>
            </button>
          </div>
        </div>

        {/* Inline AI Concept Art Generator */}
        {composerOpen && (
          <section className="ai-composer" aria-label="Generate concept art">
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <input
                className="input"
                style={{ flex: '2 1 180px' }}
                placeholder="Artwork title (e.g. Harbor Watchtower Exterior)"
                value={genTitle}
                onChange={(e) => setGenTitle(e.target.value)}
              />
              <select
                className="select"
                style={{ flex: '1 1 130px' }}
                value={genCategory}
                onChange={(e) => setGenCategory(e.target.value as ArtCategory)}
              >
                {ART_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <select
                className="select"
                style={{ flex: '0 0 92px' }}
                value={genAspect}
                onChange={(e) => setGenAspect(e.target.value as '16:9' | '1:1' | '4:3' | '3:4')}
              >
                <option value="16:9">16:9</option>
                <option value="1:1">1:1</option>
                <option value="4:3">4:3</option>
                <option value="3:4">3:4</option>
              </select>
              <input
                className="input"
                style={{ flex: '1 1 160px' }}
                placeholder="Tags (comma-separated)"
                value={genTags}
                onChange={(e) => setGenTags(e.target.value)}
              />
            </div>

            <textarea
              className="textarea"
              placeholder="Describe subject, silhouette, materials, lighting, and camera angle..."
              value={genPrompt}
              onChange={(e) => setGenPrompt(e.target.value)}
            />

            {project.meta.artDirection && (
              <div style={{ fontSize: '11.5px', color: 'var(--text-tertiary)' }}>
                Style guide appended: {project.meta.artDirection}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {capabilities.canMessage && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!genPrompt.trim()}
                  onClick={async () => {
                    const msg = buildArtAgentPrompt({
                      title: genTitle.trim() || 'Concept Art',
                      category: genCategory,
                      tags: parsedComposerTags,
                      prompt: genPrompt.trim(),
                      aspect: genAspect,
                    });
                    await onRequestAiViaAgent(msg);
                    setComposerOpen(false);
                  }}
                >
                  <Sparkles size={13} />
                  <span>Generate with Antigravity AI</span>
                </button>
              )}

              {settings.geminiApiKeySet && (
                <button
                  type="button"
                  className={`btn ${capabilities.canMessage ? 'btn-secondary' : 'btn-primary'} btn-sm`}
                  disabled={!genPrompt.trim() || generatingDirect}
                  onClick={async () => {
                    setGeneratingDirect(true);
                    try {
                      const created = await onGenerateArtDirect({
                        title: genTitle.trim() || 'Concept Art',
                        category: genCategory,
                        tags: parsedComposerTags,
                        prompt: genPrompt.trim(),
                        aspectRatio: genAspect,
                      });
                      if (created) {
                        setSelectedArtId(created.id);
                        setGenTitle('');
                        setGenPrompt('');
                        setComposerOpen(false);
                      }
                    } finally {
                      setGeneratingDirect(false);
                    }
                  }}
                >
                  <Sparkles size={13} />
                  <span>{generatingDirect ? 'Generating...' : 'Generate Direct (Gemini)'}</span>
                </button>
              )}

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!genPrompt.trim()}
                onClick={async () => {
                  const text = buildArtAgentPrompt({
                    title: genTitle.trim() || 'Concept Art',
                    category: genCategory,
                    tags: parsedComposerTags,
                    prompt: genPrompt.trim(),
                    aspect: genAspect,
                  });
                  try {
                    await navigator.clipboard.writeText(text);
                    setCopiedPrompt(true);
                    window.setTimeout(() => setCopiedPrompt(false), 1800);
                  } catch {
                    // Ignore
                  }
                }}
              >
                {copiedPrompt ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedPrompt ? 'Copied' : 'Copy Agent Prompt'}</span>
              </button>

              {!capabilities.canMessage && !settings.geminiApiKeySet && (
                <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                  Open in the Side Pane for built-in Antigravity AI generation, or set a Gemini API key in Settings.
                </span>
              )}
            </div>
          </section>
        )}

        {/* Tag Filter Strip */}
        {allTags.length > 0 && (
          <div
            style={{
              padding: '7px 16px',
              borderBottom: '1px solid var(--border-primary)',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              flexWrap: 'wrap',
              background: 'var(--bg-primary)',
            }}
          >
            <Tag size={12} style={{ color: 'var(--text-tertiary)' }} />
            {allTags.map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                className={`pill ${tagFilter === tag ? 'active' : ''}`}
                style={{ padding: '2px 8px', fontSize: '11.5px' }}
                onClick={() => setTagFilter((prev) => (prev === tag ? null : tag))}
              >
                #{tag} · {count}
              </button>
            ))}
            {tagFilter && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setTagFilter(null)}
              >
                Clear tag
              </button>
            )}
          </div>
        )}

        {/* Gallery Grid */}
        <div className="stage-scroll">
          {draggingFiles && (
            <div className="dropzone-banner">
              Drop image files here to import into {project.meta.title} concept art
            </div>
          )}

          {filteredArt.length > 0 ? (
            <div className={`art-grid ${compact ? 'compact' : ''}`}>
              {filteredArt.map((art) => {
                const img = imageUrls[art.id];
                return (
                  <article
                    key={art.id}
                    className={`art-card ${art.id === selectedArtId ? 'selected' : ''}`}
                    onClick={() => setSelectedArtId(art.id)}
                  >
                    <div className="art-card-img-wrap">
                      {img ? (
                        <img src={img} alt={art.title} />
                      ) : (
                        <div className="skeleton-pulse" />
                      )}
                      <span className="frame-shot-badge">{CATEGORY_LABELS[art.category]}</span>
                    </div>
                    <div className="art-card-meta">
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: '12.5px',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {art.title}
                      </div>
                      {art.tags.length > 0 && (
                        <div className="art-tags">
                          {art.tags.slice(0, 4).map((t) => (
                            <span key={t} className="tag-chip">
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="empty-state">
              <ImageIcon size={28} strokeWidth={1.6} />
              <h3>{project.conceptArt.length === 0 ? 'No concept art yet' : 'No matching artwork'}</h3>
              <p>
                {project.conceptArt.length === 0
                  ? 'Generate character sheets, environments, and color scripts with AI, or drag images straight from Finder.'
                  : 'Clear your category or tag filters to see all artwork in this project.'}
              </p>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setComposerOpen(true)}
                >
                  <Sparkles size={14} />
                  <span>Generate Concept Art</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={14} />
                  <span>Import from Finder</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Right Artwork Inspector */}
      {draft && (
        <aside className="inspector-drawer" aria-label="Artwork inspector">
          <div className="inspector-header">
            <span style={{ fontWeight: 600 }}>Artwork Details</span>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button
                type="button"
                className="btn btn-danger btn-icon"
                title="Delete artwork"
                onClick={async () => {
                  await onDeleteArt(draft.id);
                  setSelectedArtId(null);
                }}
              >
                <Trash2 size={14} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                title="Close inspector"
                onClick={() => setSelectedArtId(null)}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          <div className="inspector-body">
            <div
              style={{
                borderRadius: '8px',
                overflow: 'hidden',
                border: '1px solid var(--border-primary)',
                background: 'var(--bg-tertiary)',
                width: '100%',
                aspectRatio: '16 / 10',
                flex: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {imageUrls[draft.id] ? (
                <img
                  src={imageUrls[draft.id]}
                  alt={draft.title}
                  style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                />
              ) : (
                <div className="skeleton-pulse" />
              )}
            </div>

            <div className="field">
              <label className="field-label" htmlFor="art-title">
                Title
              </label>
              <input
                id="art-title"
                className="input"
                value={draft.title}
                onChange={(e) => scheduleArtSave({ ...draft, title: e.target.value })}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="art-category">
                Category
              </label>
              <select
                id="art-category"
                className="select"
                value={draft.category}
                onChange={(e) =>
                  scheduleArtSave({ ...draft, category: e.target.value as ArtCategory })
                }
              >
                {ART_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="art-tags">
                Tags (comma-separated)
              </label>
              <input
                id="art-tags"
                className="input"
                value={tagsInput}
                onChange={(e) => {
                  setTagsInput(e.target.value);
                  const tags = e.target.value
                    .split(',')
                    .map((t) => t.trim().toLowerCase())
                    .filter(Boolean);
                  scheduleArtSave({ ...draft, tags });
                }}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="art-desc">
                Design Notes
              </label>
              <textarea
                id="art-desc"
                className="textarea"
                value={draft.description}
                onChange={(e) => scheduleArtSave({ ...draft, description: e.target.value })}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="art-prompt">
                Generation Prompt
              </label>
              <textarea
                id="art-prompt"
                className="textarea"
                value={draft.prompt}
                onChange={(e) => scheduleArtSave({ ...draft, prompt: e.target.value })}
              />
              {capabilities.canMessage && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: '4px', alignSelf: 'flex-start' }}
                  onClick={() =>
                    void onRequestAiViaAgent(
                      buildArtAgentPrompt({
                        title: `${draft.title} (Variation)`,
                        category: draft.category,
                        tags: draft.tags,
                        prompt: `${draft.prompt || draft.title}. Create a fresh visual variation exploring a new lighting angle or silhouette.`,
                        aspect: '16:9',
                      }),
                    )
                  }
                >
                  <Sparkles size={12} />
                  <span>Generate Variation with AI</span>
                </button>
              )}
            </div>

            {/* Bind artwork directly to any Storyboard Frame */}
            {allFramesList.length > 0 && (
              <div
                className="field"
                style={{
                  paddingTop: '10px',
                  borderTop: '1px solid var(--border-primary)',
                }}
              >
                <label className="field-label" htmlFor="bind-frame-select">
                  Assign to Storyboard Frame
                </label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <select
                    id="bind-frame-select"
                    className="select"
                    value={targetFrameKey}
                    onChange={(e) => setTargetFrameKey(e.target.value)}
                  >
                    <option value="">Choose a shot...</option>
                    {allFramesList.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={!targetFrameKey}
                    onClick={async () => {
                      const match = allFramesList.find((f) => f.key === targetFrameKey);
                      if (!match) return;
                      await onAttachArtToFrame(match.seqId, match.frameId, draft.id);
                      setTargetFrameKey('');
                    }}
                  >
                    <Film size={12} />
                    <span>Bind</span>
                  </button>
                </div>
              </div>
            )}

            <div style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
              File: <code>concept-art/{draft.filename}</code>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
