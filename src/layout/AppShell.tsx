import { useState } from 'react';
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom';
import { Search, ChevronDown, Bell, Menu, X, ShieldCheck, ArrowUpRight } from 'lucide-react';
import { navigation } from '../navigation';
import { useWorkbench } from '../state/WorkbenchProvider';
import { visibleTasks, visibleFindings } from '../state/selectors';
import { Button, Modal, Badge } from '../components/ui';
export function AppShell(){
  const {data,actor,setActor,persistent}=useWorkbench();const location=useLocation();const [mobile,setMobile]=useState(false);const [search,setSearch]=useState('');const [role,setRole]=useState(false);const [alerts,setAlerts]=useState(false);
  const active=navigation.find(n=>location.pathname.startsWith(n.path));const tasks=visibleTasks(data,actor);const findings=visibleFindings(data,actor).filter(f=>f.status!=='已闭环');
  const hits=search.trim()?[
    ...tasks.filter(t=>`${t.name}${t.code}`.includes(search)).map(t=>({id:t.id,title:t.name,meta:t.code,path:`/tasks/${t.id}/workbench`})),
    ...data.rules.filter(r=>`${r.title}${r.original}${r.code}`.includes(search)).slice(0,8).map(r=>({id:r.id,title:r.title,meta:r.code,path:`/knowledge?id=${r.id}`})),
    ...findings.filter(f=>`${f.title}${f.code}${f.description}`.includes(search)).map(f=>({id:f.id,title:f.title,meta:f.code,path:`/findings?id=${f.id}`}))].slice(0,10):[];
  return <div className="app-shell"><a href="#main-content" className="skip-link">跳到主内容</a>{mobile&&<div className="sidebar-scrim" onClick={()=>setMobile(false)}/>}
    <aside className={`sidebar ${mobile?'open':''}`}><Link className="brand" to="/dashboard" onClick={()=>setMobile(false)}><span className="brand-symbol">京</span><span><strong>京能集团</strong><small>安全查评中台</small></span></Link><Button className="mobile-close" variant="ghost" onClick={()=>setMobile(false)} aria-label="关闭导航"><X size={20}/></Button>
      <div className="workspace-label"><span className="live-dot"/> 安全评价 · 企业工作区</div>
      <nav aria-label="主导航">{navigation.map((n,i)=><div key={n.path}>{(i===0||n.group!==navigation[i-1].group)&&<div className="nav-group">{n.group}</div>}<NavLink to={n.path} onClick={()=>{setMobile(false);setSearch('');}} className={({isActive})=>`nav-item ${isActive?'active':''}`}><n.icon size={19}/><span>{n.label}</span>{n.path==='/findings'&&findings.length>0&&<small>{findings.length}</small>}</NavLink></div>)}</nav>
      <div className="sidebar-bottom"><ShieldCheck size={20}/><div><strong>依据可追溯 · 判断可复核</strong><small>标准驱动的安全查评闭环</small></div></div><div className="sidebar-version">JN SAFETY WORKBENCH <span>V1.0</span></div>
    </aside><div className="shell-right"><header className="topbar"><div className="breadcrumb"><Button className="mobile-menu" variant="ghost" onClick={()=>setMobile(true)} aria-label="打开导航"><Menu size={20}/></Button><span>企业工作区</span><i>/</i><b>{active?.label??'工作台'}</b></div>
      <div className="topbar-right"><div className="global-search"><Search size={16}/><input aria-label="全局搜索" placeholder="搜索任务、细则、隐患…" value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<button aria-label="清空搜索" onClick={()=>setSearch('')}><X size={14}/></button>}{search&&<div className="search-results">{hits.length?hits.map(h=><Link key={h.id} to={h.path} onClick={()=>setSearch('')}><b>{h.title}</b><small>{h.meta} <ArrowUpRight size={12}/></small></Link>):<p>未找到相关记录</p>}</div>}</div><span className="demo-label">演示工作区 · 示例数据</span><Button variant="ghost" aria-label="查看待办提醒" onClick={()=>setAlerts(true)}><Bell size={19}/><span className="notification-dot"/></Button><button className="user-trigger" onClick={()=>setRole(true)}><span className="avatar">{actor.name.slice(0,1)}</span><span><b>{actor.name}</b><small>{actor.role}</small></span><ChevronDown size={14}/></button></div></header>
      {!persistent&&<div className="storage-banner" role="status">当前为临时会话模式，数据未持久保存。可在系统设置中导出备份。</div>}
      <main id="main-content" className="main-content" key={location.pathname}><Outlet/></main><footer className="app-footer"><span>京能 · 安全查评中台</span><span>标准有据，过程留痕，风险闭环</span></footer>
    </div>{role&&<Modal title="切换演示人员" onClose={()=>setRole(false)}><p className="muted">切换后显示对应企业范围与业务动作。</p><div className="role-list">{data.users.map(u=><button key={u.id} className={actor.id===u.id?'selected':''} onClick={()=>{setActor(u.id);setRole(false);}}><span className="avatar">{u.name[0]}</span><div><strong>{u.name}</strong><small>{u.title}</small></div><Badge>{u.role}</Badge></button>)}</div></Modal>}
    {alerts&&<Modal title="我的待办提醒" onClose={()=>setAlerts(false)}>{tasks.filter(t=>t.executorId===actor.id||t.reviewerId===actor.id).slice(0,5).map(t=><Link key={t.id} className="todo-link" to={`/tasks/${t.id}/workbench`} onClick={()=>setAlerts(false)}><ClipboardIcon/><div><b>{t.name}</b><small>截止 {t.dueDate} · 进入查评</small></div><ArrowUpRight size={16}/></Link>)}{findings.slice(0,4).map(f=><Link key={f.id} className="todo-link" to={`/findings?id=${f.id}`} onClick={()=>setAlerts(false)}><ShieldCheck size={18}/><div><b>{f.title}</b><small>{f.code} · {f.status}</small></div><Badge>{f.risk}</Badge></Link>)}</Modal>}
  </div>;
}
function ClipboardIcon(){return <ShieldCheck size={18}/>;}
