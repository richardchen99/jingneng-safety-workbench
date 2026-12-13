import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Archive, Download, FileCheck2, FilePlus2, FileText, GitBranch, Paperclip, Printer, Search } from 'lucide-react';
import { Badge, Button, Empty, Field, Modal, PageHeader, Panel, Progress, Stat, Table, formatDate } from '../components/ui';
import { EvidencePreview } from '../components/EvidencePreview';
import { calculateScore } from '../domain/scoring';
import { traceIssues } from '../domain/traceability';
import type { AuditEvent, DataState, Evidence, Report, TaskCheck, User } from '../domain/types';
import { download, exportCsv, reportHtml, reportMarkdown } from '../lib/exporters';
import { useWorkbench } from '../state/WorkbenchProvider';
import { taskScore, visibleEvidence, visibleFindings, visibleTasks } from '../state/selectors';
import '../styles/management.css';

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key, /password|secret|token|authorization|cookie|assetKey|sourcePath|filePath/i.test(key) ? '已隐藏' : redact(item),
  ]));
  if (typeof value === 'string' && /(?:\/Users\/|\/home\/|[A-Za-z]:\\)/.test(value)) return '本地路径已隐藏';
  return value;
}

function scopeReport(report: Report, data: DataState, actor: User): Report {
  const s = report.snapshot;
  const snapshotData: DataState = {
    ...data, tasks: [s.task], enterprises: [s.enterprise], checks: s.checks, judgments: s.judgments,
    evidence: s.evidence, findings: s.findings, audit: s.audit, documents: s.documents, users: s.users, reports: [],
  };
  const findings = visibleFindings(snapshotData, actor).filter(f => f.taskId === s.task.id);
  const ownedChecks = new Set(findings.map(f => f.taskCheckId));
  const checks = s.checks.filter(c => c.taskId === s.task.id && (actor.role !== '整改负责人' || ownedChecks.has(c.id)));
  const checkIds = new Set(checks.map(c => c.id));
  const judgments = s.judgments.filter(j => checkIds.has(j.taskCheckId));
  const evidence = visibleEvidence(snapshotData, actor).filter(e => e.taskId === s.task.id && checkIds.has(e.taskCheckId));
  const ids = new Set([s.task.id, ...checks.map(c => c.id), ...judgments.map(j => j.id), ...evidence.map(e => e.id), ...findings.map(f => f.id)]);
  const originalIds = new Set([...s.checks, ...s.judgments, ...s.evidence, ...s.findings].map(item => item.id));
  const audit = s.audit.filter(a => (ids.has(a.entityId) || (a.entityType === '报告' && a.relatedIds.includes(s.task.id)))
    && !a.relatedIds.some(id => originalIds.has(id) && !ids.has(id))).map(a => ({ ...a, before: redact(a.before), after: redact(a.after) }));
  const userIds = new Set([report.actorId, s.task.executorId, s.task.reviewerId, ...judgments.flatMap(j => [j.actorId, j.reviewerId]),
    ...evidence.map(e => e.collectorId), ...findings.flatMap(f => [f.ownerId, ...f.history.map(h => h.actorId)]), ...audit.map(a => a.actorId)]);
  return { ...report, snapshot: { ...s, checks, judgments, evidence, findings, audit,
    documents: s.documents.filter(d => checks.some(c => c.rule.documentId === d.id)),
    users: s.users.filter(u => userIds.has(u.id)).map(u => ({ ...u, enterpriseIds: u.enterpriseIds.filter(id => actor.enterpriseIds.includes(id)) })),
  } };
}

const snapshotName = (r: Report, id?: string) => r.snapshot.users.find(u => u.id === id)?.name ?? '—';
const jsonText = (value: unknown) => value == null ? '无记录' : JSON.stringify(redact(value), null, 2);
const elementLabels: Record<string, string> = {
  responsibility: '责任主体', action: '动作要求', frequency: '执行频次', applicability: '适用条件', proof: '证明要求',
};

