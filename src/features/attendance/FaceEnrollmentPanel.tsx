import { useEffect, useRef, useState } from "react";
import { api, apiConfigured } from "../../lib/api";
import { attachCamera, cameraError, stopCamera } from "./camera";
import { captureFaceDescriptor } from "./faceRecognition";

type Shift = { id: string; name: string; start_time: string; end_time: string; standard_minutes: number; break_minutes: number; grace_minutes: number; overtime_after: string; overtime_approval_required: boolean; active: boolean };
type Props = { employeeId: string; employeeName: string; canManage: boolean; canManageShifts?:boolean; canViewHistory?:boolean };
type Day = { workDate:string; summary:{netMs:number|null;regularMs:number|null;overtimeMs:number|null;status:string}; sessions:Array<{checkIn:string;checkOut:string|null}> };
const hours=(ms:number|null|undefined)=>ms==null?"—":`${(ms/3_600_000).toFixed(2)} h`;

export default function FaceEnrollmentPanel({ employeeId, employeeName, canManage, canManageShifts=false, canViewHistory=false }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [enrolled, setEnrolled] = useState<boolean | null>(null);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [shiftId, setShiftId] = useState("");
  const [history, setHistory] = useState<Day[]>([]);
  const [busy, setBusy] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [biometricReady,setBiometricReady]=useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!apiConfigured || !canManage) return;
    let active = true;
    void Promise.all([
      api.attendanceGet<{ enrolled: boolean }>(`/employees/${encodeURIComponent(employeeId)}/face-enrollment`),
      api.attendanceGet<{enabled:boolean}>("/status"),
      api.attendanceGet<{ shifts: Shift[] }>("/shifts"),
      canManageShifts?api.attendanceGet<{shift_id?:string|null}> (`/employees/${encodeURIComponent(employeeId)}/shift`):Promise.resolve({shift_id:null}),
      canViewHistory?api.attendanceGet<{days:Day[]}>(`/employees/${encodeURIComponent(employeeId)}/history`):Promise.resolve({days:[]}),
    ]).then(([face, biometric, shiftData, assignment, records]) => {
      if (!active) return;
      setEnrolled(face.enrolled);
      setBiometricReady(biometric.enabled);
      setShifts(shiftData.shifts);
      setShiftId(assignment.shift_id||"");
      setHistory(records.days.slice(0,5));
    }).catch(() => { if (active) setError("Enrollment or shift status could not be loaded."); });
    return () => { active = false; stopCamera(stream.current); };
  }, [employeeId,canManage,canManageShifts,canViewHistory]);

  const startCamera = async () => {
    setError(""); setMessage("");
    try {
      stopCamera(stream.current);
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user" } });
      if (!video.current) throw new Error("Camera preview is not ready.");
      await attachCamera(video.current, stream.current);
      setCameraReady(true);
    } catch (cause) { setError(cameraError(cause)); stopCamera(stream.current); stream.current = null; setCameraReady(false); }
  };
  const enroll = async () => {
    if (!video.current) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const { sessionId } = await api.attendancePost<{ sessionId: string }>("/verification-sessions", { employeeId, purpose: "enroll" });
      const descriptor = await captureFaceDescriptor(video.current);
      await api.attendancePost(`/employees/${encodeURIComponent(employeeId)}/face-enrollment`, { sessionId, descriptor });
      setEnrolled(true); setMessage(enrolled ? "Face registration replaced." : "Face registered.");
      stopCamera(stream.current); stream.current = null; setCameraReady(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Face registration failed."); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Remove face registration for ${employeeName}?`)) return;
    setBusy(true); setError(""); setMessage("");
    try { await api.attendanceDelete(`/employees/${encodeURIComponent(employeeId)}/face-enrollment`); setEnrolled(false); setMessage("Face registration removed."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Face registration could not be removed."); }
    finally { setBusy(false); }
  };
  const assignShift = async (next: string) => {
    setShiftId(next); setError("");
    if (!next) return;
    try { await api.attendancePut(`/employees/${encodeURIComponent(employeeId)}/shift`, { shiftId: next }); setMessage("Shift assignment saved."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Shift assignment failed."); }
  };

  useEffect(() => () => { stopCamera(stream.current); }, []);

  if (!apiConfigured) return <div className="mt-5 rounded-xl border border-amber-300/50 bg-amber-50 p-4 text-sm text-amber-800 dark:bg-amber-400/10 dark:text-amber-200">Face registration and attendance require the Novora backend. Browser demo mode is disabled for biometric data.</div>;
  if (!canManage) return null;
  return <section className="mt-6 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h4 className="font-semibold">Attendance setup</h4><p className="text-sm text-slate-500">Face registration: {enrolled === null ? "Loading" : enrolled ? "Registered" : "Not registered"}</p></div>
      {canManageShifts&&<label className="min-w-48 text-sm">Assigned shift
        <select className="input mt-1" value={shiftId} onChange={event => void assignShift(event.target.value)}>
          <option value="">General default</option>{shifts.filter(shift=>shift.active).map(shift=><option key={shift.id} value={shift.id}>{shift.name} · {shift.start_time}–{shift.end_time}</option>)}
        </select>
      </label>}
    </div>
    {canViewHistory&&<div className="mt-4"><h5 className="text-sm font-semibold">Recent attendance and overtime</h5>{history.length?<div className="mt-2 space-y-2">{history.map(day=><div key={day.workDate} className="grid grid-cols-4 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-white/[.04]"><span>{day.workDate}</span><span>{day.sessions.length} session(s)</span><span>Regular {hours(day.summary.regularMs)}</span><span>OT {hours(day.summary.overtimeMs)}</span></div>)}</div>:<p className="mt-1 text-xs text-slate-500">No live attendance history.</p>}</div>}
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className="btn-ghost" disabled={busy||!biometricReady} onClick={()=>void startCamera()}>{enrolled ? "Re-register face" : "Register face"}</button>
      {enrolled && <button type="button" className="btn-ghost text-rose-600" disabled={busy} onClick={()=>void remove()}>Remove face registration</button>}
      {cameraReady && <button type="button" className="btn-ghost" onClick={()=>{stopCamera(stream.current);stream.current=null;setCameraReady(false);}}>Stop camera</button>}
    </div>
    {!biometricReady&&<p className="mt-2 text-xs text-amber-600">Registration needs a valid local BIOMETRIC_ENCRYPTION_KEY and FACE_MATCH_THRESHOLD.</p>}
    <div className="mt-3 max-w-sm"><video ref={video} hidden={!cameraReady} className="aspect-video w-full rounded-xl bg-black object-cover" autoPlay muted playsInline />{cameraReady&&<button type="button" className="btn-primary mt-2" disabled={busy} onClick={()=>void enroll()}>{busy ? "Saving…" : enrolled ? "Save replacement face" : "Save face registration"}</button>}</div>
    {message && <p className="mt-3 text-sm text-emerald-600" role="status">{message}</p>}{error && <p className="mt-3 text-sm text-rose-600" role="alert">{error}</p>}
  </section>;
}
