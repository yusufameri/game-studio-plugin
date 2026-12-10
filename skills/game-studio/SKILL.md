---
name: game-studio
description: Plan games using the Game Studio MCP App plugin — manage projects, write and refine Markdown Game Design Documents (GDDs), build storyboard sequences and frames, and generate or organize concept art with AI.
---

# Game Studio Workflow

Use the `game-studio` MCP server tools whenever the user wants to open their game design workspace, write or critique GDD sections, build storyboards, or generate concept art and storyboard frames.

## Core Tools

- `open_studio`: Opens or refreshes the interactive Game Studio UI in the side pane. Pass `projectId`, `tab` (`"storyboard"`, `"gdd"`, or `"art"`), and optional `focusItemId` to navigate directly to updated content.
- `list_projects` / `create_project`: Inspect or create game projects.
- `get_gdd_doc` / `save_gdd_doc`: Read and write Markdown design documents stored under `<projectDir>/gdd/`.
- `upsert_storyboard_frame`: Create storyboard sequences and add or update ordered frames (shot type, camera move, duration, action, dialogue, audio cue, image prompt).
- `save_concept_art`: Import an image file on disk into the project `concept-art/` folder and catalog. Pass `attachToSequenceId` and `attachToFrameId` to bind the artwork directly to a storyboard frame, or `linkToGddDocId` to link it to a GDD document.
- `export_game_bible`: Compile all GDD docs, storyboard shot lists, and concept art references into `GAME_BIBLE_EXPORT.md`.

## Generating Concept Art or Storyboard Frames with AI

When the user asks to generate concept art or a storyboard frame (either in chat or from a button inside the Game Studio UI):

1. Check the active project and its `artDirection` using `list_projects` or `open_studio` if not already known.
2. Invoke Antigravity's `image-generator` subagent with a clear visual brief that combines the requested scene/subject, the shot framing (for storyboards), the aspect ratio (`16:9` for storyboard frames unless specified otherwise), and the project's `artDirection`.
3. Once `image-generator` returns the saved image file path on disk, call `save_concept_art` with that exact `sourcePath`, appropriate `title`, `category`, `tags`, and `prompt`. Include `attachToSequenceId` and `attachToFrameId` when creating artwork for a storyboard frame.
4. Call `open_studio` targeting the updated tab (`"storyboard"` or `"art"`) and `focusItemId` so the visual UI immediately shows the new artwork.

## Writing or Expanding GDD Documents

1. Call `get_gdd_doc` to inspect existing content before rewriting.
2. Keep GDD sections concrete: specify player inputs, rules, tuning numbers, edge cases, and vertical slice guardrails instead of vague filler.
3. Save changes with `save_gdd_doc` and refresh the panel with `open_studio(tab="gdd", focusItemId=docId)`.
