// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
  it('switches capture modes, toggles Animation Freeze, and submits a pending draft', () => {
    const onCaptureModeChange = vi.fn();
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
        captureMode="element"
        frozen={false}
        pendingDraft={{
          target: ann.target,
          pinPx: { x: 140, y: 180 },
          pinNorm: { x: 0.25, y: 0.3 },
        }}
        onCaptureModeChange={onCaptureModeChange}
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
    fireEvent.change(textarea, { target: { value: 'Round corners to 999px' } });
    fireEvent.click(screen.getByRole('button', { name: /Pin annotation/i }));

    expect(onCreateAnnotation).toHaveBeenCalledTimes(1);
    expect(onCreateAnnotation.mock.calls[0]?.[0]?.note).toBe('Round corners to 999px');

    // Floating dock mode controls + Freeze toggle
    fireEvent.click(screen.getByRole('button', { name: /Area/i }));
    expect(onCaptureModeChange).toHaveBeenCalledWith('area');

    fireEvent.click(screen.getByRole('button', { name: /Text/i }));
    expect(onCaptureModeChange).toHaveBeenCalledWith('text');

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


describe("Sprint 4 — Agentation.com Canvas Behavior (FAB, Settings, Computed Styles, Inline Edit)", () => {
  it("renders collapsed bottom-right Annotate FAB when inactive and activates on click", () => {
    const onActivate = vi.fn();
    const ann = makeSampleAnnotation();
    render(
      <AnnotationCanvasOverlay
        active={false}
        onActivate={onActivate}
        getIframe={() => null}
        filePath="src/App.tsx"
        annotations={[ann]}
        activeId={null}
        captureMode="element"
        frozen={false}
        onCaptureModeChange={vi.fn()}
        onToggleFreeze={vi.fn()}
        onSelectAnnotation={vi.fn()}
        onCreateAnnotation={vi.fn()}
        onUpdateStatus={vi.fn()}
        onDeleteAnnotation={vi.fn()}
        onSendToAI={vi.fn()}
      />,
    );

    const fab = screen.getByRole("button", { name: "Open Agentation UI Annotations" });
    expect(fab).toHaveTextContent("Annotate");
    expect(fab).toHaveTextContent("1");
    fireEvent.click(fab);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("supports Smart Identification, Compact/Forensic formats, Settings, Hide Markers, Computed Styles, and Inline Edit", () => {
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
        captureMode="element"
        frozen={false}
        outputDetail="standard"
        onOutputDetailChange={onOutputDetailChange}
        onCaptureModeChange={vi.fn()}
        onToggleFreeze={vi.fn()}
        onSelectAnnotation={vi.fn()}
        onCreateAnnotation={vi.fn()}
        onUpdateNote={onUpdateNote}
        onUpdateStatus={vi.fn()}
        onDeleteAnnotation={vi.fn()}
        onClearAll={onClearAll}
        onSendToAI={vi.fn()}
      />,
    );

    // Collapsible Computed Styles inside popover
    const computedToggle = screen.getByRole("button", { name: /Computed styles/i });
    fireEvent.click(computedToggle);
    expect(screen.getByText("inline-flex")).toBeInTheDocument();

    // Inline Edit note right in the canvas popover
    fireEvent.click(screen.getByRole("button", { name: "Edit annotation note" }));
    const editBox = screen.getByLabelText("Edit annotation note");
    fireEvent.change(editBox, { target: { value: "Use rounded-full pill style" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onUpdateNote).toHaveBeenCalledWith(ann.id, "Use rounded-full pill style");

    // Settings popover -> switch to Forensic output
    fireEvent.click(screen.getByRole("button", { name: "Annotation settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Forensic" }));
    expect(onOutputDetailChange).toHaveBeenCalledWith("forensic");

    // Hide/Show markers
    fireEvent.click(screen.getByRole("button", { name: "Hide annotation markers" }));
    expect(screen.queryByRole("button", { name: /UI Annotation #1/i })).not.toBeInTheDocument();

    // Clear all
    fireEvent.click(screen.getByRole("button", { name: "Clear all annotations" }));
    expect(onClearAll).toHaveBeenCalledTimes(1);
  });
});
