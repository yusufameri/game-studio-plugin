import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Columns2,
  ExternalLink,
  Eye,
  Film,
  Image as ImageIcon,
  Link2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  GDD_SECTIONS,
  type DocStatus,
  type GddDoc,
  type GddSection,
  type ProjectDetail,
} from '../../shared/schemas.js';
import { GDD_TEMPLATES } from '../../shared/templates.js';
import type { HostCapabilitiesSummary } from '../mcp-client.js';
import { countWords, renderSafeMarkdown } from '../utils/markdown.js';

interface GddViewProps {
  project: ProjectDetail;
  capabilities: HostCapabilitiesSummary;
  imageUrls: Record<string, string>;
  requestImages: (artIds: string[]) => void;
  focusItemId: string | null;
  onLoadDoc: (docId: string) => Promise<GddDoc>;
  onCreateDoc: (input: {
    title: string;
    section: GddSection;
    summary?: string;
    content?: string;
  }) => Promise<GddDoc | null>;
  onSaveDoc: (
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
  ) => Promise<GddDoc | null>;
  onDeleteDoc: (docId: string) => Promise<void>;
  onOpenFileInHost: (filePath: string) => Promise<void>;
  onJumpToArt: (artId: string) => void;
  onJumpToSequence: (sequenceId: string) => void;
  onRequestAiViaAgent: (promptText: string) => Promise<void>;
}

type EditorMode = 'write' | 'split' | 'read';