export default function Reports() {
  const { data, actor, dispatch, busy, notify } = useWorkbench();
  const [params, setParams] = useSearchParams();
  const requestedTaskId = params.get('taskId') ?? '';
  const [search, setSearch] = useState('');
  const [enterprise, setEnterprise] = useState('');
  const [kindFilter, setKindFilter] = useState('');
  const [generate, setGenerate] = useState(false);
  const [taskId, setTaskId] = useState('');
  const [kind, setKind] = useState<Report['kind']>('查评草稿');
  const [generating, setGenerating] = useState(false);
  const [formError, setFormError] = useState('');
  const [createdFor, setCreatedFor] = useState<{ taskId: string; ids: string[] }>();
  const [traceId, setTraceId] = useState('');
  const [preview, setPreview] = useState<Evidence>();
  const tasks = useMemo(() => visibleTasks(data, actor), [data, actor]);
  const reports = useMemo(() => {
    const taskMap = new Map(tasks.map(t => [t.id, t]));
    return data.reports.filter(r => {
      const t = taskMap.get(r.taskId);
      return !!t && r.snapshot.task.id === t.id && r.snapshot.enterprise.id === t.enterpriseId
        && r.snapshot.task.enterpriseId === t.enterpriseId;
    }).map(r => scopeReport(r, data, actor)).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.version - a.version);
  }, [data, actor, tasks]);
  const rows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return reports.filter(r => (!requestedTaskId || r.taskId === requestedTaskId)
      && (!enterprise || r.snapshot.enterprise.id === enterprise) && (!kindFilter || r.kind === kindFilter)
      && (!query || `${r.code} ${r.snapshot.task.name} ${r.snapshot.enterprise.name} V${r.version}`.toLocaleLowerCase().includes(query)));
  }, [reports, search, enterprise, kindFilter, requestedTaskId]);
  const finalTasks = useMemo(() => tasks.filter(t => taskScore(data, t.id).complete && data.checks.filter(c => c.taskId === t.id).every(c => {
    const j = data.judgments.find(j => j.taskCheckId === c.id);
    return !!j && !traceIssues(data, j).length;
  })), [data, tasks]);
  const candidates = kind === '最终报告' ? finalTasks : tasks;
  const chosenTask = candidates.find(t => t.id === taskId);
  const selected = reports.find(r => r.id === params.get('id'));
  const versions = selected ? reports.filter(r => r.taskId === selected.taskId).sort((a, b) => b.version - a.version) : [];
  const canGenerate = actor.role !== '整改负责人';
  const openReport = (id: string) => { const next = new URLSearchParams(params); next.set('id', id); setParams(next); setTraceId(''); setPreview(undefined); };
  const closeReport = () => { const next = new URLSearchParams(params); next.delete('id'); setParams(next, { replace: true }); setTraceId(''); setPreview(undefined); };
  useEffect(() => {
    if (!createdFor) return;
    const created = reports.find(r => r.taskId === createdFor.taskId && !createdFor.ids.includes(r.id));
    if (created) {
      const next = new URLSearchParams(params); next.set('id', created.id); setParams(next);
      setCreatedFor(undefined);
    }
  }, [reports, createdFor, params, setParams]);
  useEffect(() => { setPreview(undefined); setTraceId(''); setGenerate(false); setCreatedFor(undefined); }, [actor.id]);
  const openGenerate = () => {
    setKind('查评草稿');
    setTaskId(requestedTaskId ? tasks.find(t => t.id === requestedTaskId)?.id ?? '' : tasks[0]?.id ?? '');
    setFormError(''); setGenerate(true);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || generating || !canGenerate) return;
    if (!chosenTask) { setFormError(kind === '最终报告' ? '请选择已完成独立复核且追溯完整的任务。' : '请选择当前可见的查评任务。'); return; }
    setFormError(''); setGenerating(true);
    const previous = reports.map(r => r.id);
    try {
      if (await dispatch({ type: 'generateReport', taskId: chosenTask.id, kind })) {
        setCreatedFor({ taskId: chosenTask.id, ids: previous }); setGenerate(false);
      }
    } finally { setGenerating(false); }
  };
  const exportReport = (r: Report, format: 'md' | 'html' | 'csv') => {
    try {
      const name = `${r.code}-V${r.version}`;
      const exported: Report = actor.role === '整改负责人' ? { ...r, snapshot: { ...r.snapshot,
        task: { ...r.snapshot.task, name: `${r.snapshot.task.name}（当前责任范围摘录，非任务整体）` },
      } } : r;
      if (format === 'md') download(`${name}.md`, reportMarkdown(exported), 'text/markdown;charset=utf-8');
      else if (format === 'html') download(`${name}.html`, reportHtml(exported), 'text/html;charset=utf-8');
      else exportCsv(`${name}-查评明细.csv`, ['报告编号', '版本', '企业', '任务', '查评项', '标题', '状态', '结果', '满分', '正式扣分', '条款', '条款原文', '证据', '判定理由', '判定人', '复核人'], r.snapshot.checks.map(c => {
        const j = r.snapshot.judgments.find(j => j.taskCheckId === c.id);
        return [r.code, r.version, r.snapshot.enterprise.name, exported.snapshot.task.name, c.rule.code, c.rule.title, c.status,
          j?.outcome ?? '未查评', c.rule.maxScore, c.status === '已确认' ? j?.deduction ?? 0 : '未计入', c.rule.clauseNumber, c.rule.original,
          j?.evidenceIds.map(id => { const e = r.snapshot.evidence.find(e => e.id === id); return e ? `${e.code} ${e.fileName} (${e.mime}, ${e.size}字节)` : '材料未收录'; }).join('；') ?? '',
          j?.reason ?? '', snapshotName(r, j?.actorId), snapshotName(r, j?.reviewerId)];
      }));
      notify('已导出当前报告版本');
    } catch { notify('报告导出失败，请重试。', true); }
  };
  const printReport = () => {
    const collapsed = [...document.querySelectorAll<HTMLDetailsElement>('.mg-report-document details')].filter(item => !item.open);
    collapsed.forEach(item => { item.open = true; });
    try { window.print(); } finally { collapsed.forEach(item => { item.open = false; }); }
  };

  return <>
    <div className="management-page reports-page">
      <PageHeader eyebrow="成果归档 / 版本快照" title="报告中心" description="冻结任务采用的条款、判定、证据元数据与审计记录，形成可复核的查评成果。"
        actions={<Button variant="primary" disabled={!canGenerate || busy || !tasks.length} onClick={openGenerate}><FilePlus2 size={16} />生成报告</Button>} />
      {actor.role === '整改负责人' && <p className="callout">当前仅展示责任范围内的报告摘录与材料，不提供整份集团报告或报告生成权限。</p>}
      <div className="stats-grid">
        <Stat label="报告快照" value={reports.length} detail="每次生成独立版本，不覆盖历史" icon={<Archive />} />
        <Stat label="最终报告" value={reports.filter(r => r.kind === '最终报告').length} detail="全部条目完成独立复核后生成" icon={<FileCheck2 />} />
        <Stat label="查评草稿" value={reports.filter(r => r.kind === '查评草稿').length} detail="允许保留未确认项与待补证信息" icon={<FileText />} />
        <Stat label="可生成最终报告的任务" value={canGenerate ? finalTasks.length : '—'} detail={canGenerate ? '已完成且追溯链完整' : '当前为责任范围只读视角'} icon={<GitBranch />} />
      </div>
      <Panel title="报告版本库" subtitle="选择版本阅读、追溯与导出；内容以生成时快照为准" action={<Button disabled={!rows.length} onClick={() => { exportCsv('报告版本清单.csv', ['编号', '版本', '类型', '企业', '任务', '生成时间', '生成人'], rows.map(r => [r.code, r.version, r.kind, r.snapshot.enterprise.name, r.snapshot.task.name, r.createdAt, snapshotName(r, r.actorId)])); notify('已导出筛选后的报告清单'); }}><Download size={15} />导出清单 CSV</Button>}>
        <div className="filter-bar"><div className="search-input"><Search size={16} /><input aria-label="搜索报告" value={search} onChange={e => setSearch(e.target.value)} placeholder="报告编号、任务、企业…" /></div>
          <select aria-label="按报告企业筛选" value={enterprise} onChange={e => setEnterprise(e.target.value)}><option value="">全部可见企业</option>{data.enterprises.filter(e => tasks.some(t => t.enterpriseId === e.id)).map(e => <option key={e.id} value={e.id}>{e.shortName}</option>)}</select>
          <select aria-label="按报告类型筛选" value={kindFilter} onChange={e => setKindFilter(e.target.value)}><option value="">全部报告类型</option><option>查评草稿</option><option>最终报告</option></select>
          <select aria-label="按报告任务筛选" value={requestedTaskId} onChange={e => { const next = new URLSearchParams(params); if (e.target.value) next.set('taskId', e.target.value); else next.delete('taskId'); setParams(next, { replace: true }); }}><option value="">全部可见任务</option>{tasks.map(t => <option key={t.id} value={t.id}>{t.code} · {t.name}</option>)}</select>
          <Button variant="ghost" onClick={() => { setSearch(''); setEnterprise(''); setKindFilter(''); const next = new URLSearchParams(params); next.delete('taskId'); setParams(next, { replace: true }); }}>重置筛选</Button><span className="filter-end muted">共 {rows.length} 个版本</span>
        </div>
        <Table rows={rows} columns={[
          { key: 'title', title: '报告 / 查评任务', render: r => <><Button variant="ghost" className="link-title mg-table-title" onClick={() => openReport(r.id)}>{r.snapshot.task.name}</Button><span className="subtext">{r.code} · {r.snapshot.enterprise.shortName}</span></> },
          { key: 'kind', title: '报告类型', render: r => <Badge>{r.kind}</Badge> },
          { key: 'version', title: '版本', render: r => <span className="mg-version numeric">V{r.version}</span> },
          { key: 'score', title: '快照得分', render: r => { const score = calculateScore(r.snapshot.checks, r.snapshot.judgments); return <><b className="numeric">{score.score ?? '—'}</b><span className="subtext">{actor.role === '整改负责人' ? '责任范围摘录' : score.complete ? '已确认得分' : '暂计分'} · {score.confirmed}/{score.total} 项</span></>; } },
          { key: 'at', title: '生成时间 / 人员', render: r => <>{formatDate(r.createdAt)}<span className="subtext">{snapshotName(r, r.actorId)}</span></> },
          { key: 'action', title: '操作', render: r => <div className="actions"><Button variant="ghost" onClick={() => openReport(r.id)}>阅读报告</Button><Button variant="ghost" aria-label={`导出 ${r.code} V${r.version} Markdown`} onClick={() => exportReport(r, 'md')}><Download size={15} /></Button></div> },
        ]} empty="暂无可见报告版本" />
      </Panel>
    </div>
    {generate && canGenerate && <Modal title="生成查评报告快照" onClose={() => { if (!busy && !generating) setGenerate(false); }} footer={<><Button disabled={busy || generating} onClick={() => setGenerate(false)}>取消</Button><Button form="mg-generate-report" type="submit" variant="primary" busy={generating} disabled={busy || !chosenTask}>生成独立版本</Button></>}>
      <form id="mg-generate-report" className="mg-form-stack" onSubmit={submit}>
        <Field label="报告类型" required><select value={kind} disabled={busy || generating} onChange={e => { const next = e.target.value as Report['kind']; const eligible = next === '最终报告' ? finalTasks : tasks; setKind(next); setTaskId(eligible.some(t => t.id === taskId) ? taskId : requestedTaskId ? eligible.find(t => t.id === requestedTaskId)?.id ?? '' : eligible[0]?.id ?? ''); setFormError(''); }}><option>查评草稿</option><option>最终报告</option></select></Field>
        <Field label="查评任务" required><select value={chosenTask?.id ?? ''} disabled={busy || generating || !candidates.length} onChange={e => setTaskId(e.target.value)}><option value="">请选择任务</option>{candidates.map(t => <option key={t.id} value={t.id}>{t.code} · {t.name}</option>)}</select></Field>
        {chosenTask && <div className="mg-generation-summary"><b>{chosenTask.name}</b><p className="muted">{chosenTask.scope}</p><Progress value={taskScore(data, chosenTask.id).progress} label={`${taskScore(data, chosenTask.id).confirmed}/${taskScore(data, chosenTask.id).total} 项已确认`} /><p className="muted">本次生成 V{data.reports.filter(r => r.taskId === chosenTask.id).length + 1}，历史版本保持不变。</p></div>}
        {!candidates.length && <Empty title={kind === '最终报告' ? '暂无满足最终报告条件的任务' : '暂无可见任务'} description="最终报告要求所有条目已独立复核，且条款、证据与判定追溯完整。未完成任务可先生成查评草稿。" />}
        <p className="callout">{kind === '最终报告' ? '最终报告确认的是查评完成状态，不等同于所有隐患均已闭环。隐患整改状态按生成时记录归档。' : '草稿可为任一可见任务生成，未确认条目与暂计分会明确标注。'} 生成后对原记录的修改不影响此版本。</p>
        {formError && <p className="callout danger" role="alert">{formError}</p>}
      </form>
    </Modal>}
    {selected && <Modal title={`${selected.code} · 报告阅读`} wide onClose={closeReport} footer={<><Button onClick={() => exportReport(selected, 'md')}><Download size={15} />Markdown</Button><Button onClick={() => exportReport(selected, 'html')}>自包含 HTML</Button><Button onClick={() => exportReport(selected, 'csv')}>明细 CSV</Button><Button variant="primary" onClick={printReport}><Printer size={15} />打印报告</Button></>}>
      <div className="mg-report-detail">
        <div className="mg-report-toolbar"><Field label="阅读版本"><select aria-label="报告版本" value={selected.id} onChange={e => openReport(e.target.value)}>{versions.map(r => <option key={r.id} value={r.id}>V{r.version} · {r.kind} · {formatDate(r.createdAt)}</option>)}</select></Field><p className="muted">所有追溯内容均来自此版本的快照。</p></div>
        <ReportDocument report={selected} excerpt={actor.role === '整改负责人'} onTrace={setTraceId} onEvidence={setPreview} />
      </div>
    </Modal>}
    {params.get('id') && !selected && <Modal title="报告不可访问" onClose={closeReport}><Empty title="该版本不存在或不在当前权限范围内" description="请从可见版本库中重新选择报告。" action={<Button onClick={closeReport}>返回版本库</Button>} /></Modal>}
    {selected && traceId && <SnapshotTrace report={selected} checkId={traceId} onClose={() => setTraceId('')} onEvidence={setPreview} />}
    {selected && preview && selected.snapshot.evidence.some(e => e.id === preview.id) && <EvidencePreview key={preview.id} evidence={preview} onClose={() => setPreview(undefined)} />}
  </>;
}

