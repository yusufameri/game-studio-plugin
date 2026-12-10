import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Film,
  Image as ImageIcon,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  SHOT_TYPES,
  type ConceptArtItem,
  type FrameStatus,
  type ProjectDetail,
  type ShotType,
  type StoryboardFrame,
  type StoryboardSequence,
  type StudioSettingsPublic,
} from '../../shared/schemas.js';
import type { HostCapabilitiesSummary } from '../mcp-client.js';

interface StoryboardViewProps {
  project: ProjectDetail;
  settings: StudioSettingsPublic;
  capabilities: HostCapabilitiesSummary;
  imageUrls: Record<string, string>;
  requestImages: (artIds: string[]) => void;
  focusItemId: string | null;
  onCreateSequence: (title: string, act: string) => Promise<void>;
  onUpdateSequence: (sequenceId: string, patch: { title?: string; act?: string; description?: string }) => Promise<void>;
  onDeleteSequence: (sequenceId: string) => Promise<void>;
  onAddFrame: (sequenceId: string, title?: string) => Promise<StoryboardFrame | null>;
  onUpdateFrame: (sequenceId: string, frameId: string, patch: Partial<StoryboardFrame>) => Promise<void>;
  onReorderFrames: (sequenceId: string, orderedFrameIds: string[]) => Promise<void>;
  onDeleteFrame: (sequenceId: string, frameId: string) => Promise<void>;
  onUploadFrameImage: (sequenceId: string, frame: StoryboardFrame, file: File) => Promise<void>;
  onGenerateFrameDirect: (sequenceId: string, frame: StoryboardFrame, prompt: string) => Promise<void>;
  onRequestAiViaAgent: (promptText: string) => Promise<void>;
}

const SHOT_LABELS: Record<ShotType, string> = Object.fromEntries(
  SHOT_TYPES.map((s) => [s.id, s.label]),
) as Record<ShotType, string>;

