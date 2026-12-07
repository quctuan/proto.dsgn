'use client';

import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AgentInfo, AgentModelOption } from '@open-design/contracts';
import { AgentIcon } from '../../src/components/AgentIcon';
import {
  defaultWorkbenchModel,
  getWorkbenchModelOptions,
  isWorkbenchAgent,
  workbenchAgents,
  workbenchAgentStatus,
  type WorkbenchAgentId,
  type WorkbenchModelChoice,
} from './agent-options';
import styles from './workbench-model-picker.module.css';

type Props = {
  id: string;
  trigger: RefObject<HTMLButtonElement>;
  agents: AgentInfo[] | null;
  value: WorkbenchModelChoice;
  onChange: (value: WorkbenchModelChoice) => void;
  onClose: () => void;
  renderConnection: (id: WorkbenchAgentId) => ReactNode;
};

export function WorkbenchModelPicker({ id, trigger, agents, value, onChange, onClose, renderConnection }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [agentId, setAgentId] = useState(value.agentId);
  const [query, setQuery] = useState('');
  const choice = value.agentId === agentId ? value : defaultWorkbenchModel(agentId);
  const { models, model, reasoning, serviceTiers } = getWorkbenchModelOptions(agents, choice);
  const ready = workbenchAgentStatus(agents, agentId) === 'ready';
  const providers = Object.entries(workbenchAgents).filter(([id]) => (value.agentId === 'api') === (id === 'api'));
  const searchText = query.trim().toLowerCase();
  const visibleModels = [{ id: '', label: 'Auto' }, ...models]
    .filter(item => `${item.label} ${item.id} ${workbenchAgents[agentId]}`.toLowerCase().includes(searchText));

  useLayoutEffect(() => {
    const panel = dialog.current;
    const anchor = trigger.current;
    if (!panel || !anchor) return;
    function place() {
      if (!panel || !anchor) return;
      const rect = anchor.getBoundingClientRect();
      const width = Math.min(620, window.innerWidth - 24);
      const edge = Math.max(12, Math.min(window.innerWidth - 12, rect.right));
      const above = rect.top >= 320;
      const space = above ? rect.top - 20 : window.innerHeight - rect.bottom - 20;
      Object.assign(panel.style, {
        width: width + 'px',
        maxHeight: Math.max(200, space) + 'px',
        right: Math.max(12, Math.min(window.innerWidth - width - 12, window.innerWidth - edge)) + 'px',
        top: above ? '' : (rect.bottom + 8) + 'px',
        bottom: above ? (window.innerHeight - rect.top + 8) + 'px' : '',
      });
    }
    place();
    panel.showModal();
    search.current?.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
      panel.close();
    };
  }, [trigger]);

  function close() {
    dialog.current?.close();
    onClose();
    trigger.current?.focus();
  }

  function selectModel(next: AgentModelOption) {
    if (value.agentId === agentId && value.modelId === next.id) return;
    onChange({ ...defaultWorkbenchModel(agentId), modelId: next.id });
  }

  return (
    <dialog ref={dialog} id={id} className={styles.picker} aria-label="Agent and model"
      onCancel={event => { event.preventDefault(); close(); }}
      onClick={event => { if (event.target === dialog.current) close(); }}
      onKeyDown={event => event.stopPropagation()}>
      <div className={styles.content}>
        <div className={styles.rail} role="group" aria-label="Agents">
          {providers.map(([key, name]) => (
            <button type="button" key={key} aria-label={name} title={name} aria-pressed={key === agentId}
              onClick={() => {
                if (!isWorkbenchAgent(key)) return;
                setAgentId(key);
                setQuery('');
              }}>
              <AgentIcon id={key} size={20} />
            </button>
          ))}
        </div>
        <div className={styles.models}>
          <label className={styles.search}>
            <MagnifyingGlassIcon size={16} aria-hidden="true" />
            <input type="search" ref={search} data-focus-surface="parent" aria-label="Search models" placeholder="Search models…" value={query}
              onChange={event => setQuery(event.target.value)} />
          </label>
          <div className={styles.modelList} role="group" aria-label={`${workbenchAgents[agentId]} models`}>
            {!ready ? renderConnection(agentId) : visibleModels.length === 0 ? <p>No matching models.</p>
              : visibleModels.map(item => {
                const selected = value.agentId === agentId && value.modelId === item.id;
                const duplicateLabel = models.some(other => other.id !== item.id && other.label === item.label);
                return <button type="button" key={item.id || 'auto'} aria-pressed={selected} onClick={() => selectModel(item)}>
                  <span>{item.label}{duplicateLabel && <small>{item.id}</small>}</span>
                  {selected && <CheckIcon size={15} aria-hidden="true" />}
                </button>;
              })}
          </div>
        </div>
        {ready && reasoning.length > 0 && <div className={styles.reasoning} role="group" aria-label="Reasoning">
          <div className={styles.sectionHeading}><strong>Reasoning</strong><span title={model?.label}>{model?.label ?? 'Auto'}</span></div>
          {[{ id: '', label: 'Default' }, ...reasoning].map(item => (
            <button key={item.id || 'default'} type="button" aria-pressed={choice.reasoning === item.id}
              onClick={() => onChange({ ...choice, reasoning: item.id })}>
              <span>{item.label}</span>{choice.reasoning === item.id && <CheckIcon size={15} aria-hidden="true" />}
            </button>
          ))}
        </div>}
        <footer className={styles.footer}>
          {ready && serviceTiers.length > 0 && <div className={styles.speed} role="group" aria-label="Speed">
            {[{ id: '', label: 'Default' }, ...serviceTiers.filter(item => item.id !== 'default')].map(item => (
              <button key={item.id || 'default'} type="button" aria-pressed={choice.serviceTier === item.id}
                onClick={() => onChange({ ...choice, serviceTier: item.id })}>{item.label}</button>
            ))}
          </div>}
          <button type="button" aria-label="Close model picker" onClick={close}><XIcon size={16} aria-hidden="true" /></button>
        </footer>
      </div>
    </dialog>
  );
}
