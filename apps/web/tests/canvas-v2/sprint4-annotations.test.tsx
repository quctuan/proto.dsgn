// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANNOTATION_FREEZE_STYLE_ID,
  AnnotationCanvasOverlay,
  AnnotationsPanel,
  buildCssSelector,
  describeElementSmart,
  extractElementAnnotationTarget,
  formatAnnotationBatchMarkdown,
  formatAnnotationMarkdown,
  lineRangeFromOid,
  setDocumentAnimationFreeze,
  toAgentAnnotationPayload,
  type AnnotationsPanelProps,
  type UIAnnotation,
} from '../../src/annotations';
import { VisualEditPanel } from '../../src/components/VisualEditPanel';
import type { ManualEditTarget } from '../../src/edit-mode/types';

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeSampleAnnotation(overrides: Partial<UIAnnotation> = {}): UIAnnotation {
  return {
    id: 'ann-1',
    status: 'open',
    mode: 'element',
    note: 'Make CTA pill-shaped with stronger contrast',
    target: {
      oid: 'src/App.tsx:48:112',
      filePath: 'src/App.tsx',
      lineRange: [4, 6],
      componentName: 'Button',
      cssSelector: 'main > section > button.px-4',
      tailwindClasses: ['px-4', 'py-2', 'bg-blue-600', 'text-white'],
      computedStyles: {
        fontSize: '14px',
        color: 'rgb(255, 255, 255)',
        backgroundColor: 'rgb(37, 99, 235)',
        padding: '8px 16px',
        margin: '0px',
        display: 'inline-flex',
      },
      boundingBox: { x: 120, y: 240, width: 140, height: 42 },
      viewport: { width: 1280, height: 800, route: '/overview' },
    },
    pin: { x: 0.2, y: 0.35 },
    createdAt: 1730000000000,
    ...overrides,
  };
}

describe('Sprint 4 — UI Annotation Schema & Markdown Handoff', () => {
  it('formats a single UIAnnotation into structured Agentation Markdown', () => {
    const ann = makeSampleAnnotation();
    const md = formatAnnotationMarkdown(ann);

    expect(md).toContain('### UI Annotation #1 [open] (element)');
    expect(md).toContain('`src/App.tsx`');
    expect(md).toContain('4');
    expect(md).toContain('`src/App.tsx:48:112`');
    expect(md).toContain('<Button>');
    expect(md).toContain('px-4 py-2 bg-blue-600 text-white');
    expect(md).toContain('`1280×800` (`/overview`)');
    expect(md).toContain('Make CTA pill-shaped with stronger contrast');
  });

  it('formats area and text-highlight batch annotations with summary table and instructions', () => {
    const areaAnn = makeSampleAnnotation({
      id: 'ann-area',
      mode: 'area',
      note: 'Increase vertical rhythm inside hero cluster',
      target: {
        ...makeSampleAnnotation().target,
        oid: undefined,
        lineRange: undefined,
        componentName: undefined,
        cssSelector: 'area(40,60,320,180)',
        tailwindClasses: [],
      },
    });
    const textAnn = makeSampleAnnotation({
      id: 'ann-text',
      mode: 'text',
      note: 'Shorten headline copy to 5 words',
      target: {
        ...makeSampleAnnotation().target,
        selectedText: 'Build production interfaces at the speed of thought',
      },
    });

    const batch = formatAnnotationBatchMarkdown([areaAnn, textAnn]);
    expect(batch).toContain('## UI Annotation Batch (2 items)');
    expect(batch).toContain('(area)');
    expect(batch).toContain('(text)');
    expect(batch).toContain('Build production interfaces at the speed of thought');
    expect(batch).toContain('Increase vertical rhythm inside hero cluster');

    const payload = toAgentAnnotationPayload(textAnn);
    expect(payload.id).toBe('ann-text');
    expect(payload.target.selectedText).toBe('Build production interfaces at the speed of thought');
  });
});

