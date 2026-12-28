import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Clock3, ScanFace, ShieldAlert } from "lucide-react";
import { api, apiConfigured } from "../lib/api";
import { useData } from "../lib/store";
import { Card, PageHeader } from "../components/ui";
import { attachCamera, cameraError, stopCamera } from "../features/attendance/camera";
import { captureFaceDescriptor } from "../features/attendance/faceRecognition";

type Employee = { id:string;name:string;title:string;department_id:string|null;enrolled:boolean;shift_id:string|null;shift_name:string|null };
type Day = { employeeId:string;employeeName:string;workDate:string;sessions:Array<{checkIn:string;checkOut:string|null}>;summary:{totalMs:number|null;breakMs:number|null;netMs:number|null;regularMs:number|null;overtimeMs:number|null;status:string;provisional:boolean} };
type Today = { date:string;employees:Array<{id:string;name:string;departmentId:string|null;onLeave:boolean;present:boolean;day:Day|null}>;days:Day[] };
const hours=(ms:number|null|undefined)=>ms==null?"—":`${(ms/3_600_000).toFixed(2)} h`;
const time=(value:string|null|undefined)=>value?new Date(value).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit"}):"—";

export default function FaceAttendance() {
  const { db } = useData();
  const video=useRef<HTMLVideoElement>(null);
  const stream=useRef<MediaStream|null>(null);
  const [employees,setEmployees]=useState<Employee[]>([]);
  const [selected,setSelected]=useState("");
  const [today,setToday]=useState<Today|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [manualReason,setManualReason]=useState("");
  const [cameraReady,setCameraReady]=useState(false);
  const [biometricReady,setBiometricReady]=useState(false);
  const employee=employees.find(item=>item.id===selected);
  const employeeDay=today?.days.find(item=>item.employeeId===selected);
  const open=employeeDay?.sessions.some(session=>!session.checkOut)??false;
  const department=useMemo(()=>db.departments.find(item=>item.id===employee?.department_id)?.name||"Department not assigned",[db.departments,employee?.department_id]);

  const refresh=async()=>{
    const [list,records,status]=await Promise.all([api.attendanceGet<{employees:Employee[]}>("/employees"),api.attendanceGet<Today>("/today"),api.attendanceGet<{enabled:boolean}>("/status")]);
    setEmployees(list.employees);setToday(records);setBiometricReady(status.enabled);
    if(!selected&&list.employees.length)setSelected(list.employees[0].id);
  };
  useEffect(()=>{if(!apiConfigured)return;void refresh().catch(cause=>setError(cause instanceof Error?cause.message:"Attendance data could not be loaded."));return()=>stopCamera(stream.current);},[]);

  const start=async()=>{
    setError("");setMessage("");
    try{stopCamera(stream.current);stream.current=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:"user"}});if(!video.current)throw new Error("Camera preview is unavailable.");await attachCamera(video.current,stream.current);setCameraReady(true);}
    catch(cause){stopCamera(stream.current);stream.current=null;setCameraReady(false);setError(cameraError(cause));}
  };
  const stop=()=>{stopCamera(stream.current);stream.current=null;setCameraReady(false);};
  const record=async(action:"CHECK_IN"|"CHECK_OUT",manual=false)=>{
    if(!employee)return;setBusy(true);setError("");setMessage("");
    try{
      if(manual){await api.attendancePost("/manual",{employeeId:employee.id,action,reason:manualReason});setManualReason("");}
      else{
        if(!biometricReady)throw new Error("Face attendance is unavailable. Configure the biometric encryption key and valid threshold in the local backend environment.");
        if(!cameraReady||!video.current)throw new Error("Start the camera and wait for the live preview.");
        const {sessionId}=await api.attendancePost<{sessionId:string}>("/verification-sessions",{employeeId:employee.id,purpose:"attendance",action});
        const descriptor=await captureFaceDescriptor(video.current);
        await api.attendancePost(`/verification-sessions/${encodeURIComponent(sessionId)}/verify`,{descriptor});
      }
      setMessage(manual?"Manual attendance recorded and audited.":"Face verified. Attendance recorded.");stop();await refresh();
    }catch(cause){setError(cause instanceof Error?cause.message:"Attendance could not be recorded.");}
    finally{setBusy(false);}
  };

  if(!apiConfigured)return <div><PageHeader title="Face Attendance" subtitle="Live Novora backend is required."/><Card><p>Biometric operations are disabled in browser-only demo mode. Set VITE_API_URL to the local Novora API.</p></Card></div>;
  return <div>
    <PageHeader title="Face Attendance" subtitle="Verify an employee, then record attendance in Novora." />
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(340px,.9fr)]">
      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">Select employee<select className="input mt-1" value={selected} onChange={event=>setSelected(event.target.value)}><option value="">Choose employee</option>{employees.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-white/[.04]"><span className="text-slate-400">Today · </span>{today?.date||"Loading"}<div className="mt-1 font-semibold">{employee?.shift_name||"General default shift"}</div></div>
        </div>
        {employee&&<div className="mt-4 flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><div className="rounded-xl bg-brand-500/10 p-3 text-brand-500"><ScanFace size={22}/></div><div className="min-w-0 flex-1"><div className="font-semibold">{employee.name}</div><div className="text-sm text-slate-500">{employee.title||"Employee"} · {department}</div></div><span className={`chip ${employee.enrolled?"bg-emerald-100 text-emerald-700":"bg-amber-100 text-amber-700"}`}>{employee.enrolled?"Face registered":"Enrollment needed"}</span></div>}
        <div className="mt-4 overflow-hidden rounded-2xl bg-slate-950">
          <video ref={video} className="aspect-video w-full object-cover" autoPlay muted playsInline />
          {!cameraReady&&<div className="pointer-events-none absolute -mt-[calc(56.25%)] flex w-full items-center justify-center text-sm text-white/70"><Camera size={18} className="mr-2"/>Camera preview will appear here</div>}
        </div>
        <div className="mt-4 flex flex-wrap gap-2"><button className="btn-ghost" disabled={busy} onClick={()=>void start()}><Camera size={16}/>Start camera</button><button className="btn-ghost" onClick={stop}>Stop camera</button>
          <button className="btn-primary" disabled={!employee||!employee.enrolled||!biometricReady||busy} onClick={()=>void record(open?"CHECK_OUT":"CHECK_IN")}><ScanFace size={16}/>{busy?"Verifying…":open?"Verify & check out":"Verify & check in"}</button>
        </div>
        {employeeDay&&<div className="mt-5 grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-slate-50 p-3 dark:bg-white/[.04]"><div className="text-xs text-slate-400">First check-in</div><strong>{time(employeeDay.sessions[0]?.checkIn)}</strong></div><div className="rounded-xl bg-slate-50 p-3 dark:bg-white/[.04]"><div className="text-xs text-slate-400">Working hours</div><strong>{hours(employeeDay.summary.netMs??employeeDay.summary.totalMs)}</strong></div><div className="rounded-xl bg-slate-50 p-3 dark:bg-white/[.04]"><div className="text-xs text-slate-400">Regular / overtime</div><strong>{hours(employeeDay.summary.regularMs)} / {hours(employeeDay.summary.overtimeMs)}</strong></div></div>}
        {message&&<p className="mt-3 text-sm text-emerald-600" role="status">{message}</p>}{error&&<p className="mt-3 text-sm text-rose-600" role="alert">{error}</p>}
        <p className="mt-4 flex gap-2 text-xs text-amber-700 dark:text-amber-300"><ShieldAlert size={16} className="shrink-0"/>Liveness protection has not been verified. Photo and screen spoofing remain possible; this local integration is not production ready.</p>
      </Card>
      <div className="space-y-5">
        <Card><div className="mb-3 flex items-center gap-2"><Clock3 size={18}/><h2 className="font-bold">Today’s attendance</h2></div>{today?.employees.filter(item=>item.present||item.onLeave).length?today.employees.filter(item=>item.present||item.onLeave).map(item=><div key={item.id} className="flex items-center justify-between border-b border-slate-100 py-3 text-sm last:border-0 dark:border-slate-800"><div><strong>{item.name}</strong><div className="text-xs text-slate-400">{item.onLeave?"On leave":item.day?.sessions.length?`${item.day.sessions.length} session(s)`:"Present"}</div></div><div className="text-right"><div>{hours(item.day?.summary.netMs??item.day?.summary.totalMs)}</div><div className="text-xs text-slate-400">OT {hours(item.day?.summary.overtimeMs)}</div></div></div>):<p className="text-sm text-slate-500">No attendance recorded today.</p>}</Card>
        <Card><h2 className="font-bold">Manual attendance fallback</h2><p className="mt-1 text-sm text-slate-500">Authorized operators can record a correction with a required reason.</p><textarea className="input mt-3 min-h-20" value={manualReason} onChange={event=>setManualReason(event.target.value)} placeholder="Reason for manual attendance"/><div className="mt-3 flex gap-2"><button className="btn-ghost" disabled={!employee||manualReason.trim().length<3||busy} onClick={()=>void record(open?"CHECK_OUT":"CHECK_IN",true)}>{open?"Manual check-out":"Manual check-in"}</button></div></Card>
      </div>
    </div>
  </div>;
}
