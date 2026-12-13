import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle, ArrowUpRight, BookOpen, CheckCircle2, ChevronRight, ClipboardCheck,
  Download, FileSpreadsheet, FileText, GitBranch, History, Layers, Link2, Lock,
  Network, PenLine, Plus, Search, ShieldCheck, Upload, Users, X,
} from 'lucide-react';
import {
  Badge, Button, Empty, Field, Modal, PageHeader, Panel, Progress, Stat, Table, Tabs, formatDate,
} from '../components/ui';
import { useWorkbench } from '../state/WorkbenchProvider';
import { userName, visibleEvidence, visibleFindings, visibleTasks } from '../state/selectors';
import { industries, specialties, type DataState, type Rule, type RuleElement, type StandardDocument } from '../domain/types';
import { newId } from '../domain/workflow';
import { download, exportCsv } from '../lib/exporters';
import '../styles/knowledge.css';

const elementLabels: Record<keyof RuleElement, string> = {
  responsibility: '责任主体', action: '执行动作', frequency: '执行频次',
  applicability: '适用条件', proof: '证明要求',
};
const elementKeys = Object.keys(elementLabels) as (keyof RuleElement)[];
const risks: Rule['risk'][] = ['低', '一般', '较大', '重大'];
const ruleStatuses: Rule['status'][] = ['草稿', '待第二人校对', '待专家发布', '已发布'];
const stages: Rule['reviews'][number]['stage'][] = ['第一人校对', '第二人校对', '专家发布'];
const importColumns = [
  'code', 'documentId', 'clauseNumber', 'title', 'original', 'chapter',
  'responsibility', 'action', 'frequency', 'applicability', 'proof',
  'industry', 'specialty', 'equipment', 'criterion', 'method',
  'evidenceRequirements', 'templateName', 'templateFields', 'templateCollection',
  'maxScore', 'deductionRule', 'risk', 'version', 'parentId',
] as const;
type ImportColumn = typeof importColumns[number];
type ImportRecord = Record<string, unknown>;
type Tab = 'library' | 'units' | 'templates' | 'graph' | 'review';
type EditorState = { source?: Rule; original?: string; documentId?: string };

function rootId(rule: Rule, rules: Rule[]): string {
  let current = rule;
  const seen = new Set([current.id]);
  while (current.parentId) {
    const parent = rules.find(r => r.id === current.parentId);
    if (!parent || seen.has(parent.id)) break;
    seen.add(parent.id);
    current = parent;
  }
  return current.id;
}

function depth(rule: Rule, rules: Rule[]): number {
  let current = rule;
  const seen = new Set([current.id]);
  let count = 0;
  while (current.parentId) {
    const parent = rules.find(r => r.id === current.parentId);
    if (!parent || seen.has(parent.id)) break;
    seen.add(parent.id);
    current = parent;
    count += 1;
  }
  return count;
}

function newestRules(candidates: Rule[], all: Rule[]): Rule[] {
  const groups = new Map<string, Rule[]>();
  for (const rule of candidates) {
    const root = rootId(rule, all);
    groups.set(root, [...(groups.get(root) ?? []), rule]);
  }
  return [...groups.values()].map(family => {
    const ancestors = new Set<string>();
    for (const rule of family) {
      let current = rule;
      const seen = new Set([current.id]);
      while (current.parentId) {
        const parent = all.find(r => r.id === current.parentId);
        if (!parent || seen.has(parent.id)) break;
        ancestors.add(parent.id); seen.add(parent.id); current = parent;
      }
    }
    const leaves = family.filter(rule => !ancestors.has(rule.id));
    return (leaves.length ? leaves : family).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt) || depth(b, all) - depth(a, all))[0];
  });
}

function nextVersion(rule: Rule, rules: Rule[]): string {
  const family = rules.filter(r => rootId(r, rules) === rootId(rule, rules));
  const parts = (/^\d+(\.\d+)*$/.test(rule.version) ? rule.version : `${rule.version}.0`).split('.');
  const prefix = parts.slice(0, -1).join('.');
  let sequence = BigInt(parts.at(-1)!);
  for (const version of family) {
    const segments = version.version.split('.');
    const last = segments.at(-1)!;
    if (segments.slice(0, -1).join('.') === prefix && /^\d+$/.test(last) && BigInt(last) > sequence) sequence = BigInt(last);
  }
  return [...parts.slice(0, -1), String(sequence + 1n)].join('.');
}

function blankRule(documentId = ''): Rule {
  return {
    id: '', code: '', documentId, clauseId: '', clauseNumber: '', title: '', original: '',
    chapter: '', elements: { responsibility: '', action: '', frequency: '', applicability: '', proof: '' },
    industry: '燃煤', specialty: specialties[0], equipment: '全厂', criterion: '', method: '',
    evidenceRequirements: [], template: { name: '', fields: [], collection: '' },
    maxScore: 5, deductionRule: '', risk: '一般', version: '1.0', status: '草稿',
    reviews: [], updatedAt: '',
  };
}

function validateRule(rule: Rule, data: DataState): string[] {
  const errors: string[] = [];
  const required: [string, string][] = [
    ['细则编号', rule.code], ['条款号', rule.clauseNumber], ['标题', rule.title],
    ['条款原文', rule.original], ['所属章节', rule.chapter], ['设备范围', rule.equipment],
    ['判定标准', rule.criterion], ['检查方法', rule.method], ['扣分规则', rule.deductionRule],
    ['版本号', rule.version], ['模板名称', rule.template.name], ['采集说明', rule.template.collection],
  ];
  required.forEach(([label, value]) => { if (!value.trim()) errors.push(`${label}不能为空`); });
  elementKeys.forEach(key => { if (!rule.elements[key].trim()) errors.push(`${elementLabels[key]}不能为空`); });
  if (!data.documents.some(d => d.id === rule.documentId)) errors.push('来源文档引用不存在');
  if (!industries.includes(rule.industry)) errors.push('行业须为燃煤、燃气、风电或光伏');
  if (!specialties.includes(rule.specialty)) errors.push('专业不在共享专业目录内');
  if (!risks.includes(rule.risk)) errors.push('风险等级无效');
  if (!Number.isFinite(rule.maxScore) || rule.maxScore <= 0) errors.push('满分须为大于 0 的有限数值');
  if (!rule.evidenceRequirements.length || rule.evidenceRequirements.some(s => !s.trim())) errors.push('至少填写一项有效证据要求');
  if (!rule.template.fields.length || rule.template.fields.some(s => !s.trim())) errors.push('至少填写一项有效模板字段');
  if (new Set(rule.template.fields).size !== rule.template.fields.length) errors.push('模板字段不能重复');
  if (rule.template.fields.some(s => ['ruleId', 'documentId', 'clauseId', 'ruleVersion'].includes(s))) errors.push('模板字段不能与系统引用列 ruleId、documentId、clauseId、ruleVersion 重名');
  if (rule.parentId) {
    const parent = data.rules.find(r => r.id === rule.parentId);
    if (!parent) errors.push('parentId 原版本引用不存在');
    else {
      if (rule.code !== parent.code) errors.push('新版本须保留原细则编号');
      if (rule.documentId !== parent.documentId) errors.push('新版本须保留来源文档引用');
      if (data.rules.some(r => rootId(r, data.rules) === rootId(parent, data.rules) && r.version === rule.version)) {
        errors.push('该细则已有相同版本号，请使用新的版本号');
      }
    }
  } else if (data.rules.some(r => r.code === rule.code)) errors.push('细则编号已存在；更新请填写 parentId 创建新版本');
  return errors;
}

function flattenRule(rule: Rule): Record<ImportColumn, unknown> {
  return {
    code: rule.code, documentId: rule.documentId, clauseNumber: rule.clauseNumber,
    title: rule.title, original: rule.original, chapter: rule.chapter, ...rule.elements,
    industry: rule.industry, specialty: rule.specialty, equipment: rule.equipment,
    criterion: rule.criterion, method: rule.method, evidenceRequirements: rule.evidenceRequirements,
    templateName: rule.template.name, templateFields: rule.template.fields,
    templateCollection: rule.template.collection, maxScore: rule.maxScore,
    deductionRule: rule.deductionRule, risk: rule.risk, version: rule.version, parentId: rule.parentId ?? '',
  };
}

function sampleRecord(documentId: string): Rule {
  return {
    ...blankRule(documentId), code: `CUSTOM-${Date.now()}`, clauseNumber: '1.1',
    title: '岗位责任核验（自编导入示例）', chapter: '安全责任',
    original: '本条为自编结构示例：安全管理负责人每年核验岗位责任清单，保存签署记录；岗位调整后重新核验。',
    elements: {
      responsibility: '安全管理负责人', action: '核验岗位责任清单并组织签署',
      frequency: '每年及岗位调整后', applicability: '燃煤企业相关岗位',
      proof: '岗位责任清单、签署记录',
    },
    criterion: '岗位责任清单与实际在岗人员一致，签署记录完整。',
    method: '抽取三个岗位，核对清单、签署日期与人员信息。',
    evidenceRequirements: ['岗位责任清单', '签署记录'],
    template: { name: '岗位责任核验记录', fields: ['岗位', '责任人', '签署日期', '核验结论'], collection: '人工核验并记录检查人、检查时间。' },
    deductionRule: '缺少一个岗位签署记录扣 1 分，本项累计扣分不超过 5 分。',
  };
}

