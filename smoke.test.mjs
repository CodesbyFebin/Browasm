import { test } from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
async function boot(port,env={}){const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),HOST:'127.0.0.1',BROWASM_DB:':memory:',...env},stdio:'ignore'});for(let i=0;i<100;i++){try{const r=await fetch('http://127.0.0.1:'+port+'/api/health');if(r.ok)return child}catch{}await new Promise(r=>setTimeout(r,40))}child.kill();throw Error('boot failed')}
const j=(method,body)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
test('catalog, SQLite projects, CRUD, notes, bookmarks, checksum and validation',async()=>{
const port=44321,server=await boot(port),base='http://127.0.0.1:'+port;
try{
const catalog=await fetch(base+'/api/catalog').then(r=>r.json());
assert.equal(catalog.templates.length,105);assert.equal(catalog.flagships.length,50);
assert.equal(new Set(catalog.templates.map(x=>x.category)).size,30);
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