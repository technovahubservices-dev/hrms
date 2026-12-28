import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftSnapshot, shiftWorkDate, summarizeDay, validateShift } from '../services/overtime.js';

const shift={id:'test-general',name:'General',startTime:'09:00',endTime:'18:00',standardMinutes:480,breakMinutes:30,graceMinutes:10,overtimeAfter:'standard',overtimeApprovalRequired:true};
const row=(start,end,snapshot=shiftSnapshot(shift,'2026-12-26'))=>({employee_id:'synthetic-1',work_date:'2026-12-26',check_in:`2026-12-26T${start}:00+05:30`,check_out:end?`2026-12-26T${end}:00+05:30`:null,shift_snapshot:snapshot});

test('validates configured shift rules and rejects invalid clock or overtime values',()=>{
  assert.equal(validateShift(shift),null);
  assert.match(validateShift({...shift,startTime:'18:00'}),/distinct valid/);
  assert.match(validateShift({...shift,breakMinutes:100}),/exceed/);
  assert.match(validateShift({...shift,overtimeAfter:'unknown'}),/overtime rule/);
});

test('reuses Starlit duration policy: 10 hours less 30 minute break gives 8 regular and 1.5 overtime',()=>{
  const result=summarizeDay([row('09:00','19:00')]);
  assert.equal(result.totalMs,10*60*60_000);
  assert.equal(result.breakMs,30*60_000);
  assert.equal(result.netMs,9.5*60*60_000);
  assert.equal(result.regularMs,8*60*60_000);
  assert.equal(result.overtimeMs,1.5*60*60_000);
});

test('multiple and overlapping sessions merge once and deduct one daily break',()=>{
  const result=summarizeDay([row('09:00','14:00'),row('13:00','19:30')]);
  assert.equal(result.totalMs,10.5*60*60_000);
  assert.equal(result.breakMs,30*60_000);
  assert.equal(result.overtimeMs,2*60*60_000);
});

test('open sessions remain provisional and do not publish overtime',()=>{
  const result=summarizeDay([row('09:00',null)],Date.parse('2026-12-26T19:00:00+05:30'));
  assert.equal(result.status,'pending');
  assert.equal(result.overtimeMs,null);
});

test('overnight re-entry before shift end uses prior work date',()=>{
  const night={...shift,startTime:'20:00',endTime:'08:00',standardMinutes:480,breakMinutes:60};
  assert.equal(shiftWorkDate(night,'2026-12-27T02:00:00+05:30'),'2026-12-26');
});

test('shift snapshots retain the policy used for that workday',()=>{
  const snapshot=shiftSnapshot(shift,'2026-12-26');
  const changed={...shift,standardMinutes:420,breakMinutes:0};
  assert.equal(snapshot.standardMinutes,480);
  assert.equal(changed.standardMinutes,420);
  assert.equal(snapshot.breakMinutes,30);
});
