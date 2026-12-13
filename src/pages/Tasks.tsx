import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, CalendarDays, CheckCircle2, ClipboardCheck, FileCheck2,
  ListChecks, LockKeyhole, Plus, Search, ShieldAlert, UsersRound, X,
} from 'lucide-react';
import { Badge, Button, Empty, Field, Modal, PageHeader, Panel, Progress, Stat, Table, Tabs } from '../components/ui';
import type { Column } from '../components/ui';
import { canManage } from '../domain/permissions';
import { industries, specialties, type AssessmentTask, type TaskInput } from '../domain/types';
import { matchingRules } from '../domain/workflow';
import { useWorkbench } from '../state/WorkbenchProvider';
import { enterpriseName, taskScore, taskStatus, userName, visibleFindings, visibleTasks } from '../state/selectors';
import '../styles/dashboard-tasks.css';

const statuses = ['待开始', '进行中', '待复核', '已完成'];
const focusLabels: Record<string, string> = {
  unfinished: '尚未完成', execute: '我的执行任务', review: '待我独立复核',
  reviewChecks: '待我复核判定', gaps: '待补证任务', major: '疑似重大判定', assignable: '可分配任务',
};
type Errors = Partial<Record<keyof TaskInput, string>>;
type TaskRow = {
  id: string; task: AssessmentTask; status: string;
  score: ReturnType<typeof taskScore>; openFindings: number; locked: boolean;
};

function periodStart(period: string, today: string) {
  if (period === 'year') return `${today.slice(0, 4)}-01-01`;
  if (period === '30' || period === '90') {
    return new Date(Date.parse(today) - (Number(period) - 1) * 86400000).toISOString().slice(0, 10);
  }
  return '';
}

