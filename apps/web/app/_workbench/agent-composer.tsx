'use client';

import { CaretDownIcon } from '@phosphor-icons/react/dist/ssr/CaretDown';
import { CheckIcon as Check } from '@phosphor-icons/react/dist/ssr/Check';
import { CommandIcon as Command } from '@phosphor-icons/react/dist/ssr/Command';
import { FileTextIcon as FileText } from '@phosphor-icons/react/dist/ssr/FileText';
import { ChatCircleIcon as MessageCircle } from '@phosphor-icons/react/dist/ssr/ChatCircle';
import { ArrowBendUpLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowBendUpLeft';
import { PaperclipIcon } from '@phosphor-icons/react/dist/ssr/Paperclip';
import { MicrophoneIcon as Mic } from '@phosphor-icons/react/dist/ssr/Microphone';
import { XIcon as X } from '@phosphor-icons/react/dist/ssr/X';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AgentInfo } from '@open-design/contracts';
import { fetchSkills } from '../../src/providers/registry';
import { getWorkbenchModelOptions, workbenchAgents, type WorkbenchAgentId, type WorkbenchModelChoice } from './agent-options';
import type { FileName } from './fixture';
import { PromptBox } from './prompt-box';
import { WorkbenchModelPicker } from './workbench-model-picker';
import { ModelMark } from './model-mark';
import styles from './workbench.module.css';

export type ElementMention = { pageId?: string; file: FileName; id: string; tag: string; label: string; revision: number };
export type ComposerMode = 'Build' | 'Ask' | 'Plan';
export type ComposerSkill = Awaited<ReturnType<typeof fetchSkills>>[number];
type Skill = ComposerSkill;
type Model = { id: string; label: string; detail: string };
export type ComposerOptions = { agentId: WorkbenchAgentId; mode: ComposerMode; model: Model; reasoning?: string; serviceTier?: string; skill: Skill | null; files: File[] };