function EvidenceLinks({ report, ids, onEvidence }: { report: Report; ids: string[]; onEvidence: (e: Evidence) => void }) {
  return <div className="mg-evidence-links">{ids.length ? ids.map(id => {
    const e = report.snapshot.evidence.find(e => e.id === id);
    return e ? <Button key={id} variant="ghost" onClick={() => onEvidence(e)}><Paperclip size={14} />{e.code} · {e.fileName}</Button> : <span className="muted" key={id}>该材料未收录在可见快照中</span>;
  }) : <span className="muted">尚未关联证据</span>}</div>;
}

function CheckRecord({ report: r, check: c, onTrace, onEvidence }: { report: Report; check: TaskCheck; onTrace?: (id: string) => void; onEvidence: (e: Evidence) => void }) {
  const s = r.snapshot;
  const j = s.judgments.find(j => j.taskCheckId === c.id);
  const doc = s.documents.find(d => d.id === c.rule.documentId);
  return <article className="mg-report-check">
    <div className="mg-section-title"><div><span className="code">{c.rule.code} · {c.rule.specialty}</span><h3>{c.rule.title}</h3></div>{onTrace && <Button onClick={() => onTrace(c.id)}><GitBranch size={14} />快照追溯</Button>}</div>
    <div className="detail-meta"><Badge>{c.status}</Badge><Badge>{j?.outcome ?? '未查评'}</Badge><span>满分 {c.rule.maxScore} · {c.status === '已确认' ? `正式扣分 ${j?.deduction ?? 0}` : '未计入正式扣分'}</span><span>{doc?.name ?? '来源文档未收录'} · V{c.rule.version}</span></div>
    <blockquote><b>条款 {c.rule.clauseNumber} · 自编演示细则</b><p>{c.rule.original}</p></blockquote>
    <dl className="detail-grid mg-rule-elements">{Object.entries(c.rule.elements).map(([key, value]) => <div key={key}><dt>{elementLabels[key] ?? key}</dt><dd>{value}</dd></div>)}</dl>
    <p><b>检查方法：</b>{c.rule.method}</p><p><b>判定标准：</b>{c.rule.criterion}</p><p><b>计分规则：</b>{c.rule.deductionRule}</p>
    <div className="mg-report-judgment"><p><b>判定理由：</b>{j?.reason || '尚未形成判定'}</p>{j?.issue && <p><b>问题描述：</b>{j.issue}</p>}{j?.majorBasis && <p><b>重大核验依据：</b>{j.majorBasis}</p>}<p className="muted">判定：{snapshotName(r, j?.actorId)} / {formatDate(j?.at)} · 修订 V{j?.revision ?? 0}<br />独立复核：{snapshotName(r, j?.reviewerId)} / {formatDate(j?.reviewedAt)}<br />复核意见：{j?.reviewComment || '尚未复核'}</p></div>
    <EvidenceLinks report={r} ids={j?.evidenceIds ?? []} onEvidence={onEvidence} />
  </article>;
}

