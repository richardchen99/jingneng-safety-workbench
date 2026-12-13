import type { AssessmentTask, Finding, User } from './types';
export const canManage = (u: User) => u.role === '管理人员';
export const canSeeEnterprise = (u: User, id: string) => u.enterpriseIds.includes(id);
export const canExecute = (u: User, t: AssessmentTask) => u.role === '查评专家' && u.id === t.executorId && canSeeEnterprise(u, t.enterpriseId);
export const canReview = (u: User, t: AssessmentTask) => u.role === '查评专家' && u.id === t.reviewerId && canSeeEnterprise(u, t.enterpriseId);
export const canRectify = (u: User, f: Finding) => u.role === '整改负责人' && u.id === f.ownerId && canSeeEnterprise(u, f.enterpriseId);
