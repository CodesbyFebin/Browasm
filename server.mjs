import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const db = new DatabaseSync(process.env.BROWASM_DB || path.join(root, 'browasm.db'));
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, config TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS project_notes(project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, content TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS project_bookmarks(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, url TEXT NOT NULL, title TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, model TEXT NOT NULL, title TEXT NOT NULL, messages TEXT NOT NULL, updated TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS bookmarks_project_idx ON project_bookmarks(project_id);`);
db.exec('PRAGMA foreign_keys=ON');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'public/catalog.json'), 'utf8'));
const staticFiles = {'/':'index.html','/app.js':'app.js','/runtime.js':'runtime.js','/chat.js':'chat.js','/ui.js':'ui.js','/style.css':'style.css','/catalog.json':'catalog.json'};
const staticTypes = {'index.html':'text/html; charset=utf-8','app.js':'text/javascript; charset=utf-8','style.css':'text/css; charset=utf-8','catalog.json':'application/json; charset=utf-8'};
const runtimeOptions = new Set(['wasm', 'webllm', 'ollama']);
const targets = new Set(['local', 'kubernetes']);
const layouts = new Set(['Vertical', 'Tabs Top', 'Floating']);
const maxBody = 65536;

function reply(res, status, data) {res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
function fail(status,message){const e = new Error(message);e.status=status;throw e}
async function readBody(req) {
  if (!req.headers['content-type']?.toLowerCase().startsWith('application/json')) fail(415,'JSON Content-Type required');
  let bytes=0;const parts=[];
  for await(const chunk of req){bytes+=chunk.length;if(bytes>maxBody)fail(413,'Request too large');parts.push(chunk)}
  try { const value=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!value||Array.isArray(value)||typeof value!=='object')fail(400,'JSON object required');return value }
  catch(e){if(e.status)throw e;fail(400,'Invalid JSON')}
}
function validConfig(x) {
  if(!x || typeof x.name!=='string'||!x.name.trim()||x.name.length>100||
    !catalog.templates.some(t=>t.id===x.template)||typeof x.accent!=='string'||
    !/^#[0-9a-f]{6}$/i.test(x.accent)||!['dark','light'].includes(x.theme)||
    (x.notes!==undefined&&typeof x.notes!=='boolean')||(x.bookmarks!==undefined&&typeof x.bookmarks!=='boolean'))fail(422,'Invalid browser configuration');
  const config = {name:x.name.trim(),template:x.template,accent:x.accent.toLowerCase(),theme:x.theme,notes:x.notes??true,bookmarks:x.bookmarks??true};
  if (x.layout !== undefined) {
    if (!layouts.has(x.layout)) fail(422, 'Invalid preview layout');
    config.layout = x.layout;
  }
  if (x.runtime !== undefined) {
    const {kind, target, cpu, memory, replicas} = x.runtime ?? {};
    if (!runtimeOptions.has(kind) || !targets.has(target) ||
        !inRange(cpu, 1, 64) || !inRange(memory, 64, 65536) || !inRange(replicas, 1, 100)) {
      fail(422, 'Invalid runtime plan');
    }
    config.runtime = {kind, target, cpu, memory, replicas};
  }
  return config;
}
function inRange(value, min, max) {return Number.isInteger(value) && value >= min && value <= max}
function existing(id){const row=db.prepare('SELECT * FROM projects WHERE id=?').get(id);if(!row)fail(404,'Project not found');return {...row,config:JSON.parse(row.config)}}
function validLink(value){if(typeof value!=='string'||value.length>2048)fail(422,'Invalid URL');let u;try{u=new URL(value)}catch{fail(422,'Invalid URL')}if(u.protocol!=='https:'||u.username||u.password)fail(422,'HTTPS URL without embedded credentials required');return u.href}
function checkAuth(req){
  const token=process.env.BROWASM_API_TOKEN;
  if(!token)return;
  const expected=Buffer.from(`Bearer ${token}`),received=Buffer.from(req.headers.authorization||'');
  if(expected.length!==received.length||!timingSafeEqual(expected,received))fail(401,'Unauthorized');
}

function chatTurn(body) {
  if (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 2000) {
    fail(422, 'Enter a prompt between 1 and 2000 characters');
  }
  const prompt = body.prompt.trim();
  const template = catalog.prompts.find(item => item.id === body.template);
  if (body.template !== undefined && !template) fail(422, 'Unknown prompt template');
  const response = template?.demo ?? 'Describe the goal, provide an example or relevant context, and say how you want the result formatted. Try a prompt template to see a curated example.';
  return [{role:'user', content:prompt}, {role:'assistant', content:response}];
}

async function handleChats(req, res, p) {
  if (p === '/api/chats' && req.method === 'GET') {
    return reply(res, 200, db.prepare('SELECT id, model, title, updated FROM chats ORDER BY updated DESC, id').all());
  }
  if (p === '/api/chats' && req.method === 'POST') {
    const body = await readBody(req);
    if (!catalog.models.some(model => model.id === body.model)) fail(422, 'Unknown model');
    const messages = chatTurn(body);
    const chat = {id:randomUUID(), model:body.model, title:Array.from(messages[0].content).slice(0, 60).join(''), messages, updated:new Date().toISOString()};
    db.prepare('INSERT INTO chats VALUES (?, ?, ?, ?, ?)').run(chat.id, chat.model, chat.title, JSON.stringify(messages), chat.updated);
    return reply(res, 201, chat);
  }
  const match = p.match(/^\/api\/chats\/([a-f0-9-]{36})$/);
  if (!match) fail(404, 'Chat route not found');
  const id = match[1];
  // Read the body before reading the row so concurrent appends see the latest messages.
  const body = req.method === 'POST' ? await readBody(req) : null;
  const row = db.prepare('SELECT * FROM chats WHERE id=?').get(id);
  if (!row) fail(404, 'Chat not found');
  if (req.method === 'GET') return reply(res, 200, {...row, messages:JSON.parse(row.messages)});
  if (req.method === 'DELETE') {
    db.prepare('DELETE FROM chats WHERE id=?').run(id);
    return reply(res, 200, {deleted:true});
  }
  if (req.method === 'POST') {
    const messages = JSON.parse(row.messages);
    if (messages.length >= 80) fail(409, 'This chat has 40 turns. Start a new chat to continue.');
    messages.push(...chatTurn(body));
    const updated = new Date().toISOString();
    db.prepare('UPDATE chats SET messages=?, updated=? WHERE id=?').run(JSON.stringify(messages), updated, id);
    return reply(res, 200, {...row, messages, updated});
  }
  fail(405, 'Method not allowed');
}
const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src https:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  try {
    const host=req.headers.host||'';
    const url=new URL(req.url,'http://localhost');const p=url.pathname;
    if(!['GET','HEAD','POST','PUT','DELETE'].includes(req.method))fail(405,'Method not allowed');
    if(req.method!=='GET'&&req.method!=='HEAD'&&req.headers.origin){
      const allowed=new Set([`http://${host}`,`https://${host}`]);
      if(!allowed.has(req.headers.origin))fail(403,'Origin denied');
    }
    if(p==='/api/health'&&req.method==='GET')return reply(res,200,{status:'ok',templates:catalog.templates.length,flagships:catalog.flagships.length});
    if(p.startsWith('/api/')) {
      checkAuth(req);
      if (p === '/api/chats' || p.startsWith('/api/chats/')) return await handleChats(req, res, p);
      if(p==='/api/catalog'&&req.method==='GET')return reply(res,200,catalog);
      if(p==='/api/projects'&&req.method==='GET')return reply(res,200,db.prepare('SELECT * FROM projects ORDER BY updated DESC').all().map(x=>({...x,config:JSON.parse(x.config)})));
      if(p==='/api/projects'&&req.method==='POST'){
        const cfg=validConfig(await readBody(req));const id=randomUUID();const now=new Date().toISOString();
        db.prepare('INSERT INTO projects VALUES(?,?,?)').run(id,JSON.stringify(cfg),now);
        return reply(res,201,{id,config:cfg,updated:now});
      }
      const match=p.match(/^\/api\/projects\/([a-f0-9-]{36})(?:\/(export|notes|bookmarks)(?:\/([a-f0-9-]{36}))?)?$/);
      if(!match)fail(404,'API route not found');
      const [_,id,sub,childId]=match;const project=existing(id);
      if(!sub){
        if(req.method==='GET')return reply(res,200,project);
        if(req.method==='PUT'){
          const cfg=validConfig(await readBody(req)),updated=new Date().toISOString();
          const result = db.prepare('UPDATE projects SET config=?,updated=? WHERE id=?').run(JSON.stringify(cfg),updated,id);
          if (!result.changes) fail(404, 'Project not found');
          return reply(res,200,{id,config:cfg,updated});
        }
        if(req.method==='DELETE'){db.prepare('DELETE FROM projects WHERE id=?').run(id);return reply(res,200,{deleted:true})}
      }
      if(sub==='export'&&req.method==='GET'){
        const notes=db.prepare('SELECT content FROM project_notes WHERE project_id=?').get(id)?.content||'';
        const bookmarks=db.prepare('SELECT url,title FROM project_bookmarks WHERE project_id=? ORDER BY created').all(id);
        const content={format:'browasm/project-v2',config:project.config,notes,bookmarks};
        return reply(res,200,{...content,sha256:createHash('sha256').update(JSON.stringify(content)).digest('hex')});
      }
      if(sub==='notes'){
        if(req.method==='GET')return reply(res,200,{content:db.prepare('SELECT content FROM project_notes WHERE project_id=?').get(id)?.content||''});
        if(req.method==='PUT'){
          const b=await readBody(req);if(typeof b.content!=='string'||b.content.length>16000)fail(422,'Notes must be 16000 characters or fewer');
          existing(id);
          db.prepare('INSERT INTO project_notes(project_id,content) VALUES(?,?) ON CONFLICT(project_id) DO UPDATE SET content=excluded.content').run(id,b.content);
          return reply(res,200,{saved:true});
        }
      }
      if(sub==='bookmarks'){
        if(req.method==='GET'&&!childId)return reply(res,200,db.prepare('SELECT id,url,title,created FROM project_bookmarks WHERE project_id=? ORDER BY created DESC').all(id));
        if(req.method==='POST'&&!childId){const b=await readBody(req);const link=validLink(b.url);if(typeof b.title!=='string'||b.title.length>120)fail(422,'Invalid bookmark title');existing(id);const bid=randomUUID();db.prepare('INSERT INTO project_bookmarks VALUES(?,?,?,?,?)').run(bid,id,link,b.title.trim()||link,new Date().toISOString());return reply(res,201,{id:bid,url:link})}
        if(req.method==='DELETE'&&childId){const result=db.prepare('DELETE FROM project_bookmarks WHERE id=? AND project_id=?').run(childId,id);if(!result.changes)fail(404,'Bookmark not found');return reply(res,200,{deleted:true})}
      }
      fail(405,'Method not allowed');
    }
    if(req.method==='GET'&&Object.hasOwn(staticFiles,p)){
      const file=staticFiles[p];res.writeHead(200,{'Content-Type':staticTypes[file] ?? staticTypes['app.js'],'Cache-Control':'no-cache'});return res.end(fs.readFileSync(path.join(root,'public',file)));
    }
    fail(404,'Not found');
  }catch(error){return reply(res,error.status||500,{error:error.status?error.message:'Internal server error'})}
});
server.listen(Number(process.env.PORT||4173),process.env.HOST||'127.0.0.1');
