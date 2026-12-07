'use client';

import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/ssr/ArrowSquareOut';
import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { CopyIcon } from '@phosphor-icons/react/dist/ssr/Copy';
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/ssr/DownloadSimple';
import { FileCodeIcon } from '@phosphor-icons/react/dist/ssr/FileCode';
import { UploadSimpleIcon } from '@phosphor-icons/react/dist/ssr/UploadSimple';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button as ArcButton } from './arc/button';
import { prepareFigmaFrame } from './figma-export';
import { FigmaMark } from './figma-mark';
import {
  copyTextToClipboard,
  downloadCodeZip,
  includePreviewUiFiles,
  formatCodeAsPrompt,
  slugifyFileName,
  type ExportFiles,
} from './export-utils';
import styles from './export-menu.module.css';

type FigmaStatus = 'idle' | 'preparing' | 'ready' | 'failed';

export interface ExportMenuProps {
  projectTitle: string;
  canExportFigma?: boolean;
  revisionId: number;
  revisionLabel: string;
  screenName: string;
  activeFile: string;
  files: ExportFiles;
  previewHtml: string;
  viewportSize?: { w: number; h: number };
  getActivePreviewIframe: () => HTMLIFrameElement | null;
  onNotice: (message: string) => void;
}

export function ExportMenu({
  projectTitle,
  canExportFigma = true,
  revisionId,
  revisionLabel,
  screenName,
  activeFile,
  files,
  previewHtml,
  viewportSize,
  getActivePreviewIframe,
  onNotice,
}: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [figmaOpen, setFigmaOpen] = useState(false);
  const [figmaStatus, setFigmaStatus] = useState<FigmaStatus>('idle');
  const [figmaError, setFigmaError] = useState('');
  const [figmaCopied, setFigmaCopied] = useState(false);
  const [needsOffscreen, setNeedsOffscreen] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const offscreenFrameRef = useRef<HTMLIFrameElement>(null);
  const figmaRequestRef = useRef<ReturnType<typeof prepareFigmaFrame> | null>(null);
  const copyingRef = useRef(false);

  const menuId = useId();
  const dialogTitleId = useId();

  const frameWidth = viewportSize?.w ?? 1280;
  const frameHeight = viewportSize?.h ?? 860;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!figmaCopied) return;
    const timer = window.setTimeout(() => setFigmaCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [figmaCopied]);

  const startFigmaPrepare = useCallback(
    (frame: HTMLIFrameElement | null) => {
      setFigmaError('');
      setFigmaCopied(false);
      setFigmaStatus('preparing');
      const width = frame?.clientWidth || frameWidth;
      const height = frame?.clientHeight || frameHeight;
      const request = frame
        ? prepareFigmaFrame(frame, {
            revision: revisionId,
            name: screenName,
            width,
            height,
          })
        : Promise.reject(new Error('Screen is still loading.'));
      figmaRequestRef.current = request;
      void request.then(
        () => {
          if (figmaRequestRef.current === request) setFigmaStatus('ready');
        },
        () => {
          if (figmaRequestRef.current === request) {
            setFigmaStatus('failed');
            setFigmaError('Could not prepare this screen. Try again.');
          }
        },
      );
    },
    [frameHeight, frameWidth, revisionId, screenName],
  );

  function openFigmaExport() {
    setOpen(false);
    setFigmaOpen(true);
    setFigmaCopied(false);
    setFigmaError('');
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }

    const activeFrame = getActivePreviewIframe();
    const canUseActive =
      activeFrame?.contentDocument?.body &&
      activeFrame.contentDocument.URL === 'about:srcdoc' &&
      activeFrame.clientWidth > 0 &&
      activeFrame.clientHeight > 0;

    if (canUseActive && activeFrame) {
      setNeedsOffscreen(false);
      startFigmaPrepare(activeFrame);
    } else {
      setFigmaStatus('preparing');
      setNeedsOffscreen(true);
    }
  }

  function closeFigmaDialog() {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
    setFigmaOpen(false);
    setNeedsOffscreen(false);
    figmaRequestRef.current = null;
    setFigmaCopied(false);
    setFigmaStatus('idle');
    setFigmaError('');
  }

  async function copyFigmaLayers() {
    if (copyingRef.current || figmaCopied) return;
    if (figmaStatus === 'failed' || !figmaRequestRef.current) {
      const targetFrame = needsOffscreen ? offscreenFrameRef.current : getActivePreviewIframe();
      startFigmaPrepare(targetFrame);
      return;
    }
    const request = figmaRequestRef.current;
    copyingRef.current = true;
    try {
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        throw new Error('Clipboard HTML write is not supported in this browser.');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': request })]);
      if (figmaRequestRef.current === request) {
        setFigmaError('');
        setFigmaCopied(true);
        onNotice('Copied Figma layers to clipboard');
      }
    } catch {
      if (figmaRequestRef.current === request) {
        setFigmaError('Could not copy. Check clipboard permissions and try again.');
      }
    } finally {
      copyingRef.current = false;
    }
  }

  function handleDownloadZip() {
    setOpen(false);
    const zipName = `${slugifyFileName(projectTitle)}-v${revisionId}.zip`;
    const count = downloadCodeZip(includePreviewUiFiles(files), zipName);
    onNotice(`Downloaded ${zipName} (${count} ${count === 1 ? 'file' : 'files'})`);
  }

  async function handleCopyPrompt() {
    setOpen(false);
    const prompt = formatCodeAsPrompt({
      projectTitle,
      revisionId,
      revisionLabel,
      activeFile,
      files,
    });
    try {
      await copyTextToClipboard(prompt);
      const count = Object.keys(files).length;
      onNotice(`Copied code as prompt (${count} ${count === 1 ? 'file' : 'files'})`);
    } catch {
      onNotice('Could not copy code prompt. Check clipboard permissions.');
    }
  }

  return (
    <div ref={rootRef} className={styles.control}>
      <ArcButton
        ref={triggerRef}
        variant="secondary"
        size="sm"
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((previous) => !previous)}
      >
        <UploadSimpleIcon aria-hidden="true" />
        <span className={styles.label}>Export</span>
        <CaretDownIcon className={styles.chevron} aria-hidden="true" />
      </ArcButton>

      {open && (
        <div id={menuId} role="menu" aria-label="Export options" className={styles.menu}>
          {canExportFigma && <button
            type="button"
            role="menuitem"
            className={styles.item}
            onClick={openFigmaExport}
          >
            <span className={styles.itemIcon} aria-hidden="true">
              <FigmaMark size={16} />
            </span>
            <span className={styles.itemLabel}>Export to Figma</span>
          </button>}

          <button
            type="button"
            role="menuitem"
            className={styles.item}
            onClick={handleDownloadZip}
          >
            <span className={styles.itemIcon} aria-hidden="true">
              <DownloadSimpleIcon size={16} />
            </span>
            <span className={styles.itemLabel}>Download Code Zip</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className={styles.item}
            onClick={() => void handleCopyPrompt()}
          >
            <span className={styles.itemIcon} aria-hidden="true">
              <FileCodeIcon size={16} />
            </span>
            <span className={styles.itemLabel}>Copy Code as Prompt</span>
          </button>
        </div>
      )}

      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-labelledby={dialogTitleId}
        onClose={() => {
          setFigmaOpen(false);
          setNeedsOffscreen(false);
          figmaRequestRef.current = null;
          setFigmaCopied(false);
        }}
      >
        <header className={styles.dialogHeader}>
          <FigmaMark size={19} />
          <h2 id={dialogTitleId}>Export to Figma</h2>
          <button type="button" aria-label="Close export" onClick={closeFigmaDialog}>
            <XIcon size={16} />
          </button>
        </header>
        <ol className={styles.dialogSteps}>
          <li>
            <span className={styles.stepBadge}>1</span>
            <div>
              <strong>Copy design data</strong>
              <p>{screenName} · Editable layers</p>
            </div>
            <button
              type="button"
              className={styles.figmaAction}
              data-copied={figmaCopied}
              disabled={figmaStatus === 'preparing'}
              aria-label={figmaCopied ? 'Copied!' : figmaStatus === 'failed' ? 'Retry' : 'Copy'}
              onClick={() => void copyFigmaLayers()}
            >
              {figmaCopied ? (
                <>
                  <CheckCircleIcon size={15} /> Copied!
                </>
              ) : (
                <>
                  <CopyIcon size={14} /> {figmaStatus === 'failed' ? 'Retry' : 'Copy'}
                </>
              )}
            </button>
          </li>
          <li>
            <span className={styles.stepBadge}>2</span>
            <div>
              <strong>Paste in Figma</strong>
              <p>Press ⌘V or Ctrl+V in a design file.</p>
            </div>
            <a
              className={styles.openFigmaLink}
              href="https://www.figma.com/files"
              target="_blank"
              rel="noreferrer"
            >
              Open Figma <ArrowSquareOutIcon size={13} />
            </a>
          </li>
        </ol>
        <span className={styles.srOnly} role="status">
          {figmaCopied ? 'Copied editable layers. Paste in Figma.' : ''}
        </span>
        <p className={styles.status} role="status">
          {figmaError || (figmaStatus === 'preparing' ? 'Preparing layers…' : '')}
        </p>
      </dialog>

      {figmaOpen && needsOffscreen && (
        <iframe
          ref={offscreenFrameRef}
          title="Figma export staging frame"
          className={styles.offscreenFrame}
          style={{ width: frameWidth, height: frameHeight }}
          srcDoc={previewHtml}
          sandbox="allow-scripts allow-same-origin"
          onLoad={() => {
            if (offscreenFrameRef.current) {
              startFigmaPrepare(offscreenFrameRef.current);
            }
          }}
        />
      )}
    </div>
  );
}
