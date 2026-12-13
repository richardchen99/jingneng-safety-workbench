import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { WorkbenchProvider } from './state/WorkbenchProvider';
import { AppShell } from './layout/AppShell';
import Dashboard from './pages/Dashboard';
import Tasks from './pages/Tasks';
import AssessmentWorkbench from './pages/AssessmentWorkbench';
import Knowledge from './pages/Knowledge';
import Evidence from './pages/Evidence';
import Findings from './pages/Findings';
import Reports from './pages/Reports';
import Audit from './pages/Audit';
import Settings from './pages/Settings';
export default function App(){return <WorkbenchProvider><HashRouter><Routes><Route element={<AppShell/>}><Route index element={<Navigate to="/dashboard" replace/>}/><Route path="/dashboard" element={<Dashboard/>}/><Route path="/tasks" element={<Tasks/>}/><Route path="/tasks/:id/workbench" element={<AssessmentWorkbench/>}/><Route path="/knowledge" element={<Knowledge/>}/><Route path="/evidence" element={<Evidence/>}/><Route path="/findings" element={<Findings/>}/><Route path="/reports" element={<Reports/>}/><Route path="/audit" element={<Audit/>}/><Route path="/settings" element={<Settings/>}/><Route path="*" element={<Navigate to="/dashboard" replace/>}/></Route></Routes></HashRouter></WorkbenchProvider>;}
