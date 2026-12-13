import type { DataState } from '../domain/types';
type RecordValue=Record<string,unknown>;
const record=(v:unknown):v is RecordValue=>!!v&&typeof v==='object'&&!Array.isArray(v);
const string=(v:unknown)=>typeof v==='string';
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(string);
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v);
const date=(v:unknown)=>string(v)&&!Number.isNaN(Date.parse(v as string));
const one=(v:unknown,values:string[])=>string(v)&&values.includes(v as string);
function requireFields(v:RecordValue,fields:string[]){return fields.every(k=>string(v[k]));}
function rule(v:unknown):boolean {
  if(!record(v)||!requireFields(v,['id','code','documentId','clauseId','clauseNumber','title','original','chapter','specialty','equipment','criterion','method','deductionRule','version','updatedAt']))return false;
  return record(v.elements)&&requireFields(v.elements,['responsibility','action','frequency','applicability','proof'])&&strings(v.evidenceRequirements)&&record(v.template)&&requireFields(v.template,['name','collection'])&&strings(v.template.fields)&&number(v.maxScore)&&(v.maxScore as number)>0&&
    one(v.industry,['燃煤','燃气','风电','光伏'])&&one(v.risk,['低','一般','较大','重大'])&&one(v.status,['草稿','待第二人校对','待专家发布','已发布'])&&Array.isArray(v.reviews)&&v.reviews.every(r=>record(r)&&requireFields(r,['actorId','at','stage','comment']));
}
function task(v:unknown):boolean {return record(v)&&requireFields(v,['id','code','name','enterpriseId','scope','executorId','reviewerId','startDate','dueDate','createdAt'])&&one(v.industry,['燃煤','燃气','风电','光伏'])&&strings(v.specialties)&&strings(v.equipment)&&strings(v.standardVersions)&&date(v.startDate)&&date(v.dueDate)&&(v.startDate as string)<=(v.dueDate as string);}
function evidence(v:unknown):boolean {return record(v)&&requireFields(v,['id','code','taskId','taskCheckId','enterpriseId','fileName','mime','collectorId','collectedAt','description','contentText'])&&number(v.size)&&(v.size as number)>0&&(v.size as number)<=12*1024*1024&&date(v.collectedAt)&&(!v.assetKey||string(v.assetKey));}
function judgment(v:unknown):boolean {return record(v)&&requireFields(v,['id','taskCheckId','reason','issue','majorBasis','actorId','at'])&&strings(v.clauseIds)&&strings(v.evidenceIds)&&one(v.outcome,['符合','不符合','不适用','证据不足'])&&number(v.deduction)&&(v.deduction as number)>=0&&number(v.revision)&&(v.revision as number)>=1&&date(v.at)&&typeof v.suspectedMajor==='boolean'&&typeof v.adoptedSuggestion==='boolean';}
function finding(v:unknown):boolean {return record(v)&&requireFields(v,['id','code','judgmentId','taskCheckId','taskId','enterpriseId','title','description','clauseId','clauseText','ownerId','dueDate','measures','createdAt','reviewComment'])&&one(v.risk,['低','一般','较大','重大'])&&one(v.status,['待整改','整改中','待复核','退回整改','已闭环'])&&strings(v.evidenceIds)&&Array.isArray(v.history)&&v.history.every(h=>record(h)&&requireFields(h,['at','actorId','action','comment']))&&date(v.dueDate);}
function audit(v:unknown):boolean {return record(v)&&requireFields(v,['id','actorId','at','action','entityType','entityId'])&&strings(v.relatedIds)&&date(v.at);}
export function validateDataState(value:unknown):asserts value is DataState {
  if(!record(value)||value.schemaVersion!==1||!date(value.initializedAt))throw new Error('业务快照版本或初始化日期无效');
  const validators:Record<string,(v:unknown)=>boolean>={
    enterprises:v=>record(v)&&requireFields(v,['id','name','shortName','region'])&&one(v.industry,['燃煤','燃气','风电','光伏'])&&strings(v.equipment),
    users:v=>record(v)&&requireFields(v,['id','name','title'])&&one(v.role,['管理人员','查评专家','整改负责人'])&&strings(v.enterpriseIds),
    documents:v=>record(v)&&requireFields(v,['id','code','name','version','effectiveAt','description'])&&one(v.status,['已发布','待整理'])&&typeof v.selfAuthored==='boolean',
    rules:rule,tasks:task,checks:v=>record(v)&&requireFields(v,['id','taskId','checkItemId'])&&rule(v.rule)&&one(v.status,['未查评','草稿','待复核','已确认']),evidence,judgments:judgment,findings:finding,audit,
    reports:v=>record(v)&&requireFields(v,['id','code','taskId','createdAt','actorId'])&&number(v.version)&&one(v.kind,['查评草稿','最终报告'])&&record(v.snapshot)&&task(v.snapshot.task)&&
      ['checks','judgments','evidence','findings','audit','documents','users'].every(k=>Array.isArray((v.snapshot as RecordValue)[k]))&&
      (v.snapshot.checks as unknown[]).every(c=>record(c)&&rule(c.rule)&&string(c.id))&&(v.snapshot.judgments as unknown[]).every(judgment)&&(v.snapshot.evidence as unknown[]).every(evidence)&&(v.snapshot.findings as unknown[]).every(finding)&&(v.snapshot.audit as unknown[]).every(audit)
  };
  for(const [key,fn] of Object.entries(validators)){
    const list=value[key];if(!Array.isArray(list)||list.length>50000||list.some(v=>!fn(v)))throw new Error(`${key} 含缺失或无效字段`);
    if(new Set(list.map(v=>(v as RecordValue).id)).size!==list.length)throw new Error(`${key} 含重复 ID`);
  }
  const d=value as unknown as DataState;
  if(d.enterprises.length===0||d.users.length===0)throw new Error('组织与人员不能为空');
  const has=(key:'tasks'|'checks'|'users'|'documents'|'enterprises'|'judgments'|'rules',id:string)=>d[key].some(x=>x.id===id);
  if(d.users.some(u=>u.enterpriseIds.some(id=>!has('enterprises',id)))||d.tasks.some(t=>!has('enterprises',t.enterpriseId)||!has('users',t.executorId)||!has('users',t.reviewerId)||t.executorId===t.reviewerId)||
    d.rules.some(r=>!has('documents',r.documentId)||(r.parentId&&!has('rules',r.parentId))||r.reviews.some(rv=>!has('users',rv.actorId)))||
    d.checks.some(c=>!has('tasks',c.taskId)||!has('documents',c.rule.documentId))||
    d.evidence.some(e=>!has('users',e.collectorId)||!d.checks.some(c=>c.id===e.taskCheckId&&c.taskId===e.taskId)||d.tasks.find(t=>t.id===e.taskId)?.enterpriseId!==e.enterpriseId)||
    d.judgments.some(j=>!has('users',j.actorId)||!!j.reviewerId&&!has('users',j.reviewerId)||!has('checks',j.taskCheckId)||j.evidenceIds.some(id=>!d.evidence.some(e=>e.id===id&&e.taskCheckId===j.taskCheckId))||j.deduction>(d.checks.find(c=>c.id===j.taskCheckId)?.rule.maxScore??0))||
    d.findings.some(f=>!d.judgments.some(j=>j.id===f.judgmentId&&j.taskCheckId===f.taskCheckId)||!d.checks.some(c=>c.id===f.taskCheckId&&c.taskId===f.taskId)||!has('users',f.ownerId)||f.evidenceIds.some(id=>!d.evidence.some(e=>e.id===id&&e.taskCheckId===f.taskCheckId)))||
    d.reports.some(r=>!has('tasks',r.taskId)||!has('users',r.actorId)||r.snapshot.task.id!==r.taskId||!r.snapshot.enterprise||!Array.isArray(r.snapshot.users))||
    d.audit.some(a=>!has('users',a.actorId)))throw new Error('业务快照含无效的企业、条目、人员或证据引用');
  if(new Set(d.judgments.map(j=>j.taskCheckId)).size!==d.judgments.length||new Set(d.findings.map(f=>f.judgmentId)).size!==d.findings.length)throw new Error('存在重复判定或隐患关联');
  for(const c of d.checks.filter(c=>c.status==='已确认')){const j=d.judgments.find(j=>j.taskCheckId===c.id);if(!j||!j.reviewerId||!j.reviewedAt||j.actorId===j.reviewerId||!j.evidenceIds.length||!j.clauseIds.includes(c.rule.clauseId)||j.outcome==='证据不足')throw new Error('正式判定缺少独立复核或条款证据');}
}
