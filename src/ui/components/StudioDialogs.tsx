import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import type { GameProjectMeta, StudioSettingsPublic } from '../../shared/schemas.js';

interface NewProjectDialogProps {
  onClose: () => void;
  onCreate: (input: {
    title: string;
    genre: string;
    logline: string;
    engine: string;
    artDirection: string;
  }) => Promise<void>;
}

export function NewProjectDialog({ onClose, onCreate }: NewProjectDialogProps) {
  const [title, setTitle] = useState('');
  const [genre, setGenre] = useState('');
  const [logline, setLogline] = useState('');
  const [engine, setEngine] = useState('Godot 4');
  const [artDirection, setArtDirection] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      await onCreate({
        title: title.trim(),
        genre: genre.trim(),
        logline: logline.trim(),
        engine: engine.trim() || 'Undecided',
        artDirection: artDirection.trim(),
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="New game project">
      <form className="modal-panel" onSubmit={handleSubmit}>
        <div className="modal-header">
          <span style={{ fontWeight: 650, fontSize: '14px' }}>New Game Project</span>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label className="field-label" htmlFor="new-proj-title">
              Game Title
            </label>
            <input
              id="new-proj-title"
              className="input"
              placeholder="e.g. Iron Orchard"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label className="field-label" htmlFor="new-proj-genre">
                Genre
              </label>
              <input
                id="new-proj-genre"
                className="input"
                placeholder="e.g. Tactical Roguelike"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="new-proj-engine">
                Target Engine
              </label>
              <input
                id="new-proj-engine"
                className="input"
                placeholder="Godot 4, Unity, Unreal..."
                value={engine}
                onChange={(e) => setEngine(e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="new-proj-logline">
              Logline
            </label>
            <textarea
              id="new-proj-logline"
              className="textarea"
              placeholder="One-sentence pitch of the core fantasy and conflict."
              value={logline}
              onChange={(e) => setLogline(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="new-proj-art">
              Art Direction Prompt Guide
            </label>
            <textarea
              id="new-proj-art"
              className="textarea"
              placeholder="Appended to AI concept art and storyboard prompts so all visuals stay cohesive (e.g. hand-painted cel shading, warm ochre desert light, crisp ink silhouettes)."
              value={artDirection}
              onChange={(e) => setArtDirection(e.target.value)}
            />
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!title.trim() || busy}>
            {busy ? 'Creating...' : 'Create Project'}
          </button>
        </div>
      </form>
    </div>
  );
}

interface ProjectSettingsDialogProps {
  project: GameProjectMeta;
  projectDir: string;
  canDelete: boolean;
  onClose: () => void;
  onSave: (patch: Partial<GameProjectMeta>) => Promise<void>;
  onDelete: () => Promise<void>;
}

export function ProjectSettingsDialog({
  project,
  projectDir,
  canDelete,
  onClose,
  onSave,
  onDelete,
}: ProjectSettingsDialogProps) {
  const [title, setTitle] = useState(project.title);
  const [genre, setGenre] = useState(project.genre);
  const [engine, setEngine] = useState(project.engine);
  const [logline, setLogline] = useState(project.logline);
  const [artDirection, setArtDirection] = useState(project.artDirection);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({ title, genre, engine, logline, artDirection });
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Project settings">
      <form className="modal-panel" onSubmit={handleSubmit}>
        <div className="modal-header">
          <span style={{ fontWeight: 650, fontSize: '14px' }}>Project Settings</span>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label className="field-label" htmlFor="edit-proj-title">
              Game Title
            </label>
            <input
              id="edit-proj-title"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label className="field-label" htmlFor="edit-proj-genre">
                Genre
              </label>
              <input
                id="edit-proj-genre"
                className="input"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="edit-proj-engine">
                Engine
              </label>
              <input
                id="edit-proj-engine"
                className="input"
                value={engine}
                onChange={(e) => setEngine(e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="edit-proj-logline">
              Logline
            </label>
            <textarea
              id="edit-proj-logline"
              className="textarea"
              value={logline}
              onChange={(e) => setLogline(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="edit-proj-art">
              Global Art Direction
            </label>
            <textarea
              id="edit-proj-art"
              className="textarea"
              value={artDirection}
              onChange={(e) => setArtDirection(e.target.value)}
            />
          </div>
          <div className="ai-note">
            Project files on disk: <code>{projectDir}</code>
          </div>
        </div>
        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <div>
            {canDelete &&
              (confirmDelete ? (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={async () => {
                    await onDelete();
                    onClose();
                  }}
                >
                  Confirm Delete Project
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={13} />
                  <span>Delete</span>
                </button>
              ))}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Save Changes
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

interface StudioSettingsDialogProps {
  settings: StudioSettingsPublic;
  dataDir: string;
  onClose: () => void;
  onSave: (input: { geminiApiKey?: string | null; imageModel?: string }) => Promise<void>;
}

export function StudioSettingsDialog({
  settings,
  dataDir,
  onClose,
  onSave,
}: StudioSettingsDialogProps) {
  const [apiKey, setApiKey] = useState('');
  const [imageModel, setImageModel] = useState(settings.imageModel || 'gemini-2.5-flash-image');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        ...(apiKey.trim() ? { geminiApiKey: apiKey.trim() } : {}),
        imageModel: imageModel.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Studio settings">
      <form className="modal-panel" onSubmit={handleSubmit}>
        <div className="modal-header">
          <span style={{ fontWeight: 650, fontSize: '14px' }}>Studio Settings</span>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">
          <div className="ai-note">
            <strong>Built-in Antigravity AI:</strong> When Game Studio is open in the Side Pane, AI generation uses Antigravity directly with no API key required.
            <br />
            <br />
            <strong>Optional Direct Gemini Key:</strong> Add a key below if you also want one-click image generation from the full-page sidebar view without an active chat.
          </div>

          <div className="field">
            <label className="field-label" htmlFor="studio-api-key">
              Gemini API Key ({settings.geminiApiKeySet ? 'Configured' : 'Not set'})
            </label>
            <input
              id="studio-api-key"
              type="password"
              className="input"
              placeholder={settings.geminiApiKeySet ? 'Enter a new key to replace existing' : 'AIza...'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="studio-model">
              Direct Image Model
            </label>
            <select
              id="studio-model"
              className="select"
              value={imageModel}
              onChange={(e) => setImageModel(e.target.value)}
            >
              <option value="gemini-2.5-flash-image">gemini-2.5-flash-image (Fast)</option>
              <option value="gemini-3.1-flash-image-preview">gemini-3.1-flash-image-preview</option>
              <option value="imagen-3.0-generate-002">imagen-3.0-generate-002</option>
            </select>
          </div>

          <div className="field">
            <span className="field-label">Local Storage Directory</span>
            <code style={{ fontSize: '11.5px', color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
              {dataDir}
            </code>
          </div>
        </div>
        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <div>
            {settings.geminiApiKeySet && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={async () => {
                  await onSave({ geminiApiKey: null });
                  onClose();
                }}
              >
                Remove Key
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Close
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
