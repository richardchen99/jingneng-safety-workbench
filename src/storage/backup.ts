import type { Asset, DataState } from '../domain/types';
import { getAsset } from './database';
import { validateDataState } from './validation';
export async function exportBackup(data:DataState) {
  const assets:{key:string;mime:string;base64:string}[]=[];
  for(const key of [...new Set(data.evidence.flatMap(e=>e.assetKey?[e.assetKey]:[]))]){
    const blob=await getAsset(key);if(!blob)throw new Error('部分上传附件无法读取，请恢复存储后重试');
    const base64=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(blob);});
    assets.push({key,mime:blob.type,base64});
  }
  return JSON.stringify({schemaVersion:1,data,assets},null,2);
}
export function parseBackup(text:string):{data:DataState;assets:Asset[]} {
  const b=JSON.parse(text);if(b?.schemaVersion!==1||b?.data?.schemaVersion!==1||!Array.isArray(b.assets))throw new Error('备份格式或版本不受支持');
  validateDataState(b.data);
  const d=b.data as DataState;
  for(const key of ['enterprises','users','documents','rules','tasks','checks','evidence','judgments','findings','reports','audit'] as const){
    const list=d[key];if(!Array.isArray(list)||list.some(x=>!x||typeof x.id!=='string')||new Set(list.map(x=>x.id)).size!==list.length)throw new Error(`${key}记录缺失或 ID 重复`);
  }
  const has=(key:'tasks'|'checks'|'users'|'documents'|'enterprises'|'judgments'|'evidence',id:string)=>d[key].some(x=>x.id===id);
  if(d.tasks.some(t=>!has('enterprises',t.enterpriseId)||!has('users',t.executorId)||!has('users',t.reviewerId)||t.executorId===t.reviewerId)||d.checks.some(c=>!has('tasks',c.taskId)||!c.rule?.original||!has('documents',c.rule.documentId))||
    d.rules.some(r=>!has('documents',r.documentId)||!r.elements||!Array.isArray(r.reviews)||!Array.isArray(r.evidenceRequirements))||
    d.evidence.some(e=>!has('checks',e.taskCheckId)||!has('tasks',e.taskId)||!has('users',e.collectorId)||e.size>12*1024*1024||e.size<=0)||
    d.judgments.some(j=>!has('checks',j.taskCheckId)||!has('users',j.actorId)||!Array.isArray(j.evidenceIds)||j.evidenceIds.some(id=>!has('evidence',id)))||
    d.findings.some(f=>!has('judgments',f.judgmentId)||!has('checks',f.taskCheckId)||!has('users',f.ownerId)||!Array.isArray(f.history))||
    d.reports.some(r=>!has('tasks',r.taskId)||!r.snapshot?.task||!Array.isArray(r.snapshot.checks)||!Array.isArray(r.snapshot.audit)))
    throw new Error('备份含无效引用或不完整业务字段');
  const assets:Asset[]=b.assets.map((a:{key:string;mime:string;base64:string})=>{
    if(!a||typeof a.key!=='string'||typeof a.base64!=='string'||a.base64.length>17*1024*1024)throw new Error('附件格式或大小无效');
    const bytes=Uint8Array.from(atob(a.base64),c=>c.charCodeAt(0));if(bytes.length>12*1024*1024)throw new Error('附件超过12MB');return {key:a.key,blob:new Blob([bytes],{type:a.mime})};
  });
  if(new Set(assets.map(a=>a.key)).size!==assets.length||d.evidence.some(e=>e.assetKey&&!assets.some(a=>a.key===e.assetKey)))throw new Error('附件缺失或资源编号重复');
  return {data:d,assets};
}
