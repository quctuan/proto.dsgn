'use client';

import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { StarIcon } from '@phosphor-icons/react/dist/ssr/Star';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AgentInfo } from '@open-design/contracts';
import { ModelMark } from './model-mark';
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

const FAVORITES_STORAGE_KEY = 'proto.dsgn:favorite-models:v1';

type RailTab = 'favorites' | WorkbenchAgentId;

type FavoriteEntry = {
  agentId: WorkbenchAgentId;
  modelId: string;
};

type ModelRow = {
  key: string;
  agentId: WorkbenchAgentId;
  modelId: string;
  label: string;
  providerLabel: string;
  duplicateId?: boolean;
};

function favKey(agentId: WorkbenchAgentId, modelId: string): string {
  return `${agentId}::${modelId}`;
}

function readStoredFavorites(): FavoriteEntry[] | null {
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(
      (entry): entry is FavoriteEntry =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        isWorkbenchAgent((entry as FavoriteEntry).agentId) &&
        typeof (entry as FavoriteEntry).modelId === 'string',
    );
  } catch {
    return null;
  }
}

function writeStoredFavorites(entries: FavoriteEntry[]): void {
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Storage access is optional.
  }
}

type Props = {
  id: string;
  trigger: RefObject<HTMLButtonElement>;
  agents: AgentInfo[] | null;
  cloud?: boolean;
  value: WorkbenchModelChoice;
  onChange: (value: WorkbenchModelChoice) => void;
  onClose: () => void;
  renderConnection: (id: WorkbenchAgentId) => ReactNode;
};

