import { describe, expect, it } from 'vitest';
import { buildWorkbenchPageRunResult, migrateWorkbenchPageRevisions, parseWorkbenchPageCommand } from '../src/api/workbench-pages.js';

const requestId = '321d92ec-8976-4147-893d-e6b860106213';
const pageId = 'b1a06f5c-9ab2-4c66-a822-e93c07aaf655';
const pageVersion = 'cf10276d-66df-482f-81bb-45441f54c9fb';
const snapshot = {
  entryFile: 'src/App.tsx',
  files: { 'src/App.tsx': 'export default function App() {}' },
  screens: [{ id: 'home', file: 'src/App.tsx', route: '/home' }],
  board: null,
  flow: null,
};
const commit = { operation: 'commit', requestId, pageId, pageVersion, label: '  Initial Build  ', baseRevisionId: null, snapshot };

describe('Workbench Page command contract', () => {
  it('normalizes names and labels and accepts an explicit empty revision fence', () => {
    expect(parseWorkbenchPageCommand(commit)).toMatchObject({ label: 'Initial Build', baseRevisionId: null });
    expect(parseWorkbenchPageCommand({ operation: 'create', requestId, indexVersion: pageVersion, name: '  Thanh toán  ' }))
      .toMatchObject({ name: 'Thanh toán' });
    expect(() => parseWorkbenchPageCommand({ ...commit, baseRevisionId: undefined })).toThrow('Page data is invalid.');
  });

  it.each([
    { ...snapshot, entryFile: 'missing.tsx' },
    { ...snapshot, files: { ...snapshot.files, '../outside.html': '' } },
    { ...snapshot, files: { ...snapshot.files, SRC: 'colliding parent' } },
    { ...snapshot, files: { ...snapshot.files, 'src/app.TSX': 'colliding file' } },
    { ...snapshot, screens: [snapshot.screens[0], snapshot.screens[0]] },
    { ...snapshot, screens: [{ ...snapshot.screens[0], route: '//other.example' }] },
    { ...snapshot, board: { nested: ['contains\0nul'] } },
    { ...snapshot, flow: { value: Infinity } },
  ])('rejects invalid snapshot data %#', (invalid) => {
    expect(() => parseWorkbenchPageCommand({ ...commit, snapshot: invalid })).toThrow('Page data is invalid.');
  });

  it('rejects duplicate active IDs in a reorder', () => {
    expect(() => parseWorkbenchPageCommand({ operation: 'reorder', requestId, indexVersion: pageVersion, pageIds: [pageId, pageId] }))
      .toThrow('Page data is invalid.');
  });

  it('preserves legacy revision IDs, and attaches the saved layout and flow to the head only', () => {
    const history = [
      { id: 3, label: 'Earlier', files: { 'index.html': '<h1>Earlier</h1>' } },
      { id: 7, label: 'Latest', files: snapshot.files, bookmarked: true },
    ];
    const board = { frames: ['home'] };
    const flow = { steps: ['home'] };
    expect(migrateWorkbenchPageRevisions(history, 'src/App.tsx', board, flow)).toEqual([
      { id: 3, label: 'Earlier', snapshot: {
        entryFile: 'index.html', files: history[0]!.files, screens: [{ id: 'index.html', file: 'index.html' }], board: null, flow: null,
      } },
      { id: 7, label: 'Latest', bookmarked: true, snapshot: {
        entryFile: 'src/App.tsx', files: snapshot.files, screens: [{ id: 'src/App.tsx', file: 'src/App.tsx' }], board, flow,
      } },
    ]);
    expect(() => migrateWorkbenchPageRevisions([history[0], history[0]], undefined, null, null)).toThrow('Page data is invalid.');
  });
});

describe('Workbench Page Build candidate', () => {
  const target = { projectId: 'atlas', pageId, baseRevisionId: null, turnId: requestId };

  it('requires a first Build to include an entry and valid Screen links in the User Flow', () => {
    expect(() => buildWorkbenchPageRunResult(target, null, snapshot.files)).toThrow('Page data is invalid.');
    const flow = {
      version: 1, spec: 'Checkout', removedBranches: [], branches: [],
      steps: [{ id: 'checkout', label: 'Checkout', hint: 'Checkout', position: { x: 0, y: 0 }, kind: 'screen',
        candidates: ['sibling-screen'], screenId: 'sibling-screen' }],
    };
    expect(() => buildWorkbenchPageRunResult(target, null, { ...snapshot.files, 'user-flow.json': JSON.stringify(flow) }))
      .toThrow('Page data is invalid.');
  });

  it('preserves the base revision, manual board and Flow when a later Build changes source', () => {
    const base = { ...snapshot, board: { frames: ['home'] }, flow: { steps: ['existing legacy step'] } };
    const result = buildWorkbenchPageRunResult({ ...target, baseRevisionId: 7 }, base, { 'styles.css': 'main { margin: 0; }' });
    expect(result?.snapshot).toEqual({ ...base, files: { ...base.files, 'styles.css': 'main { margin: 0; }' } });
    expect(base.files).toEqual(snapshot.files);
  });
});
