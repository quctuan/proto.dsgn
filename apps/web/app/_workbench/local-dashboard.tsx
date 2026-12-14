'use client';

import { EyeTracker } from './EyeTracker';
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { ClockIcon } from '@phosphor-icons/react/dist/ssr/Clock';
import { DotsThreeIcon } from '@phosphor-icons/react/dist/ssr/DotsThree';
import { FileIcon } from '@phosphor-icons/react/dist/ssr/File';
import { FolderIcon } from '@phosphor-icons/react/dist/ssr/Folder';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { PlusIcon } from '@phosphor-icons/react/dist/ssr/Plus';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import type { WorkbenchProjectMutation, WorkbenchProjectSummary } from '@open-design/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ProtoWordmark } from '../../src/components/ProtoBrand';
import { createProject, deleteProject, duplicateProject, listProjects, patchProject, restoreProject, trashProject } from '../../src/state/projects';
import type { Project } from '../../src/types';
import { AccountMenu } from './account-menu';
import { probeCloudLocalBridge, readWorkbenchModel } from './agent-connection';
import { followCloudLink, navigateCloudLink } from './cloud-navigation';
import { ProjectMenuItems, type DashboardMenuItem } from './dashboard-menu';
import { editedTime, projectHref } from './dashboard-project-card';
import { initialFiles } from './fixture';
import { LocalProjectCover, loadLocalFiles } from './local-project-cover';
import { NewLocalProject } from './new-local-project';
import { PredictiveArc } from './predictive-arc';
import { ProjectMutationDialog } from './project-mutation-dialog';
import { fetchProjectFiles, writeProjectTextFile } from '../../src/providers/registry';
import { SharePreview } from './share-preview';
import { readProjectRecents, recordProjectVisit } from './project-recents';
import { ContextContent, ContextMenu, DropdownContent, DropdownMenu } from './proto-menu';
import { StarfieldButton } from './starfield-button';
import styles from './cloud-entry.module.css';

type LocalDashboardView = 'files' | 'recents' | 'trash';

const LOCAL_USER_KEY = 'local';
const ATLAS_ID = 'atlas';
const ATLAS_REAL_ID_KEY = 'proto.dsgn:atlas-real-project';

