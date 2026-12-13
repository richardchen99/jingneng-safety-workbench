import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Upload, FileText, Files, Link2, Download, Eye } from 'lucide-react';
import { useWorkbench } from '../state/WorkbenchProvider';
import { visibleEvidence, visibleTasks, enterpriseName, userName } from '../state/selectors';
import { PageHeader, Panel, Table, Button, Badge, Field, Modal, Stat, formatDate } from '../components/ui';
import { EvidenceUpload } from '../components/EvidenceUpload';
import { EvidencePreview } from '../components/EvidencePreview';
import { TraceDetail } from '../components/TraceDetail';
import { exportCsv } from '../lib/exporters';
import type { Evidence as EvidenceRecord } from '../domain/types';
import '../styles/execution.css';
export default function Evidence(){
  const {data,actor,dispatch,busy}=useWorkbench();const [params,setParams]=useSearchParams();const [search,setSearch]=useState('');const [enterprise,setEnterprise]=useState(params.get('enterprise')??'');const [task,setTask]=useState(params.get('taskId')??'');const [type,setType]=useState('');
  const [upload,setUpload]=useState(false);const [preview,setPreview]=useState<EvidenceRecord>();const [editing,setEditing]=useState<EvidenceRecord>();const [desc,setDesc]=useState('');const [check,setCheck]=useState('');const [trace,setTrace]=useState('');
  const all=visibleEvidence(data,actor);const tasks=visibleTasks(data,actor);const rows=useMemo(()=>all.filter(e=>(!enterprise||e.enterpriseId===enterprise)&&(!task||e.taskId===task)&&(!type||e.mime.includes(type))&&`${e.code}${e.fileName}${e.description}`.includes(search)).sort((a,b)=>b.collectedAt.localeCompare(a.collectedAt)),[data,actor,enterprise,task,type,search]);
  const currentPreview=all.find(e=>e.id===(preview?.id??params.get('id')));
  const closePreview=()=>{setPreview(undefined);const next=new URLSearchParams(params);next.delete('id');setParams(next,{replace:true});};
  const exportRows=()=>exportCsv('证据索引.csv',['证据编号','文件名','企业','任务','查评项','采集人','采集时间','说明'],rows.map(e=>[e.code,e.fileName,enterpriseName(data,e.enterpriseId),data.tasks.find(t=>t.id===e.taskId)?.code,data.checks.find(c=>c.id===e.taskCheckId)?.rule.title,userName(data,e.collectorId),e.collectedAt,e.description]));
  return <><PageHeader eyebrow="EVIDENCE CENTER" title="证据中心" description="每一份材料关联查评条目，保留采集人、时间与使用记录。" actions={<><Button onClick={exportRows}><Download size={15}/>导出索引</Button><Button variant="primary" onClick={()=>setUpload(true)}><Upload size={15}/>采集证据</Button></>}/>
    <div className="stats-grid"><Stat label="证据材料" value={all.length} detail="当前可见企业范围" icon={<Files/>}/><Stat label="判定已引用" value={all.filter(e=>data.judgments.some(j=>j.evidenceIds.includes(e.id))).length} detail="引用材料归属已锁定" icon={<Link2/>}/><Stat label="可读记录" value={all.filter(e=>e.contentText).length} detail="现场记录与文本台账" icon={<FileText/>}/><Stat label="上传附件" value={all.filter(e=>e.assetKey).length} detail="浏览器本地保存" icon={<Upload/>}/></div>
    <Panel title="材料索引" subtitle="按企业、任务或材料类型筛选" className="flush"><div className="evidence-filters filter-bar"><div className="search-input"><Search size={16}/><input placeholder="搜索编号、名称或说明" aria-label="搜索证据" value={search} onChange={e=>setSearch(e.target.value)}/></div><select aria-label="筛选企业" value={enterprise} onChange={e=>setEnterprise(e.target.value)}><option value="">全部企业</option>{data.enterprises.filter(e=>actor.enterpriseIds.includes(e.id)).map(e=><option key={e.id} value={e.id}>{e.shortName}</option>)}</select><select aria-label="筛选任务" value={task} onChange={e=>setTask(e.target.value)}><option value="">全部任务</option>{tasks.map(t=><option key={t.id} value={t.id}>{t.code} · {enterpriseName(data,t.enterpriseId)}</option>)}</select><select aria-label="筛选材料类型" value={type} onChange={e=>setType(e.target.value)}><option value="">全部材料类型</option><option value="text">文本记录</option><option value="pdf">PDF</option><option value="image">图片</option></select></div>
      <Table rows={rows} columns={[
        {key:'file',title:'证据材料',width:'28%',render:e=><><button className="text-link" onClick={()=>setPreview(e)}>{e.fileName}</button><span className="subtext">{e.code} · {(e.size/1024).toFixed(1)} KB</span></>},
        {key:'source',title:'企业 / 查评项',render:e=><><span>{enterpriseName(data,e.enterpriseId)}</span><Link className="subtext" to={`/tasks/${e.taskId}/workbench?checkId=${e.taskCheckId}`}>{data.checks.find(c=>c.id===e.taskCheckId)?.rule.title}</Link></>},
        {key:'person',title:'采集记录',render:e=><><span>{userName(data,e.collectorId)}</span><span className="subtext">{formatDate(e.collectedAt)}</span></>},
        {key:'ref',title:'使用情况',render:e=><Badge tone={data.judgments.some(j=>j.evidenceIds.includes(e.id))?'primary':'neutral'}>{data.judgments.some(j=>j.evidenceIds.includes(e.id))?'判定引用':data.findings.some(f=>f.evidenceIds.includes(e.id))?'整改引用':'待核验'}</Badge>},
        {key:'actions',title:'操作',render:e=><div className="actions"><Button variant="ghost" aria-label={`预览 ${e.code}`} onClick={()=>setPreview(e)}><Eye size={15}/></Button><Button variant="ghost" onClick={()=>setTrace(e.taskCheckId)}>追溯</Button><Button variant="ghost" onClick={()=>{setEditing(e);setDesc(e.description);setCheck(e.taskCheckId);}}>关联</Button></div>}
      ]}/>
    </Panel>
    {upload&&<EvidenceUpload taskId={task} checkId={params.get('checkId')??''} onClose={()=>setUpload(false)}/>}
    {currentPreview&&<EvidencePreview evidence={currentPreview} onClose={closePreview}/>}
    {params.get('id')&&!currentPreview&&!preview&&<Modal title="证据不可访问" onClose={closePreview}><p>记录不存在或不在当前企业与责任范围内。</p></Modal>}
    {trace&&<TraceDetail checkId={trace} onClose={()=>setTrace('')}/>}
    {editing&&<Modal title="证据说明与关联" onClose={()=>setEditing(undefined)} footer={<Button variant="primary" busy={busy} onClick={async()=>{if(await dispatch({type:'updateEvidence',id:editing.id,description:desc,taskCheckId:check}))setEditing(undefined);}}>保存关联</Button>}><p className="callout">已被判定或整改引用的证据保持原有内容与归属，需补充材料时请重新采集。</p><Field label="关联条目"><select value={check} onChange={e=>setCheck(e.target.value)}>{data.checks.filter(c=>c.taskId===editing.taskId).map(c=><option key={c.id} value={c.id}>{c.rule.title}</option>)}</select></Field><div className="section-gap"><Field label="材料说明"><textarea value={desc} onChange={e=>setDesc(e.target.value)}/></Field></div></Modal>}
  </>;
}