export function StoryboardView({
  project,
  settings,
  capabilities,
  imageUrls,
  requestImages,
  focusItemId,
  onCreateSequence,
  onUpdateSequence,
  onDeleteSequence,
  onAddFrame,
  onUpdateFrame,
  onReorderFrames,
  onDeleteFrame,
  onUploadFrameImage,
  onGenerateFrameDirect,
  onRequestAiViaAgent,
}: StoryboardViewProps) {
  const [selectedSeqId, setSelectedSeqId] = useState<string>(project.storyboards[0]?.id ?? '');
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [addingSequence, setAddingSequence] = useState(false);
  const [newSeqTitle, setNewSeqTitle] = useState('');
  const [newSeqAct, setNewSeqAct] = useState('Act I');
  const [dragFrameId, setDragFrameId] = useState<string | null>(null);
  const [dragOverFrameId, setDragOverFrameId] = useState<string | null>(null);
  const [animaticOpen, setAnimaticOpen] = useState(false);
  const [animaticIndex, setAnimaticIndex] = useState(0);
  const [animaticPlaying, setAnimaticPlaying] = useState(false);
  const [generatingDirect, setGeneratingDirect] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [artPickerOpen, setArtPickerOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync active sequence when project changes or focusItemId arrives
  useEffect(() => {
    if (focusItemId) {
      const seqMatch = project.storyboards.find((s) => s.id === focusItemId);
      if (seqMatch) {
        setSelectedSeqId(seqMatch.id);
        return;
      }
      for (const s of project.storyboards) {
        if (s.frames.some((f) => f.id === focusItemId)) {
          setSelectedSeqId(s.id);
          setSelectedFrameId(focusItemId);
          return;
        }
      }
    }
    if (!project.storyboards.some((s) => s.id === selectedSeqId)) {
      setSelectedSeqId(project.storyboards[0]?.id ?? '');
      setSelectedFrameId(null);
    }
  }, [focusItemId, project.storyboards, selectedSeqId]);

  const activeSequence: StoryboardSequence | null = useMemo(
    () => project.storyboards.find((s) => s.id === selectedSeqId) ?? project.storyboards[0] ?? null,
    [project.storyboards, selectedSeqId],
  );

  const selectedFrame: StoryboardFrame | null = useMemo(
    () => activeSequence?.frames.find((f) => f.id === selectedFrameId) ?? null,
    [activeSequence, selectedFrameId],
  );

  // Request images for visible storyboard frames & art picker
  useEffect(() => {
    const needed = new Set<string>();
    if (activeSequence) {
      for (const f of activeSequence.frames) {
        if (f.imageAssetId) needed.add(f.imageAssetId);
      }
    }
    if (artPickerOpen) {
      for (const a of project.conceptArt) needed.add(a.id);
    }
    if (needed.size > 0) {
      requestImages(Array.from(needed));
    }
  }, [activeSequence, artPickerOpen, project.conceptArt, requestImages]);

  // Local editable draft for selected frame to keep typing snappy with eager debounce save
  const [draft, setDraft] = useState<StoryboardFrame | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(selectedFrame);
    setArtPickerOpen(false);
  }, [selectedFrame?.id, selectedFrame?.imageAssetId]);

  const scheduleFrameSave = (nextFrame: StoryboardFrame) => {
    setDraft(nextFrame);
    if (!activeSequence) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    const seqId = activeSequence.id;
    saveTimerRef.current = window.setTimeout(() => {
      void onUpdateFrame(seqId, nextFrame.id, {
        title: nextFrame.title,
        shotType: nextFrame.shotType,
        cameraMove: nextFrame.cameraMove,
        durationSec: nextFrame.durationSec,
        action: nextFrame.action,
        dialogue: nextFrame.dialogue,
        audioCue: nextFrame.audioCue,
        imageAssetId: nextFrame.imageAssetId,
        imagePrompt: nextFrame.imagePrompt,
        status: nextFrame.status,
      });
    }, 350);
  };

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  // Animatic playback timer
  useEffect(() => {
    if (!animaticOpen || !animaticPlaying || !activeSequence || activeSequence.frames.length === 0) {
      return;
    }
    const current = activeSequence.frames[animaticIndex];
    const ms = Math.max(800, Math.round((current?.durationSec ?? 3) * 1000));
    const timer = window.setTimeout(() => {
      setAnimaticIndex((prev) => {
        if (prev + 1 >= activeSequence.frames.length) {
          setAnimaticPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, ms);
    return () => window.clearTimeout(timer);
  }, [activeSequence, animaticIndex, animaticOpen, animaticPlaying]);

  useEffect(() => {
    if (!animaticOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAnimaticOpen(false);
        setAnimaticPlaying(false);
      } else if (e.key === 'ArrowRight' && activeSequence) {
        setAnimaticIndex((i) => Math.min(activeSequence.frames.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setAnimaticIndex((i) => Math.max(0, i - 1));
      } else if (e.key === ' ') {
        e.preventDefault();
        setAnimaticPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeSequence, animaticOpen]);

  const totalDuration = activeSequence
    ? activeSequence.frames.reduce((sum, f) => sum + f.durationSec, 0)
    : 0;

  const handleDropOnFrame = async (targetFrameId: string) => {
    if (!activeSequence || !dragFrameId || dragFrameId === targetFrameId) {
      setDragFrameId(null);
      setDragOverFrameId(null);
      return;
    }
    const ids = activeSequence.frames.map((f) => f.id);
    const fromIdx = ids.indexOf(dragFrameId);
    const toIdx = ids.indexOf(targetFrameId);
    if (fromIdx === -1 || toIdx === -1) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, dragFrameId);
    setDragFrameId(null);
    setDragOverFrameId(null);
    await onReorderFrames(activeSequence.id, ids);
  };

  const handleMoveFrame = async (frameId: string, delta: -1 | 1) => {
    if (!activeSequence) return;
    const ids = activeSequence.frames.map((f) => f.id);
    const idx = ids.indexOf(frameId);
    const target = idx + delta;
    if (idx === -1 || target < 0 || target >= ids.length) return;
    const [moved] = ids.splice(idx, 1);
    ids.splice(target, 0, moved!);
    await onReorderFrames(activeSequence.id, ids);
  };

  const buildFrameAgentPrompt = (seq: StoryboardSequence, frame: StoryboardFrame): string => {
    const promptBody =
      frame.imagePrompt.trim() ||
      `${SHOT_LABELS[frame.shotType]} shot: ${frame.title}. ${frame.action}`;
    return [
      `Generate a 16:9 storyboard frame image for my Game Studio project "${project.meta.title}" (projectId: "${project.meta.id}").`,
      `Sequence: "${seq.title}" (sequenceId: "${seq.id}"), Frame: "${frame.title}" (frameId: "${frame.id}").`,
      `Shot framing: ${SHOT_LABELS[frame.shotType]}, camera: ${frame.cameraMove}.`,
      `Visual brief: ${promptBody}`,
      project.meta.artDirection ? `Art direction: ${project.meta.artDirection}` : '',
      `Use image-generator to create the image, then call save_concept_art with projectId="${project.meta.id}", title="${frame.title}", category="storyboard-frame", attachToSequenceId="${seq.id}", attachToFrameId="${frame.id}", and then call open_studio(projectId="${project.meta.id}", tab="storyboard", focusItemId="${frame.id}") to refresh the board.`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const handleCopyPrompt = async (seq: StoryboardSequence, frame: StoryboardFrame) => {
    const text = buildFrameAgentPrompt(seq, frame);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleCreateSequenceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSeqTitle.trim()) return;
    await onCreateSequence(newSeqTitle.trim(), newSeqAct.trim() || 'Act I');
    setNewSeqTitle('');
    setAddingSequence(false);
  };

  return (
    <div className="workspace-body">
      {/* Left Sequence Rail */}
      <aside className="side-rail">
        <div className="rail-header">
          <span className="rail-title">Sequences</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setAddingSequence((v) => !v)}
          >
            <Plus size={13} />
            <span>New</span>
          </button>
        </div>

        {addingSequence && (
          <form
            onSubmit={handleCreateSequenceSubmit}
            style={{ padding: '10px', borderBottom: '1px solid var(--border-primary)', display: 'flex', flexDirection: 'column', gap: '6px' }}
          >
            <input
              className="input"
              placeholder="Sequence title (e.g. Boss Intro)"
              value={newSeqTitle}
              onChange={(e) => setNewSeqTitle(e.target.value)}
              autoFocus
            />
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                className="input"
                placeholder="Act I"
                value={newSeqAct}
                onChange={(e) => setNewSeqAct(e.target.value)}
              />
              <button type="submit" className="btn btn-primary btn-sm">
                Add
              </button>
            </div>
          </form>
        )}

        <div className="rail-list">
          {project.storyboards.map((seq) => {
            const dur = seq.frames.reduce((sum, f) => sum + f.durationSec, 0);
            return (
              <button
                key={seq.id}
                type="button"
                className={`rail-item ${seq.id === activeSequence?.id ? 'active' : ''}`}
                onClick={() => {
                  setSelectedSeqId(seq.id);
                  setSelectedFrameId(null);
                }}
              >
                <div className="rail-item-top">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {seq.title}
                  </span>
                </div>
                <div className="rail-item-meta tabular">
                  <span>{seq.act}</span>
                  <span>·</span>
                  <span>{seq.frames.length} shots</span>
                  <span>·</span>
                  <span>{dur}s</span>
                </div>
              </button>
            );
          })}
          {project.storyboards.length === 0 && (
            <div style={{ padding: '16px 8px', color: 'var(--text-tertiary)', fontSize: '12px' }}>
              Create your first storyboard sequence to plan shots and beats.
            </div>
          )}
        </div>
      </aside>

      {/* Main Storyboard Stage */}
      <main className="main-stage">
        {/* Narrow / Side-pane Sequence Switcher */}
        <div className="mobile-rail-bar">
          <select
            className="select"
            aria-label="Storyboard sequence"
            value={activeSequence?.id ?? ''}
            onChange={(e) => {
              setSelectedSeqId(e.target.value);
              setSelectedFrameId(null);
            }}
            style={{ flex: 1 }}
          >
            {project.storyboards.map((seq) => (
              <option key={seq.id} value={seq.id}>
                {seq.act} · {seq.title} ({seq.frames.length})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              const title = `Sequence ${project.storyboards.length + 1}`;
              void onCreateSequence(title, 'Act I');
            }}
          >
            <Plus size={13} />
            <span>Sequence</span>
          </button>
        </div>

        {activeSequence ? (
          <>
            <div className="stage-toolbar">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 650 }}>
                    {activeSequence.title}
                  </h2>
                  <span className="tag-chip">{activeSequence.act}</span>
                  <span className="tabular" style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                    {activeSequence.frames.length} frames · {totalDuration}s total
                  </span>
                </div>
                {activeSequence.description && (
                  <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-secondary)' }}>
                    {activeSequence.description}
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={activeSequence.frames.length === 0}
                  onClick={() => {
                    setAnimaticIndex(0);
                    setAnimaticPlaying(true);
                    setAnimaticOpen(true);
                  }}
                >
                  <Play size={13} />
                  <span>Play Animatic</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={async () => {
                    const created = await onAddFrame(
                      activeSequence.id,
                      `Shot ${String(activeSequence.frames.length + 1).padStart(2, '0')}`,
                    );
                    if (created) setSelectedFrameId(created.id);
                  }}
                >
                  <Plus size={13} />
                  <span>Add Frame</span>
                </button>
                {project.storyboards.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-danger btn-icon"
                    title="Delete sequence"
                    onClick={() => void onDeleteSequence(activeSequence.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>

            <div className="stage-scroll">
              <div className="storyboard-grid">
                {activeSequence.frames.map((frame, index) => {
                  const imgUrl = frame.imageAssetId ? imageUrls[frame.imageAssetId] : undefined;
                  const isSelected = frame.id === selectedFrameId;
                  return (
                    <article
                      key={frame.id}
                      draggable
                      onDragStart={() => setDragFrameId(frame.id)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverFrameId !== frame.id) setDragOverFrameId(frame.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverFrameId === frame.id) setDragOverFrameId(null);
                      }}
                      onDrop={() => void handleDropOnFrame(frame.id)}
                      onDragEnd={() => {
                        setDragFrameId(null);
                        setDragOverFrameId(null);
                      }}
                      onClick={() => setSelectedFrameId(frame.id)}
                      className={`frame-card ${isSelected ? 'selected' : ''} ${
                        dragOverFrameId === frame.id ? 'drag-over' : ''
                      }`}
                    >
                      <div className="frame-visual">
                        {imgUrl ? (
                          <img src={imgUrl} alt={frame.title} />
                        ) : frame.imageAssetId ? (
                          <div className="skeleton-pulse" />
                        ) : (
                          <div className="frame-empty-visual">
                            <Film size={22} strokeWidth={1.6} />
                            <span style={{ fontSize: '11.5px' }}>
                              Click to generate or attach artwork
                            </span>
                          </div>
                        )}
                        <span className="frame-shot-badge">
                          {String(index + 1).padStart(2, '0')} · {SHOT_LABELS[frame.shotType]}
                        </span>
                        <span className="frame-dur-badge">{frame.durationSec}s</span>
                      </div>

                      <div className="frame-body">
                        <div className="frame-title-row">
                          <span className="frame-title">{frame.title}</span>
                          <span
                            className={`status-dot ${frame.status}`}
                            title={`Status: ${frame.status}`}
                          />
                        </div>
                        <div className="frame-meta-line">
                          <span>{frame.cameraMove || 'Static camera'}</span>
                          {frame.audioCue && (
                            <>
                              <span>·</span>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {frame.audioCue}
                              </span>
                            </>
                          )}
                        </div>
                        {frame.action && <p className="frame-action-text">{frame.action}</p>}
                        {frame.dialogue && (
                          <div className="frame-dialogue">{frame.dialogue}</div>
                        )}
                      </div>

                      <div
                        className="frame-card-footer"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div style={{ display: 'flex', gap: '2px' }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            title="Move earlier"
                            disabled={index === 0}
                            onClick={() => void handleMoveFrame(frame.id, -1)}
                          >
                            <ArrowLeft size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            title="Move later"
                            disabled={index === activeSequence.frames.length - 1}
                            onClick={() => void handleMoveFrame(frame.id, 1)}
                          >
                            <ArrowRight size={13} />
                          </button>
                        </div>

                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setSelectedFrameId(frame.id)}
                        >
                          <Sparkles size={12} />
                          <span>Edit / Visual</span>
                        </button>
                      </div>
                    </article>
                  );
                })}

                <button
                  type="button"
                  className="add-frame-card"
                  onClick={async () => {
                    const created = await onAddFrame(
                      activeSequence.id,
                      `Shot ${String(activeSequence.frames.length + 1).padStart(2, '0')}`,
                    );
                    if (created) setSelectedFrameId(created.id);
                  }}
                >
                  <Plus size={20} />
                  <span>Add Storyboard Frame</span>
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="empty-state">
            <Film size={28} strokeWidth={1.6} />
            <h3>No storyboard sequences yet</h3>
            <p>
              Organize opening cinematics, level intros, and key gameplay moments as ordered visual frames.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void onCreateSequence('Opening Sequence', 'Act I')}
            >
              <Plus size={14} />
              <span>Create First Sequence</span>
            </button>
          </div>
        )}
      </main>

      {/* Right Frame Inspector Drawer */}
      {activeSequence && draft && (
        <aside className="inspector-drawer" aria-label="Frame inspector">
          <div className="inspector-header">
            <span style={{ fontWeight: 600 }}>Frame Inspector</span>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button
                type="button"
                className="btn btn-danger btn-icon"
                title="Delete frame"
                onClick={async () => {
                  await onDeleteFrame(activeSequence.id, draft.id);
                  setSelectedFrameId(null);
                }}
              >
                <Trash2 size={14} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                title="Close inspector"
                onClick={() => setSelectedFrameId(null)}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          <div className="inspector-body">
            {/* Frame Visual Preview & AI Actions */}
            <div className="frame-visual" style={{ borderRadius: '8px', border: '1px solid var(--border-primary)' }}>
              {draft.imageAssetId && imageUrls[draft.imageAssetId] ? (
                <img src={imageUrls[draft.imageAssetId]} alt={draft.title} />
              ) : (
                <div className="frame-empty-visual">
                  <ImageIcon size={20} />
                  <span style={{ fontSize: '11.5px' }}>No frame artwork attached</span>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void onUploadFrameImage(activeSequence.id, draft, file);
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={12} />
                <span>Upload Image</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setArtPickerOpen((v) => !v)}
                disabled={project.conceptArt.length === 0}
              >
                <ImageIcon size={12} />
                <span>From Gallery</span>
              </button>
              {draft.imageAssetId && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => scheduleFrameSave({ ...draft, imageAssetId: null })}
                >
                  Clear
                </button>
              )}
            </div>

            {artPickerOpen && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '6px',
                  padding: '8px',
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-primary)',
                  borderRadius: '8px',
                }}
              >
                {project.conceptArt.map((art: ConceptArtItem) => (
                  <button
                    key={art.id}
                    type="button"
                    title={art.title}
                    style={{
                      padding: 0,
                      border:
                        draft.imageAssetId === art.id
                          ? '2px solid var(--accent)'
                          : '1px solid var(--border-primary)',
                      borderRadius: '6px',
                      overflow: 'hidden',
                      aspectRatio: '16 / 10',
                      background: 'var(--bg-tertiary)',
                    }}
                    onClick={() => {
                      scheduleFrameSave({ ...draft, imageAssetId: art.id });
                      setArtPickerOpen(false);
                    }}
                  >
                    {imageUrls[art.id] ? (
                      <img
                        src={imageUrls[art.id]}
                        alt={art.title}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      />
                    ) : (
                      <span style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>{art.title}</span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {/* AI Generation Box */}
            <div className="field">
              <label className="field-label" htmlFor="frame-ai-prompt">
                AI Frame Prompt
              </label>
              <textarea
                id="frame-ai-prompt"
                className="textarea"
                placeholder="Describe lighting, framing, character pose, and mood for this storyboard frame..."
                value={draft.imagePrompt}
                onChange={(e) => scheduleFrameSave({ ...draft, imagePrompt: e.target.value })}
              />
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
                {capabilities.canMessage && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() =>
                      void onRequestAiViaAgent(buildFrameAgentPrompt(activeSequence, draft))
                    }
                  >
                    <Sparkles size={12} />
                    <span>Generate with Antigravity AI</span>
                  </button>
                )}
                {settings.geminiApiKeySet && (
                  <button
                    type="button"
                    className={`btn ${capabilities.canMessage ? 'btn-secondary' : 'btn-primary'} btn-sm`}
                    disabled={generatingDirect}
                    onClick={async () => {
                      setGeneratingDirect(true);
                      try {
                        const prompt =
                          draft.imagePrompt.trim() ||
                          `${SHOT_LABELS[draft.shotType]} storyboard shot: ${draft.title}. ${draft.action}`;
                        await onGenerateFrameDirect(activeSequence.id, draft, prompt);
                      } finally {
                        setGeneratingDirect(false);
                      }
                    }}
                  >
                    <Sparkles size={12} />
                    <span>{generatingDirect ? 'Generating...' : 'Generate Direct'}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleCopyPrompt(activeSequence, draft)}
                >
                  {copiedPrompt ? <Check size={12} /> : <Copy size={12} />}
                  <span>{copiedPrompt ? 'Copied' : 'Copy Prompt'}</span>
                </button>
              </div>
              {!capabilities.canMessage && !settings.geminiApiKeySet && (
                <div className="ai-note" style={{ marginTop: '4px' }}>
                  Open Game Studio in the Side Pane to generate with Antigravity AI directly, or add a Gemini API key in Settings for direct full-page generation.
                </div>
              )}
            </div>

            <div className="field">
              <label className="field-label" htmlFor="frame-title">
                Shot Title
              </label>
              <input
                id="frame-title"
                className="input"
                value={draft.title}
                onChange={(e) => scheduleFrameSave({ ...draft, title: e.target.value })}
              />
            </div>

            <div className="field-row">
              <div className="field">
                <label className="field-label" htmlFor="frame-shot-type">
                  Shot Type
                </label>
                <select
                  id="frame-shot-type"
                  className="select"
                  value={draft.shotType}
                  onChange={(e) =>
                    scheduleFrameSave({ ...draft, shotType: e.target.value as ShotType })
                  }
                >
                  {SHOT_TYPES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="frame-status">
                  Status
                </label>
                <select
                  id="frame-status"
                  className="select"
                  value={draft.status}
                  onChange={(e) =>
                    scheduleFrameSave({ ...draft, status: e.target.value as FrameStatus })
                  }
                >
                  <option value="idea">Idea</option>
                  <option value="rough">Rough</option>
                  <option value="final">Final</option>
                </select>
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label className="field-label" htmlFor="frame-camera">
                  Camera Move
                </label>
                <input
                  id="frame-camera"
                  className="input"
                  value={draft.cameraMove}
                  onChange={(e) => scheduleFrameSave({ ...draft, cameraMove: e.target.value })}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="frame-duration">
                  Duration (sec)
                </label>
                <input
                  id="frame-duration"
                  type="number"
                  min={0.5}
                  max={300}
                  step={0.5}
                  className="input tabular"
                  value={draft.durationSec}
                  onChange={(e) =>
                    scheduleFrameSave({
                      ...draft,
                      durationSec: Math.max(0.5, Number(e.target.value) || 1),
                    })
                  }
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="frame-action">
                Visual Action / Beat
              </label>
              <textarea
                id="frame-action"
                className="textarea"
                value={draft.action}
                onChange={(e) => scheduleFrameSave({ ...draft, action: e.target.value })}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="frame-dialogue">
                Dialogue / VO
              </label>
              <textarea
                id="frame-dialogue"
                className="textarea"
                style={{ minHeight: '52px' }}
                placeholder='e.g. "Hold the lantern steady."'
                value={draft.dialogue}
                onChange={(e) => scheduleFrameSave({ ...draft, dialogue: e.target.value })}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="frame-audio">
                Audio / SFX Cue
              </label>
              <input
                id="frame-audio"
                className="input"
                placeholder="e.g. Distant foghorn, strings swell"
                value={draft.audioCue}
                onChange={(e) => scheduleFrameSave({ ...draft, audioCue: e.target.value })}
              />
            </div>
          </div>
        </aside>
      )}

      {/* Animatic Player Overlay */}
      {animaticOpen && activeSequence && activeSequence.frames[animaticIndex] && (
        <div className="animatic-overlay" role="dialog" aria-label="Animatic playback">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div className="tabular" style={{ fontWeight: 600 }}>
              {activeSequence.title} · Shot {String(animaticIndex + 1).padStart(2, '0')} /{' '}
              {String(activeSequence.frames.length).padStart(2, '0')}
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setAnimaticOpen(false);
                setAnimaticPlaying(false);
              }}
            >
              <X size={14} />
              <span>Close</span>
            </button>
          </div>

          {(() => {
            const cur = activeSequence.frames[animaticIndex]!;
            const img = cur.imageAssetId ? imageUrls[cur.imageAssetId] : undefined;
            return (
              <div className="animatic-stage">
                <div className="animatic-frame">
                  {img ? (
                    <img src={img} alt={cur.title} />
                  ) : (
                    <div style={{ textAlign: 'center', color: '#9ca3af', padding: '24px' }}>
                      <div style={{ fontSize: '18px', fontWeight: 600, color: '#f4f4f5' }}>
                        {cur.title}
                      </div>
                      <p style={{ maxWidth: '48ch' }}>{cur.action}</p>
                    </div>
                  )}
                </div>
                <div style={{ textAlign: 'center', maxWidth: '64ch' }}>
                  <div style={{ fontSize: '15px', fontWeight: 600 }}>
                    {cur.title} · {SHOT_LABELS[cur.shotType]} · {cur.cameraMove} ({cur.durationSec}s)
                  </div>
                  {cur.dialogue && (
                    <div style={{ fontSize: '14px', fontStyle: 'italic', marginTop: '4px', color: '#fde68a' }}>
                      {cur.dialogue}
                    </div>
                  )}
                  {cur.action && (
                    <div style={{ fontSize: '12.5px', marginTop: '4px', color: '#cbd5e1' }}>
                      {cur.action}
                    </div>
                  )}
                  {cur.audioCue && (
                    <div style={{ fontSize: '11.5px', marginTop: '4px', color: '#94a3b8' }}>
                      Audio: {cur.audioCue}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={animaticIndex === 0}
                    onClick={() => setAnimaticIndex((i) => Math.max(0, i - 1))}
                  >
                    <ArrowLeft size={14} />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      if (animaticIndex >= activeSequence.frames.length - 1 && !animaticPlaying) {
                        setAnimaticIndex(0);
                      }
                      setAnimaticPlaying((p) => !p);
                    }}
                  >
                    {animaticPlaying ? <Pause size={14} /> : <Play size={14} />}
                    <span>{animaticPlaying ? 'Pause' : 'Play'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={animaticIndex >= activeSequence.frames.length - 1}
                    onClick={() =>
                      setAnimaticIndex((i) => Math.min(activeSequence.frames.length - 1, i + 1))
                    }
                  >
                    <span>Next</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
