import {
  BookOpen,
  Clapperboard,
  Download,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  Settings,
  SlidersHorizontal,
} from 'lucide-react';
import type { GameProjectMeta, ProjectDetail, StudioTab } from '../../shared/schemas.js';

interface TopBarProps {
  projects: GameProjectMeta[];
  activeProject: ProjectDetail | null;
  activeTab: StudioTab;
  saveStatus: 'idle' | 'saving' | 'saved';
  onSelectProject: (projectId: string) => void;
  onChangeTab: (tab: StudioTab) => void;
  onOpenNewProject: () => void;
  onOpenProjectSettings: () => void;
  onOpenStudioSettings: () => void;
  onExportBible: () => void;
}

export function TopBar({
  projects,
  activeProject,
  activeTab,
  saveStatus,
  onSelectProject,
  onChangeTab,
  onOpenNewProject,
  onOpenProjectSettings,
  onOpenStudioSettings,
  onExportBible,
}: TopBarProps) {
  const totalFrames =
    activeProject?.storyboards.reduce((sum, seq) => sum + seq.frames.length, 0) ?? 0;
  const gddCount = activeProject?.gddDocs.length ?? 0;
  const artCount = activeProject?.conceptArt.length ?? 0;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <span className="brand-mark" aria-hidden="true">
          <Layers size={14} strokeWidth={2.2} />
        </span>
        <div className="project-select-wrap">
          <select
            className="project-select"
            aria-label="Active game project"
            value={activeProject?.meta.id ?? ''}
            onChange={(e) => {
              if (e.target.value) onSelectProject(e.target.value);
            }}
          >
            {projects.length === 0 ? (
              <option value="">No projects</option>
            ) : (
              projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            title="Project details and art direction"
            onClick={onOpenProjectSettings}
            disabled={!activeProject}
          >
            <SlidersHorizontal size={14} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            title="New game project"
            onClick={onOpenNewProject}
          >
            <FolderPlus size={14} />
          </button>
        </div>
      </div>

      <nav className="tab-group" aria-label="Workspace sections">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'storyboard' ? 'active' : ''}`}
          onClick={() => onChangeTab('storyboard')}
        >
          <Clapperboard size={14} />
          <span>Storyboards</span>
          <span className="tab-count">{totalFrames}</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'gdd' ? 'active' : ''}`}
          onClick={() => onChangeTab('gdd')}
        >
          <BookOpen size={14} />
          <span>Design Docs</span>
          <span className="tab-count">{gddCount}</span>
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'art' ? 'active' : ''}`}
          onClick={() => onChangeTab('art')}
        >
          <ImageIcon size={14} />
          <span>Concept Art</span>
          <span className="tab-count">{artCount}</span>
        </button>
      </nav>

      <div className="topbar-right">
        {saveStatus !== 'idle' && (
          <span className={`save-indicator ${saveStatus === 'saving' ? 'saving' : ''}`}>
            {saveStatus === 'saving' ? 'Saving...' : 'Saved'}
          </span>
        )}
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onExportBible}
          disabled={!activeProject}
          title="Export GDD, storyboards, and art index to Markdown"
        >
          <Download size={13} />
          <span>Export</span>
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={onOpenStudioSettings}
          title="Studio settings and AI image configuration"
        >
          <Settings size={14} />
        </button>
      </div>
    </header>
  );
}
