import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Activity, Download, GitBranch, History, Search, ShieldCheck, Users } from 'lucide-react';
import { Badge, Button, Empty, Modal, PageHeader, Panel, Stat, Table, formatDate } from '../components/ui';
import { TraceDetail } from '../components/TraceDetail';
import type { AuditEvent, DataState, User } from '../domain/types';
import { exportCsv } from '../lib/exporters';
import { useWorkbench } from '../state/WorkbenchProvider';
import { enterpriseName, userName, visibleEvidence, visibleFindings, visibleTasks } from '../state/selectors';
import '../styles/management.css';

function auditScope(data: DataState, actor: User, period: { enterprise: string; from: string; to: string }) {
  const validPeriod = !period.from || !period.to || period.from <= period.to;
  const tasks = visibleTasks(data, actor).filter(t => validPeriod && (!period.enterprise || t.enterpriseId === period.enterprise)
    && (!period.from || t.startDate >= period.from) && (!period.to || t.startDate <= period.to));
  const taskIds = new Set(tasks.map(t => t.id));
  const findings = visibleFindings(data, actor).filter(f => taskIds.has(f.taskId));
  const evidence = visibleEvidence(data, actor).filter(e => taskIds.has(e.taskId));
  const ownedChecks = new Set(findings.map(f => f.taskCheckId));
  const checks = data.checks.filter(c => taskIds.has(c.taskId) && (actor.role !== '整改负责人' || ownedChecks.has(c.id)));
  const checkIds = new Set(checks.map(c => c.id));
  const judgments = data.judgments.filter(j => checkIds.has(j.taskCheckId));
  const reports = data.reports.filter(r => taskIds.has(r.taskId));
  const allowed = new Set([...tasks, ...findings, ...evidence, ...checks, ...judgments, ...reports].map(item => item.id));
  if (actor.role !== '整改负责人' && !period.enterprise && !period.from && !period.to) {
    data.rules.forEach(r => { allowed.add(r.id); allowed.add(r.clauseId); });
    data.documents.forEach(d => allowed.add(d.id));
  }
  const allBusiness = [...data.tasks, ...data.findings, ...data.evidence, ...data.checks, ...data.judgments, ...data.reports];
  const forbidden = new Set(allBusiness.filter(item => !allowed.has(item.id)).map(item => item.id));
  data.enterprises.filter(e => !actor.enterpriseIds.includes(e.id)).forEach(e => forbidden.add(e.id));
  // Inspect payload references as well as event IDs before rendering before/after values.
  const inScope = (value: unknown): boolean => {
    if (typeof value === 'string') return !forbidden.has(value);
    if (Array.isArray(value)) return value.every(inScope);
    if (value && typeof value === 'object') return Object.entries(value).every(([key, item]) => {
      if (key === 'ownerId' && actor.role === '整改负责人' && item !== actor.id) return false;
      if (key === 'enterpriseId' && typeof item === 'string' && !actor.enterpriseIds.includes(item)) return false;
      if (key === 'enterpriseIds' && Array.isArray(item) && item.some(id => typeof id !== 'string' || !actor.enterpriseIds.includes(id))) return false;
      return inScope(item);
    });
    return true;
  };
  const events = data.audit.filter(a => allowed.has(a.entityId) && a.relatedIds.every(inScope) && inScope(a.before) && inScope(a.after));
  const taskOf = (a: AuditEvent) => {
    if (taskIds.has(a.entityId)) return a.entityId;
    const check = checks.find(c => c.id === a.entityId);
    const judgment = judgments.find(j => j.id === a.entityId);
    return check?.taskId ?? checks.find(c => c.id === judgment?.taskCheckId)?.taskId
      ?? findings.find(f => f.id === a.entityId)?.taskId ?? evidence.find(e => e.id === a.entityId)?.taskId
      ?? reports.find(r => r.id === a.entityId)?.taskId ?? a.relatedIds.find(id => taskIds.has(id));
  };
  const chains = (a: AuditEvent) => {
    const judgment = judgments.find(j => j.id === a.entityId);
    const finding = findings.find(f => f.id === a.entityId);
    const material = evidence.find(e => e.id === a.entityId);
    const ids = new Set([...a.relatedIds, a.entityId, judgment?.taskCheckId, finding?.taskCheckId, material?.taskCheckId]);
    return checks.filter(c => ids.has(c.id));
  };
  const label = (a: AuditEvent) => {
    const task = tasks.find(t => t.id === a.entityId);
    const finding = findings.find(f => f.id === a.entityId);
    const material = evidence.find(e => e.id === a.entityId);
    const report = reports.find(r => r.id === a.entityId);
    const rule = actor.role !== '整改负责人' ? data.rules.find(r => r.id === a.entityId) : undefined;
    const doc = actor.role !== '整改负责人' ? data.documents.find(d => d.id === a.entityId) : undefined;
    const check = chains(a)[0];
    return task ? `${task.code} · ${task.name}` : finding ? `${finding.code} · ${finding.title}`
      : material ? `${material.code} · ${material.fileName}` : report ? `${report.code} / V${report.version}`
      : rule ? `${rule.code} · ${rule.title}` : doc ? `${doc.code} · ${doc.name}`
      : check ? `${check.rule.code} · ${check.rule.title}` : a.entityType;
  };
  return { tasks, checkIds, events, taskOf, chains, label };
}

function cleanAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cleanAuditValue);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key, /password|secret|token|authorization|cookie|assetKey|sourcePath|filePath/i.test(key) ? '已隐藏' : cleanAuditValue(item),
  ]));
  if (typeof value === 'string' && /(?:\/Users\/|\/home\/|[A-Za-z]:\\)/.test(value)) return '本地路径已隐藏';
  return value;
}
const auditText = (value: unknown) => value == null ? '无记录' : JSON.stringify(cleanAuditValue(value), null, 2);
function changedFields(a: AuditEvent) {
  const before = a.before && typeof a.before === 'object' && !Array.isArray(a.before) ? a.before as Record<string, unknown> : {};
  const after = a.after && typeof a.after === 'object' && !Array.isArray(a.after) ? a.after as Record<string, unknown> : {};
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key])
    && !/password|secret|token|authorization|cookie|assetKey|sourcePath|filePath/i.test(key));
}

export default function Audit() {
  const { data, actor, notify } = useWorkbench();
  const [params, setParams] = useSearchParams();
  const enterprise = params.get('enterprise') ?? '';
  const taskFrom = params.get('from') ?? '';
  const taskTo = params.get('to') ?? '';
  const [search, setSearch] = useState('');
  const [user, setUser] = useState('');
  const [action, setAction] = useState('');
  const [entity, setEntity] = useState('');
  const [eventFrom, setEventFrom] = useState('');
  const [eventTo, setEventTo] = useState('');
  const [trace, setTrace] = useState('');
  const scope = useMemo(() => auditScope(data, actor, { enterprise, from: taskFrom, to: taskTo }), [data, actor, enterprise, taskFrom, taskTo]);
  const invalidRange = !!eventFrom && !!eventTo && eventFrom > eventTo;
  const invalidPeriod = !!taskFrom && !!taskTo && taskFrom > taskTo;
  const setPeriod = (values: Record<string, string>) => setParams(previous => {
    const next = new URLSearchParams(previous);
    Object.entries(values).forEach(([key, value]) => { if (value) next.set(key, value); else next.delete(key); });
    return next;
  }, { replace: true });
  const rows = useMemo(() => {
    if (invalidRange || invalidPeriod) return [];
    const query = search.trim().toLocaleLowerCase();
    return scope.events.filter(a => {
      const day = a.at.slice(0, 10);
      return (!user || a.actorId === user)
        && (!action || a.action === action) && (!entity || a.entityType === entity)
        && (!eventFrom || day >= eventFrom) && (!eventTo || day <= eventTo)
        && (!query || `${a.action} ${a.entityType} ${scope.label(a)} ${userName(data, a.actorId)} ${auditText(a.before)} ${auditText(a.after)}`.toLocaleLowerCase().includes(query));
    }).sort((a, b) => b.at.localeCompare(a.at));
  }, [scope, data, invalidRange, invalidPeriod, search, user, action, entity, eventFrom, eventTo]);
  const selected = scope.events.find(a => a.id === params.get('id'));
  const actorIds = [...new Set(scope.events.map(a => a.actorId))];
  const actions = [...new Set(scope.events.map(a => a.action))];
  const entities = [...new Set(scope.events.map(a => a.entityType))];
  const open = (id: string) => { const next = new URLSearchParams(params); next.set('id', id); setParams(next); };
  const close = () => { const next = new URLSearchParams(params); next.delete('id'); setParams(next, { replace: true }); };
  useEffect(() => setTrace(''), [actor.id]);
  const clear = () => { setSearch(''); setPeriod({ enterprise: '', from: '', to: '' }); setUser(''); setAction(''); setEntity(''); setEventFrom(''); setEventTo(''); };
  const enterpriseOf = (a: AuditEvent) => {
    const t = scope.tasks.find(t => t.id === scope.taskOf(a));
    return t ? enterpriseName(data, t.enterpriseId) : '公共细则知识';
  };

  return <>
    <div className="management-page audit-page">
      <PageHeader eyebrow="过程留痕 / 依据追溯" title="审计追溯" description="按人员、动作与业务对象还原每次变化，查看修改前后记录与查评依据链。"
        actions={<Button disabled={!rows.length || invalidRange || invalidPeriod} onClick={() => { exportCsv('审计记录.csv', ['时间', '操作人', '动作', '对象类型', '业务对象', '企业', '修改前', '修改后'], rows.map(a => [a.at, userName(data, a.actorId), a.action, a.entityType, scope.label(a), enterpriseOf(a), auditText(a.before), auditText(a.after)])); notify('已导出当前筛选范围的审计记录'); }}><Download size={16} />导出筛选记录</Button>} />
      {actor.role === '整改负责人' && <p className="callout">当前仅展示有权限企业中的本人责任记录及关联任务事件。其他企业、其他责任人的隐患和证据不进入搜索、详情或导出。</p>}
      <div className="stats-grid">
        <Stat label="可见审计记录" value={scope.events.length} detail="所有统计均基于当前权限范围" icon={<History />} />
        <Stat label="参与人员" value={actorIds.length} detail="来自可见记录的实际操作人" icon={<Users />} />
        <Stat label="业务动作" value={actions.length} detail="创建、判定、复核与归档等" icon={<Activity />} />
        <Stat label="可追溯条目" value={new Set(scope.events.flatMap(a => scope.chains(a).map(c => c.id))).size} detail="有记录且允许查看的查评项" icon={<ShieldCheck />} />
      </div>
      <Panel title="业务审计日志" subtitle="记录按操作时间倒序排列，保留当时的修改前后值">
        <div className="filter-bar mg-audit-filters">
          <div className="search-input"><Search size={16} /><input aria-label="搜索审计记录" value={search} onChange={e => setSearch(e.target.value)} placeholder="动作、对象、人员、变更内容…" /></div>
          <select aria-label="按企业筛选审计" value={enterprise} onChange={e => setPeriod({ enterprise: e.target.value })}><option value="">全部可见企业</option>{data.enterprises.filter(e => visibleTasks(data, actor).some(t => t.enterpriseId === e.id)).map(e => <option key={e.id} value={e.id}>{e.shortName}</option>)}</select>
          <select aria-label="按操作人筛选" value={user} onChange={e => setUser(e.target.value)}><option value="">全部操作人</option>{actorIds.map(id => <option key={id} value={id}>{userName(data, id)}</option>)}</select>
          <select aria-label="按业务动作筛选" value={action} onChange={e => setAction(e.target.value)}><option value="">全部业务动作</option>{actions.map(a => <option key={a}>{a}</option>)}</select>
          <select aria-label="按对象类型筛选" value={entity} onChange={e => setEntity(e.target.value)}><option value="">全部对象类型</option>{entities.map(e => <option key={e}>{e}</option>)}</select>
          <label className="mg-date-filter"><span>任务开始日期从</span><input type="date" value={taskFrom} onChange={e => setPeriod({ from: e.target.value })} aria-label="审计任务周期开始日期" /></label>
          <label className="mg-date-filter"><span>任务开始日期至</span><input type="date" min={taskFrom || undefined} value={taskTo} onChange={e => setPeriod({ to: e.target.value })} aria-label="审计任务周期结束日期" /></label>
          <label className="mg-date-filter"><span>事件日期从</span><input type="date" value={eventFrom} onChange={e => setEventFrom(e.target.value)} aria-label="审计事件开始日期" /></label>
          <label className="mg-date-filter"><span>事件日期至</span><input type="date" min={eventFrom || undefined} value={eventTo} onChange={e => setEventTo(e.target.value)} aria-label="审计事件结束日期" /></label>
          <Button variant="ghost" onClick={clear}>重置筛选</Button>
        </div>
        {invalidPeriod && <p className="callout danger" role="alert">任务周期结束日期不能早于开始日期。</p>}
        {invalidRange && <p className="callout danger" role="alert">事件结束日期不能早于开始日期。</p>}
        {(taskFrom || taskTo) && <p className="mg-filter-context muted">当前周期按关联任务开始日期筛选，不按审计事件发生日期筛选；事件日期可单独限定。</p>}
        <Table rows={rows} pageSize={10} columns={[
          { key: 'time', title: '操作时间', render: a => <span className="numeric">{formatDate(a.at)}</span> },
          { key: 'actor', title: '操作人', render: a => <><b>{userName(data, a.actorId)}</b><span className="subtext">{data.users.find(u => u.id === a.actorId)?.role ?? '历史人员'}</span></> },
          { key: 'action', title: '业务动作', render: a => <Badge tone={/退回/.test(a.action) ? 'danger' : /通过|确认|发布/.test(a.action) ? 'success' : 'primary'}>{a.action}</Badge> },
          { key: 'entity', title: '对象 / 企业', render: a => <><Button variant="ghost" className="link-title mg-table-title" onClick={() => open(a.id)}>{scope.label(a)}</Button><span className="subtext">{a.entityType} · {enterpriseOf(a)}</span></> },
          { key: 'change', title: '变更概况', render: a => <span className="muted">{a.before == null ? '创建记录' : a.after == null ? '移除记录' : `变更 ${changedFields(a).length} 个字段`}</span> },
          { key: 'detail', title: '操作', render: a => <div className="actions"><Button variant="ghost" onClick={() => open(a.id)}>前后详情</Button>{scope.chains(a).length > 0 && <Button variant="ghost" onClick={() => setTrace(scope.chains(a)[0].id)}><GitBranch size={14} />依据链</Button>}</div> },
        ]} empty={invalidRange || invalidPeriod ? '请先调整日期范围' : '暂无符合条件的审计记录'} />
      </Panel>
    </div>
    {selected && <Modal title="审计事件 · 修改前后详情" wide onClose={close}>
      <div className="mg-audit-detail"><div className="mg-detail-heading"><div><div className="detail-meta"><Badge tone="primary">{selected.action}</Badge><span>{selected.entityType}</span></div><h2>{scope.label(selected)}</h2><p className="muted">{userName(data, selected.actorId)} · {formatDate(selected.at)} · {enterpriseOf(selected)}</p></div></div>
        <dl className="detail-grid"><div><dt>事件编号</dt><dd className="code">{selected.id}</dd></div><div><dt>业务对象标识</dt><dd className="code">{selected.entityId}</dd></div></dl>
        <div className="mg-change-tags"><b>变更字段</b>{changedFields(selected).length ? changedFields(selected).map(key => <Badge key={key} tone="primary">{key}</Badge>) : <span className="muted">{selected.before == null ? '新增对象' : '无可见字段差异'}</span>}</div>
        <div className="mg-diff-grid"><section><div className="mg-diff-heading"><span>BEFORE</span><h3>修改前</h3></div><pre>{auditText(selected.before)}</pre></section><section><div className="mg-diff-heading"><span>AFTER</span><h3>修改后</h3></div><pre>{auditText(selected.after)}</pre></section></div>
        <section className="mg-detail-section"><h3>关联查评依据链</h3><p className="muted">依据链解释当前业务状态；上方前后值保留本次事件发生时的记录。</p>{scope.chains(selected).length ? <div className="mg-chain-list">{scope.chains(selected).map(c => <Button key={c.id} onClick={() => setTrace(c.id)}><GitBranch size={16} />{c.rule.code} · {c.rule.title}</Button>)}</div> : <p className="callout">此事件没有可访问的查评项关联，修改记录已完整展示。</p>}</section>
      </div>
    </Modal>}
    {params.get('id') && !selected && <Modal title="审计记录不可访问" onClose={close}><Empty title="记录不存在或超出当前权限范围" description="请返回审计日志选择可见事件。" action={<Button onClick={close}>返回日志</Button>} /></Modal>}
    {trace && scope.checkIds.has(trace) && <TraceDetail checkId={trace} onClose={() => setTrace('')} />}
  </>;
}
