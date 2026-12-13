import type { DataState, Judgment } from './types';
export function traceIssues(data: DataState, j: Judgment): string[] {
  const c = data.checks.find(x => x.id === j.taskCheckId);
  const errors: string[] = [];
  if (!c || !j.clauseIds.includes(c.rule.clauseId) || !c.rule.original) errors.push('缺少有效条款依据');
  if (!j.evidenceIds.length || j.evidenceIds.some(id => !data.evidence.some(e => e.id === id && e.taskCheckId === j.taskCheckId))) errors.push('缺少有效的条目证据');
  if (!data.users.some(u => u.id === j.actorId) || !j.at || !j.reason.trim()) errors.push('判定记录不完整');
  if (!j.reviewerId || !j.reviewedAt || j.reviewerId === j.actorId) errors.push('缺少独立复核');
  if (!j.revision || !data.audit.some(a=>a.entityId===j.id)) errors.push('缺少修改留痕');
  return errors;
}
export function traceRate(data: DataState, taskId?: string) {
  const ids = new Set(data.checks.filter(c => c.status === '已确认' && (!taskId || c.taskId === taskId)).map(c => c.id));
  const items = data.judgments.filter(j => ids.has(j.taskCheckId));
  return { total: items.length, complete: items.filter(j => !traceIssues(data, j).length).length,
    rate: items.length ? Math.round(items.filter(j => !traceIssues(data, j).length).length / items.length * 100) : null };
}