// State-machine parsing preserves quoted commas, escaped quotes and embedded CR/LF.
function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [], value = '', quoted = false, closed = false;
  const pushRow = () => {
    row.push(value);
    if (row.some(cell => cell.trim())) rows.push(row);
    row = []; value = ''; closed = false;
  };
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') { value += '"'; i += 1; }
        else { quoted = false; closed = true; }
      } else value += char;
    } else if (char === ',') {
      row.push(value); value = ''; closed = false;
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      pushRow();
    } else if (char === '"') {
      if (value.length || closed) throw new Error('CSV 引号必须位于字段起始位置；字段内双引号请写为 ""。');
      quoted = true;
    } else {
      if (closed) throw new Error('CSV 闭合引号后只能接逗号或换行。');
      value += char;
    }
  }
  if (quoted) throw new Error('CSV 有未闭合的双引号。');
  if (row.length || value.length || closed) pushRow();
  return rows;
}

function isRecord(value: unknown): value is ImportRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseImport(text: string, csv: boolean): unknown[] {
  if (!csv) {
    const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (Array.isArray(parsed)) return parsed;
    if (isRecord(parsed) && Array.isArray(parsed.rules)) {
      if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== 1) throw new Error('仅支持 schemaVersion: 1 的结构化细则文件。');
      const unknown = Object.keys(parsed).filter(key => !['schemaVersion', 'rules'].includes(key));
      if (unknown.length) throw new Error(`JSON 顶层包含未知字段：${unknown.join('、')}`);
      return parsed.rules;
    }
    throw new Error('JSON 顶层应为细则数组，或包含 rules 数组的对象。');
  }
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('CSV 须包含列名和至少一条记录。');
  const headers = rows[0].map(h => h.trim());
  if (new Set(headers).size !== headers.length) throw new Error('CSV 列名不能重复。');
  const missing = importColumns.filter(c => c !== 'parentId' && !headers.includes(c));
  const extra = headers.filter(h => !(importColumns as readonly string[]).includes(h));
  if (missing.length || extra.length) throw new Error([
    missing.length ? `缺少列：${missing.join('、')}` : '',
    extra.length ? `未知列：${extra.join('、')}` : '',
  ].filter(Boolean).join('；'));
  return rows.slice(1).map((cells, index) => {
    if (cells.length !== headers.length) throw new Error(`第 ${index + 1} 条记录列数不符，应为 ${headers.length} 列。`);
    return Object.fromEntries(headers.map((header, i) => [header, cells[i]]));
  });
}

function normalizeRecord(input: unknown, index: number, data: DataState): { rule: Rule; errors: string[] } {
  const rule = { ...blankRule(), id: `import-${index}` };
  const errors: string[] = [];
  if (!isRecord(input)) return { rule, errors: ['记录须为 JSON 对象'] };
  const allowed = new Set<string>([...importColumns, 'elements', 'template', 'id', 'clauseId', 'status', 'reviews', 'updatedAt']);
  Object.keys(input).forEach(key => { if (!allowed.has(key)) errors.push(`未知字段 ${key}`); });
  if (input.elements !== undefined && !isRecord(input.elements)) errors.push('elements 须为对象');
  if (input.template !== undefined && !isRecord(input.template)) errors.push('template 须为对象');
  const elements = isRecord(input.elements) ? input.elements : {};
  const template = isRecord(input.template) ? input.template : {};
  Object.keys(elements).forEach(key => { if (!elementKeys.includes(key as keyof RuleElement)) errors.push(`未知要素 ${key}`); });
  Object.keys(template).forEach(key => { if (!['name', 'fields', 'collection'].includes(key)) errors.push(`未知模板字段 ${key}`); });
  const readText = (key: string, value = input[key]): string => {
    if (typeof value !== 'string') { errors.push(`${key} 须为文本且必须提供`); return ''; }
    return value.trim();
  };
  const readArray = (key: string, value: unknown): string[] => {
    let parsed = value;
    if (typeof value === 'string') {
      try { parsed = JSON.parse(value); } catch { errors.push(`${key} 须为 JSON 字符串数组，例如 ["台账","照片"]`); return []; }
    }
    if (!Array.isArray(parsed) || !parsed.every(s => typeof s === 'string' && s.trim())) {
      errors.push(`${key} 须为非空文本组成的数组`); return [];
    }
    return parsed.map(s => (s as string).trim());
  };
  rule.code = readText('code'); rule.documentId = readText('documentId');
  rule.clauseNumber = readText('clauseNumber'); rule.title = readText('title');
  rule.original = readText('original'); rule.chapter = readText('chapter');
  elementKeys.forEach(key => { rule.elements[key] = readText(key, input[key] ?? elements[key]); });
  rule.industry = readText('industry') as Rule['industry'];
  rule.specialty = readText('specialty'); rule.equipment = readText('equipment');
  rule.criterion = readText('criterion'); rule.method = readText('method');
  rule.evidenceRequirements = readArray('evidenceRequirements', input.evidenceRequirements);
  rule.template = {
    name: readText('templateName', input.templateName ?? template.name),
    fields: readArray('templateFields', input.templateFields ?? template.fields),
    collection: readText('templateCollection', input.templateCollection ?? template.collection),
  };
  const score = input.maxScore;
  rule.maxScore = typeof score === 'number' ? score :
    typeof score === 'string' && /^\d+(\.\d+)?$/.test(score.trim()) ? Number(score) : NaN;
  rule.deductionRule = readText('deductionRule'); rule.risk = readText('risk') as Rule['risk'];
  rule.version = readText('version');
  if (input.parentId !== undefined && input.parentId !== '') rule.parentId = readText('parentId');
  errors.push(...validateRule(rule, data));
  return { rule, errors };
}

function evidenceTemplate(rule: Rule) {
  const headers = ['ruleId', 'documentId', 'clauseId', 'ruleVersion', ...rule.template.fields];
  exportCsv(`${rule.code}-V${rule.version}-证据模板.csv`, headers,
    [[rule.id, rule.documentId, rule.clauseId, rule.version, ...rule.template.fields.map(() => '')]]);
}