describe('Sprint 4 — Animation Freeze & DOM Metadata Extraction', () => {
  it('injects and removes freeze stylesheet and pauses/resumes video elements', () => {
    const doc = document.implementation.createHTMLDocument('Preview');
    const video = doc.createElement('video');
    const pauseSpy = vi.fn();
    const playSpy = vi.fn(() => Promise.resolve());
    Object.defineProperty(video, 'paused', { value: false, configurable: true });
    video.pause = pauseSpy;
    video.play = playSpy;
    doc.body.appendChild(video);

    setDocumentAnimationFreeze(doc, true);
    expect(doc.getElementById(ANNOTATION_FREEZE_STYLE_ID)).not.toBeNull();
    expect(pauseSpy).toHaveBeenCalledTimes(1);
    expect(video.dataset.odFrozenVideo).toBe('true');

    setDocumentAnimationFreeze(doc, false);
    expect(doc.getElementById(ANNOTATION_FREEZE_STYLE_ID)).toBeNull();
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(video.dataset.odFrozenVideo).toBeUndefined();
  });

  it('computes 1-based line ranges from JSX OIDs and extracts DOM element targets', () => {
    const source = [
      'export function App() {',
      '  return (',
      '    <section className="p-6">',
      '      <button className="px-4 py-2">Save</button>',
      '    </section>',
      '  );',
      '}',
    ].join('\n');
    const start = source.indexOf('<button');
    const end = source.indexOf('</button>') + '</button>'.length;
    const oid = `src/App.tsx:${start}:${end}`;
    expect(lineRangeFromOid(oid, source)).toEqual([4, 4]);

    const container = document.createElement('section');
    const btn = document.createElement('button');
    btn.className = 'px-4 py-2 bg-indigo-600';
    btn.setAttribute('data-oid', oid);
    btn.setAttribute('data-component', 'PrimaryButton');
    container.appendChild(btn);
    document.body.appendChild(container);

    expect(buildCssSelector(btn)).toBe('body > section > button');

    const extracted = extractElementAnnotationTarget(document, btn, {
      filePath: 'src/App.tsx',
      source,
      viewport: { width: 1280, height: 720, route: '/home' },
    });
    expect(extracted.oid).toBe(oid);
    expect(extracted.lineRange).toEqual([4, 4]);
    expect(extracted.componentName).toBe('PrimaryButton');
    expect(extracted.tailwindClasses).toEqual(['px-4', 'py-2', 'bg-indigo-600']);
    container.remove();
  });
});

