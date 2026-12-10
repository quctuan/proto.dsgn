// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createWorkbenchPageNavigation,
  readWorkbenchPageLocation,
  workbenchPageNavigationUrl,
  type WorkbenchNavigationDraft,
  type WorkbenchDraftDecision,
  type WorkbenchPageLocation,
} from '../../app/_workbench/workbench-page-navigation';

const originalUrl = '/?project=example&keep=1&view=flow#note';
const routerState = { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: [] }, shell: 'cloud' };
const pageA: WorkbenchPageLocation = { pageId: 'page-a', revisionId: null, tab: 'User Flow' };
const pageB: WorkbenchPageLocation = { pageId: 'page-b', revisionId: 3, tab: 'Screens' };
const pageC: WorkbenchPageLocation = { pageId: 'page-c', revisionId: 7, tab: 'Code' };
let navigation: ReturnType<typeof createWorkbenchPageNavigation> | undefined;

function mount(
  href = originalUrl,
  initialTab: WorkbenchPageLocation['tab'] = 'Preview',
  projectId: string | null = 'example',
) {
  window.history.replaceState(routerState, '', href);
  return attach(initialTab, projectId);
}

function attach(initialTab: WorkbenchPageLocation['tab'] = 'Preview', projectId: string | null = 'example') {
  const onCommit = vi.fn<Parameters<typeof createWorkbenchPageNavigation>[1]['onCommit']>();
  const requestDraftDecision = vi.fn<() => WorkbenchDraftDecision | Promise<WorkbenchDraftDecision>>();
  const drafts: WorkbenchNavigationDraft[] = [];
  navigation = createWorkbenchPageNavigation(window, {
    projectId,
    initialTab,
    onCommit,
    requestDraftDecision,
    getDrafts: () => drafts,
  });
  return { nav: navigation, onCommit, drafts, requestDraftDecision };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function expectAddress(target: WorkbenchPageLocation) {
  expect(readWorkbenchPageLocation(new URL(window.location.href), 'Preview')).toEqual(target);
}

afterEach(() => {
  navigation?.dispose();
  navigation = undefined;
});

describe('Workbench Page navigation', () => {
  it('reads old links and builds stable Page, revision and view addresses', () => {
    const url = new URL('https://example.test/workbench?project=example&keep=1&view=flow&revision=4#note');
    expect(readWorkbenchPageLocation(url, 'Preview')).toEqual({ ...pageA, pageId: null, revisionId: 4 });
    const next = workbenchPageNavigationUrl(url, pageB);
    expect(next.pathname).toBe('/workbench');
    expect(next.hash).toBe('#note');
    expect(next.searchParams.get('project')).toBe('example');
    expect(next.searchParams.get('keep')).toBe('1');
    expect(readWorkbenchPageLocation(next, 'Preview')).toEqual(pageB);
    expect(readWorkbenchPageLocation(workbenchPageNavigationUrl(next, pageA), 'Preview')).toEqual(pageA);
    expect(readWorkbenchPageLocation(new URL('/?revision=1e3', url), 'Code')).toEqual({
      pageId: null, revisionId: null, tab: 'Code',
    });
    const files = new URL('/?view=files&keep=1', url);
    expect(workbenchPageNavigationUrl(files, pageB).href).toBe(files.href);
  });

  it('hydrates a deep link and forwards unresolved Page IDs to the shell', async () => {
    const href = '/?project=example&page=archived-or-unknown&revision=12&view=code#note';
    const { nav, onCommit, requestDraftDecision } = mount(href, 'Screens');
    expect(onCommit).toHaveBeenCalledExactlyOnceWith({
      pageId: 'archived-or-unknown', revisionId: 12, tab: 'Code',
    }, expect.objectContaining({ source: 'initial' }));
    expect(window.location.href.endsWith(href)).toBe(true);
    expect(window.history.state).toMatchObject(routerState);
    expect(requestDraftDecision).not.toHaveBeenCalled();
    expect(await nav.navigate({ ...pageC, pageId: null, revisionId: null })).toBeInstanceOf(AbortSignal);
  });

  it('pushes Page switches, replaces tab changes and plays back both stored destinations', async () => {
    const { nav, onCommit } = mount('/?keep=1#note', 'Preview', null);
    const length = window.history.length;
    await nav.navigate(pageA);
    await nav.navigate({ ...pageA, tab: 'Code' }, 'replace');
    await nav.navigate(pageB);
    expect(window.history.length).toBe(length + 2);
    expect(window.history.state).toMatchObject(routerState);

    window.history.back();
    await vi.waitFor(() => expect(onCommit).toHaveBeenLastCalledWith(
      { ...pageA, tab: 'Code' }, expect.objectContaining({ source: 'history' }),
    ));
    window.history.forward();
    await vi.waitFor(() => expect(onCommit).toHaveBeenLastCalledWith(pageB, expect.objectContaining({ source: 'history' })));
    expectAddress(pageB);
    expect(window.location.hash).toBe('#note');
    expect(new URL(window.location.href).searchParams.get('keep')).toBe('1');
  });

  it('waits for save and applies only the latest requested destination', async () => {
    const { nav, onCommit, drafts, requestDraftDecision } = mount();
    const initialSignal = onCommit.mock.calls[0]![1].signal;
    const saved = deferred<boolean>();
    const save = vi.fn(() => saved.promise);
    const discard = vi.fn(() => false);
    drafts.push({ dirty: true, save, discard });
    requestDraftDecision.mockReturnValue('save');
    const pushB = nav.navigate(pageB);
    const pushC = nav.navigate(pageC);
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(window.location.href.endsWith(originalUrl)).toBe(true);
    expect(onCommit).toHaveBeenCalledOnce();
    saved.resolve(true);

    expect(await pushB).toBeNull();
    expect(await pushC).toBeInstanceOf(AbortSignal);
    expectAddress(pageC);
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect(initialSignal.aborted).toBe(true);
    expect(requestDraftDecision).toHaveBeenCalledOnce();
    expect(discard).not.toHaveBeenCalled();
  });

  it('keeps the displayed target on false or rejected draft writes and allows a discard retry', async () => {
    const { nav, onCommit, drafts, requestDraftDecision } = mount();
    const save = vi.fn(() => Promise.resolve(false));
    const discard = vi.fn(() => true);
    drafts.push({ dirty: true, save, discard });
    const length = window.history.length;

    requestDraftDecision.mockReturnValue('save');
    expect(await nav.navigate(pageB)).toBeNull();
    save.mockRejectedValueOnce(new Error('Version conflict'));
    expect(await nav.navigate(pageB)).toBeNull();
    expect(window.history.length).toBe(length);
    expect(window.location.href.endsWith(originalUrl)).toBe(true);
    expect(onCommit).toHaveBeenCalledOnce();

    requestDraftDecision.mockReturnValue('discard');
    expect(await nav.navigate(pageB)).toBeInstanceOf(AbortSignal);
    expect(discard).toHaveBeenCalledOnce();
    expectAddress(pageB);
  });

  it('guards same-address actions that can change the selected screen', async () => {
    const { nav, onCommit, drafts, requestDraftDecision } = mount();
    await nav.navigate(pageA);
    const length = window.history.length;
    const discard = vi.fn(() => false);
    drafts.push({ dirty: true, save: () => true, discard });
    requestDraftDecision.mockReturnValue('discard');
    expect(await nav.navigate(pageA)).toBeNull();
    expect(onCommit).toHaveBeenCalledTimes(2);
    discard.mockReturnValue(true);
    expect(await nav.navigate(pageA)).toBeInstanceOf(AbortSignal);
    expect(onCommit).toHaveBeenCalledTimes(3);
    expect(window.history.length).toBe(length);
  });

  it('restores canceled Back and failed Forward without changing the history stack', async () => {
    const { nav, onCommit, drafts, requestDraftDecision } = mount();
    await nav.navigate(pageA);
    await nav.navigate(pageB);
    const length = window.history.length;
    const discard = vi.fn(() => true);
    const save = vi.fn(async () => false);
    drafts.push({ dirty: true, save, discard });
    requestDraftDecision.mockReturnValueOnce('cancel').mockReturnValueOnce('discard').mockReturnValue('save');

    window.history.back();
    await vi.waitFor(() => {
      expect(requestDraftDecision).toHaveBeenCalledOnce();
      expectAddress(pageB);
    });
    expect(onCommit).toHaveBeenCalledTimes(3);
    window.history.back();
    await vi.waitFor(() => expect(onCommit).toHaveBeenLastCalledWith(pageA, expect.objectContaining({ source: 'history' })));
    expect(discard).toHaveBeenCalledOnce();

    window.history.forward();
    await vi.waitFor(() => {
      expect(save).toHaveBeenCalledOnce();
      expectAddress(pageA);
    });
    expect(onCommit).toHaveBeenCalledTimes(4);
    drafts.length = 0;
    window.history.forward();
    await vi.waitFor(() => expect(onCommit).toHaveBeenLastCalledWith(pageB, expect.objectContaining({ source: 'history' })));
    expect(window.history.length).toBe(length);
  });

  it('keeps Page history across a reload and branches from the approved entry after a pending Back', async () => {
    const { nav } = mount();
    await nav.navigate(pageA);
    await nav.navigate(pageB);
    nav.dispose();

    const { nav: reloaded, onCommit, drafts, requestDraftDecision } = attach();
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(pageB, expect.objectContaining({ source: 'initial' }));
    const decision = deferred<WorkbenchDraftDecision>();
    drafts.push({ dirty: true, save: () => true, discard: () => true });
    requestDraftDecision.mockReturnValue(decision.promise);
    window.history.back();
    await vi.waitFor(() => expect(requestDraftDecision).toHaveBeenCalledOnce());
    expectAddress(pageA);

    const pending = reloaded.navigate(pageC);
    decision.resolve('save');
    expect(await pending).toBeInstanceOf(AbortSignal);
    expectAddress(pageC);
    expect(onCommit).toHaveBeenCalledTimes(2);
    drafts.length = 0;
    window.history.back();
    await vi.waitFor(() => expect(onCommit).toHaveBeenLastCalledWith(pageB, expect.objectContaining({ source: 'history' })));
  });

  it('aborts a pending navigation when Cloud routes to another Project or Files', async () => {
    const { nav, onCommit, drafts, requestDraftDecision } = mount();
    const decision = deferred<WorkbenchDraftDecision>();
    const save = vi.fn(() => true);
    drafts.push({ dirty: true, save, discard: () => true });
    requestDraftDecision.mockReturnValue(decision.promise);
    const pending = nav.navigate(pageB);
    await vi.waitFor(() => expect(requestDraftDecision).toHaveBeenCalledOnce());

    window.history.pushState(routerState, '', '/?project=other');
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.history.pushState(routerState, '', '/?view=files');
    window.dispatchEvent(new PopStateEvent('popstate'));
    decision.resolve('save');
    expect(await pending).toBeNull();
    expect(onCommit).toHaveBeenCalledOnce();
    expect(onCommit.mock.calls[0]![1].signal.aborted).toBe(true);
    expect(save).not.toHaveBeenCalled();
    expect(await nav.navigate(pageC)).toBeNull();
    expect(window.location.search).toBe('?view=files');
    expect(window.history.state).toEqual(routerState);
  });
});
