
const el = id => document.getElementById(id);
const view = el('view');
const toast = el('toast');
const catalog = await fetch('/catalog.json').then(r => r.json());
const templates = catalog.templates;
const escapeHTML = x => String(x).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const call = async (route,opts={}) => {const r=await fetch('/api/'+route,opts);const data=await r.json();if(!r.ok)throw Error(data.error||'API error');return data};
const payload = (method,obj) => ({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(obj)});
let cfg={name:'My Browasm Browser',template:'nova',theme:'dark',accent:'#72e6c4',notes:true,bookmarks:true};
let projectId=null;
function notify(message){toast.textContent=message;toast.classList.add('visible');setTimeout(()=>toast.classList.remove('visible'),3000)}
function download(name,obj){const url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));const anchor=document.createElement('a');anchor.href=url;anchor.download=name;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}
function safeURL(){const u=new URL(el('url').value);if(u.protocol!=='https:'||u.username||u.password)throw Error('Enter an HTTPS URL without credentials');return u.href}
function navigate(section){document.querySelectorAll('aside button').forEach(b=>b.classList.toggle('active',b.dataset.view===section));view.onclick=null;({catalog:library,flagship:()=>library(true),builder:studio,lab:wasmLab,projects:projects})[section]()}
function library(flag=false){
  const flags=catalog.flagships.map(f=>{const found=templates.find(t=>t.name.toLowerCase()===f.name.toLowerCase())||templates.find(t=>t.name.toLowerCase().includes(f.name.toLowerCase())||f.name.toLowerCase().includes(t.name.toLowerCase()));return {...f,template:found?.id||null}});
  const source=flag?flags:templates;
  const categories=[...new Set(templates.map(t=>t.category))].sort();
  view.innerHTML='<span class="kicker">BROWASM ECOSYSTEM</span><h1>'+(flag?'Premium flagship collection':'Browser template library')+'</h1><p class="lead">'+(flag?'50 premium concepts awaiting individual integrations.':'105 browser configurations across 30 categories. Customize, save and export your own edition.')+'</p><div class="stats"><div class="stat"><b>105</b><small>Templates</small></div><div class="stat"><b>30</b><small>Categories</small></div><div class="stat"><b>50</b><small>Flagships</small></div><div class="stat"><b>WASM</b><small>Real execution</small></div></div><div class="toolbar"><input id="search" type="search" placeholder="Search templates" aria-label="Search templates"><select id="category"><option value="">All categories</option>'+(!flag?categories.map(c=>'<option>'+escapeHTML(c)+'</option>').join(''):'')+'</select><span class="template-count" id="count"></span></div><div id="cards" class="grid"></div>';
  if(flag)el('category').hidden=true;
  function draw(){
    const q=el('search').value.toLowerCase(),cat=el('category').value;
    const filtered=source.filter(t=>(t.name+' '+(t.category||'')).toLowerCase().includes(q)&&(!cat||t.category===cat));
    el('count').textContent=filtered.length+' shown';
    el('cards').innerHTML=filtered.map(t=>'<div class="card"><small>'+escapeHTML(t.category||'FLAGSHIP')+'</small><h3>'+escapeHTML(t.name)+'</h3><p>'+escapeHTML(t.tagline||'Premium browser concept')+'</p><button class="primary" data-pick="'+escapeHTML(flag?t.template||'':t.id)+'" '+(flag&&!t.template?'disabled':'')+'>Customize</button></div>').join('')||'<p>No matching templates.</p>';
  }
  el('search').oninput=draw;el('category').onchange=draw;draw();
  el('cards').onclick=e=>{const b=e.target.closest('[data-pick]');if(!b||!b.dataset.pick)return;const t=templates.find(t=>t.id===b.dataset.pick);cfg={...cfg,name:t.name,template:t.id};projectId=null;navigate('builder')};
}
function readForm(){return {name:el('name').value,template:el('template').value,theme:el('theme').value,accent:el('accent').value,notes:el('notesEnabled').checked,bookmarks:el('marksEnabled').checked}}
function studio(){
  view.innerHTML='<span class="kicker">BROWSER ENGINEERING</span><h1>Builder studio</h1><p class="lead">Build a configuration, preview HTTPS pages using a sandboxed iframe, and store your projects in SQLite. This does not run an independent browser engine.</p><div class="studio"><section class="panel"><h2>Browser configuration</h2><label>Name <input maxlength="100" id="name"></label><label>Template <select id="template">'+templates.map(t=>'<option value="'+escapeHTML(t.id)+'">'+escapeHTML(t.name)+'</option>').join('')+'</select></label><label>Theme <select id="theme"><option value="dark">Dark</option><option value="light">Light</option></select></label><label>Accent <input type="color" id="accent"></label><label><input type="checkbox" id="notesEnabled"> Project notes</label><label><input type="checkbox" id="marksEnabled"> Bookmarks</label><div class="workspace-tools"><button class="primary" id="save">Save build</button><button id="duplicate">Save as new</button></div><h3>Current configuration</h3><pre class="code" id="config"></pre></section><section class="panel preview"><h2 id="brand">Browser preview</h2><div class="toolbar"><input id="url" type="url" placeholder="https://example.org"><button id="preview">Preview</button><button id="open">Open tab</button></div><p class="muted">Many websites block framing. External navigation remains available.</p><iframe title="Sandboxed page preview" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe><div id="extras"></div></section></div>';
  el('name').value=cfg.name;el('template').value=cfg.template;el('theme').value=cfg.theme;el('accent').value=cfg.accent;el('notesEnabled').checked=cfg.notes;el('marksEnabled').checked=cfg.bookmarks;
  async function refreshExtras(){
    const target=el('extras');target.innerHTML=(cfg.notes?'<h3>Notes</h3><textarea id="memo" aria-label="Project notes"></textarea><button id="saveNotes">Save notes</button>':'')+(cfg.bookmarks?'<h3>Bookmarks</h3><button id="addMark">Save URL</button><div id="marks"></div>':'');
    if(cfg.notes){if(projectId){try{el('memo').value=(await call('projects/'+projectId+'/notes')).content}catch(e){notify(e.message)}}el('saveNotes').onclick=async()=>{if(!projectId)return notify('Save the project first');try{await call('projects/'+projectId+'/notes',payload('PUT',{content:el('memo').value}));notify('Notes saved')}catch(e){notify(e.message)}}}
    if(cfg.bookmarks){el('addMark').onclick=async()=>{if(!projectId)return notify('Save the project first');try{await call('projects/'+projectId+'/bookmarks',payload('POST',{url:safeURL(),title:cfg.name}));await renderMarks()}catch(e){notify(e.message)}};await renderMarks()}
  }
  async function renderMarks(){if(!el('marks')||!projectId)return;const rows=await call('projects/'+projectId+'/bookmarks');el('marks').innerHTML=rows.map(r=>'<p><a href="'+escapeHTML(r.url)+'" rel="noopener noreferrer" target="_blank">'+escapeHTML(r.title)+'</a> <button data-remove="'+r.id+'">Remove</button></p>').join('');el('marks').onclick=async e=>{const b=e.target.closest('[data-remove]');if(!b)return;try{await call('projects/'+projectId+'/bookmarks/'+b.dataset.remove,{method:'DELETE'});renderMarks()}catch(e){notify(e.message)}}}
  function update(){cfg=readForm();el('brand').textContent=cfg.name||'Browser preview';el('brand').style.color=cfg.accent;el('config').textContent=JSON.stringify(cfg,null,2);el('save').textContent=projectId?'Update build':'Save build';refreshExtras()}
  ['name','template','theme','accent','notesEnabled','marksEnabled'].forEach(k=>el(k).onchange=update);
  el('preview').onclick=()=>{try{document.querySelector('iframe').src=safeURL()}catch(e){notify(e.message)}};
  el('open').onclick=()=>{try{window.open(safeURL(),'_blank','noopener,noreferrer')}catch(e){notify(e.message)}};
  async function save(newBuild){try{const options=payload(projectId&&!newBuild?'PUT':'POST',readForm());const row=await call('projects'+(projectId&&!newBuild?'/'+projectId:''),options);projectId=row.id;notify('Saved in SQLite');el('save').textContent='Update build';await refreshExtras()}catch(e){notify(e.message)}}
  el('save').onclick=()=>save(false);el('duplicate').onclick=()=>save(true);
  update();
}
function wasmLab(){
  view.innerHTML='<span class="kicker">REAL WEBASSEMBLY</span><h1>WASM runtime lab</h1><p class="lead">Execute a compiled WebAssembly i32 addition function in your browser.</p><section class="panel"><div class="toolbar"><input id="x" type="number" value="20" aria-label="First integer"><input id="y" type="number" value="22" aria-label="Second integer"><button class="primary" id="run">Execute WASM</button></div><pre class="code" id="output">Ready.</pre></section>';
  el('run').onclick=async()=>{try{const bytes=Uint8Array.from([0,97,115,109,1,0,0,0,1,7,1,96,2,127,127,1,127,3,2,1,0,7,7,1,3,97,100,100,0,0,10,9,1,7,0,32,0,32,1,106,11]);const {instance}=await WebAssembly.instantiate(bytes);const x=Number(el('x').value),y=Number(el('y').value);if(!Number.isInteger(x)||!Number.isInteger(y))throw Error('Enter integers');el('output').textContent=JSON.stringify({engine:'WebAssembly',result:instance.exports.add(x,y),moduleBytes:bytes.length},null,2)}catch(e){notify(e.message)}};
}
async function projects(){
  try{const rows=await call('projects');view.innerHTML='<span class="kicker">LOCAL STORAGE</span><h1>Saved builds</h1><p class="lead">All projects, notes and bookmarks are stored in local SQLite.</p><div class="grid">'+rows.map(r=>'<section class="card"><small>'+escapeHTML(r.config.template)+'</small><h3>'+escapeHTML(r.config.name)+'</h3><p>'+escapeHTML(r.updated)+'</p><div class="actions"><button class="primary" data-load="'+r.id+'">Edit</button><button data-export="'+r.id+'">Export</button><button data-delete="'+r.id+'">Delete</button></div></section>').join('')+'</div>'+(!rows.length?'<div class="empty">No saved projects. Create one in Builder Studio.</div>':'');
  view.onclick=async e=>{const b=e.target.closest('[data-load],[data-export],[data-delete]');if(!b)return;const d=b.dataset;try{if(d.load){const row=rows.find(r=>r.id===d.load);projectId=row.id;cfg=row.config;navigate('builder')}if(d.export){download('browasm-'+d.export+'.json',await call('projects/'+d.export+'/export'));notify('Export downloaded')}if(d.delete&&confirm('Delete this project?')){await call('projects/'+d.delete,{method:'DELETE'});projects()}}catch(err){notify(err.message)}};
  }catch(e){notify(e.message)}
}
document.querySelector('aside').onclick=e=>{const b=e.target.closest('[data-view]');if(b)navigate(b.dataset.view)};
navigate('catalog');