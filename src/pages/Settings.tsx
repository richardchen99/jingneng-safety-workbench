import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Building2, CheckCircle2, Database, Download, HardDrive, RotateCcw, ShieldCheck, SlidersHorizontal, Upload } from 'lucide-react';
import { Badge, Button, Field, Modal, PageHeader, Panel, Stat, formatDate } from '../components/ui';
import { canManage } from '../domain/permissions';
import type { Role } from '../domain/types';
import { download } from '../lib/exporters';
import { exportBackup, parseBackup } from '../storage/backup';
import { useWorkbench } from '../state/WorkbenchProvider';
import { visibleEvidence, visibleFindings, visibleTasks } from '../state/selectors';
import '../styles/management.css';

type PendingBackup = ReturnType<typeof parseBackup> & { fileName: string };
const roles: Role[] = ['管理人员', '查评专家', '整改负责人'];
const roleDescriptions: Record<Role, string> = {
  管理人员: '配置与分配查评任务，查看授权企业成果，管理完整演示备份。',
  查评专家: '按任务指定身份执行查评或独立复核，整理细则并生成报告。',
  整改负责人: '仅查看授权企业内本人负责的隐患及关联材料，提交整改证明。',
};

export default function Settings() {
  const { data, actor, setActor, busy, persistent, notify, reset, restore } = useWorkbench();
  const [operation, setOperation] = useState('');
  const [pending, setPending] = useState<PendingBackup>();
  const [confirmReset, setConfirmReset] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const currentActor = useRef(actor);
  currentActor.current = actor;
  const tasks = useMemo(() => visibleTasks(data, actor), [data, actor]);
  const findings = useMemo(() => visibleFindings(data, actor), [data, actor]);
  const evidence = useMemo(() => visibleEvidence(data, actor), [data, actor]);
  const manager = canManage(actor);
  const locked = busy || !!operation;
  const industries = [...new Set(data.enterprises.map(e => e.industry))];
  useEffect(() => { setPending(undefined); setConfirmReset(false); setAcknowledged(false); setError(''); }, [actor.id]);

  const backup = async () => {
    if (!manager || locked) return;
    const actorId = actor.id;
    setOperation('export'); setError('');
    try {
      const content = await exportBackup(data);
      if (currentActor.current.id !== actorId || !canManage(currentActor.current)) return;
      download(`京能安全查评备份-${new Date().toISOString().slice(0, 10)}.json`, content, 'application/json;charset=utf-8');
      notify('完整业务数据与上传附件已导出');
    } catch {
      setError('备份导出失败，可能有上传附件不可读取。请检查本地存储后重试。');
      notify('备份未导出，请检查附件可用性。', true);
    } finally { setOperation(''); }
  };
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !manager || locked) return;
    if (!/\.json$/i.test(file.name)) { setError('请选择系统导出的 JSON 备份文件。'); return; }
    if (file.size === 0 || file.size > 200 * 1024 * 1024) { setError('备份文件不能为空，且需小于或等于 200 MB。'); return; }
    const actorId = actor.id;
    setOperation('parse'); setError('');
    try {
      const parsed = parseBackup(await file.text());
      if (currentActor.current.id !== actorId || !canManage(currentActor.current)) return;
      setPending({ ...parsed, fileName: file.name }); setAcknowledged(false);
    } catch {
      setError('备份校验失败：文件格式、业务引用或附件不完整。请使用本系统导出的完整备份。');
      notify('备份未通过校验，现有数据未修改。', true);
    } finally { setOperation(''); }
  };
  const restoreBackup = async () => {
    if (!pending || !acknowledged || !manager || locked) return;
    setOperation('restore');
    try {
      if (await restore(pending.data, pending.assets)) { setPending(undefined); setAcknowledged(false); setError(''); }
    } finally { setOperation(''); }
  };
  const resetData = async () => {
    if (!confirmReset || !acknowledged || !manager || locked) return;
    setOperation('reset');
    try {
      if (await reset()) { setConfirmReset(false); setAcknowledged(false); setError(''); }
    } finally { setOperation(''); }
  };
  const closeConfirmation = () => { if (!locked) { setPending(undefined); setConfirmReset(false); setAcknowledged(false); } };

  return <>
    <div className="management-page settings-page">
      <PageHeader eyebrow="演示配置 / 接口交接" title="系统设置" description="切换业务角色，了解企业与细则范围，管理本地演示数据及接口交接。" />
      <div className="stats-grid">
        <Stat label="企业目录" value={data.enterprises.length} detail={`${industries.length} 类能源业态 · 目录与业务权限分离`} icon={<Building2 />} />
        <Stat label="当前可见任务" value={tasks.length} detail={`本人可见隐患 ${findings.length} 项`} icon={<SlidersHorizontal />} />
        <Stat label="当前可见证据" value={evidence.length} detail="仅统计权限范围内的材料" icon={<Database />} />
        <Stat label="数据保存模式" value={persistent ? '本地持久' : '临时会话'} detail={persistent ? '业务数据与附件保存在本地浏览器' : '请由管理人员及时导出完整备份'} icon={<HardDrive />} tone={persistent ? '' : 'danger'} />
      </div>
      <div className="mg-settings-layout">
        <Panel title="演示身份与权限" subtitle="角色切换用于演示，不代表真实登录与服务端授权">
          <div className="mg-actor-summary"><span className="avatar">{actor.name.slice(0, 1)}</span><div><h3>{actor.name}</h3><p className="muted">{actor.title}</p></div><Badge tone="primary">{actor.role}</Badge></div>
          <Field label="当前演示人员"><select value={actor.id} disabled={locked} onChange={e => setActor(e.target.value)}>{roles.map(role => <optgroup key={role} label={role}>{data.users.filter(u => u.role === role).map(u => <option key={u.id} value={u.id}>{u.name} · {u.title}</option>)}</optgroup>)}</select></Field>
          <p className="callout">{roleDescriptions[actor.role]}</p>
          <div className="mg-role-explanations">{roles.map(role => <div key={role} className={actor.role === role ? 'active' : ''}><ShieldCheck size={17} /><div><b>{role}</b><p>{roleDescriptions[role]}</p></div></div>)}</div>
          <p className="muted">执行人与复核人必须独立；整改只由该隐患责任人提交，验收只由任务指定复核专家完成。</p>
        </Panel>
        <Panel title="本地备份与恢复" subtitle="完整备份包含业务记录、历史报告快照与已上传附件" action={<Badge tone={persistent ? 'success' : 'warning'}>{persistent ? '本地存储可用' : '临时存储模式'}</Badge>}>
          <div className="mg-storage-note"><Database size={28} /><div><h3>数据留在当前浏览器</h3><p>备份导出与导入均在本地处理，不向外部服务上传。清除浏览器数据会影响本地记录与附件。</p></div></div>
          <div className="mg-backup-actions">
            <div><div><b>导出完整备份</b><p>导出当前全部企业数据和可读取的原始附件。</p></div><Button disabled={!manager || locked} busy={operation === 'export'} onClick={() => void backup()}><Download size={15} />导出 JSON</Button></div>
            <div><div><b>导入备份</b><p>先校验格式与引用，再确认替换；JSON 文件不超过 200 MB。</p></div><Button disabled={!manager || locked} busy={operation === 'parse'} onClick={() => fileInput.current?.click()}><Upload size={15} />选择备份</Button></div>
            <div><div><b>重置演示数据</b><p>恢复内置示例，移除当前新增的业务记录与上传附件。</p></div><Button variant="danger" disabled={!manager || locked} onClick={() => { setConfirmReset(true); setAcknowledged(false); setError(''); }}><RotateCcw size={15} />重置演示</Button></div>
          </div>
          <input className="mg-file-input" ref={fileInput} type="file" accept=".json,application/json" aria-label="选择完整备份文件" disabled={!manager || locked} onChange={event => void importFile(event)} />
          {!manager && <p className="callout warning">完整备份、替换与重置仅向管理人员开放，避免导出超出当前角色权限的企业数据。可通过演示身份选择器切换管理人员。</p>}
          {!persistent && <p className="callout warning">当前为临时会话。刷新或关闭后可能丢失修改；恢复成功也不代表已持久保存，请及时保留备份。</p>}
          {error && <p className="callout danger" role="alert">{error}</p>}
        </Panel>
      </div>
      <Panel title="企业与查评范围" subtitle="示范企业目录；无权限企业仅展示目录信息，不展示其任务、隐患或证据">
        <div className="mg-enterprise-directory">{data.enterprises.map(e => {
          const accessible = actor.enterpriseIds.includes(e.id);
          return <article className={`mg-enterprise-card ${accessible ? '' : 'restricted'}`} key={e.id}><div className="mg-section-title"><div className="mg-enterprise-name"><Building2 size={18} /><h3>{e.shortName}</h3></div><Badge tone="primary">{e.industry}</Badge></div><p>{e.name}</p><span className="muted">{e.region} · {e.equipment.join(' / ')}</span><div className="mg-enterprise-scope">{accessible ? <><CheckCircle2 size={14} /><span>授权范围 · 可见任务 {tasks.filter(t => t.enterpriseId === e.id).length} · 隐患 {findings.filter(f => f.enterpriseId === e.id).length}</span></> : <><ShieldCheck size={14} /><span>仅目录信息 · 无业务权限</span></>}</div></article>;
        })}</div>
      </Panel>
      <div className="mg-settings-layout">
        <Panel title="细则与判断规则" subtitle="全部标准和条款均为自编演示材料，不作为正式法规依据">
          <div className="mg-rule-summary"><div><strong className="numeric">{data.documents.length}</strong><span>来源文档</span></div><div><strong className="numeric">{data.rules.length}</strong><span>结构化条目</span></div><div><strong className="numeric">{data.rules.filter(r => r.status === '已发布').length}</strong><span>已发布版本</span></div></div>
          <div className="trace-chain"><span>来源文档与原文</span><i>→</i><span>责任 / 动作 / 频次 / 条件 / 证明</span><i>→</i><span>双人校对</span><i>→</i><span>独立专家发布</span></div>
          <div className="mg-policy-list"><p><b>任务冻结：</b>任务创建时采用发布细则的版本快照，后续细则更新不覆盖已有任务。</p><p><b>人工判定：</b>辅助建议来自实际条款与证据，必须由执行专家核验并由独立专家复核。</p><p><b>计分口径：</b>仅确认后的不符合项计入正式扣分；已确认的不适用项不计入适用满分，未确认项明确标为暂计分。</p><p><b>重大风险：</b>疑似重大隐患需要专家填写核验依据，不以辅助建议自动作出正式结论。</p><p><b>成果冻结：</b>最终报告要求查评完成与追溯完整，隐患闭环另行记录；报告版本不随当前数据变化。</p></div>
        </Panel>
        <Panel title="接口交接摘要" subtitle="当前为本地原型，正式接入时替换服务层并保留业务校验">
          <div className="mg-handoff-list">
            <div><span className="code">dispatch(command) → boolean</span><p>统一业务写入入口，覆盖任务、证据、判定、整改与报告生成。失败时保留填写内容并反馈校验错误。</p></div>
            <div><span className="code">generateReport(taskId, kind)</span><p>生成独立版本，冻结任务、细则、判定、证据元数据、隐患与审计记录。</p></div>
            <div><span className="code">exportBackup / parseBackup</span><p>完整数据与附件打包，恢复前校验版本、实体引用和附件，再由管理人员确认替换。</p></div>
            <div><span className="code">restore(state, assets) → boolean</span><p>替换成功后刷新共享工作区；失败则保留原数据。报告、筛选与角色视角均使用同一状态源。</p></div>
          </div>
          <p className="callout">正式对接需实现真实认证、服务端企业与岗位授权、独立复核校验、文件存储、并发控制及不可篡改审计。前端演示身份选择器不是安全边界。</p>
        </Panel>
      </div>
    </div>
    {pending && manager && <Modal title="确认恢复完整备份" onClose={closeConfirmation} footer={<><Button disabled={locked} onClick={closeConfirmation}>取消</Button><Button variant="danger" disabled={locked || !acknowledged} busy={operation === 'restore'} onClick={() => void restoreBackup()}>确认替换数据</Button></>}>
      <p className="callout warning">恢复将替换当前工作区的全部企业数据与上传附件，不是追加导入。建议先导出当前备份；取消不会修改现有数据。</p>
      <dl className="detail-grid"><div><dt>备份文件</dt><dd>{pending.fileName}</dd></div><div><dt>数据初始化时间</dt><dd>{formatDate(pending.data.initializedAt)}</dd></div><div><dt>企业 / 任务</dt><dd>{pending.data.enterprises.length} / {pending.data.tasks.length}</dd></div><div><dt>隐患 / 报告版本</dt><dd>{pending.data.findings.length} / {pending.data.reports.length}</dd></div><div><dt>证据记录 / 原始附件</dt><dd>{pending.data.evidence.length} / {pending.assets.length}</dd></div><div><dt>附件总大小</dt><dd>{(pending.assets.reduce((sum, asset) => sum + asset.blob.size, 0) / 1024 / 1024).toFixed(2)} MB</dd></div></dl>
      <label className="mg-confirm-check"><input type="checkbox" checked={acknowledged} disabled={locked} onChange={e => setAcknowledged(e.target.checked)} /><span>我已了解当前数据会被替换，并已确认备份内容与保留需求。</span></label>
    </Modal>}
    {confirmReset && manager && <Modal title="确认重置演示工作区" onClose={closeConfirmation} footer={<><Button disabled={locked} onClick={closeConfirmation}>取消</Button><Button variant="danger" disabled={locked || !acknowledged} busy={operation === 'reset'} onClick={() => void resetData()}>确认重置</Button></>}>
      <p className="callout danger">当前新增任务、判定、整改、报告版本与上传附件将被内置示例替换。此操作不能通过页面撤销，恢复需要已有完整备份。</p><p className="muted">仅重置演示数据，不连接或修改任何生产系统。</p>
      <label className="mg-confirm-check"><input type="checkbox" checked={acknowledged} disabled={locked} onChange={e => setAcknowledged(e.target.checked)} /><span>我已了解重置影响，并确认无需保留当前修改或已完成备份。</span></label>
    </Modal>}
  </>;
}
