import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Asset, DataState } from '../domain/types';
import type { Command } from '../domain/workflow';
import { createSeed } from '../mock/seed';
import { readState, saveState, cacheAssets } from '../storage/database';
import { mockGateway } from '../api/mockGateway';
import { validateDataState } from '../storage/validation';
type Notice={id:number;message:string;error:boolean};
function useStore(){
  const [data,setData]=useState<DataState>(()=>createSeed());const [ready,setReady]=useState(false);const [busy,setBusy]=useState(false);const [persistent,setPersistent]=useState(true);
  const [actorId,setActorId]=useState(()=>{try{return localStorage.getItem('jn-actor')??'user-2';}catch{return 'user-2';}});
  const [notices,setNotices]=useState<Notice[]>([]);const ref=useRef(data);const lock=useRef(false);const persistence=useRef(true);
  const notify=(message:string,error=false)=>{const id=Date.now()+Math.random();setNotices(n=>[...n,{id,message,error}]);setTimeout(()=>setNotices(n=>n.filter(x=>x.id!==id)),5000);};
  useEffect(()=>{let live=true;(async()=>{try{const saved=await readState();if(saved)validateDataState(saved);const next=saved??ref.current;if(!saved)await saveState(next);if(live){ref.current=next;setData(next);}}catch{if(live){persistence.current=false;setPersistent(false);}}finally{if(live)setReady(true);}})();return()=>{live=false;};},[]);
  const actor=data.users.find(u=>u.id===actorId)??data.users.find(u=>u.role==='查评专家')??data.users[0];
  const setActor=(id:string)=>{if(lock.current)return;if(!data.users.some(u=>u.id===id))return;setActorId(id);try{localStorage.setItem('jn-actor',id);}catch{}notify('已切换演示人员视角');};
  const commit=async(next:DataState,assets:Asset[]=[],replace=false)=>{
    if(persistence.current)await saveState(next,assets,replace);cacheAssets(assets);ref.current=next;setData(next);
  };
  const dispatch=async(command:Command,assets:Asset[]=[])=>{
    if(lock.current||!ready)return false;lock.current=true;setBusy(true);
    try{const result=await mockGateway(ref.current,command,actor);if(!result.ok){notify(result.error.message,true);return false;}await commit(result.data,assets);notify('已保存，相关业务记录已同步');return true;}
    catch(error){notify(`保存失败：${error instanceof Error?error.message:'请重试'}。当前填写内容已保留。`,true);return false;}
    finally{lock.current=false;setBusy(false);}
  };
  const restore=async(next:DataState,assets:Asset[]=[])=>{
    if(lock.current)return false;lock.current=true;setBusy(true);try{await commit(next,assets,true);notify('演示数据已替换');return true;}catch{notify('数据替换失败，原数据保留',true);return false;}finally{lock.current=false;setBusy(false);}
  };
  return {data,actor,setActor,dispatch,notify,busy,persistent,ready,notices,restore,reset:()=>restore(createSeed())};
}
type Store=ReturnType<typeof useStore>;
const Context=createContext<Store|null>(null);
export function WorkbenchProvider({children}:{children:ReactNode}){const store=useStore();return <Context.Provider value={store}>{store.ready?children:<div className="loading-screen"><div className="brand-symbol">京</div><h2>京能 · 安全查评中台</h2><p>正在准备演示工作区…</p></div>}<div className="toast-stack" aria-live="polite">{store.notices.map(n=><div key={n.id} className={`toast ${n.error?'toast-error':''}`}>{n.message}</div>)}</div></Context.Provider>;}
export function useWorkbench(){const store=useContext(Context);if(!store)throw new Error('WorkbenchProvider缺失');return store;}
