import type { Judgment, TaskCheck } from './types';
export function calculateScore(checks: TaskCheck[], judgments: Judgment[]) {
  const confirmed = checks.filter(c => c.status === '已确认');
  const isConfirmed = new Set(confirmed.map(c => c.id));
  const final = judgments.filter(j => isConfirmed.has(j.taskCheckId) && j.reviewerId && j.reviewedAt);
  const na = new Set(final.filter(j => j.outcome === '不适用').map(j => j.taskCheckId));
  const max = checks.filter(c => !na.has(c.id)).reduce((n, c) => n + c.rule.maxScore, 0);
  const deduction = final.filter(j => j.outcome === '不符合').reduce((n, j) => n + j.deduction, 0);
  return { max, deduction, score: max ? Math.round((max - deduction) / max * 1000) / 10 : null,
    confirmed: confirmed.length, total: checks.length, remaining: checks.length - confirmed.length,
    progress: checks.length ? Math.round(confirmed.length / checks.length * 100) : 0,
    complete: checks.length > 0 && confirmed.length === checks.length, notApplicable: na.size };
}
