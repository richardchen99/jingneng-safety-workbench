import { useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarClock, CheckCircle2, Columns3, GitBranch, List, Paperclip, Search, ShieldAlert } from 'lucide-react';
import { Badge, Button, Empty, Field, Modal, PageHeader, Panel, Stat, Table, Tabs, formatDate } from '../components/ui';
import { EvidencePreview } from '../components/EvidencePreview';
import { TraceDetail } from '../components/TraceDetail';
import { canRectify, canReview } from '../domain/permissions';
import type { Evidence, Finding, FindingStatus } from '../domain/types';
import type { Command } from '../domain/workflow';
import { useWorkbench } from '../state/WorkbenchProvider';
import { enterpriseName, overdue, userName, visibleEvidence, visibleFindings, visibleTasks } from '../state/selectors';
import '../styles/management.css';

const statuses: FindingStatus[] = ['待整改', '整改中', '待复核', '退回整改', '已闭环'];
const risks = ['低', '一般', '较大', '重大'];

export default function Findings() {
  const { data, actor } = useWorkbench();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const enterprise = params.get('enterprise') ?? '';
  const risk = params.get('risk') ?? '';
  const owner = params.get('owner') ?? '';
  const reviewer = params.get('reviewer') ?? '';
  const focus = params.get('focus') ?? '';
  const openOnly = params.get('closed') === '0';
  const taskId = params.get('taskId') ?? '';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const due = params.get('overdue') === '1' ? 'overdue' : params.get('due') ?? '';
  const dueBefore = params.get('dueBefore') ?? '';
  const status = params.get('status') || '全部';
  const setFilters = (values: Record<string, string>) => setParams(previous => {
    const next = new URLSearchParams(previous);
    Object.entries(values).forEach(([key, value]) => { if (value) next.set(key, value); else next.delete(key); });
    return next;
  }, { replace: true });
  const setEnterprise = (value: string) => setFilters({ enterprise: value });
  const setRisk = (value: string) => setFilters({ risk: value });
  const setOwner = (value: string) => setFilters({ owner: value });
  const setDue = (value: string) => setFilters({ overdue: value === 'overdue' ? '1' : '', due: value === 'overdue' ? '' : value });
  const setDueBefore = (value: string) => setFilters({ dueBefore: value });
  const setStatus = (value: string) => setFilters({ status: value === '全部' ? '' : value });
  const [view, setView] = useState('list');
  const findings = useMemo(() => visibleFindings(data, actor), [data, actor]);
  const tasks = useMemo(() => visibleTasks(data, actor), [data, actor]);
  const today = new Date().toISOString().slice(0, 10);
  const week = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const invalidPeriod = !!from && !!to && from > to;
  const rows = useMemo(() => {
    if (invalidPeriod) return [];
    const taskMap = new Map(tasks.map(t => [t.id, t]));
    const query = search.trim().toLocaleLowerCase();
    return findings.filter(f => {
      const task = taskMap.get(f.taskId);
      const text = `${f.code} ${f.title} ${f.description} ${enterpriseName(data, f.enterpriseId)} ${userName(data, f.ownerId)}`.toLocaleLowerCase();
      return (!query || text.includes(query))
        && !!task
        && (!enterprise || f.enterpriseId === enterprise)
        && (!risk || f.risk === risk)
        && (!owner || f.ownerId === owner)
        && (!reviewer || task.reviewerId === reviewer)
        && (!taskId || f.taskId === taskId)
        && (!from || task.startDate >= from)
        && (!to || task.startDate <= to)
        && (focus !== 'rectify' || ['待整改', '整改中', '退回整改'].includes(f.status))
        && (!openOnly || f.status !== '已闭环')
        && (status === '全部' || f.status === status)
        && (!dueBefore || f.dueDate <= dueBefore)
        && (!due || (due === 'overdue' ? overdue(f, today)
          : due === 'week' ? f.status !== '已闭环' && f.dueDate >= today && f.dueDate <= week
          : f.status !== '已闭环' && f.dueDate >= today));
    }).sort((a, b) => Number(overdue(b, today)) - Number(overdue(a, today)) || a.dueDate.localeCompare(b.dueDate));
  }, [findings, tasks, data, search, enterprise, risk, owner, reviewer, taskId, from, to, focus, openOnly, invalidPeriod, status, due, dueBefore, today, week]);
  const enterpriseIds = new Set([...tasks.map(t => t.enterpriseId), ...findings.map(f => f.enterpriseId)]);
  const ownerIds = [...new Set(findings.map(f => f.ownerId))];
  const reviewerIds = [...new Set(tasks.map(t => t.reviewerId))];
  const selectedId = params.get('id');
  const selected = findings.find(f => f.id === selectedId);
  const closed = findings.filter(f => f.status === '已闭环').length;
  const openDetail = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('id', id);
    setParams(next);
  };
  const closeDetail = () => {
    const next = new URLSearchParams(params);
    next.delete('id');
    setParams(next, { replace: true });
  };
  const clearFilters = () => {
    setSearch('');
    setFilters(Object.fromEntries(['enterprise', 'from', 'to', 'status', 'overdue', 'owner', 'reviewer', 'focus', 'closed', 'taskId', 'risk', 'due', 'dueBefore', 'search'].map(key => [key, ''])));
  };

  return <>
    <div className="management-page findings-page">
      <PageHeader eyebrow="风险治理 / 闭环管理" title="隐患整改" description="从专家判定到整改验收，每一项措施都回到原始条款与证据。"
        actions={<div className="mg-view-switch" aria-label="隐患展示方式">
          <Button variant={view === 'list' ? 'primary' : 'secondary'} aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={16} />列表</Button>
          <Button variant={view === 'board' ? 'primary' : 'secondary'} aria-pressed={view === 'board'} onClick={() => setView('board')}><Columns3 size={16} />看板</Button>
        </div>} />
      <div className="stats-grid">
        <Stat label="未闭环隐患" value={findings.length - closed} detail={`责任范围内共 ${findings.length} 项`} icon={<ShieldAlert />} />
        <Stat label="已逾期" value={findings.filter(f => overdue(f, today)).length} detail="未闭环且超过整改截止日" icon={<CalendarClock />} tone="danger" onClick={() => setFilters({ status: '', due: '', overdue: '1' })} />
        <Stat label="等待独立复核" value={findings.filter(f => f.status === '待复核').length} detail="整改措施与证明材料已提交" icon={<AlertTriangle />} onClick={() => setFilters({ status: '待复核', due: '', overdue: '', focus: '' })} />
        <Stat label="已闭环" value={closed} detail={`闭环率 ${findings.length ? Math.round(closed / findings.length * 100) : 0}%`} icon={<CheckCircle2 />} onClick={() => setFilters({ status: '已闭环', due: '', overdue: '', focus: '', closed: '' })} />
      </div>
      <Panel title="隐患台账" subtitle="仅展示当前人员有权限的企业与责任记录" action={<span className="muted">筛选结果 {rows.length} 项</span>}>
        <div className="filter-bar mg-finding-filters">
          <div className="search-input"><Search size={16} /><input aria-label="搜索隐患" placeholder="隐患编号、问题、责任人…" value={search} onChange={e => setSearch(e.target.value)} /></div>
          <select aria-label="按企业筛选" value={enterprise} onChange={e => setEnterprise(e.target.value)}><option value="">全部企业</option>{data.enterprises.filter(e => enterpriseIds.has(e.id)).map(e => <option key={e.id} value={e.id}>{e.shortName}</option>)}</select>
          <select aria-label="按风险筛选" value={risk} onChange={e => setRisk(e.target.value)}><option value="">全部风险</option>{risks.map(r => <option key={r}>{r}</option>)}</select>
          <select aria-label="按责任人筛选" value={owner} onChange={e => setOwner(e.target.value)}><option value="">全部责任人</option>{ownerIds.map(id => <option key={id} value={id}>{userName(data, id)}</option>)}</select>
          <select aria-label="按指定复核专家筛选" value={reviewer} onChange={e => setFilters({ reviewer: e.target.value })}><option value="">全部复核专家</option>{reviewerIds.map(id => <option key={id} value={id}>{userName(data, id)}</option>)}</select>
          <select aria-label="按关联任务筛选隐患" value={taskId} onChange={e => setFilters({ taskId: e.target.value })}><option value="">全部可见任务</option>{tasks.map(t => <option key={t.id} value={t.id}>{t.code} · {t.name}</option>)}</select>
          <select aria-label="按整改处理范围筛选" value={focus} onChange={e => setFilters({ focus: e.target.value })}><option value="">全部流转阶段</option><option value="rectify">待处理整改事项</option></select>
          <select aria-label="按闭环范围筛选" value={openOnly ? '0' : ''} onChange={e => setFilters({ closed: e.target.value })}><option value="">全部闭环范围</option><option value="0">仅未闭环隐患</option></select>
          <select aria-label="按到期情况筛选" value={due} onChange={e => setDue(e.target.value)}><option value="">全部到期情况</option><option value="overdue">已逾期</option><option value="week">未来 7 天到期</option><option value="ontime">未到期且未闭环</option></select>
          <label className="mg-date-filter"><span>截止日不晚于</span><input type="date" aria-label="整改截止日期上限" value={dueBefore} onChange={e => setDueBefore(e.target.value)} /></label>
          <label className="mg-date-filter"><span>任务开始日期从</span><input type="date" aria-label="任务周期开始日期" value={from} onChange={e => setFilters({ from: e.target.value })} /></label>
          <label className="mg-date-filter"><span>任务开始日期至</span><input type="date" aria-label="任务周期结束日期" min={from || undefined} value={to} onChange={e => setFilters({ to: e.target.value })} /></label>
          <Button variant="ghost" onClick={clearFilters}>重置筛选</Button>
        </div>
        {invalidPeriod && <p className="callout danger" role="alert">任务周期结束日期不能早于开始日期。</p>}
        {(from || to || focus === 'rectify') && <p className="mg-filter-context muted">周期按关联任务开始日期筛选。{focus === 'rectify' && '整改处理范围仅包含待整改、整改中与退回整改事项。'}</p>}
        <Tabs value={status} onChange={setStatus} items={['全部', ...statuses].map(s => ({ value: s, label: s, count: s === '全部' ? findings.length : findings.filter(f => f.status === s).length }))} />
        {view === 'list' ? <Table rows={rows} columns={[
          { key: 'finding', title: '隐患 / 原始问题', render: f => <><Button variant="ghost" className="link-title mg-table-title" onClick={() => openDetail(f.id)}>{f.title}</Button><span className="subtext">{f.code} · {f.description}</span></> },
          { key: 'enterprise', title: '所属企业', render: f => enterpriseName(data, f.enterpriseId) },
          { key: 'risk', title: '风险等级', render: f => <Badge tone={f.risk === '重大' || f.risk === '较大' ? 'danger' : 'neutral'}>{f.risk}</Badge> },
          { key: 'owner', title: '整改负责人', render: f => userName(data, f.ownerId) },
          { key: 'due', title: '整改截止', render: f => <><span className={`numeric ${overdue(f, today) ? 'mg-danger-text' : ''}`}>{f.dueDate}</span>{overdue(f, today) && <span className="subtext mg-danger-text">已逾期</span>}</> },
          { key: 'status', title: '当前状态', render: f => <Badge>{f.status}</Badge> },
          { key: 'action', title: '操作', render: f => <Button variant="ghost" onClick={() => openDetail(f.id)}>查看详情</Button> },
        ]} /> : rows.length ? <div className="mg-kanban">
          {statuses.map(s => <section key={s} className={`mg-kanban-column mg-stage-${statuses.indexOf(s)}`} aria-label={`${s}隐患`}>
            <div className="mg-kanban-heading"><span>{s}</span><b className="numeric">{rows.filter(f => f.status === s).length}</b></div>
            <div className="mg-kanban-cards">{rows.filter(f => f.status === s).map(f => <button key={f.id} className="mg-finding-card" onClick={() => openDetail(f.id)}>
              <div className="mg-card-top"><span className="code">{f.code}</span><Badge tone={f.risk === '重大' || f.risk === '较大' ? 'danger' : 'neutral'}>{f.risk}</Badge></div>
              <h3>{f.title}</h3><p>{f.description}</p><span className="subtext">{enterpriseName(data, f.enterpriseId)}</span>
              <div className="mg-card-bottom"><span>{userName(data, f.ownerId)}</span><span className={overdue(f, today) ? 'mg-danger-text' : ''}>{f.dueDate}{overdue(f, today) ? ' · 逾期' : ''}</span></div>
            </button>)}{!rows.some(f => f.status === s) && <p className="mg-column-empty">暂无此状态的隐患</p>}</div>
          </section>)}
        </div> : <Empty title="暂无符合筛选条件的隐患" action={<Button onClick={clearFilters}>清空筛选</Button>} />}
      </Panel>
    </div>
    {selected && <FindingDetail key={`${actor.id}:${selected.id}`} finding={selected} onClose={closeDetail} />}
    {selectedId && !selected && <Modal title="隐患不可访问" onClose={closeDetail}><Empty title="记录不存在或不在当前责任范围内" description="请返回台账选择记录，或切换有权限的演示人员。" action={<Button onClick={closeDetail}>返回台账</Button>} /></Modal>}
  </>;
}