type SpeechInput = {
  lang: string;
  continuous: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

const efforts = [{ id: 'quick', label: 'Quick' }];
const autoModel = { id: '', label: 'Auto', detail: 'Default model' };
const modes = [
  { id: 'Build', detail: 'Make a change to the design', icon: Command },
  { id: 'Ask', detail: 'Discuss the design', icon: MessageCircle },
  { id: 'Plan', detail: 'Outline the next changes', icon: FileText },
] as const;
const slashQuery = /^\/([^\s/]*)$/;

export function AgentComposer({ inputRef, value, onChange, onSubmit, mentions,
  onRemoveMention, context, onRemoveContext, readOnly, ready, runState, onStop, agents, choice, onChoiceChange, renderConnection, selectedSkill, onSkillChange, replyTo, onClearReply, cloud = false, newProject = false, pageScope, canPick = true, active = true }: {
  active?: boolean;
  pageScope?: string | null;
  canPick?: boolean;
  inputRef: RefObject<HTMLTextAreaElement>;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (message: string, options: ComposerOptions) => Promise<boolean>;
  mentions: ElementMention[];
  onRemoveMention: (mention: ElementMention) => void;
  context: string[];
  onRemoveContext: (item: string) => void;
  readOnly: boolean;
  ready: boolean;
  runState: 'idle' | 'preparing' | 'running';
  onStop: () => void;
  agents: AgentInfo[] | null;
  cloud?: boolean;
  newProject?: boolean;
  choice: WorkbenchModelChoice;
  onChoiceChange: (choice: WorkbenchModelChoice) => void;
  renderConnection: (id: WorkbenchAgentId) => ReactNode;
  selectedSkill?: Skill | null;
  onSkillChange?: (skill: Skill | null) => void;
  replyTo?: { author: string; excerpt: string } | null;
  onClearReply?: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const voice = useRef<SpeechInput | null>(null);
  const voiceText = useRef('');
  const picks = useRef(0);
  const menuId = useId();
  const [menu, setMenu] = useState<'actions' | null>(null);
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [mode, setMode] = useState<ComposerMode>('Build');
  const { agentId } = choice;
  const options = getWorkbenchModelOptions(agents, choice);
  const model = options.model ? {
    id: options.model.id, label: options.model.label, detail: workbenchAgents[agentId],
  } : autoModel;
  const reasoning = options.reasoning.find(item => item.id === choice.reasoning);
  const serviceTier = options.serviceTiers.find(item => item.id === choice.serviceTier);
  const [internalSkill, setInternalSkill] = useState<Skill | null>(null);
  const skill = selectedSkill !== undefined ? selectedSkill : internalSkill;
  const setSkill = (next: Skill | null) => {
    setInternalSkill(next);
    onSkillChange?.(next);
  };
  const [files, setFiles] = useState<{ id: number; file: File }[]>([]);
  const draftScope = useRef(pageScope);
  const pageDrafts = useRef(new Map<string, { files: typeof files; mode: ComposerMode; skill: Skill | null }>());
  useLayoutEffect(() => {
    if (draftScope.current === pageScope) return;
    if (draftScope.current) pageDrafts.current.set(draftScope.current, { files, mode, skill });
    draftScope.current = pageScope;
    const draft = pageScope ? pageDrafts.current.get(pageScope) : undefined;
    setFiles(draft?.files ?? []);
    setMode(draft?.mode ?? 'Build');
    setSkill(draft?.skill ?? null);
    // Capture the current draft when the destination changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageScope]);

  const [listening, setListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');

  useEffect(() => {
    if (cloud || menu !== 'actions') return;
    let current = true;
    void fetchSkills().then(items => { if (current) setSkills(items); });
    return () => { current = false; };
  }, [cloud, menu]);

  useEffect(() => {
    if (menu !== 'actions') return;
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setMenu(null);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menu]);

  useEffect(() => {
    setMenu(null);
    setListening(false);
    setVoiceStatus('');
    return () => {
      const current = voice.current;
      voice.current = null;
      current?.abort();
    };
  }, [pageScope, active]);

  function addPickedFiles(picked: File[]) {
    if (!picked.length) return;
    const entries = picked.map((file) => ({ id: ++picks.current, file }));
    setFiles((current) => [...current, ...entries]);
  }

  function closeCommands() {
    if (slashQuery.test(value.trimStart())) onChange('');
    setMenu(null);
    inputRef.current?.focus();
  }

  function changeValue(next: string) {
    onChange(next);
    if (!newProject && slashQuery.test(next.trimStart())) setMenu('actions');
    else if (menu === 'actions') setMenu(null);
  }

  function toggleVoice() {
    if (voice.current) { voice.current.stop(); return; }
    const speech = window as Window & { SpeechRecognition?: new () => SpeechInput; webkitSpeechRecognition?: new () => SpeechInput };
    const Recognition = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
    if (!Recognition) {
      setVoiceStatus('Voice input is unavailable in this browser.');
      return;
    }
    const recognition = new Recognition();
    recognition.lang = navigator.language;
    recognition.continuous = true;
    voiceText.current = value;
    voice.current = recognition;
    recognition.onresult = event => {
      if (voice.current !== recognition) return;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const item = event.results[i];
        if (!item?.isFinal) continue;
        const text = item[0].transcript.trim();
        if (text) voiceText.current += (voiceText.current && !/\s$/.test(voiceText.current) ? ' ' : '') + text;
      }
      onChange(voiceText.current);
    };
    recognition.onerror = event => {
      if (voice.current !== recognition) return;
      voice.current = null;
      setListening(false);
      setVoiceStatus(event.error === 'not-allowed' ? 'Allow microphone access to use voice input.' : 'Voice input stopped. Try again.');
    };
    recognition.onend = () => {
      if (voice.current !== recognition) return;
      voice.current = null;
      setListening(false);
      setVoiceStatus('');
      inputRef.current?.focus();
    };
    try {
      recognition.start();
      setMenu(null);
      setListening(true);
      setVoiceStatus('Listening…');
    } catch {
      voice.current = null;
      setVoiceStatus('Could not start voice input.');
    }
  }

  const query = slashQuery.exec(value.trimStart())?.[1]?.toLowerCase() ?? '';
  const visibleModes = modes.filter(item => item.id.toLowerCase().includes(query));
  const visibleSkills = skills?.filter(item => [item.name, item.displayName?.en, item.id].some(label => label?.toLowerCase().includes(query))) ?? [];
  const hasContext = mentions.length || context.length || skill || mode !== 'Build' || files.length || Boolean(replyTo);

  const commands = menu === 'actions' && <div ref={popup} id={menuId} className={styles.composerMenu} role="group"
    aria-label="Chat commands">
      {visibleModes.length > 0 && <div className={styles.menuHeading}>Chat mode</div>}
      {visibleModes.map(item => <button type="button" key={item.id} aria-pressed={mode === item.id}
        onClick={() => { setMode(item.id); closeCommands(); }}>
        <item.icon size={15} /><span><strong>{item.id}</strong><small>{item.detail}</small></span>{mode === item.id && <Check size={14} />}
      </button>)}
      {!cloud && <div className={styles.menuHeading}>Skills</div>}
      {visibleSkills.map(item => <button type="button" key={item.id} aria-pressed={item.id === skill?.id}
        onClick={() => { setSkill(item); setMode('Build'); closeCommands(); }}>
        <Command size={15} /><span><strong>{item.displayName?.en || item.name}</strong><small>{item.description}</small></span>
        {item.id === skill?.id && <Check size={14} />}
      </button>)}
      {!cloud && visibleSkills.length === 0 && <p>{skills === null ? 'Loading skills…' : query ? 'No matching skills' : 'No skills available'}</p>}
  </div>;

  return <div ref={root} className={styles.agentBottom} onKeyDown={event => {
    if (menu !== 'actions' || event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (menu === 'actions' && slashQuery.test(value.trimStart())) onChange('');
      setMenu(null);
      inputRef.current?.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const buttons = Array.from(popup.current?.querySelectorAll('button') ?? []);
      if (!buttons.length) return;
      event.preventDefault();
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      buttons[index < 0 ? (step > 0 ? 0 : buttons.length - 1) : (index + step + buttons.length) % buttons.length]?.focus();
    }
  }}>
    <div className={styles.composerAnchor}>
    {commands}
    <PromptBox inputRef={inputRef} value={value} onValueChange={changeValue}
      onSubmit={async message => {
        if (menu === 'actions' && slashQuery.test(message)) return false;
        if (!(await onSubmit(message, { agentId, mode, model, reasoning: reasoning?.id, serviceTier: serviceTier?.id, skill, files: files.map(item => item.file) }))) return false;
        setFiles([]);
        setSkill(null);
        setMenu(null);
        return true;
      }}
      beamStrength={newProject ? 0.78 : undefined}
      glass={newProject}
      hasAttachment={newProject && files.length > 0}
      placeholder={newProject || !canPick ? 'Describe what you want to build…' : mentions.length ? 'Describe changes to the selected elements…' : 'Describe a change…'}
      inputProps={{
        'aria-label': 'Message Agent',
        readOnly: newProject && readOnly,
        onPaste: event => {
          if (readOnly) return;
          const items = Array.from(event.clipboardData?.files ?? []);
          if (items.length > 0) {
            addPickedFiles(items);
          }
        },
        onKeyDown: event => {
          if (!menu || event.nativeEvent.isComposing) return;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') return;
          if (event.key === 'Enter' && menu === 'actions' && slashQuery.test(value.trimStart())) {
            event.preventDefault();
            popup.current?.querySelector('button')?.click();
          }
        },
      }}
      efforts={efforts} disabled={listening || (!newProject && readOnly)} sendDisabled={!ready || readOnly || runState === 'preparing'}
      status={runState !== 'idle' ? 'streaming' : 'idle'} onStop={onStop} hint={null}
      leading={hasContext ? <div className={styles.composerContext}>
        {replyTo && (
          <div className={styles.composerReply} role="status">
            <ArrowBendUpLeftIcon size={13} aria-hidden="true" className={styles.composerReplyIcon} />
            <span className={styles.composerReplyText} title={replyTo.excerpt}>
              <strong>{replyTo.author}</strong>: {replyTo.excerpt}
            </span>
            <button
              type="button"
              className={styles.composerReplyDismiss}
              aria-label="Cancel reply"
              title="Cancel reply"
              onClick={() => onClearReply?.()}
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        )}
        {mentions.map(mention => <button type="button" key={mention.file + ':' + mention.id}
          title={mention.label + ' · ' + mention.file + ' · ' + mention.id}
          aria-label={`Remove selected ${mention.tag}: ${mention.label}`} onClick={() => onRemoveMention(mention)}>
          <span>Editing @{mention.file} · {mention.tag}</span><X size={13} />
        </button>)}
        {context.map(item => <button type="button" key={item} aria-label={'Remove ' + item} title={item} onClick={() => onRemoveContext(item)}><span>{item}</span><X size={13} /></button>)}
        {files.map(item => <button type="button" key={item.id} aria-label={'Remove file ' + item.file.name} title={item.file.name} disabled={newProject && runState !== 'idle'}
          onClick={() => setFiles(current => current.filter(file => file.id !== item.id))}><span>{item.file.name}</span><X size={13} /></button>)}
        {skill && <button type="button" aria-label="Remove skill" onClick={() => setSkill(null)}><span>/{skill.displayName?.en || skill.name}</span><X size={13} /></button>}
        {mode !== 'Build' && <button type="button" aria-label="Reset chat mode" onClick={() => setMode('Build')}><span>{mode}</span><X size={13} /></button>}
      </div> : null}
      actions={<>
        <button className={styles.iconButton} type="button" disabled={readOnly || (newProject && runState !== 'idle')} aria-label="Add file" title="Add file" onClick={() => fileInput.current?.click()}><PaperclipIcon size={17} /></button>
        <input ref={fileInput} type="file" hidden multiple onChange={event => {
          addPickedFiles(Array.from(event.target.files ?? []));
          event.target.value = '';
          inputRef.current?.focus();
        }} />
        <div className={styles.composerEnd}>
          {active && <AgentModelControl agents={agents} choice={choice} cloud={cloud}
            onChoiceChange={onChoiceChange} renderConnection={renderConnection} disabled={readOnly || runState !== 'idle'} />}
          <button className={styles.iconButton} type="button" aria-label={listening ? 'Stop voice input' : 'Start voice input'}
            disabled={readOnly || runState !== 'idle'} title={listening ? 'Stop voice input' : 'Voice input'}
            aria-pressed={listening} onClick={toggleVoice}><Mic size={17} /></button>
        </div>
      </>}
    />
    </div>
    {voiceStatus && <p className={styles.voiceStatus} role="status">{voiceStatus}</p>}
  </div>;
}

function AgentModelControl({ agents, choice, cloud, onChoiceChange, renderConnection, disabled }: {
  agents: AgentInfo[] | null;
  cloud?: boolean;
  choice: WorkbenchModelChoice;
  onChoiceChange: (choice: WorkbenchModelChoice) => void;
  renderConnection: (id: WorkbenchAgentId) => ReactNode;
  disabled: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const options = getWorkbenchModelOptions(agents, choice);
  const label = [options.model?.label || workbenchAgents[choice.agentId] + ' · Auto',
    options.reasoning.find(item => item.id === choice.reasoning)?.label].filter(Boolean).join(' · ');
  return <>
    <button ref={trigger} className={styles.composerModel} type="button" title={label} aria-label={'Choose model: ' + label}
      disabled={disabled} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => setOpen(value => !value)}>
      <ModelMark agent={choice.agentId} model={choice.modelId} /><span>{label}</span>
      <CaretDownIcon size={13} aria-hidden="true" />
    </button>
    {open && <WorkbenchModelPicker id={id} trigger={trigger} agents={agents} cloud={cloud} value={choice}
      onChange={onChoiceChange} onClose={() => setOpen(false)} renderConnection={renderConnection} />}
  </>;
}
