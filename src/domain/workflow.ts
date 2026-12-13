import type { DataState, JudgmentInput, TaskInput, Evidence, Rule, StandardDocument, User, AuditEvent, Judgment, Report } from './types';
import { canManage, canExecute, canReview, canRectify, canSeeEnterprise } from './permissions';
import { traceIssues } from './traceability';
import { calculateScore } from './scoring';
export type Command =
  | {type:'createTask'; input:TaskInput}
  | {type:'saveJudgment'; input:JudgmentInput}
  | {type:'confirmJudgment'; judgmentId:string; approve:boolean; comment:string}
  | {type:'addEvidence'; evidence:Omit<Evidence,'id'|'code'|'collectorId'|'collectedAt'|'enterpriseId'>}
  | {type:'updateEvidence'; id:string; description:string; taskCheckId:string}
  | {type:'startFinding'; id:string}
  | {type:'submitRectification'; id:string; measures:string; evidenceIds:string[]; dueDate?:string}
  | {type:'reviewFinding'; id:string; approve:boolean; comment:string}
  | {type:'assignTask'; id:string; executorId:string; reviewerId:string}
  | {type:'createRule'; rule:Rule}
  | {type:'reviewRule'; id:string; comment:string}
  | {type:'publishRule'; id:string; comment:string}
  | {type:'addDocument'; document:StandardDocument}
  | {type:'generateReport'; taskId:string; kind:Report['kind']};
