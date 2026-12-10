# Game Studio

Game Studio is a Google Antigravity MCP App plugin for planning games. It adds an interactive storyboard timeline, a Markdown game design document editor, and a tagged concept art gallery directly inside Antigravity. The UI and the Antigravity agent share one local MCP server, so you can edit boards visually and ask Antigravity to draft scenes, expand design docs, or generate artwork in the same workspace.

![Storyboards and Frame Inspector](docs/screenshots/storyboards.png)

## Features

- **Storyboards.** Organize multi-sequence 16:9 shot cards with drag-and-drop reordering, shot types, camera movement, timing durations, dialogue, audio cues, an animatic playback overlay, and a Frame Inspector for uploading images or generating shots with AI.
- **Design Docs.** Write Markdown Game Design Documents grouped by section, starting from templates for Vision, Core Loop, Mechanics, Characters, Level Beat Sheets, and Art and Audio. Switch between Write, Split, and Read modes, save automatically as you type, link concept art or storyboard sequences to any doc, and ask Antigravity to expand a section or convert it into a storyboard.
- **Concept Art.** Browse artwork by category and tags, search across titles and prompts, drop image files from Finder onto the gallery, assign artwork to any storyboard frame, and generate new pieces or variations with AI.
- **Plain-file local storage.** Every project saves as standard Markdown, JSON, and image files on disk. Click **Export** to compile all design docs, storyboard shot lists, and concept art references into `GAME_BIBLE_EXPORT.md`.

### Design docs split view

![Design Docs split editor and preview](docs/screenshots/design-docs.png)

### Concept art gallery and AI generator

![Concept Art gallery with inline AI generator and Artwork Details inspector](docs/screenshots/concept-art.png)

### Responsive side pane beside chat

<img src="docs/screenshots/side-pane.png" alt="Game Studio responsive side pane layout" width="380" />

## Prerequisites

- Google Antigravity App, CLI, or IDE.
- Node.js 22 or newer installed on your machine.

## Install the plugin

This repository includes pre-built bundles under `dist/`, so you do not need to run `npm install` or build the project to install it.

### Install with the Antigravity CLI

Run this command to install directly from GitHub:

```bash
agy plugin install https://github.com/yusufameri/game-studio-plugin
```

### Install manually with Git

Clone the repository into your Antigravity global plugins directory:

```bash
git clone https://github.com/yusufameri/game-studio-plugin.git ~/.gemini/config/plugins/game-studio
```

Antigravity discovers `~/.gemini/config/plugins/game-studio` automatically. No restart is required.

### Install from a local checkout for development

If you want to edit the TypeScript source and reinstall locally, run these commands from the repository root:

```bash
npm install
npm run build
npm run install:plugin
```

## Open Game Studio

After installation, open Game Studio in one of three ways:

1. **Full-page view.** Click **Game Studio** in Antigravity's left sidebar.
2. **Side pane beside chat.** Click the `+` button in the right side pane and select **Game Studio**.
3. **Chat prompt.** Ask Antigravity to open Game Studio, create a game project, draft a storyboard sequence, or generate concept art.

First launch creates a starter project named **Cinderwatch** so you can inspect all three views immediately.

## Generate concept art and storyboard frames with AI

- **In the side pane.** Click **Generate with Antigravity AI** inside the Frame Inspector or the Concept Art generator. Game Studio sends your brief and your project's global art direction to the active Antigravity chat, runs Antigravity's built-in image generator, imports the PNG into `concept-art/`, attaches it to the storyboard frame when applicable, and refreshes the panel. No API key is needed.
- **In the full-page sidebar view.** Open **Settings** in the top-right corner of Game Studio and add a Gemini API key to enable one-click direct generation when no chat conversation is open.

## Project storage format

Game Studio stores projects inside Antigravity's per-plugin data directory (`~/.gemini/antigravity/plugin_data/game-studio` on macOS by default):

```text
projects/<project-slug>/
├── project.json
├── GAME_BIBLE_EXPORT.md
├── gdd/
│   ├── index.json
│   └── <doc-id>.md
├── storyboards/
│   ├── index.json
│   └── <sequence-id>.json
└── concept-art/
    ├── catalog.json
    └── <image-files>
```

## Bundled plugin components

| Component | Path | Purpose |
| --- | --- | --- |
| Manifest | `plugin.json` | Declares plugin metadata, logo, and starter prompts. |
| MCP server config | `mcp_config.json` | Launches `scripts/game-studio-server` as `game-studio_studio` with `${PLUGIN_DATA}`. |
| Agent skill | `skills/game-studio/SKILL.md` | Teaches Antigravity how to drive the MCP tools and image-generation pipeline. |
| Plugin rule | `rules/AGENTS.md` | Keeps GDD, storyboard, and generated art synced through the MCP tools. |
| Bundled server and UI | `dist/server/index.mjs`, `dist/ui/index.html` | Self-contained Node ESM server and single-file MCP App HTML bundle. |

### Model-callable MCP tools

| Tool | Purpose |
| --- | --- |
| `open_studio` | Opens or refreshes the Game Studio UI in the side pane or sidebar. |
| `list_projects` | Lists saved game projects and the active project ID. |
| `create_project` | Creates a new game project directory with starter structure. |
| `get_gdd_doc` | Reads a Markdown GDD file and its metadata. |
| `save_gdd_doc` | Creates or updates a Markdown GDD file and linked visual IDs. |
| `upsert_storyboard_frame` | Creates a sequence or adds and updates storyboard frames. |
| `save_concept_art` | Imports a local image file into `concept-art/` and optionally binds it to a storyboard frame or GDD doc. |
| `export_game_bible` | Compiles all GDDs, storyboards, and concept art entries into `GAME_BIBLE_EXPORT.md`. |

## Develop and validate locally

Run typechecks, build the single-file UI and standalone server bundle, and execute the store and stdio MCP protocol tests:

```bash
npm run typecheck
npm run build
npm test
```

If you have the Antigravity CLI (`agy`) installed, validate the plugin manifest and components strictly before tagging a release:

```bash
agy plugin validate --strict .
```

## Publish to the Antigravity Marketplace

1. Confirm `plugin.json` includes `name`, `displayName`, `version`, `description`, `logo`, `suggestedPrompts`, and `author`.
2. Keep executable scripts under `scripts/` so Marketplace packaging preserves `0755` permissions.
3. Run `agy plugin validate --strict .` and resolve every error and warning.
4. Submit the public repository through the [Antigravity Marketplace partner intake form](https://forms.gle/2EX5RFYPoJe1UgxR9).

Refer to Google's [Build plugins documentation](https://antigravity.google/docs/build-plugins) for the full manifest schema and Marketplace review checklist.

## License

MIT. See [LICENSE](LICENSE).