function ReportDocument({ report: r, excerpt, onTrace, onEvidence }: { report: Report; excerpt: boolean; onTrace: (id: string) => void; onEvidence: (e: Evidence) => void }) {
  const s = r.snapshot;
  const score = calculateScore(s.checks, s.judgments);
  return <article className="mg-report-document">
    <header className="mg-report-cover"><div className="mg-report-kicker">京能集团 / 安全查评成果</div><div className="mg-report-cover-top"><span>{r.code}</span><span className="numeric">VERSION {String(r.version).padStart(2, '0')}</span></div><h1>{s.enterprise.name}</h1><h2>{r.kind}{excerpt ? ' · 责任范围摘录' : ''}</h2><p>{s.task.name}</p><div className="mg-report-cover-meta"><span>生成时间 {formatDate(r.createdAt)}</span><span>编制人 {snapshotName(r, r.actorId)}</span><span>自编演示细则与示例数据</span></div></header>
    <div className="mg-report-body">
      {excerpt && <p className="callout warning">本页及导出内容仅包含当前整改负责人的责任条目；得分为该范围摘录，不代表任务整体得分。</p>}
      <section className="mg-report-section"><h2><span>01</span>查评概要</h2><dl className="detail-grid"><div><dt>查评任务</dt><dd>{s.task.code} · {s.task.name}</dd></div><div><dt>企业 / 业态</dt><dd>{s.enterprise.shortName} / {s.task.industry}</dd></div><div><dt>检查范围</dt><dd>{s.task.scope}</dd></div><div><dt>计划周期</dt><dd>{s.task.startDate} 至 {s.task.dueDate}</dd></div><div><dt>执行 / 独立复核</dt><dd>{snapshotName(r, s.task.executorId)} / {snapshotName(r, s.task.reviewerId)}</dd></div><div><dt>专业 / 设备</dt><dd>{s.task.specialties.join('、')} / {s.task.equipment.join('、')}</dd></div></dl>
        <div className="mg-report-metrics"><div><span>{excerpt ? '责任范围摘录得分' : score.complete ? '查评得分' : '暂计分'}</span><strong className="numeric">{score.score ?? '—'}<small>/ 100</small></strong></div><div><span>适用满分</span><strong className="numeric">{score.max}</strong></div><div><span>正式扣分</span><strong className="numeric">{score.deduction}</strong></div><div><span>已确认条目</span><strong className="numeric">{score.confirmed}<small>/ {score.total}</small></strong></div></div>
        <p className="muted">已确认的不适用条目 {score.notApplicable} 项，不计入适用满分；未确认 {score.remaining} 项。{!score.complete && '本版本含未确认项，暂计分不可视为最终查评结论。'} 最终报告反映查评完成状态，隐患闭环情况另列。</p>
      </section>
      <section className="mg-report-section"><h2><span>02</span>查评结果总览</h2><div className="table-scroll"><table><thead><tr><th>条目</th><th>查评项</th><th>状态</th><th>判定</th><th>正式扣分</th></tr></thead><tbody>{s.checks.map(c => { const j = s.judgments.find(j => j.taskCheckId === c.id); return <tr key={c.id}><td className="code">{c.rule.code}</td><td><Button className="link-title" variant="ghost" onClick={() => onTrace(c.id)}>{c.rule.title}</Button></td><td>{c.status}</td><td>{j?.outcome ?? '未查评'}</td><td>{c.status === '已确认' ? j?.deduction ?? 0 : '未计入'}</td></tr>; })}</tbody></table></div>{!s.checks.length && <p className="muted">当前可见快照无查评条目。</p>}</section>
      <section className="mg-report-section"><h2><span>03</span>条款与判定明细</h2>{s.checks.map(c => <CheckRecord key={c.id} report={r} check={c} onTrace={onTrace} onEvidence={onEvidence} />)}</section>
      <section className="mg-report-section"><h2><span>04</span>隐患与整改台账</h2>{s.findings.length ? s.findings.map(f => <article key={f.id} className="mg-report-finding"><div className="mg-section-title"><h3>{f.code} · {f.title}</h3><div className="actions"><Badge>{f.risk}</Badge><Badge>{f.status}</Badge></div></div><p className="muted">责任人 {snapshotName(r, f.ownerId)} · 截止 {f.dueDate} · 闭环 {formatDate(f.closedAt)}</p><p><b>问题：</b>{f.description}</p><blockquote><b>原始依据</b><p>{f.clauseText}</p></blockquote><p className="mg-preserve-text"><b>整改措施：</b>{f.measures || '尚未提交'}</p><EvidenceLinks report={r} ids={f.evidenceIds} onEvidence={onEvidence} /><p><b>复核意见：</b>{f.reviewComment || '尚未复核'}</p>{f.history.length > 0 && <details className="mg-report-disclosure"><summary>整改历史 · {f.history.length} 条</summary>{f.history.map((h, index) => <p key={`${h.at}:${index}`}><b>{h.action}</b> · {snapshotName(r, h.actorId)} · {formatDate(h.at)}<br />{h.comment}</p>)}</details>}</article>) : <p className="muted">生成时暂无当前范围内的隐患。</p>}</section>
      <section className="mg-report-section"><h2><span>05</span>证据元数据附录</h2><p className="muted">证据名称、说明与采集信息已冻结；原始附件可用性以本地备份保存的文件为准。</p>{s.evidence.map(e => <article key={e.id} className="mg-report-evidence"><div className="mg-section-title"><h3>{e.code} · {e.fileName}</h3><Button onClick={() => onEvidence(e)}>快照材料预览</Button></div><p className="muted">{e.mime} · {e.size.toLocaleString('zh-CN')} 字节 · 采集人 {snapshotName(r, e.collectorId)} · {formatDate(e.collectedAt)}</p><p className="muted">所属查评项：{s.checks.find(c => c.id === e.taskCheckId)?.rule.title ?? '未收录'}</p><p>{e.description}</p>{e.contentText && <details className="mg-report-disclosure"><summary>生成时收录的材料文本</summary><pre>{e.contentText}</pre></details>}</article>)}{!s.evidence.length && <p className="muted">本版本未收录可见证据。</p>}</section>
      <section className="mg-report-section"><h2><span>06</span>审计与修改附录</h2>{s.audit.map(a => <AuditAppendix key={a.id} event={a} report={r} />)}{!s.audit.length && <p className="muted">生成时暂无当前范围内的审计事件。</p>}</section>
      <footer className="mg-report-end"><b>{r.code} / V{r.version}</b><span>依据可追溯 · 过程可复核 · 本版本生成后不随业务记录更新</span></footer>
    </div>
  </article>;
}

