import test from 'node:test';
import assert from 'node:assert/strict';
import { decryptFaceTemplate, descriptorDistance, encryptFaceTemplate, matchesDescriptor, validDescriptor } from '../services/faceTemplate.js';

test('validates 128-value descriptors and applies the Starlit initial 0.48 Euclidean threshold',()=>{
  const base=Array(128).fill(0),near=base.slice(),far=base.slice();near[0]=0.47;far[0]=0.49;
  assert.equal(validDescriptor(base),true);assert.equal(validDescriptor(Array(127).fill(0)),false);
  assert.equal(matchesDescriptor(near,base,0.48),true);assert.equal(matchesDescriptor(far,base,0.48),false);
  assert.equal(descriptorDistance(near,base),0.47);
});

test('AES-256-GCM template encryption decrypts and rejects tampering',()=>{
  const descriptor=Array.from({length:128},(_,index)=>index/1000),key=Buffer.alloc(32,9);
  const template=encryptFaceTemplate(descriptor,key,'test-key');
  assert.deepEqual(decryptFaceTemplate(template,key),descriptor);
  const altered={...template,ciphertext:Buffer.from(template.ciphertext)};altered.ciphertext[0]^=1;
  assert.throws(()=>decryptFaceTemplate(altered,key));
  assert.throws(()=>encryptFaceTemplate(descriptor,Buffer.alloc(16)),/32 byte/);
});