export default function Knowledge() {
  const { data, actor, busy, persistent } = useWorkbench();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>('library');
  const [search, setSearch] = useState('');
  const [industry, setIndustry] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [status, setStatus] = useState('');
  const [allVersions, setAllVersions] = useState(false);
  const [editor, setEditor] = useState<EditorState>();
  const [importOpen, setImportOpen] = useState(false);
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [documentId, setDocumentId] = useState<string>();
  const [graphId, setGraphId] = useState('');
  const [detailSection, setDetailSection] = useState('trace');
  const [responsibility, setResponsibility] = useState<Rule>();
  const [drafting, setDrafting] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [draftDocument, setDraftDocument] = useState('');
  const canAuthor = actor.role === '查评专家' || actor.role === '管理人员';
  const latest = useMemo(() => newestRules(data.rules, data.rules), [data.rules]);
  const published = useMemo(() => newestRules(data.rules.filter(r => r.status === '已发布'), data.rules), [data.rules]);
  const pending = latest.filter(r => r.status !== '已发布');
  const selectedId = params.get('id');
  const selectedRule = data.rules.find(r => r.id === selectedId);
  const needle = search.trim().toLocaleLowerCase();
  const matches = (rule: Rule) =>
    (!industry || rule.industry === industry) && (!specialty || rule.specialty === specialty) &&
    (!status || (status === '待审核' ? rule.status !== '已发布' : rule.status === status)) && (!needle || [
      rule.code, rule.title, rule.original, rule.clauseNumber, rule.elements.responsibility,
      data.documents.find(d => d.id === rule.documentId)?.name ?? '',
    ].join(' ').toLocaleLowerCase().includes(needle));
  const filtered = (allVersions && tab === 'units' ? data.rules : status === '已发布' ? published : latest).filter(matches);
  const filteredDocuments = data.documents.filter(doc => {
    const related = latest.filter(r => r.documentId === doc.id);
    return (!industry || related.some(r => r.industry === industry)) &&
      (!specialty || related.some(r => r.specialty === specialty)) &&
      (!status || doc.status === status || related.some(r => r.status === status)) &&
      (!needle || `${doc.code} ${doc.name} ${doc.description}`.toLocaleLowerCase().includes(needle) ||
        related.some(r => `${r.code} ${r.title} ${r.original}`.toLocaleLowerCase().includes(needle)));
  });
  const graphRule = filtered.find(r => r.id === graphId) ?? filtered[0];
  const openRule = (id: string, section = 'trace') => {
    setDetailSection(section);
    const next = new URLSearchParams(params);
    next.set('id', id); setParams(next);
  };
  const closeRule = () => {
    const next = new URLSearchParams(params);
    next.delete('id'); setParams(next, { replace: true });
  };
  const changeTab = (value: string) => { setTab(value as Tab); setStatus(''); };
  const clearFilters = () => { setSearch(''); setIndustry(''); setSpecialty(''); setStatus(''); };
  const exportRules = () => download('京能-结构化细则.json',
    JSON.stringify({ schemaVersion: 1, rules: filtered.map(flattenRule) }, null, 2), 'application/json;charset=utf-8');
  const coverage = latest.length ? Math.round(published.length / latest.length * 100) : 0;

  return <div className="knowledge-page">
    <PageHeader eyebrow="STANDARD INTELLIGENCE / 细则知识"
      title="让每一次查评，都有据可依"
      description="来源可核验 · 要素可执行 · 版本可追溯。自编演示知识不替代正式法规与企业标准。"
      actions={<>
        <Button onClick={exportRules} disabled={!filtered.length}><Download size={15}/>导出细则</Button>
        <Button onClick={() => setImportOpen(true)} disabled={!canAuthor || busy} title={!canAuthor ? '当前角色仅可查阅知识' : undefined}><Upload size={15}/>结构化导入</Button>
        <Button variant="primary" onClick={() => setEditor({})} disabled={!canAuthor || busy}><Plus size={16}/>新建查评单元</Button>
      </>}/>

    <div className="knowledge-stats">
      <Stat label="来源文档" value={data.documents.length} icon={<BookOpen/>}
        detail={`${data.documents.filter(d => d.status === '待整理').length} 份待人工整理`}
        onClick={() => changeTab('library')}/>
      <Stat label="查评单元" value={latest.length} icon={<ClipboardCheck/>}
        detail={`${data.rules.length} 个版本 · 历史完整保留`} onClick={() => changeTab('units')}/>
      <Stat label="已发布细则" value={published.length} icon={<ShieldCheck/>}
        detail="按细则根记录统计已发布版本" onClick={() => { changeTab('units'); setStatus('已发布'); setAllVersions(false); }}/>
      <Stat label="待校对 / 发布" value={pending.length} icon={<Users/>}
        detail={`${pending.filter(r => r.status === '待专家发布').length} 项等待第三位专家发布`}
        onClick={() => { changeTab('review'); setStatus('待审核'); }}/>
    </div>

    <div className="knowledge-workspace">
      <div className="knowledge-workspace-top">
        <div><span className="knowledge-live"/>统一知识工作区 <small>文档、条款与业务结果在同一条证据链上</small></div>
        <Badge tone="primary">{canAuthor ? `${actor.name} · 可整理` : `${actor.name} · 只读`}</Badge>
      </div>
      <Tabs value={tab} onChange={changeTab} items={[
        { value: 'library', label: '文档库', count: data.documents.length },
        { value: 'units', label: '查评单元', count: latest.length },
        { value: 'templates', label: '证据模板', count: latest.filter(r => r.template.fields.length > 0).length },
        { value: 'graph', label: '知识图谱' },
        { value: 'review', label: '版本与审核', count: pending.length },
      ]}/>
      <div className="knowledge-filters">
        <div className="knowledge-search"><Search size={16}/><input aria-label="搜索知识"
          placeholder="搜索文档、条款、细则编号或责任主体" value={search} onChange={e => setSearch(e.target.value)}/>
          {search && <button aria-label="清空搜索" onClick={() => setSearch('')}><X size={14}/></button>}
        </div>
        <select aria-label="行业筛选" value={industry} onChange={e => setIndustry(e.target.value)}>
          <option value="">全部行业</option>{industries.map(s => <option key={s}>{s}</option>)}
        </select>
        <select aria-label="专业筛选" value={specialty} onChange={e => setSpecialty(e.target.value)}>
          <option value="">全部专业</option>{specialties.map(s => <option key={s}>{s}</option>)}
        </select>
        <select aria-label="状态筛选" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">全部状态</option>
          {tab === 'library' && <option>待整理</option>}
          {tab === 'review' && <option value="待审核">待审核（全部未发布）</option>}
          {ruleStatuses.map(s => <option key={s}>{s}</option>)}
        </select>
        <Button variant="ghost" onClick={clearFilters} disabled={!search && !industry && !specialty && !status}>重置</Button>
      </div>

      {tab === 'library' && <div className="knowledge-library-layout">
        <Panel title="来源文档目录" subtitle="文档元数据与结构化细则分开管理，原始条文始终保留"
          className="flush knowledge-document-table"
          action={<Button onClick={() => setIntakeOpen(true)} disabled={!canAuthor || busy}><Upload size={14}/>接收 PDF / Word</Button>}>
          <Table rows={filteredDocuments} columns={[
            { key: 'name', title: '文档名称 / 编号', render: doc => <div className="knowledge-document-name">
              <span className="knowledge-file-icon"><FileText size={21}/></span><div>
                <button className="knowledge-text-button" onClick={() => setDocumentId(doc.id)}>{doc.name}</button>
                <small>{doc.code || doc.id}</small>
              </div></div> },
            { key: 'version', title: '版本', render: doc => <span className="knowledge-version">V{doc.version}</span> },
            { key: 'rules', title: '查评单元', render: doc => <span className="numeric">{latest.filter(r => r.documentId === doc.id).length}</span> },
            { key: 'status', title: '状态', render: doc => <Badge>{doc.status}</Badge> },
            { key: 'source', title: '来源属性', render: doc => <Badge tone="primary">{doc.selfAuthored ? '自编演示' : '人工登记'}</Badge> },
            { key: 'detail', title: '操作', render: doc => <Button variant="ghost" onClick={() => setDocumentId(doc.id)}>查看<ArrowUpRight size={13}/></Button> },
          ]} empty="没有匹配的文档，待整理材料尚未标注行业或专业"/>
        </Panel>
        <div className="knowledge-guide">
          <Panel title="一条可执行的知识链" subtitle="从来源到现场，保留每一次转换">
            <ol className="knowledge-chain-guide">
              {[
                ['01', '来源文档', '登记文档编号、版本与来源属性'],
                ['02', '条款原文', '逐条保留原文和条款号，不替换引用'],
                ['03', '五类要素', '责任、动作、频次、条件、证明'],
                ['04', '查评与证据', '判定标准、方法、模板与扣分规则'],
              ].map(([number, title, text]) => <li key={number}><span>{number}</span><div><b>{title}</b><small>{text}</small></div></li>)}
            </ol>
            <div className="knowledge-coverage"><span>已发布知识覆盖</span><Progress value={coverage}/></div>
          </Panel>
          <div className="knowledge-manual-card"><PenLine size={20}/><h3>人工整理，明确边界</h3>
            <p>PDF / Word 仅登记元数据，不存储原件，不进行 OCR 或自动抽取。已有纯文本可手工拆分为条款。</p>
            <Button onClick={() => setDrafting(true)} disabled={!canAuthor || busy}>从纯文本开始<ChevronRight size={14}/></Button>
          </div>
        </div>
      </div>}

      {tab === 'units' && <Panel className="flush" title="结构化查评单元"
        subtitle="点击细则查看原文、五类要素、判定标准以及任务与隐患引用"
        action={<label className="knowledge-toggle"><input type="checkbox" checked={allVersions} onChange={e => setAllVersions(e.target.checked)}/>显示历史版本</label>}>
        <Table rows={filtered} columns={[
          { key: 'title', title: '查评单元 / 细则编号', width: '28%', render: rule => <div>
            <button className="knowledge-text-button" onClick={() => openRule(rule.id)}>{rule.title}</button>
            <small className="knowledge-subline">{rule.code} · 条款 {rule.clauseNumber}</small>
          </div> },
          { key: 'scope', title: '行业 / 专业', render: rule => <><Badge tone="primary">{rule.industry}</Badge><small className="knowledge-subline">{rule.specialty} · {rule.equipment}</small></> },
          { key: 'owner', title: '责任主体', render: rule => <button className="knowledge-owner" onClick={() => setResponsibility(rule)}>{rule.elements.responsibility}</button> },
          { key: 'score', title: '满分 / 风险', render: rule => <><b className="numeric">{rule.maxScore} 分</b><small className="knowledge-subline">{rule.risk}风险</small></> },
          { key: 'version', title: '版本 / 状态', render: rule => <><span className="knowledge-version">V{rule.version}</span> <Badge>{rule.status}</Badge>
            {!latest.some(r => r.id === rule.id) && <small className="knowledge-subline">历史版本 · 引用保留</small>}</> },
          { key: 'action', title: '操作', render: rule => <Button variant="ghost" onClick={() => openRule(rule.id)}>完整追溯<ArrowUpRight size={13}/></Button> },
        ]}/>
      </Panel>}

      {tab === 'templates' && <Panel title="证据采集模板" subtitle="模板字段来自对应细则；下载文件包含稳定引用和版本，不预填检查结论"
        action={<Badge tone="primary">{filtered.length} 项匹配</Badge>}>
        {filtered.length ? <div className="knowledge-template-grid">{filtered.map(rule => <article className="knowledge-template-card" key={rule.id}>
          <div className="knowledge-template-top"><span className="knowledge-file-icon"><FileSpreadsheet size={22}/></span><Badge>{rule.status}</Badge></div>
          <button className="knowledge-text-button" onClick={() => openRule(rule.id)}>{rule.template.name || rule.title}</button>
          <p className="knowledge-template-reference">{rule.code} · V{rule.version} · {rule.industry}</p>
          <div className="knowledge-template-fields">{rule.template.fields.slice(0, 4).map((field, i) => <span key={`${field}-${i}`}>{field}</span>)}
            {rule.template.fields.length > 4 && <span>另 {rule.template.fields.length - 4} 项</span>}</div>
          <p className="knowledge-template-description">{rule.template.collection || '未填写采集说明，请先整理细则。'}</p>
          <div className="knowledge-template-footer"><small>{rule.template.fields.length} 个采集字段</small>
            <Button onClick={() => evidenceTemplate(rule)} disabled={!rule.template.fields.length}><Download size={14}/>下载 CSV</Button></div>
        </article>)}</div> : <Empty title="没有匹配的证据模板" action={<Button onClick={clearFilters}>清除筛选</Button>}/>}
      </Panel>}

      {tab === 'graph' && <Panel title="知识与业务关系" subtitle="七个节点，一条真实引用链；仅展示当前人员可访问的业务记录"
        action={<select className="knowledge-graph-selector" aria-label="图谱查评单元" value={graphRule?.id ?? ''} onChange={e => setGraphId(e.target.value)}>
          {!filtered.length && <option value="">无匹配细则</option>}{filtered.map(rule => <option value={rule.id} key={rule.id}>{rule.code} · {rule.title}</option>)}
        </select>}>
        {graphRule ? <KnowledgeGraph rule={graphRule} onRule={openRule} onDocument={setDocumentId} onResponsibility={setResponsibility}/> :
          <Empty title="没有可展示的关系" description="调整筛选条件以选择一个查评单元。"/>}
      </Panel>}

      {tab === 'review' && <div className="knowledge-review-layout">
        <Panel className="flush" title="版本与审核台账" subtitle="草稿 → 第一人校对 → 第二人校对 → 第三位专家发布">
          <Table rows={filtered} columns={[
            { key: 'rule', title: '细则 / 版本', render: rule => <><button className="knowledge-text-button" onClick={() => openRule(rule.id)}>{rule.title}</button>
              <small className="knowledge-subline">{rule.code} · V{rule.version} · {data.rules.filter(r => rootId(r, data.rules) === rootId(rule, data.rules)).length} 个版本</small></> },
            { key: 'stage', title: '审核进度', render: rule => <><Badge>{rule.status}</Badge><small className="knowledge-subline">{rule.reviews.length} / 3 个专家节点</small></> },
            { key: 'updated', title: '最近更新', render: rule => <small>{formatDate(rule.updatedAt)}</small> },
            { key: 'action', title: '操作', render: rule => <Button variant="ghost" onClick={() => openRule(rule.id, rule.status === '已发布' ? 'versions' : 'review')}>{rule.status === '已发布' ? '版本历史' : '审核详情'}<ChevronRight size={14}/></Button> },
          ]}/>
        </Panel>
        <Panel title="发布纪律" subtitle="完整性与独立性同时满足">
          <div className="knowledge-review-principles">
            <div><Users size={19}/><b>两人独立校对</b><p>第一人与第二人不能是同一人员，意见与时间分别留痕。</p></div>
            <div><ShieldCheck size={19}/><b>第三位专家发布</b><p>发布人不得参与该版本的两次校对，管理员不能代替专家发布。</p></div>
            <div><History size={19}/><b>已发布版本不可覆盖</b><p>修订创建关联原版本的新草稿。已建任务继续引用创建时的规则快照。</p></div>
          </div>
          <div className="knowledge-permission"><Lock size={15}/><span>当前：{actor.name} · {actor.role}<small>{canAuthor ? '可新建草稿；校对与发布以专家身份及当前阶段为准。' : '可查阅与导出；不具备知识整理和发布权限。'}</small></span></div>
        </Panel>
      </div>}
    </div>
    <div className="knowledge-bottom-note"><ShieldCheck size={14}/><span>所有修改通过工作区指令保存并留痕；历史条款与任务快照不被覆盖。</span>
      <small>{persistent ? '本地持久化工作区' : '临时会话 · 请在设置中备份'}</small></div>

    {selectedId && !selectedRule && <Modal title="细则引用不存在" onClose={closeRule}>
      <Empty title="未找到该细则" description={`当前工作区不包含引用 ${selectedId}。请选择台账中的有效记录。`} action={<Button onClick={closeRule}>返回知识工作区</Button>}/>
    </Modal>}
    {selectedRule && !editor && <RuleDetail rule={selectedRule} initialSection={detailSection} onClose={closeRule} onRule={openRule}
      onEdit={source => setEditor({ source })} onDocument={id => { closeRule(); setDocumentId(id); }} onResponsibility={rule => { closeRule(); setResponsibility(rule); }}/>}
    {editor && <RuleEditor {...editor} onClose={() => setEditor(undefined)} onSaved={() => { setEditor(undefined); closeRule(); changeTab('review'); }}/>}
    {importOpen && <StructuredImport onClose={() => setImportOpen(false)}/>}
    {intakeOpen && <DocumentIntake onClose={() => setIntakeOpen(false)}/>}
    {documentId && <DocumentDetail id={documentId} onClose={() => setDocumentId(undefined)}
      onRule={id => { setDocumentId(undefined); openRule(id); }}
      onDraft={id => { setDocumentId(undefined); setEditor({ documentId: id }); }}/>}
    {responsibility && <Modal title="责任与执行要求" onClose={() => setResponsibility(undefined)}>
      <div className="knowledge-responsibility-heading"><Users size={24}/><div><small>责任主体</small><h3>{responsibility.elements.responsibility || '待填写'}</h3></div></div>
      <p className="muted">这是条款定义的岗位职责，不代表已指派某位工作区用户。</p>
      <dl className="knowledge-detail-list">{elementKeys.slice(1).map(key => <div key={key}><dt>{elementLabels[key]}</dt><dd>{responsibility.elements[key] || '待整理'}</dd></div>)}</dl>
      <Button onClick={() => { openRule(responsibility.id); setResponsibility(undefined); }}>查看对应细则<ArrowUpRight size={14}/></Button>
    </Modal>}
    {drafting && <Modal title="从纯文本人工整理" onClose={() => setDrafting(false)}
      footer={<><Button onClick={() => setDrafting(false)}>取消</Button><Button variant="primary" disabled={!draftText.trim() || !draftDocument}
        onClick={() => { setDrafting(false); setEditor({ original: draftText, documentId: draftDocument }); }}>进入结构化表单<ChevronRight size={14}/></Button></>}>
      <p className="callout">粘贴一条完整原文并选择已登记来源。后续五类要素、判定方法和证据要求由您手工填写，不生成虚构的抽取结果。</p>
      <div className="knowledge-form-stack"><Field label="来源文档" required><select value={draftDocument} onChange={e => setDraftDocument(e.target.value)}><option value="">请选择文档</option>{data.documents.map(d => <option key={d.id} value={d.id}>{d.code} · {d.name}</option>)}</select></Field>
        <Field label="条款原文" required><textarea rows={7} value={draftText} onChange={e => setDraftText(e.target.value)} placeholder="原样粘贴需要整理的条款内容"/></Field></div>
    </Modal>}
  </div>;
}