function FindingDetail({ finding: f, onClose }: { finding: Finding; onClose: () => void }) {
  const { data, actor, dispatch, busy } = useWorkbench();
  const tasks = visibleTasks(data, actor);
  const task = tasks.find(t => t.id === f.taskId);
  const check = data.checks.find(c => c.id === f.taskCheckId && c.taskId === task?.id);
  const judgment = data.judgments.find(j => j.id === f.judgmentId && j.taskCheckId === check?.id);
  const evidence = visibleEvidence(data, actor).filter(e => e.taskCheckId === f.taskCheckId && e.taskId === f.taskId);
  const [measures, setMeasures] = useState(f.measures);
  const [evidenceIds, setEvidenceIds] = useState(f.evidenceIds);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState('');
  const [preview, setPreview] = useState<Evidence>();
  const [trace, setTrace] = useState(false);
  const owner = canRectify(actor, f);
  const reviewer = !!task && canReview(actor, task);
  const editable = owner && f.status !== '已闭环' && f.status !== '待复核';
  const selectedIds = evidenceIds.filter(id => evidence.some(e => e.id === id));
  const run = async (command: Command, action: string) => {
    if (busy || pending) return false;
    setError(''); setPending(action);
    try { return await dispatch(command); } finally { setPending(''); }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editable) return;
    if (!measures.trim()) { setError('请填写实际整改措施与落实情况。'); return; }
    if (!selectedIds.length) { setError('请至少选择一份属于原查评项的整改证明材料。'); return; }
    await run({ type: 'submitRectification', id: f.id, measures: measures.trim(), evidenceIds: selectedIds }, 'submit');
  };
  const review = async (approve: boolean) => {
    if (!reviewer || f.status !== '待复核') return;
    if (!comment.trim()) { setError('通过和退回均须填写复核意见；退回时请说明需补充的内容。'); return; }
    if (await run({ type: 'reviewFinding', id: f.id, approve, comment: comment.trim() }, approve ? 'approve' : 'return')) setComment('');
  };
  const locked = busy || !!pending;

  return <>
    <Modal title={`${f.code} · 隐患整改详情`} wide onClose={() => { if (!locked) onClose(); }} footer={<Button disabled={locked} onClick={onClose}>关闭详情</Button>}>
      <div className="mg-finding-detail">
        <div className="mg-detail-heading"><div><div className="detail-meta"><Badge>{f.status}</Badge><Badge tone={f.risk === '重大' || f.risk === '较大' ? 'danger' : 'neutral'}>{f.risk}风险</Badge><span>{enterpriseName(data, f.enterpriseId)}</span></div><h2>{f.title}</h2></div>
          {check && <Button onClick={() => setTrace(true)}><GitBranch size={16} />完整追溯</Button>}
        </div>
        <p className="callout warning">{f.description}</p>
        <dl className="detail-grid mg-detail-facts">
          <div><dt>关联任务</dt><dd>{task ? <Link to={`/tasks/${task.id}/workbench`}>{task.code} · {task.name}</Link> : '任务不可访问'}</dd></div>
          <div><dt>整改负责人 / 指定复核专家</dt><dd>{userName(data, f.ownerId)} / {userName(data, task?.reviewerId)}</dd></div>
          <div><dt>整改截止日</dt><dd className={overdue(f) ? 'mg-danger-text' : ''}>{f.dueDate}{overdue(f) ? ' · 已逾期' : ''}</dd></div>
          <div><dt>创建 / 闭环时间</dt><dd>{formatDate(f.createdAt)} / {formatDate(f.closedAt)}</dd></div>
        </dl>
        <div className="mg-detail-columns">
          <div>
            <section className="mg-detail-section"><h3>原始条款与判定依据</h3>
              <p className="muted">{check?.rule.code} · 条款 {check?.rule.clauseNumber ?? '原始依据'} · 任务采用版本 {check?.rule.version ?? '已冻结'} · 自编演示细则</p>
              <blockquote><p>{f.clauseText}</p></blockquote>
              {judgment && <><p><b>判定理由：</b>{judgment.reason}</p><p className="muted">判定 {userName(data, judgment.actorId)} · 独立复核 {userName(data, judgment.reviewerId)} · 扣分 {judgment.deduction}</p>{judgment.majorBasis && <p className="callout warning">重大核验依据：{judgment.majorBasis}</p>}
                <div className="mg-evidence-links">{judgment.evidenceIds.map(id => {
                  const e = evidence.find(item => item.id === id);
                  return e ? <Button key={id} variant="ghost" onClick={() => setPreview(e)}><Paperclip size={14} />{e.code} · 原判定证据</Button> : <span key={id} className="muted">原判定材料不可访问</span>;
                })}</div></>}
            </section>
            <section className="mg-detail-section"><h3>整改措施与证明材料</h3>
              {editable ? <form onSubmit={submit} className="mg-form-stack">
                <Field label="整改措施与落实情况" required hint="说明采取的措施、完成情况及验证方式；提交后等待独立复核。"><textarea value={measures} onChange={e => setMeasures(e.target.value)} disabled={locked} rows={5} placeholder="填写实际整改措施…" /></Field>
                <div className="mg-evidence-picker">
                  <div className="mg-section-title"><b>选择同一查评项的证明材料 *</b><Link to={`/evidence?taskId=${encodeURIComponent(f.taskId)}&checkId=${encodeURIComponent(f.taskCheckId)}`}><Paperclip size={14} />前往证据中心补充</Link></div>
                  <p className="muted">仅可引用原查评项材料。请核实所选材料确实证明本次整改，不应仅重复引用整改前记录。</p>
                  {evidence.length ? evidence.map(e => <div key={e.id} className="mg-evidence-option"><label><input type="checkbox" checked={selectedIds.includes(e.id)} disabled={locked} onChange={event => setEvidenceIds(ids => event.target.checked ? [...new Set([...ids, e.id])] : ids.filter(id => id !== e.id))} /><span><b>{e.code} · {e.fileName}</b><small>{e.description}</small></span></label><Button type="button" variant="ghost" onClick={() => setPreview(e)}>预览</Button></div>) : <Empty title="该查评项尚无可用证明材料" description="先在证据中心上传材料，再返回选择并提交。" />}
                </div>
                {error && <p role="alert" className="callout danger">{error}</p>}
                <div className="actions">
                  {['待整改', '退回整改'].includes(f.status) && <Button type="button" disabled={locked} busy={pending === 'start'} onClick={() => void run({ type: 'startFinding', id: f.id }, 'start')}>开始整改</Button>}
                  <Button type="submit" variant="primary" disabled={locked} busy={pending === 'submit'}>提交整改复核</Button>
                </div>
              </form> : <><p className="mg-preserve-text">{f.measures || '责任人尚未提交整改措施。'}</p><div className="mg-evidence-links">{f.evidenceIds.map(id => {
                const e = evidence.find(item => item.id === id);
                return e ? <Button key={id} variant="ghost" onClick={() => setPreview(e)}><Paperclip size={14} />{e.code} · {e.fileName}</Button> : <span key={id} className="muted">证明材料不可访问</span>;
              })}</div><p className="callout">{f.status === '已闭环' ? '该隐患已闭环，记录只读。' : f.status === '待复核' ? '整改材料已提交，由任务指定复核专家验收。' : '当前为只读视角，仅该隐患的整改负责人可填写并提交。'}</p></>}
            </section>
            <section className="mg-detail-section"><h3>独立复核</h3>
              {f.reviewComment && <p className="callout">{f.reviewComment}</p>}
              {reviewer && f.status === '待复核' ? <div className="mg-form-stack"><Field label="复核意见" required hint="通过需说明验收依据；退回需明确问题和补证要求。"><textarea rows={3} value={comment} disabled={locked} onChange={e => setComment(e.target.value)} placeholder="填写核验意见…" /></Field>{error && <p className="callout danger" role="alert">{error}</p>}<div className="actions"><Button variant="danger" disabled={locked} busy={pending === 'return'} onClick={() => void review(false)}>退回整改</Button><Button variant="primary" disabled={locked} busy={pending === 'approve'} onClick={() => void review(true)}>复核通过并闭环</Button></div></div> : <p className="muted">{f.status === '已闭环' ? '验收结果已归档。' : reviewer ? '责任人提交整改后可进行复核。' : `复核操作仅向指定专家 ${userName(data, task?.reviewerId)} 开放。`}</p>}
            </section>
          </div>
          <aside className="mg-history"><h3>整改时间线</h3><p className="muted">实际流转记录 · {f.history.length} 条</p><div className="timeline">{[...f.history].sort((a, b) => b.at.localeCompare(a.at)).map((item, index) => <div key={`${item.at}:${index}`}><strong>{item.action}</strong><small>{userName(data, item.actorId)} · {formatDate(item.at)}</small><p className="mg-preserve-text">{item.comment || '无补充说明'}</p></div>)}</div>{!f.history.length && <p className="muted">暂无流转记录。</p>}</aside>
        </div>
      </div>
    </Modal>
    {trace && check && <TraceDetail checkId={check.id} onClose={() => setTrace(false)} />}
    {preview && <EvidencePreview key={preview.id} evidence={preview} onClose={() => setPreview(undefined)} />}
  </>;
}
