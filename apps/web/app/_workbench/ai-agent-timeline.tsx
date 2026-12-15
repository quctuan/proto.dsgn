'use client';

import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { CaretRightIcon } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { ThinkingLoader } from './agent-activity';
import { FileCodeIcon } from '@phosphor-icons/react/dist/ssr/FileCode';
import { GitCommitIcon } from '@phosphor-icons/react/dist/ssr/GitCommit';
import { HammerIcon } from '@phosphor-icons/react/dist/ssr/Hammer';
import { LightbulbIcon } from '@phosphor-icons/react/dist/ssr/Lightbulb';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { WrenchIcon } from '@phosphor-icons/react/dist/ssr/Wrench';
import { useState } from 'react';
import type { BridgeTraceEvent } from '../../src/runtime/local-ai-bridge';
import styles from './ai-agent-timeline.module.css';

export type AgentTraceStep = BridgeTraceEvent;

export function mergeAgentTrace(steps: readonly AgentTraceStep[], next: AgentTraceStep): AgentTraceStep[] {
  const index = steps.findIndex((item) => item.id === next.id);
  if (index !== -1) {
    return steps.map((item, i) => (i === index ? { ...item, ...next } : item));
  }
  // Avoid duplicate placeholder "Thinking" rows when local seed and stream start both fire
  if (next.kind === 'thought' && !next.detail) {
    const existingThought = steps.findIndex((item) => item.kind === 'thought' && !item.detail);
    if (existingThought !== -1) {
      return steps.map((item, i) => (i === existingThought ? { ...item, ...next } : item));
    }
  }
  const settled = steps.map((item) =>
    item.status === 'running' && item.kind === next.kind ? { ...item, status: 'done' as const } : item,
  );
  return [...settled, next];
}

function StepIcon({ step }: { step: AgentTraceStep }) {
  if (step.status === 'running') {
    return <ThinkingLoader />;
  }
  switch (step.kind) {
    case 'thought':
      return <LightbulbIcon size={13} aria-hidden="true" />;
    case 'explore':
      return <MagnifyingGlassIcon size={13} aria-hidden="true" />;
    case 'write':
    case 'edit':
      return <HammerIcon size={13} aria-hidden="true" />;
    default:
      return <WrenchIcon size={13} aria-hidden="true" />;
  }
}

function stepDisplayLabel(step: AgentTraceStep): string {
  return step.status === 'running' && step.kind === 'thought' && /^thinking[.…]*$/i.test(step.label)
    ? 'Reasoning…'
    : step.label;
}

function TraceRow({ step }: { step: AgentTraceStep }) {
  const [expanded, setExpanded] = useState(false);
  // Raw reasoning text is never expanded inline: thought rows stay a plain
  // label even inside the expanded timeline, so chain-of-thought dumps
  // cannot flood the chat. Detail remains available for tool/file steps.
  const hasDetail = Boolean(step.detail && step.detail.trim()) && step.kind !== 'thought';
  const isRunning = step.status === 'running';
  const label = stepDisplayLabel(step);

  return (
    <li className={styles.stepItem} data-kind={step.kind} data-status={step.status}>
      <div className={styles.stepHeader}>
        <span className={styles.stepIcon}>
          <StepIcon step={step} />
        </span>
        {hasDetail ? (
          <button
            type="button"
            className={styles.stepToggle}
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
          >
            <span className={styles.stepLabel} data-running={isRunning || undefined}>
              {label}
            </span>
            <CaretRightIcon
              size={11}
              className={styles.caret}
              data-open={expanded || undefined}
              aria-hidden="true"
            />
          </button>
        ) : (
          <span className={styles.stepLabel} data-running={isRunning || undefined}>
            {label}
          </span>
        )}
      </div>

      {step.file && (
        <div className={styles.fileSubline}>
          <FileCodeIcon size={12} aria-hidden="true" />
          <span>{step.status === 'running' ? `Writing ${step.file}` : step.file}</span>
        </div>
      )}

      {expanded && hasDetail && (
        <p className={styles.stepDetail}>{step.detail}</p>
      )}
    </li>
  );
}

/**
 * Shadcn-style AI Chain of Thought & Tool Trace timeline for Workbench turns.
 * Displays live thinking, file exploration, and edit/write sub-steps cleanly.
 */
export function AgentChainOfThought({
  steps,
  running = false,
}: {
  steps: readonly AgentTraceStep[];
  running?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!steps.length) return null;
  const displaySteps = running
    ? steps
    : steps.map((step) => (step.status === 'running' ? { ...step, status: 'done' as const } : step));

  // Collapsed by default: a long turn used to render every thought, explore,
  // and write step as its own row, flooding the chat with intermediate
  // reasoning. Now the timeline is one summary line (current activity while
  // running) and the full step list is one toggle away.
  const activeStep = [...displaySteps].reverse().find((step) => step.status === 'running')
    ?? displaySteps[displaySteps.length - 1];
  const summaryLabel = running
    ? (activeStep ? stepDisplayLabel(activeStep) : 'Working…')
    : `Agent · ${displaySteps.length} ${displaySteps.length === 1 ? 'step' : 'steps'}`;

  return (
    <div className={styles.chain} aria-label="Agent progress">
      <button
        type="button"
        className={styles.summaryToggle}
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <span className={styles.stepIcon}>
          {running ? <ThinkingLoader /> : <CheckCircleIcon size={13} weight="fill" aria-hidden="true" />}
        </span>
        <span className={styles.summaryLabel}>{summaryLabel}</span>
        {running && (
          <span className={styles.summaryMeta}>{displaySteps.length} {displaySteps.length === 1 ? 'step' : 'steps'}</span>
        )}
        <CaretRightIcon
          size={11}
          className={styles.caret}
          data-open={expanded || undefined}
          aria-hidden="true"
        />
      </button>
      {expanded && (
        <ul className={styles.stepList}>
          {displaySteps.map((step) => (
            <TraceRow key={step.id} step={step} />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Shadcn-style AI Checkpoint card linking to the revision created by an agent turn.
 */
export function AgentCheckpoint({
  revision,
  filesChanged,
  onOpen,
}: {
  revision: number;
  filesChanged?: number;
  onOpen: () => void;
}) {
  return (
    <button type="button" className={styles.checkpoint} onClick={onOpen}>
      <span className={styles.checkpointLeading}>
        <GitCommitIcon size={14} aria-hidden="true" />
        <strong>Checkpoint v{revision}</strong>
        {typeof filesChanged === 'number' && filesChanged > 0 && (
          <small>{filesChanged} {filesChanged === 1 ? 'file' : 'files'}</small>
        )}
      </span>
      <span className={styles.checkpointAction}>
        <CheckCircleIcon size={13} weight="fill" className={styles.doneIcon} aria-hidden="true" />
        <span>Open</span>
        <ArrowUpRightIcon size={13} aria-hidden="true" />
      </span>
    </button>
  );
}
