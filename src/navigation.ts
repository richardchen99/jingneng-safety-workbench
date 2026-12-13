import { LayoutDashboard, ClipboardCheck, BookOpen, Files, ShieldAlert, FileChartColumn, GitBranch, Settings2 } from 'lucide-react';
export const navigation = [
  {path:'/dashboard',label:'工作台',icon:LayoutDashboard,group:'业务工作区'},
  {path:'/tasks',label:'查评任务',icon:ClipboardCheck,group:'业务工作区'},
  {path:'/knowledge',label:'细则知识',icon:BookOpen,group:'业务工作区'},
  {path:'/evidence',label:'证据中心',icon:Files,group:'业务工作区'},
  {path:'/findings',label:'隐患整改',icon:ShieldAlert,group:'业务工作区'},
  {path:'/reports',label:'报告中心',icon:FileChartColumn,group:'管理与支撑'},
  {path:'/audit',label:'审计追溯',icon:GitBranch,group:'管理与支撑'},
  {path:'/settings',label:'系统设置',icon:Settings2,group:'管理与支撑'}
];
