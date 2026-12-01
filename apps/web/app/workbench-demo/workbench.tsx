'use client';

import {
  ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, Check, ChevronDown, Code2,
  Eye, FileCode, History, Layers, MessageCircle, Monitor, MousePointer2,
  PanelRight, Pencil, Plus, RotateCw, Smartphone, Tablet, X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { initialFiles, renderScreen, screenFile, screenNames, type FileName, type Files, type Screen } from './fixture';
import styles from './workbench.module.css';
import { Button as ArcButton } from './arc/button';
import { PromptBox } from './prompt-box';
import { ScreensBoard } from './screens-board';
import { CommentsPanel, type CommentThread, type CommentActions } from './comment-thread';

const commentStorageKey = 'proto.dsgn:atlas:comments:v1';

const demoEffort = [{ id: 'quick', label: 'Quick' }];

const tabs = ['Preview', 'Screens', 'Code'] as const;
type Tab = typeof tabs[number];
type Panel = 'Agent' | 'Visual Edit' | 'Comments';

type Revision = { id: number; label: string; files: Files };
type Turn = { prompt: string; response: string; revision?: number };
type Selection = { path: number[]; tag: string; text: string; color: string; size: string; width: number; height: number; editable: boolean };

const devices = {
  responsive: { label: 'Responsive', width: undefined, icon: Monitor },
  tablet: { label: 'Tablet · 768 px', width: 768, icon: Tablet },
  mobile: { label: 'Mobile · 390 px', width: 390, icon: Smartphone },
};
type Device = keyof typeof devices;

function IconButton({ children, label, active, onClick }: { children: ReactNode; label: string; active?: boolean; onClick: () => void }) {
  return <ArcButton variant="ghost" size="sm" type="button" className={styles.iconButton} title={label} aria-label={label} aria-pressed={active} onClick={onClick}>{children}</ArcButton>;
}

export function WorkbenchDemo({ initialTab = 'Preview' }: { initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [panel, setPanel] = useState<Panel>('Agent');
  const [collapsed, setCollapsed] = useState(false);
  const [screen, setScreen] = useState<Screen>('home');
  const [device, setDevice] = useState<Device>('responsive');
  const [revisions, setRevisions] = useState<Revision[]>([{ id: 1, label: 'Atlas field guide', files: initialFiles }]);
  const [revisionId, setRevisionId] = useState(1);
  const [revisionMenu, setRevisionMenu] = useState(false);
  const [frameEpoch, setFrameEpoch] = useState(0);
  const [codeFile, setCodeFile] = useState<FileName>('index.html');
  const [codeDrafts, setCodeDrafts] = useState<Partial<Record<FileName, string>>>({});
  const [selection, setSelection] = useState<Selection | null>(null);
  const [editText, setEditText] = useState('');
  const [editSize, setEditSize] = useState('');
  const [editColor, setEditColor] = useState('');
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState('Build');
  const [context, setContext] = useState<string[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [commentPoint, setCommentPoint] = useState<{ x: number; y: number } | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [threads, setThreads] = useState<CommentThread[]>([]);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [currentThread, setCurrentThread] = useState<number | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [commentRequest, setCommentRequest] = useState<{ tool: 'select' | 'comment' } | null>(null);
  const nextCommentId = useRef(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [activeRect, setActiveRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [notice, setNotice] = useState('');
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const attached = useRef<(() => void) | undefined>();
  const conversationRef = useRef<HTMLDivElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const revision = revisions.find(item => item.id === revisionId) ?? revisions[0]!;
  const latest = revisions[revisions.length - 1]!;
  const readOnly = revision.id !== latest.id;
  const files = revision.files;
  const doc = useMemo(() => renderScreen(files, screen), [files, screen]);
  const revisionThreads = threads.filter(item => item.revision === revisionId);
  const visibleThreads = revisionThreads.filter(item => item.resolved === showResolved);
  const nextDevice = devices[device];

  useEffect(() => {
    function restoreLink(saved: CommentThread[]) {
      const match = /^#comment-(\d+)(?:-reply-(\d+))?$/.exec(window.location.hash);
      if (!match) return;
      const target = saved.find(item => item.id === Number(match[1]));
      if (!target) return;
      setScreen(target.screen);
      setTab('Screens');
      setPanel('Comments');
      setCollapsed(false);
      setShowResolved(target.resolved);
      setCurrentThread(target.id);
    }

    function readSaved(): CommentThread[] {
      try {
        const data: unknown = JSON.parse(localStorage.getItem(commentStorageKey) ?? '[]');
        return Array.isArray(data) ? data : [];
      } catch {
        return [];
      }
    }

    const saved = readSaved();
    setThreads(saved);
    setCommentsLoaded(true);
    restoreLink(saved);
    const onHashChange = () => restoreLink(readSaved());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (!commentsLoaded) return;
    try {
      localStorage.setItem(commentStorageKey, JSON.stringify(threads.filter(item => item.revision === 1)));
    } catch {
      // Commenting remains available in the current session.
    }
  }, [threads, commentsLoaded]);

  useEffect(() => {
    if (tab === 'Preview') attachPreview();
    return () => attached.current?.();
    // The bridge reads the active tool from the iframe and only rebinds on navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, tab, frameEpoch]);
  useEffect(() => {
    if (turns.length && conversationRef.current) {
      conversationRef.current.scrollTop = conversationRef.current.scrollHeight;
    }
  }, [turns.length, panel, collapsed]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 2700);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!revisionMenu) return;
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !historyRef.current?.contains(event.target)) setRevisionMenu(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setRevisionMenu(false);
      historyTrigger.current?.focus();
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [revisionMenu]);

  function changeTab(next: Tab) {
    setTab(next);
    if (next === 'Code') setCodeFile(screenFile(screen));
  }

  function openPanel(next: Panel) {
    setPanel(next);
    setCollapsed(false);
    if (next === 'Visual Edit' || (next === 'Comments' && tab === 'Code')) setTab('Preview');
    if (next !== 'Comments') { setCommentPoint(null); setCurrentThread(null); }
  }

  function navigate(next: Screen) {
    setScreen(next);
    setSelection(null);
    setActiveRect(null);
    setCommentPoint(null);
    setScrollTop(0);
    setCurrentThread(null);
  }

  function viewRevision(id: number) {
    if (Object.keys(codeDrafts).length && !window.confirm('Discard unsaved code changes?')) return;
    setRevisionId(id);
    setRevisionMenu(false);
    setCodeDrafts({});
    navigate(screen);
  }

  function commit(next: Files, label: string) {
    const id = latest.id + 1;
    setRevisions(previous => [...previous, { id, label, files: next }]);
    setRevisionId(id);
    setRevisionMenu(false);
    setSelection(null);
    setActiveRect(null);
    setCommentPoint(null);
    return id;
  }

  function attachPreview() {
    attached.current?.();
    const frame = iframeRef.current;
    const body = frame?.contentDocument?.body;
    const browser = frame?.contentWindow;
    if (!body || !browser || frame?.contentDocument?.URL !== 'about:srcdoc') return;
    function onClick(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (!target || !body || !browser) return;
      const link = target.closest('a');
      if (link) event.preventDefault();
      const action = frame?.dataset.panel;
      if (action === 'Visual Edit') {
        const element = event.shiftKey ? target.parentElement ?? target : target;
        if (element === body || !body.contains(element)) return;
        const path: number[] = [];
        for (let node: Element = element; node !== body;) {
          const parent = node.parentElement;
          if (!parent) return;
          path.unshift(Array.from(parent.children).indexOf(node));
          node = parent;
        }
        const computed = browser.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        const text = element.innerText.trim();
        const editable = text.length > 0 && Array.from(element.children).every(child => child.tagName === 'BR');
        setSelection({ path, tag: element.tagName.toLowerCase(), text, color: computed.color, size: computed.fontSize, width: Math.round(rect.width), height: Math.round(rect.height), editable });
        setEditText(text);
        setEditSize(String(parseFloat(computed.fontSize)));
        setEditColor(computed.color);
        setActiveRect({ x: rect.left, y: rect.top + browser.scrollY, width: rect.width, height: rect.height });
      } else if (action === 'Comments') {
        setCurrentThread(null);
        setCommentPoint({ x: event.clientX, y: event.clientY + browser.scrollY });
      } else if (link?.dataset.route === 'home' || link?.dataset.route === 'guide') {
        navigate(link.dataset.route);
      }
    }
    function onScroll() { setScrollTop(browser?.scrollY ?? 0); }
    body.addEventListener('click', onClick);
    browser.addEventListener('scroll', onScroll);
    onScroll();
    attached.current = () => {
      body.removeEventListener('click', onClick);
      browser.removeEventListener('scroll', onScroll);
    };
  }

  function saveVisual() {
    if (!selection || readOnly) return;
    const file = screenFile(screen);
    const parsed = new DOMParser().parseFromString(files[file], 'text/html');
    let target: Element | undefined = parsed.body;
    for (const index of selection.path) target = target?.children[index];
    if (!(target instanceof HTMLElement)) return;
    if (selection.editable && editText !== selection.text) target.textContent = editText;
    const size = Number(editSize);
    if (size >= 8 && size <= 160 && size !== parseFloat(selection.size)) target.style.fontSize = `${size}px`;
    if (editColor !== selection.color && CSS.supports('color', editColor)) target.style.color = editColor;
    const liveBody = iframeRef.current?.contentDocument?.body;
    const original = selection.path.reduce<Element | undefined>((node, index) => node?.children[index], liveBody);
    if (target.outerHTML === original?.outerHTML) {
      setNotice('No visual changes to save');
      return;
    }
    commit({ ...files, [file]: parsed.body.innerHTML }, 'Visual edit');
    setNotice('Visual changes saved');
  }

  function addContext(item: string) {
    setContext(previous => previous.includes(item) ? previous : [...previous, item]);
    openPanel('Agent');
  }

  function submitPrompt(message: string) {
    if (!message || (mode === 'Build' && readOnly)) return;
    let result: Turn = { prompt: message, response: 'This demo uses a fixture. Use Visual Edit or Code to make a precise change.' };
    const heading = message.match(/["“]([^"”]{1,120})["”]/)?.[1];
    if (mode === 'Ask') result.response = 'Atlas has two linked screens, Overview and Trail detail. Both use the same stylesheet.';
    if (mode === 'Plan') result.response = 'Start on Overview, update the heading, then confirm the result in tablet and mobile Preview.';
    if (mode === 'Build' && heading) {
      const file = screenFile(screen);
      const parsed = new DOMParser().parseFromString(files[file], 'text/html');
      const target = parsed.querySelector('h1');
      if (target) {
        target.textContent = heading;
        const id = commit({ ...files, [file]: parsed.body.innerHTML }, 'Demo heading update');
        result = { prompt: message, response: 'Updated the heading on the selected screen.', revision: id };
      }
    }
    setTurns(previous => [...previous, result]);
    setPrompt('');
    setContext([]);
  }

  function addThread(key: Screen, point: { x: number; y: number }, body: string, viewport?: { x: number; y: number }, canvasPoint?: { x: number; y: number }) {
    const id = Math.max(Date.now(), nextCommentId.current + 1);
    nextCommentId.current = id;
    setThreads(previous => [...previous, { ...point, id, screen: key, revision: revisionId, viewport, canvasPoint, body, replies: [], resolved: false }]);
    setCurrentThread(id);
    setShowResolved(false);
    setPanel('Comments');
    setCollapsed(false);
  }

  function addComment() {
    if (!commentPoint || !commentDraft.trim()) return;
    addThread(screen, commentPoint, commentDraft.trim());
    setCommentPoint(null);
    setCommentDraft('');
  }

  function updateComment(id: number, replyId: number | undefined, edit: (message: { body: string; liked?: boolean; resolved?: boolean }) => { body?: string; liked?: boolean; resolved?: boolean }) {
    setThreads(previous => previous.map(item => {
      if (item.id !== id) return item;
      if (replyId === undefined) {
        const { body = item.body, liked = item.liked, resolved = item.resolved } = edit(item);
        return { ...item, body, liked, resolved };
      }
      return { ...item, replies: item.replies.map(reply => reply.id === replyId ? { ...reply, ...edit(reply) } : reply) };
    }));
  }

  const commentActions: CommentActions = {
    onEdit: (id, body, replyId) => updateComment(id, replyId, () => ({ body })),
    onDelete: (id, replyId) => {
      if (replyId !== undefined) {
        setThreads(previous => previous.map(item => item.id === id ? { ...item, replies: item.replies.filter(reply => reply.id !== replyId) } : item));
        return;
      }
      setThreads(previous => previous.filter(item => item.id !== id));
      setCurrentThread(current => current === id ? null : current);
    },
    onReact: (id, replyId) => updateComment(id, replyId, item => ({ liked: !item.liked })),
    onReply: (id, body) => {
      const createdAt = Date.now();
      const replyId = Math.max(createdAt, nextCommentId.current + 1);
      nextCommentId.current = replyId;
      setThreads(previous => previous.map(item => item.id === id ? { ...item, replies: [...item.replies, { id: replyId, body, createdAt }] } : item));
    },
    onResolve: (id, replyId) => updateComment(id, replyId, item => ({ resolved: !item.resolved })),
    onAddToChat: addContext,
  };

  function exportHtml() {
    const url = URL.createObjectURL(new Blob([doc.replaceAll('src="/workbench-demo/', `src="${window.location.origin}/workbench-demo/`)], { type: 'text/html' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = screenFile(screen);
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice('Downloaded current screen HTML');
  }

  const markers = visibleThreads.filter(item => item.screen === screen && !item.canvasPoint);
  const codeValue = codeDrafts[codeFile] ?? files[codeFile];

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.breadcrumb}><a href="/" aria-label="Dashboard" className={styles.brand}><span />proto.dsgn</a><span className={styles.slash}>/</span><strong>Atlas Field Guide</strong></div>
        <div className={styles.headerActions}>
          <span className={styles.demoLabel}><i /> Local demo</span>
          <ArcButton variant="secondary" size="sm" className={styles.button} aria-label="Export HTML" onClick={exportHtml}><ArrowDownToLine /> <span className={styles.exportLabel}>Export HTML</span></ArcButton>
          <div ref={historyRef} className={styles.versionControl}>
            <ArcButton ref={historyTrigger} variant="secondary" size="sm" className={styles.button} aria-expanded={revisionMenu} onClick={() => setRevisionMenu(!revisionMenu)}><History /> v{revisionId} <ChevronDown /></ArcButton>
            {revisionMenu && <div className={styles.versionMenu}><strong>Version history</strong>{[...revisions].reverse().map(item => <button key={item.id} onClick={() => viewRevision(item.id)}><b>v{item.id}</b>{item.label}{item.id === revisionId && <Check size={13} />}</button>)}{readOnly && <button onClick={() => commit(files, `Restored from v${revisionId}`)}>Restore this version</button>}</div>}
          </div>
          <IconButton label={collapsed ? 'Show right panel' : 'Hide right panel'} active={!collapsed} onClick={() => setCollapsed(!collapsed)}><PanelRight /></IconButton>
        </div>
      </header>

      <div className={styles.workspace} data-collapsed={collapsed}>
        <section className={styles.workbench} aria-label="Project workbench">
          <div className={styles.toolbar}>
            <div className={styles.tabs} role="tablist" aria-label="Workspace views">
              {tabs.map((item, index) => {
                const Icon = [Eye, Layers, Code2][index]!;
                return <button key={item} role="tab" id={`workbench-tab-${item}`} aria-controls="workbench-content" aria-selected={tab === item} tabIndex={tab === item ? 0 : -1} onKeyDown={event => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                  event.preventDefault();
                  const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : 2)) % tabs.length]!;
                  changeTab(next);
                  document.getElementById(`workbench-tab-${next}`)?.focus();
                }} onClick={() => changeTab(item)}><Icon /><span>{item}</span></button>;
              })}
            </div>
            <div className={styles.tools}>
              {tab === 'Preview' && <>
                <IconButton label="Refresh preview" onClick={() => { setFrameEpoch(frameEpoch + 1); setActiveRect(null); setSelection(null); }}><RotateCw /></IconButton>
                <select className={styles.routePicker} aria-label="Preview route" value={screen} onChange={event => navigate(event.target.value as Screen)}><option value="home">/overview</option><option value="guide">/trail</option></select>
                <label className={styles.device}><nextDevice.icon size={15} /><select aria-label="Preview device" value={device} onChange={event => { setDevice(event.target.value as Device); setSelection(null); setActiveRect(null); setCommentPoint(null); }} title={nextDevice.label}>{Object.entries(devices).map(([key, entry]) => <option key={key} value={key}>{entry.label}</option>)}</select></label>
                <span className={styles.rule} />
              </>}
              <IconButton label="Visual Edit" active={!collapsed && panel === 'Visual Edit'} onClick={() => openPanel(panel === 'Visual Edit' && !collapsed ? 'Agent' : 'Visual Edit')}><Pencil /></IconButton>
              <IconButton label="Comments" active={!collapsed && panel === 'Comments'} onClick={() => {
                const opening = panel !== 'Comments' || collapsed;
                openPanel(opening ? 'Comments' : 'Agent');
                if (tab === 'Screens') setCommentRequest({ tool: opening ? 'comment' : 'select' });
              }}><MessageCircle /></IconButton>
            </div>
          </div>

          <div id="workbench-content" role="tabpanel" aria-labelledby={`workbench-tab-${tab}`} className={styles.content}>
            {tab === 'Preview' && <div className={styles.previewArea} data-device={device}>
              <div className={styles.previewFrame} style={{ width: nextDevice.width ?? '100%' }}>
                <iframe key={frameEpoch} ref={iframeRef} title={`Atlas preview · ${screenNames[screen]}`} sandbox="allow-same-origin" srcDoc={doc} onLoad={attachPreview} data-panel={collapsed ? 'Agent' : panel} />
                {!collapsed && panel === 'Visual Edit' && activeRect && <div className={styles.outline} style={{ left: activeRect.x, top: activeRect.y - scrollTop, width: activeRect.width, height: activeRect.height }}><span>{selection?.tag}</span></div>}
                {!collapsed && panel === 'Comments' && markers.map(item => <button className={styles.marker} key={item.id} style={{ left: item.x, top: item.y - scrollTop }} aria-label={`Open comment: ${item.body}`} onClick={() => { setCurrentThread(item.id); setCommentPoint(null); }}><MessageCircle /></button>)}
                {!collapsed && panel === 'Comments' && commentPoint && <form className={styles.inlineComment} style={{ left: Math.max(8, Math.min(commentPoint.x, (iframeRef.current?.clientWidth ?? 400) - 250)), top: Math.max(8, Math.min(commentPoint.y - scrollTop, (iframeRef.current?.clientHeight ?? 400) - 58)) }} onSubmit={event => { event.preventDefault(); addComment(); }}><input autoFocus aria-label="New comment" placeholder="Add a comment…" value={commentDraft} onChange={event => setCommentDraft(event.target.value)} /><button aria-label="Post comment" disabled={!commentDraft.trim()}><ArrowUp size={15} /></button><IconButton label="Cancel comment" onClick={() => setCommentPoint(null)}><X /></IconButton></form>}
              </div>
            </div>}

            <div className={styles.boardHost} hidden={tab !== 'Screens'}>
              <ScreensBoard files={files} revision={revisionId} screen={screen} onSelect={navigate} onPreview={key => {
                navigate(key);
                setTab('Preview');
              }} pins={visibleThreads} activePin={panel === 'Comments' ? currentThread : null} commentRequest={commentRequest}
                commentActions={commentActions} onClosePin={() => setCurrentThread(null)}
                onCommentTool={() => openPanel('Comments')}
                onOpenPin={id => {
                  setCurrentThread(id);
                  openPanel('Comments');
                }}
                onComment={(key, point, viewport, body) => addThread(key, point, body, viewport, viewport ? undefined : point)} />
            </div>

            {tab === 'Code' && <div className={styles.code}>
              <aside className={styles.fileTree}><b>Files</b>{(Object.keys(files) as FileName[]).map(key => <button key={key} aria-current={key === codeFile} onClick={() => setCodeFile(key)}><FileCode size={15} />{key}{codeDrafts[key] !== undefined && <i />}</button>)}</aside>
              <div className={styles.codeEditor}><div className={styles.codeHeader}><span>{codeFile}</span><button className={styles.button} disabled={readOnly || codeDrafts[codeFile] === undefined} onClick={() => {
                commit({ ...files, [codeFile]: codeValue }, `Edited ${codeFile}`);
                setCodeDrafts(previous => { const next = { ...previous }; delete next[codeFile]; return next; });
                setNotice('Code saved');
              }}>Save</button></div>
                <textarea aria-label={`Source for ${codeFile}`} spellCheck={false} readOnly={readOnly} value={codeValue} onChange={event => setCodeDrafts({ ...codeDrafts, [codeFile]: event.target.value })} />
              </div>
            </div>}
          </div>
        </section>

        {!collapsed && <aside className={styles.panel} aria-label={panel}>
          <div className={styles.panelHeader}>
            {panel !== 'Agent' && <IconButton label="Back to Agent" onClick={() => openPanel('Agent')}><ArrowLeft /></IconButton>}
            <strong>{panel}</strong>

          </div>

          {panel === 'Agent' && <>
            <div className={styles.conversation} ref={conversationRef}>
              <div className={styles.userMessage}>Design a field guide for alpine trails. Give it a quiet editorial style and a page for the first trail.</div>
              <div className={styles.agentMessage}><span className={styles.agentGlyph}>✦</span><div><b>Studio Agent</b><p>Atlas is ready. Open the guide to try the flow, or select an element to make a change.</p></div></div>
              <button className={styles.artifact} onClick={() => { viewRevision(1); navigate('home'); changeTab('Preview'); }}><span className={styles.artifactThumbnail}><img src="/workbench-demo/atlas-mountains.jpg" alt="" /></span><span><strong>Atlas field guide</strong><small>v1 · 2 screens</small></span><ArrowUpRight /></button>
              {turns.map((turn, index) => <div key={index} className={styles.turn}><div className={styles.userMessage}>{turn.prompt}</div><div className={styles.agentMessage}><span className={styles.agentGlyph}>✦</span><div><b>Studio Agent</b><p>{turn.response}</p>{turn.revision && <button className={styles.button} onClick={() => { viewRevision(turn.revision!); changeTab('Preview'); }}>Open v{turn.revision} <ArrowRight size={14} /></button>}</div></div></div>)}
            </div>
            <div className={styles.agentBottom}>
              <div className={styles.quickActions}><button onClick={() => openPanel('Visual Edit')}><Pencil /> Edit an element</button><button onClick={() => { setPrompt('Change the heading to "The mountain is calling."'); promptRef.current?.focus(); }}>Try a prompt <ArrowUpRight /></button></div>
              {context.length > 0 && <div className={styles.chips}>{context.map(item => <button type="button" key={item} title={`Remove ${item}`} onClick={() => setContext(context.filter(part => part !== item))}>{item}<X size={12} /></button>)}</div>}
              <PromptBox
                inputRef={promptRef}
                value={prompt}
                onValueChange={setPrompt}
                onSubmit={submitPrompt}
                placeholder="Describe a change…"
                inputProps={{ 'aria-label': 'Message Agent' }}
                efforts={demoEffort}
                disabled={mode === 'Build' && readOnly}
                hint={null}
                actions={<>
                  <IconButton label="Attach a file" onClick={() => uploadRef.current?.click()}><Plus /></IconButton>
                  <input ref={uploadRef} type="file" hidden onChange={event => { const file = event.target.files?.[0]; if (file) addContext(file.name); event.target.value = ''; }} />
                  <select className={styles.modePicker} aria-label="Agent mode" value={mode} onChange={event => setMode(event.target.value)}><option>Build</option><option>Ask</option><option>Plan</option></select>
                </>}
              />
            </div>
          </>}

          {panel === 'Visual Edit' && (selection ? <div className={styles.inspector}>
            <div className={styles.elementLabel}><Code2 size={15} /> &lt;{selection.tag}&gt; <small>{screenFile(screen)}</small></div>
            <section><h2>Typography</h2>{selection.editable && <label>Text<textarea value={editText} onChange={event => setEditText(event.target.value)} readOnly={readOnly} /></label>}<label>Font size <input type="number" min={8} max={160} value={editSize} onChange={event => setEditSize(event.target.value)} readOnly={readOnly} /></label></section>
            <section><h2>Appearance</h2><label>Text color <input value={editColor} onChange={event => setEditColor(event.target.value)} readOnly={readOnly} /></label></section>
            <section><h2>Layout</h2><div className={styles.metrics}><span>Width <b>{selection.width}px</b></span><span>Height <b>{selection.height}px</b></span></div></section>
            <div className={styles.inspectorActions}><button className={styles.button} onClick={() => addContext(`<${selection.tag}> · ${screenFile(screen)}`)}>Add to chat</button><ArcButton size="sm" className={styles.primary} disabled={readOnly} onClick={saveVisual}>Save changes</ArcButton></div>
          </div> : <div className={styles.empty}><MousePointer2 size={23} /><b>Select an element</b><p>Click the preview to inspect or edit. Hold Shift to select the parent.</p></div>)}

          {panel === 'Comments' && (
            <CommentsPanel threads={revisionThreads} activeId={currentThread} showResolved={showResolved} onFilter={setShowResolved}
              actions={commentActions} onSelect={item => { navigate(item.screen); setCurrentThread(item.id); }}
              onNew={() => {
                setCurrentThread(null);
                if (tab === 'Screens') setCommentRequest({ tool: 'comment' });
                else iframeRef.current?.focus();
              }} />
          )}
        </aside>}
      </div>
      <div className={styles.notice} role="status">{notice}</div>
    </main>
  );
}
