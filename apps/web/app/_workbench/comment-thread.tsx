'use client';

import { ArrowUpIcon as ArrowUp } from '@phosphor-icons/react/dist/ssr/ArrowUp';
import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { FunnelSimpleIcon as ListFilter } from '@phosphor-icons/react/dist/ssr/FunnelSimple';
import { LinkSimpleIcon as Link2 } from '@phosphor-icons/react/dist/ssr/LinkSimple';
import { DotsThreeIcon as MoreHorizontal } from '@phosphor-icons/react/dist/ssr/DotsThree';
import { PencilSimpleIcon as Pencil } from '@phosphor-icons/react/dist/ssr/PencilSimple';
import { SmileyIcon as SmilePlus } from '@phosphor-icons/react/dist/ssr/Smiley';
import { TrashIcon as Trash2 } from '@phosphor-icons/react/dist/ssr/Trash';
import { ChatCircleIcon as MessageCircle } from '@phosphor-icons/react/dist/ssr/ChatCircle';
import { ChatCircleDotsIcon as MessageSquarePlus } from '@phosphor-icons/react/dist/ssr/ChatCircleDots';
import { ArrowCounterClockwiseIcon as RotateCcw } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { MagnifyingGlassIcon as Search } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { XIcon as X } from '@phosphor-icons/react/dist/ssr/X';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { screenName, type Screen } from './fixture';
import styles from './comment-thread.module.css';
import { BeuiInput } from './beui-input';

type Point = { x: number; y: number };
type Reply = { id: number; body: string; createdAt: number; liked?: boolean; resolved?: boolean };
export type CommentThread = Point & {
  id: number;
  screen: Screen;
  revision: number;
  body: string;
  replies: Reply[];
  resolved: boolean;
  liked?: boolean;
  viewport?: Point;
  canvasPoint?: Point;
};

export type CommentActions = {
  onEdit: (id: number, body: string, replyId?: number) => void;
  onDelete: (id: number, replyId?: number) => void;
  onReact: (id: number, replyId?: number) => void;
  onReply: (id: number, body: string) => void;
  onResolve: (id: number, replyId?: number) => void;
  onAddToChat: (body: string) => void;
};

const timeFormat = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' });

export function CommentAvatar() {
  return <span className={styles.avatar} aria-hidden="true">Y</span>;
}