export function WorkbenchModelPicker({
  id,
  trigger,
  agents,
  cloud = false,
  value,
  onChange,
  onClose,
  renderConnection,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const selectedOptions = getWorkbenchModelOptions(agents, value);
  const serviceTiers = selectedOptions.serviceTiers.filter(tier => tier.id !== 'default');
  const hasOptions = workbenchAgentStatus(agents, value.agentId) === 'ready' &&
    (selectedOptions.reasoning.length > 0 || serviceTiers.length > 0);
  const modelLabel = selectedOptions.model?.label ?? workbenchAgents[value.agentId];

  const providers = useMemo(() => {
    const all = Object.entries(workbenchAgents) as Array<[WorkbenchAgentId, string]>;
    const hasApi = agents ? agents.some(item => item.id === 'api') : cloud;
    return all.filter(([key]) => key !== 'api' || hasApi);
  }, [agents, cloud]);

  // Build default favorites once if user hasn't customized yet (top models from ready providers).
  const defaultFavorites = useMemo<FavoriteEntry[]>(() => {
    const seeded: FavoriteEntry[] = [];
    for (const [providerId] of providers) {
      if (workbenchAgentStatus(agents, providerId) !== 'ready') continue;
      const { models } = getWorkbenchModelOptions(agents, defaultWorkbenchModel(providerId));
      if (models.length > 0) {
        for (const item of models.slice(0, 4)) {
          seeded.push({ agentId: providerId, modelId: item.id });
        }
      } else {
        seeded.push({ agentId: providerId, modelId: '' });
      }
    }
    return seeded.slice(0, 6);
  }, [agents, providers]);

  const [storedFavorites, setStoredFavorites] = useState<FavoriteEntry[] | null>(() => readStoredFavorites());
  const favorites = storedFavorites ?? defaultFavorites;
  const favoriteSet = useMemo(() => new Set(favorites.map((f) => favKey(f.agentId, f.modelId))), [favorites]);

  const [activeTab, setActiveTab] = useState<RailTab>(() =>
    favorites.length > 0 && favorites.some((f) => f.agentId === value.agentId && f.modelId === value.modelId)
      ? 'favorites'
      : value.agentId,
  );
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const activeProvider: WorkbenchAgentId = activeTab === 'favorites' ? value.agentId : activeTab;
  const providerReady = activeTab === 'favorites' || workbenchAgentStatus(agents, activeProvider) === 'ready';

  const allReadyRows = useMemo<ModelRow[]>(() => {
    const rows: ModelRow[] = [];
    for (const [providerId, providerLabel] of providers) {
      if (workbenchAgentStatus(agents, providerId) !== 'ready') continue;
      const { models } = getWorkbenchModelOptions(agents, defaultWorkbenchModel(providerId));
      const list = [{ id: '', label: 'Auto' }, ...models];
      for (const item of list) {
        const duplicateId = models.some((other) => other.id !== item.id && other.label === item.label);
        rows.push({
          key: favKey(providerId, item.id),
          agentId: providerId,
          modelId: item.id,
          label: item.id ? item.label : `${providerLabel} · Auto`,
          providerLabel,
          duplicateId,
        });
      }
    }
    return rows;
  }, [agents, providers]);

  const searchText = query.trim().toLowerCase();

  const visibleRows = useMemo<ModelRow[]>(() => {
    if (searchText) {
      return allReadyRows.filter((row) =>
        `${row.label} ${row.modelId} ${row.providerLabel}`.toLowerCase().includes(searchText),
      );
    }
    if (activeTab === 'favorites') {
      const out: ModelRow[] = [];
      for (const fav of favorites) {
        if (workbenchAgentStatus(agents, fav.agentId) !== 'ready') continue;
        const providerLabel = workbenchAgents[fav.agentId];
        const { models } = getWorkbenchModelOptions(agents, defaultWorkbenchModel(fav.agentId));
        if (!fav.modelId) {
          out.push({
            key: favKey(fav.agentId, ''),
            agentId: fav.agentId,
            modelId: '',
            label: `${providerLabel} · Auto`,
            providerLabel,
          });
          continue;
        }
        const match = models.find((m) => m.id === fav.modelId);
        if (!match) continue;
        const duplicateId = models.some((other) => other.id !== match.id && other.label === match.label);
        out.push({
          key: favKey(fav.agentId, match.id),
          agentId: fav.agentId,
          modelId: match.id,
          label: match.label,
          providerLabel,
          duplicateId,
        });
      }
      return out;
    }

    if (workbenchAgentStatus(agents, activeTab) !== 'ready') return [];
    const providerLabel = workbenchAgents[activeTab];
    const { models } = getWorkbenchModelOptions(agents, defaultWorkbenchModel(activeTab));
    const list = models.length > 0 ? [...models, { id: '', label: 'Auto' }] : [{ id: '', label: 'Auto' }];
    return list.map<ModelRow>((item) => ({
      key: favKey(activeTab, item.id),
      agentId: activeTab,
      modelId: item.id,
      label: item.id ? item.label : 'Auto',
      providerLabel,
      duplicateId: item.id ? models.some((other) => other.id !== item.id && other.label === item.label) : false,
    }));
  }, [activeTab, agents, allReadyRows, favorites, searchText]);

  useEffect(() => {
    const selectedIdx = visibleRows.findIndex(
      (row) => row.agentId === value.agentId && row.modelId === value.modelId,
    );
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : 0);
  }, [visibleRows, value.agentId, value.modelId]);

  useLayoutEffect(() => {
    const panel = dialog.current;
    const anchor = trigger.current;
    if (!panel || !anchor) return;
    function place() {
      if (!panel || !anchor) return;
      const rect = anchor.getBoundingClientRect();
      const width = Math.min(hasOptions ? 620 : 430, window.innerWidth - 24);
      const edge = Math.max(12, Math.min(window.innerWidth - 12, rect.right));
      const aboveSpace = rect.top - 20;
      const belowSpace = window.innerHeight - rect.bottom - 20;
      const above = aboveSpace >= 300 || aboveSpace >= belowSpace;
      const space = above ? aboveSpace : belowSpace;
      Object.assign(panel.style, {
        width: `${width}px`,
        maxHeight: `${Math.max(1, Math.min(460, space))}px`,
        right: `${Math.max(12, Math.min(window.innerWidth - width - 12, window.innerWidth - edge))}px`,
        top: above ? '' : `${rect.bottom + 8}px`,
        bottom: above ? `${window.innerHeight - rect.top + 8}px` : '',
      });
    }
    place();
    if (!panel.open) {
      panel.showModal();
      search.current?.focus({ preventScroll: true });
    }
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
    };
  }, [hasOptions, trigger]);

  useLayoutEffect(() => {
    if (document.activeElement === search.current) {
      dialog.current?.querySelector('[data-highlighted="true"]')?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [highlightedIndex, activeTab, searchText]);

  function close() {
    dialog.current?.close();
    onClose();
    trigger.current?.focus();
  }

  function selectRow(row: ModelRow, shouldClose = true) {
    const changed = value.agentId !== row.agentId || value.modelId !== row.modelId;
    if (changed) {
      onChange({ ...defaultWorkbenchModel(row.agentId), modelId: row.modelId });
    }
    if (shouldClose) close();
  }

  function toggleFavorite(agentId: WorkbenchAgentId, modelId: string) {
    const key = favKey(agentId, modelId);
    const base = storedFavorites ?? defaultFavorites;
    const exists = base.some((f) => favKey(f.agentId, f.modelId) === key);
    const next = exists
      ? base.filter((f) => favKey(f.agentId, f.modelId) !== key)
      : [...base, { agentId, modelId }];
    setStoredFavorites(next);
    writeStoredFavorites(next);
  }

  return (
    <dialog
      ref={dialog}
      id={id}
      className={styles.picker}
      aria-label="Agent and model"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) close();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.target === search.current && event.key === 'ArrowDown' && visibleRows.length > 0) {
          event.preventDefault();
          setHighlightedIndex((idx) => (idx + 1) % visibleRows.length);
        } else if (event.target === search.current && event.key === 'ArrowUp' && visibleRows.length > 0) {
          event.preventDefault();
          setHighlightedIndex((idx) => (idx - 1 + visibleRows.length) % visibleRows.length);
        } else if (event.key === 'Enter' && visibleRows[highlightedIndex]) {
          if (document.activeElement === search.current) {
            event.preventDefault();
            selectRow(visibleRows[highlightedIndex]!, true);
          }
        } else if (
          activeTab === 'favorites' &&
          !searchText &&
          (event.metaKey || event.ctrlKey) &&
          /^[1-9]$/.test(event.key)
        ) {
          const idx = Number(event.key) - 1;
          if (visibleRows[idx]) {
            event.preventDefault();
            selectRow(visibleRows[idx]!, true);
          }
        }
      }}
    >
      <div className={styles.content} data-options={hasOptions || undefined}>
        <div className={styles.rail} role="tablist" aria-label="Model providers">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'favorites'}
            aria-label="Favorites"
            title="Favorites"
            className={styles.railButton}
            onClick={() => {
              setActiveTab('favorites');
              setQuery('');
            }}
          >
            <StarIcon
              size={18}
              weight={activeTab === 'favorites' ? 'fill' : 'regular'}
              aria-hidden="true"
            />
          </button>
          <span className={styles.railDivider} aria-hidden="true" />
          {providers.map(([key, name]) => {
            const status = workbenchAgentStatus(agents, key);
            return (
              <button
                type="button"
                role="tab"
                key={key}
                aria-selected={activeTab === key}
                aria-label={name}
                title={status === 'ready' ? `${name} · Connected` : name}
                className={styles.railButton}
                data-ready={status === 'ready' ? 'true' : undefined}
                onClick={() => {
                  setActiveTab(key);
                  setQuery('');
                }}
              >
                <ModelMark agent={key} size={18} />
                {status === 'ready' && <i className={styles.readyDot} aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        <div className={styles.main}>
          <div className={styles.providerHeader}>
            <strong>{searchText ? 'Results' : activeTab === 'favorites' ? 'Favorites' : workbenchAgents[activeTab]}</strong>
            {providerReady && <span>{visibleRows.length}</span>}
            <label className={styles.search}>
              <MagnifyingGlassIcon size={16} aria-hidden="true" />
              <input
                type="search"
                ref={search}
                data-focus-surface="parent"
                aria-label="Search models"
                placeholder="Search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          </div>

          <div
            className={styles.modelList}
            role="listbox"
            aria-label={
              searchText
                ? 'Matching models'
                : activeTab === 'favorites'
                  ? 'Favorite models'
                  : `${workbenchAgents[activeTab]} models`
            }
          >
            {!searchText && !providerReady ? (
              <div className={styles.connectionState}>{renderConnection(activeProvider)}</div>
            ) : visibleRows.length === 0 ? (
              <p className={styles.emptyState}>
                {searchText
                  ? 'No matching models.'
                  : activeTab === 'favorites'
                    ? 'Star models from a provider tab to pin them here.'
                    : 'No models available.'}
              </p>
            ) : (
              visibleRows.map((row, index) => {
                const selected = value.agentId === row.agentId && value.modelId === row.modelId;
                const starred = favoriteSet.has(row.key);
                const shortcut =
                  activeTab === 'favorites' && !searchText && index < 9 ? `⌘${index + 1}` : null;
                return (
                  <div
                    key={row.key}
                    className={styles.modelRow}
                    data-selected={selected ? 'true' : undefined}
                    data-highlighted={index === highlightedIndex ? 'true' : undefined}
                    onMouseEnter={() => setHighlightedIndex(index)}
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      title={`${row.label} · ${row.providerLabel}`}
                      className={styles.modelSelect}
                      onClick={() => selectRow(row, true)}
                    >
                      <span className={styles.modelIcon} aria-hidden="true">
                        <ModelMark agent={row.agentId} model={row.modelId} />
                      </span>
                      <span className={styles.modelName}>
                        {row.label}
                        {row.duplicateId && <small className={styles.modelIdHint}>{row.modelId}</small>}
                      </span>
                    </button>

                    <div className={styles.rowTrailing}>
                      <button
                        type="button"
                        className={styles.starBtn}
                        data-starred={starred ? 'true' : undefined}
                        aria-label={starred ? `Remove ${row.label} from favorites` : `Star ${row.label}`}
                        title={starred ? 'Remove from favorites' : 'Add to favorites'}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleFavorite(row.agentId, row.modelId);
                        }}
                      >
                        <StarIcon size={14} weight={starred ? 'fill' : 'regular'} aria-hidden="true" />
                      </button>
                      {shortcut && <kbd className={styles.shortcut}>{shortcut}</kbd>}
                      {selected && (
                        <span className={styles.checkSlot} aria-hidden="true">
                          <CheckIcon size={14} />
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

        </div>
        {hasOptions && (
          <aside className={styles.modelOptions} aria-label="Model options">
            <ModelOptionsGroup label="Reasoning" modelLabel={modelLabel} value={value.reasoning}
              options={selectedOptions.reasoning} onChange={reasoning => onChange({ ...value, reasoning })} />
            <ModelOptionsGroup label="Speed" defaultLabel="Standard" value={value.serviceTier}
              options={serviceTiers}
              onChange={serviceTier => onChange({ ...value, serviceTier })} />
          </aside>
        )}
      </div>
    </dialog>
  );
}

function ModelOptionsGroup({ label, defaultLabel = 'Default', modelLabel, options, value, onChange }: {
  label: string;
  defaultLabel?: string;
  modelLabel?: string;
  options: { id: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  if (!options.length) return null;
  const selected = options.some(item => item.id === value) ? value : '';
  return (
    <section className={styles.optionGroup} aria-label={label}>
      <header className={styles.optionHeader}>
        <h3>{label}</h3>
        {modelLabel && <span title={modelLabel}>{modelLabel}</span>}
      </header>
      {[{ id: '', label: defaultLabel }, ...options].map(item => (
        <button key={item.id || 'default'} type="button" aria-pressed={selected === item.id} onClick={() => onChange(item.id)}>
          <span>{item.label}</span>
          {selected === item.id && <CheckIcon size={15} aria-hidden="true" />}
        </button>
      ))}
    </section>
  );
}
