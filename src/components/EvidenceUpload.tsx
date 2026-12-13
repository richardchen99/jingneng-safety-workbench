import { useState } from 'react';
import { useWorkbench } from '../state/WorkbenchProvider';
import { visibleTasks, enterpriseName } from '../state/selectors';
import { newId } from '../domain/workflow';
import { Button, Field, Modal, Tabs } from './ui';
export function EvidenceUpload({taskId='',checkId='',onClose}:{taskId?:string;checkId?:string;onClose:()=>void}){
  const {data,actor,dispatch,notify,busy}=useWorkbench();const [task,setTask]=useState(taskId);const [check,setCheck]=useState(checkId);const [description,setDescription]=useState('');
  const [mode,setMode]=useState('file');const [file,setFile]=useState<File>();const [name,setName]=useState('现场核验记录');const [text,setText]=useState('');
  const tasks=visibleTasks(data,actor);const checks=data.checks.filter(c=>c.taskId===task&&(actor.role!=='整改负责人'||data.findings.some(f=>f.taskCheckId===c.id&&f.ownerId===actor.id)));
  const submit=async()=>{
    if(!task||!check){notify('请选择任务和查评项',true);return;}if(!description.trim()){notify('请填写材料说明',true);return;}
    let blob:Blob;let fileName:string;let contentText='';let mime:string;
    if(mode==='text'){if(!text.trim()||!name.trim()){notify('请填写材料名称和内容',true);return;}fileName=`${name.trim().replace(/[\\/:*?"<>|]/g,'_')}.txt`;contentText=text;mime='text/plain';blob=new Blob([text],{type:mime});}
    else {
      if(!file){notify('请选择材料文件',true);return;}
      if(!/\.(pdf|png|jpe?g|txt|md)$/i.test(file.name)||file.size>12*1024*1024||file.size===0){notify('请选择不超过12MB的 PDF、PNG、JPEG、TXT 或 Markdown 文件',true);return;}
      fileName=file.name;blob=file;const ext=file.name.split('.').pop()!.toLowerCase();mime=({pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',txt:'text/plain',md:'text/markdown'} as Record<string,string>)[ext];
      if(ext==='txt'||ext==='md')contentText=await file.text();
    }
    const assetKey=newId('asset');const ok=await dispatch({type:'addEvidence',evidence:{taskId:task,taskCheckId:check,fileName,mime,size:blob.size,description:description.trim(),contentText,assetKey}},[{key:assetKey,blob}]);if(ok)onClose();
  };
  return <Modal title="采集证据 · 关联查评项" onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button variant="primary" busy={busy} onClick={submit}>保存证据</Button></>}>
    <div className="form-grid"><Field label="所属任务" required><select value={task} disabled={!!taskId} onChange={e=>{setTask(e.target.value);setCheck('');}}><option value="">选择查评任务</option>{tasks.map(t=><option key={t.id} value={t.id}>{enterpriseName(data,t.enterpriseId)} · {t.code}</option>)}</select></Field><Field label="查评项" required><select value={check} disabled={!!checkId} onChange={e=>setCheck(e.target.value)}><option value="">选择查评项</option>{checks.map(c=><option key={c.id} value={c.id}>{c.rule.title}</option>)}</select></Field></div>
    <div className="section-gap"><Tabs value={mode} onChange={setMode} items={[{value:'file',label:'上传文件'},{value:'text',label:'编写现场记录'}]}/></div>
    {mode==='file'?<Field label="材料文件" required hint="PDF / PNG / JPEG / TXT / Markdown，单文件最大12MB"><input type="file" accept=".pdf,.png,.jpg,.jpeg,.txt,.md" onChange={e=>setFile(e.target.files?.[0])}/></Field>:<div className="form-grid"><div className="form-full"><Field label="材料名称" required><input value={name} onChange={e=>setName(e.target.value)}/></Field></div><div className="form-full"><Field label="现场记录内容" required><textarea rows={7} value={text} onChange={e=>setText(e.target.value)} placeholder="记录设备编号、检查时间、事实、检查人和复核人…"/></Field></div></div>}
    <div className="section-gap"><Field label="材料说明" required hint="说明检查对象、材料覆盖范围和发现的事实；非文本附件由专家人工核验。"><textarea value={description} onChange={e=>setDescription(e.target.value)}/></Field></div>
  </Modal>;
}
