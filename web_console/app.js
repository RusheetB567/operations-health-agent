/* Local operations console. No third-party scripts or telemetry. */
'use strict';
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let changeItems=[], changeCursor=null, changeBusy=false;
let frontendPrefs=readFrontendPrefs(), watchOnly=false, inspectorIdentity=null, inspectorGeneration=0;
let model = null, editing = null, deleting = null, refreshFlight = null, toastTimer, editingVersion=null, editingEnabled=true, deletingVersion=null;
const titles = {
 about: ['WORKSPACE / ABOUT', 'About SignalDesk', 'Understand the platform, the workflow and the evidence behind each result.', 'About SignalDesk'],
 changes: ['WORKSPACE / CONTEXT', 'Configuration history', 'Review local service and reliability objective edits before investigating a failure.', 'Change history'],
 reliability: ['WORKSPACE / RELIABILITY', 'Reliability intelligence', 'Understand sampled health, evidence coverage and your failure allowance.', 'Reliability'],
 incidents: ['WORKSPACE / RESPONSE', 'Incident workspace', 'Acknowledge failures, record your investigation and verify recovery.', 'Incidents'],
 overview: ['WORKSPACE / OVERVIEW', 'Operations overview', 'Service health, active incidents and the context to take action.', 'Overview'],
 services: ['WORKSPACE / SERVICES', 'Service directory', 'Monitor, organise and manage the services on this device.', 'Services'],
 runs: ['OBSERVATION HISTORY', 'Know what changed.', 'Inspect completed checks and compare the observations over time.', 'Check history'],
 triage: ['FROM NOISE TO SIGNAL', 'Find the pattern in your logs.', 'Summarise errors locally without retaining raw messages.', 'Log triage'],
 evidence: ['KEEP THE CONTEXT', 'Evidence you can inspect.', 'Review existing investigation packs and verify their integrity.', 'Evidence library']
};
function toast(message, bad=false) {
 clearTimeout(toastTimer); $('toast').textContent = message; $('toast').className = 'toast' + (bad ? ' bad' : ''); $('toast').hidden=false;
 toastTimer=setTimeout(() => $('toast').hidden=true, 5000);
}
class ApiError extends Error {
 constructor(message,status=0,requestId=null){super(message);this.name='ApiError';this.status=status;this.requestId=requestId;}
}
async function api(path, method='GET', body, options={}) {
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),30000);
 try {
  const response=await fetch(path,{method,signal:controller.signal,headers:{'X-Console-Token':document.querySelector('meta[name="console-token"]').content,...(body===undefined?{}:{'Content-Type':'application/json'}),...(options.version==null?{}:{'If-Match':`"${options.version}"`})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  let result;
  try{result=await response.json();}catch(error){if(controller.signal.aborted)throw error;throw new ApiError('The console returned an unreadable response. Refresh the workspace before continuing.',response.status);}
  if(!result||typeof result!=='object'||Array.isArray(result))throw new ApiError('The console returned an unexpected response.',response.status);
  if(!response.ok){const id=typeof result.request_id==='string'&&/^[a-f0-9]{12}$/.test(result.request_id)?result.request_id:null;throw new ApiError((typeof result.error==='string'?result.error:'The request could not complete.')+(id?` Reference: ${id}`:''),response.status,id);}
  return result;
 }catch(error){
  if(error instanceof ApiError)throw error;
  const uncertain=method==='GET'?'Try refreshing the workspace.':'The operation may have completed. Refresh and check its state before trying again.';
  throw new ApiError((controller.signal.aborted?'The request timed out. ':'The console connection was interrupted. ')+uncertain);
 }finally{clearTimeout(timeout);}
}
const badge = state => `<span class="badge ${esc(state)}">${esc(state.replaceAll('_',' '))}</span>`;
const date = value => value ? new Date(value).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}) : 'Not checked';
const duration = value => Number.isFinite(value) ? `${Math.round(value)} ms` : '—';
const empty = (title, description) => `<div class="empty-state"><div class="empty-icon">⌁</div><strong>${esc(title)}</strong><p>${esc(description)}</p></div>`;
function serviceTable(items, compact=false) {
 if (!items.length) return empty('No services here yet', 'Add a local endpoint or start the controlled lab.');
 return `<div class="table-wrap"><table><thead><tr><th>Service</th><th>Status</th><th>Duration</th>${compact ? '' : '<th>Group</th>'}<th>Actions</th></tr></thead><tbody>${items.map(s => `<tr><td><div class="service-cell"><span class="service-glyph">${s.type === 'http' ? 'H' : 'T'}</span><div><div class="service-name"><button class="service-name-link" data-inspect="${s.id}">${esc(s.name)}</button> ${s.is_demo ? '<span class="protocol">LAB</span>' : ''}</div><div class="service-target" title="${esc(s.target)}">${esc(s.target)}</div></div></div></td><td>${badge(!s.enabled ? 'paused' : s.maintenance ? 'maintenance' : s.last?.status || 'unchecked')}</td><td class="mono">${duration(s.last?.detail?.duration_ms)}</td>${compact ? '' : `<td>${esc(s.group)}</td>`}<td><div class="row-actions"><button class="watch-star" data-watch="${s.id}" aria-pressed="${frontendPrefs.watchlist.includes(s.id)}" aria-label="${frontendPrefs.watchlist.includes(s.id)?'Unwatch':'Watch'} ${esc(s.name)}">${frontendPrefs.watchlist.includes(s.id)?'★':'☆'}</button><button class="text-button" data-inspect="${s.id}">Inspect</button><button class="text-button" data-check="${s.id}" ${!s.enabled || s.maintenance || model.active_run ? 'disabled' : ''}>Check</button>${compact ? '' : `<button class="text-button" data-edit="${s.id}">Edit</button><button class="text-button" data-toggle="${s.id}">${s.enabled ? 'Pause' : 'Enable'}</button><button class="text-button" data-maintenance="${s.id}">${s.maintenance ? 'View maintenance' : 'Maintenance'}</button><button class="text-button destructive" data-delete="${s.id}">Remove</button>`}</div></td></tr>`).join('')}</tbody></table></div>`;
}
function runTable(items) {
 if (!items.length) return empty('Your check history starts here', 'Run a check to save an observation.');
 return `<div class="table-wrap"><table><thead><tr><th>Started</th><th>State</th><th>Trigger</th><th>Healthy / total</th><th>Actions</th></tr></thead><tbody>${items.map(r => `<tr><td>${date(r.started_at)}</td><td>${badge(r.state)}</td><td>${esc(r.source || 'manual')}</td><td>${r.report ? `${r.report.summary.healthy} / ${r.report.summary.total}` : '—'}</td><td><button class="text-button" data-run="${r.id}">View details</button></td></tr>`).join('')}</tbody></table></div>`;
}
const serviceState=s=>!s.enabled?'paused':s.maintenance?'maintenance':s.last?.status||'unchecked';
function renderServices() {
 if (!model) return;
 const search=$('service-search').value.toLowerCase(), group=$('group-filter').value;
 const status=$('service-status').value, sort=$('service-sort').value;
 const items=model.services.filter(s => (!watchOnly||frontendPrefs.watchlist.includes(s.id)) && (!group || s.group===group) && (status==='all'||serviceState(s)===status) && `${s.name} ${s.target} ${s.group}`.toLowerCase().includes(search));
 const priority={warning:0,unchecked:1,healthy:2,maintenance:3,paused:4};
 items.sort((a,b)=> (sort==='duration' ? (b.last?.detail?.duration_ms??-1)-(a.last?.detail?.duration_ms??-1) : sort==='attention' ? (priority[serviceState(a)]??5)-(priority[serviceState(b)]??5) : 0) || a.name.localeCompare(b.name));
 $('service-table').innerHTML=items.length ? serviceTable(items) : model.services.length ? empty('No services match these filters', 'Try another status, group or search term.') : serviceTable(items);
 $('service-count-label').textContent=`${items.length} of ${model.services.length} services`;
 $('watch-filter').setAttribute('aria-pressed',String(watchOnly));renderSavedViews();
}
function render() {
 const {summary:s,services,runs,host,lab}=model;
 renderIncidents();
 renderAttention();
 renderSchedule();
 renderMaintenance();
 renderRunChoices();
 $('nav-service-count').textContent=s.total;
 $('metric-enabled').textContent=s.enabled; $('metric-healthy').textContent=s.healthy; $('metric-warning').textContent=s.warning;
 $('metric-enabled-caption').textContent=`${s.total-s.enabled} paused · ${s.maintenance} in maintenance · ${s.unchecked} unchecked`;
 $('metric-warning-caption').textContent=s.warning ? 'Review the latest observations' : 'No warnings in checked services';
 $('metric-duration').textContent=duration(s.p95_ms);
 $('overview-service-table').innerHTML=serviceTable(services.slice(0,5),true);
 const selected=$('group-filter').value;
 $('group-filter').innerHTML='<option value="">All groups</option>'+[...new Set(services.map(s=>s.group))].sort().map(g=>`<option value="${esc(g)}">${esc(g)}</option>`).join('');
 if(selected && !services.some(s=>s.group===selected))$('group-filter').insertAdjacentHTML('beforeend',`<option value="${esc(selected)}">${esc(selected)} (not available)</option>`);
 $('group-filter').value=selected; renderServices();
 $('runs-table').innerHTML=runTable(runs);
 $('recent-runs').innerHTML=runs.length ? runs.slice(0,3).map(r=>`<div class="run-line"><span class="run-symbol">${r.state==='completed' ? '✓' : '⌁'}</span><div><strong>${r.report ? `${r.report.summary.total} services checked` : esc(r.state)}</strong><p>${date(r.started_at)}</p></div>${badge(r.report?.status || r.state)}<button class="text-button" data-run="${r.id}">Details</button></div>`).join('') : empty('No check runs yet','Start the lab or connect your first service.');
 const monitored=s.monitoring;
 const pct=monitored ? Math.round(s.healthy/monitored*100) : 0;
 $('health-percent').textContent=monitored ? `${pct}%` : '—';
 $('health-ring').style.background=`conic-gradient(#28a381 0% ${pct}%, #f0b74b ${pct}% ${monitored ? (s.healthy+s.warning)/monitored*100 : 0}%, #e9edf4 0%)`;
 $('health-legend').innerHTML=[['Healthy',s.healthy,'#28a381'],['Warning',s.warning,'#f0b74b'],['Unchecked',s.unchecked,'#dce2ed']].map(([label,n,color])=>`<div class="legend-item"><span class="legend-square" style="background:${color}"></span>${label}<strong>${n}</strong></div>`).join('');
 $('host-name').textContent=host.hostname; $('host-memory').textContent=`${host.memory_percent}%`; $('memory-bar').style.width=`${host.memory_percent}%`;
 $('host-uptime').textContent=`${Math.floor(host.uptime_seconds/86400)}d ${Math.floor(host.uptime_seconds%86400/3600)}h`;
 $('lab-title').textContent=!lab.loaded ? 'Meet your new operations workspace' : lab.degraded ? 'A controlled failure is ready to investigate' : 'Recovery confirmed by your next check';
 $('lab-description').textContent=!lab.loaded ? 'Start with a local lab: three real endpoints, one controlled failure, and a recovery you can verify.' : lab.degraded ? 'The lab worker returns HTTP 503. Restore it and compare the saved observations.' : 'The lab worker now returns HTTP 200. Introduce another failure whenever you want to practise.';
 $('lab-action').textContent=!lab.loaded ? 'Start local lab' : lab.degraded ? 'Recover lab worker' : 'Simulate failure';
 $('lab-action').disabled=Boolean(model.active_run);
 $('run-checks-button').disabled=Boolean(model.active_run) || !s.monitoring;
 $('run-checks-button').querySelector('span').textContent=model.active_run ? 'Checking…' : 'Run checks';
 $('updated-at').textContent=`Updated ${new Date().toLocaleTimeString()}`;
 renderAbout();
}
function validateOverview(value){
 const invalid=()=>{throw new Error('The workspace snapshot is incomplete. Restart the console and refresh before making changes.');};
 if(!value||['services','runs','incidents','maintenance_windows'].some(key=>!Array.isArray(value[key])))invalid();
 if(['summary','host','lab','schedule'].some(key=>!value[key]||typeof value[key]!=='object'||Array.isArray(value[key])))invalid();
 if(value.services.some(service=>!service||['id','name','group','target','type'].some(key=>typeof service[key]!=='string')||typeof service.enabled!=='boolean'||!Number.isSafeInteger(service.version)||service.version<1))invalid();
 return value;
}
async function refresh(force=false) {
 if(refreshFlight){const pending=refreshFlight;await pending;if(!force)return await pending;return refresh(true);}
 const task=(async()=>{
  try {const next=validateOverview(await api('/api/overview'));model=next;render();$('connection-error').hidden=true;$('connection-status').classList.remove('disconnected');$('connection-label').textContent='Connected';return true;}
  catch(error){$('connection-status').classList.add('disconnected');$('connection-label').textContent='Disconnected';$('connection-error').textContent=`Connection interrupted. ${error.message}`;$('connection-error').hidden=false;$('about-data-status').textContent='Connection unavailable. Figures, if shown, reflect the last successful workspace refresh.';return false;}
 })();
 refreshFlight=task;
 try{return await task;}finally{if(refreshFlight===task)refreshFlight=null;}
}
async function change(path,method,body,options={}) {
 try {const result=await api(path,method,body,options);await refresh(true);return result;}
 catch(error){toast(error.message,true);if(error.status===412)await refresh(true);return null;}
}
function navigate() {
 const view=Object.hasOwn(titles,location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
 document.querySelectorAll('.page').forEach(p=>p.hidden=p.id!==`page-${view}`);
 document.querySelectorAll('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===view); b.setAttribute('aria-current',b.dataset.view===view ? 'page' : 'false');});
 document.querySelector('.heading-actions').hidden=view==='about';
 if(view==='about')window.scrollTo(0,0);
 const t=titles[view]; ['page-eyebrow','page-title','page-subtitle','breadcrumb-label'].forEach((id,i)=>$(id).textContent=t[i]);
 window.SignalMotion?.enter(view);
 if(view==='changes') loadChanges();
 if(view==='reliability') loadReliability();
 if(view==='evidence') loadEvidence();
 if(view==='triage') api('/api/triage/latest').then(r=>renderTriage(r.summary)).catch(e=>toast(e.message,true));
}
function openService(id=null) {
 if(!model){toast('Wait for the workspace to connect.',true);return;}
 const s=model.services.find(s=>s.id===id);if(id&&!s){toast('This service is no longer available.',true);return;}
 editing=id;editingVersion=s?.version??null;editingEnabled=s?.enabled??true;
 $('service-form').reset(); $('service-form-error').hidden=true;
 $('service-dialog-title').textContent=s ? 'Edit local service' : 'Connect a service';
 for(const [id,key] of [['name','name'],['group','group'],['type','type'],['target','target'],['timeout','timeout'],['status','expected_status']]) if(s) $(`field-${id}`).value=s[key];
 $('expected-status-label').hidden=$('field-type').value!=='http';
 $('service-dialog').showModal();
}
$('service-form').addEventListener('submit',async event=>{
 event.preventDefault(); const button=$('save-service-button'); button.disabled=true;
 try {
  const payload={name:$('field-name').value,group:$('field-group').value,type:$('field-type').value,target:$('field-target').value,timeout:Number($('field-timeout').value),expected_status:Number($('field-status').value),enabled:editingEnabled};
  await api(editing ? `/api/services/${editing}` : '/api/services',editing ? 'PATCH' : 'POST',payload,{version:editingVersion});
  $('service-dialog').close(); await refresh(true); toast('Service saved. Run a check to observe its health.');
 } catch(e) { $('service-form-error').textContent=e.message; $('service-form-error').hidden=false; }
 finally {button.disabled=false;}
});
$('field-type').addEventListener('change',()=>{$('expected-status-label').hidden=$('field-type').value!=='http';});
$('add-service-button').onclick=()=>openService();
$('refresh-button').onclick=()=>{refresh(); if(location.hash==='#evidence') loadEvidence();};
$('run-checks-button').onclick=()=>change('/api/checks','POST',{});
$('lab-action').onclick=()=>change('/api/demo','POST',{action:!model.lab.loaded ? 'seed' : model.lab.degraded ? 'recover' : 'degrade'});
$('service-search').oninput=renderServices; $('group-filter').onchange=renderServices;
document.addEventListener('click',async event=>{
 const button=event.target.closest('button'); if(!button) return;
 const d=button.dataset;
 if(d.view || d.go) {location.hash=d.view || d.go;closeMobileNavigation();}
 if(d.close) $(d.close).close();
 if(d.incident) openIncident(d.incident);
 if(d.maintenance) openMaintenance(d.maintenance);
 if(d.endMaintenance) {if(await change(`/api/maintenance/${d.endMaintenance}/end`,'POST',{})) {toast('Maintenance ended. The next check can observe this service.');}}
 if(d.reliabilityHistory) openReliabilityHistory(d.reliabilityHistory);
 if(d.latency) openLatencyObjective(d.latency);
 if(d.objective) openObjective(d.objective);
 if(d.inspect) openInspector(d.inspect);
 if(d.watch) toggleWatch(d.watch);
 if(d.edit) openService(d.edit);
 if(d.check) await change('/api/checks','POST',{service_ids:[d.check]});
 if(d.toggle) {
  const s=model.services.find(s=>s.id===d.toggle);
  const payload=Object.fromEntries(['name','group','type','target','timeout','expected_status','enabled'].map(k=>[k,s[k]])); payload.enabled=!s.enabled;
  await change(`/api/services/${s.id}`,'PATCH',payload,{version:s.version});
 }
 if(d.delete) {deleting=d.delete;deletingVersion=model.services.find(s=>s.id===deleting)?.version; $('delete-description').textContent=`Remove ${model.services.find(s=>s.id===deleting).name} from this workspace?`; $('delete-dialog').showModal();}
 if(d.run) {
  const r=model.runs.find(r=>r.id===d.run);
  $('run-details').innerHTML=`<div class="run-detail-summary">${badge(r.state)} <span>${date(r.started_at)}</span></div>${r.error ? `<p>${esc(r.error)}</p>` : ''}${r.report ? `<p>${r.report.summary.healthy} healthy · ${r.report.summary.warning} warnings</p><div class="table-wrap"><table><thead><tr><th>Service</th><th>Status</th><th>Observation</th><th>Duration</th></tr></thead><tbody>${r.report.services.map(s=>`<tr><td>${esc(s.name)}</td><td>${badge(s.status)}</td><td>${esc(s.detail.status)}${s.detail.http_status ? ` · HTTP ${esc(s.detail.http_status)}` : ''}</td><td>${duration(s.detail.duration_ms)}</td></tr>`).join('')}</tbody></table></div>` : '<p>The run has no completed report yet.</p>'}`;
  $('run-dialog').showModal();
 }
 if(d.verify) {
  button.disabled=true; button.textContent='Verifying…';
  try {const r=await api(`/api/evidence/${encodeURIComponent(d.verify)}/verify`,'POST',{}); toast(r.status==='verified' ? 'All declared evidence files verified.' : `Evidence needs review: ${(r.issues || []).length} issues.`,r.status!=='verified'); await loadEvidence();}
  catch(e){toast(e.message,true); button.disabled=false;button.textContent='Verify integrity';}
 }
});
$('confirm-delete').onclick=async()=>{if(await change(`/api/services/${deleting}`,'DELETE',undefined,{version:deletingVersion})) {$('delete-dialog').close();toast('Service removed. Previous check history was kept.');}};
$('sample-log').onclick=()=>{
 const timestamp=new Date().toISOString(); $('log-input').value=['request timed out after 3 seconds','request timed out after 3 seconds','database connection refused','worker started'].map((message,i)=>JSON.stringify({timestamp,level:i===3 ? 'INFO' : 'ERROR',message})).join('\n');
};
$('log-file').onchange=async event=>{
 const file=event.target.files[0]; if(!file)return;
 if(file.size>262144){toast('Choose a file smaller than 256 KiB.',true);event.target.value='';return;}
 try{$('log-input').value=await file.text();}catch(e){toast('The file could not be read.',true);}
};
function renderTriage(r) {
 if(!r){$('triage-results').innerHTML=empty('A useful summary starts here','Paste a log or load the sample to inspect recurring errors.');return;}
 $('triage-results').innerHTML=`<div class="triage-cards">${[['Records',r.counts.selected_records],['Errors',(r.levels.ERROR || 0)+(r.levels.CRITICAL || 0)],['Malformed',r.counts.malformed_lines]].map(([label,n])=>`<div class="triage-card"><strong>${n}</strong><span>${label}</span></div>`).join('')}</div>${r.truncated ? '<div class="notice info">Input limit reached. This is a partial summary.</div>' : ''}<h3 class="section-label">ERROR CATEGORIES</h3>${Object.entries(r.categories).map(([c,n])=>`<div class="category-line"><span>${esc(c)}</span><strong>${n}</strong></div>`).join('') || '<p class="muted">No classified errors.</p>'}<h3 class="section-label">RECURRING PATTERNS</h3>${r.patterns.slice(0,10).map(p=>`<div class="pattern-item"><div><strong>${esc(p.category)}</strong><span>${p.count} occurrence${p.count===1 ? '' : 's'}</span></div><code>${esc(p.fingerprint.slice(0,18))}</code></div>`).join('') || '<p class="muted">No error patterns found.</p>'}<p class="small-note left">Fingerprints are private to this analysis. Raw messages are not saved.</p>`;
}
$('triage-button').onclick=async()=>{
 const b=$('triage-button');b.disabled=true;b.textContent='Analysing…';
 try {const r=await api('/api/triage','POST',{text:$('log-input').value});renderTriage(r);$('log-input').value='';$('log-file').value='';toast('Summary saved locally. Raw input discarded.');}
 catch(e){toast(e.message,true);}finally{b.disabled=false;b.textContent='Analyse log';}
};
async function loadEvidence() {
 try {const r=await api('/api/evidence');$('evidence-grid').innerHTML=r.items.length ? r.items.map(e=>`<article class="panel evidence-card"><div class="evidence-icon">▱</div><h2>${esc(e.name)}</h2><p class="muted">${date(e.created_at)}</p><div class="evidence-status">${badge(e.status)} ${badge(e.integrity)}</div><div class="evidence-numbers"><div><strong>${e.events}</strong><span>Events</span></div><div><strong>${e.errors}</strong><span>Errors</span></div><div><strong>${e.artifacts}</strong><span>Files</span></div></div><div class="evidence-actions"><button class="button secondary" data-verify="${esc(e.name)}">Verify integrity</button><a class="button primary" target="_blank" rel="noopener" href="/api/evidence/${encodeURIComponent(e.name)}/timeline">Open timeline</a></div></article>`).join('') : empty('No investigation packs yet','Existing packs in reports/investigations appear here automatically.');}
 catch(e){$('evidence-grid').innerHTML=empty('Evidence unavailable',e.message);}
}
let incidentSelection = null;
function renderIncidents() {
 const items=model.incidents || [];
 for(const state of ['open','acknowledged','resolved']) $(`incidents-${state}`).textContent=items.filter(i=>i.state===state).length;
 $('nav-incident-count').textContent=items.filter(i=>i.state!=='resolved').length;
 const filter=$('incident-filter').value;
 const shown=items.filter(i=>filter==='all' || (filter==='active' ? i.state!=='resolved' : i.state==='resolved'));
 $('incident-table').innerHTML=shown.length ? `<div class="table-wrap"><table><thead><tr><th>Service</th><th>Status</th><th>Owner</th><th>Failed checks</th><th>Last warning</th><th>Actions</th></tr></thead><tbody>${shown.map(i=>`<tr><td><strong>${esc(i.service_name)}</strong><div class="service-target">${esc(i.target)}</div></td><td>${badge(i.state)}</td><td>${esc(i.owner || 'Unassigned')}</td><td>${i.failures}</td><td>${date(i.last_seen)}</td><td><button class="text-button" data-incident="${i.id}">Investigate</button></td></tr>`).join('')}</tbody></table></div>` : empty('No incidents in this view', 'Run a check or use the local lab to investigate a controlled failure.');
}
function openIncident(identity) {
 const incident=model.incidents.find(i=>i.id===identity); if(!incident)return;
 incidentSelection={id:identity,version:incident.version};
 $('export-notes').checked=false;
 resetIncidentExport();
 $('incident-title').textContent=incident.service_name;
 $('incident-summary').innerHTML=`<div class="run-detail-summary">${badge(incident.state)}<span>Opened ${date(incident.opened_at)}</span></div><p class="mono incident-target">${esc(incident.target)}</p><p>${incident.failures} failed checks observed${incident.resolution ? ` · ${esc(incident.resolution.replaceAll('_',' '))} at ${date(incident.resolved_at)}` : ''}</p>`;
 $('incident-owner').value=incident.owner; $('incident-note').value=''; $('incident-form-error').hidden=true;
 $('incident-owner').disabled=incident.state==='resolved';
 $('incident-acknowledge').hidden=incident.state!=='open'; $('incident-assign').hidden=incident.state==='resolved';
 $('incident-events').innerHTML=incident.events.map(e=>`<article class="incident-event"><div><strong>${esc(e.kind)}</strong><time>${date(e.created_at)}</time></div><p>${esc(e.detail)}</p></article>`).join('');
 if(!$('incident-dialog').open)$('incident-dialog').showModal();
}
async function updateIncident(action) {
 if(!incidentSelection)return;
 const controls=[...$('incident-form').querySelectorAll('button')];controls.forEach(b=>b.disabled=true);
 try {
  await api(`/api/incidents/${incidentSelection.id}`,'PATCH',{version:incidentSelection.version,action,owner:$('incident-owner').value,note:$('incident-note').value});
  await refresh();openIncident(incidentSelection.id);toast('Incident updated.');
 } catch(error) {$('incident-form-error').textContent=error.message;$('incident-form-error').hidden=false;}
 finally {controls.forEach(b=>b.disabled=false);}
}
$('incident-filter').onchange=renderIncidents;
$('incident-form').onsubmit=event=>{event.preventDefault();updateIncident('acknowledge');};
$('incident-assign').onclick=()=>updateIncident('assign');
$('incident-add-note').onclick=()=>updateIncident('note');
let scheduleBusy = false, scheduleInitialised = false;
function renderSchedule() {
 const schedule=model.schedule;
 if(!schedule)return;
 $('schedule-state').textContent=schedule.enabled ? 'Running' : 'Stopped';
 $('schedule-state').className='badge '+(schedule.enabled ? 'healthy' : 'paused');
 $('schedule-next').textContent=schedule.enabled ? `Next check: ${date(schedule.next_check_at)} · every ${schedule.interval_seconds} seconds` : 'Schedules are stopped. Manual checks remain available.';
 $('schedule-last').textContent=`${schedule.last_result}. Schedules stay stopped after a console restart.`;
 if(!scheduleInitialised){$('schedule-interval').value=schedule.interval_seconds;scheduleInitialised=true;}
 $('schedule-start').textContent=schedule.enabled ? 'Update interval' : 'Start schedule';
 $('schedule-start').disabled=scheduleBusy;
 $('schedule-stop').disabled=scheduleBusy || !schedule.enabled;
}
async function setSchedule(enabled) {
 const interval=Number($('schedule-interval').value);
 if(enabled && !$('schedule-form').reportValidity())return;
 scheduleBusy=true;renderSchedule();
 try {
  await api('/api/schedule','PATCH',{enabled,interval_seconds:enabled ? interval : model.schedule.interval_seconds});
  await refresh();toast(enabled ? 'Schedule enabled. First check runs after the selected interval.' : 'Schedule stopped. A running check will finish.');
 } catch(error){toast(error.message,true);}
 finally{scheduleBusy=false;renderSchedule();}
}
$('schedule-form').onsubmit=event=>{event.preventDefault();setSchedule(true);};
$('schedule-stop').onclick=()=>setSchedule(false);
let maintenanceService = null;
const windowDate=value=>date(new Date(value*1000).toISOString());
function renderMaintenance() {
 const windows=model.maintenance_windows || [];
 $('maintenance-history').innerHTML=windows.length ? `<div class="table-wrap"><table><thead><tr><th>Service</th><th>Reason</th><th>Status</th><th>Planned end</th><th>Actions</th></tr></thead><tbody>${windows.map(w=>`<tr><td>${esc(w.service_name)}</td><td class="maintenance-reason">${esc(w.reason)}</td><td>${badge(w.state)}</td><td>${windowDate(w.expires_at)}</td><td>${w.state==='active' ? `<button class="text-button" data-end-maintenance="${w.id}">End now</button>` : '—'}</td></tr>`).join('')}</tbody></table></div>` : empty('No maintenance windows yet','Use a service’s Maintenance control before planned work.');
}
function openMaintenance(identity) {
 const service=model.services.find(s=>s.id===identity);if(!service)return;
 if(service.maintenance){location.hash='services';toast(`Maintenance until ${windowDate(service.maintenance.expires_at)}: ${service.maintenance.reason}`);return;}
 maintenanceService=identity;
 $('maintenance-service-name').textContent=service.name;
 $('maintenance-form').reset();$('maintenance-error').hidden=true;
 $('maintenance-dialog').showModal();
}
$('maintenance-form').onsubmit=async event=>{
 event.preventDefault();$('maintenance-save').disabled=true;
 try {
  await api(`/api/services/${maintenanceService}/maintenance`,'POST',{duration_minutes:Number($('maintenance-duration').value),reason:$('maintenance-reason').value});
  $('maintenance-dialog').close();await refresh();toast('Maintenance started. Existing incidents stay open.');
 }catch(error){$('maintenance-error').textContent=error.message;$('maintenance-error').hidden=false;}
 finally{$('maintenance-save').disabled=false;}
};
const comparisonLabels={new_failure:'New failure',recovered:'Recovered',ongoing_failure:'Ongoing failure',unchanged_healthy:'Still healthy',added_to_run:'Added to run',absent_from_run:'Absent from run',configuration_changed:'Configuration changed',maintenance_boundary:'Maintenance boundary'};
let comparisonBusy=false;
function renderRunChoices() {
 const completed=model.runs.filter(r=>r.state==='completed');
 for(const id of ['compare-baseline','compare-current']) {
  const select=$(id),previous=select.value;
  if(document.activeElement===select)continue;
  select.innerHTML=completed.map(r=>`<option value="${r.id}">${date(r.started_at)} · ${esc(r.source || 'manual')} · ${r.report.summary.healthy}/${r.report.summary.total} healthy · ${r.id.slice(0,6)}</option>`).join('');
  if(completed.some(r=>r.id===previous))select.value=previous;
  else select.value=(id==='compare-baseline' ? completed[1] : completed[0])?.id || '';
 }
 $('compare-submit').disabled=comparisonBusy || completed.length<2;
 if(completed.length<2 && !$('compare-results').hasChildNodes())$('compare-results').innerHTML=empty('Two completed runs are needed','Run checks before and after a change, then compare the observations.');
}
$('compare-form').onsubmit=async event=>{
 event.preventDefault();comparisonBusy=true;$('compare-submit').disabled=true;$('compare-error').hidden=true;
 try {
  const report=await api('/api/runs/compare','POST',{baseline_id:$('compare-baseline').value,current_id:$('compare-current').value});
  const changes=Object.entries(report.counts).filter(([,count])=>count>0);
  $('compare-results').innerHTML=`<div class="comparison-summary">${changes.map(([key,count])=>`<div><strong>${count}</strong><span>${comparisonLabels[key]}</span></div>`).join('')}</div><p class="small-note left comparison-caption">Baseline ${date(report.baseline.started_at)} compared with ${date(report.current.started_at)}. Absent services may be paused, in maintenance or outside a partial check. Duration differences are observations, not a performance guarantee.</p><div class="table-wrap"><table><thead><tr><th>Service</th><th>Change</th><th>Before</th><th>After</th><th>Duration difference</th></tr></thead><tbody>${report.services.map(s=>`<tr><td>${esc(s.name)}</td><td>${comparisonLabels[s.classification]}</td><td>${s.previous_status ? badge(s.previous_status) : 'Not observed'}</td><td>${s.current_status ? badge(s.current_status) : 'Not observed'}</td><td class="mono">${s.duration_delta_ms===null ? 'Not comparable' : `${s.duration_delta_ms>0 ? '+' : ''}${s.duration_delta_ms} ms`}</td></tr>`).join('')}</tbody></table></div>`;
 }catch(error){$('compare-error').textContent=error.message;$('compare-error').hidden=false;$('compare-results').replaceChildren();}
 finally{comparisonBusy=false;renderRunChoices();}
};
let incidentExport=null;
function resetIncidentExport() {
 incidentExport=null;$('export-save-local').disabled=true;$('export-saved').hidden=true;$('export-download').disabled=true;$('export-content').hidden=true;$('export-content').textContent='';$('export-summary').hidden=true;$('export-error').hidden=true;
}
$('export-format').onchange=resetIncidentExport;
$('export-notes').onchange=resetIncidentExport;
$('export-preview').onclick=async()=>{
 if(!incidentSelection)return;
 const selected=incidentSelection.id,format=$('export-format').value,includeNotes=$('export-notes').checked;
 resetIncidentExport();$('export-preview').disabled=true;
 try {
  const result=await api(`/api/incidents/${selected}/export`,'POST',{format,include_notes:includeNotes});
  if(incidentSelection.id!==selected || $('export-format').value!==format || $('export-notes').checked!==includeNotes)return;
  incidentExport=result;$('export-content').textContent=result.content;$('export-content').hidden=false;
  $('export-summary').textContent=`${result.summary.state} · ${result.summary.activity_entries} activity entries · ${result.summary.evidence_entries} retained observations · notes ${result.summary.notes_included ? 'included' : 'excluded'}`;
  $('export-summary').hidden=false;$('export-download').disabled=false;$('export-save-local').disabled=false;
 } catch(error){$('export-error').textContent=error.message;$('export-error').hidden=false;}
 finally{$('export-preview').disabled=false;}
};
$('export-save-local').onclick=async()=>{
 if(!incidentExport)return;
 const preview=incidentExport.preview_id;$('export-save-local').disabled=true;$('export-error').hidden=true;
 try {
  const saved=await api(`/api/exports/${preview}/save`,'POST',{});
  if(incidentExport?.preview_id!==preview)return;
  $('export-saved').textContent=`Saved: ${saved.path} · ${saved.bytes} bytes · SHA-256: ${saved.sha256}`;$('export-saved').hidden=false;
  toast('Previewed report saved in reports/incident-exports.');
 }catch(error){$('export-error').textContent=error.message;$('export-error').hidden=false;}
 finally{if(incidentExport?.preview_id===preview)$('export-save-local').disabled=false;}
};
$('export-download').onclick=()=>{
 if(!incidentExport)return;
 const url=URL.createObjectURL(new Blob([incidentExport.content],{type:incidentExport.media_type+';charset=utf-8'}));
 const link=document.createElement('a');link.href=url;link.download=incidentExport.filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 toast('Report downloaded locally. Review it before sharing.');
};
let reliabilityData=null,reliabilityLoading=false,objectiveService=null;
const objectiveLabels={met:'Meeting target',below_target:'Below target',insufficient_data:'Need more samples'};
async function loadReliability() {
 if(reliabilityLoading)return;reliabilityLoading=true;
 try {
  reliabilityReview=await api('/api/reliability/review');reliabilityData=reliabilityReview.reliability;renderReliabilityReview();const services=reliabilityData.services;
  $('reliability-met').textContent=services.filter(s=>s.status==='met').length;
  $('reliability-below').textContent=services.filter(s=>s.status==='below_target').length;
  $('reliability-insufficient').textContent=services.filter(s=>s.status==='insufficient_data').length;
  $('reliability-table').innerHTML=services.length ? `<div class="table-wrap"><table><thead><tr><th>Service</th><th>Objective</th><th>Observed healthy</th><th>Evidence</th><th>Remaining allowance</th><th>Availability assessment</th><th>Latency objective</th><th>Actions</th></tr></thead><tbody>${services.map(s=>`<tr><td><strong>${esc(s.name)}</strong><div class="muted">${esc(s.group)}${!s.enabled ? ' · paused' : s.maintenance ? ' · maintenance' : ''}</div></td><td>${s.target_percent}% over ${s.window_hours}h<div class="muted">${s.configured ? 'Saved objective' : 'Suggested default'}</div></td><td>${s.achieved_percent===null ? 'No observations' : `${s.achieved_percent}%`}</td><td>${s.healthy} healthy / ${s.samples} checks<div class="muted">Minimum ${s.min_samples}</div></td><td>${s.samples ? `${s.remaining_allowance} checks` : 'No allowance yet'}</td><td><span class="badge ${s.status}">${objectiveLabels[s.status]}</span></td><td>${s.latency.enabled ? `<span class="badge ${s.latency.status}">${objectiveLabels[s.latency.status]}</span><div>${s.latency.target_percent}% within ${s.latency.threshold_ms} ms</div><div class="muted">${s.latency.achieved_percent===null ? 'No timed successes' : `${s.latency.achieved_percent}% observed`} · ${s.latency.timed_healthy_checks}/${s.latency.healthy_checks} successes timed</div>` : 'Not enabled'}</td><td><div class="row-actions"><button class="text-button" data-reliability-history="${s.id}">View history</button><button class="text-button" data-objective="${s.id}">Set objective</button><button class="text-button" data-latency="${s.id}">Latency goal</button></div></td></tr>`).join('')}</tbody></table></div>` : empty('No services to evaluate','Add a local service or start the lab, then collect check observations.');
  $('reliability-updated').textContent=`Evaluated ${date(reliabilityData.as_of)}. History retention is limited to 200 runs; sparse/manual checks may be unrepresentative.`;
 }catch(error){$('reliability-table').innerHTML=empty('Could not load reliability',error.message);}
 finally{reliabilityLoading=false;}
}
function openObjective(identity) {
 const service=reliabilityData?.services.find(s=>s.id===identity);if(!service)return;
 objectiveService=identity;$('objective-name').textContent=service.name;
 $('objective-target').value=service.target_percent;$('objective-window').value=service.window_hours;$('objective-minimum').value=service.min_samples;
 $('objective-error').hidden=true;$('objective-dialog').showModal();
}
$('objective-form').onsubmit=async event=>{
 event.preventDefault();$('objective-save').disabled=true;
 try {
  await api(`/api/services/${objectiveService}/objective`,'PATCH',{target_percent:Number($('objective-target').value),window_hours:Number($('objective-window').value),min_samples:Number($('objective-minimum').value)});
  $('objective-dialog').close();await loadReliability();toast('Service objective saved.');
 }catch(error){$('objective-error').textContent=error.message;$('objective-error').hidden=false;}
 finally{$('objective-save').disabled=false;}
};
$('reliability-refresh').onclick=loadReliability;
setInterval(()=>{if(!document.hidden && location.hash==='#reliability')loadReliability();},10000);
let historyRequest=0;
async function openReliabilityHistory(identity) {
 const request=++historyRequest;
 $('history-title').textContent='Service history';$('history-content').textContent='Loading observations…';
 if(!$('reliability-history-dialog').open)$('reliability-history-dialog').showModal();
 try {
  const h=await api(`/api/reliability/${identity}`);if(request!==historyRequest)return;
  $('history-title').textContent=h.service.name;
  const trend=h.trend.status==='insufficient_data' ? 'More observations needed for a trend' : `${h.trend.status}: ${h.trend.previous_percent}% to ${h.trend.recent_percent}% (${h.trend.difference_pp>0 ? '+' : ''}${h.trend.difference_pp} percentage points)`;
  $('history-content').innerHTML=`<div class="notice info">${esc(h.scope)}</div><div class="history-metrics"><div><strong>${h.consecutive_warnings}</strong><span>Latest consecutive warnings</span></div><div><strong>${duration(h.p95_probe_ms)}</strong><span>P95 probe duration · ${h.timed_samples} timed checks</span></div></div><h3>Sampled health over ${h.service.window_hours} hours</h3><p class="small-note left">Twelve equal time buckets, oldest to newest. Empty buckets are gaps in evidence.</p><div class="history-chart" role="list" aria-label="Sampled healthy checks by time bucket">${h.buckets.map(b=>`<div class="history-bucket" role="listitem" aria-label="${esc(date(b.start))} to ${esc(date(b.end))}: ${b.samples ? `${b.healthy_percent}% healthy from ${b.samples} checks` : 'No observations'}"><div class="history-bar-track ${b.samples ? '' : 'no-data'}"><div style="height:${b.healthy_percent ?? 0}%"></div></div><strong>${b.samples ? `${Math.round(b.healthy_percent)}%` : 'Gap'}</strong><span>${b.samples} checks</span></div>`).join('')}</div><p class="small-note left">${date(h.buckets[0].start)} to ${date(h.buckets[11].end)}</p><h3>Recent sample trend</h3><p>${esc(trend)}</p><p class="small-note left">${h.trend.samples_per_group ? `Equal groups of ${h.trend.samples_per_group} observations, newest versus preceding. With an odd sample count, the oldest extra observation is omitted. Descriptive only; not a forecast.` : "At least six observations and the configured minimum are required. No trend is inferred from sparse evidence."}</p><h3>Latest observations</h3><p class="small-note left">Showing ${Math.min(50,h.observations.length)} of ${h.observations.length} matching observations. Probe duration includes process overhead. Close and reopen to refresh.</p>${h.observations.length ? `<div class="table-wrap"><table><thead><tr><th>Finished</th><th>Trigger</th><th>Health</th><th>Probe result</th><th>Duration</th></tr></thead><tbody>${h.observations.slice(0,50).map(o=>`<tr><td>${date(o.finished_at)}</td><td>${esc(o.source)}</td><td>${badge(o.status)}</td><td>${esc(o.probe_status || 'Not recorded')}${o.http_status ? ` · HTTP ${esc(o.http_status)}` : ''}</td><td>${duration(o.duration_ms)}</td></tr>`).join('')}</tbody></table></div>` : empty('No matching observations','Run checks for the current configuration to collect evidence.')}`;
 }catch(error){if(request===historyRequest)$('history-content').textContent=error.message;}
}
let latencyService=null;
function openLatencyObjective(identity) {
 const service=reliabilityData?.services.find(s=>s.id===identity);if(!service)return;
 latencyService=identity;$('latency-service-name').textContent=service.name;
 $('latency-enabled').checked=service.latency.enabled;$('latency-threshold').value=service.latency.threshold_ms;$('latency-target').value=service.latency.target_percent;
 $('latency-error').hidden=true;$('latency-dialog').showModal();
}
$('latency-form').onsubmit=async event=>{
 event.preventDefault();$('latency-save').disabled=true;
 try {
  await api(`/api/services/${latencyService}/latency-objective`,'PATCH',{enabled:$('latency-enabled').checked,threshold_ms:Number($('latency-threshold').value),target_percent:Number($('latency-target').value)});
  $('latency-dialog').close();await loadReliability();toast('Latency objective saved.');
 }catch(error){$('latency-error').textContent=error.message;$('latency-error').hidden=false;}
 finally{$('latency-save').disabled=false;}
};
let reliabilityReview=null;
const reviewLabels={action_required:'Target miss',evidence_needed:'Evidence needed',deferred:'Deferred',within_target:'Within saved targets'};
const reviewReasons={availability_objective_not_saved:'Save an availability objective; the default is only a suggestion.',availability_below_target:'Availability is below its saved target. Review warnings and compare check runs.',availability_needs_samples:'Collect the configured minimum of observations before assessing availability.',latency_below_target:'Successful probes are missing the saved latency target. Inspect probe timings.',latency_missing_timings:'Some successful checks lack valid timings; latency assessment is withheld.',latency_needs_samples:'Collect more successfully timed observations for the latency assessment.'};
function renderReliabilityReview() {
 if(!reliabilityReview)return;
 const filter=$('review-filter').value,items=reliabilityReview.items.filter(item=>filter==='all' || item.category===filter),counts=reliabilityReview.counts;
 $('review-counts').textContent=`${counts.action_required} target misses · ${counts.evidence_needed} need evidence/settings · ${counts.deferred} deferred · ${counts.within_target} within saved targets · ${date(reliabilityReview.as_of)}`;
 $('review-items').innerHTML=items.length ? items.map(item=>`<article class="review-item"><div class="review-item-heading"><div><strong>${esc(item.name)}</strong><span class="muted">${esc(item.group)}</span></div><span class="badge ${item.category}">${reviewLabels[item.category]}</span></div>${item.deferred_reason ? `<p>${item.deferred_reason==='paused' ? 'Service is paused.' : 'Service is in maintenance.'} Historical assessments are retained; this is not a recovery.</p>` : ''}${item.reasons.map(reason=>`<p>${reviewReasons[reason]}</p>`).join('') || '<p>Saved objectives meet their required evidence and targets in retained observations.</p>'}<div class="review-item-actions"><button class="text-button" data-reliability-history="${item.id}">View evidence</button><button class="text-button" data-objective="${item.id}">Review objective</button>${item.incidents.slice(0,3).map(incident=>`<button class="text-button" data-incident="${incident.id}">Open incident · ${esc(incident.owner || 'Unassigned')}</button>`).join('')}</div><p class="small-note left">${item.samples} matching checks · ${item.incidents.length} active incident${item.incidents.length===1 ? '' : 's'}</p></article>`).join('') : empty('No services in this review category','Choose another filter to inspect the remaining services.');
}
$('review-filter').onchange=renderReliabilityReview;
let reviewExport=null,reviewExportCategory='all';
function resetReviewExport() {
 reviewExport=null;$('review-export-save').disabled=true;$('review-export-content').hidden=true;$('review-export-content').textContent='';$('review-export-saved').hidden=true;$('review-export-error').hidden=true;
}
$('review-export-open').onclick=()=>{
 reviewExportCategory=$('review-filter').value;resetReviewExport();$('review-export-summary').textContent=`Selected category: ${reviewExportCategory}. Preview captures current data.`;$('review-export-dialog').showModal();
};
$('review-export-format').onchange=resetReviewExport;
$('review-export-preview').onclick=async()=>{
 resetReviewExport();$('review-export-preview').disabled=true;
 try {
  const format=$('review-export-format').value,result=await api('/api/reliability/export','POST',{format,category:reviewExportCategory});
  if($('review-export-format').value!==format)return;
  reviewExport=result;$('review-export-content').textContent=result.content;$('review-export-content').hidden=false;$('review-export-save').disabled=false;
  $('review-export-summary').textContent=`${result.summary.services} services · ${result.summary.category} · evaluated ${date(result.summary.as_of)}`;
 }catch(error){$('review-export-error').textContent=error.message;$('review-export-error').hidden=false;}
 finally{$('review-export-preview').disabled=false;}
};
$('review-export-save').onclick=async()=>{
 if(!reviewExport)return;const preview=reviewExport.preview_id;$('review-export-save').disabled=true;
 try {
  const saved=await api(`/api/exports/${preview}/save`,'POST',{});if(reviewExport?.preview_id!==preview)return;
  $('review-export-saved').textContent=`Saved: ${saved.path} · ${saved.bytes} bytes · SHA-256: ${saved.sha256}`;$('review-export-saved').hidden=false;
 }catch(error){$('review-export-error').textContent=error.message;$('review-export-error').hidden=false;}
 finally{if(reviewExport?.preview_id===preview)$('review-export-save').disabled=false;}
};
let bulkPlan=null,bulkGeneration=0;
function resetBulkPlan() {bulkGeneration++;bulkPlan=null;$('bulk-apply').disabled=true;$('bulk-plan').replaceChildren();$('bulk-summary').textContent='';$('bulk-error').hidden=true;}
$('bulk-objective-open').onclick=()=>{
 resetBulkPlan();$('bulk-objective-form').reset();
 $('bulk-group').innerHTML='<option value="">All services</option>'+[...new Set((reliabilityData?.services || []).map(s=>s.group))].sort().map(g=>`<option value="${esc(g)}">${esc(g)}</option>`).join('');
 $('bulk-objective-dialog').showModal();
};
for(const id of ['bulk-group','bulk-target','bulk-window','bulk-minimum'])$(id).addEventListener('input',resetBulkPlan);
$('bulk-objective-form').onsubmit=async event=>{
 event.preventDefault();resetBulkPlan();const generation=bulkGeneration;$('bulk-preview').disabled=true;
 try {
  const ids=(reliabilityData?.services || []).filter(s=>!$('bulk-group').value || s.group===$('bulk-group').value).map(s=>s.id);
  const plan=await api('/api/objectives/preview','POST',{service_ids:ids,objective:{target_percent:Number($('bulk-target').value),window_hours:Number($('bulk-window').value),min_samples:Number($('bulk-minimum').value)}});
  if(generation!==bulkGeneration)return;bulkPlan=plan;
  const describe=value=>value ? `${value.target_percent}% · ${value.window_hours}h · minimum ${value.min_samples}` : 'No saved objective';
  $('bulk-summary').textContent=`${plan.items.length} selected · ${plan.changed} changes · preview valid for 10 minutes`;
  $('bulk-plan').innerHTML=`<div class="table-wrap"><table><thead><tr><th>Service</th><th>Before</th><th>After</th></tr></thead><tbody>${plan.items.map(item=>`<tr><td>${esc(item.name)}</td><td>${describe(item.before)}</td><td>${describe(item.after)}${item.changed ? '' : ' · unchanged'}</td></tr>`).join('')}</tbody></table></div>`;
  $('bulk-apply').disabled=plan.changed===0;
 }catch(error){$('bulk-error').textContent=error.message;$('bulk-error').hidden=false;}
 finally{$('bulk-preview').disabled=false;}
};
$('bulk-apply').onclick=async()=>{
 if(!bulkPlan)return;$('bulk-apply').disabled=true;$('bulk-preview').disabled=true;
 try {const result=await api(`/api/objectives/${bulkPlan.plan_id}/apply`,'POST',{});bulkPlan=null;$('bulk-summary').textContent=`Applied to ${result.applied} services; ${result.changed} objectives changed.`;await loadReliability();toast('Bulk objective update applied.');}
 catch(error){bulkPlan=null;$('bulk-error').textContent=error.message;$('bulk-error').hidden=false;}
 finally{$('bulk-preview').disabled=false;}
};
window.addEventListener('hashchange',navigate);
navigate();refresh();
setInterval(()=>{if(!document.hidden)refresh();},2000);


function renderChanges() {
 const query=$('change-search').value.toLowerCase();
 const items=changeItems.filter(item=>JSON.stringify(item).toLowerCase().includes(query));
 $('change-count').textContent=`${items.length} matching entries / ${changeItems.length} loaded`;
 const values=value=>value===null?'—':Object.entries(value).map(([key,val])=>`${key}: ${val}`).join(' · ');
 $('change-table').innerHTML=items.length?`<div class="table-wrap"><table><thead><tr><th>When</th><th>Service</th><th>Action</th><th>Before</th><th>After</th></tr></thead><tbody>${items.map(item=>`<tr><td>${esc(date(item.created_at))}</td><td>${esc(item.service_name)}</td><td>${esc(item.kind)}</td><td>${esc(values(item.before_value))}</td><td>${esc(values(item.after_value))}</td></tr>`).join('')}</tbody></table></div>`:empty('No matching changes', 'Service and objective edits appear here after they are saved.');
 $('change-more').hidden=changeCursor===null;
}
async function loadChanges(older=false) {
 if(changeBusy)return;
 changeBusy=true;$('change-refresh').disabled=true;$('change-more').disabled=true;
 try {
  const result=await api('/api/changes'+(older&&changeCursor?`?before=${changeCursor}`:''));
  changeItems=older?[...changeItems,...result.items]:result.items;changeCursor=result.next_cursor;renderChanges();
 } catch(error){toast(error.message,true);}
 finally{changeBusy=false;$('change-refresh').disabled=false;$('change-more').disabled=false;}
}
$('change-search').addEventListener('input',renderChanges);
$('change-refresh').addEventListener('click',()=>loadChanges());
$('change-more').addEventListener('click',()=>loadChanges(true));

// Workspace navigation, preferences and service discovery stay on this device.
function renderAttention() {
 if(!model)return;
 const incidents=model.incidents.filter(i=>i.state!=='resolved').length;
 const warnings=model.services.filter(s=>serviceState(s)==='warning').length;
 const unchecked=model.services.filter(s=>serviceState(s)==='unchecked').length;
 $('attention-items').innerHTML=[
  [incidents,'Active incidents','Review ownership and response','incidents','incident'],
  [warnings,'Service warnings','Inspect the latest failed probes','services','warning'],
  [unchecked,'Awaiting first check','Build evidence for these services','services','unchecked']
 ].map(([count,title,description,view,filter])=>`<button class="attention-card ${count?'has-items':''}" data-attention="${filter}" data-destination="${view}"><span class="attention-number">${count}</span><span><strong>${title}</strong><small>${description}</small></span><span class="attention-arrow" aria-hidden="true">↗</span></button>`).join('');
}
function closeMobileNavigation(){const wasOpen=document.body.classList.contains('navigation-open');document.body.classList.remove('navigation-open');$('mobile-menu').setAttribute('aria-expanded','false');$('mobile-menu').setAttribute('aria-label','Open navigation');if(wasOpen)$('mobile-menu').focus();}
function openCommandMenu(){
 if(document.querySelector('dialog[open]'))return;
 $('command-input').value='';renderCommands();$('command-dialog').showModal();$('command-input').focus();
}
function renderCommands(){
 const query=$('command-input').value.trim().toLowerCase();
 const pages=Object.entries(titles).map(([view,value])=>({label:value[3],detail:'Go to page',view}));
 const services=(model?.services||[]).map(service=>({label:service.name,detail:`${service.group} · ${serviceState(service)}`,service:service.id}));
 const items=[...pages,...services].filter(item=>`${item.label} ${item.detail} ${item.view||''}`.toLowerCase().includes(query)).slice(0,30);
 $('command-count').textContent=`${items.length} result${items.length===1?'': 's'}${items.length===30?' · refine your search for more':''}`;
 $('command-results').innerHTML=items.length?items.map(item=>`<button class="command-result" ${item.view?`data-command-view="${item.view}"`:`data-command-service="${item.service}"`}><span class="command-result-icon" aria-hidden="true">${item.view?'↗':'◈'}</span><span><strong>${esc(item.label)}</strong><small>${esc(item.detail)}</small></span><span class="command-enter" aria-hidden="true">↵</span></button>`).join(''):empty('No results found','Search for a page name, service or group.');
}
function applyDensity(compact){document.body.classList.toggle('compact',compact);$('density-toggle').setAttribute('aria-pressed',String(compact));$('density-toggle').textContent=compact?'Comfortable view':'Compact view';}
try{applyDensity(localStorage.getItem('signaldesk-density')==='compact');}catch{applyDensity(false);}
$('density-toggle').onclick=()=>{const compact=!document.body.classList.contains('compact');applyDensity(compact);try{localStorage.setItem('signaldesk-density',compact?'compact':'comfortable');}catch{toast('View changed for this session; browser storage is unavailable.');}};
$('service-status').onchange=renderServices;$('service-sort').onchange=renderServices;
$('command-open').onclick=openCommandMenu;$('command-input').oninput=renderCommands;
$('mobile-menu').onclick=()=>{const open=document.body.classList.toggle('navigation-open');$('mobile-menu').setAttribute('aria-expanded',String(open));$('mobile-menu').setAttribute('aria-label',open?'Close navigation':'Open navigation');if(open)$('workspace-navigation').querySelector('button.active')?.focus();};
$('attention-items').onclick=event=>{const button=event.target.closest('[data-attention]');if(!button)return;if(button.dataset.destination==='services'){watchOnly=false;$('service-search').value='';$('group-filter').value='';$('service-status').value=button.dataset.attention;renderServices();}else{$('incident-filter').value='active';renderIncidents();}location.hash=button.dataset.destination;};
$('command-results').onclick=event=>{const button=event.target.closest('button');if(!button)return;$('command-dialog').close();if(button.dataset.commandView)location.hash=button.dataset.commandView;if(button.dataset.commandService)openInspector(button.dataset.commandService);closeMobileNavigation();};
$('command-dialog').addEventListener('keydown',event=>{
 if(event.key==='Escape'){event.preventDefault();event.stopPropagation();$('command-dialog').close();return;}
 if(!['ArrowDown','ArrowUp','Enter'].includes(event.key))return;
 const buttons=[...$('command-results').querySelectorAll('button')];if(!buttons.length)return;
 const index=buttons.indexOf(document.activeElement);
 if(event.key==='Enter'){if(document.activeElement===$('command-input')){event.preventDefault();buttons[0].click();}return;}
 event.preventDefault();buttons[(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus();
});
document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();openCommandMenu();}if(event.key==='Escape')closeMobileNavigation();});

// Versioned, bounded browser preferences. Never trust localStorage shape.
function readFrontendPrefs(){
 const emptyPrefs={version:1,watchlist:[],views:[]};
 try{
  const raw=localStorage.getItem('signaldesk-workspace-v1');if(!raw)return emptyPrefs;
  if(raw.length>30000)return emptyPrefs;
  const value=JSON.parse(raw);if(value?.version!==1)return emptyPrefs;
  const watchlist=Array.isArray(value.watchlist)?[...new Set(value.watchlist.filter(id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)))].slice(0,50):[];
  const views=Array.isArray(value.views)?value.views.filter(view=>view&&typeof view.id==='string'&&/^[a-f0-9-]{36}$/.test(view.id)&&typeof view.name==='string'&&view.name.trim()&&view.name.length<=40&&typeof view.search==='string'&&view.search.length<=2048&&typeof view.group==='string'&&view.group.length<=64&&['all','warning','healthy','unchecked','paused','maintenance'].includes(view.status)&&['attention','name','duration'].includes(view.sort)&&typeof view.watchOnly==='boolean').slice(0,8):[];
  return {version:1,watchlist,views};
 }catch{return emptyPrefs;}
}
function persistFrontendPrefs(next){
 try{localStorage.setItem('signaldesk-workspace-v1',JSON.stringify(next));frontendPrefs=next;$('view-storage-status').hidden=true;return true;}
 catch{$('view-storage-status').textContent='Browser storage is unavailable. Your saved views and watchlist were not changed.';$('view-storage-status').hidden=false;return false;}
}
function toggleWatch(identity){
 if(!model?.services.some(s=>s.id===identity))return;
 const watchlist=frontendPrefs.watchlist.includes(identity)?frontendPrefs.watchlist.filter(id=>id!==identity):[...frontendPrefs.watchlist.filter(id=>model.services.some(s=>s.id===id)),identity];
 if(persistFrontendPrefs({...frontendPrefs,watchlist})){renderServices();$('overview-service-table').innerHTML=serviceTable(model.services.slice(0,5),true);if($('service-inspector').open&&inspectorIdentity===identity)renderInspectorWatch();}
}
function renderSavedViews(){
 $('saved-service-views').innerHTML=frontendPrefs.views.length?frontendPrefs.views.map(view=>`<span class="saved-view-chip"><button data-apply-view="${view.id}">${esc(view.name)}</button><button data-remove-view="${view.id}" aria-label="Remove saved view ${esc(view.name)}">×</button></span>`).join(''):'<span class="saved-views-empty">Save a filter combination to return to it later. Up to 8 views, stored in this browser.</span>';
}
function resetServiceView(){watchOnly=false;$('service-search').value='';$('group-filter').value='';$('service-status').value='all';$('service-sort').value='attention';renderServices();}
$('watch-filter').onclick=()=>{watchOnly=!watchOnly;renderServices();};
$('reset-service-view').onclick=resetServiceView;
$('save-view-open').onclick=()=>{$('save-view-form').reset();$('saved-view-error').hidden=true;$('save-view-dialog').showModal();};
$('save-view-form').onsubmit=event=>{
 event.preventDefault();const name=$('saved-view-name').value.trim();
 const fail=message=>{$('saved-view-error').textContent=message;$('saved-view-error').hidden=false;};
 if(!name||name.length>40)return fail('Enter a view name of 1–40 characters.');
 if(frontendPrefs.views.length>=8)return fail('Eight views are saved. Remove one before adding another.');
 if(frontendPrefs.views.some(view=>view.name.toLowerCase()===name.toLowerCase()))return fail('A view with this name already exists. Choose another name.');
 const view={id:crypto.randomUUID(),name,search:$('service-search').value.slice(0,2048),group:$('group-filter').value,status:$('service-status').value,sort:$('service-sort').value,watchOnly};
 if(persistFrontendPrefs({...frontendPrefs,views:[...frontendPrefs.views,view]})){$('save-view-dialog').close();renderSavedViews();toast('Service view saved in this browser.');}else fail('Could not save this view. Browser storage is unavailable.');
};
$('saved-service-views').onclick=event=>{
 const button=event.target.closest('button');if(!button)return;
 if(button.dataset.removeView){if(persistFrontendPrefs({...frontendPrefs,views:frontendPrefs.views.filter(view=>view.id!==button.dataset.removeView)}))renderSavedViews();return;}
 const view=frontendPrefs.views.find(item=>item.id===button.dataset.applyView);if(!view)return;
 $('service-search').value=view.search;
 if(view.group&&![...$('group-filter').options].some(option=>option.value===view.group))$('group-filter').insertAdjacentHTML('beforeend',`<option value="${esc(view.group)}">${esc(view.group)} (not available)</option>`);
 $('group-filter').value=view.group;$('service-status').value=view.status;$('service-sort').value=view.sort;watchOnly=view.watchOnly;renderServices();toast(`Applied view: ${view.name}`);
};
function renderInspectorWatch(){const watched=frontendPrefs.watchlist.includes(inspectorIdentity);const button=$('inspector-watch');if(button){button.textContent=watched?'★ Watching':'☆ Add to watchlist';button.setAttribute('aria-pressed',String(watched));}}
async function openInspector(identity){
 const service=model?.services.find(item=>item.id===identity);if(!service){toast('This service is no longer available.',true);return;}
 inspectorIdentity=identity;const generation=++inspectorGeneration;
 $('inspector-title').textContent=service.name;$('inspector-content').innerHTML='<div class="inspector-loading" role="status">Loading service evidence…</div>';
 if(!$('service-inspector').open)$('service-inspector').showModal();
 try{
  const history=await api(`/api/reliability/${identity}`);
  if(generation!==inspectorGeneration||!$('service-inspector').open)return;
  const current=model.services.find(item=>item.id===identity);
  if(!current)throw new Error('This service was removed. Close the inspector and refresh the workspace.');
  if(current.revision!==service.revision||current.maintenance_version!==service.maintenance_version)throw new Error('The configuration changed while loading. Refresh the inspector.');
  const incidents=model.incidents.filter(item=>item.service_id===identity&&item.state!=='resolved');
  const objective=history.service;
  $('inspector-content').innerHTML=`<div class="inspector-summary"><div>${badge(serviceState(current))}<span class="subtle-tag">${esc(current.group)}</span><span class="subtle-tag">${esc(current.type.toUpperCase())}</span></div><p class="inspector-target">${esc(current.target)}</p><p class="small-note left">Snapshot loaded ${esc(date(history.as_of))}. Last probe: ${esc(date(current.checked_at))}. Refresh to update this inspector.</p></div><div class="inspector-actions"><button class="button secondary" id="inspector-watch" data-inspector-action="watch"></button><button class="button primary" data-inspector-action="check" ${!current.enabled||current.maintenance||model.active_run?'disabled':''}>Check this service</button><button class="button secondary" data-inspector-action="refresh">Refresh</button><button class="text-button" data-inspector-action="edit">Edit configuration</button></div><div class="inspector-stats"><article><span>Current-window observations</span><strong>${history.observations.length}</strong><small>${objective.window_hours}-hour window · current configuration</small></article><article><span>P95 probe duration</span><strong>${duration(history.p95_probe_ms)}</strong><small>${history.timed_samples} timed observations</small></article><article><span>Active incidents</span><strong>${incidents.length}</strong><small>Local ownership and response</small></article></div>${current.maintenance?'<div class="notice info">Maintenance is active. New checks skip this service; an open incident can still require attention.</div>':''}<section class="inspector-section"><div class="panel-heading"><div><h3>Observation timeline</h3><p>Oldest to newest · twelve equal time buckets. Hatched cells have no evidence.</p></div></div><div class="inspector-timeline" role="list" aria-label="Service observation timeline">${history.buckets.map(bucket=>`<div role="listitem" class="timeline-cell ${bucket.samples?(bucket.healthy_percent===100?'observed-healthy':'observed-warning'):'evidence-gap'}" title="${esc(date(bucket.start))} – ${esc(date(bucket.end))}: ${bucket.samples?`${bucket.healthy_percent}% healthy / ${bucket.samples} observations`:'No observations'}"><strong>${bucket.samples?`${Math.round(bucket.healthy_percent)}%`:'—'}</strong><span>${bucket.samples} checks</span></div>`).join('')}</div><p class="small-note left inspector-caption">${esc(date(history.buckets[0].start))} → ${esc(date(history.buckets[11].end))}. Sampled checks, not continuous uptime.</p></section><section class="inspector-section"><div class="panel-heading"><div><h3>Response workspace</h3><p>Active incidents for this service.</p></div></div>${incidents.length?incidents.map(incident=>`<button class="inspector-incident" data-inspector-incident="${incident.id}"><span>${badge(incident.state)}<strong>${esc(incident.owner||'Unassigned')}</strong><small>Opened ${esc(date(incident.opened_at))}</small></span><span aria-hidden="true">↗</span></button>`).join(''):'<p class="inspector-caption muted">No active incident is recorded for this service.</p>'}</section><section class="inspector-section"><div class="panel-heading"><div><h3>Latest observations</h3><p>Up to eight retained checks in the selected reliability window.</p></div></div>${history.observations.length?`<div class="table-wrap"><table><thead><tr><th>Finished</th><th>Status</th><th>Duration</th><th>Trigger</th></tr></thead><tbody>${history.observations.slice(0,8).map(item=>`<tr><td>${esc(date(item.finished_at))}</td><td>${badge(item.status)}</td><td>${duration(item.duration_ms)}</td><td>${esc(item.source)}</td></tr>`).join('')}</tbody></table></div>`:empty('No evidence in this window','Run a check or review the reliability lookback settings. Older observations may be outside the window.')}</section><div class="inspector-footer"><button class="text-button" data-inspector-action="history">Open full reliability history ↗</button><span class="muted">Revision ${current.revision}</span></div>`;
  renderInspectorWatch();
 }catch(error){if(generation===inspectorGeneration&&$('service-inspector').open)$('inspector-content').innerHTML=`<div class="inspector-loading"><p role="alert">${esc(error.message)}</p><button class="button secondary" data-inspector-action="refresh">Retry</button></div>`;}
}
$('service-inspector').addEventListener('close',()=>{inspectorGeneration++;inspectorIdentity=null;});
$('inspector-content').onclick=async event=>{
 const button=event.target.closest('button');if(!button)return;const identity=inspectorIdentity;
 if(button.dataset.inspectorIncident){const id=button.dataset.inspectorIncident;$('service-inspector').close();openIncident(id);return;}
 const action=button.dataset.inspectorAction;
 if(action==='watch')toggleWatch(identity);
 if(action==='refresh'){if(await refresh(true))openInspector(identity);}
 if(action==='edit'||action==='history'){$('service-inspector').close();if(action==='edit')openService(identity);else openReliabilityHistory(identity);}
 if(action==='check'){button.disabled=true;const result=await change('/api/checks','POST',{service_ids:[identity]});if(result)toast('Service check queued. Refresh this inspector after it finishes.');else button.disabled=false;}
};

function renderAbout(){
 if(!model)return;
 $('about-services').textContent=String(model.services.length);
 $('about-incidents').textContent=String(model.incidents.filter(item=>item.state!=='resolved').length);
 $('about-runner').textContent=model.active_run?'A check is in progress':model.summary.monitoring?'Idle · ready for checks':'Idle · no eligible services';
 $('about-schedule').textContent=model.schedule.enabled?`Every ${model.schedule.interval_seconds} seconds`:'Stopped · manual checks available';
 $('about-data-status').textContent=`Last workspace refresh: ${new Date().toLocaleTimeString()}.`;
}