function RuleDetail({ rule, initialSection, onClose, onRule, onEdit, onDocument, onResponsibility }: {
  rule: Rule; initialSection: string; onClose: () => void; onRule: (id: string, section?: string) => void; onEdit: (rule: Rule) => void;
  onDocument: (id: string) => void; onResponsibility: (rule: Rule) => void;
}) {
  const { data, actor, busy } = useWorkbench();
  const doc = data.documents.find(d => d.id === rule.documentId);
  const family = data.rules.filter(r => rootId(r, data.rules) === rootId(rule, data.rules))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || depth(b, data.rules) - depth(a, data.rules));
  const tasks = visibleTasks(data, actor);
  const accessibleFindings = visibleFindings(data, actor);
  const checks = data.checks.filter(c => (c.checkItemId === rule.id || c.rule.id === rule.id) && tasks.some(t => t.id === c.taskId) &&
    (actor.role !== '整改负责人' || accessibleFindings.some(f => f.taskCheckId === c.id)));
  const findings = accessibleFindings.filter(f => checks.some(c => c.id === f.taskCheckId));
  const canAuthor = actor.role === '查评专家' || actor.role === '管理人员';
  const [section, setSection] = useState(initialSection);
  useEffect(() => setSection(initialSection), [rule.id, initialSection]);
  const latest = newestRules(family, data.rules)[0];
  const audit = data.audit.filter(a => a.entityId === rule.id);
  return <Modal title="查评单元 · 完整知识追溯" onClose={onClose} wide
    footer={<><Button onClick={onClose}>关闭</Button><Button onClick={() => evidenceTemplate(rule)} disabled={!rule.template.fields.length}><Download size={15}/>证据模板</Button>
      <Button variant="primary" onClick={() => onEdit(rule)} disabled={!canAuthor || busy}><GitBranch size={15}/>{rule.status === '已发布' ? '创建修订版本' : '另存修订草稿'}</Button></>}>
    <div className="knowledge-detail-heading"><div><div className="knowledge-detail-code">{rule.code} <span>V{rule.version}</span></div><h2>{rule.title}</h2>
      <p>{rule.industry} / {rule.specialty} / {rule.equipment}</p></div><Badge>{rule.status}</Badge></div>
    {latest?.id !== rule.id && <div className="callout warning">正在查看历史版本，业务引用仍有效。<Button variant="ghost" onClick={() => onRule(latest.id)}>查看最新版本 V{latest.version}<ArrowUpRight size={13}/></Button></div>}
    <Tabs value={section} onChange={setSection} items={[
      { value: 'trace', label: '原文与规则' }, { value: 'references', label: '业务引用', count: checks.length },
      { value: 'review', label: '审核记录', count: rule.reviews.length }, { value: 'versions', label: '版本历史', count: family.length },
    ]}/>
    {section === 'trace' && <>
      <div className="knowledge-trace-ribbon"><span><BookOpen size={14}/>来源文档</span><ChevronRight size={14}/><span>条款原文</span><ChevronRight size={14}/><span>五类要素</span><ChevronRight size={14}/><span>判定 / 证据 / 扣分</span></div>
      <div className="knowledge-source-strip"><FileText size={20}/><div><button className="knowledge-text-button" onClick={() => onDocument(rule.documentId)}>{doc?.name ?? '来源文档缺失'}</button>
        <small>{doc?.code ?? rule.documentId} · 来源版本 {doc?.version ?? '待核验'} · {doc?.selfAuthored ? '自编演示' : '人工登记'}</small></div>
        <Badge tone="primary">条款 {rule.clauseNumber}</Badge></div>
      <blockquote className="knowledge-original"><div><b>条款原文</b><small>{rule.chapter} · {rule.clauseId}</small></div><p>{rule.original}</p></blockquote>
      <h3 className="knowledge-section-title">五类可执行要素</h3>
      <div className="knowledge-elements">{elementKeys.map((key, index) => <div key={key}><span>0{index + 1}</span><div><h4>{elementLabels[key]}</h4>
        {key === 'responsibility' ? <button className="knowledge-owner" onClick={() => onResponsibility(rule)}>{rule.elements[key] || '待整理'}</button> : <p>{rule.elements[key] || '待整理'}</p>}</div></div>)}</div>
      <h3 className="knowledge-section-title">规则与核验路径</h3>
      <div className="knowledge-rule-grid"><section><h4><CheckCircle2 size={16}/>判定标准</h4><p>{rule.criterion || '待整理'}</p></section>
        <section><h4><Search size={16}/>检查方法</h4><p>{rule.method || '待整理'}</p></section>
        <section><h4><FileText size={16}/>证据要求</h4><ul>{rule.evidenceRequirements.map((s, i) => <li key={i}>{s}</li>)}</ul></section>
        <section className="knowledge-score-rule"><h4><ClipboardCheck size={16}/>扣分规则 <Badge tone="primary">满分 {rule.maxScore} 分</Badge></h4><p>{rule.deductionRule || '待整理'}</p><small>风险等级：{rule.risk} · 累计扣分不得超过本项满分</small></section></div>
      <div className="knowledge-permission"><Link2 size={15}/><span>稳定引用：<code>{rule.id}</code><small>条款引用：{rule.clauseId} · 来源引用：{rule.documentId}</small></span></div>
    </>}
    {section === 'references' && <>
      <div className="callout">只展示引用此确切版本的任务查评项。旧任务继续采用已保存快照；新版本不会改写既有判定。</div>
      {checks.length ? <div className="knowledge-reference-list">{checks.map(check => {
        const task = tasks.find(t => t.id === check.taskId)!;
        const judgment = data.judgments.find(j => j.taskCheckId === check.id);
        const evidence = visibleEvidence(data, actor).filter(e => e.taskCheckId === check.id);
        return <article key={check.id}><div><Link to={`/tasks/${encodeURIComponent(task.id)}/workbench?checkId=${encodeURIComponent(check.id)}`} onClick={onClose}>{task.name}<ArrowUpRight size={13}/></Link>
          <small>{task.code} · {check.id} · 快照 V{check.rule.version}</small></div><Badge>{check.status}</Badge>
          <p>{judgment ? `${judgment.outcome} · 扣 ${judgment.deduction} 分 · ${judgment.reason}` : '尚未形成判定'}</p>
          <div className="knowledge-ref-links">{evidence.map(e => <Link key={e.id} to={`/evidence?id=${encodeURIComponent(e.id)}`} onClick={onClose}><FileText size={13}/>{e.code}</Link>)}
            {findings.filter(f => f.taskCheckId === check.id).map(f => <Link key={f.id} to={`/findings?id=${encodeURIComponent(f.id)}`} onClick={onClose}>{f.code} · {f.status}<ArrowUpRight size={12}/></Link>)}</div>
        </article>;
      })}</div> : <Empty title="此版本暂无可访问的业务引用" description="规则发布后，新建任务可采用相应版本；其他版本引用请在版本历史中查看。"/>}
    </>}
    {section === 'review' && <ReviewFlow key={rule.id} rule={rule}/>}
    {section === 'versions' && <>
      <div className="callout"><History size={15}/> 每次修订创建新的 ruleId 与 clauseId，通过 parentId 关联原版本；历史记录只读保留。</div>
      <div className="knowledge-version-list">{family.map(version => <article key={version.id} className={version.id === rule.id ? 'selected' : ''}>
        <span className="knowledge-version-marker"><GitBranch size={17}/></span><div><button className="knowledge-text-button" onClick={() => onRule(version.id, 'versions')}>V{version.version} · {version.title}</button>
          <small>{formatDate(version.updatedAt)} · {version.parentId ? `来自 ${version.parentId}` : '初始根记录'}</small><code>{version.id}</code></div>
        <Badge>{version.status}</Badge>{version.id === rule.id && <Badge tone="primary">当前查看</Badge>}
      </article>)}</div>
      {audit.length > 0 && <><h3 className="knowledge-section-title">本版本修改留痕</h3><div className="timeline">{audit.map(event => <div key={event.id}><strong>{event.action}</strong>
        <small>{userName(data, event.actorId)} · {formatDate(event.at)}</small><details><summary>查看指令前后记录</summary><pre>{JSON.stringify({ before: event.before, after: event.after }, null, 2)}</pre></details></div>)}</div></>}
    </>}
  </Modal>;
}