describe('Sprint 4 — AnnotationCanvasOverlay & AnnotationsPanel', () => {
  it('adds feedback from a pending draft without showing element metadata', () => {
    const onToggleFreeze = vi.fn();
    const onCreateAnnotation = vi.fn();
    const onSendToAI = vi.fn();
    const ann = makeSampleAnnotation();

    render(
      <AnnotationCanvasOverlay
        getIframe={() => null}
        filePath="src/App.tsx"
        annotations={[ann]}
        activeId={null}
        frozen={false}
        pendingDraft={{
          target: ann.target,
          pinPx: { x: 140, y: 180 },
          pinNorm: { x: 0.25, y: 0.3 },
        }}
        onToggleFreeze={onToggleFreeze}
        onSelectAnnotation={vi.fn()}
        onCreateAnnotation={onCreateAnnotation}
        onUpdateStatus={vi.fn()}
        onDeleteAnnotation={vi.fn()}
        onSendToAI={onSendToAI}
      />,
    );

    // Pending draft composer hydrated from Visual Edit header
    const textarea = screen.getByLabelText('Annotation note');
    expect(textarea).toHaveFocus();
    expect(screen.getByRole('form', { name: 'New annotation' })).toHaveTextContent(/^CancelAdd$/);
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
    fireEvent.change(textarea, { target: { value: '  Round corners to 999px  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(onCreateAnnotation).toHaveBeenCalledTimes(1);
    expect(onCreateAnnotation.mock.calls[0]?.[0]?.note).toBe('Round corners to 999px');
    expect(onCreateAnnotation.mock.calls[0]?.[0]?.target).toEqual(ann.target);
    expect(screen.queryByRole('form', { name: 'New annotation' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Freeze/i }));
    expect(onToggleFreeze).toHaveBeenCalledWith(true);
  });

  it('filters annotations, copies structured Markdown, sends batch to AI, and resolves matching files', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const openAnn = makeSampleAnnotation({ id: 'a1', status: 'open', note: 'Fix primary button spacing' });
    const activeAnn = makeSampleAnnotation({ id: 'a2', status: 'in_progress', note: 'Refine navbar blur' });
    const doneAnn = makeSampleAnnotation({ id: 'a3', status: 'resolved', note: 'Update footer copyright' });

    const onUpdateStatus = vi.fn();
    const onSendBatchToAI = vi.fn();
    const onResolveMatchingFiles = vi.fn();

    render(
      <AnnotationsPanel
        annotations={[openAnn, activeAnn, doneAnn]}
        activeId="a1"
        recentlyUpdatedFiles={['src/App.tsx']}
        onSelect={vi.fn()}
        onUpdateStatus={onUpdateStatus}
        onDelete={vi.fn()}
        onSendSingleToAI={vi.fn()}
        onSendBatchToAI={onSendBatchToAI}
        onResolveMatchingFiles={onResolveMatchingFiles}
      />,
    );

    // Default filter is Open -> shows openAnn only
    expect(screen.getByText('Fix primary button spacing')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Status for annotation #1' })).toHaveAttribute('data-status', 'open');
    expect(screen.queryByText('Update footer copyright')).not.toBeInTheDocument();

    // 1-click Resolve banner when AI updated src/App.tsx
    fireEvent.click(screen.getByRole('button', { name: /Mark resolved/i }));
    expect(onResolveMatchingFiles).toHaveBeenCalledWith(['src/App.tsx']);

    // Copy for Agent
    fireEvent.click(screen.getByRole('button', { name: /Copy for Agent/i }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0])).toContain('Fix primary button spacing');

    // Send batch to AI
    fireEvent.click(screen.getByRole('button', { name: /Send batch/i }));
    expect(onSendBatchToAI).toHaveBeenCalledWith([openAnn]);

    // Switch to Done tab
    fireEvent.click(screen.getByRole('tab', { name: /Done/i }));
    expect(screen.getByText('Update footer copyright')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Status for annotation #3' })).toHaveAttribute('data-status', 'resolved');
    fireEvent.click(screen.getByRole('tab', { name: /Active/i }));
    const status = screen.getByRole('combobox', { name: 'Status for annotation #2' });
    expect(status).toHaveAttribute('data-status', 'in_progress');
    fireEvent.change(status, { target: { value: 'resolved' } });
    expect(onUpdateStatus).toHaveBeenCalledWith('a2', 'resolved');
  });

  it('exposes quick Create UI annotation button in VisualEditPanel header', () => {
    const onAnnotateTarget = vi.fn();
    const target: ManualEditTarget = {
      id: 'src/App.tsx:48:112',
      tagName: 'button',
      label: 'button "Save"',
      kind: 'text',
      className: 'px-4 py-2',
      text: 'Save',
      fields: {} as ManualEditTarget['fields'],
      attributes: {},
      styles: {} as ManualEditTarget['styles'],
      isLayoutContainer: false,
      outerHtml: '<button class="px-4 py-2">Save</button>',
      rect: { x: 100, y: 200, width: 120, height: 38 },
      computedSummary: {
        display: 'inline-flex',
        position: 'static',
        color: 'rgb(255, 255, 255)',
        backgroundColor: 'rgb(37, 99, 235)',
        fontFamily: 'Inter, sans-serif',
        fontSize: '14px',
        fontWeight: '600',
        lineHeight: '20px',
        padding: '8px 16px',
        margin: '0px',
        letterSpacing: '0px',
        borderColor: 'transparent',
        borderRadius: '8px',
      },
    };

    render(
      <VisualEditPanel
        source={'export function App() { return <button className="px-4 py-2">Save</button>; }'}
        fileName="src/App.tsx"
        target={target}
        ancestry={[]}
        candidates={[target]}
        busy={false}
        readOnly={false}
        error={null}
        previewError=""
        preview={vi.fn()}
        persist={vi.fn(async () => true)}
        pick={vi.fn()}
        onClose={vi.fn()}
        onClearSelection={vi.fn()}
        history={{ undo: false, redo: false, run: vi.fn() }}
        register={vi.fn()}
        onAnnotateTarget={onAnnotateTarget}
      />,
    );

    const annotateBtn = screen.getByRole('button', { name: 'Create UI annotation' });
    fireEvent.click(annotateBtn);
    expect(onAnnotateTarget).toHaveBeenCalledWith(target);
  });
});


describe('Sprint 5 — Page-aware annotations', () => {
  const pages = [
    { pageId: 'onboarding', name: 'Onboarding' },
    { pageId: 'payments', name: 'Thanh toán' },
    { pageId: 'profile', name: 'Profile' },
  ];
  const onboarding = makeSampleAnnotation({
    id: 'same-target-onboarding',
    pageId: 'onboarding',
    screen: 'overview',
    revision: 2,
    note: 'Onboarding polish',
  });
  const payment = makeSampleAnnotation({
    id: 'same-target-payments',
    pageId: 'payments',
    screen: 'overview',
    revision: 2,
    frameId: 'mobile',
    sourceView: 'screens',
    note: 'Payment polish',
  });

  function panelProps(overrides: Partial<AnnotationsPanelProps> = {}): AnnotationsPanelProps {
    return {
      annotations: [onboarding, payment],
      activeId: null,
      pages,
      onSelect: vi.fn(),
      onUpdateStatus: vi.fn(),
      onDelete: vi.fn(),
      onSendSingleToAI: vi.fn(),
      onSendBatchToAI: vi.fn(),
      onResolveMatchingFiles: vi.fn(),
      ...overrides,
    };
  }

  it('combines the Page and status filters while keeping project counts and the original anchor', () => {
    const legacy = makeSampleAnnotation({ id: 'legacy', note: 'Legacy note' });
    const done = makeSampleAnnotation({ id: 'done', pageId: 'payments', status: 'resolved', note: 'Resolved payment note' });
    const props = panelProps({ annotations: [onboarding, payment, legacy, done], legacyPageId: 'onboarding', activeId: payment.id });
    render(<AnnotationsPanel {...props} />);

    const pageFilter = screen.getByRole('combobox', { name: 'Filter by Page' });
    expect(pageFilter).toHaveDisplayValue('All Pages');
    act(() => pageFilter.focus());
    expect(pageFilter).toHaveFocus();
    const paymentsValue = screen.getByRole<HTMLOptionElement>('option', { name: 'Thanh toán' }).value;
    fireEvent.change(pageFilter, { target: { value: paymentsValue } });

    const row = screen.getByRole('article', { name: 'UI Annotation #2' });
    expect(within(row).getByText('Thanh toán')).toBeVisible();
    expect(row).toHaveAttribute('data-selected', 'true');
    expect(screen.queryByText(onboarding.note)).not.toBeInTheDocument();
    expect(screen.queryByText(legacy.note)).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Open (3)' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'All (4)' })).toBeVisible();
    fireEvent.click(within(row).getByRole('button', { name: 'Focus annotation #2 on canvas' }));
    expect(props.onSelect).toHaveBeenCalledWith(payment);

    fireEvent.click(screen.getByRole('tab', { name: 'Done (1)' }));
    expect(screen.getByText(done.note)).toBeVisible();
    expect(screen.queryByText(payment.note)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Open (3)' }));
    const onboardingValue = screen.getByRole<HTMLOptionElement>('option', { name: 'Onboarding' }).value;
    fireEvent.change(pageFilter, { target: { value: onboardingValue } });
    expect(screen.getByText(legacy.note)).toBeVisible();
    const profileValue = screen.getByRole<HTMLOptionElement>('option', { name: 'Profile' }).value;
    fireEvent.change(pageFilter, { target: { value: profileValue } });
    expect(screen.getByText('No matching annotations')).toBeVisible();
  });

  it('lets the keyboard choose a Page and sends only its open annotations', async () => {
    const secondPayment = { ...payment, id: 'payment-2' };
    const activePayment = { ...payment, id: 'payment-3', status: 'in_progress' } as const;
    const props = panelProps({ annotations: [onboarding, payment, activePayment, secondPayment] });
    const { rerender } = render(<AnnotationsPanel {...props} />);
    vi.mocked(props.onSendBatchToAI).mockImplementation(() => {
      rerender(<AnnotationsPanel {...props} annotations={[onboarding, activePayment]} />);
    });

    const trigger = screen.getByRole('button', { name: 'Send batch (3)' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    act(() => trigger.focus());
    fireEvent.keyDown(trigger, { key: 'Enter' });
    let menu = await screen.findByRole('menu', { name: 'Choose a Page to send' });
    const firstPage = within(menu).getByRole('menuitem', { name: 'Onboarding 1' });
    expect(firstPage).toHaveFocus();
    expect(props.onSendBatchToAI).not.toHaveBeenCalled();

    fireEvent.keyDown(firstPage, { key: 'Escape' });
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(props.onSendBatchToAI).not.toHaveBeenCalled();

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    menu = await screen.findByRole('menu', { name: 'Choose a Page to send' });
    fireEvent.keyDown(within(menu).getByRole('menuitem', { name: 'Onboarding 1' }), { key: 'ArrowDown' });
    const paymentPage = within(menu).getByRole('menuitem', { name: 'Thanh toán 2' });
    await waitFor(() => expect(paymentPage).toHaveFocus());
    fireEvent.keyDown(paymentPage, { key: 'Enter' });
    expect(props.onSendBatchToAI).toHaveBeenCalledExactlyOnceWith([payment, secondPayment]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send batch (1)' })).toHaveFocus());
  });

  it('matches recently updated files only on the run Page and resolves by annotation ID', () => {
    const activeOnboarding = { ...onboarding, status: 'in_progress' } as const;
    const activePayment = { ...payment, status: 'in_progress' } as const;
    const legacy = makeSampleAnnotation({ id: 'legacy', status: 'in_progress' });
    const differentFile = {
      ...activeOnboarding,
      id: 'different-file',
      target: { ...activeOnboarding.target, filePath: 'src/other.tsx' },
    };
    const props = panelProps({
      annotations: [activeOnboarding, activePayment, legacy, differentFile],
      legacyPageId: 'onboarding',
      recentlyUpdatedFiles: ['src/App.tsx'],
    });
    const { rerender } = render(<AnnotationsPanel {...props} />);
    expect(screen.queryByRole('button', { name: 'Mark resolved' })).not.toBeInTheDocument();

    rerender(<AnnotationsPanel {...props} recentlyUpdatedPageId="onboarding" />);
    expect(screen.getByRole('status')).toHaveTextContent('2 active annotations updated by AI');
    fireEvent.click(screen.getByRole('button', { name: 'Mark resolved' }));
    expect(props.onUpdateStatus).toHaveBeenCalledTimes(2);
    expect(props.onUpdateStatus).toHaveBeenCalledWith(activeOnboarding.id, 'resolved');
    expect(props.onUpdateStatus).toHaveBeenCalledWith(legacy.id, 'resolved');
    expect(props.onResolveMatchingFiles).not.toHaveBeenCalled();
  });

  it('keeps an unassigned annotation in its own group without a legacy Page mapping', async () => {
    const legacy = makeSampleAnnotation({ id: 'legacy' });
    const props = panelProps({ annotations: [payment, legacy], pages: undefined });
    render(<AnnotationsPanel {...props} />);
    expect(screen.getByRole('option', { name: 'Page payments' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'No Page' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Send batch (2)' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'No Page 1' }));
    expect(props.onSendBatchToAI).toHaveBeenCalledExactlyOnceWith([legacy]);
  });

  it('adds the Page anchor to compact handoff Markdown and preserves the agent payload shape', () => {
    const markdown = formatAnnotationMarkdown(payment, 1, 'compact');
    expect(markdown).toContain('**Page ID:** `payments`');
    expect(markdown).toContain('**Frame ID:** `mobile`');
    expect(markdown).toContain('**View:** Screens');
    const legacy = { ...payment, pageId: undefined, frameId: undefined, sourceView: undefined };
    expect(formatAnnotationMarkdown(legacy, 1, 'compact')).not.toContain('**Page ID:**');
    expect(toAgentAnnotationPayload(payment)).toEqual(toAgentAnnotationPayload(legacy));
  });
});

describe('Preview annotation against an isolated (cross-origin) React iframe', () => {
  it('detects the element via the sensor probe when the iframe DOM is inaccessible', async () => {
    const onCreateAnnotation = vi.fn();
    const fakeWindow = { postMessage: vi.fn() };
    const fakeIframe = document.createElement('iframe');
    // Opaque-origin sandbox: accessing the document throws / is null in real browsers.
    Object.defineProperty(fakeIframe, 'contentDocument', { value: null, configurable: true });
    Object.defineProperty(fakeIframe, 'contentWindow', { value: fakeWindow, configurable: true });

    render(
      <AnnotationCanvasOverlay
        active
        getIframe={() => fakeIframe}
        filePath="src/App.tsx"
        source={"export function App() { return <button className='px-4'>Create report</button>; }"}
        annotations={[]}
        activeId={null}
        frozen={false}
        onToggleFreeze={vi.fn()}
        onSelectAnnotation={vi.fn()}
        onCreateAnnotation={onCreateAnnotation}
        onUpdateStatus={vi.fn()}
        onDeleteAnnotation={vi.fn()}
        onSendToAI={vi.fn()}
      />,
    );

    const layer = screen.getByTestId('annotation-capture-layer');
    vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, toJSON: () => ({}),
    } as DOMRect);
    fireEvent.pointerDown(layer, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(layer, { clientX: 10, clientY: 10, pointerId: 1 });

    // The overlay must ask the in-frame sensor to hit-test.
    const probe = fakeWindow.postMessage.mock.calls.find(
      ([message]) => (message as { type?: string })?.type === 'proto-canvas-v2:hit-test',
    );
    expect(probe).toBeTruthy();

    const requestId = (probe?.[0] as { requestId: string }).requestId;
    act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        data: {
          type: 'proto-canvas-v2:hit-test-result',
          requestId,
          stack: [{
            oid: 'src/App.tsx:10:20',
            tagName: 'button',
            className: 'px-4 py-2 bg-neutral-900',
            label: 'button "Create report"',
            cssSelector: 'main > button',
            componentName: 'Button',
            rect: { x: 4, y: 6, width: 40, height: 20 },
            computedStyles: {
              fontSize: '14px', color: 'rgb(10, 10, 10)', backgroundColor: 'rgb(23, 23, 23)',
              padding: '8px', margin: '0px', display: 'inline-flex',
            },
          }],
          containedElements: [],
        },
      }));
    });

    const note = await screen.findByLabelText('Annotation note');
    fireEvent.change(note, { target: { value: 'Tighten this CTA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(onCreateAnnotation).toHaveBeenCalledTimes(1);
    expect(onCreateAnnotation.mock.calls[0]?.[0]?.target).toMatchObject({
      elementLabel: 'button "Create report"',
      oid: 'src/App.tsx:10:20',
    });
  });

  it('shows the sensor-reported element highlight on hover when the iframe DOM is inaccessible', async () => {
    const fakeWindow = { postMessage: vi.fn() };
    const fakeIframe = document.createElement('iframe');
    Object.defineProperty(fakeIframe, 'contentDocument', { value: null, configurable: true });
    Object.defineProperty(fakeIframe, 'contentWindow', { value: fakeWindow, configurable: true });

    render(
      <AnnotationCanvasOverlay
        active
        getIframe={() => fakeIframe}
        filePath="src/App.tsx"
        annotations={[]}
        activeId={null}
        frozen={false}
        onToggleFreeze={vi.fn()}
        onSelectAnnotation={vi.fn()}
        onCreateAnnotation={vi.fn()}
        onUpdateStatus={vi.fn()}
        onDeleteAnnotation={vi.fn()}
        onSendToAI={vi.fn()}
      />,
    );

    const layer = screen.getByTestId('annotation-capture-layer');
    vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, toJSON: () => ({}),
    } as DOMRect);
    fireEvent.pointerMove(layer, { clientX: 44, clientY: 16, pointerId: 1 });

    const probe = fakeWindow.postMessage.mock.calls.find(
      ([message]) => (message as { type?: string })?.type === 'proto-canvas-v2:hit-test',
    );
    expect(probe).toBeTruthy();
    const requestId = (probe?.[0] as { requestId: string }).requestId;
    act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        data: {
          type: 'proto-canvas-v2:hit-test-result',
          requestId,
          stack: [{
            oid: 'src/App.tsx:10:20',
            tagName: 'button',
            className: 'px-4 py-2 bg-neutral-900',
            label: 'button "Create report"',
            cssSelector: 'main > button',
            componentName: 'Button',
            rect: { x: 4, y: 6, width: 40, height: 20 },
            computedStyles: {
              fontSize: '14px', color: 'rgb(10, 10, 10)', backgroundColor: 'rgb(23, 23, 23)',
              padding: '8px', margin: '0px', display: 'inline-flex',
            },
          }],
          containedElements: [],
        },
      }));
    });

    expect(await screen.findByText('button "Create report"')).toBeInTheDocument();
  });
});

