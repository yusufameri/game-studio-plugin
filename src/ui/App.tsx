import { useCallback, useEffect, useState } from 'react';
import { FolderPlus, Layers, X } from 'lucide-react';
import type {
  ArtCategory,
  ConceptArtItem,
  DocStatus,
  GameProjectMeta,
  GddDoc,
  GddSection,
  StoryboardFrame,
  StudioSnapshot,
  StudioTab,
} from '../shared/schemas.js';
import { connectMcpBridge, type McpBridge } from './mcp-client.js';
import { useImageCache } from './hooks/useImageCache.js';
import { TopBar } from './components/TopBar.js';
import { StoryboardView } from './components/StoryboardView.js';
import { GddView } from './components/GddView.js';
import { ConceptArtView } from './components/ConceptArtView.js';
import {
  NewProjectDialog,
  ProjectSettingsDialog,
  StudioSettingsDialog,
} from './components/StudioDialogs.js';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = typeof reader.result === 'string' ? reader.result : '';
      const comma = str.indexOf(',');
      resolve(comma >= 0 ? str.slice(comma + 1) : str);
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

export function App() {
  const [bridge, setBridge] = useState<McpBridge | null>(null);
  const [snapshot, setSnapshot] = useState<StudioSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<StudioTab>('storyboard');
  const [focusItemId, setFocusItemId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [toast, setToast] = useState<{ kind: 'info' | 'error'; message: string } | null>(null);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [projectSettingsOpen, setProjectSettingsOpen] = useState(false);
  const [studioSettingsOpen, setStudioSettingsOpen] = useState(false);

  const showToast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    setToast({ message, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const applySnapshot = useCallback((next: StudioSnapshot) => {
    setSnapshot(next);
    if (next.activeTab) {
      setActiveTab(next.activeTab);
    }
    if (next.focusItemId) {
      setFocusItemId(next.focusItemId);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    connectMcpBridge({
      onSnapshot: (snap) => {
        if (mounted) applySnapshot(snap);
      },
    })
      .then((b) => {
        if (mounted) setBridge(b);
      })
      .catch((err: unknown) => {
        if (mounted) {
          showToast(
            `Connection error: ${err instanceof Error ? err.message : String(err)}`,
            'error',
          );
        }
      });
    return () => {
      mounted = false;
    };
  }, [applySnapshot, showToast]);

  const activeProject = snapshot?.activeProject ?? null;
  const activeProjectId = activeProject?.meta.id ?? null;

  const { urls: imageUrls, requestImages, primeImage } = useImageCache(bridge, activeProjectId);

  const runMutation = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | null> => {
      setSaveStatus('saving');
      try {
        const res = await fn();
        setSaveStatus('saved');
        return res;
      } catch (err: unknown) {
        setSaveStatus('idle');
        showToast(err instanceof Error ? err.message : String(err), 'error');
        return null;
      }
    },
    [showToast],
  );

  const handleSelectProject = async (projectId: string) => {
    if (!bridge) return;
    const next = await runMutation(() =>
      bridge.callTool<StudioSnapshot>('app_select_project', { projectId }),
    );
    if (next) setSnapshot(next);
  };

  const handleCreateProject = async (input: {
    title: string;
    genre: string;
    logline: string;
    engine: string;
    artDirection: string;
  }) => {
    if (!bridge) return;
    const next = await runMutation(() =>
      bridge.callTool<StudioSnapshot>('app_create_project', input),
    );
    if (next) {
      setSnapshot(next);
      showToast(`Created project "${input.title}"`);
    }
  };

  const handleUpdateProject = async (patch: Partial<GameProjectMeta>) => {
    if (!bridge || !activeProjectId) return;
    const next = await runMutation(() =>
      bridge.callTool<StudioSnapshot>('app_update_project', {
        projectId: activeProjectId,
        ...patch,
      }),
    );
    if (next) setSnapshot(next);
  };

  const handleDeleteProject = async () => {
    if (!bridge || !activeProjectId) return;
    const next = await runMutation(() =>
      bridge.callTool<StudioSnapshot>('app_delete_project', { projectId: activeProjectId }),
    );
    if (next) {
      setSnapshot(next);
      showToast('Project deleted');
    }
  };

  const handleSaveStudioSettings = async (input: {
    geminiApiKey?: string | null;
    imageModel?: string;
  }) => {
    if (!bridge) return;
    const next = await runMutation(() =>
      bridge.callTool<StudioSnapshot>('app_save_settings', input),
    );
    if (next) {
      setSnapshot(next);
      showToast('Settings saved');
    }
  };

  const handleExportBible = async () => {
    if (!bridge || !activeProjectId) return;
    const res = await runMutation(() =>
      bridge.callTool<{ exportPath: string; wordCount: number }>('app_export_bundle', {
        projectId: activeProjectId,
      }),
    );
    if (res) {
      showToast(`Exported ${res.wordCount} words to GAME_BIBLE_EXPORT.md`);
    }
  };

  const handleRequestAiViaAgent = async (promptText: string) => {
    if (!bridge) return;
    try {
      await bridge.sendAgentMessage(promptText);
      showToast('Sent request to Antigravity chat');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  // ---- Storyboard Handlers ----
  const handleCreateSequence = async (title: string, act: string) => {
    if (!bridge || !activeProjectId) return;
    const res = await runMutation(() =>
      bridge.callTool<{ snapshot: StudioSnapshot }>('app_create_sequence', {
        projectId: activeProjectId,
        title,
        act,
      }),
    );
    if (res?.snapshot) applySnapshot(res.snapshot);
  };

  const handleUpdateSequence = async (
    sequenceId: string,
    patch: { title?: string; act?: string; description?: string },
  ) => {
    if (!bridge || !activeProjectId) return;
    const next = await runMutation(() =>
      bridge.callTool<StudioSnapshot>('app_update_sequence', {
        projectId: activeProjectId,
        sequenceId,
        ...patch,
      }),
    );
    if (next) setSnapshot(next);
  };

  const handleDeleteSequence = async (sequenceId: string) => {
    if (!bridge || !activeProjectId) return;
    const next = await runMutation(() =>
      bridge.callTool<StudioSnapshot>('app_delete_sequence', {
        projectId: activeProjectId,
        sequenceId,
      }),
    );
    if (next) setSnapshot(next);
  };

  const handleAddFrame = async (sequenceId: string, title?: string): Promise<StoryboardFrame | null> => {
    if (!bridge || !activeProjectId) return null;
    const res = await runMutation(() =>
      bridge.callTool<{ frame: StoryboardFrame; snapshot: StudioSnapshot }>('app_add_frame', {
        projectId: activeProjectId,
        sequenceId,
        title: title || 'New Shot',
      }),
    );
    if (res?.snapshot) setSnapshot(res.snapshot);
    return res?.frame ?? null;
  };

  const handleUpdateFrame = async (
    sequenceId: string,
    frameId: string,
    patch: Partial<StoryboardFrame>,
  ) => {
    if (!bridge || !activeProjectId) return;
    const res = await runMutation(() =>
      bridge.callTool<{ snapshot: StudioSnapshot }>('app_update_frame', {
        projectId: activeProjectId,
        sequenceId,
        frameId,
        ...patch,
      }),
    );
    if (res?.snapshot) setSnapshot(res.snapshot);
  };

  const handleReorderFrames = async (sequenceId: string, orderedFrameIds: string[]) => {
    if (!bridge || !activeProjectId) return;
    const next = await runMutation(() =>
      bridge.callTool<StudioSnapshot>('app_reorder_frames', {
        projectId: activeProjectId,
        sequenceId,
        orderedFrameIds,
      }),
    );
    if (next) setSnapshot(next);
  };

  const handleDeleteFrame = async (sequenceId: string, frameId: string) => {
    if (!bridge || !activeProjectId) return;
    const next = await runMutation(() =>
      bridge.callTool<StudioSnapshot>('app_delete_frame', {
        projectId: activeProjectId,
        sequenceId,
        frameId,
      }),
    );
    if (next) setSnapshot(next);
  };

  const handleUploadFrameImage = async (sequenceId: string, frame: StoryboardFrame, file: File) => {
    if (!bridge || !activeProjectId) return;
    const base64Data = await fileToBase64(file);
    const res = await runMutation(() =>
      bridge.callTool<{ art: ConceptArtItem; snapshot: StudioSnapshot }>('app_upload_art', {
        projectId: activeProjectId,
        title: frame.title,
        category: 'storyboard-frame',
        tags: ['storyboard'],
        mimeType: file.type || 'image/png',
        base64Data,
        attachToSequenceId: sequenceId,
        attachToFrameId: frame.id,
      }),
    );
    if (res) {
      primeImage(res.art.id, `data:${file.type || 'image/png'};base64,${base64Data}`);
      setSnapshot(res.snapshot);
      showToast(`Attached artwork to "${frame.title}"`);
    }
  };

  const handleGenerateFrameDirect = async (
    sequenceId: string,
    frame: StoryboardFrame,
    prompt: string,
  ) => {
    if (!bridge || !activeProjectId) return;
    const res = await runMutation(() =>
      bridge.callTool<{ art: ConceptArtItem; dataUrl: string; snapshot: StudioSnapshot }>(
        'app_generate_image',
        {
          projectId: activeProjectId,
          title: frame.title,
          prompt,
          category: 'storyboard-frame',
          tags: ['storyboard', 'ai'],
          aspectRatio: '16:9',
          attachToSequenceId: sequenceId,
          attachToFrameId: frame.id,
        },
      ),
    );
    if (res) {
      primeImage(res.art.id, res.dataUrl);
      setSnapshot(res.snapshot);
      showToast(`Generated artwork for "${frame.title}"`);
    }
  };

  // ---- GDD Handlers ----
  const handleLoadDoc = useCallback(
    async (docId: string): Promise<GddDoc> => {
      if (!bridge || !activeProjectId) throw new Error('No active project');
      return bridge.callTool<GddDoc>('app_get_gdd', { projectId: activeProjectId, docId });
    },
    [activeProjectId, bridge],
  );

  const handleCreateDoc = async (input: {
    title: string;
    section: GddSection;
    summary?: string;
    content?: string;
  }): Promise<GddDoc | null> => {
    if (!bridge || !activeProjectId) return null;
    const res = await runMutation(() =>
      bridge.callTool<{ doc: GddDoc; snapshot: StudioSnapshot }>('app_create_gdd', {
        projectId: activeProjectId,
        ...input,
      }),
    );
    if (res?.snapshot) setSnapshot(res.snapshot);
    return res?.doc ?? null;
  };

  const handleSaveDoc = async (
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
  ): Promise<GddDoc | null> => {
    if (!bridge || !activeProjectId) return null;
    const res = await runMutation(() =>
      bridge.callTool<{ doc: GddDoc; snapshot: StudioSnapshot }>('app_save_gdd', {
        projectId: activeProjectId,
        docId,
        ...patch,
      }),
    );
    if (res?.snapshot) setSnapshot(res.snapshot);
    return res?.doc ?? null;
  };

  const handleDeleteDoc = async (docId: string) => {
    if (!bridge || !activeProjectId) return;
    const next = await runMutation(() =>
      bridge.callTool<StudioSnapshot>('app_delete_gdd', {
        projectId: activeProjectId,
        docId,
      }),
    );
    if (next) setSnapshot(next);
  };

  // ---- Concept Art Handlers ----
  const handleUploadArt = async (
    file: File,
    meta: { title: string; category: ArtCategory; tags: string[] },
  ) => {
    if (!bridge || !activeProjectId) return;
    const base64Data = await fileToBase64(file);
    const res = await runMutation(() =>
      bridge.callTool<{ art: ConceptArtItem; snapshot: StudioSnapshot }>('app_upload_art', {
        projectId: activeProjectId,
        title: meta.title,
        category: meta.category,
        tags: meta.tags,
        mimeType: file.type || 'image/png',
        base64Data,
      }),
    );
    if (res) {
      primeImage(res.art.id, `data:${file.type || 'image/png'};base64,${base64Data}`);
      setSnapshot(res.snapshot);
      showToast(`Imported "${res.art.title}"`);
    }
  };

  const handleUpdateArt = async (
    artId: string,
    patch: Partial<Pick<ConceptArtItem, 'title' | 'category' | 'tags' | 'description' | 'prompt'>>,
  ) => {
    if (!bridge || !activeProjectId) return;
    const res = await runMutation(() =>
      bridge.callTool<{ snapshot: StudioSnapshot }>('app_update_art', {
        projectId: activeProjectId,
        artId,
        ...patch,
      }),
    );
    if (res?.snapshot) setSnapshot(res.snapshot);
  };

  const handleDeleteArt = async (artId: string) => {
    if (!bridge || !activeProjectId) return;
    const next = await runMutation(() =>
      bridge.callTool<StudioSnapshot>('app_delete_art', {
        projectId: activeProjectId,
        artId,
      }),
    );
    if (next) setSnapshot(next);
  };

  const handleGenerateArtDirect = async (input: {
    title: string;
    category: ArtCategory;
    tags: string[];
    prompt: string;
    aspectRatio: '16:9' | '1:1' | '4:3' | '3:4';
  }): Promise<ConceptArtItem | null> => {
    if (!bridge || !activeProjectId) return null;
    const res = await runMutation(() =>
      bridge.callTool<{ art: ConceptArtItem; dataUrl: string; snapshot: StudioSnapshot }>(
        'app_generate_image',
        {
          projectId: activeProjectId,
          ...input,
        },
      ),
    );
    if (res) {
      primeImage(res.art.id, res.dataUrl);
      setSnapshot(res.snapshot);
      showToast(`Generated "${res.art.title}"`);
      return res.art;
    }
    return null;
  };

  if (!snapshot || !bridge) {
    return (
      <div className="studio-shell">
        <div className="empty-state" style={{ flex: 1 }}>
          <Layers size={28} strokeWidth={1.6} />
          <h3>Loading Game Studio</h3>
          <p>Connecting to your local project workspace...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="studio-shell">
      <TopBar
        projects={snapshot.projects}
        activeProject={activeProject}
        activeTab={activeTab}
        saveStatus={saveStatus}
        onSelectProject={(id) => void handleSelectProject(id)}
        onChangeTab={(tab) => {
          setActiveTab(tab);
          setFocusItemId(null);
        }}
        onOpenNewProject={() => setNewProjectOpen(true)}
        onOpenProjectSettings={() => setProjectSettingsOpen(true)}
        onOpenStudioSettings={() => setStudioSettingsOpen(true)}
        onExportBible={() => void handleExportBible()}
      />

      {!activeProject ? (
        <div className="empty-state" style={{ flex: 1 }}>
          <FolderPlus size={30} strokeWidth={1.6} />
          <h3>Start your first game project</h3>
          <p>
            Create a project workspace to organize storyboards, Markdown design documents, and concept art on disk.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setNewProjectOpen(true)}
          >
            <FolderPlus size={14} />
            <span>Create Game Project</span>
          </button>
        </div>
      ) : activeTab === 'storyboard' ? (
        <StoryboardView
          project={activeProject}
          settings={snapshot.settings}
          capabilities={bridge.capabilities}
          imageUrls={imageUrls}
          requestImages={requestImages}
          focusItemId={focusItemId}
          onCreateSequence={handleCreateSequence}
          onUpdateSequence={handleUpdateSequence}
          onDeleteSequence={handleDeleteSequence}
          onAddFrame={handleAddFrame}
          onUpdateFrame={handleUpdateFrame}
          onReorderFrames={handleReorderFrames}
          onDeleteFrame={handleDeleteFrame}
          onUploadFrameImage={handleUploadFrameImage}
          onGenerateFrameDirect={handleGenerateFrameDirect}
          onRequestAiViaAgent={handleRequestAiViaAgent}
        />
      ) : activeTab === 'gdd' ? (
        <GddView
          project={activeProject}
          capabilities={bridge.capabilities}
          imageUrls={imageUrls}
          requestImages={requestImages}
          focusItemId={focusItemId}
          onLoadDoc={handleLoadDoc}
          onCreateDoc={handleCreateDoc}
          onSaveDoc={handleSaveDoc}
          onDeleteDoc={handleDeleteDoc}
          onOpenFileInHost={async (filePath) => {
            const ok = await bridge.openFileInAuxPane(filePath);
            if (!ok) showToast(`File saved at ${filePath}`);
          }}
          onJumpToArt={(artId) => {
            setFocusItemId(artId);
            setActiveTab('art');
          }}
          onJumpToSequence={(seqId) => {
            setFocusItemId(seqId);
            setActiveTab('storyboard');
          }}
          onRequestAiViaAgent={handleRequestAiViaAgent}
        />
      ) : (
        <ConceptArtView
          project={activeProject}
          settings={snapshot.settings}
          capabilities={bridge.capabilities}
          imageUrls={imageUrls}
          requestImages={requestImages}
          focusItemId={focusItemId}
          onUploadArt={handleUploadArt}
          onUpdateArt={handleUpdateArt}
          onDeleteArt={handleDeleteArt}
          onAttachArtToFrame={async (seqId, frameId, artId) => {
            await handleUpdateFrame(seqId, frameId, { imageAssetId: artId });
            showToast('Artwork attached to storyboard frame');
          }}
          onGenerateArtDirect={handleGenerateArtDirect}
          onRequestAiViaAgent={handleRequestAiViaAgent}
        />
      )}

      {newProjectOpen && (
        <NewProjectDialog
          onClose={() => setNewProjectOpen(false)}
          onCreate={handleCreateProject}
        />
      )}

      {projectSettingsOpen && activeProject && (
        <ProjectSettingsDialog
          project={activeProject.meta}
          projectDir={activeProject.projectDir}
          canDelete={snapshot.projects.length > 0}
          onClose={() => setProjectSettingsOpen(false)}
          onSave={handleUpdateProject}
          onDelete={handleDeleteProject}
        />
      )}

      {studioSettingsOpen && (
        <StudioSettingsDialog
          settings={snapshot.settings}
          dataDir={snapshot.dataDir}
          onClose={() => setStudioSettingsOpen(false)}
          onSave={handleSaveStudioSettings}
        />
      )}

      {toast && (
        <div className={`toast-bar ${toast.kind === 'error' ? 'error' : ''}`} role="status">
          <span style={{ flex: 1 }}>{toast.message}</span>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => setToast(null)}
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
