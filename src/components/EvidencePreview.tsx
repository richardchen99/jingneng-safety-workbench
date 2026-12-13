import { useEffect, useState } from 'react';
import type { Evidence } from '../domain/types';
import { getAsset } from '../storage/database';
import { Button, Badge, Modal, formatDate } from './ui';
import { download } from '../lib/exporters';
export function EvidencePreview({evidence,onClose}:{evidence:Evidence;onClose:()=>void}){
  const [url,setUrl]=useState('');const [blob,setBlob]=useState<Blob>();const [missing,setMissing]=useState(false);
  useEffect(()=>{let live=true;let objectUrl='';if(evidence.assetKey)getAsset(evidence.assetKey).then(b=>{if(live){if(b){objectUrl=URL.createObjectURL(b);setUrl(objectUrl);setBlob(b);}else setMissing(true);}});return()=>{live=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};},[evidence.id]);
  return <Modal title={`${evidence.code} · 证据预览`} onClose={onClose} wide footer={<Button disabled={!blob&&!evidence.contentText} onClick={()=>download(evidence.fileName,blob??new Blob([evidence.contentText],{type:evidence.mime}))}>下载材料</Button>}>
    <div className="detail-meta"><Badge>{evidence.mime}</Badge><span>{evidence.fileName}</span><span>{formatDate(evidence.collectedAt)}</span></div><p className="callout">{evidence.description}</p>
    {evidence.contentText?<pre className="evidence-text">{evidence.contentText}</pre>:missing?<p className="callout danger">附件不可读取，请重新补充材料。</p>:url&&evidence.mime.startsWith('image/')?<img className="evidence-image" src={url} alt={evidence.fileName}/>:url&&evidence.mime==='application/pdf'?<iframe className="pdf-preview" title={evidence.fileName} src={url}/>:<p className="muted">此文件暂无文本解析结果，专家可下载后人工核验。</p>}
  </Modal>;
}