function CommentMessage({ threadId, replyId, body, createdAt, location, liked, resolved, actions }: {
  threadId: number;
  replyId?: number;
  body: string;
  createdAt: number;
  location?: string;
  liked?: boolean;
  resolved?: boolean;
  actions: CommentActions;
}) {
  const [edit, setEdit] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  function closeMenu(target: HTMLElement) {
    const menu = target.closest('details');
    menu?.removeAttribute('open');
    menu?.querySelector('summary')?.focus();
  }
  async function copyLink() {
    const url = new URL(window.location.href);
    url.searchParams.set('view', 'screens');
    url.hash = `comment-${threadId}${replyId ? `-reply-${replyId}` : ''}`;
    try {
      await navigator.clipboard.writeText(url.href);
      setCopyStatus('Link copied');
    } catch {
      setCopyStatus('Could not copy link');
    }
  }
  const date = new Date(createdAt);
  return (
    <div className={styles.entry} data-comment-message={replyId ?? threadId} tabIndex={-1}>
      <div className={styles.message}>
        <CommentAvatar />
        <div>
          <div className={styles.metadata}>
            <strong>You</strong>
            {location && <span>{location}</span>}
            <time dateTime={date.toISOString()} title={date.toLocaleString()}>{timeFormat.format(date)}</time>
          </div>
          <p>{body}</p>
          {replyId && resolved && <span className={styles.feedback}>Resolved</span>}
        </div>
      </div>
      <div className={styles.actions}>
        <button type="button" aria-label="React with thumbs up" aria-pressed={!!liked} title="Thumbs up" onClick={() => actions.onReact(threadId, replyId)}><SmilePlus size={16} />{liked && <span>👍 1</span>}</button>
        <span className={styles.actionSpacer} />
        <CommentMenu label="Comment actions" icon={<MoreHorizontal size={17} />}>
          <button type="button" onClick={event => { closeMenu(event.currentTarget); setEdit(body); }}><Pencil size={15} /> Edit</button>
          <button type="button" onClick={event => { closeMenu(event.currentTarget); void copyLink(); }}><Link2 size={15} /> Copy link</button>
          <button type="button" onClick={event => { closeMenu(event.currentTarget); actions.onAddToChat(body); }}><MessageSquarePlus size={15} /> Add to chat</button>
          <button type="button" className={styles.danger} onClick={event => { closeMenu(event.currentTarget); setConfirmDelete(true); }}><Trash2 size={15} /> Delete</button>
        </CommentMenu>
        <button type="button" title={resolved ? 'Reopen' : 'Resolve'} aria-label={resolved ? 'Reopen' : 'Resolve'} onClick={() => actions.onResolve(threadId, replyId)}>{resolved ? <RotateCcw size={16} /> : <Check size={16} />}</button>
      </div>
      {copyStatus && <span className={styles.feedback} role="status">{copyStatus}</span>}
      {edit !== null && <form className={styles.edit} onSubmit={event => {
        event.preventDefault();
        if (!edit.trim()) return;
        actions.onEdit(threadId, edit.trim(), replyId);
        setEdit(null);
      }}>
        <textarea aria-label="Edit comment" autoFocus value={edit} onChange={event => setEdit(event.target.value)} />
        <div><button type="button" onClick={() => setEdit(null)}>Cancel</button><button type="submit" disabled={!edit.trim()}>Save</button></div>
      </form>}
      {confirmDelete && <div className={styles.edit} role="group" aria-label="Confirm deletion">
        <strong>{replyId ? 'Delete this reply?' : 'Delete this thread and its replies?'}</strong>
        <div><button type="button" onClick={() => setConfirmDelete(false)}>Cancel</button><button type="button" className={styles.danger} onClick={() => actions.onDelete(threadId, replyId)}>{replyId ? 'Delete reply' : 'Delete thread'}</button></div>
      </div>}
    </div>
  );
}

function CommentMenu({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (!details.current?.contains(event.target as Node)) details.current?.removeAttribute('open');
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, []);
  return <details ref={details} className={styles.menu} onKeyDown={event => {
    if (event.key !== 'Escape' || !event.currentTarget.open) return;
    event.stopPropagation();
    event.currentTarget.open = false;
    event.currentTarget.querySelector('summary')?.focus();
  }}>
    <summary className={styles.icon} aria-label={label} title={label}>{icon}</summary>
    <div className={styles.menuContent}>{children}</div>
  </details>;
}

export function ThreadCard({ thread, selected, onSelect, actions }: {
  thread: CommentThread;
  selected?: boolean;
  onSelect?: () => void;
  actions: CommentActions;
}) {
  const [draft, setDraft] = useState('');
  const { id, body, replies, resolved } = thread;
  const location = thread.canvasPoint ? 'Canvas' : screenName(thread.screen);

  function sendReply() {
    const value = draft.trim();
    if (!value) return;
    actions.onReply(id, value);
    setDraft('');
  }

  return (
    <article className={styles.thread} data-selected={selected} aria-label={`Comment on ${location}`}>
      <div className={styles.original}>
        <CommentMessage threadId={id} body={body} createdAt={id} location={location} liked={thread.liked} resolved={resolved} actions={actions} />
        {onSelect && <button type="button" className={styles.icon} aria-pressed={selected} aria-label={`Show on canvas: ${body}`} title="Show on canvas" onClick={onSelect}><MessageCircle size={16} /></button>}
      </div>
      <div className={styles.branch}>
        {replies.length > 0 && (
          <div className={styles.replies}>
            {replies.map(reply => <CommentMessage key={reply.id} threadId={id} replyId={reply.id} body={reply.body} createdAt={reply.createdAt} liked={reply.liked} resolved={reply.resolved} actions={actions} />)}
          </div>
        )}
        {!resolved && (
          <form className={styles.reply} onSubmit={event => { event.preventDefault(); sendReply(); }}>
            <textarea aria-label="Reply" data-focus-surface="parent" rows={1} placeholder="Reply…" value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                sendReply();
              }
            }} />
            <button type="submit" aria-label="Post reply" className={styles.send} disabled={!draft.trim()}><ArrowUp size={15} /></button>
          </form>
        )}
      </div>
    </article>
  );
}