export default function Tasks() {
  const { data, actor, dispatch, notify, busy } = useWorkbench();
  const [params, setParams] = useSearchParams();
  const [pageSize, setPageSize] = useState(8);
  const [modal, setModal] = useState<'create' | 'assign' | null>(null);
  const [assignId, setAssignId] = useState('');
  const [assignment, setAssignment] = useState({ executorId: '', reviewerId: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [created, setCreated] = useState<{ name: string; count: number } | null>(null);
  const submitting = useRef(false);
  const today = new Date().toISOString().slice(0, 10);
  const manageable = canManage(actor);
  const enterprises = data.enterprises.filter(e => actor.enterpriseIds.includes(e.id));
  const scopedTasks = useMemo(() => visibleTasks(data, actor), [data, actor]);
  const scopedFindings = useMemo(() => visibleFindings(data, actor), [data, actor]);
  const expertsFor = (enterpriseId: string) => data.users.filter(u =>
    u.role === '查评专家' && u.enterpriseIds.includes(enterpriseId));
  const defaultInput = (): TaskInput => {
    const ent = enterprises.find(e => e.id === params.get('enterprise')) ?? enterprises[0];
    const experts = expertsFor(ent?.id ?? '');
    return {
      name: '', scope: '全厂设备及管理体系综合查评', enterpriseId: ent?.id ?? '',
      specialties: [...specialties], equipment: [...(ent?.equipment ?? [])],
      executorId: experts[0]?.id ?? '', reviewerId: experts[1]?.id ?? '',
      startDate: today, dueDate: new Date(Date.parse(today) + 14 * 86400000).toISOString().slice(0, 10),
    };
  };
  const [input, setInput] = useState<TaskInput>(defaultInput);
  const q = params.get('q') ?? '';
  const requestedEnterprise = params.get('enterprise') ?? 'all';
  const enterprise = enterprises.some(e => e.id === requestedEnterprise) ? requestedEnterprise : 'all';
  const requestedIndustry = params.get('industry') ?? 'all';
  const industry = industries.some(i => i === requestedIndustry) ? requestedIndustry : 'all';
  const requestedStatus = params.get('status') ?? 'all';
  const status = statuses.includes(requestedStatus) ? requestedStatus : 'all';
  const focus = params.get('focus') ?? '';
  const requestedSort = params.get('sort') ?? 'due';
  const sort = ['due', 'newest', 'name', 'progress', 'risk'].includes(requestedSort) ? requestedSort : 'due';
  const period = params.get('period') ?? 'all';
  const from = params.get('from') || periodStart(period, today);
  const to = params.get('to') || (from ? today : '');

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === 'all') next.delete(key); else next.set(key, value);
    setParams(next, { replace: true });
  };
  const clearFilters = () => setParams(new URLSearchParams(), { replace: true });
  const openCreate = () => {
    setInput(defaultInput());
    setErrors({});
    setCreated(null);
    setModal('create');
  };
  useEffect(() => {
    setModal(null);
    setErrors({});
    setCreated(null);
  }, [actor.id]);
  useEffect(() => {
    if (params.get('create') !== '1') return;
    const next = new URLSearchParams(params);
    next.delete('create');
    setParams(next, { replace: true });
    if (manageable) openCreate();
  }, [params, actor.id, manageable]);

  const allRows = useMemo<TaskRow[]>(() => scopedTasks.map(task => {
    const checks = data.checks.filter(c => c.taskId === task.id);
    const checkIds = new Set(checks.map(c => c.id));
    return {
      id: task.id, task, status: taskStatus(data, task), score: taskScore(data, task.id),
      openFindings: scopedFindings.filter(f => f.taskId === task.id && f.status !== '已闭环').length,
      locked: data.judgments.some(j => checkIds.has(j.taskCheckId)),
    };
  }), [data, scopedTasks, scopedFindings]);
  const baseRows = useMemo(() => allRows.filter(row => {
    const t = row.task;
    if (enterprise !== 'all' && t.enterpriseId !== enterprise) return false;
    if (industry !== 'all' && t.industry !== industry) return false;
    if ((from && t.startDate < from) || (to && t.startDate > to)) return false;
    const searchText = `${t.name} ${t.code} ${t.scope} ${enterpriseName(data, t.enterpriseId)} ${data.enterprises.find(e => e.id === t.enterpriseId)?.name ?? ''} ${userName(data, t.executorId)} ${userName(data, t.reviewerId)} ${t.specialties.join(' ')}`.toLocaleLowerCase();
    if (q.trim() && !searchText.includes(q.trim().toLocaleLowerCase())) return false;
    if (focus === 'unfinished' && row.status === '已完成') return false;
    if (focus === 'execute' && (t.executorId !== actor.id || row.status === '已完成')) return false;
    if (focus === 'review' && (t.reviewerId !== actor.id || !(
      data.checks.some(c => c.taskId === t.id && c.status === '待复核')
      || scopedFindings.some(f => f.taskId === t.id && f.status === '待复核')))) return false;
    if (focus === 'reviewChecks' && (t.reviewerId !== actor.id
      || !data.checks.some(c => c.taskId === t.id && c.status === '待复核'))) return false;
    if (focus === 'assignable' && row.locked) return false;
    if (focus === 'gaps' || focus === 'major') {
      const checks = new Set(data.checks.filter(c => c.taskId === t.id && c.status !== '已确认').map(c => c.id));
      if (focus === 'gaps' && (t.executorId !== actor.id || !data.judgments.some(j => checks.has(j.taskCheckId) && j.outcome === '证据不足'))) return false;
      if (focus === 'major' && !data.judgments.some(j => checks.has(j.taskCheckId) && j.suspectedMajor)) return false;
    }
    return true;
  }), [allRows, enterprise, industry, from, to, q, focus, actor.id, data, scopedFindings]);
  const rows = useMemo(() => baseRows.filter(r => status === 'all' || r.status === status).sort((a, b) => {
    if (sort === 'newest') return b.task.createdAt.localeCompare(a.task.createdAt) || b.task.code.localeCompare(a.task.code);
    if (sort === 'name') return a.task.name.localeCompare(b.task.name, 'zh-CN');
    if (sort === 'progress') return b.score.progress - a.score.progress || a.task.dueDate.localeCompare(b.task.dueDate);
    if (sort === 'risk') return b.openFindings - a.openFindings || a.task.dueDate.localeCompare(b.task.dueDate);
    return Number(a.status === '已完成') - Number(b.status === '已完成')
      || a.task.dueDate.localeCompare(b.task.dueDate) || a.task.code.localeCompare(b.task.code);
  }), [baseRows, status, sort]);
  const filteredIds = new Set(rows.map(r => r.id));
  const awaitingChecks = data.checks.filter(c => filteredIds.has(c.taskId) && c.status === '待复核').length;
  const confirmedCount = rows.reduce((sum, r) => sum + r.score.confirmed, 0);
  const checkCount = rows.reduce((sum, r) => sum + r.score.total, 0);
  const openCount = rows.reduce((sum, r) => sum + r.openFindings, 0);
  const assignedTask = scopedTasks.find(t => t.id === assignId);
  const assignedRow = allRows.find(r => r.id === assignId);
  const selectedEnterprise = enterprises.find(e => e.id === input.enterpriseId);
  const candidates = expertsFor(input.enterpriseId);
  const assignmentCandidates = expertsFor(assignedTask?.enterpriseId ?? '');
  const preview = useMemo(() => matchingRules(data, input), [data, input]);
  const previewGroups = specialties.map(name => ({ name, count: preview.filter(r => r.specialty === name).length })).filter(g => g.count > 0);
  const previewVersions = [...new Set(preview.map(r => `${r.documentId}@${r.version}`))];

  const updateInput = <K extends keyof TaskInput>(key: K, value: TaskInput[K]) => {
    setInput(previous => ({ ...previous, [key]: value }));
    setErrors(previous => ({ ...previous, [key]: undefined }));
  };
  const changeEnterprise = (id: string) => {
    const ent = enterprises.find(e => e.id === id);
    const experts = expertsFor(id);
    setInput(previous => {
      const executorId = experts.some(u => u.id === previous.executorId) ? previous.executorId : experts[0]?.id ?? '';
      const reviewerId = experts.some(u => u.id === previous.reviewerId && u.id !== executorId)
        ? previous.reviewerId : experts.find(u => u.id !== executorId)?.id ?? '';
      return { ...previous, enterpriseId: id, equipment: [...(ent?.equipment ?? [])], executorId, reviewerId };
    });
    setErrors({});
  };
  const validateExperts = (enterpriseId: string, executorId: string, reviewerId: string): Errors => {
    const experts = expertsFor(enterpriseId);
    const next: Errors = {};
    if (!experts.some(u => u.id === executorId)) next.executorId = '请选择具有该企业权限的查评专家。';
    if (!experts.some(u => u.id === reviewerId)) next.reviewerId = '请选择具有该企业权限的复核专家。';
    else if (executorId === reviewerId) next.reviewerId = '执行与复核必须由不同专家承担。';
    return next;
  };
  const closeModal = () => {
    if (submitting.current || busy) return;
    setModal(null);
    setErrors({});
  };
  const submitCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || busy) return;
    if (!manageable) { notify('仅管理人员可创建查评任务。', true); return; }
    const next = validateExperts(input.enterpriseId, input.executorId, input.reviewerId);
    if (!input.name.trim()) next.name = '请填写任务名称。';
    if (!input.scope.trim()) next.scope = '请填写检查范围。';
    if (!selectedEnterprise) next.enterpriseId = '请选择可管理的企业。';
    if (!input.specialties.length) next.specialties = '请至少选择一个专业类别。';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate) || Number.isNaN(Date.parse(input.startDate))) next.startDate = '请选择有效的开始日期。';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate) || Number.isNaN(Date.parse(input.dueDate))) next.dueDate = '请选择有效的截止日期。';
    else if (input.startDate > input.dueDate) next.dueDate = '截止日期不能早于开始日期。';
    if (!preview.length && input.specialties.length) next.specialties = '所选专业与设备没有匹配的已发布查评项，请调整范围。';
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    submitting.current = true;
    try {
      const saved = await dispatch({ type: 'createTask', input: { ...input, name: input.name.trim(), scope: input.scope.trim() } });
      if (!saved) return;
      setCreated({ name: input.name.trim(), count: preview.length });
      setModal(null);
      setParams(new URLSearchParams({ enterprise: input.enterpriseId, sort: 'newest' }), { replace: true });
    } finally { submitting.current = false; }
  };
  const openAssign = (row: TaskRow) => {
    if (row.locked || !manageable || busy) return;
    setAssignId(row.id);
    setAssignment({ executorId: row.task.executorId, reviewerId: row.task.reviewerId });
    setErrors({});
    setModal('assign');
  };
  const submitAssign = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || busy || !assignedTask) return;
    if (!manageable) { notify('仅管理人员可分配查评任务。', true); return; }
    if (assignedRow?.locked) { notify('该任务已有判定记录，执行与复核人员已锁定。', true); return; }
    const next = validateExperts(assignedTask.enterpriseId, assignment.executorId, assignment.reviewerId);
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    submitting.current = true;
    try {
      const saved = await dispatch({ type: 'assignTask', id: assignedTask.id, ...assignment });
      if (saved) setModal(null);
    } finally { submitting.current = false; }
  };
  const workbenchHref = (row: TaskRow) => {
    const checks = data.checks.filter(c => c.taskId === row.id);
    const target = focus === 'review' || focus === 'reviewChecks'
      ? checks.find(c => c.status === '待复核')
      : focus === 'gaps' || focus === 'major'
        ? checks.find(c => c.status !== '已确认' && data.judgments.some(j => j.taskCheckId === c.id
          && (focus === 'gaps' ? j.outcome === '证据不足' : j.suspectedMajor)))
        : undefined;
    return `/tasks/${row.id}/workbench${target ? `?${new URLSearchParams({ checkId: target.id })}` : ''}`;
  };
  const columns: Column<TaskRow>[] = [
    { key: 'task', title: '任务名称 / 编号', width: '25%', render: r => <div className="dt-task-name">
      <Link className="link-title" to={workbenchHref(r)}>{r.task.name}</Link>
      <span className="subtext code">{r.task.code}</span><span className="subtext dt-task-scope" title={r.task.scope}>{r.task.scope}</span>
    </div> },
    { key: 'enterprise', title: '企业 / 业态', render: r => <div>{enterpriseName(data, r.task.enterpriseId)}<span className="subtext">{r.task.industry}</span></div> },
    { key: 'scope', title: '专业范围', render: r => <div className="dt-specialty-cell">
      {r.task.specialties.slice(0, 2).map(s => <Badge key={s}>{s}</Badge>)}
      {r.task.specialties.length > 2 && <span className="subtext" title={r.task.specialties.join('、')}>另 {r.task.specialties.length - 2} 个专业</span>}
    </div> },
    { key: 'people', title: '执行 / 复核', render: r => <div>{userName(data, r.task.executorId)}<span className="subtext">复核：{userName(data, r.task.reviewerId)}</span></div> },
    { key: 'progress', title: '确认进度', width: '15%', render: r => <div><Progress value={r.score.progress} />
      <span className="subtext">{r.score.confirmed} / {r.score.total} 项{r.openFindings > 0 ? ` · ${r.openFindings} 项未闭环` : ''}</span></div> },
    { key: 'due', title: '计划日期', render: r => <div className="dt-task-dates numeric">
      <span className="subtext">{r.task.startDate} 开始</span><span>{r.task.dueDate} 截止</span>
      {r.task.dueDate < today && r.status !== '已完成' && <span className="subtext dt-late">已逾期 {Math.ceil((Date.parse(today) - Date.parse(r.task.dueDate)) / 86400000)} 天</span>}
    </div> },
    { key: 'status', title: '任务状态', render: r => <Badge>{r.status}</Badge> },
    { key: 'action', title: '操作', render: r => {
      const pendingFinding = focus === 'review' ? scopedFindings.find(f => f.taskId === r.id && f.status === '待复核') : undefined;
      return <div className="dt-task-actions">
        <Link className="dt-inline-link" to={workbenchHref(r)}>查看查评 <ArrowRight size={13} /></Link>
        {pendingFinding && <Link className="dt-inline-link"
          to={`/findings?${new URLSearchParams({ id: pendingFinding.id })}`}>验收整改 <ArrowRight size={13} /></Link>}
        {manageable && <Button variant="ghost" disabled={r.locked || busy} title={r.locked ? '已有判定记录，人员已锁定' : '分配执行与复核专家'}
          onClick={() => openAssign(r)}>{r.locked ? <LockKeyhole size={12} /> : <UsersRound size={12} />}分配</Button>}
      </div>;
    } },
  ];
  const hasErrors = Object.values(errors).some(Boolean);
  const hasFilters = Boolean(q || enterprise !== 'all' || industry !== 'all' || status !== 'all' || focus || from || to || period !== 'all' || sort !== 'due');

  return <div className="dt-tasks">
    <PageHeader eyebrow="安全查评 · 任务协同" title="查评任务" description="按企业、专业与设备范围生成查评表，执行与复核分工独立。"
      actions={manageable ? <Button variant="primary" disabled={busy || !enterprises.length} onClick={openCreate}><Plus size={16} />新建查评任务</Button>
        : <Badge tone="primary">{actor.role === '整改负责人' ? '本人隐患关联任务' : '授权企业任务'}</Badge>} />
    {created && <div className="dt-success-banner" role="status"><CheckCircle2 size={19} /><div>
      <strong>{created.name}已创建</strong><span>已生成 {created.count} 个查评项，标准版本与条款内容已固定。新任务显示在列表首位。</span>
    </div><Button variant="ghost" onClick={() => setCreated(null)} aria-label="关闭创建成功提示"><X size={16} /></Button></div>}
    <div className="stats-grid dt-stat-grid">
      <Stat label="当前筛选任务" value={rows.length} detail={`授权范围共 ${scopedTasks.length} 项任务`} icon={<ClipboardCheck />} />
      <Stat label="已确认查评项" value={confirmedCount} detail={`当前任务共 ${checkCount} 项 · 确认进度 ${checkCount ? Math.round(confirmedCount / checkCount * 100) : 0}%`} icon={<ListChecks />} />
      <Stat label="待复核查评项" value={awaitingChecks} detail="已提交判定，等待独立专家复核" icon={<FileCheck2 />} />
      <Stat label="关联未闭环隐患" value={openCount} detail="当前筛选任务的责任隐患" icon={<ShieldAlert />} tone={openCount ? 'danger' : ''} />
    </div>
    <Panel className="flush dt-task-list-panel" title="任务列表" subtitle={`共 ${rows.length} 项匹配任务 · 指标与筛选同步`}
      action={<div className="dt-page-size"><label htmlFor="dt-task-page-size">每页</label><select id="dt-task-page-size" value={pageSize} onChange={e => setPageSize(Number(e.target.value))}>
        <option value={8}>8 条</option><option value={12}>12 条</option><option value={20}>20 条</option>
      </select></div>}>
      <div className="dt-task-filter-area">
        <Tabs value={status} onChange={value => setFilter('status', value)} items={[
          { value: 'all', label: '全部状态', count: baseRows.length },
          ...statuses.map(value => ({ value, label: value, count: baseRows.filter(r => r.status === value).length })),
        ]} />
        <div className="dt-task-filters">
          <Field label="搜索任务"><div className="dt-search"><Search size={16} /><input value={q} onChange={e => setFilter('q', e.target.value)} placeholder="任务名称、编号、企业或人员" />
            {q && <button type="button" onClick={() => setFilter('q', '')} aria-label="清空搜索"><X size={14} /></button>}
          </div></Field>
          <Field label="所属企业"><select value={enterprise} onChange={e => setFilter('enterprise', e.target.value)}>
            <option value="all">全部授权企业</option>{enterprises.map(e => <option key={e.id} value={e.id}>{e.shortName}</option>)}
          </select></Field>
          <Field label="能源业态"><select value={industry} onChange={e => setFilter('industry', e.target.value)}>
            <option value="all">全部业态</option>{industries.map(i => <option key={i} value={i}>{i}</option>)}
          </select></Field>
          <Field label="排序方式"><select value={sort} onChange={e => setFilter('sort', e.target.value)}>
            <option value="due">截止日期优先</option><option value="newest">最新创建优先</option><option value="name">任务名称排序</option>
            <option value="progress">确认进度优先</option><option value="risk">未闭环隐患优先</option>
          </select></Field>
          <Button variant="ghost" disabled={!hasFilters} onClick={clearFilters}>重置筛选</Button>
        </div>
        {(focusLabels[focus] || from || to) && <div className="dt-active-filters">
          <span>下钻范围</span>
          {focusLabels[focus] && <button onClick={() => setFilter('focus', '')}>{focusLabels[focus]}<X size={12} /></button>}
          {(from || to) && <button onClick={() => {
            const next = new URLSearchParams(params); ['period', 'from', 'to'].forEach(key => next.delete(key)); setParams(next, { replace: true });
          }}><CalendarDays size={12} />任务开始日期：{from || '不限'} 至 {to || '不限'}<X size={12} /></button>}
        </div>}
      </div>
      {rows.length ? <Table rows={rows} columns={columns} pageSize={pageSize} /> : <Empty title="暂无符合条件的查评任务"
        description={hasFilters ? '调整企业、业态、状态或搜索关键词后重试。' : manageable ? '创建任务并选择专业和设备范围，系统将生成查评表。' : '当前授权范围内暂无可查看的任务。'}
        action={hasFilters ? <Button onClick={clearFilters}>清除筛选</Button> : manageable && enterprises.length > 0
          ? <Button variant="primary" onClick={openCreate}><Plus size={15} />新建任务</Button> : undefined} />}
    </Panel>
    <div className="dt-list-note"><LockKeyhole size={14} />{manageable ? '出现判定记录后，执行与复核人员锁定，确保业务责任与追溯一致。' : '任务列表按当前人员的企业权限展示；整改负责人仅查看本人隐患关联任务。'}</div>

    {modal === 'create' && manageable && <Modal title="新建查评任务" wide onClose={closeModal} footer={<>
      <span className="dt-modal-footer-note">{preview.length} 个匹配查评项</span>
      <Button disabled={busy} onClick={closeModal}>取消</Button>
      <Button variant="primary" busy={busy} type="submit" form="dt-create-task-form" disabled={!enterprises.length}>创建并生成查评表</Button>
    </>}>
      <form id="dt-create-task-form" onSubmit={submitCreate} noValidate>
        <div className="dt-form-intro"><span className="dt-form-step">01</span><div><h3>任务基本信息</h3><p>选择企业与范围，明确执行、独立复核责任及计划日期。</p></div></div>
        {hasErrors && <div className="dt-form-error" role="alert">请完善下方标记的内容后再创建，已填写内容将保留。</div>}
        <fieldset disabled={busy} className="dt-form-fields">
          <div className="form-grid">
            <div className="form-full"><Field label="任务名称" required>
              <input required value={input.name} maxLength={120} onChange={e => updateInput('name', e.target.value)} placeholder="例如：北川热电 · 年度安全综合查评" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'dt-name-error' : undefined} />
              {errors.name && <small className="dt-field-error" id="dt-name-error">{errors.name}</small>}
            </Field></div>
            <Field label="所属企业" required><select required value={input.enterpriseId} onChange={e => changeEnterprise(e.target.value)} aria-invalid={Boolean(errors.enterpriseId)}>
              {!enterprises.length && <option value="">暂无可管理企业</option>}{enterprises.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>{errors.enterpriseId && <small className="dt-field-error">{errors.enterpriseId}</small>}</Field>
            <Field label="能源业态" hint="随所选企业自动匹配"><input readOnly value={selectedEnterprise?.industry ?? '请选择企业'} /></Field>
            <div className="form-full"><Field label="检查范围" required>
              <textarea required value={input.scope} maxLength={500} onChange={e => updateInput('scope', e.target.value)} placeholder="说明本次检查的生产区域、系统与管理范围" aria-invalid={Boolean(errors.scope)} />
              {errors.scope && <small className="dt-field-error">{errors.scope}</small>}
            </Field></div>
            <fieldset className="dt-check-field form-full"><legend>专业类别 <b>*</b></legend>
              <div className="dt-checkbox-options">{specialties.map(s => <label key={s} className={input.specialties.includes(s) ? 'selected' : ''}>
                <input type="checkbox" checked={input.specialties.includes(s)} onChange={e => updateInput('specialties',
                  e.target.checked ? [...input.specialties, s] : input.specialties.filter(value => value !== s))} />{s}
              </label>)}</div>{errors.specialties && <small className="dt-field-error">{errors.specialties}</small>}
            </fieldset>
            <fieldset className="dt-check-field form-full"><legend>设备范围</legend><div className="dt-checkbox-options">
              {(selectedEnterprise?.equipment ?? []).map(equipment => <label key={equipment} className={input.equipment.includes(equipment) ? 'selected' : ''}>
                <input type="checkbox" checked={input.equipment.includes(equipment)} onChange={e => updateInput('equipment',
                  e.target.checked ? [...input.equipment, equipment] : input.equipment.filter(value => value !== equipment))} />{equipment}
              </label>)}
            </div><small className="dt-field-hint">全厂管理类条目随专业匹配；设备专项条目按所选设备生成。</small></fieldset>
            <Field label="执行专家" required><select required value={input.executorId} onChange={e => {
              updateInput('executorId', e.target.value); if (e.target.value === input.reviewerId) updateInput('reviewerId', '');
            }} aria-invalid={Boolean(errors.executorId)}>
              <option value="">请选择执行专家</option>{candidates.map(u => <option key={u.id} value={u.id}>{u.name} · {u.title}</option>)}
            </select>{errors.executorId && <small className="dt-field-error">{errors.executorId}</small>}</Field>
            <Field label="独立复核专家" required hint="仅可选择与执行专家不同的授权专家">
              <select required value={input.reviewerId} onChange={e => updateInput('reviewerId', e.target.value)} aria-invalid={Boolean(errors.reviewerId)}>
                <option value="">请选择复核专家</option>{candidates.filter(u => u.id !== input.executorId).map(u => <option key={u.id} value={u.id}>{u.name} · {u.title}</option>)}
              </select>{errors.reviewerId && <small className="dt-field-error">{errors.reviewerId}</small>}
            </Field>
            <Field label="开始日期" required><input required type="date" value={input.startDate} onChange={e => updateInput('startDate', e.target.value)} aria-invalid={Boolean(errors.startDate)} />
              {errors.startDate && <small className="dt-field-error">{errors.startDate}</small>}</Field>
            <Field label="截止日期" required><input required type="date" min={input.startDate || undefined} value={input.dueDate} onChange={e => updateInput('dueDate', e.target.value)} aria-invalid={Boolean(errors.dueDate)} />
              {errors.dueDate && <small className="dt-field-error">{errors.dueDate}</small>}</Field>
          </div>
        </fieldset>
      </form>
      <div className="dt-rule-preview">
          <div className="dt-preview-heading"><div className="dt-form-intro"><span className="dt-form-step">02</span><div>
            <h3>查评表生成预览</h3><p>仅匹配所选业态、专业与设备的已发布条目。</p>
          </div></div><div className="dt-preview-count"><strong>{preview.length}</strong><span>个查评项</span></div></div>
          {preview.length ? <>
            <div className="dt-preview-groups">{previewGroups.map(g => <Badge key={g.name} tone="primary">{g.name} {g.count}</Badge>)}</div>
            <p className="dt-preview-summary">涉及 {previewVersions.length} 个标准版本，查评项满分合计 {preview.reduce((sum, r) => sum + r.maxScore, 0)} 分。创建后固定条款与计分规则快照。</p>
            <details className="dt-preview-details"><summary>查看匹配条目与版本</summary>
              <Table rows={preview} pageSize={5} columns={[
                { key: 'rule', title: '查评项', render: r => <div>{r.title}<span className="subtext code">{r.code}</span></div> },
                { key: 'specialty', title: '专业 / 设备', render: r => <div>{r.specialty}<span className="subtext">{r.equipment}</span></div> },
                { key: 'score', title: '满分', render: r => `${r.maxScore} 分` },
                { key: 'version', title: '来源 / 版本', render: r => <div>{data.documents.find(d => d.id === r.documentId)?.code ?? r.documentId}<span className="subtext">{r.version}</span></div> },
              ]} />
            </details>
          </> : <div className="dt-preview-empty"><ListChecks size={18} /><span>暂无匹配的已发布查评项，请调整专业或设备范围。</span></div>}
      </div>
    </Modal>}
    {modal === 'assign' && manageable && <Modal title="分配查评人员" onClose={closeModal} footer={<>
      <Button disabled={busy} onClick={closeModal}>取消</Button><Button variant="primary" busy={busy} type="submit" form="dt-assign-task-form"
        disabled={!assignedTask || assignedRow?.locked || (assignment.executorId === assignedTask.executorId && assignment.reviewerId === assignedTask.reviewerId)}>保存分配</Button>
    </>}>
      {assignedTask ? <form id="dt-assign-task-form" onSubmit={submitAssign} noValidate>
        <div className="dt-assignment-summary"><Badge tone="primary">{assignedTask.code}</Badge><h3>{assignedTask.name}</h3>
          <p>{enterpriseName(data, assignedTask.enterpriseId)} · {assignedTask.industry} · 截止 {assignedTask.dueDate}</p></div>
        {assignedRow?.locked && <div className="dt-form-error" role="alert">该任务已有判定记录，执行与复核人员已锁定。</div>}
        {hasErrors && <div className="dt-form-error" role="alert">请检查专家权限与独立复核分工。</div>}
        <fieldset disabled={busy || assignedRow?.locked} className="dt-form-fields"><div className="form-grid">
          <Field label="执行专家" required><select required value={assignment.executorId} onChange={e => {
            const executorId = e.target.value;
            setAssignment(previous => ({ executorId, reviewerId: previous.reviewerId === executorId ? '' : previous.reviewerId })); setErrors({});
          }} aria-invalid={Boolean(errors.executorId)}>
            <option value="">请选择执行专家</option>{assignmentCandidates.map(u => <option key={u.id} value={u.id}>{u.name} · {u.title}</option>)}
          </select>{errors.executorId && <small className="dt-field-error">{errors.executorId}</small>}</Field>
          <Field label="独立复核专家" required><select required value={assignment.reviewerId} onChange={e => {
            setAssignment(previous => ({ ...previous, reviewerId: e.target.value })); setErrors({});
          }} aria-invalid={Boolean(errors.reviewerId)}>
            <option value="">请选择复核专家</option>{assignmentCandidates.filter(u => u.id !== assignment.executorId).map(u => <option key={u.id} value={u.id}>{u.name} · {u.title}</option>)}
          </select>{errors.reviewerId && <small className="dt-field-error">{errors.reviewerId}</small>}</Field>
        </div></fieldset>
        <div className="dt-assignment-note"><UsersRound size={17} /><p>执行与复核需由两名不同的企业授权专家承担。已有判定后人员锁定，责任记录保持一致。</p></div>
      </form> : <Empty title="任务已不在当前可见范围" description="请关闭窗口后重新选择任务。" />}
    </Modal>}
  </div>;
}
