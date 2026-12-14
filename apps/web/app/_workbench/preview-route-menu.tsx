'use client';

import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { HouseIcon } from '@phosphor-icons/react/dist/ssr/House';
import { ListBulletsIcon } from '@phosphor-icons/react/dist/ssr/ListBullets';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { SquaresFourIcon } from '@phosphor-icons/react/dist/ssr/SquaresFour';
import { ImageBrokenIcon } from '@phosphor-icons/react/dist/ssr/ImageBroken';
import { useEffect, useId, useRef, useState } from 'react';
import { bundleScreen } from './bundle-screen';
import type { Files, Screen } from './fixture';
import ui from './proto-ui.module.css';
import styles from './preview-route-menu.module.css';

interface Props {
  current: Screen;
  start: Screen;
  screens: readonly Screen[];
  onChange: (screen: Screen) => void;
  label: (screen: Screen) => string;
  files: Files;
  renderFrame: (screen: Screen) => string | undefined;
  fileForScreen: (screen: Screen) => string;
  virtualScreenFor?: (screen: Screen) => string | undefined;
  knownScreenIds?: readonly string[];
}

function Thumbnail({
  files,
  file,
  html,
  virtualScreen,
  knownScreenIds,
}: {
  files: Files;
  file: string;
  html?: string;
  virtualScreen?: string;
  knownScreenIds?: readonly string[];
}) {
  const host = useRef<HTMLSpanElement>(null);
  const [bundle, setBundle] = useState<string | null>(null);
  useEffect(() => {
    const el = host.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) el.style.setProperty('--scale', String(entry.contentRect.width / 1000));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (html !== undefined) return;
    let active = true;
    setBundle(null);
    void bundleScreen(files, file, { virtualScreen, knownScreenIds }).then(doc => { if (active) setBundle(doc ?? ''); });
    return () => { active = false; };
  }, [files, file, html, virtualScreen, knownScreenIds]);
  const doc = html ?? bundle;
  return <span ref={host} className={styles.thumbnail} aria-hidden="true">
    {doc ? <iframe loading="lazy" tabIndex={-1} title="" sandbox={html === undefined ? 'allow-scripts' : ''}
      srcDoc={doc} /> : doc === '' ? <ImageBrokenIcon size={16} /> : null}
  </span>;
}

export function PreviewRouteMenu({ current, screens, start, onChange, label, files, renderFrame, fileForScreen, virtualScreenFor, knownScreenIds }: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const id = useId();
  const [query, setQuery] = useState('');
  const [list, setList] = useState(false);
  const [open, setOpen] = useState(false);
  const visible = screens.filter(key => label(key).toLowerCase().includes(query.trim().toLowerCase()));
  const thumbnail = (key: Screen) => (
    <Thumbnail
      key={key}
      files={files}
      file={fileForScreen(key)}
      html={renderFrame(key)}
      virtualScreen={virtualScreenFor?.(key)}
      knownScreenIds={knownScreenIds}
    />
  );
  useEffect(() => {
    const el = panel.current!;
    function toggle() {
      const shown = el.matches(':popover-open');
      setOpen(shown);
      if (shown) search.current?.focus();
      else setQuery('');
    }
    el.addEventListener('toggle', toggle);
    return () => el.removeEventListener('toggle', toggle);
  }, []);
  function position() {
    const rect = trigger.current!.getBoundingClientRect();
    const style = panel.current!.style;
    style.top = (rect.bottom + 8) + 'px';
    style.left = Math.max(10, Math.min(rect.left + rect.width / 2 - 360, innerWidth - 730)) + 'px';
    style.maxHeight = (innerHeight - rect.bottom - 18) + 'px';
  }
  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', position);
    results.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
    return () => window.removeEventListener('resize', position);
  }, [open]);
  function choose(key: Screen) {
    panel.current?.hidePopover();
    trigger.current?.focus();
    if (key !== current) onChange(key);
  }
  return <>
    <button type="button" className={[ui.button, ui.ghost, styles.trigger].join(' ')} ref={trigger}
      aria-label="Preview route" aria-description={label(current)} title={label(current)}
      aria-haspopup="dialog" aria-controls={id} aria-expanded={open}
      onClick={() => { position(); panel.current?.togglePopover(); }}>
      {thumbnail(current)}<span className={styles.name}>{label(current)}</span><CaretDownIcon size={12} />
    </button>
    <div ref={panel} id={id} popover="auto" role="dialog" aria-label="Preview routes"
      className={[ui.theme, ui.floating, styles.panel].join(' ')}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); panel.current?.hidePopover(); trigger.current?.focus(); }
        if (e.key === 'Enter' && e.target === search.current && visible.length) { e.preventDefault(); choose(visible[0]!); }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const buttons = Array.from(results.current!.querySelectorAll('button'));
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        if (e.key === 'ArrowUp' && index === 0) search.current?.focus();
        else buttons[index + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
      }}>
      <div className={styles.bar}>
        <label className={styles.search}><MagnifyingGlassIcon size={17} />
          <input ref={search} data-focus-surface="parent" type="search" aria-label="Search screens" value={query}
            placeholder={'Search ' + screens.length + (screens.length === 1 ? ' screen' : ' screens')}
            onChange={event => setQuery(event.target.value)} />
        </label>
        <div className={styles.views} role="group" aria-label="Screen layout">
          {[ListBulletsIcon, SquaresFourIcon].map((Icon, index) =>
            <button key={index} type="button" aria-label={index ? 'Grid view' : 'List view'}
              aria-pressed={index ? !list : list} onClick={() => setList(!index)}><Icon size={17} /></button>)}
        </div>
      </div>
      <div ref={results} className={styles.results} data-list={list}>
        {open && visible.map(key => <button type="button" key={key} title={label(key)}
          aria-current={current === key} onClick={() => choose(key)}>
          {thumbnail(key)}
          <span className={styles.caption}>{key === start && <HouseIcon size={14} aria-label="Start screen" />}
            <span className={styles.name}>{label(key)}</span></span>
        </button>)}
        {!visible.length && <p role="status">No matching screens</p>}
      </div>
    </div>
  </>;
}