function ReviewFlow({ rule }: { rule: Rule }) {
  const { data, actor, setActor, dispatch, busy } = useWorkbench();
  const [comment, setComment] = useState('');
  useEffect(() => setComment(''), [actor.id, rule.id]);
  const publishing = rule.status === '待专家发布';
  const completeErrors = validateRule({ ...rule, parentId: undefined }, { ...data, rules: data.rules.filter(r => r.code !== rule.code) });
  const independent = !rule.reviews.some(r => r.actorId === actor.id);
  const isExpert = actor.role === '查评专家';
  const eligible = isExpert && independent && rule.status !== '已发布' && completeErrors.length === 0 &&
    (!publishing || new Set(rule.reviews.map(r => r.actorId)).size === 2);
  const permission = !isExpert ? '当前身份不是查评专家，不能校对或发布。' :
    rule.status === '已发布' ? '此版本已发布，只读保留。修改请创建新版本。' :
    !independent ? '您已参与本版本校对，请切换到另一位独立专家。' :
    completeErrors.length ? '结构化字段不完整，请另存补全草稿后校对。' :
    publishing ? '您未参与前两次校对，可作为第三位专家发布。' : '您可完成当前阶段的独立校对。';
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!eligible || !comment.trim()) return;
    const ok = await dispatch({ type: publishing ? 'publishRule' : 'reviewRule', id: rule.id, comment: comment.trim() });
    if (ok) setComment('');
  };
  return <div className="knowledge-review-flow">
    <div className="knowledge-review-stages">{stages.map((stage, index) => {
      const review = rule.reviews.find(r => r.stage === stage);
      const active = !review && index === rule.reviews.length && rule.status !== '已发布';
      return <div key={stage} className={`${review ? 'done' : ''} ${active ? 'active' : ''}`}><span>{review ? <CheckCircle2 size={19}/> : `0${index + 1}`}</span>
        <b>{stage}</b><small>{review ? userName(data, review.actorId) : index === 2 ? '须由第三位专家执行' : '等待独立专家'}</small></div>;
    })}</div>
    <div className="knowledge-review-timeline">{rule.reviews.length ? rule.reviews.map((review, index) => <article key={`${review.stage}-${index}`}>
      <div className="knowledge-review-avatar">{userName(data, review.actorId).slice(0, 1)}</div><div><div><b>{userName(data, review.actorId)}</b><Badge tone="primary">{review.stage}</Badge><small>{formatDate(review.at)}</small></div><p>{review.comment}</p></div>
    </article>) : <p className="muted">尚无校对记录。完整字段经第一位专家校对后，进入第二人校对阶段。</p>}</div>
    <div className="knowledge-permission"><Lock size={16}/><span>{permission}<small>每次操作记录真实的工作区 actorId；切换视角不会代替任何审核动作。</small></span></div>
    {completeErrors.length > 0 && <div className="knowledge-validation" role="status"><b>待补全字段</b><ul>{completeErrors.map(error => <li key={error}>{error}</li>)}</ul></div>}
    <form className="knowledge-form-stack" onSubmit={submit}>
      <Field label="当前审核身份" hint="演示视角切换；两次校对和发布必须由三位不同专家分别执行。"><select value={actor.id} onChange={e => setActor(e.target.value)} disabled={busy}>
        {data.users.map(user => <option key={user.id} value={user.id}>{user.name} · {user.title} / {user.role}</option>)}
      </select></Field>
      {rule.status !== '已发布' && <><Field label={publishing ? '发布意见' : '校对意见'} required><textarea rows={3} value={comment} onChange={e => setComment(e.target.value)}
        placeholder="请明确原文、五类要素、证据要求与扣分规则的核验结论" disabled={!eligible || busy}/></Field>
        <div className="knowledge-form-actions"><Button variant="primary" type="submit" busy={busy} disabled={!eligible || !comment.trim()}>{publishing ? <ShieldCheck size={16}/> : <Users size={16}/>}
          {publishing ? '作为第三位专家发布' : rule.status === '草稿' ? '完成第一人校对' : '完成第二人校对'}</Button></div></>}
    </form>
  </div>;
}

