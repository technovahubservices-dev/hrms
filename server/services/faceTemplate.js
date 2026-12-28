import crypto from 'node:crypto';

export const validDescriptor=value=>Array.isArray(value)&&value.length===128&&value.every(item=>Number.isFinite(item)&&Math.abs(item)<=10);
export const descriptorDistance=(left,right)=>{
  if(!validDescriptor(left)||!validDescriptor(right))throw new TypeError('Invalid face descriptor.');
  return Math.hypot(...left.map((value,index)=>value-right[index]));
};
export const matchesDescriptor=(candidate,enrolled,threshold=0.48)=>descriptorDistance(candidate,enrolled)<=threshold;
export function encryptFaceTemplate(descriptor,key,keyVersion='local-v1'){
  if(!validDescriptor(descriptor))throw new TypeError('Invalid face descriptor.');
  if(!Buffer.isBuffer(key)||key.length!==32)throw new TypeError('Face template encryption requires a 32 byte key.');
  const nonce=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,nonce);
  const ciphertext=Buffer.concat([cipher.update(JSON.stringify(descriptor)),cipher.final()]);
  return {ciphertext,nonce,authTag:cipher.getAuthTag(),keyVersion};
}
export function decryptFaceTemplate(template,key){
  if(!Buffer.isBuffer(key)||key.length!==32)throw new TypeError('Face template encryption requires a 32 byte key.');
  const bytes=value=>Buffer.isBuffer(value)?value:value?.buffer?Buffer.from(value.buffer).subarray(0,value.position??value.buffer.length):value instanceof Uint8Array?Buffer.from(value):null;
  const nonce=bytes(template.nonce),authTag=bytes(template.authTag),ciphertext=bytes(template.ciphertext);
  if(!nonce||!authTag||!ciphertext)throw new TypeError('Stored face template bytes are invalid.');
  const decipher=crypto.createDecipheriv('aes-256-gcm',key,nonce);
  decipher.setAuthTag(authTag);
  const descriptor=JSON.parse(Buffer.concat([decipher.update(ciphertext),decipher.final()]).toString('utf8'));
  if(!validDescriptor(descriptor))throw new Error('Encrypted face template is invalid.');
  return descriptor;
}
