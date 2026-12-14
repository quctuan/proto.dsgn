'use client';

import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { FileCodeIcon } from '@phosphor-icons/react/dist/ssr/FileCode';
import { ListChecksIcon } from '@phosphor-icons/react/dist/ssr/ListChecks';
import { CaretRightIcon } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { Dialog } from '@open-design/components';
import { useId, useState } from 'react';
import { AgentIcon } from '../../src/components/AgentIcon';
import { workbenchAgents, type WorkbenchAgentId } from './agent-options';
import type { BridgeTraceEvent } from '../../src/runtime/local-ai-bridge';
import styles from './agent-activity.module.css';

export function ThinkingLoader() {
  return <svg className={styles.orbit} aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
    {[[12, 2], [17, 7], [22, 12], [17, 17], [12, 22], [7, 17], [2, 12], [7, 7]].map(([x, y], i) =>
      <rect key={i} x={x} y={y} transform="translate(-1.5 -1.5)" width="3" height="3" rx=".8"
        fill="currentColor" style={{ animationDelay: (i - 8) * 120 + 'ms' }} />)}
  </svg>;
}

type Run = {
  id: string;
  message: string;
  pageName?: string;
  options: { agentId?: WorkbenchAgentId };
  steps?: BridgeTraceEvent[];
  failed?: boolean;
  revision?: number;
  response: string;
  declined?: boolean;
};

function runStatus(run: Run, active: boolean) {
  if (active) return 'Running';
  if (run.declined) return 'Declined';
  if (!run.failed) return 'Done';
  return run.response === 'Stopped.' ? 'Stopped' : 'Failed';
}

export function BackgroundAgents({ turns, activeId, stage, review, onReview }: {
  turns: Run[];
  activeId: string | null;
  stage?: string;
  review: boolean;
  onReview: (enabled: boolean) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={styles.launch} aria-label="Background agents" title="Background agents"
      aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      Runs
    </button>
    {open && <Dialog ariaLabelledBy={id} onClose={() => setOpen(false)} className={styles.panel} inertBackground closeOnEscape>
      <header><ListChecksIcon size={20} /><h2 id={id}>Background agents</h2>
        <button type="button" className={styles.close} aria-label="Close" onClick={() => setOpen(false)}><XIcon size={16} /></button>
      </header>
      <label className={styles.preference}>
        <input type="checkbox" checked={review} onChange={event => onReview(event.target.checked)} />
        Review future builds before saving this session
      </label>
      <div className={styles.list}>
        {!turns.length && <p>No agent runs yet.</p>}
        {turns.slice(-12).reverse().map(run => {
          const active = run.id === activeId;
          const agent = run.options.agentId;
          const steps = run.steps ?? [];
          const status = runStatus(run, active);
          return <details key={run.id} className={styles.run}>
            <summary>
              {agent ? <AgentIcon id={agent} size={18} /> : <ListChecksIcon size={18} />}
              <span><b>{run.message}</b>
                <small>{[agent && workbenchAgents[agent], run.pageName, active ? stage : run.revision && 'v' + run.revision].filter(Boolean).join(' · ')}</small>
              </span>
              {active && <ThinkingLoader />}
              <small role="status" data-state={status}>{status}</small><CaretRightIcon size={14} />
            </summary>
            <div className={styles.detail}>
              {steps.map(step => <div key={step.id}>{step.label} {step.file}</div>)}
              {run.response && <p>{run.response}</p>}
            </div>
          </details>;
        })}
      </div>
    </Dialog>}
  </>;
}

type Files = Record<string, string>;
type Request = {
  page: string;
  before: Files;
  after: Files;
  resolve: (allow: boolean) => void;
};

// Only the Page snapshot is pending. The provider has already completed its tools.
export function usePageApproval() {
  const [enabled, setEnabled] = useState(false);
  const [request, setRequest] = useState<Request | null>(null);
  function ask(page: string, before: Files, after: Files, signal: AbortSignal) {
    return new Promise<boolean>(resolve => {
      if (signal.aborted) return resolve(false);
      const abort = () => finish(false);
      function finish(allow: boolean) {
        signal.removeEventListener('abort', abort);
        setRequest(null);
        resolve(allow);
      }
      signal.addEventListener('abort', abort, { once: true });
      setRequest({ page, before, after, resolve: finish });
    });
  }
  return { enabled, setEnabled, ask, dialog: request && <ToolApproval {...request} /> };
}

export function ToolApproval({ page, before, after, resolve }: Request) {
  const id = useId();
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(path => before[path] !== after[path]);
  return <Dialog role="alertdialog" ariaLabelledBy={id} ariaDescribedBy={id + '-page'} inertBackground closeOnEscape
    closeOnBackdrop={false} className={styles.panel} onClose={() => resolve(false)}>
    <header><ShieldCheckIcon size={20} /><h2 id={id}>Save Page changes?</h2></header>
    <p id={id + '-page'}>{page} · {paths.length} {paths.length === 1 ? 'file' : 'files'} changed</p>
    <div className={styles.list}>
      {paths.map((path, index) => <details key={path} open={index === 0} className={styles.run}>
        <summary><FileCodeIcon size={17} /><span>{path}</span><small>{!Object.hasOwn(after, path) ? 'Delete' : !Object.hasOwn(before, path) ? 'Add' : 'Edit'}</small><CaretRightIcon size={14} /></summary>
        <FilePreview path={path} before={before[path]} after={after[path]} />
      </details>)}
    </div>
    <footer>
      <button type="button" autoFocus className={styles.secondary} onClick={() => resolve(false)}><XIcon size={15} />Deny</button>
      <button type="button" className={styles.primary} onClick={() => resolve(true)}><CheckIcon size={15} />Approve and save</button>
    </footer>
  </Dialog>;
}

function FilePreview({ path, before, after }: { path: string; before?: string; after?: string }) {
  const [original, setOriginal] = useState(after === undefined);
  return <div className={styles.detail}>
    {before !== undefined && after !== undefined && <button type="button" className={styles.secondary}
      onClick={() => setOriginal(!original)}>{original ? 'Show proposed' : 'Show original'}</button>}
    <p>{original ? 'Original' : 'Proposed'} · {path}</p>
    <pre tabIndex={0}>{(original ? before : after) || '(empty file)'}</pre>
  </div>;
}