function RuleEditor({ source, original, documentId, onClose, onSaved }: EditorState & { onClose: () => void; onSaved: () => void }) {
  const { data, actor, dispatch, busy } = useWorkbench();
  const closeBlocked = useRef(false);
  closeBlocked.current = busy;
  const [rule, setRule] = useState<Rule>(() => source
    ? { ...structuredClone(source), id: '', clauseId: '', parentId: source.id, version: nextVersion(source, data.rules), status: '草稿', reviews: [] }
    : { ...blankRule(documentId ?? ''), original: original ?? '' });
  const [requirements, setRequirements] = useState(source?.evidenceRequirements.join('\n') ?? '');
  const [templateFields, setTemplateFields] = useState(source?.template.fields.join('\n') ?? '');
  const [errors, setErrors] = useState<string[]>([]);
  const canAuthor = actor.role === '管理人员' || actor.role === '查评专家';
  const set = <K extends keyof Rule>(key: K, value: Rule[K]) => setRule(previous => ({ ...previous, [key]: value }));
  const text = (key: 'code' | 'clauseNumber' | 'title' | 'chapter' | 'equipment' | 'version', label: string, hint?: string) =>
    <Field label={label} required hint={hint}><input value={rule[key]} disabled={key === 'code' && Boolean(source)} onChange={e => set(key, e.target.value)}/></Field>;
  const area = (key: 'original' | 'criterion' | 'method' | 'deductionRule', label: string, rows = 3) =>
    <Field label={label} required><textarea rows={rows} value={rule[key]} onChange={e => set(key, e.target.value)}/></Field>;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const candidate: Rule = {
      ...rule, code: rule.code.trim(), version: rule.version.trim(),
      evidenceRequirements: requirements.split(/\r?\n/).map(s => s.trim()).filter(Boolean),
      template: { ...rule.template, fields: templateFields.split(/\r?\n/).map(s => s.trim()).filter(Boolean) },
    };
    const issues = validateRule(candidate, data);
    setErrors(issues);
    if (issues.length || !canAuthor) return;
    if (await dispatch({ type: 'createRule', rule: candidate })) onSaved();
  };
  const sourceDoc = data.documents.find(d => d.id === rule.documentId);
  return <Modal title={source ? `创建修订草稿 · ${source.code}` : '新建结构化查评单元'} onClose={() => { if (!closeBlocked.current) onClose(); }} wide
    footer={<><Button onClick={onClose} disabled={busy}>取消</Button><Button type="submit" form="knowledge-rule-form" variant="primary" busy={busy} disabled={!canAuthor}><Plus size={16}/>{source ? '保存为新版本草稿' : '创建草稿'}</Button></>}>
    <p className="callout">{source ? `原版本 V${source.version} 不会改变；新记录通过 parentId 关联 ${source.id}，需重新完成双人校对与第三位专家发布。` : '人工整理全部字段，创建后为草稿。保留原文，不自动生成判定依据或检查结论。'}</p>
    <form id="knowledge-rule-form" onSubmit={submit} className="knowledge-editor">
      <section><h3><span>01</span>来源与适用范围</h3><div className="form-grid">
        {text('code', '细则编号')}
        <Field label="来源文档" required hint={sourceDoc?.status === '待整理' ? '来源仍为待整理；此表单仅创建细则，不修改文档状态。' : undefined}>
          <select value={rule.documentId} disabled={Boolean(source)} onChange={e => set('documentId', e.target.value)}><option value="">请选择已登记的来源文档</option>
            {data.documents.map(doc => <option key={doc.id} value={doc.id}>{doc.code} · V{doc.version} · {doc.name}</option>)}</select></Field>
        {text('title', '查评单元标题')}{text('clauseNumber', '原文条款号')}
        {text('chapter', '所属章节')}{text('version', '细则版本', source ? '需与此细则已有版本号不同。' : '细则版本与来源文档版本分别管理。')}
        <Field label="行业" required><select value={rule.industry} onChange={e => set('industry', e.target.value as Rule['industry'])}>{industries.map(s => <option key={s}>{s}</option>)}</select></Field>
        <Field label="专业" required><select value={rule.specialty} onChange={e => set('specialty', e.target.value)}>{specialties.map(s => <option key={s}>{s}</option>)}</select></Field>
        {text('equipment', '设备范围', '按共享设备名称填写，例如全厂、锅炉、风机；将用于任务匹配。')}
        <Field label="风险等级" required><select value={rule.risk} onChange={e => set('risk', e.target.value as Rule['risk'])}>{risks.map(s => <option key={s}>{s}</option>)}</select></Field>
        <div className="form-full">{area('original', '条款原文', 4)}</div>
      </div></section>
      <section><h3><span>02</span>五类可执行要素</h3><div className="form-grid">{elementKeys.map(key => <div key={key} className={key === 'proof' ? 'form-full' : ''}>
        <Field label={elementLabels[key]} required><textarea rows={2} value={rule.elements[key]} onChange={e => set('elements', { ...rule.elements, [key]: e.target.value })}/></Field>
      </div>)}</div></section>
      <section><h3><span>03</span>判定、证据与计分</h3><div className="form-grid">
        {area('criterion', '判定标准')}{area('method', '检查方法')}
        <Field label="证据要求" required hint="每行一项，逐条保留要求。"><textarea rows={4} value={requirements} onChange={e => setRequirements(e.target.value)}/></Field>
        {area('deductionRule', '扣分规则', 4)}
        <Field label="本项满分" required><input type="number" min="0.01" step="any" value={Number.isNaN(rule.maxScore) ? '' : rule.maxScore} onChange={e => set('maxScore', e.target.value === '' ? NaN : Number(e.target.value))}/></Field>
      </div></section>
      <section><h3><span>04</span>证据模板</h3><div className="form-grid">
        <Field label="模板名称" required><input value={rule.template.name} onChange={e => set('template', { ...rule.template, name: e.target.value })}/></Field>
        <Field label="模板字段" required hint="每行一个字段；下载时自动附加 ruleId、documentId、clauseId、ruleVersion。"><textarea rows={3} value={templateFields} onChange={e => setTemplateFields(e.target.value)}/></Field>
        <div className="form-full"><Field label="采集说明" required><textarea rows={2} value={rule.template.collection} onChange={e => set('template', { ...rule.template, collection: e.target.value })}/></Field></div>
      </div></section>
      {errors.length > 0 && <div className="knowledge-validation" role="alert"><b>请修正以下字段</b><ul>{errors.map(error => <li key={error}>{error}</li>)}</ul></div>}
      {!canAuthor && <p className="callout warning">当前身份无整理权限。填写内容保留，请使用顶部工作区切换管理人员或查评专家。</p>}
    </form>
  </Modal>;
}