export function GddView({
  project,
  capabilities,
  imageUrls,
  requestImages,
  focusItemId,
  onLoadDoc,
  onCreateDoc,
  onSaveDoc,
  onDeleteDoc,
  onOpenFileInHost,
  onJumpToArt,
  onJumpToSequence,
  onRequestAiViaAgent,
}: GddViewProps) {
  const [selectedDocId, setSelectedDocId] = useState<string>(project.gddDocs[0]?.id ?? '');
  const [loadedDoc, setLoadedDoc] = useState<GddDoc | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<EditorMode>('split');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newTemplateId, setNewTemplateId] = useState<string>('mechanic-spec');
  const [linkMenuOpen, setLinkMenuOpen] = useState(false);

  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (focusItemId && project.gddDocs.some((d) => d.id === focusItemId)) {
      setSelectedDocId(focusItemId);
      return;
    }
    if (!project.gddDocs.some((d) => d.id === selectedDocId)) {
      setSelectedDocId(project.gddDocs[0]?.id ?? '');
    }
  }, [focusItemId, project.gddDocs, selectedDocId]);

  useEffect(() => {
    let active = true;
    if (!selectedDocId) {
      setLoadedDoc(null);
      return;
    }
    setLoadingDoc(true);
    onLoadDoc(selectedDocId)
      .then((doc) => {
        if (active) setLoadedDoc(doc);
      })
      .catch(() => {
        if (active) setLoadedDoc(null);
      })
      .finally(() => {
        if (active) setLoadingDoc(false);
      });
    return () => {
      active = false;
    };
  }, [onLoadDoc, project.meta.id, selectedDocId]);

  // Request thumbnails for linked art
  useEffect(() => {
    if (!loadedDoc) return;
    const ids = new Set(loadedDoc.linkedArtIds);
    if (linkMenuOpen) {
      for (const a of project.conceptArt) ids.add(a.id);
    }
    if (ids.size > 0) requestImages(Array.from(ids));
  }, [linkMenuOpen, loadedDoc, project.conceptArt, requestImages]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const scheduleSave = (nextDoc: GddDoc) => {
    setLoadedDoc(nextDoc);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void onSaveDoc(nextDoc.id, {
        title: nextDoc.title,
        section: nextDoc.section,
        status: nextDoc.status,
        summary: nextDoc.summary,
        content: nextDoc.content,
        linkedArtIds: nextDoc.linkedArtIds,
        linkedSequenceIds: nextDoc.linkedSequenceIds,
      });
    }, 400);
  };

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return project.gddDocs;
    return project.gddDocs.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.summary.toLowerCase().includes(q) ||
        d.section.toLowerCase().includes(q),
    );
  }, [project.gddDocs, search]);

  const groupedDocs = useMemo(() => {
    return GDD_SECTIONS.map((sec) => ({
      section: sec,
      docs: filteredDocs.filter((d) => d.section === sec.id),
    })).filter((g) => g.docs.length > 0);
  }, [filteredDocs]);

  const renderedHtml = useMemo(
    () => (loadedDoc ? renderSafeMarkdown(loadedDoc.content) : ''),
    [loadedDoc?.content],
  );

  const wordCount = useMemo(
    () => (loadedDoc ? countWords(loadedDoc.content) : 0),
    [loadedDoc?.content],
  );

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const tpl = GDD_TEMPLATES.find((t) => t.id === newTemplateId);
    const title = newTitle.trim() || tpl?.title || 'New Design Doc';
    const section: GddSection = tpl?.section ?? 'mechanics';
    const content = tpl ? tpl.content.replace(/^# .+$/m, `# ${title}`) : `# ${title}\n\n`;
    const created = await onCreateDoc({
      title,
      section,
      summary: tpl?.summary ?? '',
      content,
    });
    if (created) {
      setSelectedDocId(created.id);
      setLoadedDoc(created);
    }
    setNewTitle('');
    setCreating(false);
  };

  const toggleLinkedArt = (artId: string) => {
    if (!loadedDoc) return;
    const exists = loadedDoc.linkedArtIds.includes(artId);
    const linkedArtIds = exists
      ? loadedDoc.linkedArtIds.filter((id) => id !== artId)
      : [...loadedDoc.linkedArtIds, artId];
    scheduleSave({ ...loadedDoc, linkedArtIds });
  };

  const toggleLinkedSequence = (seqId: string) => {
    if (!loadedDoc) return;
    const exists = loadedDoc.linkedSequenceIds.includes(seqId);
    const linkedSequenceIds = exists
      ? loadedDoc.linkedSequenceIds.filter((id) => id !== seqId)
      : [...loadedDoc.linkedSequenceIds, seqId];
    scheduleSave({ ...loadedDoc, linkedSequenceIds });
  };

  const buildGddAgentPrompt = (action: 'expand' | 'critique' | 'storyboard'): string => {
    if (!loadedDoc) return '';
    if (action === 'expand') {
      return `Read GDD document "${loadedDoc.title}" (docId: "${loadedDoc.id}") in Game Studio project "${project.meta.id}" using get_gdd_doc. Expand any placeholder sections with concrete mechanics, edge cases, and tuning numbers tailored to "${project.meta.title}", save it via save_gdd_doc, and call open_studio(projectId="${project.meta.id}", tab="gdd", focusItemId="${loadedDoc.id}").`;
    }
    if (action === 'critique') {
      return `Read GDD document "${loadedDoc.title}" (docId: "${loadedDoc.id}") in Game Studio project "${project.meta.id}" using get_gdd_doc. Give me a tight design critique: identify scope risks, unclear player incentives, and missing edge cases.`;
    }
    return `Read GDD document "${loadedDoc.title}" (docId: "${loadedDoc.id}") in Game Studio project "${project.meta.id}" using get_gdd_doc. Turn its key beats into a 4-frame storyboard sequence using upsert_storyboard_frame, then call open_studio(projectId="${project.meta.id}", tab="storyboard").`;
  };

  return (
    <div className="workspace-body">
      {/* Left GDD Document Tree */}
      <aside className="side-rail">
        <div className="rail-header">
          <span className="rail-title">Design Docs</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setCreating((v) => !v)}
          >
            <Plus size={13} />
            <span>New</span>
          </button>
        </div>

        {creating && (
          <form
            onSubmit={handleCreateSubmit}
            style={{
              padding: '10px',
              borderBottom: '1px solid var(--border-primary)',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <input
              className="input"
              placeholder="Document title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              autoFocus
            />
            <select
              className="select"
              value={newTemplateId}
              onChange={(e) => setNewTemplateId(e.target.value)}
            >
              {GDD_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  Template: {t.label}
                </option>
              ))}
            </select>
            <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setCreating(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-sm">
                Create
              </button>
            </div>
          </form>
        )}

        <div style={{ padding: '8px 8px 4px' }}>
          <div style={{ position: 'relative' }}>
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
              placeholder="Filter docs..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="rail-list">
          {groupedDocs.map((group) => (
            <div key={group.section.id}>
              <div className="gdd-group-label">{group.section.label}</div>
              {group.docs.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  className={`rail-item ${doc.id === selectedDocId ? 'active' : ''}`}
                  onClick={() => setSelectedDocId(doc.id)}
                >
                  <div className="rail-item-top">
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {doc.title}
                    </span>
                    <span className={`status-dot ${doc.status}`} title={doc.status} />
                  </div>
                  {doc.summary && (
                    <div
                      className="rail-item-meta"
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        display: 'block',
                      }}
                    >
                      {doc.summary}
                    </div>
                  )}
                </button>
              ))}
            </div>
          ))}
          {filteredDocs.length === 0 && (
            <div style={{ padding: '16px 8px', color: 'var(--text-tertiary)', fontSize: '12px' }}>
              No design documents match your filter.
            </div>
          )}
        </div>
      </aside>

      {/* Main GDD Editor & Preview */}
      <main className="main-stage">
        {/* Narrow / Side-pane Doc Picker */}
        <div className="mobile-rail-bar">
          <select
            className="select"
            aria-label="Design document"
            value={selectedDocId}
            onChange={(e) => setSelectedDocId(e.target.value)}
            style={{ flex: 1 }}
          >
            {project.gddDocs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title} ({d.status})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              void onCreateDoc({
                title: `Design Note ${project.gddDocs.length + 1}`,
                section: 'mechanics',
              }).then((created) => {
                if (created) {
                  setSelectedDocId(created.id);
                  setLoadedDoc(created);
                }
              });
            }}
          >
            <Plus size={13} />
            <span>Doc</span>
          </button>
        </div>

        {loadingDoc ? (
          <div style={{ padding: '24px', color: 'var(--text-tertiary)' }}>Loading document...</div>
        ) : loadedDoc ? (
          <>
            <div className="stage-toolbar">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  flex: '1 1 320px',
                  minWidth: 0,
                  flexWrap: 'wrap',
                }}
              >
                <input
                  className="input"
                  aria-label="Document title"
                  style={{ fontWeight: 650, flex: '1 1 200px', minWidth: '170px', maxWidth: '300px' }}
                  value={loadedDoc.title}
                  onChange={(e) => scheduleSave({ ...loadedDoc, title: e.target.value })}
                />
                <select
                  className="select"
                  aria-label="GDD Section"
                  style={{ width: 'auto', flexShrink: 0 }}
                  value={loadedDoc.section}
                  onChange={(e) =>
                    scheduleSave({ ...loadedDoc, section: e.target.value as GddSection })
                  }
                >
                  {GDD_SECTIONS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <select
                  className="select"
                  aria-label="Document status"
                  style={{ width: 'auto', flexShrink: 0 }}
                  value={loadedDoc.status}
                  onChange={(e) =>
                    scheduleSave({ ...loadedDoc, status: e.target.value as DocStatus })
                  }
                >
                  <option value="draft">Draft</option>
                  <option value="review">In Review</option>
                  <option value="approved">Approved</option>
                </select>
                <span
                  className="tabular"
                  style={{
                    fontSize: '11.5px',
                    color: 'var(--text-tertiary)',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  {wordCount} words
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <div className="tab-group" role="group" aria-label="Editor view mode">
                  <button
                    type="button"
                    className={`tab-btn ${mode === 'write' ? 'active' : ''}`}
                    style={{ padding: '4px 8px' }}
                    onClick={() => setMode('write')}
                    title="Markdown editor"
                  >
                    <Pencil size={12} />
                    <span>Write</span>
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${mode === 'split' ? 'active' : ''}`}
                    style={{ padding: '4px 8px' }}
                    onClick={() => setMode('split')}
                    title="Split editor and preview"
                  >
                    <Columns2 size={12} />
                    <span>Split</span>
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${mode === 'read' ? 'active' : ''}`}
                    style={{ padding: '4px 8px' }}
                    onClick={() => setMode('read')}
                    title="Reading view"
                  >
                    <Eye size={12} />
                    <span>Read</span>
                  </button>
                </div>

                {capabilities.canMessage && (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void onRequestAiViaAgent(buildGddAgentPrompt('expand'))}
                      title="Ask Antigravity to expand this GDD with concrete details"
                    >
                      <Sparkles size={12} />
                      <span>Expand</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void onRequestAiViaAgent(buildGddAgentPrompt('storyboard'))}
                      title="Generate a storyboard sequence from this document"
                    >
                      <Film size={12} />
                      <span>To Storyboard</span>
                    </button>
                  </>
                )}

                {capabilities.isEmbedded && capabilities.canMessage && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    title="Open raw .md file in Antigravity"
                    onClick={() => void onOpenFileInHost(loadedDoc.filePath)}
                  >
                    <ExternalLink size={13} />
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-danger btn-icon"
                  title="Delete document"
                  onClick={() => void onDeleteDoc(loadedDoc.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            <div className="gdd-editor-wrap">
              {(mode === 'write' || mode === 'split') && (
                <div className="gdd-write-pane">
                  <textarea
                    className="gdd-textarea"
                    aria-label="Game design document markdown"
                    value={loadedDoc.content}
                    onChange={(e) => scheduleSave({ ...loadedDoc, content: e.target.value })}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                        e.preventDefault();
                        void onSaveDoc(loadedDoc.id, { content: loadedDoc.content });
                      }
                    }}
                    placeholder="# Write your game design specification in Markdown..."
                  />
                </div>
              )}

              {(mode === 'read' || mode === 'split') && (
                <div className="gdd-preview-pane">
                  <article
                    className="prose"
                    dangerouslySetInnerHTML={{ __html: renderedHtml }}
                  />
                </div>
              )}
            </div>

            {/* Linked Concept Art & Storyboards Footer */}
            <div className="linked-bar">
              <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Linked Visuals:
              </span>

              {loadedDoc.linkedArtIds.map((artId) => {
                const art = project.conceptArt.find((a) => a.id === artId);
                if (!art) return null;
                return (
                  <button
                    key={artId}
                    type="button"
                    className="linked-thumb-chip"
                    onClick={() => onJumpToArt(artId)}
                  >
                    {imageUrls[artId] ? (
                      <img src={imageUrls[artId]} alt={art.title} />
                    ) : (
                      <ImageIcon size={13} />
                    )}
                    <span>{art.title}</span>
                  </button>
                );
              })}

              {loadedDoc.linkedSequenceIds.map((seqId) => {
                const seq = project.storyboards.find((s) => s.id === seqId);
                if (!seq) return null;
                return (
                  <button
                    key={seqId}
                    type="button"
                    className="linked-thumb-chip"
                    style={{ paddingLeft: '8px' }}
                    onClick={() => onJumpToSequence(seqId)}
                  >
                    <Film size={12} />
                    <span>{seq.title}</span>
                  </button>
                );
              })}

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setLinkMenuOpen((v) => !v)}
              >
                <Link2 size={12} />
                <span>{linkMenuOpen ? 'Done' : 'Link Art / Sequence'}</span>
              </button>
            </div>

            {linkMenuOpen && (
              <div
                style={{
                  padding: '10px 16px',
                  borderTop: '1px solid var(--border-primary)',
                  background: 'var(--bg-primary)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '16px',
                }}
              >
                <div style={{ flex: 1, minWidth: '200px' }}>
                  <div className="field-label" style={{ marginBottom: '6px' }}>
                    Concept Art
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {project.conceptArt.map((art) => {
                      const active = loadedDoc.linkedArtIds.includes(art.id);
                      return (
                        <button
                          key={art.id}
                          type="button"
                          className={`pill ${active ? 'active' : ''}`}
                          onClick={() => toggleLinkedArt(art.id)}
                        >
                          {active && <X size={11} />}
                          <span>{art.title}</span>
                        </button>
                      );
                    })}
                    {project.conceptArt.length === 0 && (
                      <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                        No concept art yet.
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ flex: 1, minWidth: '200px' }}>
                  <div className="field-label" style={{ marginBottom: '6px' }}>
                    Storyboard Sequences
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {project.storyboards.map((seq) => {
                      const active = loadedDoc.linkedSequenceIds.includes(seq.id);
                      return (
                        <button
                          key={seq.id}
                          type="button"
                          className={`pill ${active ? 'active' : ''}`}
                          onClick={() => toggleLinkedSequence(seq.id)}
                        >
                          {active && <X size={11} />}
                          <span>{seq.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="empty-state">
            <BookOpen size={28} strokeWidth={1.6} />
            <h3>No design documents yet</h3>
            <p>
              Start from a template for Vision, Core Loop, Mechanics, Characters, or Level Beat Sheets. Every document saves as a plain Markdown file.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const tpl = GDD_TEMPLATES[0]!;
                void onCreateDoc({
                  title: `${project.meta.title} — Overview`,
                  section: tpl.section,
                  summary: tpl.summary,
                  content: tpl.content,
                }).then((doc) => {
                  if (doc) {
                    setSelectedDocId(doc.id);
                    setLoadedDoc(doc);
                  }
                });
              }}
            >
              <Plus size={14} />
              <span>Create Vision Document</span>
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