function readAtlasRealId(): string | undefined {
  try {
    return window.localStorage.getItem(ATLAS_REAL_ID_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

interface LocalProjectItem {
  id: string;
  title: string;
  updatedAt: string;
  entryFile?: string;
  trashedAt?: string;
  isSample?: boolean;
}

function toSummary(item: LocalProjectItem): WorkbenchProjectSummary {
  return {
    id: item.id,
    title: item.title,
    entry_file: 'index.html',
    updated_at: item.updatedAt,
    trashed_at: item.trashedAt ?? null,
  };
}

function normalizeSearch(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

export function LocalDashboard({
  onOpenAiAccounts,
}: {
  onOpenAiAccounts: () => void;
}) {
  const [projects, setProjects] = useState<Project[]>();
  const [trashedProjects, setTrashedProjects] = useState<Project[]>();
  const [atlasRealId, setAtlasRealId] = useState<string | undefined>(() => readAtlasRealId());
  const [trashLoad, setTrashLoad] = useState(0);
  const [view, setView] = useState<LocalDashboardView>('files');
  const [searchText, setSearchText] = useState('');
  const [selected, setSelected] = useState<string>();
  const [creatingProject, setCreatingProject] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [statusLeaving, setStatusLeaving] = useState(false);
  const [statusPaused, setStatusPaused] = useState(false);
  const [statusTick, setStatusTick] = useState(0);
  const [error, setError] = useState('');

  const showStatus = useCallback((message: string) => {
    setStatusLeaving(false);
    setStatus(message);
    if (message) setStatusTick((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!status || statusPaused) return;
    let clearTimer: number | undefined;
    const hideTimer = window.setTimeout(() => {
      setStatusLeaving(true);
      clearTimer = window.setTimeout(() => {
        setStatus('');
        setStatusLeaving(false);
      }, 170);
    }, 3200);
    return () => {
      window.clearTimeout(hideTimer);
      if (clearTimer !== undefined) window.clearTimeout(clearTimer);
    };
  }, [status, statusTick, statusPaused]);
  const [mutationDialog, setMutationDialog] = useState<{ item: LocalProjectItem; operation: 'rename' | 'delete'; anchor: HTMLElement }>();
  const [share, setShare] = useState<{ projectId: string; title: string; entry: string; files: Record<string, string>; previewHtml?: string; anchor: HTMLElement }>();
  const [now, setNow] = useState(Date.now);
  const [localAgentReady, setLocalAgentReady] = useState(false);

  const searchInput = useRef<HTMLInputElement>(null);
  const newProjectButton = useRef<HTMLButtonElement>(null);
  const restoreNewProjectFocus = useRef(false);

  useEffect(() => {
    if (!creatingProject && restoreNewProjectFocus.current) {
      restoreNewProjectFocus.current = false;
      newProjectButton.current?.focus();
    }
  }, [creatingProject]);
  const activeAgentId = readWorkbenchModel(false).agentId;

  useEffect(() => {
    const previous = document.title;
    document.title = 'Projects · proto.dsgn';
    return () => { document.title = previous; };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    const check = () => {
      void probeCloudLocalBridge(true)
        .then(({ agents }) => {
          if (active) {
            setLocalAgentReady(agents.some((agent) => agent.id === activeAgentId && agent.available && agent.authStatus === 'ok'));
          }
        })
        .catch(() => {
          if (active) setLocalAgentReady(false);
        });
    };
    check();
    window.addEventListener('focus', check);
    return () => {
      active = false;
      window.removeEventListener('focus', check);
    };
  }, [activeAgentId]);

  const loadProjects = useCallback(async () => {
    try {
      const list = await listProjects();
      setProjects(list);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load local projects.');
      setProjects([]);
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const loadTrashProjects = useCallback(async () => {
    try {
      setTrashedProjects(await listProjects({ trash: true }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load Trash.');
      setTrashedProjects([]);
    }
  }, []);

  useEffect(() => {
    if (view !== 'trash') return;
    void loadTrashProjects();
  }, [view, trashLoad, loadTrashProjects]);

  const allItems = useMemo<LocalProjectItem[]>(() => {
    const userItems: LocalProjectItem[] = (projects ?? []).map((item) => ({
      id: item.id,
      title: item.name || 'Untitled prototype',
      updatedAt: item.updatedAt ? new Date(item.updatedAt).toISOString() : new Date().toISOString(),
      entryFile: item.metadata?.entryFile,
    }));
    userItems.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    // Hide the fixture card once the sample has materialized into a real
    // project (by id or by the stored mapping) — otherwise every menu action
    // on the fixture would spawn another real copy.
    const sampleMaterialized = atlasRealId !== undefined
      || userItems.some((item) => item.title === 'Atlas Field Guide');
    return sampleMaterialized ? userItems : [
      ...userItems,
      {
        id: ATLAS_ID,
        title: 'Atlas Field Guide',
        updatedAt: new Date(now).toISOString(),
        isSample: true,
      },
    ];
  }, [projects, now, trashedProjects, atlasRealId]);

  const trashItems = useMemo<LocalProjectItem[]>(() => (trashedProjects ?? []).map((item) => ({
    id: item.id,
    title: item.name || 'Untitled prototype',
    updatedAt: item.updatedAt ? new Date(item.updatedAt).toISOString() : new Date().toISOString(),
    entryFile: item.metadata?.entryFile,
    trashedAt: item.trashedAt ? new Date(item.trashedAt).toISOString() : undefined,
  })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [trashedProjects]);

  const recentIds = useMemo(() => readProjectRecents(LOCAL_USER_KEY), [projects]);

  const visibleItems = useMemo(() => {
    const query = searchText.trim();
    if (view === 'trash') {
      if (!query) return trashItems;
      const needle = normalizeSearch(query);
      return trashItems.filter((item) => normalizeSearch(item.title).includes(needle));
    }
    if (query) {
      const needle = normalizeSearch(query);
      return allItems.filter((item) => normalizeSearch(item.title).includes(needle));
    }
    if (view === 'recents') {
      const ordered = recentIds.flatMap((id) => {
        const found = allItems.find((item) => item.id === id);
        return found ? [found] : [];
      });
      return ordered;
    }
    return allItems;
  }, [allItems, trashItems, searchText, view, recentIds]);

  function openItem(item: LocalProjectItem) {
    recordProjectVisit(LOCAL_USER_KEY, item.id);
    navigateCloudLink(projectHref(item.id));
  }

  // The Atlas sample is fixture content, not a daemon project. Menu actions
  // that need a real project (rename/duplicate/share/trash) materialize it
  // once — create the project and write the fixture files — then operate on
  // the real id like any other row.
  async function materializeSample(name: string): Promise<string> {
    const created = await createProject({ name, skillId: null, designSystemId: null });
    const projectId = created.project.id;
    const css = initialFiles['styles.css'] ?? '';
    const page = (fragment: string) =>
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css.replace(/<\/style/gi, '<\\/style')}</style></head><body>${fragment}</body></html>`;
    for (const [path, content] of Object.entries(initialFiles)) {
      const body = path.endsWith('.html') ? page(content) : content;
      const written = await writeProjectTextFile(projectId, path, body);
      if (!written) throw new Error(`Could not save the sample file ${path}.`);
    }
    setAtlasRealId(projectId);
    try {
      window.localStorage.setItem(ATLAS_REAL_ID_KEY, projectId);
    } catch {
      // Hiding the fixture also falls back to the materialized project title.
    }
    await loadProjects();
    return projectId;
  }

  async function resolveRealId(item: LocalProjectItem): Promise<string> {
    return item.isSample ? materializeSample(item.title) : item.id;
  }

  async function handleDuplicate(item: LocalProjectItem) {
    if (busy) return;
    setBusy(true);
    setError('');
    showStatus('');
    try {
      const realId = await resolveRealId(item);
      await duplicateProject(realId, { name: `${item.title} copy` });
      await loadProjects();
      showStatus('Project duplicated.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not duplicate project.');
    } finally {
      setBusy(false);
    }
  }

  async function handleMutate(item: LocalProjectItem, mutation: WorkbenchProjectMutation) {
    setError('');
    showStatus('');
    const realId = await resolveRealId(item);
    if (mutation.operation === 'rename') {
      const updated = await patchProject(realId, { name: mutation.title });
      if (!updated) throw new Error('Could not rename this project.');
      await loadProjects();
      showStatus('Project renamed.');
      return;
    }
    if (mutation.operation === 'delete') {
      await deleteProject(realId);
      await loadProjects();
      setTrashLoad((value) => value + 1);
      setSelected(undefined);
      showStatus('Project deleted.');
      return;
    }
    if (mutation.operation === 'trash') {
      await trashProject(realId);
      await loadProjects();
      setSelected(undefined);
      showStatus('Project moved to trash.');
      return;
    }
    if (mutation.operation === 'restore') {
      await restoreProject(realId);
      await loadProjects();
      setTrashLoad((value) => value + 1);
      setSelected(undefined);
      showStatus('Project restored.');
    }
  }

  async function runMutation(item: LocalProjectItem, mutation: WorkbenchProjectMutation) {
    try {
      await handleMutate(item, mutation);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update this project.');
    }
  }

  function copyProjectLink(item: LocalProjectItem) {
    const href = new URL(projectHref(item.id), window.location.origin).href;
    void (async () => {
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(href);
        showStatus('Project link copied.');
        setError('');
      } catch {
        setError('Could not copy the project link. Try again.');
      }
    })();
  }

  async function openShare(item: LocalProjectItem, anchor: HTMLElement) {
    if (busy) return;
    setBusy(true);
    setError('');
    showStatus('');
    try {
      const realId = await resolveRealId(item);
      const list = await fetchProjectFiles(realId);
      const files = await loadLocalFiles(realId);
      const isScreen = (path: string) => /\.(?:html?|[jt]sx)$/i.test(path);
      const entry = (item.entryFile && files[item.entryFile] ? item.entryFile : undefined)
        ?? (files['index.html'] ? 'index.html' : undefined)
        ?? list.find((file) => isScreen(file.path ?? file.name))?.path
        ?? Object.keys(files).find(isScreen);
      if (!entry || !files[entry]) throw new Error('This project has no saved preview to share.');
      // Share snapshots are standalone documents: inline linked stylesheets
      // so the shared page renders like the local preview.
      let previewHtml: string | undefined;
      if (/\.html?$/i.test(entry)) {
        const parsed = new DOMParser().parseFromString(files[entry]!, 'text/html');
        const dir = entry.includes('/') ? entry.slice(0, entry.lastIndexOf('/') + 1) : '';
        for (const link of parsed.querySelectorAll('link[rel="stylesheet"][href]')) {
          const href = link.getAttribute('href') ?? '';
          if (/^(?:https?:|data:|blob:|\/\/)/i.test(href)) continue;
          const target = href.startsWith('/') ? href.slice(1) : dir + href;
          const sheet = files[decodeURIComponent(target.split(/[?#]/)[0]!)];
          if (sheet === undefined) continue;
          const style = parsed.createElement('style');
          style.textContent = sheet.replace(/<\/style/gi, '<\\/style');
          link.replaceWith(style);
        }
        previewHtml = '<!doctype html>' + parsed.documentElement.outerHTML;
      }
      setShare({ projectId: realId, title: item.title, entry, files, previewHtml, anchor });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open sharing for this project.');
    } finally {
      setBusy(false);
    }
  }

  function itemSections(item: LocalProjectItem): DashboardMenuItem[][] {
    if (view === 'trash' || item.trashedAt) {
      return [
        [{ label: 'Restore', action: () => void runMutation(item, { operation: 'restore' }) }],
        [{ label: 'Permanently delete', action: (anchor) => setMutationDialog({ item, operation: 'delete', anchor }), danger: true }],
      ];
    }
    return [
      [{ label: 'Open', action: () => openItem(item) }],
      [
        { label: 'Copy link', action: () => copyProjectLink(item) },
        { label: 'Share', action: (anchor) => void openShare(item, anchor) },
        { label: 'Duplicate', action: () => void handleDuplicate(item) },
      ],
      [
        { label: 'Rename', action: (anchor) => setMutationDialog({ item, operation: 'rename', anchor }) },
        { label: 'Move to trash', action: () => void runMutation(item, { operation: 'trash' }), danger: true },
      ],
    ];
  }

  const heading = view === 'trash'
    ? 'Trash'
    : searchText.trim()
      ? 'Search results'
      : view === 'recents'
        ? 'Recently viewed'
        : 'Projects';

  if (creatingProject) {
    return <NewLocalProject
      onBack={created => {
        restoreNewProjectFocus.current = true;
        setCreatingProject(false);
        if (created) void loadProjects();
      }}
    />;
  }

  return (
    <div className={`${styles.workspace} ${styles.dashboardTheme} ${styles.dashboard}`}>
      <aside className={styles.sidebar} aria-label="Project sidebar">
        <a
          href="/"
          onClick={(event) => {
            followCloudLink(event);
            setSearchText('');
            setView('files');
          }}
          aria-label="Proto home"
          className={`${styles.brandLink} ${styles.sidebarBrand}`}
        >
          <ProtoWordmark size={20} fontSize={16} />
        </a>

        <nav className={styles.dashboardNav} aria-label="Projects">
          <div className={styles.projectSearch} role="search">
            <MagnifyingGlassIcon size={16} aria-hidden="true" />
            <input
              ref={searchInput}
              type="search"
              aria-label="Search projects"
              placeholder="Search projects"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && searchText) {
                  event.preventDefault();
                  setSearchText('');
                }
              }}
            />
            {searchText && (
              <button
                className={styles.clearSearch}
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchText('');
                  searchInput.current?.focus();
                }}
              >
                <XIcon size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            className={styles.navItem}
            aria-current={!searchText.trim() && view === 'recents' ? 'page' : undefined}
            onClick={() => {
              setSearchText('');
              setSelected(undefined);
              setView('recents');
            }}
          >
            <ClockIcon size={17} aria-hidden="true" />
            <span>Recents</span>
          </button>

          <button
            type="button"
            className={styles.navItem}
            aria-current={!searchText.trim() && view === 'files' ? 'page' : undefined}
            onClick={() => {
              setSearchText('');
              setSelected(undefined);
              setView('files');
            }}
          >
            <FileIcon size={17} aria-hidden="true" />
            <span>Projects</span>
          </button>

          <button
            type="button"
            className={styles.navItem}
            aria-current={!searchText.trim() && view === 'trash' ? 'page' : undefined}
            onClick={() => {
              setSearchText('');
              setSelected(undefined);
              setView('trash');
            }}
          >
            <TrashIcon size={17} aria-hidden="true" />
            <span>Trash</span>
          </button>
        </nav>

        <div className={styles.sidebarAccount}>
          <AccountMenu
            placement="sidebar"
            userName="Local"
            activeAgentId={activeAgentId}
            activeAgentReady={localAgentReady}
            onOpenAiAccounts={onOpenAiAccounts}
          />
        </div>
      </aside>

      <main
        className={styles.dashboardContent}
        aria-labelledby="local-dashboard-heading"
        onClick={(event) => {
          if (selected && !(event.target as Element | null)?.closest?.('[data-project-tile]')) {
            setSelected(undefined);
          }
        }}
      >
        <PredictiveArc className={styles.dashboardBackdrop} tone={view === 'trash' ? 'danger' : 'default'} />
        <header className={styles.dashboardTopbar}>
          <span>
            <FolderIcon size={16} aria-hidden="true" />
            <span>Local workspace</span>
          </span>
          <StarfieldButton
            ref={newProjectButton}
            disabled={busy}
            onClick={() => setCreatingProject(true)}
          >
            <PlusIcon size={17} aria-hidden="true" />
            <span>New project</span>
          </StarfieldButton>
        </header>

        <div className={styles.dashboardBody} data-has-mascot="">
          <h1 id="local-dashboard-heading" className={styles.headingTitle}>{heading}</h1>

          {error && <p className={styles.alertBox} role="alert">{error}</p>}

          {!projects || (view === 'trash' && !trashedProjects) ? (
            <div className={styles.projectsGrid} role="status" aria-label="Loading projects">
              {[0, 1, 2].map((key) => (
                <div key={key} className={styles.projectCard} aria-hidden="true">
                  <div className={styles.projectCover} />
                  <div className={styles.projectSkeleton} />
                </div>
              ))}
            </div>
          ) : visibleItems.length === 0 ? (
            <div className={styles.emptyCard} role="status">
              {searchText.trim()
                ? 'No matching projects.'
                : view === 'trash'
                  ? 'Trash is empty.'
                  : 'No recently viewed projects.'}
            </div>
          ) : (
            <ul className={styles.projectsGrid} aria-label={heading}>
              {visibleItems.map((item) => (
                <LocalProjectCard
                  key={item.id}
                  item={item}
                  now={now}
                  selected={selected === item.id}
                  sections={itemSections(item)}
                  onSelect={() => setSelected(item.id)}
                  onOpen={() => openItem(item)}
                />
              ))}
            </ul>
          )}
        </div>
        <div
          className={styles.dashboardMascotStage}
          data-projects-mascot=""
          data-tone={view === 'trash' ? 'danger' : undefined}
        >
          <span className={styles.dashboardMascotAura} aria-hidden="true" />
          <EyeTracker
            placement="bottom-center"
            tone={view === 'trash' ? 'danger' : 'default'}
            jumpKey={view}
            size={212}
            follow={40}
            eyeScale={1.28}
            within="body"
          />
          <span className={styles.dashboardMascotSeam} aria-hidden="true" />
        </div>
        {status && (
          <div
            key={statusTick}
            className={styles.dashboardToast}
            data-leaving={statusLeaving ? '' : undefined}
            role="status"
            aria-live="polite"
            onPointerEnter={() => setStatusPaused(true)}
            onPointerLeave={() => setStatusPaused(false)}
          >
            <CheckCircleIcon size={15} weight="fill" aria-hidden="true" className={styles.dashboardToastIcon} />
            <span>{status}</span>
          </div>
        )}
      </main>

      {mutationDialog && (
        <ProjectMutationDialog
          project={toSummary(mutationDialog.item)}
          operation={mutationDialog.operation}
          onSubmit={(mutation) => handleMutate(mutationDialog.item, mutation)}
          onClose={() => {
            setMutationDialog(undefined);
            if (mutationDialog.anchor.isConnected) mutationDialog.anchor.focus();
          }}
        />
      )}

      {share && (
        <SharePreview
          mode="local"
          project={share.projectId}
          projectTitle={share.title}
          revision={1}
          entry={share.entry}
          files={share.files}
          previewHtml={share.previewHtml}
          disabled={false}
          onClose={() => {
            setShare(undefined);
            if (share.anchor.isConnected) share.anchor.focus();
          }}
        />
      )}
    </div>
  );
}

function LocalProjectCard({
  item,
  now,
  selected,
  sections,
  onSelect,
  onOpen,
}: {
  item: LocalProjectItem;
  now: number;
  selected: boolean;
  sections: DashboardMenuItem[][];
  onSelect: () => void;
  onOpen: () => void;
}) {
  const tile = useRef<HTMLLIElement>(null);
  const actionTrigger = useRef<HTMLButtonElement>(null);
  const interactedOutside = useRef(false);
  const href = projectHref(item.id);
  const trashed = Boolean(item.trashedAt);
  const actionLabel = `Actions for ${item.title}`;
  const getCard = () => tile.current?.querySelector<HTMLElement>('[data-project-card]') ?? null;

  const details = (
    <>
      <LocalProjectCover
        projectId={item.id}
        entryFile={item.entryFile}
        updatedAt={item.updatedAt}
        trashed={trashed}
        isSample={item.isSample}
      />
      <span className={styles.projectCardInfo}>
        <span className={styles.projectCardTop}>
          <span className={styles.projectTitle} title={item.title}>{item.title}</span>
          {!trashed && <ArrowUpRightIcon size={15} aria-hidden="true" className={styles.projectArrow} />}
        </span>
        <span className={styles.projectMeta}>
          {item.isSample ? 'Sample prototype' : editedTime(item.updatedAt, now)}
        </span>
      </span>
    </>
  );

  function keyboardMenu(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    event.currentTarget.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, clientX: left, clientY: bottom,
    }));
  }

  return (
    <li ref={tile} data-project-tile="" className={styles.projectTile} data-selected={selected || undefined}>
      <ContextMenu.Root modal={false} onOpenChange={(open) => { if (open) onSelect(); }}>
        <ContextMenu.Trigger asChild>
          {trashed ? (
            <button
              type="button"
              data-project-card=""
              className={styles.projectCard}
              aria-pressed={selected}
              aria-label={selected ? `${item.title}, selected` : item.title}
              onClick={onSelect}
              onKeyDown={keyboardMenu}
            >
              {details}
            </button>
          ) : (
            <a
              href={href}
              data-project-card=""
              className={styles.projectCard}
              aria-current={selected ? 'true' : undefined}
              aria-label={selected ? `${item.title}, selected` : item.title}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
                event.preventDefault();
                onSelect();
              }}
              onDoubleClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
                event.preventDefault();
                onOpen();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  onOpen();
                  return;
                }
                keyboardMenu(event);
              }}
            >
              {details}
            </a>
          )}
        </ContextMenu.Trigger>
        <ContextContent
          aria-label={actionLabel}
          onInteractOutside={() => { interactedOutside.current = true; }}
          onCloseAutoFocus={(event) => {
            if (!interactedOutside.current && document.activeElement === document.body) {
              event.preventDefault();
              getCard()?.focus({ preventScroll: true });
            }
            interactedOutside.current = false;
          }}
        >
          <ProjectMenuItems
            sections={sections}
            getAnchor={() => tile.current?.querySelector<HTMLElement>('[data-project-card]') ?? null}
            primitives={ContextMenu}
          />
        </ContextContent>
      </ContextMenu.Root>

      <DropdownMenu.Root modal={false} onOpenChange={(open) => { if (open) onSelect(); }}>
        <DropdownMenu.Trigger asChild>
          <button
            ref={actionTrigger}
            type="button"
            className={styles.projectActions}
            aria-label={actionLabel}
          >
            <DotsThreeIcon size={18} weight="bold" aria-hidden="true" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownContent align="end" aria-label={actionLabel}>
          <ProjectMenuItems
            sections={sections}
            getAnchor={() => actionTrigger.current}
            primitives={DropdownMenu}
          />
        </DropdownContent>
      </DropdownMenu.Root>
    </li>
  );
}
