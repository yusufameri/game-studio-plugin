import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { GameStudioStore } from './store.js';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'game-studio-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

// Valid 1x1 transparent PNG
const ONE_PX_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

describe('GameStudioStore', () => {
  it('seeds a starter project and manages plain-file GDDs, storyboards, and concept art', async () => {
    const dataDir = await makeTempDir();
    const store = new GameStudioStore(dataDir);
    await store.init();

    const snap = await store.getSnapshot();
    expect(snap.projects.length).toBe(1);
    expect(snap.activeProject?.meta.title).toBe('Cinderwatch');
    expect(snap.activeProject?.gddDocs.length).toBeGreaterThanOrEqual(3);
    expect(snap.activeProject?.storyboards[0]?.frames.length).toBe(3);

    // Create a brand new project and verify Markdown & JSON files exist on disk
    const created = await store.createProject({
      title: 'Starfall Echo',
      genre: 'Tactical RPG',
      artDirection: 'Crisp isometric pixel-art diorama with warm brass lighting',
    });
    expect(created.meta.id).toBe('starfall-echo');

    const doc = await store.createGddDoc(created.meta.id, {
      title: 'Turn Order System',
      section: 'mechanics',
      content: '# Turn Order System\n\nUnits act in initiative order.',
    });
    const rawMd = await fs.readFile(doc.filePath, 'utf8');
    expect(rawMd).toContain('Units act in initiative order.');

    // Import an image file and attach to a storyboard frame
    const sourceImg = path.join(dataDir, 'generated-shot.png');
    await fs.writeFile(sourceImg, ONE_PX_PNG);
    const art = await store.addConceptArtFromFile(created.meta.id, {
      sourcePath: sourceImg,
      title: 'Citadel Approach',
      category: 'environment',
      tags: ['act-1', 'citadel'],
    });

    const seq = created.storyboards[0]!;
    const frame2 = await store.addStoryboardFrame(created.meta.id, seq.id, {
      title: 'Gatehouse Reveal',
      shotType: 'wide',
      imageAssetId: art.id,
      durationSec: 5,
    });

    // Reorder frames so the new frame is first
    const reordered = await store.reorderStoryboardFrames(created.meta.id, seq.id, [
      frame2.frame.id,
      seq.frames[0]!.id,
    ]);
    expect(reordered.frames[0]?.id).toBe(frame2.frame.id);

    // Read image back as data URL
    const imgData = await store.getImageDataUrl(created.meta.id, art.id);
    expect(imgData.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(imgData.byteSize).toBe(ONE_PX_PNG.byteLength);

    // Export full Game Bible Markdown
    const exported = await store.exportProjectBundle(created.meta.id);
    const bibleText = await fs.readFile(exported.exportPath, 'utf8');
    expect(bibleText).toContain('# Starfall Echo');
    expect(bibleText).toContain('Turn Order System');
    expect(bibleText).toContain('Gatehouse Reveal');
    expect(bibleText).toContain('Citadel Approach');

    // Deleting art clears storyboard frame image reference
    await store.deleteConceptArt(created.meta.id, art.id);
    const refreshed = await store.getProjectDetail(created.meta.id);
    const refreshedFrame = refreshed.storyboards[0]?.frames.find((f) => f.id === frame2.frame.id);
    expect(refreshedFrame?.imageAssetId).toBeNull();
  });
});

describe('MCP Server Stdio Protocol (bundled artifact)', () => {
  it('serves ui:// resource, declares aux_pane and global entrypoints, and handles tool calls', async () => {
    const dataDir = await makeTempDir();
    const serverBundle = path.resolve(process.cwd(), 'dist/server/index.mjs');

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverBundle, `--data_dir=${dataDir}`],
      stderr: 'pipe',
    });

    const client = new Client({ name: 'test-host', version: '1.0.0' });
    await client.connect(transport);

    try {
      const toolsResp = await client.listTools();
      const openStudio = toolsResp.tools.find((t) => t.name === 'open_studio');
      expect(openStudio).toBeDefined();

      const openMeta = openStudio?._meta as Record<string, unknown> | undefined;
      expect((openMeta?.ui as Record<string, unknown> | undefined)?.resourceUri).toBe(
        'ui://game-studio/app.html',
      );
      const agyUi = openMeta?.['com.google.antigravity/ui'] as
        | { entrypoints?: Array<{ type: string; title: string }> }
        | undefined;
      expect(agyUi?.entrypoints).toEqual([
        { type: 'aux_pane', title: 'Game Studio' },
        { type: 'global', title: 'Game Studio' },
      ]);

      const appGetImage = toolsResp.tools.find((t) => t.name === 'app_get_image');
      expect(
        ((appGetImage?._meta as Record<string, unknown> | undefined)?.ui as { visibility?: string[] } | undefined)
          ?.visibility,
      ).toEqual(['app']);

      // Read UI resource and check MIME type + size cap (< 10 MiB)
      const resourceResp = await client.readResource({ uri: 'ui://game-studio/app.html' });
      const content = resourceResp.contents[0];
      expect(content?.mimeType).toBe('text/html;profile=mcp-app');
      const htmlText = 'text' in content! ? content.text : '';
      expect(htmlText.length).toBeGreaterThan(10_000);
      expect(htmlText.length).toBeLessThan(10 * 1024 * 1024);
      expect(htmlText).toContain('<div id="root"></div>');

      // Entrypoint launch calls open_studio with empty {}
      const openResult = await client.callTool({ name: 'open_studio', arguments: {} });
      expect(openResult.isError).toBeFalsy();
      const serializedSize = JSON.stringify(openResult).length;
      expect(serializedSize).toBeLessThan(1024 * 1024);

      const structured = openResult.structuredContent as {
        activeProject: { meta: { id: string }; storyboards: Array<{ id: string; frames: Array<{ id: string }> }> };
      };
      expect(structured.activeProject.meta.id).toBe('cinderwatch');

      // Import a generated image via save_concept_art and attach to frame
      const samplePng = path.join(dataDir, 'ai-frame.png');
      await fs.writeFile(samplePng, ONE_PX_PNG);
      const seqId = structured.activeProject.storyboards[0]!.id;
      const frameId = structured.activeProject.storyboards[0]!.frames[1]!.id;

      const artResult = await client.callTool({
        name: 'save_concept_art',
        arguments: {
          projectId: 'cinderwatch',
          sourcePath: samplePng,
          title: 'Hand Lantern Ignition',
          category: 'storyboard-frame',
          tags: ['lantern', 'act-1'],
          attachToSequenceId: seqId,
          attachToFrameId: frameId,
        },
      });
      expect(artResult.isError).toBeFalsy();
      const savedArt = (artResult.structuredContent as { art: { id: string } }).art;

      const imgRes = await client.callTool({
        name: 'app_get_image',
        arguments: { projectId: 'cinderwatch', artId: savedArt.id },
      });
      const imgPayload = imgRes.structuredContent as { dataUrl: string };
      expect(imgPayload.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    } finally {
      await client.close();
    }
  });
});
