import type { Enterprise, User } from '../domain/types';
export const enterprises: Enterprise[] = [
  { id:'ent-1', name:'京能北川热电示范公司', shortName:'北川热电', industry:'燃煤', region:'华北区域', equipment:['锅炉','汽轮机','输煤系统','电气系统'] },
  { id:'ent-2', name:'京能云岭发电示范公司', shortName:'云岭发电', industry:'燃煤', region:'西北区域', equipment:['锅炉','汽轮机','输煤系统','电气系统'] },
  { id:'ent-3', name:'京能临港燃气示范公司', shortName:'临港燃气', industry:'燃气', region:'华东区域', equipment:['燃机','燃气系统','电气系统'] },
  { id:'ent-4', name:'京能新城能源示范公司', shortName:'新城能源', industry:'燃气', region:'华北区域', equipment:['燃机','燃气系统','电气系统'] },
  { id:'ent-5', name:'京能草原风电示范公司', shortName:'草原风电', industry:'风电', region:'北方区域', equipment:['风机','升压站','集电线路'] },
  { id:'ent-6', name:'京能山海风电示范公司', shortName:'山海风电', industry:'风电', region:'华东区域', equipment:['风机','升压站','集电线路'] },
  { id:'ent-7', name:'京能西坡光伏示范公司', shortName:'西坡光伏', industry:'光伏', region:'西北区域', equipment:['光伏阵列','逆变器','升压站'] },
  { id:'ent-8', name:'京能绿洲光伏示范公司', shortName:'绿洲光伏', industry:'光伏', region:'西北区域', equipment:['光伏阵列','逆变器','升压站'] }
];
const all = enterprises.map(e=>e.id);
export const users: User[] = [
  {id:'user-1', name:'赵明远', role:'管理人员', title:'集团安全管理', enterpriseIds:all},
  {id:'user-2', name:'李承安', role:'查评专家', title:'查评执行专家', enterpriseIds:all},
  {id:'user-3', name:'周知行', role:'查评专家', title:'独立复核专家', enterpriseIds:all},
  {id:'user-4', name:'陈思宁', role:'查评专家', title:'标准校对专家', enterpriseIds:all},
  {id:'user-5', name:'王建平', role:'整改负责人', title:'热电设备负责人', enterpriseIds:['ent-1','ent-2']},
  {id:'user-6', name:'刘晓青', role:'整改负责人', title:'燃气安全负责人', enterpriseIds:['ent-3','ent-4']},
  {id:'user-7', name:'孙维川', role:'整改负责人', title:'风电运维负责人', enterpriseIds:['ent-5','ent-6']},
  {id:'user-8', name:'郭雨禾', role:'整改负责人', title:'光伏运维负责人', enterpriseIds:['ent-7','ent-8']}
];
