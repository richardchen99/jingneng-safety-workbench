import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { X, Inbox, ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react';
export function Button({children,variant='secondary',busy=false,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{variant?:'primary'|'secondary'|'ghost'|'danger';busy?:boolean}){
  return <button {...props} disabled={props.disabled||busy} className={`button ${variant} ${props.className??''}`}>{busy&&<LoaderCircle size={16} className="spin"/>}{children}</button>;
}
export function Badge({children,tone='neutral'}:{children:ReactNode;tone?:string}){
  const content=typeof children==='string'?children:'';
  const color=tone==='neutral'?(/已确认|已完成|符合$|已发布|闭环/.test(content)&&content!=='不符合'?'success':/重大|不符合|退回|逾期/.test(content)?'danger':/待|草稿|较大|不足/.test(content)?'warning':tone):tone;
  return <span className={`badge ${color}`}>{children}</span>;
}
export function Panel({title,subtitle,action,children,className=''}:{title?:ReactNode;subtitle?:ReactNode;action?:ReactNode;children:ReactNode;className?:string}){
  return <section className={`panel ${className}`}>{(title||action)&&<div className="panel-heading"><div><h3>{title}</h3>{subtitle&&<p>{subtitle}</p>}</div>{action}</div>}<div className="panel-body">{children}</div></section>;
}
export function PageHeader({eyebrow='安全查评工作区',title,description,actions}:{eyebrow?:string;title:string;description?:ReactNode;actions?:ReactNode}){
  return <header className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{description&&<p>{description}</p>}</div><div className="actions">{actions}</div></header>;
}
export function Field({label,children,hint,required=false}:{label:string;children:ReactNode;hint?:string;required?:boolean}){
  return <label className="field"><span>{label}{required&&<b aria-label="必填"> *</b>}</span>{children}{hint&&<small>{hint}</small>}</label>;
}
export function Empty({title='暂无记录',description='调整筛选条件，或开始创建新的业务记录。',action}:{title?:string;description?:string;action?:ReactNode}){
  return <div className="empty"><Inbox size={30}/><h3>{title}</h3><p>{description}</p>{action}</div>;
}
export function Progress({value,label}:{value:number;label?:string}){return <div className="progress-wrap"><div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}><span style={{width:`${Math.min(100,Math.max(0,value))}%`}}/></div><span>{label??`${value}%`}</span></div>;}
export function Stat({label,value,detail,icon,onClick,tone=''}:{label:string;value:ReactNode;detail?:ReactNode;icon?:ReactNode;onClick?:()=>void;tone?:string}){
  const inner=<><div className="stat-top"><span>{label}</span>{icon}</div><strong>{value}</strong><p>{detail}</p></>;
  return onClick?<button className={`stat ${tone}`} onClick={onClick}>{inner}</button>:<div className={`stat ${tone}`}>{inner}</div>;
}
export function Tabs({items,value,onChange}:{items:{value:string;label:string;count?:number}[];value:string;onChange:(s:string)=>void}){
  return <div className="tabs" role="tablist">{items.map(t=><button key={t.value} role="tab" aria-selected={value===t.value} className={value===t.value?'active':''} onClick={()=>onChange(t.value)}>{t.label}{t.count!==undefined&&<span>{t.count}</span>}</button>)}</div>;
}
export interface Column<T>{key:string;title:ReactNode;render:(row:T)=>ReactNode;width?:string}
export function Table<T extends {id:string}>({rows,columns,pageSize=8,empty='暂无符合条件的记录'}:{rows:T[];columns:Column<T>[];pageSize?:number;empty?:string}){
  const [page,setPage]=useState(1);useEffect(()=>setPage(1),[rows]);const pages=Math.max(1,Math.ceil(rows.length/pageSize));const current=Math.min(page,pages);
  return <><div className="table-scroll"><table><thead><tr>{columns.map(c=><th key={c.key} style={{width:c.width}}>{c.title}</th>)}</tr></thead><tbody>{rows.slice((current-1)*pageSize,current*pageSize).map(row=><tr key={row.id}>{columns.map(c=><td key={c.key}>{c.render(row)}</td>)}</tr>)}</tbody></table>{!rows.length&&<Empty title={empty}/>}</div>{rows.length>0&&<div className="pagination"><span>共 {rows.length} 条 · 每页 {pageSize} 条</span><div><Button aria-label="上一页" disabled={current===1} onClick={()=>setPage(current-1)}><ChevronLeft size={16}/></Button><span>{current} / {pages}</span><Button aria-label="下一页" disabled={current===pages} onClick={()=>setPage(current+1)}><ChevronRight size={16}/></Button></div></div>}</>;
}
const modalStack:symbol[]=[];
export function Modal({title,children,onClose,wide=false,footer}:{title:string;children:ReactNode;onClose:()=>void;wide?:boolean;footer?:ReactNode}){
  const ref=useRef<HTMLDivElement>(null);
  const closeRef=useRef(onClose);closeRef.current=onClose;
  useEffect(()=>{
    const id=Symbol();modalStack.push(id);
    const previous=document.activeElement as HTMLElement|null;const overflow=document.body.style.overflow;document.body.style.overflow='hidden';
    ref.current?.querySelector<HTMLElement>('input,select,textarea,button,[tabindex]')?.focus();
    const key=(e:KeyboardEvent)=>{if(modalStack.at(-1)!==id)return;if(e.key==='Escape'){e.stopPropagation();closeRef.current();}if(e.key==='Tab'){const items=[...ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]')??[]];const first=items[0],last=items[items.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}};
    document.addEventListener('keydown',key);return()=>{modalStack.splice(modalStack.indexOf(id),1);document.body.style.overflow=overflow;document.removeEventListener('keydown',key);previous?.focus();};
  },[]);
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div ref={ref} className={`modal ${wide?'wide':''}`} role="dialog" aria-modal="true" aria-label={title}><div className="modal-heading"><h2>{title}</h2><Button variant="ghost" onClick={onClose} aria-label="关闭"><X size={20}/></Button></div><div className="modal-content">{children}</div>{footer&&<div className="modal-footer">{footer}</div>}</div></div>;
}
export const formatDate=(value?:string)=>value?new Date(value).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';
