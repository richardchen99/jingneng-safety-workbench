import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, Building2, CalendarDays, CheckCircle2, ClipboardCheck,
  Clock3, FileCheck2, Files, ListChecks, Plus, ShieldAlert, ShieldCheck,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { Badge, Button, Empty, Field, Modal, PageHeader, Panel, Progress, Stat, Table, Tabs } from '../components/ui';
import type { Column } from '../components/ui';
import type { AssessmentTask, Finding, Risk } from '../domain/types';
import { canManage } from '../domain/permissions';
import { traceIssues } from '../domain/traceability';
import { useWorkbench } from '../state/WorkbenchProvider';
import {
  enterpriseName, overdue, taskScore, taskStatus, userName,
  visibleEvidence, visibleFindings, visibleTasks,
} from '../state/selectors';
import '../styles/dashboard-tasks.css';

const riskLevels: Risk[] = ['重大', '较大', '一般', '低'];
const riskColors = ['#C44D56', '#B7791F', '#157E95', '#91B6BE'];
const checkSeries = [
  { key: 'confirmed', label: '已确认', color: '#157E95' },
  { key: 'review', label: '待复核', color: '#B7791F' },
  { key: 'draft', label: '草稿', color: '#91B6BE' },
  { key: 'unstarted', label: '未查评', color: '#DFE7EB' },
];

function periodStart(period: string, today: string) {
  if (period === 'year') return `${today.slice(0, 4)}-01-01`;
  if (period === '30' || period === '90') {
    return new Date(Date.parse(today) - (Number(period) - 1) * 86400000).toISOString().slice(0, 10);
  }
  return '';
}