function StructuredImport({ onClose }: { onClose: () => void }) {
  const { data, actor, dispatch, busy, notify } = useWorkbench();
  const [records, setRecords] = useState<unknown[]>([]);
  const [fileName, setFileName] = useState('');
  const [parseError, setParseError] = useState('');
  const [completed, setCompleted] = useState(0);
  const [reading, setReading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [stopped, setStopped] = useState(false);
  const readTicket = useRef(0);
  const closeBlocked = useRef(false);
  closeBlocked.current = importing || reading || busy;
  useEffect(() => () => { readTicket.current += 1; }, []);
  const canAuthor = actor.role === '管理人员' || actor.role === '查评专家';
  const results = useMemo(() => {
    const normalized = records.slice(completed).map((record, i) => normalizeRecord(record, completed + i, data));
    const seen = new Set<string>();
    normalized.forEach(item => {
      if (seen.has(item.rule.code)) item.errors.push('本批次细则编号重复；同一细则的版本请分批创建');
      seen.add(item.rule.code);
    });
    return normalized;
  }, [records, completed, data]);
  const validationErrors = results.flatMap((item, i) => item.errors.map(error => `记录 ${completed + i + 1}：${error}`));
  const readFile = async (file?: File) => {
    if (!file) return;
    const ticket = ++readTicket.current;
    setParseError(''); setRecords([]); setCompleted(0); setStopped(false); setFileName(file.name);
    if (!/\.(json|csv)$/i.test(file.name)) { setParseError('仅接受 JSON 或 CSV 结构化细则文件。'); return; }
    if (file.size > 2 * 1024 * 1024) { setParseError('结构化文件不能超过 2 MB。'); return; }
    closeBlocked.current = true;
    setReading(true);
    try {
      const text = await file.text();
      if (ticket !== readTicket.current) return;
      const parsed = parseImport(text, /\.csv$/i.test(file.name));
      if (!parsed.length || parsed.length > 200) throw new Error('每批应为 1 至 200 条细则。');
      setRecords(parsed);
    } catch (error) {
      if (ticket === readTicket.current) setParseError(error instanceof Error ? error.message : '文件读取失败。');
    } finally { if (ticket === readTicket.current) { closeBlocked.current = false; setReading(false); } }
  };
  const template = (csv: boolean) => {
    if (!data.documents.length) { notify('请先登记来源文档，再下载带有效文档引用的模板。', true); return; }
    const record = flattenRule(sampleRecord(data.documents[0].id));
    if (csv) exportCsv('细则导入模板.csv', [...importColumns], [importColumns.map(key => Array.isArray(record[key]) ? JSON.stringify(record[key]) : record[key])]);
    else download('细则导入模板.json', JSON.stringify({ schemaVersion: 1, rules: [record] }, null, 2), 'application/json;charset=utf-8');
  };
  const runImport = async () => {
    if (!canAuthor || busy || importing || reading || parseError || validationErrors.length || !results.length) return;
    closeBlocked.current = true;
    setImporting(true); setStopped(false);
    try {
      for (const result of results) {
        const ok = await dispatch({ type: 'createRule', rule: result.rule });
        if (!ok) { setStopped(true); break; }
        setCompleted(count => count + 1);
      }
    } finally { closeBlocked.current = false; setImporting(false); }
  };
  return <Modal title="结构化细则导入 · JSON / CSV" onClose={() => { if (!closeBlocked.current) onClose(); }} wide
    footer={<><Button onClick={onClose} disabled={importing || reading || busy}>{completed === records.length && completed > 0 ? '完成' : '关闭'}</Button>
      <Button variant="primary" busy={importing || reading} disabled={!canAuthor || busy || !results.length || Boolean(parseError) || validationErrors.length > 0} onClick={runImport}>
        <Upload size={15}/>{completed ? '继续导入剩余草稿' : `创建 ${results.length} 条草稿`}</Button></>}>
    <div className="knowledge-import-heading"><div className="knowledge-file-icon"><FileSpreadsheet size={25}/></div><div><h3>先校验，再写入</h3>
      <p>仅导入结构化记录，不读取 PDF / Word 原文。字段完整、来源与 parentId 有效后，逐条通过 createRule 指令创建草稿。</p></div></div>
    <div className="knowledge-import-templates"><Button onClick={() => template(false)} disabled={importing || reading}><Download size={15}/>JSON 模板</Button>
      <Button onClick={() => template(true)} disabled={importing || reading}><Download size={15}/>CSV 模板</Button>
      <span>模板含一条明确标注的自编示例；提交前请人工替换内容。</span></div>
    <Field label="选择结构化文件" hint="UTF-8；最大 2 MB / 200 条。CSV 支持引号包裹的逗号、换行与双引号。">
      <input type="file" accept=".json,.csv,application/json,text/csv" disabled={importing || reading || busy}
        onChange={e => { void readFile(e.target.files?.[0]); e.target.value = ''; }}/>
    </Field>
    <details className="knowledge-import-schema"><summary>字段规范与稳定引用</summary>
      <p>CSV 列名与 JSON 平铺字段一致；除 parentId 外均必填。JSON 同时接受 Rule 结构的 elements / template 对象。</p>
      <code>{importColumns.join(', ')}</code>
      <p>evidenceRequirements 和 templateFields 是字符串数组；CSV 单元格须写为 JSON 数组，并按 CSV 规范转义引号。documentId 必须引用已登记文档；新版本 parentId 必须引用已存在的细则并保留编号与来源。</p>
      <p>id、clauseId、status、reviews、updatedAt 不参与恢复：系统重新分配 ID，始终建立未校对草稿。审核记录不能经导入伪造。</p>
      <div className="knowledge-document-refs">{data.documents.map(doc => <span key={doc.id}><code>{doc.id}</code>{doc.name}</span>)}</div>
    </details>
    {reading && <p className="callout" role="status">正在读取并解析结构化文件…</p>}
    {parseError && <p className="callout danger" role="alert"><AlertCircle size={15}/> {parseError}</p>}
    {records.length > 0 && <>
      <div className="knowledge-import-summary"><div><b>{fileName}</b><small>{records.length} 条记录 · 已保存 {completed} 条 · 剩余 {results.length} 条</small></div>
        <Badge tone={validationErrors.length ? 'danger' : 'success'}>{validationErrors.length ? `${validationErrors.length} 处校验问题` : results.length ? '剩余记录校验通过' : '全部导入完成'}</Badge></div>
      {completed > 0 && <Progress value={Math.round(completed / records.length * 100)} label={`${completed} / ${records.length}`}/>}
      {validationErrors.length > 0 && <div className="knowledge-validation" role="alert"><b>未保存有问题的记录，请修正后重新选择文件</b>
        <ul>{validationErrors.slice(0, 12).map((error, i) => <li key={i}>{error}</li>)}</ul>
        {validationErrors.length > 12 && <small>另有 {validationErrors.length - 12} 处问题。</small>}</div>}
      {results.length > 0 && <Table rows={results.map(result => result.rule)} pageSize={5} columns={[
        { key: 'code', title: '细则编号', render: rule => <code>{rule.code || '缺失'}</code> },
        { key: 'title', title: '标题', render: rule => rule.title || '缺失' },
        { key: 'doc', title: '来源引用', render: rule => <code>{rule.documentId || '缺失'}</code> },
        { key: 'version', title: '版本 / 父版本', render: rule => <span>V{rule.version}<small className="knowledge-subline">{rule.parentId || '新建根记录'}</small></span> },
        { key: 'state', title: '校验', render: rule => <Badge tone={results.find(r => r.rule.id === rule.id)?.errors.length ? 'danger' : 'success'}>{results.find(r => r.rule.id === rule.id)?.errors.length ? '待修正' : '可创建草稿'}</Badge> },
      ]}/>}
      {stopped && <p className="callout warning" role="status">导入已在失败记录处停止。成功的 {completed} 条草稿保留，未写入的记录不会丢失；排除指令错误后可继续，不重复导入已成功记录。</p>}
    </>}
    <p className="knowledge-import-footnote">此操作为逐条创建，不是事务回滚或全库恢复。校验完成前不写入任何细则；导入不会发布知识。</p>
  </Modal>;
}

function DocumentIntake({ onClose }: { onClose: () => void }) {
  const { actor, dispatch, busy } = useWorkbench();
  const closeBlocked = useRef(false);
  closeBlocked.current = busy;
  const [metadata, setMetadata] = useState({ code: '', name: '', version: '1.0', effectiveAt: '', description: '', fileName: '' });
  const [error, setError] = useState('');
  const canAuthor = actor.role === '管理人员' || actor.role === '查评专家';
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!metadata.name.trim() || !metadata.code.trim() || !metadata.version.trim() || !metadata.description.trim()) {
      setError('请填写文档编号、名称、版本和来源说明。'); return;
    }
    if (metadata.fileName && !/\.(pdf|docx)$/i.test(metadata.fileName)) { setError('文件类型仅支持 PDF 或 DOCX。'); return; }
    setError('');
    const document: StandardDocument = {
      ...metadata, id: newId('doc'), name: metadata.name.trim(), status: '待整理', selfAuthored: true,
      fileName: metadata.fileName || undefined,
    };
    if (canAuthor && await dispatch({ type: 'addDocument', document })) onClose();
  };
  const chooseFile = (file?: File) => {
    if (!file) return;
    if (!/\.(pdf|docx)$/i.test(file.name)) { setError('仅可登记 PDF 或 DOCX 元数据，文件正文不会上传。'); return; }
    setError('');
    setMetadata(previous => ({ ...previous, fileName: file.name, name: previous.name || file.name.replace(/\.(pdf|docx)$/i, '') }));
  };
  return <Modal title="登记文档 · 待人工整理" onClose={() => { if (!closeBlocked.current) onClose(); }}
    footer={<><Button onClick={onClose} disabled={busy}>取消</Button><Button type="submit" form="knowledge-document-form" variant="primary" busy={busy} disabled={!canAuthor}>登记为待整理</Button></>}>
    <div className="callout warning"><b>仅登记元数据，不解析正文</b><p>原件仍由您自行保管。本操作不读取、不上传、不保存附件，不执行 OCR，也不会自动生成条款、要素或查评规则。</p></div>
    <form id="knowledge-document-form" onSubmit={submit} className="knowledge-form-stack">
      <Field label="选择 PDF / DOCX（可选）" hint="仅从文件选择器取得文件名。"><input type="file" accept=".pdf,.docx" onChange={e => { chooseFile(e.target.files?.[0]); e.target.value = ''; }}/></Field>
      {metadata.fileName && <div className="knowledge-selected-file"><FileText size={16}/><span>{metadata.fileName}</span><Button type="button" variant="ghost" aria-label="移除文件元数据" onClick={() => setMetadata(previous => ({ ...previous, fileName: '' }))}><X size={14}/></Button></div>}
      <Field label="文档编号" required><input value={metadata.code} onChange={e => setMetadata(previous => ({ ...previous, code: e.target.value }))}/></Field>
      <Field label="文档名称" required><input value={metadata.name} onChange={e => setMetadata(previous => ({ ...previous, name: e.target.value }))}/></Field>
      <div className="form-grid"><Field label="文档版本" required><input value={metadata.version} onChange={e => setMetadata(previous => ({ ...previous, version: e.target.value }))}/></Field>
        <Field label="生效日期（人工登记）"><input type="date" value={metadata.effectiveAt} onChange={e => setMetadata(previous => ({ ...previous, effectiveAt: e.target.value }))}/></Field></div>
      <Field label="来源与整理说明" required hint="登记来源、用途与人工整理安排；演示系统统一标注为自编材料，不验证其官方有效性。"><textarea rows={4} value={metadata.description} onChange={e => setMetadata(previous => ({ ...previous, description: e.target.value }))}/></Field>
      {error && <p className="callout danger" role="alert">{error}</p>}
      <p className="muted">下一步：在文档详情中新建查评单元，人工粘贴条款原文并填写结构化字段。文档保持“待整理”状态，不模拟已完成解析。</p>
    </form>
  </Modal>;
}

