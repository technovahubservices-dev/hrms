import { models } from './db.js';
import { sendMail } from './mailer.js';
function nid(){return 'n-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6);}
export async function notify({id,employeeId,type,title,message,link}){if(!employeeId)return;const finalId=(id||nid())+'-'+employeeId;const result=await models.notifications.updateOne({id:finalId},{$setOnInsert:{id:finalId,employee_id:employeeId,type,title,message,link:link||null,read:false,email_sent:false,created_at:new Date()}},{upsert:true});if(!result.upsertedCount)return;const email=(await models.employees.findOne({id:employeeId},{email:1}).lean())?.email;if(email&&await sendMail({to:email,subject:title,text:message}))await models.notifications.updateOne({id:finalId},{$set:{email_sent:true}});}
export async function notifyRole(roles,payload){const employees=await models.employees.find({role:{$in:roles}},{id:1}).lean();await Promise.all(employees.map(e=>notify({...payload,employeeId:e.id})));}
