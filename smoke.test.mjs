import { test } from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
async function boot(port,env={}){const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),HOST:'127.0.0.1',BROWASM_DB:':memory:',...env},stdio:'ignore'});for(let i=0;i<100;i++){try{const r=await fetch('http://127.0.0.1:'+port+'/api/health');if(r.ok)return child}catch{}await new Promise(r=>setTimeout(r,40))}child.kill();throw Error('boot failed')}
const j=(method,body)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
test('catalog, SQLite projects, CRUD, notes, bookmarks, checksum and validation',async()=>{
const port=44321,server=await boot(port),base='http://127.0.0.1:'+port;
try{
const catalog=await fetch(base+'/api/catalog').then(r=>r.json());
assert.equal(catalog.templates.length,105);assert.equal(catalog.flagships.length,50);
assert.equal(new Set(catalog.templates.map(x=>x.category)).size,30);
assert.equal(catalog.templates.filter(t => t.summary && t.features.length > 0).length, 105);
assert.ok(catalog.flagships.every(f => catalog.templates.some(t => t.id === f.template)));
assert.equal(catalog.components.length, 40);
const cfg={name:'Test',template:'nova',theme:'dark',accent:'#123456',notes:true,bookmarks:true};
assert.equal((await fetch(base+'/api/projects',j('POST',{...cfg,template:'unknown'}))).status,422);
assert.equal((await fetch(base+'/api/projects',{...j('POST',cfg),headers:{...j('POST',cfg).headers,Origin:'https://malicious.test'}})).status,403);
const r=await fetch(base+'/api/projects',j('POST',cfg));assert.equal(r.status,201);
const id=(await r.json()).id;
assert.equal((await fetch(base+'/api/projects').then(r=>r.json())).length,1);
assert.equal((await fetch(base+'/api/projects/'+id,j('PUT',{...cfg,name:'Edited'}))).status,200);
assert.equal((await fetch(base+'/api/projects/'+id+'/notes',j('PUT',{content:'Saved note'}))).status,200);
assert.equal((await fetch(base+'/api/projects/'+id+'/notes').then(r=>r.json())).content,'Saved note');
assert.equal((await fetch(base+'/api/projects/'+id+'/bookmarks',j('POST',{title:'No',url:'javascript:alert(1)'}))).status,422);
assert.equal((await fetch(base+'/api/projects/'+id+'/bookmarks',j('POST',{title:'Example',url:'https://example.org'}))).status,201);
const bookmark=(await fetch(base+'/api/projects/'+id+'/bookmarks').then(r=>r.json()))[0];
const exported=await fetch(base+'/api/projects/'+id+'/export').then(r=>r.json());
const {sha256,...content}=exported;assert.equal(sha256,createHash('sha256').update(JSON.stringify(content)).digest('hex'));
assert.equal(content.notes,'Saved note');assert.equal(content.bookmarks.length,1);
assert.equal((await fetch(base+'/api/projects/'+id+'/bookmarks/'+bookmark.id,{method:'DELETE'})).status,200);
assert.equal((await fetch(base+'/api/projects/'+id,{method:'DELETE'})).status,200);
assert.equal((await fetch(base+'/api/projects/'+id)).status,404);
}finally{server.kill()}
});
test('optional API token gate',async()=>{const port=44322,server=await boot(port,{BROWASM_API_TOKEN:'test-only-token'});try{const base='http://127.0.0.1:'+port;assert.equal((await fetch(base+'/api/projects')).status,401);assert.equal((await fetch(base+'/api/projects',{headers:{Authorization:'Bearer test-only-token'}})).status,200)}finally{server.kill()}});
test('real WebAssembly arithmetic',async()=>{const b=Uint8Array.from([0,97,115,109,1,0,0,0,1,7,1,96,2,127,127,1,127,3,2,1,0,7,7,1,3,97,100,100,0,0,10,9,1,7,0,32,0,32,1,106,11]);const {instance}=await WebAssembly.instantiate(b);assert.equal(instance.exports.add(20,22),42)});

test('unified workspace preserves existing config shape and persists plans and chats', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'browasm-test-'));
  const BROWASM_DB = join(dir, 'browasm.db');
  const base = 'http://127.0.0.1:44323';
  let server;
  async function stop() {
    if (server?.exitCode !== null || server.signalCode !== null) return;
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  try {
    server = await boot(44323, {BROWASM_DB});
    const config = {name:'Plan', template:'nova', theme:'dark', accent:'#123456', notes:true, bookmarks:true};
    const created = await fetch(base + '/api/projects', j('POST', config));
    assert.equal(created.status, 201);
    const row = await created.json();
    assert.deepEqual(row.config, config);
    const path = base + '/api/projects/' + row.id;
    const runtime = {kind:'wasm', target:'kubernetes', cpu:2, memory:1024, replicas:3};
    assert.equal((await fetch(path, j('PUT', {...config, runtime:{...runtime, cpu:0}}))).status, 422);
    assert.equal((await fetch(path, j('PUT', {...config, layout:'Floating', runtime}))).status, 200);

    const {models, prompts} = await fetch(base + '/api/catalog').then(response => response.json());
    assert.equal(models.length, 8);
    assert.equal(prompts.length, 12);
    const chatBody = {model:models[0].id, prompt:prompts[0].prompt, template:prompts[0].id};
    assert.equal((await fetch(base + '/api/chats', j('POST', {...chatBody, model:'unknown'}))).status, 422);
    const chatResponse = await fetch(base + '/api/chats', j('POST', chatBody));
    assert.equal(chatResponse.status, 201);
    const chat = await chatResponse.json();
    assert.equal(chat.messages[1].content, prompts[0].demo);
    const chatPath = base + '/api/chats/' + chat.id;
    const replies = await Promise.all(['Follow-up one', 'Follow-up two'].map(prompt => fetch(chatPath, j('POST', {prompt}))));
    assert.deepEqual(replies.map(response => response.status), [200, 200]);

    await stop();
    server = await boot(44323, {BROWASM_DB});
    const {sha256, ...exported} = await fetch(path + '/export').then(response => response.json());
    assert.deepEqual(exported.config, {...config, layout:'Floating', runtime});
    assert.equal(sha256, createHash('sha256').update(JSON.stringify(exported)).digest('hex'));
    assert.equal((await fetch(chatPath).then(response => response.json())).messages.length, 6);
    assert.equal((await fetch(base + '/api/chats').then(response => response.json()))[0].id, chat.id);
    assert.equal((await fetch(chatPath, {method:'DELETE'})).status, 200);
    assert.equal((await fetch(chatPath)).status, 404);
  } finally {
    await stop();
    await rm(dir, {recursive:true, force:true});
  }
});
