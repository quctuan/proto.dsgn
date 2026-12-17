import type { ReactRuntimeManifest } from './import-runtime.js';
import type { scanSwift } from './swift-import.js';

// Explicit ports for the V5 API. Never treat arbitrary Swift views as executable code.
export function swiftRuntime(scan: Awaited<ReturnType<typeof scanSwift>>): ReactRuntimeManifest | undefined {
  const values = Object.fromEntries(scan.tokens.map((t) => [t.name, t.value]));
  if (!values['--background-brand-strong'] || !values['--content-neutral-strong']) return;
  const ports = {
    SUIStatusChip: `
export function SUIStatusChip({title,variant='brand'}:{title:string;variant?:'brand'|'success'|'danger'|'warning'|'cancel'}) {
  const cancel=variant==='cancel';
  return <span style={{display:'inline-flex',alignItems:'center',minHeight:20,boxSizing:'border-box',
    padding:'2px 8px',borderRadius:999,fontSize:t['--font-size-xs'],lineHeight:t['--line-height-xs'],fontWeight:700,
    background:t['--background-'+(cancel?'neutral':variant)+'-strong'],
    color:t[cancel?'--content-neutral-light':'--content-neutral-white']}}>{title}</span>
}`,
    SUIStatusDot: `
export function SUIStatusDot({title,color=t['--content-success-default']}:{title:string;color?:string}) {
  return <span style={{display:'inline-flex',gap:8,alignItems:'center',color,fontSize:t['--font-size-sm'],lineHeight:t['--line-height-sm'],fontWeight:500}}>
    <span aria-hidden="true" style={{width:10,height:10,borderRadius:'50%',background:'currentColor'}}/>{title}
  </span>
}`,
    SUILineProgress: `
export function SUILineProgress({progress,label}:{progress:number;label:string}) {
  const value=Number.isFinite(progress)?Math.min(1,Math.max(0,progress)):0;
  const palette=value<=0.2?'--red-':'--brand-';
  return <div role="progressbar" aria-label={label} aria-valuenow={Math.round(value*100)}
    style={{height:12,borderRadius:6,overflow:'hidden',background:t['--gray-s100']}}>
    <div style={{height:'100%',width:value*100+'%',background:'linear-gradient(to right, '+t[palette+'s500']+', '+t[palette+'s300']+')'}}/>
  </div>
}`,
    SUITag: `
export function SUITag({text,type}:{text:string;type?:'red'|'yellow'|'green'}) {
  const tone=type==='red'?'danger':type==='yellow'?'warning':'success';
  return text?<span style={{display:'inline-flex',alignItems:'center',height:20,paddingInline:6,borderRadius:'12px 12px 12px 4px',
    color:t['--content-neutral-white'],background:t['--background-'+tone+'-strong'],boxShadow:'inset 0 0 0 1px '+t['--border-'+tone+'-light'],
    fontWeight:700,fontSize:t['--font-size-xs']}}>{text}</span>:null
}`,
    SUIButton: `
export function SUIButton({variant='defaultPrimary',size='large',disabled,children,style,...props}:
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'defaultPrimary'|'defaultSecondary'|'defaultText'|'dangerPrimary'|'dangerSecondary'|'successPrimary'|'successSecondary';
    size?: 'large'|'medium'|'small'
  }) {
  const tone = variant.startsWith('danger')?'danger':variant.startsWith('success')?'success':'brand';
  const primary = variant.endsWith('Primary');
  const [height,padding] = {large:[48,24],medium:[40,20],small:[32,16]}[size];
  return <button type="button" {...props} disabled={disabled} style={{
    display:'inline-flex',alignItems:'center',justifyContent:'center',gap:4,width:'100%',
    height,paddingInline:padding,border:0,borderRadius:999,fontFamily:'inherit',
    fontSize:t[size==='large'?'--font-size-md':'--font-size-sm'],fontWeight:Number(t['--font-weight-bold'] ?? 700),
    background:disabled?t['--background-neutral-disabled']:variant==='defaultText'?'transparent':t['--background-'+tone+(primary?'-strong':'-medium')],
    color:disabled?t['--content-neutral-disabled']:primary?t['--content-neutral-white']:t['--content-'+tone+'-default'],...style
  }}>{children}</button>
}`,
    SUICheckbox: `
export function SUICheckbox(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} type="checkbox" style={{width:24,height:24,accentColor:t['--background-brand-strong'],...props.style}}/>
}`,
    SUIRadioOption: `
export function SUIRadioOption(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} type="radio" style={{width:24,height:24,accentColor:t['--background-brand-strong'],...props.style}}/>
}`,
    SUIBottomSheetList: `
export function SUIBottomSheetList({title,items,onSelect,onClose}:{
  title:string;items:{id:string;title:string}[];onSelect:(id:string)=>void;onClose:()=>void
}) {
  const ref=React.useRef<HTMLDialogElement>(null);
  React.useEffect(()=>{ const el=ref.current!; el.showModal(); return ()=>el.close() },[]);
  return <dialog ref={ref} aria-label={title} onCancel={onClose} style={{
    margin:'auto auto 0',width:'100%',maxWidth:480,padding:'16px 20px 12px',border:0,
    borderRadius:'24px 24px 0 0',color:t['--content-neutral-strong'],background:t['--background-neutral-white']
  }}>
    <button type="button" onClick={onClose}>Đóng</button>
    <h2 style={{fontSize:t['--font-size-xl'],margin:'24px 0 16px'}}>{title}</h2>
    {items.map(item=><button key={item.id} type="button" onClick={()=>onSelect(item.id)}
      style={{display:'block',width:'100%',minHeight:48,textAlign:'left',background:'transparent',color:'inherit',border:0,font:'inherit'}}>{item.title}</button>)}
  </dialog>
}`,
  };
  const selected = Object.entries(ports).filter(([name]) => scan.views.has(name));
  if (!selected.length) return;
  const file = 'swift-ui.tsx';
  const source =
    "import * as React from 'react';\nexport const swiftTokens: Record<string,string> = " +
    JSON.stringify(values, null, 2) +
    ';\nconst t = swiftTokens;\n' +
    selected.map(([, body]) => body).join('\n');
  return {
    version: 1,
    components: [file],
    modules: {
      [file]: { source, dependencies: [], exports: ['swiftTokens', ...selected.map(([name]) => name)] },
    },
  };
}
