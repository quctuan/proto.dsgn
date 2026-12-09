// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExportMenu } from '../../app/_workbench/export-menu';
import {
  buildZipArchive,
  formatCodeAsPrompt,
  includePreviewUiFiles,
  slugifyFileName,
} from '../../app/_workbench/export-utils';
import {
  formatRevisionTimestamp,
  VersionHistoryMenu,
  type Revision,
} from '../../app/_workbench/version-history';
import type { Files } from '../../app/_workbench/fixture';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const sampleFiles = {
  'index.html': '<!doctype html><html><body><h1>Home</h1></body></html>',
  'styles.css': 'body { color: #111; }',
  'App.tsx': 'export default function App() { return <main>Hi</main>; }',
} as unknown as Files;

describe('export-utils', () => {
  it('builds a valid ZIP archive containing all file names and UTF-8 contents', () => {
    const zip = buildZipArchive({
      'index.html': '<h1>Xin chào</h1>',
      'src/App.tsx': 'export const x = 42;',
    });

    // Local file header signature PK\x03\x04
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(zip[2]).toBe(0x03);
    expect(zip[3]).toBe(0x04);

    // End of central directory signature PK\x05\x06 at tail - 22
    const eocdOffset = zip.length - 22;
    expect(zip[eocdOffset]).toBe(0x50);
    expect(zip[eocdOffset + 1]).toBe(0x4b);
    expect(zip[eocdOffset + 2]).toBe(0x05);
    expect(zip[eocdOffset + 3]).toBe(0x06);

    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(view.getUint16(eocdOffset + 8, true)).toBe(2);
    expect(view.getUint16(eocdOffset + 10, true)).toBe(2);

    const decoded = new TextDecoder().decode(zip);
    expect(decoded).toContain('index.html');
    expect(decoded).toContain('src/App.tsx');
    expect(decoded).toContain('Xin chào');
    expect(decoded).toContain('export const x = 42;');
  });

  it('includes the preview UI library in React exports and preserves project overrides', () => {
    const files = {
      'src/App.tsx': "import { Button } from '@/components/ui/button';",
      'src/components/ui/button.tsx': 'export const Button = CustomButton;',
    };

    expect(includePreviewUiFiles(files)).toMatchObject(files);
    expect(includePreviewUiFiles(files)['src/lib/utils.ts']).toContain('function cn');
    expect(includePreviewUiFiles(sampleFiles)).toBe(sampleFiles);
  });

  it('formats code as a structured prompt with active file first', () => {
    const prompt = formatCodeAsPrompt({
      projectTitle: 'Atlas Field Guide',
      revisionId: 3,
      revisionLabel: 'Visual edits to App.tsx',
      activeFile: 'App.tsx',
      files: sampleFiles,
    });

    expect(prompt).toContain('# Project: Atlas Field Guide');
    expect(prompt).toContain('Version: v3 (Visual edits to App.tsx)');
    expect(prompt).toContain('Active file: `App.tsx`');
    expect(prompt).toContain('```tsx');
    expect(prompt.indexOf('## `App.tsx`')).toBeLessThan(prompt.indexOf('## `index.html`'));
  });

  it('slugifies project names cleanly for zip downloads', () => {
    expect(slugifyFileName('Atlas Field Guide!')).toBe('atlas-field-guide');
    expect(slugifyFileName('   ')).toBe('proto-dsgn-project');
  });
});

describe('ExportMenu', () => {
  it('renders only the 3 requested export actions and executes Zip + Prompt copy', async () => {
    const onNotice = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const createObjectURL = vi.fn(() => 'blob:mock-zip');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <ExportMenu
        projectTitle="Atlas Guide"
        revisionId={3}
        revisionLabel="Hero polish"
        screenName="Overview"
        activeFile="App.tsx"
        files={sampleFiles}
        previewHtml="<!doctype html><html><body>Hello</body></html>"
        getActivePreviewIframe={() => null}
        onNotice={onNotice}
      />,
    );

    const trigger = screen.getByRole('button', { name: /Export/i });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });

    const menu = screen.getByRole('menu', { name: 'Export options' });
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((el) => el.textContent?.trim())).toEqual([
      'Export to Figma',
      'Download Code Zip',
      'Copy Code as Prompt',
    ]);

    // Download Code Zip
    fireEvent.click(items[1]!);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(onNotice).toHaveBeenLastCalledWith('Downloaded atlas-guide-v3.zip (3 files)');

    // Copy Code as Prompt
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy Code as Prompt' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]![0]).toContain('# Project: Atlas Guide');
    expect(onNotice).toHaveBeenLastCalledWith('Copied code as prompt (3 files)');

    // Export to Figma opens modal
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export to Figma' }));
    expect(screen.getByRole('heading', { name: 'Export to Figma' })).toBeTruthy();
  });
});

