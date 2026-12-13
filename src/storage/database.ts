import type { Asset, DataState } from '../domain/types';
let database:Promise<IDBDatabase>|undefined;
function db(){
  if(!database)database=new Promise((resolve,reject)=>{
    const request=indexedDB.open('jingneng-safety-workbench',1);
    request.onupgradeneeded=()=>{request.result.createObjectStore('state');request.result.createObjectStore('assets');};
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);request.onblocked=()=>reject(new Error('存储被其他窗口阻塞'));
  });
  return database;
}
export async function readState():Promise<DataState|undefined>{
  const database=await db();return new Promise((resolve,reject)=>{const r=database.transaction('state').objectStore('state').get('current');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
}
export async function saveState(data:DataState, assets:Asset[]=[], replace=false) {
  const database=await db();return new Promise<void>((resolve,reject)=>{
    const tx=database.transaction(['state','assets'],'readwrite');tx.objectStore('state').put(data,'current');
    if(replace)tx.objectStore('assets').clear();
    assets.forEach(a=>tx.objectStore('assets').put(a.blob,a.key));
    tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error??new Error('业务数据未保存'));
  });
}
export async function readAsset(key:string):Promise<Blob|undefined>{
  const database=await db();return new Promise((resolve,reject)=>{const r=database.transaction('assets').objectStore('assets').get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
}
const temporary=new Map<string,Blob>();
export function cacheAssets(assets:Asset[]){assets.forEach(a=>temporary.set(a.key,a.blob));}
export async function getAsset(key:string){return temporary.get(key)??await readAsset(key).catch(()=>undefined);}