export class BusinessError extends Error {}
export const newId = (prefix:string) => `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
function ensure(condition:unknown, message:string): asserts condition { if(!condition) throw new BusinessError(message); }
const validDate=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export function matchingRules(data:DataState, input:TaskInput) {
  const ent=data.enterprises.find(e=>e.id===input.enterpriseId);
  const latest=new Map<string,Rule>();
  for(const r of data.rules.filter(r=>r.status==='已发布')){
    let root=r;const seen=new Set<string>();
    while(root.parentId&&!seen.has(root.id)){seen.add(root.id);const parent=data.rules.find(v=>v.id===root.parentId);if(!parent)break;root=parent;}
    const prev=latest.get(root.id);
    if(!prev||r.updatedAt>prev.updatedAt||(r.updatedAt===prev.updatedAt&&r.version.localeCompare(prev.version,undefined,{numeric:true})>0))latest.set(root.id,r);
  }
  return [...latest.values()].filter(r=>r.industry===ent?.industry && input.specialties.includes(r.specialty) && (r.equipment==='全厂'||input.equipment.includes(r.equipment)));
}
export function buildSnapshot(data:DataState, taskId:string) {
  const task=data.tasks.find(t=>t.id===taskId)!;
  const checks=data.checks.filter(c=>c.taskId===taskId); const ids=new Set(checks.map(c=>c.id));
  return structuredClone({task,enterprise:data.enterprises.find(e=>e.id===task.enterpriseId)!,checks,
    judgments:data.judgments.filter(j=>ids.has(j.taskCheckId)),evidence:data.evidence.filter(e=>e.taskId===taskId),
    findings:data.findings.filter(f=>f.taskId===taskId),audit:data.audit.filter(a=>a.relatedIds.includes(taskId)||a.entityId===taskId),
    documents:data.documents.filter(d=>checks.some(c=>c.rule.documentId===d.id)),users:data.users});
}
export function applyCommand(source:DataState, command:Command, actor:User, at=new Date().toISOString()):DataState {
  const d=structuredClone(source); let before:unknown=null; let after:unknown=null; let entityId=''; let entityType=''; let relatedIds:string[]=[]; let action='';
  const taskFor=(id:string)=>{const t=d.tasks.find(t=>t.id===id);ensure(t,'任务不存在');ensure(canSeeEnterprise(actor,t.enterpriseId),'当前人员无该企业权限');return t;};
  switch(command.type) {
    case 'createTask': {
      ensure(canManage(actor),'仅集团管理人员可创建任务'); const x=command.input;
      ensure(x.name.trim(),'请填写任务名称'); ensure(x.scope.trim(),'请填写检查范围');
      const ent=d.enterprises.find(e=>e.id===x.enterpriseId);ensure(ent&&canSeeEnterprise(actor,ent.id),'请选择可管理的企业');
      ensure(validDate(x.startDate)&&validDate(x.dueDate)&&x.startDate<=x.dueDate,'开始与截止日期无效');
      ensure(x.equipment.every(item=>ent.equipment.includes(item)),'设备范围不属于所选企业');
      const ex=d.users.find(u=>u.id===x.executorId),rv=d.users.find(u=>u.id===x.reviewerId);
      ensure(ex?.role==='查评专家'&&rv?.role==='查评专家'&&ex.id!==rv.id&&canSeeEnterprise(ex,ent.id)&&canSeeEnterprise(rv,ent.id),'执行与复核需选择不同且有企业权限的专家');
      const rules=matchingRules(d,x);ensure(rules.length,'所选范围没有已发布查评项');
      const task={...x,name:x.name.trim(),id:newId('task'),code:`AP-${at.slice(0,4)}-${String(d.tasks.length+1).padStart(3,'0')}`,industry:ent.industry,createdAt:at,standardVersions:[...new Set(rules.map(r=>`${r.documentId}@${r.version}`))]};
      d.tasks.unshift(task);d.checks.push(...rules.map(rule=>({id:newId('check'),taskId:task.id,checkItemId:rule.id,rule:structuredClone(rule),status:'未查评' as const})));
      after=task;entityId=task.id;entityType='任务';action='创建查评任务';break;
    }
    case 'assignTask': {
      ensure(canManage(actor),'仅管理人员可分配任务');const t=taskFor(command.id);before=structuredClone(t);
      ensure(!d.judgments.some(j=>d.checks.some(c=>c.taskId===t.id&&c.id===j.taskCheckId)),'任务已有判定，人员已锁定');
      const ex=d.users.find(u=>u.id===command.executorId),rv=d.users.find(u=>u.id===command.reviewerId);
      ensure(ex?.role==='查评专家'&&rv?.role==='查评专家'&&ex.id!==rv.id&&canSeeEnterprise(ex,t.enterpriseId)&&canSeeEnterprise(rv,t.enterpriseId),'请选择不同且有企业权限的专家');
      t.executorId=ex.id;t.reviewerId=rv.id;after=t;entityId=t.id;entityType='任务';action='分配查评人员';break;
    }
    case 'saveJudgment': {
      const x=command.input;const c=d.checks.find(c=>c.id===x.taskCheckId);ensure(c,'查评项不存在');const t=taskFor(c.taskId);ensure(canExecute(actor,t),'请切换至该任务执行专家');
      ensure(Number.isFinite(x.deduction)&&x.deduction>=0&&x.deduction<=c.rule.maxScore,'扣分必须在该项满分范围内');
      ensure(x.evidenceIds.every(id=>d.evidence.some(e=>e.id===id&&e.taskCheckId===c.id)),'证据必须属于当前查评项');
      if(x.submit) {
        ensure(x.outcome!=='证据不足','证据不足可保存草稿，补证后再提交复核');ensure(x.evidenceIds.length,'请关联至少一份核验证据');ensure(x.reason.trim(),'请填写判定理由');
        if(x.outcome==='不符合')ensure(x.issue.trim()&&x.deduction>0,'不符合需填写问题描述和有效扣分');
        if(x.suspectedMajor)ensure(x.outcome==='不符合'&&x.majorBasis.trim(),'疑似重大隐患须判定为不符合，并填写专家核验依据');
      }
      const old=d.judgments.find(j=>j.taskCheckId===c.id);before=old?structuredClone(old):null;
      ensure(!old?.reviewerId || !d.findings.some(f=>f.judgmentId===old.id&&f.status==='已闭环'),'已闭环隐患关联判定不可改写，请创建后续查评任务');
      const j:Judgment={id:old?.id??newId('judgment'),taskCheckId:c.id,clauseIds:[c.rule.clauseId],evidenceIds:x.evidenceIds,outcome:x.outcome,deduction:x.outcome==='不符合'?x.deduction:0,
        reason:x.reason.trim(),issue:x.issue.trim(),majorBasis:x.majorBasis.trim(),suspectedMajor:x.suspectedMajor,actorId:actor.id,at,revision:(old?.revision??0)+1,adoptedSuggestion:x.adoptedSuggestion};
      d.judgments=d.judgments.filter(v=>v.taskCheckId!==c.id);d.judgments.push(j);c.status=x.submit?'待复核':'草稿';
      after=j;entityId=j.id;entityType='判定';relatedIds=[t.id,c.id];action=x.submit?'提交专家判定':'保存判定草稿';break;
    }
    case 'confirmJudgment': {
      const j=d.judgments.find(j=>j.id===command.judgmentId);ensure(j,'判定不存在');const c=d.checks.find(c=>c.id===j.taskCheckId)!;const t=taskFor(c.taskId);ensure(canReview(actor,t)&&actor.id!==j.actorId,'请由任务指定的独立复核专家确认');
      ensure(c.status==='待复核','仅待复核判定可确认');ensure(command.comment.trim(),'请填写复核意见');before=structuredClone(j);
      if(!command.approve){c.status='草稿';j.reviewComment=command.comment;action='退回查评判定';}
      else {
        ensure(j.outcome!=='证据不足','证据不足不能形成正式判定');
        ensure(Number.isFinite(j.deduction)&&j.deduction>=0&&j.deduction<=c.rule.maxScore,'扣分超出条目满分');
        ensure(j.outcome!=='不符合'||(j.issue.trim()&&j.deduction>0),'不符合须有问题描述与扣分依据');
        ensure(!j.suspectedMajor||(j.outcome==='不符合'&&j.majorBasis.trim()),'疑似重大隐患须判定为不符合，并提供专家核验依据');
        j.reviewerId=actor.id;j.reviewedAt=at;j.reviewComment=command.comment;
        ensure(!traceIssues(d,j).length,traceIssues(d,j).join('；'));c.status='已确认';action='确认专家判定';
        if(j.outcome==='不符合') {
          const existing=d.findings.find(f=>f.judgmentId===j.id);
          const owner=d.users.find(u=>u.role==='整改负责人'&&u.enterpriseIds.includes(t.enterpriseId));ensure(owner,'企业缺少整改负责人');
          const risk=j.suspectedMajor?'重大':c.rule.risk;
          const f=existing??{id:newId('finding'),code:`HZ-${String(d.findings.length+1).padStart(3,'0')}`,judgmentId:j.id,taskCheckId:c.id,taskId:t.id,enterpriseId:t.enterpriseId,
            title:c.rule.title,description:j.issue,clauseId:c.rule.clauseId,clauseText:c.rule.original,risk,ownerId:owner.id,
            dueDate:new Date(Date.parse(at)+(risk==='重大'?3:14)*86400000).toISOString().slice(0,10),status:'待整改' as const,measures:'',evidenceIds:[],createdAt:at,reviewComment:'',history:[]};
          f.description=j.issue;f.risk=risk;if(existing&&f.status==='已闭环'){f.status='待整改';delete f.closedAt;f.reviewComment='';}
          f.history.push({at,actorId:actor.id,action:existing?'更新查评依据':'查评转隐患',comment:command.comment});
          if(!existing)d.findings.unshift(f);relatedIds.push(f.id);
        } else {
          const linked=d.findings.find(f=>f.judgmentId===j.id);
          if(linked){linked.status='已闭环';linked.closedAt=at;linked.reviewComment=`重新判定为${j.outcome}：${command.comment}`;linked.history.push({at,actorId:actor.id,action:'判定修订结案',comment:linked.reviewComment});relatedIds.push(linked.id);}
        }
      }
      after=j;entityId=j.id;entityType='判定';relatedIds.push(t.id,c.id);break;
    }
    case 'addEvidence': {
      const x=command.evidence;const c=d.checks.find(c=>c.id===x.taskCheckId);ensure(c&&c.taskId===x.taskId,'请选择有效的任务与查评项');const t=taskFor(c.taskId);
      ensure(canExecute(actor,t)||actor.role==='管理人员'||(actor.role==='整改负责人'&&d.findings.some(f=>f.taskCheckId===c.id&&f.ownerId===actor.id)),'当前角色不能向该条目添加证据');
      ensure(x.description.trim(),'请填写材料说明');ensure(x.size>0&&x.size<=12*1024*1024,'单文件大小需为 1 字节至 12 MB');
      ensure(/\.(pdf|png|jpe?g|txt|md)$/i.test(x.fileName),'支持 PDF、PNG、JPEG、TXT 和 Markdown');
      ensure(!d.evidence.some(e=>e.taskCheckId===c.id&&e.fileName===x.fileName&&e.size===x.size),'当前条目已存在同名同大小材料');
      const e={...x,id:newId('evidence'),code:`EV-${String(d.evidence.length+1).padStart(4,'0')}`,enterpriseId:t.enterpriseId,collectorId:actor.id,collectedAt:at};
      d.evidence.unshift(e);after=e;entityId=e.id;entityType='证据';relatedIds=[t.id,c.id];action='采集条目证据';break;
    }
    case 'updateEvidence': {
      const e=d.evidence.find(e=>e.id===command.id);ensure(e,'证据不存在');taskFor(e.taskId);
      ensure(actor.id===e.collectorId||canManage(actor),'仅采集人或管理人员可调整说明');ensure(command.description.trim(),'说明不能为空');
      ensure(!d.judgments.some(j=>j.evidenceIds.includes(e.id))&&!d.findings.some(f=>f.evidenceIds.includes(e.id)),'证据已被判定或整改引用，内容和归属已锁定');
      const c=d.checks.find(c=>c.id===command.taskCheckId&&c.taskId===e.taskId);ensure(c,'证据仅可关联同一任务的查评项');
      before=structuredClone(e);e.description=command.description;e.taskCheckId=c.id;after=e;entityId=e.id;entityType='证据';relatedIds=[e.taskId,c.id];action='调整证据说明与归属';break;
    }
    case 'startFinding':
    case 'submitRectification':
    case 'reviewFinding': {
      const f=d.findings.find(f=>f.id===command.id);ensure(f,'隐患不存在');const t=taskFor(f.taskId);before=structuredClone(f);
      ensure(f.status!=='已闭环','已闭环隐患不可重复提交');
      if(command.type==='startFinding'){
        ensure(canRectify(actor,f),'请切换至该隐患整改负责人');ensure(['待整改','退回整改'].includes(f.status),'当前隐患已在处理');f.status='整改中';action='开始整改';
      } else if(command.type==='submitRectification'){
        ensure(canRectify(actor,f),'请切换至该隐患整改负责人');ensure(f.status!=='待复核','已申请复核，请等待专家处理');
        ensure(command.measures.trim()&&command.evidenceIds.length,'申请复核必须有整改措施和证明材料');
        ensure(command.evidenceIds.every(id=>d.evidence.some(e=>e.id===id&&e.taskCheckId===f.taskCheckId)),'整改证据须关联原查评项');
        f.measures=command.measures.trim();f.evidenceIds=command.evidenceIds;f.status='待复核';action='提交整改复核';
      } else {
        ensure(canReview(actor,t),'请切换至任务复核专家');ensure(f.status==='待复核','隐患尚未申请复核');ensure(command.comment.trim(),'请填写通过或退回意见');
        f.status=command.approve?'已闭环':'退回整改';f.reviewComment=command.comment;if(command.approve)f.closedAt=at;action=command.approve?'整改复核通过':'整改复核退回';
      }
      f.history.push({at,actorId:actor.id,action,comment:command.type==='reviewFinding'?command.comment:command.type==='submitRectification'?command.measures:'责任人接收并启动整改'});
      after=f;entityId=f.id;entityType='隐患';relatedIds=[t.id,f.taskCheckId,f.judgmentId];break;
    }
    case 'createRule': {
      ensure(actor.role==='查评专家'||canManage(actor),'当前角色不能整理细则');const r=structuredClone(command.rule);
      ensure(d.documents.some(doc=>doc.id===r.documentId),'请选择有效来源文档');ensure(r.title.trim()&&r.original.trim(),'条目标题和条款原文不能为空');
      if(r.parentId)ensure(d.rules.some(v=>v.id===r.parentId),'原版本不存在');
      ensure(Number.isFinite(r.maxScore)&&r.maxScore>0,'条目满分必须大于0');
      r.id=newId('rule');r.clauseId=newId('clause');r.status='草稿';r.reviews=[];r.updatedAt=at;
      d.rules.unshift(r);after=r;entityId=r.id;entityType='细则';action=r.parentId?'创建细则新版本':'创建结构化草稿';break;
    }
    case 'reviewRule':
    case 'publishRule': {
      ensure(actor.role==='查评专家','请切换至查评专家');const r=d.rules.find(r=>r.id===command.id);ensure(r,'细则不存在');before=structuredClone(r);
      ensure(command.comment.trim(),'请填写校对或发布意见');
      ensure(r.title&&r.original&&r.criterion&&r.method&&r.evidenceRequirements.length&&r.deductionRule&&r.maxScore>0&&Object.values(r.elements).every(v=>v.trim()),'条款、五类要素、判定方法和计分字段必须完整');
      if(command.type==='reviewRule') {
        ensure(r.status==='草稿'||r.status==='待第二人校对','当前版本已完成双人校对');
        ensure(!r.reviews.some(v=>v.actorId===actor.id),'两次校对必须由不同人员完成');
        const stage=r.status==='草稿'?'第一人校对':'第二人校对';r.reviews.push({actorId:actor.id,at,stage,comment:command.comment});r.status=stage==='第一人校对'?'待第二人校对':'待专家发布';action=stage;
      } else {
        ensure(r.status==='待专家发布'&&new Set(r.reviews.map(v=>v.actorId)).size===2,'发布前必须由两名独立人员校对');
        ensure(!r.reviews.some(v=>v.actorId===actor.id),'请由未参与校对的专家发布');
        r.reviews.push({actorId:actor.id,at,stage:'专家发布',comment:command.comment});r.status='已发布';
        if(r.parentId){const parent=d.rules.find(v=>v.id===r.parentId)!;parent.status='已发布';}
        action='专家发布细则';
      }
      r.updatedAt=at;after=r;entityId=r.id;entityType='细则';relatedIds=[r.documentId,r.clauseId];break;
    }
    case 'addDocument': {
      ensure(actor.role==='查评专家'||canManage(actor),'当前角色不能接收知识材料');
      ensure(command.document.name.trim(),'文档名称不能为空');
      const doc={...command.document,id:newId('doc'),selfAuthored:true,status:'待整理' as const};d.documents.unshift(doc);after=doc;entityId=doc.id;entityType='来源文档';action='接收人工整理材料';break;
    }
    case 'generateReport': {
      ensure(actor.role!=='整改负责人','当前角色不能生成查评报告');const t=taskFor(command.taskId);
      const checks=d.checks.filter(c=>c.taskId===t.id);const score=calculateScore(checks,d.judgments);
      if(command.kind==='最终报告')ensure(score.complete&&checks.every(c=>{const j=d.judgments.find(j=>j.taskCheckId===c.id);return j&&!traceIssues(d,j).length;}),'最终报告要求全部条目已独立复核且追溯完整');
      const report:Report={id:newId('report'),code:`RP-${String(d.reports.length+1).padStart(3,'0')}`,taskId:t.id,version:d.reports.filter(r=>r.taskId===t.id).length+1,kind:command.kind,createdAt:at,actorId:actor.id,snapshot:buildSnapshot(d,t.id)};
      d.reports.unshift(report);after={id:report.id,taskId:t.id,version:report.version,kind:report.kind};entityId=report.id;entityType='报告';relatedIds=[t.id];action='生成报告快照';break;
    }
  }
  const audit:AuditEvent={id:newId('audit'),actorId:actor.id,at,action,entityType,entityId,before,after:structuredClone(after),relatedIds};
  if(entityType==='报告')d.reports.find(r=>r.id===entityId)!.snapshot.audit.unshift(structuredClone(audit));
  d.audit.unshift(audit);return d;
}