export function CommentsPanel({ threads, activeId, onSelect, onNew, showResolved, onFilter, actions }: {
  threads: CommentThread[];
  activeId: number | null;
  onSelect: (thread: CommentThread) => void;
  onNew: () => void;
  showResolved: boolean;
  onFilter: (showResolved: boolean) => void;
  actions: CommentActions;
}) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [sortOpen, setSortOpen] = useState(false);
  const activeCard = useRef<HTMLDivElement>(null);
  const query = search.toLowerCase().trim();
  const filtered = threads.filter(thread => thread.resolved === showResolved).filter(thread => !query || [thread.body, thread.canvasPoint ? 'Canvas' : screenName(thread.screen), ...thread.replies.map(reply => reply.body)]
    .some(text => text.toLowerCase().includes(query))).sort((a, b) => sort === 'newest' ? b.id - a.id : a.id - b.id);

  useEffect(() => {
    activeCard.current?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  return (
    <div className={styles.panel}>
      <div className={styles.filters}>
        <BeuiInput type="search" aria-label="Search comments" placeholder="Search comments" value={search} onChange={setSearch} leftIcon={<Search size={14} />} />
        <CommentMenu label="Filter comments" icon={<ListFilter size={17} />}>
          <button type="button" role="switch" aria-checked={showResolved} className={styles.filterToggle} onClick={() => onFilter(!showResolved)}>
            <span>Only resolved</span>
            <span className={styles.switchTrack} aria-hidden="true"><span /></span>
          </button>
          <button type="button" aria-expanded={sortOpen} onPointerEnter={event => { if (event.pointerType === 'mouse') setSortOpen(true); }} onClick={() => setSortOpen(true)}>Sort by <small>{sort === 'newest' ? 'Newest' : 'Oldest'}</small></button>
          {sortOpen && <div className={styles.sortOptions} role="group" aria-label="Comment sort order">
            {(['newest', 'oldest'] as const).map(order => <button key={order} type="button" aria-pressed={sort === order} onClick={() => { setSort(order); setSortOpen(false); }}>
              {order === 'newest' ? 'Newest' : 'Oldest'}{sort === order && <Check size={14} />}
            </button>)}
          </div>}
        </CommentMenu>
      </div>
      <div className={styles.list}>
        {filtered.length ? filtered.map(thread => (
          <div key={thread.id} ref={thread.id === activeId ? activeCard : undefined}>
            <ThreadCard thread={thread} selected={thread.id === activeId} actions={actions} onSelect={() => onSelect(thread)} />
          </div>
        )) : (
          <div className={styles.empty}><MessageCircle size={20} /><strong>{query ? 'No matching comments' : showResolved ? 'No resolved threads' : 'No open threads'}</strong></div>
        )}
      </div>
      <div className={styles.footer}><button type="button" onClick={onNew}><MessageSquarePlus size={15} /> Add comment</button></div>
    </div>
  );
}

export function ThreadPopup({ thread, actions, onClose, position, popupRef }: {
  thread: CommentThread;
  actions: CommentActions;
  onClose: () => void;
  position: Point;
  popupRef: React.RefObject<HTMLElement>;
}) {
  useEffect(() => {
    function focusLinkedReply() {
      const match = /^#comment-(\d+)-reply-(\d+)$/.exec(window.location.hash);
      if (!match || Number(match[1]) !== thread.id) return;
      const reply = popupRef.current?.querySelector<HTMLElement>(`[data-comment-message="${match[2]}"]`);
      reply?.scrollIntoView({ block: 'nearest' });
      reply?.focus({ preventScroll: true });
    }
    focusLinkedReply();
    window.addEventListener('hashchange', focusLinkedReply);
    return () => window.removeEventListener('hashchange', focusLinkedReply);
  }, [thread.id, popupRef]);

  return (
    <section ref={popupRef} className={styles.popup} aria-label="Comment thread" style={{ left: position.x, top: position.y }}>
      <header><strong>Comment</strong><button type="button" aria-label="Close comment thread" className={styles.icon} onClick={onClose}><X size={16} /></button></header>
      <ThreadCard thread={thread} actions={actions} />
    </section>
  );
}
