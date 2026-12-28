const MINUTE = 60_000;
const DAY = 86_400_000;
const asMs = value => value instanceof Date ? value.getTime() : typeof value === 'string' ? Date.parse(value) : NaN;
const validClock = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
const indiaDate = (value = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Kolkata', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date(value));
const clockMinutes = clock => Number(clock.slice(0,2)) * 60 + Number(clock.slice(3));
const shiftLength = shift => validClock(shift?.startTime) && validClock(shift?.endTime) ? (clockMinutes(shift.endTime)-clockMinutes(shift.startTime)+1440)%1440 : 0;
const validMinutes = (value,min,max=1440) => Number.isSafeInteger(value) && value >= min && value <= max;

export function validateShift(shift) {
  if (!shift || typeof shift.name !== 'string' || !shift.name.trim() || !shiftLength(shift)) return 'Provide a name and distinct valid start/end times.';
  if (shift.standardMinutes != null && !validMinutes(shift.standardMinutes,1,shiftLength(shift))) return 'Standard minutes must fit within scheduled shift length.';
  if (shift.breakMinutes != null && !validMinutes(shift.breakMinutes,0,shiftLength(shift))) return 'Break minutes must fit within scheduled shift length.';
  if (shift.standardMinutes + shift.breakMinutes > shiftLength(shift)) return 'Standard and break minutes exceed scheduled shift length.';
  if (!['standard','shift_end','disabled'].includes(shift.overtimeAfter)) return 'Choose a valid overtime rule.';
  return null;
}

export function shiftWorkDate(shift, checkIn, timezone = 'Asia/Kolkata') {
  const date = new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(checkIn));
  if (!shiftLength(shift) || clockMinutes(shift.endTime) > clockMinutes(shift.startTime)) return date;
  const parts = new Intl.DateTimeFormat('en-GB',{timeZone:timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(checkIn));
  const localMinutes = Number(parts.find(p=>p.type==='hour').value)*60 + Number(parts.find(p=>p.type==='minute').value);
  return localMinutes < clockMinutes(shift.endTime) ? new Date(Date.parse(date)-DAY).toISOString().slice(0,10) : date;
}

export function shiftSnapshot(shift, workDate, timezone = 'Asia/Kolkata') {
  if (!shift || !validDate(workDate)) return null;
  const start = Date.parse(`${workDate}T${shift.startTime}:00+05:30`);
  const length = shiftLength(shift);
  return { id:String(shift.id),name:shift.name,startTime:shift.startTime,endTime:shift.endTime,workDate,timezone,
    scheduledStart:new Date(start).toISOString(),scheduledEnd:new Date(start+length*MINUTE).toISOString(),
    standardMinutes:shift.standardMinutes,breakMinutes:shift.breakMinutes,graceMinutes:shift.graceMinutes,
    overtimeAfter:shift.overtimeAfter,overtimeApprovalRequired:shift.overtimeApprovalRequired };
}

function mergeIntervals(intervals) {
  const merged=[];
  for (const interval of intervals.sort((a,b)=>a[0]-b[0])) {
    const last=merged.at(-1);
    if (last && interval[0] <= last[1]) last[1]=Math.max(last[1],interval[1]);
    else merged.push([...interval]);
  }
  return merged;
}

export function summarizeDay(rows, now = Date.now()) {
  const sorted=[...rows].sort((a,b)=>asMs(a.check_in)-asMs(b.check_in));
  const first=sorted[0];
  const shift=first?.shift_snapshot || null;
  const pending=sorted.some(row=>!row.check_out);
  const intervals=sorted.map(row=>[asMs(row.check_in),row.check_out?asMs(row.check_out):Number(now)]);
  const invalid=intervals.some(([a,b])=>!Number.isFinite(a)||!Number.isFinite(b)||b<a);
  const merged=invalid?[]:mergeIntervals(intervals);
  const gross=invalid?null:merged.reduce((sum,[a,b])=>sum+b-a,0);
  const base={workDate:first?.work_date||null,shift,sessions:sorted.map(({check_in,check_out})=>({checkIn:check_in,checkOut:check_out})),totalMs:gross,breakMs:null,netMs:null,regularMs:null,overtimeMs:null,status:'not_configured',provisional:pending};
  if(!first)return {...base,status:'no_attendance'};
  if(invalid)return {...base,status:'invalid_attendance'};
  if(pending)return {...base,status:'pending'};
  if(!shift || sorted.some(row=>JSON.stringify(row.shift_snapshot)!==JSON.stringify(shift)) || validateShift({
    name:shift.name,startTime:shift.startTime,endTime:shift.endTime,standardMinutes:shift.standardMinutes,breakMinutes:shift.breakMinutes,overtimeAfter:shift.overtimeAfter
  })) return base;
  if(shift.overtimeAfter==='disabled') return {...base,breakMs:Math.min(gross,shift.breakMinutes*MINUTE),netMs:Math.max(0,gross-shift.breakMinutes*MINUTE),regularMs:Math.max(0,gross-shift.breakMinutes*MINUTE),overtimeMs:0,status:'not_required'};
  const breakMs=Math.min(gross,shift.breakMinutes*MINUTE);
  const netMs=gross-breakMs;
  let regularMs;
  if(shift.overtimeAfter==='standard') regularMs=Math.min(netMs,shift.standardMinutes*MINUTE);
  else {
    const end=Date.parse(shift.scheduledEnd);
    const beforeEnd=merged.reduce((sum,[a,b])=>sum+Math.max(0,Math.min(b,end)-a),0);
    regularMs=Math.max(0,beforeEnd-breakMs);
  }
  const overtimeMs=Math.max(0,netMs-regularMs);
  return {...base,breakMs,netMs,regularMs,overtimeMs,status:'calculated'};
}

export function summarizeWorkdays(rows, now = Date.now()) {
  const groups=new Map();
  for(const row of rows){const key=`${row.employee_id}|${row.work_date}`;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
  return [...groups.values()].map(group=>summarizeDay(group,now));
}

export { MINUTE, shiftLength, clockMinutes, validDate, indiaDate };
