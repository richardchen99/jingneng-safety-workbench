import type { DataState, Suggestion } from '../domain/types';
export function requestSuggestion(data:DataState, taskCheckId:string):Suggestion {
  const c=data.checks.find(c=>c.id===taskCheckId);if(!c)throw new Error('查评项不存在');
  const evidence=data.evidence.filter(e=>e.taskCheckId===c.id);const gaps:string[]=[];
  if(!evidence.length)gaps.push(`需补充${c.rule.evidenceRequirements.join('、')}`);
  const readable=evidence.filter(e=>e.contentText.trim());
  if(evidence.some(e=>!e.contentText.trim()))gaps.push('非文本附件需专家人工核验，当前仅使用采集说明');
  const text=evidence.map(e=>`${e.description}\n${e.contentText}`).join('\n');
  const abnormal=/尚未|不一致|失效|异常，|缺失|未完成|未落实/.test(text);
  return {outcome:!evidence.length?'证据不足':abnormal?'不符合':'符合',deduction:abnormal?Math.min(2,c.rule.maxScore):0,
    summary:!evidence.length?'当前没有关联材料，需补证后判定。':abnormal?'材料说明中存在异常线索，建议专家核验差异。':'材料已关联，建议按检查方法核对后作出判定。',
    reasoning:`条款 ${c.rule.clauseNumber} 要求：${c.rule.criterion}。已关联 ${evidence.length} 份材料，其中 ${readable.length} 份有可读文本。此建议由演示规则匹配生成，不代表模型识别或最终结论。`,
    clauseId:c.rule.clauseId,evidenceIds:evidence.map(e=>e.id),gaps,suspectedMajor:c.rule.risk==='较大'&&/保护.*缺失|切断.*失效|未经检测/.test(text)};
}