function DocumentDetail({ id, onClose, onRule, onDraft }: { id: string; onClose: () => void; onRule: (id: string) => void; onDraft: (id: string) => void }) {
  const { data, actor, busy } = useWorkbench();
  const doc = data.documents.find(d => d.id === id);
  const rules = newestRules(data.rules.filter(r => r.documentId === id), data.rules);
  if (!doc) return <Modal title="文档详情" onClose={onClose}><Empty title="来源文档不存在"/></Modal>;
  return <Modal title="来源文档 · 元数据与条款" onClose={onClose} wide
    footer={<><Button onClick={onClose}>关闭</Button><Button variant="primary" onClick={() => onDraft(doc.id)} disabled={busy || actor.role === '整改负责人'}><Plus size={15}/>人工整理新条款</Button></>}>
    <div className="knowledge-detail-heading"><div><div className="knowledge-detail-code">{doc.code} <span>V{doc.version}</span></div><h2>{doc.name}</h2></div><Badge>{doc.status}</Badge></div>
    <dl className="knowledge-document-meta"><div><dt>来源属性</dt><dd>{doc.selfAuthored ? '自编演示材料，不作为正式法规' : '人工登记来源，须自行核验'}</dd></div>
      <div><dt>生效日期</dt><dd>{doc.effectiveAt || '未登记'}</dd></div><div><dt>稳定引用</dt><dd><code>{doc.id}</code></dd></div>
      <div><dt>文件元数据</dt><dd>{doc.fileName || '无登记附件'}<small>不代表原件已上传或保存</small></dd></div></dl>
    <p className="callout">{doc.description}</p>
    {doc.status === '待整理' && <p className="callout warning">该来源仍需人工逐条整理。系统没有解析、OCR 或文档发布指令；创建细则不会把文档状态改为已发布。</p>}
    <h3 className="knowledge-section-title">关联条款与查评单元 <Badge tone="primary">{rules.length}</Badge></h3>
    <Table rows={rules} columns={[
      { key: 'clause', title: '条款 / 章节', render: rule => <span>{rule.clauseNumber}<small className="knowledge-subline">{rule.chapter}</small></span> },
      { key: 'title', title: '查评单元', render: rule => <button className="knowledge-text-button" onClick={() => onRule(rule.id)}>{rule.title}<small className="knowledge-subline">{rule.code}</small></button> },
      { key: 'scope', title: '适用范围', render: rule => <span>{rule.industry} · {rule.specialty}<small className="knowledge-subline">{rule.equipment}</small></span> },
      { key: 'state', title: '版本 / 状态', render: rule => <span>V{rule.version} <Badge>{rule.status}</Badge></span> },
      { key: 'action', title: '操作', render: rule => <Button variant="ghost" onClick={() => onRule(rule.id)}>原文与五要素<ArrowUpRight size={13}/></Button> },
    ]} empty="尚无结构化条款，请人工整理新的查评单元"/>
  </Modal>;
}

function KnowledgeGraph({ rule, onRule, onDocument, onResponsibility }: {
  rule: Rule; onRule: (id: string) => void; onDocument: (id: string) => void; onResponsibility: (rule: Rule) => void;
}) {
  const { data, actor } = useWorkbench();
  const doc = data.documents.find(d => d.id === rule.documentId);
  const tasks = visibleTasks(data, actor);
  const accessibleFindings = visibleFindings(data, actor);
  const checks = data.checks.filter(c => (c.checkItemId === rule.id || c.rule.id === rule.id) && tasks.some(t => t.id === c.taskId) &&
    (actor.role !== '整改负责人' || accessibleFindings.some(f => f.taskCheckId === c.id)));
  const finding = accessibleFindings.find(f => checks.some(c => c.id === f.taskCheckId));
  const check = checks.find(c => c.id === finding?.taskCheckId) ?? checks[0];
  const task = tasks.find(t => t.id === check?.taskId);
  const evidence = visibleEvidence(data, actor).filter(e => e.taskCheckId === check?.id);
  const nodes = [
    { key: 'document', x: 24, y: 42, label: '来源文档', title: doc?.name ?? '来源缺失', meta: doc?.code ?? rule.documentId, icon: BookOpen, action: () => onDocument(rule.documentId) },
    { key: 'clause', x: 268, y: 42, label: '条款原文', title: `条款 ${rule.clauseNumber}`, meta: rule.original, icon: FileText, action: () => onRule(rule.id) },
    { key: 'rule', x: 512, y: 42, label: '查评规则', title: rule.title, meta: `${rule.code} · V${rule.version}`, icon: ClipboardCheck, action: () => onRule(rule.id) },
    { key: 'responsibility', x: 756, y: 42, label: '责任主体', title: rule.elements.responsibility, meta: rule.elements.frequency, icon: Users, action: () => onResponsibility(rule) },
    { key: 'evidence', x: 512, y: 274, label: evidence.length ? '关联证据' : '证据模板', title: evidence[0]?.fileName ?? rule.template.name, meta: evidence[0]?.code ?? `${rule.evidenceRequirements.length} 项证明要求`, icon: FileSpreadsheet,
      href: evidence[0] ? `/evidence?id=${encodeURIComponent(evidence[0].id)}` : undefined, action: () => onRule(rule.id) },
    { key: 'task', x: 268, y: 274, label: task ? '查评任务' : '检查方法', title: task?.name ?? '尚无可访问任务', meta: task?.code ?? rule.method, icon: Layers,
      href: task ? `/tasks/${encodeURIComponent(task.id)}/workbench?checkId=${encodeURIComponent(check!.id)}` : undefined, action: () => onRule(rule.id) },
    { key: 'finding', x: 24, y: 274, label: finding ? '关联隐患' : '适用条件', title: finding ? `${finding.code} · ${finding.title}` : '尚无可访问隐患', meta: finding ? `${finding.risk} · ${finding.status}` : rule.elements.applicability, icon: ShieldCheck,
      href: finding ? `/findings?id=${encodeURIComponent(finding.id)}` : undefined, action: () => onResponsibility(rule) },
    { key: 'equipment', x: 756, y: 274, label: '设备与风险', title: rule.equipment, meta: `${rule.industry} · ${rule.risk}风险 · ${rule.elements.applicability}`, icon: AlertCircle, action: () => onRule(rule.id) },
  ];
  return <>
    <div className="knowledge-graph-legend"><span><i/>文档与条款</span><span><i/>规则与职责</span><span><i/>业务引用</span><small>点击任一节点查看详情；虚线表示核验与应用关系</small></div>
    <div className="knowledge-graph-scroll"><div className="knowledge-graph-canvas">
      <svg width="980" height="430" viewBox="0 0 980 430" aria-hidden="true">
        <defs><marker id={`knowledge-arrow-${rule.id}`} markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0 0 L7 4 L0 8" fill="none" stroke="#88aeb9" strokeWidth="1.4"/></marker></defs>
        {['M224 97 H260', 'M468 97 H504', 'M712 97 H748', 'M612 152 V266', 'M512 329 H476', 'M268 329 H232', 'M712 116 H736 V329 H748'].map((path, index) =>
          <path key={path} d={path} fill="none" stroke="#88aeb9" strokeWidth="1.5" strokeDasharray={index > 2 ? '5 5' : undefined} markerEnd={`url(#knowledge-arrow-${rule.id})`}/>)}
        <text x="628" y="213">核验与应用</text><text x="381" y="244">固定版本引用，不改写历史结果</text>
      </svg>
      {nodes.map(node => {
        const Icon = node.icon;
        const content = <><span className="knowledge-graph-node-label"><Icon size={16}/>{node.label}<ArrowUpRight size={12}/></span><b>{node.title || '待整理'}</b><small>{node.meta || '待整理'}</small></>;
        return node.href ? <Link key={node.key} to={node.href} style={{ left: node.x, top: node.y }} className={`knowledge-graph-node ${node.key}`} title={`${node.title} · ${node.meta}`}>{content}</Link> :
          <button key={node.key} style={{ left: node.x, top: node.y }} className={`knowledge-graph-node ${node.key}`} onClick={node.action} title={`${node.title} · ${node.meta}`}>{content}</button>;
      })}
    </div></div>
    <div className="knowledge-graph-caption"><Network size={16}/><span>当前图谱根引用 <code>{rule.id}</code> · {checks.length} 个可访问查评项 · {evidence.length} 份当前条目证据</span></div>
  </>;
}
