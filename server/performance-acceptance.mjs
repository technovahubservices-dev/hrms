// Opt-in local integration exercise. Preserves the synthetic cycle, fixtures and review.
if(!process.argv.includes('--synthetic'))throw Error('Explicit --synthetic required.')
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const api='http://localhost:4000/api/'
async function login(email,password){
 const r=await fetch(api+'auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password})})
 assert.equal(r.status,200)
 return (await r.json()).token
}
const admin=await login('admin@novora.app','admin123'),worker=await login('rohan@novora.app','employee123'),manager=await login('aarav@novora.app','manager123'),peer=await login('ananya@novora.app','employee123')
async function call(token,path='',body,expected=200,method=body?'POST':'GET'){
 const r=await fetch(api+(path.startsWith('!')?path.slice(1):'performance'+path),{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)})
 const data=r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer())
 if(r.status!==expected)throw Error(path+' '+r.status+' expected '+expected+' '+(data.error||''))
 return data
}
const initial=await call(admin)
console.log('Visible employees and reviews',initial.employees.length,initial.reviews.length)

assert.equal((await call(admin,'!health')).database,'hrms')
assert.equal(initial.employees.find(e=>e.id==='e6')?.manager_id,'e2')
const name='QA '+randomUUID().slice(0,8),employeeIds=['e6']
const start='2026-10-01',due='2026-11-30',end='2026-12-31'
const cycle={name,kind:'Quarterly',employeeIds,start,end,goalDeadline:due,selfDeadline:end,managerDeadline:end,hrDeadline:end}
await call(worker,'/cycles',cycle,403)
const {id:cycleId}=await call(admin,'/cycles',cycle)
console.log('cycle',name,cycleId)
const patch=(token,url,version,data,expected=200)=>call(token,url,{version,...data},expected,'PATCH')
await patch(admin,'/cycles/'+cycleId,1,{status:'active'})
const metric={name,baseline:0,target:50,method:'higher',direction:'higher',unit:'Number',frequency:'Monthly',category:'cat-0'}
const {id:kpiId}=await call(admin,'/library',{...metric,kind:'kpi',source:'QA only'})
const spec={...metric,kpiId,weight:25,priority:'Normal',type:'Individual',name:name+' template'}
const {id:templateId}=await call(admin,'/library',{...spec,kind:'template'})
const goal={...spec,cycleId,start,due,templateId,employeeIds}
await call(worker,'/goals',goal,403)
await call(manager,'/goals',{...goal,employeeIds:['e1']},403)
const create=async(token,fields)=>(await call(token,'/goals',{...goal,...fields})).ids[0]
const a=await create(admin,{name:name+' company',type:'Company',company:true})
const b=await create(admin,{name:name+' department',type:'Department',departmentIds:['d5'],parentId:a})
const g=await create(manager,{name:name+' individual',weight:50,parentId:b})
await call(manager,'/goals',{...goal,name:name+' individual'},409)
await patch(admin,'/goals/'+a,1,{action:'revise',note:'Cycle test',target:50,weight:25,parentId:g},422)
console.log('company, department, individual, KPI, template, cycle and duplicate protection passed')
for(const id of [a,b,g]){
const url='/goals/'+id
let version=1
async function step(token,action,extra={}){
 await patch(token,url,version,{action,note:'Synthetic '+action,...extra})
 version++
}
if(id===g)await step(manager,'revise',{weight:50,target:60,parentId:b})
await step(manager,'assign')
await patch(peer,url,version,{action:'ack'},403)
await step(worker,'ack')
await step(worker,'start')
await step(worker,'progress',{frequency:'Weekly',actual:30,blockers:'None',evidence:'Synthetic fixture',next:'Review'})
await step(worker,'submit')
await step(manager,'review')
await patch(worker,url,version,{action:'complete'},403)
if(id===g){
 await step(manager,'reject');await step(worker,'start')
 await step(worker,'progress',{frequency:'Custom',actual:36})
 await step(worker,'submit');await step(manager,'review')
}
await step(manager,'complete')
}
const mine=(await call(worker)).goals.filter(x=>x.cycleId===cycleId)
assert.equal(mine.length,3);assert.equal(mine.reduce((n,x)=>n+x.result.weighted,0),60)
assert.equal(mine.find(x=>x.id===g).originalTarget,50)
assert.equal((await call(peer)).goals.some(x=>x.id===g),false)
console.log('acknowledgment, progress, rejection, revisions, approvals, ownership and weighted scores passed')
const {id:review}=await call(worker,'/reviews',{cycleId,note:'Synthetic self-assessment'})
const url='/reviews/'+review
await patch(manager,url,1,{action:'assess',marks:initial.config.competencies.map(()=>80),note:'Synthetic manager review'})
assert.equal((await call(worker)).reviews.find(r=>r.id===review).result,undefined)
await patch(manager,url,2,{action:'verify',note:'Invalid'},403)
await patch(admin,url,2,{action:'verify',note:'Synthetic HR check'})
await patch(admin,url,3,{action:'final',note:'Synthetic approval'})
await patch(worker,url,4,{action:'ack',note:'Read'})
await patch(manager,url,5,{action:'assess'},403)
const r=(await call(worker)).reviews.find(r=>r.id===review)
assert.equal(r.result.score,66)
assert.equal((await call(worker,url+'/pdf')).subarray(0,4).toString(),'%PDF')
await call(peer,url+'/pdf',undefined,403)
console.log('review finalization, rating, lock, employee acknowledgment and PDF passed',review)
const plan=await call(worker,'/plans',{employeeId:'e6',cycleId,skill:'QA skill',objective:'Synthetic learning',due})
await patch(worker,'/plans/'+plan.id,1,{progress:50,note:'Practice'})
await patch(manager,'/plans/'+plan.id,2,{action:'feedback',note:'Reviewed'})
for(const report of ['Employees','Departments','Company','Overdue','Completed','KPIs','Appraisals','Cycles','Development','Incentives']){
 const csv=await call(admin,'/reports/csv?report='+report+'&cycleId='+cycleId)
 assert.ok(csv.length>10)
}
assert.equal((await call(admin,'/reports/xlsx?report=Appraisals')).subarray(0,2).toString(),'PK')
console.log('plan, ten CSV exports and Excel passed')
const recommendation={kind:'Performance bonus',amount:'125.75',reviewId:review,period:'2027-01',note:'QA recommendation'}
const inc=await call(admin,'/incentives',recommendation)
await call(admin,'/incentives',recommendation,409)
await patch(admin,'/incentives/'+inc.id,1,{amount:125.75,status:'approved',note:'Invalid own approval'},403)
await patch(worker,'/incentives/'+inc.id,1,{amount:125.75,status:'approved',note:'Invalid worker approval'},403)
console.log('incentive pending, duplicate and self-approval protection passed',inc.id)