export default function Dashboard() {
  const { data, actor } = useWorkbench();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [taskTab, setTaskTab] = useState('active');
  const today = new Date().toISOString().slice(0, 10);
  const enterprises = data.enterprises.filter(e => actor.enterpriseIds.includes(e.id));
  const requestedEnterprise = params.get('enterprise') ?? 'all';
  const enterprise = enterprises.some(e => e.id === requestedEnterprise) ? requestedEnterprise : 'all';
  const requestedPeriod = params.get('period') ?? 'all';
  const period = ['all', '30', '90', 'year'].includes(requestedPeriod) ? requestedPeriod : 'all';
  const from = periodStart(period, today);
  const to = from ? today : '';
  const scoped = useMemo(() => {
    const tasks = visibleTasks(data, actor).filter(t =>
      (enterprise === 'all' || t.enterpriseId === enterprise)
      && (!from || t.startDate >= from) && (!to || t.startDate <= to));
    const taskIds = new Set(tasks.map(t => t.id));
    const checks = data.checks.filter(c => taskIds.has(c.taskId));
    const checkIds = new Set(checks.map(c => c.id));
    return {
      tasks, checks,
      findings: visibleFindings(data, actor).filter(f => taskIds.has(f.taskId)),
      judgments: data.judgments.filter(j => checkIds.has(j.taskCheckId)),
      evidence: visibleEvidence(data, actor).filter(e => taskIds.has(e.taskId)),
    };
  }, [data, actor, enterprise, from, to]);
  const openFindings = scoped.findings.filter(f => f.status !== '已闭环');
  const lateFindings = openFindings.filter(f => overdue(f, today));
  const closedFindings = scoped.findings.filter(f => f.status === '已闭环');
  const confirmed = scoped.checks.filter(c => c.status === '已确认');
  const confirmedIds = new Set(confirmed.map(c => c.id));
  const finalJudgments = scoped.judgments.filter(j => confirmedIds.has(j.taskCheckId));
  const traceComplete = finalJudgments.filter(j => !traceIssues(data, j).length).length;
  const traceRate = finalJudgments.length ? Math.round(traceComplete / finalJudgments.length * 100) : null;
  const progress = scoped.checks.length ? Math.round(confirmed.length / scoped.checks.length * 100) : 0;
  const activeTasks = scoped.tasks.filter(t => taskStatus(data, t) !== '已完成');
  const myExecution = activeTasks.filter(t => t.executorId === actor.id);
  const taskById = new Map(scoped.tasks.map(t => [t.id, t]));
  const reviewChecks = scoped.checks.filter(c => c.status === '待复核' && taskById.get(c.taskId)?.reviewerId === actor.id);
  const reviewFindings = openFindings.filter(f => f.status === '待复核' && taskById.get(f.taskId)?.reviewerId === actor.id);
  const gapChecks = scoped.checks.filter(c => c.status !== '已确认'
    && taskById.get(c.taskId)?.executorId === actor.id
    && scoped.judgments.some(j => j.taskCheckId === c.id && j.outcome === '证据不足'));
  const pendingRectification = openFindings.filter(f => f.status !== '待复核');
  const suspectedMajor = scoped.judgments.filter(j => j.suspectedMajor && !confirmedIds.has(j.taskCheckId));

  const route = (path: string, extra: Record<string, string> = {}) => {
    const query = new URLSearchParams();
    if (enterprise !== 'all') query.set('enterprise', enterprise);
    if (period !== 'all') query.set('period', period);
    if (from) { query.set('from', from); query.set('to', to); }
    Object.entries(extra).forEach(([key, value]) => { if (value) query.set(key, value); });
    return `${path}${query.size ? `?${query}` : ''}`;
  };
  const findingsRoute = (extra: Record<string, string> = {}) => route('/dashboard', { view: 'findings', ...extra });
  const closeDrilldown = () => {
    const next = new URLSearchParams(params);
    ['view', 'risk', 'status', 'overdue', 'closed', 'owner', 'reviewer', 'focus'].forEach(key => next.delete(key));
    setParams(next, { replace: true });
  };
  const drillRisk = params.get('risk');
  const drillStatus = params.get('status');
  const drillOwner = params.get('owner');
  const drillReviewer = params.get('reviewer');
  const drillOverdue = params.get('overdue') === '1';
  const drillOpen = params.get('closed') === '0';
  const drillRectify = params.get('focus') === 'rectify';
  const drilldownRows = useMemo(() => scoped.findings.filter(f =>
    (!drillRisk || f.risk === drillRisk)
    && (!drillStatus || f.status === drillStatus)
    && (!drillOwner || f.ownerId === drillOwner)
    && (!drillReviewer || scoped.tasks.find(t => t.id === f.taskId)?.reviewerId === drillReviewer)
    && (!drillOverdue || overdue(f, today))
    && (!drillOpen || f.status !== '已闭环')
    && (!drillRectify || (f.status !== '已闭环' && f.status !== '待复核')))
    .sort((a, b) => riskLevels.indexOf(a.risk) - riskLevels.indexOf(b.risk)
      || Number(overdue(b, today)) - Number(overdue(a, today)) || a.dueDate.localeCompare(b.dueDate)),
  [scoped.findings, scoped.tasks, drillRisk, drillStatus, drillOwner, drillReviewer, drillOverdue, drillOpen, drillRectify, today]);
  const drilldownLabels = [
    drillRisk && `${drillRisk}风险`, drillStatus, drillOverdue && '已逾期',
    drillOpen && '未闭环', drillRectify && '待处理整改',
    drillOwner && `责任人：${userName(data, drillOwner)}`,
    drillReviewer && `复核人：${userName(data, drillReviewer)}`,
  ].filter(Boolean);
  const changeFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value === 'all') next.delete(key); else next.set(key, value);
    setParams(next, { replace: true });
  };
  const riskData = riskLevels.map((name, index) => ({
    name, value: openFindings.filter(f => f.risk === name).length, color: riskColors[index],
  }));
  const enterpriseData = enterprises.filter(e => scoped.tasks.some(t => t.enterpriseId === e.id)).map(e => {
    const ids = new Set(scoped.tasks.filter(t => t.enterpriseId === e.id).map(t => t.id));
    const checks = scoped.checks.filter(c => ids.has(c.taskId));
    return {
      id: e.id, name: e.shortName,
      confirmed: checks.filter(c => c.status === '已确认').length,
      review: checks.filter(c => c.status === '待复核').length,
      draft: checks.filter(c => c.status === '草稿').length,
      unstarted: checks.filter(c => c.status === '未查评').length,
    };
  });
  const taskRows = useMemo(() => scoped.tasks.filter(t => taskTab === 'all' || taskStatus(data, t) !== '已完成').sort((a, b) =>
    Number(taskStatus(data, a) === '已完成') - Number(taskStatus(data, b) === '已完成')
    || a.dueDate.localeCompare(b.dueDate) || a.code.localeCompare(b.code)),
  [data, scoped.tasks, taskTab]);
  const riskRows = useMemo(() => scoped.findings.filter(f => f.status !== '已闭环').sort((a, b) =>
    riskLevels.indexOf(a.risk) - riskLevels.indexOf(b.risk)
    || Number(overdue(b, today)) - Number(overdue(a, today))
    || a.dueDate.localeCompare(b.dueDate)), [scoped.findings, today]);
  const taskColumns: Column<AssessmentTask>[] = [
    { key: 'task', title: '查评任务', render: t => <div>
      <Link className="link-title" to={`/tasks/${t.id}/workbench`}>{t.name}</Link>
      <span className="subtext">{t.code} · {enterpriseName(data, t.enterpriseId)}</span>
    </div> },
    { key: 'executor', title: '执行 / 复核', render: t => <div>{userName(data, t.executorId)}
      <span className="subtext">复核：{userName(data, t.reviewerId)}</span></div> },
    { key: 'progress', title: '查评进度', width: '22%', render: t => {
      const score = taskScore(data, t.id);
      return <div><Progress value={score.progress} /><span className="subtext">{score.confirmed} / {score.total} 项已确认</span></div>;
    } },
    { key: 'due', title: '截止日期', render: t => <div className="numeric">{t.dueDate}
      {t.dueDate < today && taskStatus(data, t) !== '已完成' && <span className="dt-late subtext">任务逾期</span>}</div> },
    { key: 'status', title: '状态', render: t => <Badge>{taskStatus(data, t)}</Badge> },
    { key: 'action', title: '', render: t => <Link className="dt-inline-link" to={`/tasks/${t.id}/workbench`} aria-label={`进入${t.name}`}>进入 <ArrowRight size={14} /></Link> },
  ];
  const findingColumns: Column<Finding>[] = [
    { key: 'risk', title: '风险等级', width: '10%', render: f => <Badge tone={f.risk === '重大' ? 'danger' : f.risk === '较大' ? 'warning' : 'primary'}>{f.risk}</Badge> },
    { key: 'finding', title: '隐患事项 / 条款依据', render: f => <div>
      <Link className="link-title" to={route('/findings', { enterprise: f.enterpriseId, id: f.id, taskId: f.taskId })}>{f.title}</Link>
      <span className="subtext">{f.code} · {data.checks.find(c => c.id === f.taskCheckId)?.rule.clauseNumber ?? f.clauseId}</span>
    </div> },
    { key: 'enterprise', title: '所属企业', render: f => enterpriseName(data, f.enterpriseId) },
    { key: 'owner', title: '整改负责人', render: f => userName(data, f.ownerId) },
    { key: 'due', title: '整改期限', render: f => <div className="numeric">{f.dueDate}
      {overdue(f, today) && <span className="dt-late subtext">已逾期 {Math.ceil((Date.parse(today) - Date.parse(f.dueDate)) / 86400000)} 天</span>}</div> },
    { key: 'status', title: '整改状态', render: f => <Badge>{f.status}</Badge> },
    { key: 'action', title: '', render: f => <Link className="dt-inline-link" to={route('/findings', { enterprise: f.enterpriseId, id: f.id, taskId: f.taskId })}>跟进 <ArrowRight size={14} /></Link> },
  ];

  const todos = actor.role === '管理人员' ? [
    { label: '跟进未完成查评', detail: '检查任务进度与责任分工', count: activeTasks.length, unit: '项任务', icon: ClipboardCheck, href: route('/tasks', { focus: 'unfinished' }) },
    { label: '督办逾期隐患', detail: '优先推动超期事项闭环', count: lateFindings.length, unit: '项隐患', icon: Clock3, href: findingsRoute({ overdue: '1' }) },
    { label: '跟进整改复核', detail: '查看已提交的验收申请', count: openFindings.filter(f => f.status === '待复核').length, unit: '项隐患', icon: ShieldCheck, href: findingsRoute({ status: '待复核' }) },
  ] : actor.role === '查评专家' ? [
    { label: '继续我的查评', detail: '执行任务与条目判定', count: myExecution.length, unit: '项任务', icon: ClipboardCheck, href: route('/tasks', { focus: 'execute' }) },
    { label: '独立复核判定', detail: '待我复核的查评条目', count: reviewChecks.length, unit: '个条目', icon: FileCheck2, href: route('/tasks', { focus: 'reviewChecks' }) },
    { label: '验收整改措施', detail: '待我复核的整改申请', count: reviewFindings.length, unit: '项隐患', icon: ShieldCheck, href: findingsRoute({ status: '待复核', reviewer: actor.id }) },
    { label: '补齐查评证据', detail: '证据不足的未确认判定', count: gapChecks.length, unit: '个条目', icon: Files, href: route('/tasks', { focus: 'gaps' }) },
  ] : [
    { label: '处理我的整改', detail: '待整改、整改中与退回事项', count: pendingRectification.length, unit: '项隐患', icon: ShieldAlert, href: findingsRoute({ owner: actor.id, focus: 'rectify' }) },
    { label: '优先处理逾期', detail: '跟进已超期的责任事项', count: lateFindings.length, unit: '项隐患', icon: Clock3, href: findingsRoute({ overdue: '1', owner: actor.id }) },
    { label: '跟进验收申请', detail: '已提交的整改复核', count: openFindings.filter(f => f.status === '待复核').length, unit: '项隐患', icon: CheckCircle2, href: findingsRoute({ status: '待复核', owner: actor.id }) },
  ];

  return <div className="dt-dashboard">
    <PageHeader eyebrow="集团安全治理 · 工作总览" title="工作台"
      description={`${actor.name}，${actor.role === '管理人员' ? '掌握企业查评进展，推动风险闭环。' : actor.role === '查评专家' ? '核验条款与证据，推进查评和独立复核。' : '聚焦责任隐患，落实整改与验收。'}`}
      actions={<>
        <span className="dt-asof"><CalendarDays size={14} />截至 {today}</span>
        <Link className={`button ${canManage(actor) ? 'primary' : 'secondary'}`} to={route('/tasks', canManage(actor) ? { create: '1' } : {})}>
          {canManage(actor) ? <Plus size={15} /> : <ListChecks size={15} />}{canManage(actor) ? '新建查评任务' : '查看查评任务'}
        </Link>
      </>} />

    <div className="dt-overview">
      <div className="dt-overview-title"><span className="dt-overview-icon"><ShieldCheck size={25} /></span>
        <div><h2>查评有据，整改有责</h2><p>条款、证据、判定与整改记录协同贯通</p></div>
      </div>
      <div className="dt-overview-numbers">
        <div><span>覆盖企业</span><strong>{new Set(scoped.tasks.map(t => t.enterpriseId)).size}<small> 家</small></strong></div>
        <div><span>范围内查评项</span><strong>{scoped.checks.length}<small> 项</small></strong></div>
        <div><span>关联证据</span><strong>{scoped.evidence.length}<small> 份</small></strong></div>
      </div>
    </div>
    <div className="dt-dashboard-filters">
      <div className="dt-filter-fields">
        <Field label="企业范围"><select value={enterprise} onChange={e => changeFilter('enterprise', e.target.value)}>
          <option value="all">全部授权企业</option>{enterprises.map(e => <option value={e.id} key={e.id}>{e.shortName} · {e.industry}</option>)}
        </select></Field>
        <Field label="统计周期"><select value={period} onChange={e => changeFilter('period', e.target.value)}>
          <option value="all">全部周期</option><option value="30">近 30 天</option><option value="90">近 90 天</option><option value="year">本年度</option>
        </select></Field>
      </div>
      <p>按任务开始日期统计，隐患与证据随任务范围同步<Badge tone="primary">{actor.role}</Badge></p>
    </div>

    <div className="stats-grid dt-stat-grid">
      {actor.role === '管理人员' ? <>
        <Stat label="查评任务" value={scoped.tasks.length} detail={`${activeTasks.length} 项未完成 · ${scoped.tasks.length - activeTasks.length} 项已完成`} icon={<ClipboardCheck />} onClick={() => navigate(route('/tasks'))} />
        <Stat label="未闭环隐患" value={openFindings.length} detail={`重大 ${riskData[0].value} 项 · 较大 ${riskData[1].value} 项`} icon={<ShieldAlert />} tone={riskData[0].value ? 'danger' : ''} onClick={() => navigate(findingsRoute({ closed: '0' }))} />
        <Stat label="逾期隐患" value={lateFindings.length} detail="不含已闭环事项 · 按整改期限计算" icon={<Clock3 />} tone={lateFindings.length ? 'danger' : ''} onClick={() => navigate(findingsRoute({ overdue: '1' }))} />
        <Stat label="正式判定追溯完整率" value={traceRate === null ? '—' : `${traceRate}%`} detail={finalJudgments.length ? `${traceComplete} / ${finalJudgments.length} 条正式判定依据完整` : '尚无已确认判定'} icon={<FileCheck2 />} onClick={() => navigate(route('/audit'))} />
      </> : actor.role === '查评专家' ? <>
        <Stat label="我的执行任务" value={myExecution.length} detail="当前范围内尚未完成的执行任务" icon={<ClipboardCheck />} onClick={() => navigate(route('/tasks', { focus: 'execute' }))} />
        <Stat label="待我独立复核" value={reviewChecks.length + reviewFindings.length} detail={`${reviewChecks.length} 个查评项 · ${reviewFindings.length} 项整改`} icon={<FileCheck2 />} onClick={() => navigate(route('/tasks', { focus: 'review' }))} />
        <Stat label="待补证查评项" value={gapChecks.length} detail="我的任务中判定为证据不足的条目" icon={<Files />} onClick={() => navigate(route('/tasks', { focus: 'gaps' }))} />
        <Stat label="正式判定追溯完整率" value={traceRate === null ? '—' : `${traceRate}%`} detail={finalJudgments.length ? `${traceComplete} / ${finalJudgments.length} 条正式判定依据完整` : '尚无已确认判定'} icon={<ShieldCheck />} onClick={() => navigate(route('/audit'))} />
      </> : <>
        <Stat label="待我整改" value={pendingRectification.length} detail="待整改、整改中及退回整改事项" icon={<ShieldAlert />} onClick={() => navigate(findingsRoute({ owner: actor.id, focus: 'rectify' }))} />
        <Stat label="整改待复核" value={openFindings.filter(f => f.status === '待复核').length} detail="已申请验收，等待独立复核" icon={<FileCheck2 />} onClick={() => navigate(findingsRoute({ status: '待复核', owner: actor.id }))} />
        <Stat label="责任隐患逾期" value={lateFindings.length} detail="当前范围内本人负责的超期事项" icon={<Clock3 />} tone={lateFindings.length ? 'danger' : ''} onClick={() => navigate(findingsRoute({ overdue: '1', owner: actor.id }))} />
        <Stat label="责任隐患闭环率" value={scoped.findings.length ? `${Math.round(closedFindings.length / scoped.findings.length * 100)}%` : '—'} detail={`${closedFindings.length} / ${scoped.findings.length} 项责任隐患已闭环`} icon={<ShieldCheck />} onClick={() => navigate(findingsRoute({ status: '已闭环', owner: actor.id }))} />
      </>}
    </div>

    <div className="dt-chart-grid">
      <Panel title="企业查评进展" subtitle="按查评项统计，已确认条目计入完成进度"
        action={<div className="dt-progress-total"><strong className="numeric">{progress}%</strong><span>整体确认进度</span></div>}>
        {scoped.checks.length ? <>
          <div className="dt-chart-legend">{checkSeries.map(s => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}</div>
          <div className="dt-progress-chart" role="img" aria-label={`企业查评进展，共 ${scoped.checks.length} 项，已确认 ${confirmed.length} 项`}>
            <ResponsiveContainer width="100%" height={Math.max(225, enterpriseData.length * 38)}>
              <BarChart data={enterpriseData} layout="vertical" margin={{ top: 12, right: 12, bottom: 0, left: 0 }} barSize={15}>
                <CartesianGrid stroke="#EDF1F3" horizontal={false} />
                <XAxis type="number" allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#6C7F8C', fontSize: 11 }} />
                <YAxis type="category" dataKey="name" width={76} axisLine={false} tickLine={false} tick={{ fill: '#233746', fontSize: 11 }} />
                <Tooltip cursor={{ fill: '#F3F6F8' }} formatter={(value, name) => [`${value} 项`, name]}
                  contentStyle={{ border: '1px solid #DFE7EB', borderRadius: 8, fontSize: 12 }} />
                {checkSeries.map(s => <Bar key={s.key} dataKey={s.key} name={s.label} stackId="checks" fill={s.color} isAnimationActive={false} />)}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="dt-enterprise-drilldowns" aria-label="查看企业查评任务">{enterpriseData.map(e =>
            <Link key={e.id} to={route('/tasks', { enterprise: e.id })}>{e.name}<ArrowRight size={12} /></Link>)}</div>
        </> : <Empty title="当前范围暂无查评项" description="调整企业或统计周期后查看查评进展。" />}
      </Panel>
      <Panel title="未闭环风险分布" subtitle="仅统计已进入隐患台账的未闭环事项"
        action={<Link className="dt-inline-link" to={findingsRoute({ closed: '0' })}>风险明细 <ArrowRight size={14} /></Link>}>
        {openFindings.length ? <div className="dt-risk-visual">
          <div className="dt-risk-chart" role="img" aria-label={riskData.map(r => `${r.name}风险 ${r.value} 项`).join('，')}>
            <ResponsiveContainer width="100%" height={210}>
              <PieChart><Pie data={riskData.filter(r => r.value > 0)} dataKey="value" nameKey="name" innerRadius={66} outerRadius={90}
                paddingAngle={3} stroke="#FFFFFF" strokeWidth={3} isAnimationActive={false}>
                {riskData.filter(r => r.value > 0).map(r => <Cell key={r.name} fill={r.color} />)}
              </Pie><Tooltip formatter={(value, name) => [`${value} 项`, `${name}风险`]}
                contentStyle={{ border: '1px solid #DFE7EB', borderRadius: 8, fontSize: 12 }} /></PieChart>
            </ResponsiveContainer>
            <div className="dt-donut-center"><strong>{openFindings.length}</strong><span>未闭环隐患</span></div>
          </div>
          <div className="dt-risk-legend">{riskData.map(r => <Link to={findingsRoute({ risk: r.name, closed: '0' })} key={r.name}>
            <i style={{ background: r.color }} /><span>{r.name}</span><strong className="numeric">{r.value}</strong><ArrowRight size={12} />
          </Link>)}</div>
        </div> : <Empty title="当前范围无未闭环隐患" description="已闭环事项不计入风险分布。" />}
        <div className={`dt-risk-note ${riskData[0].value ? 'is-alert' : ''}`}>
          <ShieldAlert size={16} /><p>重大隐患 <strong>{riskData[0].value}</strong> 项，独立关注，不以查评分数替代风险判断。</p>
        </div>
        {suspectedMajor.length > 0 && <Link className="dt-suspected-link" to={route('/tasks', { focus: 'major' })}>
          另有 {suspectedMajor.length} 条疑似重大判定待专家确认 <ArrowRight size={13} />
        </Link>}
      </Panel>
    </div>

    <div className="dt-work-grid">
      <Panel className="flush dt-task-panel" title="查评任务" subtitle="优先展示尚未完成的任务"
        action={<Link className="dt-inline-link" to={route('/tasks')}>全部任务 <ArrowRight size={14} /></Link>}>
        <div className="dt-panel-tabs"><Tabs value={taskTab} onChange={setTaskTab} items={[
          { value: 'active', label: '未完成', count: activeTasks.length },
          { value: 'all', label: '全部任务', count: scoped.tasks.length },
        ]} /></div>
        <Table rows={taskRows} columns={taskColumns} pageSize={5} empty="当前范围暂无此类任务" />
      </Panel>
      <Panel title="我的待办" subtitle={`${actor.title} · 当前筛选范围`} action={<Badge tone="primary">{actor.role}</Badge>}>
        <div className="dt-todo-list">{todos.map(todo => <Link className="todo-link" to={todo.href} key={todo.label}>
          <span className="dt-todo-icon"><todo.icon size={19} /></span>
          <div><strong>{todo.label}</strong><small>{todo.detail}</small></div>
          <span className={`dt-todo-count ${todo.count && todo.icon === Clock3 ? 'dt-late' : ''}`}><b>{todo.count}</b><small>{todo.unit}</small></span>
          <ArrowRight size={14} />
        </Link>)}</div>
        <div className="dt-todo-footer"><Building2 size={14} /><span>待办随企业、周期与人员权限同步</span></div>
      </Panel>
    </div>

    <Panel className="flush dt-findings-panel" title="重点隐患跟进" subtitle="未闭环事项按风险等级、逾期情况及整改期限排序"
      action={<Link className="dt-inline-link" to={findingsRoute({ closed: '0' })}>全部未闭环 <ArrowRight size={14} /></Link>}>
      {riskRows.length ? <Table rows={riskRows} columns={findingColumns} pageSize={5} /> : <Empty
        title="当前范围无待跟进隐患" description="可调整筛选，或查看已闭环的整改记录。"
        action={<Button onClick={() => navigate(route('/findings'))}>查看隐患台账</Button>} />}
    </Panel>
    {params.get('view') === 'findings' && <Modal title="隐患跟进明细" wide onClose={closeDrilldown} footer={<>
      <Link className="button secondary" to="/findings">完整隐患台账 <ArrowRight size={14} /></Link>
      <Button onClick={closeDrilldown}>返回工作台</Button>
    </>}>
      <div className="dt-drilldown-context"><div>
        <strong>{enterprise === 'all' ? '全部授权企业' : enterpriseName(data, enterprise)}</strong>
        <span>{from ? `任务开始日期：${from} 至 ${to}` : '全部任务周期'} · 当前人员可见范围</span>
      </div><b className="numeric">{drilldownRows.length}<small> 项隐患</small></b></div>
      {drilldownLabels.length > 0 && <div className="dt-drilldown-labels">{drilldownLabels.map(label =>
        <Badge key={String(label)} tone={drillOverdue || drillRisk === '重大' ? 'danger' : 'primary'}>{label}</Badge>)}</div>}
      {drilldownRows.length ? <Table rows={drilldownRows} columns={findingColumns} pageSize={6} />
        : <Empty title="当前范围无此类隐患" description="可返回工作台调整企业或统计周期，或查看完整隐患台账。" />}
    </Modal>}
  </div>;
}
