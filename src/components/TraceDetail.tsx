import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useWorkbench } from '../state/WorkbenchProvider';
import { userName } from '../state/selectors';
import { traceIssues } from '../domain/traceability';
import { Modal, Badge, Button, formatDate } from './ui';
import { EvidencePreview } from './EvidencePreview';
import type { Evidence } from '../domain/types';
export function TraceDetail({checkId,onClose}:{checkId:string;onClose:()=>void}){
  const {data}=useWorkbench();const c=data.checks.find(c=>c.id===checkId);const [ev,setEv]=useState<Evidence>();
  if(!c)return <Modal title="追溯记录" onClose={onClose}><p>关联记录不存在。</p></Modal>;
  const j=data.judgments.find(j=>j.taskCheckId===c.id);const doc=data.documents.find(d=>d.id===c.rule.documentId);const finding=data.findings.find(f=>f.taskCheckId===c.id);
  const audits=data.audit.filter(a=>a.relatedIds.includes(c.id)||a.entityId===j?.id);
  return <><Modal title="查评依据 · 完整追溯链" onClose={onClose} wide>
    <div className="trace-chain"><span>来源文档</span><i>→</i><span>条款 / 要素</span><i>→</i><span>查评项</span><i>→</i><span>证据 / 判定</span><i>→</i><span>隐患 / 修改记录</span></div>
    <h3>{c.rule.title} <Badge>{c.status}</Badge></h3><p className="muted">{doc?.code} · {doc?.name} · 任务采用版本 {c.rule.version}</p>
    <blockquote><b>条款 {c.rule.clauseNumber} · {c.rule.clauseId}</b><p>{c.rule.original}</p></blockquote>
    <dl className="detail-grid">{Object.entries(c.rule.elements).map(([k,v])=><div key={k}><dt>{{responsibility:'责任主体',action:'动作',frequency:'频次',applicability:'适用条件',proof:'证明要求'}[k]}</dt><dd>{v}</dd></div>)}</dl>
    <h4>判定标准与计分</h4><p>{c.rule.criterion}</p><p className="muted">{c.rule.deductionRule} · 满分 {c.rule.maxScore}</p>
    <h4>七项追溯记录</h4><dl className="detail-grid"><div><dt>查评项</dt><dd>{c.id}</dd></div><div><dt>条款依据</dt><dd>{j?.clauseIds.join('、')??c.rule.clauseId}</dd></div><div><dt>证据材料</dt><dd>{j?.evidenceIds.map(id=>{const e=data.evidence.find(e=>e.id===id);return e?<Button key={id} variant="ghost" onClick={()=>setEv(e)}>{e.code}</Button>:id;})??'待采集'}</dd></div><div><dt>判定结果</dt><dd>{j?<>{j.outcome} · 扣 {j.deduction} 分</>:'尚未判定'}</dd></div><div><dt>判定人</dt><dd>{userName(data,j?.actorId)} / 复核 {userName(data,j?.reviewerId)}</dd></div><div><dt>判定时间</dt><dd>{formatDate(j?.at)}</dd></div><div><dt>修改记录</dt><dd>第 {j?.revision??0} 版 · {audits.length} 条事件</dd></div></dl>
    {j&&<p className={`callout ${traceIssues(data,j).length?'warning':''}`}>{traceIssues(data,j).join('；')||'条款、证据、判定与独立复核记录完整。'}</p>}
    {finding&&<p>关联隐患：<Link to={`/findings?id=${finding.id}`} onClick={onClose}>{finding.code} · {finding.title}</Link></p>}
    <div className="timeline">{audits.map(a=><div key={a.id}><strong>{a.action}</strong><small>{userName(data,a.actorId)} · {formatDate(a.at)}</small><details><summary>查看修改前后值</summary><pre>{JSON.stringify({修改前:a.before,修改后:a.after},null,2)}</pre></details></div>)}</div>
  </Modal>{ev&&<EvidencePreview evidence={ev} onClose={()=>setEv(undefined)}/>}</>;
}