describe('VersionHistoryMenu', () => {
  const baseRevisions: Revision[] = [
    {
      id: 1,
      label: 'Forked Design',
      files: sampleFiles,
      createdAt: new Date(2026, 10, 29, 1, 23).getTime(),
      bookmarked: true,
    },
    {
      id: 2,
      label: 'Canvas Setup With Complete Screens',
      files: sampleFiles,
      createdAt: new Date(2026, 10, 29, 1, 23).getTime(),
      bookmarked: true,
    },
    {
      id: 3,
      label: 'Visual edits to components/Hero.tsx',
      files: sampleFiles,
      createdAt: new Date(2026, 11, 1, 23, 24).getTime(),
      bookmarked: false,
    },
  ];

  it('formats timestamps in "1 Dec at 11:24 pm" style', () => {
    expect(formatRevisionTimestamp(new Date(2026, 11, 1, 23, 24).getTime())).toBe(
      '1 Dec at 11:24 pm',
    );
    expect(formatRevisionTimestamp(new Date(2026, 10, 29, 1, 23).getTime())).toBe(
      '29 Nov at 1:23 am',
    );
    expect(formatRevisionTimestamp(undefined)).toBe('');
  });

  it('supports All Versions & Bookmarked tabs, Return, Rename, and Bookmark actions', () => {
    const onSelect = vi.fn();
    const onReturn = vi.fn();
    const onRename = vi.fn();
    const onToggleBookmark = vi.fn();

    render(
      <VersionHistoryMenu
        revisions={baseRevisions}
        activeRevisionId={3}
        onSelect={onSelect}
        onReturn={onReturn}
        onRename={onRename}
        onToggleBookmark={onToggleBookmark}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /v3/i }));

    // Tabs exist and All Versions is selected by default
    const allTab = screen.getByRole('tab', { name: 'All Versions' });
    const bookmarkedTab = screen.getByRole('tab', { name: 'Bookmarked' });
    expect(allTab).toHaveAttribute('aria-selected', 'true');
    expect(bookmarkedTab).toHaveAttribute('aria-selected', 'false');

    // Newest first (v3, v2, v1) with v3 marked active
    const rows = document.querySelectorAll('[data-revision-id]');
    expect(Array.from(rows).map((row) => row.getAttribute('data-revision-id'))).toEqual([
      '3',
      '2',
      '1',
    ]);
    expect(rows[0]).toHaveAttribute('data-active', 'true');

    // Current head (v3) has current indicator, non-head (v2) has Return button
    expect(screen.getByLabelText('Current version')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Return to v2' })).toBeTruthy();

    // Bookmark v3
    fireEvent.click(screen.getByRole('button', { name: 'Bookmark v3' }));
    expect(onToggleBookmark).toHaveBeenCalledWith(3);

    // Rename v2 inline
    fireEvent.click(screen.getByRole('button', { name: 'Rename v2' }));
    const renameInput = screen.getByRole('textbox', { name: 'Rename v2' });
    fireEvent.change(renameInput, { target: { value: 'Homepage Final' } });
    fireEvent.submit(renameInput.closest('form')!);
    expect(onRename).toHaveBeenCalledWith(2, 'Homepage Final');

    // Switch to Bookmarked tab -> only v2 and v1 shown
    fireEvent.click(bookmarkedTab);
    expect(bookmarkedTab).toHaveAttribute('aria-selected', 'true');
    const bookmarkedRows = document.querySelectorAll('[data-revision-id]');
    expect(Array.from(bookmarkedRows).map((row) => row.getAttribute('data-revision-id'))).toEqual([
      '2',
      '1',
    ]);

    // Trigger Return version on v2
    fireEvent.click(screen.getByRole('button', { name: 'Return to v2' }));
    expect(onReturn).toHaveBeenCalledWith(2);
  });

  it('shows empty state in Bookmarked tab when no versions are bookmarked', () => {
    render(
      <VersionHistoryMenu
        revisions={[{ id: 1, label: 'Initial', files: sampleFiles, bookmarked: false }]}
        activeRevisionId={1}
        onSelect={vi.fn()}
        onReturn={vi.fn()}
        onRename={vi.fn()}
        onToggleBookmark={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /v1/i }));
    fireEvent.click(screen.getByRole('tab', { name: 'Bookmarked' }));
    expect(screen.getByText('No bookmarked versions yet')).toBeTruthy();
  });
});