function AuditAppendix({ event: a, report: r }: { event: AuditEvent; report: Report }) {
  return <article className="mg-report-audit"><div className="mg-section-title"><b>{a.action}</b><span className="muted">{formatDate(a.at)}</span></div><p className="muted">{snapshotName(r, a.actorId)} · {a.entityType} · {a.entityId}</p><details className="mg-report-disclosure" open><summary>修改前后记录</summary><div className="mg-diff-grid"><div><small>修改前</small><pre>{jsonText(a.before)}</pre></div><div><small>修改后</small><pre>{jsonText(a.after)}</pre></div></div></details></article>;
}

function SnapshotTrace({ report: r, checkId, onClose, onEvidence }: { report: Report; checkId: string; onClose: () => void; onEvidence: (e: Evidence) => void }) {
  const s = r.snapshot;
  const c = s.checks.find(c => c.id === checkId);
  const j = s.judgments.find(j => j.taskCheckId === checkId);
  const events = s.audit.filter(a => a.relatedIds.includes(checkId) || a.entityId === j?.id);
  return <Modal title={`${r.code} / V${r.version} · 快照追溯`} wide onClose={onClose}>
    <p className="callout">正在解释生成于 {formatDate(r.createdAt)} 的报告快照，不读取当前查评状态。</p>
    <div className="trace-chain"><span>快照来源文档</span><i>→</i><span>冻结条款</span><i>→</i><span>查评项</span><i>→</i><span>快照证据与判定</span><i>→</i><span>整改与审计记录</span></div>
    {c ? <><CheckRecord report={r} check={c} onEvidence={onEvidence} /><dl className="detail-grid"><div><dt>条款关联</dt><dd>{j?.clauseIds.join('、') || c.rule.clauseId}</dd></div><div><dt>关联隐患</dt><dd>{s.findings.filter(f => f.taskCheckId === c.id).map(f => `${f.code} · ${f.status}`).join('；') || '生成时无关联隐患'}</dd></div></dl><h3>生成时的修改记录</h3>{events.map(a => <AuditAppendix key={a.id} event={a} report={r} />)}{!events.length && <p className="muted">此版本未收录该条目的修改事件。</p>}</> : <Empty title="快照中没有此查评项" />}
  </Modal>;
}
