import { describe, expect, it } from 'vitest';
import { absorbArgsHavePageExtract, foldObservedPageIntoAbsorbArgs } from './absorb-page-extract';
import { getActiveGraph, handleKnowledgeExtractionTool } from './knowledge-extraction-tools';

const OBSERVE = {
  operation: 'observe',
  session: { url: 'https://docs.holoscript.example/observe' },
  markdown: '# Observe Fixture\n\nfixture body text for absorb fold\n\n# Heading One',
  dom: {
    url: 'https://docs.holoscript.example/observe',
    title: 'Observe Fixture',
    bodyText: 'fixture body text for absorb fold',
    elementCount: 4,
  },
};

describe('foldObservedPageIntoAbsorbArgs', () => {
  it('detects observe extract on the existing holo_absorb_repo args', () => {
    expect(absorbArgsHavePageExtract({ observe: OBSERVE })).toBe(true);
    expect(absorbArgsHavePageExtract({ rootDir: '/repo' })).toBe(false);
  });

  it('folds observe into the existing sourceFiles absorb path', async () => {
    const folded = await foldObservedPageIntoAbsorbArgs({
      observe: OBSERVE,
      outputFormat: 'stats',
    });

    expect(folded.ok).toBe(true);
    if (!folded.ok) return;
    expect(folded.args.outputFormat).toBe('stats');
    expect(folded.args.sourceFiles).toEqual([
      expect.objectContaining({ path: 'observed-page.holo' }),
      expect.objectContaining({
        path: 'observed-page.md',
        content: expect.stringContaining('fixture body text for absorb fold'),
      }),
    ]);
    expect(folded.pageExtract).toMatchObject({
      kind: 'HoloAbsorbPageExtract',
      url: 'https://docs.holoscript.example/observe',
      title: 'Observe Fixture',
      source: 'observe',
      formatId: 'markdown',
      sourceFiles: ['observed-page.holo', 'observed-page.md'],
      holoPartial: false,
    });
  });

  it('hands the page to the knowledge tool, which it does not load', async () => {
    await foldObservedPageIntoAbsorbArgs({
      markdown: '# Fire Drill\n\nWalk out.',
      title: 'Safety',
    });
    expect(getActiveGraph()?.findSymbolsByName('Fire_Drill')).toHaveLength(1);
    const { content } = await handleKnowledgeExtractionTool('absorb_extract_knowledge', {});
    expect(JSON.parse(content[0].text)).toMatchObject({ success: true });
  });

  it('says when a scene on the page could be read only in part', async () => {
    const folded = await foldObservedPageIntoAbsorbArgs({
      markdown: 'composition "Shop" { object {',
    });
    expect(folded).toMatchObject({ ok: true, pageExtract: { holoPartial: true } });
  });

  it('rejects mixing a page extract with a repo root', async () => {
    const folded = await foldObservedPageIntoAbsorbArgs({
      observe: OBSERVE,
      rootDir: '/repo',
    });
    expect(folded).toMatchObject({
      ok: false,
      error: 'page_extract_exclusive',
    });
  });
});
