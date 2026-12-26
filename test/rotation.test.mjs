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
const next='synthetic-alice-replacement-0000000000', later='synthetic-alice-replacement-1111111111';
const members=[{memberId:'alice',token:alice},{memberId:'bob',token:bob}];
const header=token=>({authorization:`Bearer ${token}`,'content-type':'application/json'});
const denied=auth=>token=>assert.throws(()=>auth(`Bearer ${token}`),{status:401,message:'Authentication required',challenge:'Bearer'});

test('rotation keeps identity and inclusive expiry, and can explicitly replace a revoked/expired credential',()=>{
  let instant=100;
  const auth=createMemberAuthenticator([{memberId:'alice',token:alice,expiresAt:200}],{now:()=>instant});
  assert.equal(auth.rotate(alice,next),true);
  denied(auth)(alice);assert.equal(auth(`Bearer ${next}`),'alice');
  instant=200;denied(auth)(next);
  assert.equal(auth.revoke(next),true);
  assert.equal(auth.rotate(next,later,300),true);
  assert.equal(auth(`Bearer ${later}`),'alice');
  instant=300;denied(auth)(later);
  assert.equal(auth.rotate(later,'synthetic-alice-replacement-2222222222',0),true);
  denied(auth)('synthetic-alice-replacement-2222222222');
});

test('rotation validates atomically and never reuses any configured or previously accepted token',()=>{
  const auth=createMemberAuthenticator(members);
  for(const old of [null,undefined,42,'bad','x'.repeat(32)])assert.equal(auth.rotate(old,next),false);
  for(const value of [null,undefined,42,'bad',alice,bob])assert.equal(auth.rotate(alice,value),false);
  for(const expiry of [null,'300',-1,0.5,Infinity,NaN,Number.MAX_SAFE_INTEGER+1])assert.equal(auth.rotate(alice,next,expiry),false);
  assert.equal(auth(`Bearer ${alice}`),'alice');assert.equal(auth(`Bearer ${bob}`),'bob');
  assert.equal(auth.rotate(alice,next),true); // Failed attempts did not reserve next.
  assert.equal(auth.rotate(next,alice),false);assert.equal(auth.rotate(next,bob),false);
  assert.equal(auth.rotate(alice,later),false);assert.equal(auth.revoke(alice),false);
  assert.equal(auth.rotate(next,later),true);assert.equal(auth.rotate(later,next),false);
  assert.equal(auth(`Bearer ${later}`),'alice');assert.equal(auth(`Bearer ${bob}`),'bob');
  denied(auth)(alice);denied(auth)(next);
});

test('rotation is instance-local and cannot configure authentication on an open server',()=>{
  const first=createMemberAuthenticator(members),second=createMemberAuthenticator(members);
  assert.equal(first.rotate(alice,next),true);
  assert.equal(second(`Bearer ${alice}`),'alice');denied(second)(next);
  const restarted=createMemberAuthenticator(members);
  assert.equal(restarted(`Bearer ${alice}`),'alice');denied(restarted)(next);
  const app=createServer();assert.equal(app.rotateMemberCredential(alice,next),false);
  assert.deepEqual(members,[{memberId:'alice',token:alice},{memberId:'bob',token:bob}]);
});

for(const mode of ['memory','sqlite']){
  async function fixture(t,credentialClock){
    const directory=await mkdtemp(join(tmpdir(),'gymflex-rotate-'));
    const store=mode==='sqlite'?createSqliteStore(join(directory,'demo.sqlite')):undefined;
    const app=createServer({store,members,credentialClock});
    await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
    t.after(async()=>{await new Promise(resolve=>app.close(resolve));store?.close();await rm(directory,{recursive:true,force:true});});
    return {app,base:`http://127.0.0.1:${app.address().port}`};
  }
  test(`${mode}: replacement retains owner bookings, rejects the old token and obeys explicit expiry`,async t=>{
    let instant=100;const {app,base}=await fixture(t,()=>instant);
    const call=async(path,method,token,payload)=>{
      const res=await fetch(base+path,{method,headers:header(token),...(payload?{body:JSON.stringify(payload)}:{})});
      return {status:res.status,challenge:res.headers.get('www-authenticate'),body:await res.json()};
    };
    const payload={classId:'strength-101',memberId:'alice'};
    const booked=await call('/bookings','POST',alice,payload);assert.equal(booked.status,201);
    assert.equal(app.rotateMemberCredential(alice,next,200),true);
    for(const [path,method,body] of [[`/bookings?id=${booked.body.id}`,'DELETE'],['/bookings','POST',payload]])
      assert.deepEqual(await call(path,method,alice,body),{status:401,challenge:'Bearer',body:{error:'Authentication required'}});
    assert.equal((await call(`/bookings?id=${booked.body.id}`,'DELETE',bob)).status,404);
    assert.equal((await call(`/bookings?id=${booked.body.id}`,'DELETE',next)).status,200);
    assert.equal((await call('/bookings','POST',next,payload)).status,201);
    instant=200;assert.deepEqual(await call('/bookings','POST',next,payload),{status:401,challenge:'Bearer',body:{error:'Authentication required'}});
    assert.equal((await call('/bookings','POST',bob,{...payload,memberId:'bob'})).status,201);
    assert.equal((await (await fetch(base+'/classes')).json())[0].remaining,0);
  });
  test(`${mode}: rotation during an admitted partial POST prevents old-token mutation`,{timeout:10000},async t=>{
    let observed;const admitted=new Promise(resolve=>observed=resolve);
    const {app,base}=await fixture(t,()=>{observed();return 100;});
    let req;const completed=new Promise((resolve,reject)=>{
      req=httpRequest(base+'/bookings',{method:'POST',headers:header(alice)},res=>{
        let text='';res.setEncoding('utf8');res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,challenge:res.headers['www-authenticate'],body:JSON.parse(text)}));
      });
      req.on('error',reject);req.setTimeout(5000,()=>req.destroy(new Error('synthetic upload timeout')));req.write('{"classId":"strength-101",');
    });
    t.after(()=>req.destroy());await admitted;
    assert.equal(app.rotateMemberCredential(alice,next),true);req.end('"memberId":"alice"}');
    assert.deepEqual(await completed,{status:401,challenge:'Bearer',body:{error:'Authentication required'}});
    assert.equal((await (await fetch(base+'/classes')).json())[0].remaining,2);
  });
}
