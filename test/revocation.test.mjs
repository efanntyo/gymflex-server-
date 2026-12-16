import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createMemberAuthenticator } from '../src/auth.mts';
import { createServer } from '../src/server.mjs';
import { createSqliteStore } from '../src/sqlite-store.mjs';
const alice='synthetic-alice-token-0000000000000000', bob='synthetic-bob-token-000000000000000000';
const members=[{memberId:'alice',token:alice},{memberId:'bob',token:bob}];
const header=token=>({authorization:`Bearer ${token}`,'content-type':'application/json'});

test('revocation is sticky per instance, selective, and reset on a new authenticator',()=>{
  const auth=createMemberAuthenticator(members);
  assert.equal(auth(`Bearer ${alice}`),'alice');
  assert.equal(auth.revoke(alice),true);assert.equal(auth.revoke(alice),false);
  for (const token of [alice,'bad',undefined]) {
    assert.throws(()=>auth(`Bearer ${token}`),{status:401,message:'Authentication required',challenge:'Bearer'});
  }
  assert.equal(auth(`Bearer ${bob}`),'bob');
  for (const token of ['',undefined,null,12,'x'.repeat(32)])assert.equal(auth.revoke(token),false);
  assert.equal(createMemberAuthenticator(members)(`Bearer ${alice}`),'alice'); // Not durable revocation.
});

for (const mode of ['memory','sqlite']) {
  async function fixture(t,credentialClock) {
    const directory=await mkdtemp(join(tmpdir(),'gymflex-revoke-'));
    const store=mode==='sqlite'?createSqliteStore(join(directory,'demo.sqlite')):undefined;
    const app=createServer({store,members,credentialClock});
    await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
    t.after(async()=>{await new Promise(resolve=>app.close(resolve));store?.close();await rm(directory,{recursive:true,force:true});});
    return {app,base:`http://127.0.0.1:${app.address().port}`};
  }
  test(`${mode}: revoked token cannot book/cancel, retained ownership and other token work`,async t=>{
    const {app,base}=await fixture(t);
    const call=async(path,method,token,payload)=>{
      const res=await fetch(base+path,{method,headers:header(token),...(payload?{body:JSON.stringify(payload)}:{})});
      return {status:res.status,challenge:res.headers.get('www-authenticate'),body:await res.json()};
    };
    const booked=await call('/bookings','POST',alice,{classId:'strength-101',memberId:'alice'});assert.equal(booked.status,201);
    assert.equal(app.revokeMemberCredential(alice),true);
    for (const [path,method,payload] of [[`/bookings?id=${booked.body.id}`,'DELETE'],['/bookings','POST',{classId:'strength-101',memberId:'alice'}]]) {
      assert.deepEqual(await call(path,method,alice,payload),{status:401,challenge:'Bearer',body:{error:'Authentication required'}});
    }
    assert.equal((await call(`/bookings?id=${booked.body.id}`,'DELETE',bob)).status,404);
    assert.equal((await (await fetch(base+'/classes')).json())[0].remaining,1);
    const other=await call('/bookings','POST',bob,{classId:'strength-101',memberId:'bob'});assert.equal(other.status,201);
    assert.equal((await call(`/bookings?id=${other.body.id}`,'DELETE',bob)).status,200);
  });
  test(`${mode}: revocation during partial POST is rechecked before store mutation`,{timeout:10000},async t=>{
    let observed;const admitted=new Promise(resolve=>observed=resolve);
    const {app,base}=await fixture(t,()=>{observed();return 100;});
    let req;const completed=new Promise((resolve,reject)=>{
      req=httpRequest(base+'/bookings',{method:'POST',headers:header(alice)},res=>{
        let text='';res.setEncoding('utf8');res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(text)}));
      });
      req.on('error',reject);req.setTimeout(5000,()=>req.destroy(new Error('synthetic upload timeout')));req.write('{"classId":"strength-101",');
    });
    t.after(()=>req.destroy());await admitted;assert.equal(app.revokeMemberCredential(alice),true);req.end('"memberId":"alice"}');
    assert.deepEqual(await completed,{status:401,body:{error:'Authentication required'}});
    assert.equal((await (await fetch(base+'/classes')).json())[0].remaining,2);
  });
}


test('revocation walkthrough is portable and matches the complete snapshot',async()=>{
  const { spawnSync }=await import('node:child_process');
  const { readFile }=await import('node:fs/promises');
  const { fileURLToPath }=await import('node:url');
  const run=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/demo-revocation.mjs',import.meta.url))],{cwd:tmpdir(),encoding:'utf8',timeout:15000});
  assert.equal(run.status,0,run.stderr);
  assert.equal(run.stdout,await readFile(new URL('../examples/revocation-demo-output.json',import.meta.url),'utf8'));
  assert.equal(run.stdout.includes(alice),false);assert.equal(run.stdout.includes(bob),false);
});