describe("Sprint 4 — Annotation tools and inline editing", () => {
  it("hides saved markers and details until Annotation mode opens", () => {
    const onActivate = vi.fn();
    const ann = makeSampleAnnotation();
    render(
      <AnnotationCanvasOverlay
        active={false}
        onActivate={onActivate}
        getIframe={() => null}
        filePath="src/App.tsx"
        annotations={[ann]}
        activeId={ann.id}
        frozen={false}
        onToggleFreeze={vi.fn()}
        onSelectAnnotation={vi.fn()}
        onCreateAnnotation={vi.fn()}
        onUpdateStatus={vi.fn()}
        onDeleteAnnotation={vi.fn()}
        onSendToAI={vi.fn()}
      />,
    );

    const fab = screen.getByRole("button", { name: "Annotation" });
    expect(fab).toHaveTextContent("Annotation");
    expect(fab).toHaveTextContent("1");
    expect(screen.queryByRole('button', { name: /UI Annotation #1:/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'UI Annotation #1' })).not.toBeInTheDocument();
    fireEvent.click(fab);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("keeps the toolbar compact while supporting output formats, marker visibility and inline editing", () => {
    const btn = document.createElement("button");
    btn.textContent = "Get Started";
    expect(describeElementSmart(btn)).toBe('button "Get Started"');

    const ann = makeSampleAnnotation({
      target: {
        ...makeSampleAnnotation().target,
        elementLabel: 'button "Get Started"',
      },
    });
    const compactMd = formatAnnotationMarkdown(ann, 1, "compact");
    expect(compactMd).toContain('button "Get Started"');
    expect(compactMd).not.toContain("**Computed:**");

    const forensicMd = formatAnnotationMarkdown(ann, 1, "forensic");
    expect(forensicMd).toContain("**Bounding Box:**");
    expect(forensicMd).toContain("**Computed:**");
    expect(forensicMd).toBe(formatAnnotationMarkdown(ann, 1, 'detailed'));

    const onUpdateNote = vi.fn();
    const onOutputDetailChange = vi.fn();
    const onClearAll = vi.fn();

    render(
      <AnnotationCanvasOverlay
        active={true}
        getIframe={() => null}
        filePath="src/App.tsx"
        annotations={[ann]}
        activeId={ann.id}
        frozen={false}
        outputDetail="standard"
        onOutputDetailChange={onOutputDetailChange}
        onToggleFreeze={vi.fn()}
        onSelectAnnotation={vi.fn()}
        onCreateAnnotation={vi.fn()}
        onUpdateNote={onUpdateNote}
        onUpdateStatus={vi.fn()}
        onDeleteAnnotation={vi.fn()}
        onClearAll={onClearAll}
        onSendToAI={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const toolbar = screen.getByRole('group', { name: 'Annotation tools' });
    expect(Array.from(toolbar.querySelectorAll('button'), (button) => button.getAttribute('aria-label'))).toEqual([
      'Freeze animations', 'Hide annotation markers', 'Copy annotations as Markdown',
      'Clear all annotations', 'Annotation settings', 'Exit UI annotation mode',
    ]);

    // Inline Edit note right in the canvas popover
    fireEvent.click(screen.getByRole("button", { name: "Edit annotation note" }));
    const editBox = screen.getByLabelText("Edit annotation note");
    fireEvent.change(editBox, { target: { value: "Use rounded-full pill style" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onUpdateNote).toHaveBeenCalledWith(ann.id, "Use rounded-full pill style");

    // Settings explain the selected detail level and allow switching formats (without shortcut legend).
    fireEvent.click(screen.getByRole("button", { name: "Annotation settings" }));
    const settingsDialog = screen.getByRole('dialog', { name: 'Annotation settings' });
    expect(settingsDialog).not.toHaveTextContent('Annotate text');
    expect(settingsDialog).not.toHaveTextContent('Pause');
    expect(screen.getByText(/Adds selectors, classes, computed styles/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Detailed" }));
    expect(onOutputDetailChange).toHaveBeenCalledWith("detailed");

    // Hide/Show markers
    fireEvent.click(screen.getByRole("button", { name: "Hide annotation markers" }));
    expect(screen.queryByRole("button", { name: /UI Annotation #1/i })).not.toBeInTheDocument();

    // Clear all
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const clear = screen.getByRole('button', { name: 'Clear all annotations' });
    fireEvent.click(clear);
    expect(onClearAll).not.toHaveBeenCalled();
    fireEvent.click(clear);
    expect(onClearAll).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });
});
