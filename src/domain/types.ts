export type Industry = '燃煤' | '燃气' | '风电' | '光伏';
export type Role = '管理人员' | '查评专家' | '整改负责人';
export type Risk = '低' | '一般' | '较大' | '重大';
export const industries: Industry[] = ['燃煤', '燃气', '风电', '光伏'];
export const specialties = ['安全基础管理', '设备设施', '作业许可', '消防防爆', '应急管理', '承包商管理'];
export type RuleStatus = '草稿' | '待第二人校对' | '待专家发布' | '已发布';
export type CheckStatus = '未查评' | '草稿' | '待复核' | '已确认';
export type Outcome = '符合' | '不符合' | '不适用' | '证据不足';
export type FindingStatus = '待整改' | '整改中' | '待复核' | '退回整改' | '已闭环';
export interface Enterprise { id: string; name: string; shortName: string; industry: Industry; region: string; equipment: string[] }
export interface User { id: string; name: string; role: Role; title: string; enterpriseIds: string[] }
export interface StandardDocument { id: string; code: string; name: string; version: string; effectiveAt: string; status: '已发布' | '待整理'; selfAuthored: boolean; description: string; fileName?: string }
export interface RuleElement { responsibility: string; action: string; frequency: string; applicability: string; proof: string }
export interface RuleReview { actorId: string; at: string; stage: '第一人校对' | '第二人校对' | '专家发布'; comment: string }
export interface Rule {
  id: string; code: string; documentId: string; clauseId: string; clauseNumber: string;
  title: string; original: string; chapter: string; elements: RuleElement;
  industry: Industry; specialty: string; equipment: string; criterion: string; method: string;
  evidenceRequirements: string[]; template: { name: string; fields: string[]; collection: string };
  maxScore: number; deductionRule: string; risk: Risk; version: string; status: RuleStatus;
  reviews: RuleReview[]; parentId?: string; updatedAt: string;
}
export interface AssessmentTask {
  id: string; code: string; name: string; enterpriseId: string; industry: Industry; scope: string;
  specialties: string[]; equipment: string[]; executorId: string; reviewerId: string;
  startDate: string; dueDate: string; createdAt: string; standardVersions: string[];
}
export interface TaskCheck { id: string; taskId: string; checkItemId: string; rule: Rule; status: CheckStatus }
export interface Evidence {
  id: string; code: string; taskId: string; taskCheckId: string; enterpriseId: string;
  fileName: string; mime: string; size: number; collectorId: string; collectedAt: string;
  description: string; contentText: string; assetKey?: string;
}
export interface Judgment {
  id: string; taskCheckId: string; clauseIds: string[]; evidenceIds: string[]; outcome: Outcome;
  deduction: number; reason: string; issue: string; majorBasis: string; suspectedMajor: boolean;
  actorId: string; at: string; reviewerId?: string; reviewedAt?: string; reviewComment?: string;
  revision: number; adoptedSuggestion: boolean;
}
export interface Finding {
  id: string; code: string; judgmentId: string; taskCheckId: string; taskId: string; enterpriseId: string;
  title: string; description: string; clauseId: string; clauseText: string; risk: Risk;
  ownerId: string; dueDate: string; status: FindingStatus; measures: string;
  evidenceIds: string[]; createdAt: string; closedAt?: string; reviewComment: string;
  history: { at: string; actorId: string; action: string; comment: string }[];
}
export interface ReportSnapshot {
  task: AssessmentTask; enterprise: Enterprise; checks: TaskCheck[]; judgments: Judgment[];
  evidence: Evidence[]; findings: Finding[]; audit: AuditEvent[]; documents: StandardDocument[]; users: User[];
}
export interface Report { id: string; code: string; taskId: string; version: number; kind: '查评草稿' | '最终报告'; createdAt: string; actorId: string; snapshot: ReportSnapshot }
export interface AuditEvent {
  id: string; actorId: string; at: string; action: string; entityType: string; entityId: string;
  before: unknown; after: unknown; relatedIds: string[];
}
export interface DataState {
  schemaVersion: 1; initializedAt: string; enterprises: Enterprise[]; users: User[];
  documents: StandardDocument[]; rules: Rule[]; tasks: AssessmentTask[]; checks: TaskCheck[];
  evidence: Evidence[]; judgments: Judgment[]; findings: Finding[]; reports: Report[]; audit: AuditEvent[];
}
export interface Asset { key: string; blob: Blob }
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; fieldErrors?: Record<string, string> } };
export interface TaskInput { name: string; enterpriseId: string; scope: string; specialties: string[]; equipment: string[]; executorId: string; reviewerId: string; startDate: string; dueDate: string }
export interface JudgmentInput { taskCheckId: string; outcome: Outcome; deduction: number; reason: string; issue: string; majorBasis: string; suspectedMajor: boolean; evidenceIds: string[]; adoptedSuggestion: boolean; submit: boolean }
export interface Suggestion { outcome: Outcome; deduction: number; summary: string; reasoning: string; clauseId: string; evidenceIds: string[]; gaps: string[]; suspectedMajor: boolean }
