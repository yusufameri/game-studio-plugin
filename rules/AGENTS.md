When the user works on a game project in Game Studio, persist all changes through the `game-studio` MCP tools (`save_gdd_doc`, `upsert_storyboard_frame`, `save_concept_art`) so files stay synchronized on disk.

When generating concept art or storyboard frames for Game Studio, delegate image creation to the `image-generator` subagent, import the returned file path via `save_concept_art` (attaching `attachToSequenceId` and `attachToFrameId` for storyboard shots), and call `open_studio` afterward to refresh the open Game Studio view.
