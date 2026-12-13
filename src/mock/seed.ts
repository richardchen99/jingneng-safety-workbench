import type { DataState, Judgment, Finding } from '../domain/types';
import { enterprises, users } from './enterprises';
import { makeStandards } from './standards';
import { buildSnapshot } from '../domain/workflow';
export function createSeed(now=new Date()):DataState {
  const date=(days:number)=>new Date(now.getTime()+days*86400000).toISOString().slice(0,10);
  const stamp=(days:number)=>`${date(days)}T08:30:00.000Z`;
  const {documents,rules}=makeStandards(stamp(-90));
  const d:DataState={schemaVersion:1,initializedAt:now.toISOString(),enterprises,users,documents,rules,tasks:[],checks:[],evidence:[],judgments:[],findings:[],reports:[],audit:[]};
  const order=[0,2,4,6,1,7,0,2,4,6,1,5];
  for(let ti=0;ti<12;ti++){
    const ent=enterprises[order[ti]];const history=ti>=6;
    const task={id:`task-${ti+1}`,code:`AP-${now.getFullYear()}-${String(ti+1).padStart(3,'0')}`,name:ti===0?'北川热电 · 年度安全综合查评':`${ent.shortName} · ${history?'专项复查':'季度安全查评'}`,enterpriseId:ent.id,industry:ent.industry,
      scope:history?'设备与管理重点抽查':'全厂设备及管理体系综合查评',specialties:[...new Set(rules.filter(r=>r.industry===ent.industry).map(r=>r.specialty))],equipment:ent.equipment,
      executorId:'user-2',reviewerId:'user-3',startDate:date(history?-45-ti:-5+ti),dueDate:date(history?-20-ti:10+ti),createdAt:stamp(history?-46-ti:-7),
      standardVersions:documents.filter(doc=>rules.some(r=>r.industry===ent.industry&&r.documentId===doc.id)).map(doc=>`${doc.id}@${doc.version}`)};
    d.tasks.push(task);
    const items=rules.filter(r=>r.industry===ent.industry).slice(0,history?6:undefined);
    items.forEach((rule,ci)=>{
      const c={id:`check-${ti+1}-${ci+1}`,taskId:task.id,checkItemId:rule.id,rule:structuredClone(rule),status:'未查评' as DataState['checks'][number]['status']};d.checks.push(c);
      if(history || (ti===0&&ci<12)){
        const idx=d.evidence.length+1;const bad=history?ci<2:ci<6;
        const contentText=`${ent.name}\n${rule.template.name}\n材料编号：EV-${String(idx).padStart(4,'0')}\n设备范围：${rule.equipment}\n检查日期：${date(history?-30-ti:-2)}\n记录人：李承安\n\n检查内容：${rule.elements.action}\n${!history&&ci===9?'适用性核验：本期该条目对应设备已退役隔离，设备清册和退出运行批准记录已经复核；本次查评不适用。':bad?`检查发现：${rule.evidenceRequirements[0]}尚未完成专项更新，现有记录与现场状态存在差异。整改建议：按批准方案补充试验与记录，复核后恢复完整管理。`:`核验结果：${rule.criterion}。台账与现场核对一致，记录经运行负责人签署。`}\n\n材料清单：${rule.evidenceRequirements.join('、')}\n记录说明：本材料为自编示例，用于演示证据引用及业务流转。`;
        const e={id:`evidence-${idx}`,code:`EV-${String(idx).padStart(4,'0')}`,taskId:task.id,taskCheckId:c.id,enterpriseId:ent.id,fileName:`${rule.title}核验记录.txt`,mime:'text/plain',size:new TextEncoder().encode(contentText).length,collectorId:'user-2',collectedAt:stamp(history?-30-ti:-2),description:bad?`${rule.title}存在异常，相关记录待补充。`:`${rule.title}现场核验与台账一致。`,contentText};
        d.evidence.push(e);
        const outcome=bad?'不符合':(!history&&ci===9?'不适用':!history&&ci===11?'证据不足':'符合');
        const confirmed=history||ci<10;
        c.status=confirmed?'已确认':ci===10?'待复核':'草稿';
        const j:Judgment={id:`judgment-${ti+1}-${ci+1}`,taskCheckId:c.id,clauseIds:[rule.clauseId],evidenceIds:[e.id],outcome,deduction:bad?(ci%2?2:3):0,
          reason:outcome==='不适用'?'本期该设备处于退役隔离范围，设备清册已核验。':bad?'依据现场核验记录与条款要求，当前证明材料和措施落实存在差异。':'经检查记录、台账与现场状态比对，符合自编细则的核验要求。',
          issue:bad?`${rule.title}记录与现场状态不一致，需补充核验并完善闭环。`:'',majorBasis:!history&&ci===4?'关键保护试验缺失，须优先安排专项试验；重大等级仅为演示专家判定。':'',
          suspectedMajor:!history&&ci===4,actorId:'user-2',at:stamp(history?-29-ti:-1),reviewerId:confirmed?'user-3':undefined,reviewedAt:confirmed?stamp(history?-28-ti:-1):undefined,reviewComment:confirmed?'条款和证据已核验，确认该判定。':undefined,revision:1,adoptedSuggestion:ci%2===0};
        d.judgments.push(j);
        d.audit.push({id:`audit-j-${j.id}`,actorId:confirmed?'user-3':'user-2',at:j.reviewedAt??j.at,action:confirmed?'确认专家判定':'保存判定草稿',entityType:'判定',entityId:j.id,before:null,after:structuredClone(j),relatedIds:[task.id,c.id]});
        if(bad){
          const n=d.findings.length+1;const status:Finding['status']=history?(ti%3===0?'已闭环':ti%3===1?'待复核':'整改中'):(ci===0?'退回整改':ci===1?'整改中':ci===2?'待复核':'待整改');
          const f:Finding={id:`finding-${n}`,code:`HZ-${String(n).padStart(3,'0')}`,judgmentId:j.id,taskCheckId:c.id,taskId:task.id,enterpriseId:ent.id,title:rule.title,description:j.issue,clauseId:rule.clauseId,clauseText:rule.original,risk:j.suspectedMajor?'重大':ci===0?'较大':rule.risk,
            ownerId:users.find(u=>u.role==='整改负责人'&&u.enterpriseIds.includes(ent.id))!.id,dueDate:date(history?-10-ti:ci<2?-2:ci+4),status,measures:status==='待整改'?'':'已组织责任班组核查现场，补充相关台账并落实措施，申请独立验收。',
            evidenceIds:status==='待整改'?[]:[e.id],createdAt:j.reviewedAt!,closedAt:status==='已闭环'?stamp(-12-ti):undefined,reviewComment:status==='退回整改'?'请补充整改后的专项核验记录，并说明措施落实情况。':status==='已闭环'?'整改材料和现场核验一致，确认闭环。':'',
            history:[{at:j.reviewedAt!,actorId:'user-3',action:'查评转隐患',comment:j.issue}]};
          if(status!=='待整改')f.history.push({at:stamp(history?-15-ti:0),actorId:f.ownerId,action:'提交整改措施',comment:f.measures});
          if(status==='已闭环'||status==='退回整改')f.history.push({at:f.closedAt??stamp(0),actorId:'user-3',action:status==='已闭环'?'复核通过':'复核退回',comment:f.reviewComment});
          d.findings.push(f);
          d.audit.push({id:`audit-f-${f.id}`,actorId:'user-3',at:f.createdAt,action:'建立隐患台账',entityType:'隐患',entityId:f.id,before:null,after:structuredClone(f),relatedIds:[task.id,c.id,j.id]});
        }
      }
    });
    d.audit.push({id:`audit-task-${task.id}`,actorId:'user-1',at:task.createdAt,action:'创建查评任务',entityType:'任务',entityId:task.id,before:null,after:structuredClone(task),relatedIds:[task.id]});
  }
  for(const task of d.tasks.slice(6)){
    const report={id:`report-${d.reports.length+1}`,code:`RP-${String(d.reports.length+1).padStart(3,'0')}`,taskId:task.id,version:1,kind:'最终报告' as const,createdAt:stamp(-14),actorId:'user-3',snapshot:buildSnapshot(d,task.id)};
    d.reports.push(report);d.audit.push({id:`audit-report-${report.id}`,actorId:'user-3',at:report.createdAt,action:'生成报告快照',entityType:'报告',entityId:report.id,before:null,after:{id:report.id,version:1},relatedIds:[task.id]});
  }
  d.audit.sort((a,b)=>b.at.localeCompare(a.at));return d;
}
