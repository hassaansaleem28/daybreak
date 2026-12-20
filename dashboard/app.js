import { key, select } from './selection.js';
const $ = s => document.querySelector(s);
function el(tag, text='', cls='') {
  const n=document.createElement(tag);
  n.className=cls;
  n.textContent=text;
  return n;
}
function action(label,fn,cls='') {
  const b=el('button',label,cls);
  b.onclick=fn;
  return b;
}
const date=(at,options)=>new Date(at).toLocaleString('en-GB',options);
const day=at=>date(at,{day:'numeric',month:'short',year:'numeric'});
const clock=at=>date(at,{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
function duration(ms) {
  const seconds=Math.floor(ms/1000);
  if (seconds<60) return `${seconds}s`;
  if (seconds<3600) return `${Math.floor(seconds/60)}m ${seconds%60}s`;
  return `${Math.floor(seconds/3600)}h ${Math.floor(seconds/60)%60}m ${seconds%60}s`;
}
const titles={shift:'Shift runner',discovery:'Discovery',selection:'PR selection',impact:'Impact analyst',contracts:'Contract replay',checks:'Check refresh',review:'Review agent',handoff:'Repair handoff',verification:'Verification',idle:'Scheduler',clock:'Continuity',main:'Project main'};
const stored=new URLSearchParams(location.hash.slice(1));
let page=['activity','evidence'].includes(stored.get('page'))?stored.get('page'):'brief';
let view, item, wanted='', request=0;
function save() {
  const state=new URLSearchParams({id:view.id,page,filter:$('#filter').value,pr:wanted});
  history.replaceState(null,'','#'+state);
}
function eventName(e) {
  if(e.stage==='handoff' && view.status!=='snapshot') return 'Evidence handoff';
  return titles[e.stage];
}
function eventResult(e) {
  if(view.status==='snapshot' && e.stage==='handoff') return view.mode==='fixture'?'Fixture guard recorded':'Proposal recorded';
  if(e.stage==='verification' && view.status==='snapshot') return view.items[0].proposal;
  if(e.stage==='checks' && view.status==='snapshot') return 'First observation';
  if(e.stage==='impact' && e.outcome==='measured') return 'Dependency graph traced';
  if(e.stage==='contracts' && e.outcome==='measured') return 'Scoped behavior tested';
  const verbs={measured:'Behavior measured',reused:'Receipt reused',empty:'No eligible PRs',truncated:'Queue limited',gap:'Gap recorded',backoff:'Retry delayed'};
  return verbs[e.outcome] ?? e.outcome[0].toUpperCase()+e.outcome.slice(1);
}
function handoff(e) {
  const d=$('#detail');
  const title=el('h2',eventName(e)); title.id='eventTitle';
  d.replaceChildren(el('small',`${view.mode} · ${view.status} / ${day(e.at)} · ${clock(e.at)} ${zone}`),title,el('p',eventResult(e),'result'));
  for(const [name,value] of [['Time · UTC',e.at],['Cycle',view.status==='snapshot'?'Snapshot':e.cycle],['Pull request',e.pr && `#${e.pr}`],['Input',e.input ?? view.repo],['Evidence',e.ref ?? view.id]]) {
    if(value!==undefined) d.append(el('small',name),el('code',String(value)));
  }
  $('dialog').showModal();
}
function plot() {
  const a=Date.parse(view.started), b=Date.parse(view.updated);
  $('#start').textContent=clock(view.started);
  $('#end').textContent=clock(view.updated);
  $('#duration').textContent=`${zone}  ·  ${view.status==='snapshot'?'Span '+duration(Math.max(0,b-a)):duration(view.elapsedMs)+' measured'}`;
  const axis=$('#plot');axis.replaceChildren();
  // Bucket colliding markers, not the underlying accessible activity log.
  const size=Math.max(1,Math.floor(axis.clientWidth/32));
  const groups=new Map();
  for(const e of view.events) {
    const pos=b>a?Math.min(1,Math.max(0,(Date.parse(e.at)-a)/(b-a))):0;
    const bin=Math.round(pos*size);
    if(!groups.has(bin)) groups.set(bin,{pos,events:[]});
    groups.get(bin).events.push(e);
  }
  for(const {pos,events} of groups.values()) {
    const e=events[0];
    const mark=action('',()=>{
      handoff(e);
      if(events.length>1) $('#detail').append(el('small','Nearby events'),list(events));
    },'dot');
    if(events.some(row=>['BLOCKED','failed','unavailable'].includes(row.outcome))) mark.classList.add('attention');
    mark.style.left=`${100*pos}%`;
    mark.title=`${clock(e.at)} · ${eventName(e)} · ${eventResult(e)}${events.length>1?' and '+(events.length-1)+' more':''}`;
    mark.setAttribute('aria-label',mark.title);
    axis.append(mark);
  }
}
function summaryCounts() {
  const unique=[...new Map(view.items.map(p=>[p.number,p])).values()];
  const summary=$('#summary');
  summary.replaceChildren(el('b',view.status==='snapshot'?'Saved comparison':`Latest poll · ${unique.length} PR${unique.length===1?'':'s'}`));
  for(const status of ['BLOCKED','INCOMPLETE','HUMAN REVIEW','READY FOR REVIEW']) {
    const count=unique.filter(p=>p.original===status).length;
    if(count) summary.append(el('span',count+' '+status.toLowerCase(),status==='BLOCKED'?'bad':''));
  }
  if(view.earlier.length) summary.append(el('span',view.earlier.length+' earlier'));
}
function coverageNote() {
  const discovery=view.events.findLast(e=>e.stage==='discovery' && e.outcome!=='backoff');
  if(discovery?.outcome==='truncated') return 'This poll covers part of the queue. Daybreak rotates up to three PRs per poll.';
  if(discovery?.outcome==='failed') return 'GitHub discovery failed. Check activity before acting.';
  return 'Some checks are incomplete. Open Activity to see which steps ran.';
}
function heading() {
  const empty=view.events.findLast(e=>e.stage==='discovery')?.outcome==='empty';
  let headline='No current review is available.',deck='Inspect the activity log before making a dependency decision.';
  if(item) {
    headline=item.stale?'The reviewed revision changed.':item.regression?'The importer now accepts orders without a quantity.':`PR #${item.number} · ${item.original.toLowerCase()}.`;
    deck=item.regression?'Should every batch row still require an explicit quantity?':item.stale?'Refresh the evidence before deciding.':'Check the scoped evidence and missing signals before deciding.';
  } else if(wanted) { headline='This comparison is no longer current.';deck='Choose another comparison or wait for a fresh review.'; }
  else if(view.items.length) { headline='No reviews match this filter.';deck='Choose another status to see the other reviews.'; }
  else if(view.status==='failed'||view.partial) headline='The investigation is incomplete.';
  else if(empty) { headline='No eligible updates this poll.';deck='No open, same-repository Dependabot updates were selected.'; }
  else if(view.status==='running') headline='The shift is in progress.';
  $('h1').textContent=headline;
  $('#deck').textContent=deck;
  $('#date').textContent=day(view.updated);
  $('#repo').textContent=view.repo;
  const mode={live:'Read-only',fixture:'Fixture',rehearsal:'Fixture rehearsal',verification:'Verification'};
  $('#mode').textContent=`${mode[view.mode]} · ${view.status}`;
  summaryCounts();
  const warning=$('#warning');
  const interrupted=view.status==='running' && Date.now()-Date.parse(view.updated)>120000;
  warning.hidden=!view.partial && !interrupted && !view.gaps;
  warning.textContent=[view.partial?coverageNote():'',interrupted?'No recent checkpoint. Confirm the runner is still active.':'',view.gaps?`${view.gaps} continuity gap(s).`:''].filter(Boolean).join(' ');
}
function list(events) {
  const l=el('div','','log');
  for(const e of events) {
    const button=action('',()=>handoff(e));
    const content=el('span');
    content.append(el('b',eventName(e)+(e.pr?` · #${e.pr}`:'')),el('span',eventResult(e)));
    button.append(el('time',clock(e.at)),content,el('span','›','arrow'));
    l.append(button);
  }
  return l;
}
function comparison(p) {
  const grid=el('div','','comparison');
  for(const [side,name] of [['baseline','Baseline'],['candidate','Upgrade'],['proposal','Local proposal']]) {
    const cell=el('div');
    cell.append(el('span',name));
    if(!p.rows.length || p.rows[0][side]===null) {
      cell.append(el('strong','—'),el('small',side==='proposal'?'Not measured':p.replay));
    } else {
      const passed=p.rows.filter(r=>r[side]===r.expected).length;
      const n=el('strong',String(passed),passed===p.rows.length?'good':'bad');
      n.append(el('i',' / '+p.rows.length));
      const marks=el('div','','bars');
      for(const r of p.rows) marks.append(el('i','',r[side]===r.expected?'pass':'fail'));
      cell.append(n,marks);
    }
    grid.append(cell);
  }
  return grid;
}
function signals(p) {
  const box=el('section','','signals');
  box.append(el('h2','Revision checks'));
  for(const [name,value,ref] of [['PR build',p.build,p.head],['GitHub Sonar observation',p.githubSonar,p.head],['Candidate CI',p.ci,p.published],['Independent candidate gate',p.gate,p.published],['Project main · separate',view.main,view.tip]]) {
    const line=el('div');
    line.append(el('b',name),el('span',value),el('code',ref?`${name.startsWith('Project')?'main':name.startsWith('PR')||name.startsWith('GitHub')?'PR #'+p.number:'daybreak/repair-'+p.number} · ${ref}`:'No published candidate'));
    box.append(line);
  }
  box.append(el('small','Merge base'),el('code',p.mergeBase ?? 'Unknown'),el('small','PR base'),el('code',p.base),el('small','Evidence'),el('code',p.ref));
  return box;
}
function evidence(p) {
  const section=el('section','','evidence');
  const changes=p.rows.filter(r=>r.baseline!==r.candidate || r.proposal!==null && r.proposal!==r.candidate);
  section.append(el('h2',`Changed assertions · ${changes.length}`));
  if(p.regression) section.append(el('p','The shared validator fills in 1 when quantity is omitted. Checkout allows this default. The importer previously rejected the same row.'),el('code','{"sku":"[redacted]"}  →  quantity: 1','sample'));
  if(changes.length) {
    const table=el('table');
    const row=table.insertRow();
    for(const h of ['Case','Expected','Base','Upgrade','Proposal']) row.append(el('th',h));
    for(const r of changes) {
      const tr=table.insertRow();
      tr.insertCell().textContent=`${r.service} · ${r.id}`;
      for(const field of ['expected','baseline','candidate','proposal']) {
        const cell=tr.insertCell();
        cell.textContent=r[field]===null?'—':r[field]?'Accept':'Reject';
        if(r[field]!==null && r[field]!==r.expected) cell.className='bad';
      }
    }
    section.append(table);
  } else section.append(el('p',p.rows.length?'No assertion changed in this sample.':'No comparable replay is available.'));
  section.append(signals(p));
  return section;
}
function story(p) {
  const box=$('#story');
  box.replaceChildren();
  if(!p) { box.append(el('h2','No matching evidence'),el('p','Check the poll log or choose another shift or status.'));return; }
  if(page==='evidence') {
    box.append(action('← Morning brief',()=>navigate('brief'),'text'),evidence(p));
    return;
  }
  const title=el('div','','title');
  title.append(el('h2',p.regression?'Needs your decision':'Investigation'),el('span',p.original,'verdict'));
  const name=el('h3');
  name.append(el('span','#'+p.number+'  '),document.createTextNode(p.versions.length?`Zod ${p.versions.join(' → ')}`:p.rows.length?'Validator upgrade':'Dependency update'));
  const issue=p.regression?'Missing quantity became one.':p.stale?'This review is stale.':p.rows.length?'Scoped comparison completed.':'No isolated comparison available.';
  box.append(title,name,el('p',issue,'issue'));
  if(p.regression) box.append(el('p','Checkout still accepts the default. Batch import no longer rejects the missing field.'));
  if(p.rows.length) box.append(el('code','orders + importer  →  shared validation  →  Zod','path'));
  box.append(comparison(p));
  const actions=el('div','','actions');
  actions.append(action('Inspect evidence  ↗',()=>navigate('evidence'),'primary'));
  const patch=el('section','','patch');patch.hidden=true;
  if(p.diff) {
    const btn=action('View local diff',()=>{
      patch.hidden=!patch.hidden;
      btn.textContent=patch.hidden?'View local diff':'Hide local diff';
      btn.setAttribute('aria-expanded',String(!patch.hidden));
    });
    btn.setAttribute('aria-expanded','false');actions.append(btn);
    const pre=el('pre');
    for(const line of p.diff.trimEnd().split('\n')) pre.append(el('span',line,line.startsWith('+ ')?'added':line.startsWith('- ')?'removed':''));
    patch.append(el('h2',p.fixture?'Fixture guard · local diff':'Local guard · diff'),pre);
  }
  box.append(actions,patch,el('div',`Proposal: ${p.proposal}  ·  ${p.fixture?'Deterministic fixture, not AI. ':''}Scoped tests only, not a merge test.`,'scope'));

}
function navigate(next) {
  page=next;
  render();
}
function render() {
  heading(); plot(); save();
  document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-current',b.dataset.page===page?'page':'false'));
  const full=page==='activity';
  const all=view.events;
  const events=full?all:all.filter(e=>!['shift','idle','clock','main'].includes(e.stage) && (!e.pr || !item || item.number===e.pr));
  const side=$('#side');
  const activity=full?$('#story'):side;
  side.replaceChildren();
  if(full) $('#story').replaceChildren(); else story(item);
  const title=el('div','','title');
  title.append(el('h2',full?'Activity log':view.status==='snapshot'?'Verification activity':'Shift activity'),el('small',full?zone:'Local time'));
  activity.append(title,list(full?events:(events.length?events:all).slice(-5)));
  if(!full) activity.append(action('View timeline  →',()=>navigate('activity'),'text'));
  const health=el('div','','health');
  health.append(el('small','Project main · separate'),el('code',`main / ${view.tip?.slice(0,7) ?? 'unknown'}`),el('b',view.main==='missing token'?'Sonar unknown · missing token':`Independent gate: ${view.main}`));
  side.append(health);
  if(view.earlier.length) {
    side.append(el('h2','Earlier reviews'),el('p','Refresh these results before acting.'));
    const prior=el('div','','log');
    for(const e of view.earlier) prior.append(action(`#${e.pr} · ${e.outcome} · ${clock(e.at)}`,()=>handoff(e),'prior'));
    side.append(prior);
  }
  if(full) {
    side.append(el('h2','Run record'),el('code',view.id));
    if(view.status==='snapshot') side.append(el('p','Historical snapshot, not a measured shift. Times show recorded observations only.'));
    else side.append(el('p',`Measured: ${duration(view.elapsedMs)} · Longest uninterrupted: ${duration(view.longestMs)} · Gaps: ${view.gaps}`));
    side.append(el('p','No automatic qualification, approval or merge.'));
  }
  $('#stamp').textContent=`Last check ${clock(view.updated)} · ${view.id.slice(0,14)}`;
  $('#download').href='/export/'+view.id;
}
function choose(ref) {
  const options=view.items.filter(p=>$('#filter').value==='all'||p.original===$('#filter').value);
  item=select(options,ref);
  wanted=item?key(item):ref || '';
  $('#pr').replaceChildren(...options.map(p=>new Option(`#${p.number} · ${p.head.slice(0,7)} · ${p.ref.startsWith('gh')?'Review':'Verify'}`,key(p))));
  $('#pr').hidden=!options.length;
  if(!item) $('#pr').prepend(new Option('Choose comparison',''));
  $('#pr').value=item?wanted:'';
  render();
}
const views=new Map();
async function fetchLocal(path) {
  const res=await fetch(path,{signal:AbortSignal.timeout(8000)});
  if(!res.ok) throw Error('Unavailable');
  return res.json();
}
function unavailable() {
  $('#notice').hidden=false;
  $('#notice').textContent='Local evidence unavailable. Check the server and selected run, then reload.';
}
async function openView(id,ref,refresh=false) {
  const token=++request;
  try {
    const path=views.get(id);
    if(!path) throw Error('Unknown run');
    const next=await fetchLocal(path);
    if(next.id!==id) throw Error('Unexpected run');
    if(token!==request) return;
    $('#notice').hidden=true;
    if(refresh && next.updated===view.updated) { $('main').hidden=false;heading();return; }
    view=next;
    $('main').hidden=false;
    choose(refresh?wanted:ref);
  } catch {
    if(token===request) { $('main').hidden=true;unavailable(); }
  }
}
async function init() {
  const {selected,entries}=await fetchLocal('/api/index');
  const menu=$('#shift');
  for(const e of entries) {
    if(!/^(shift|verify)-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(e.id)) continue;
    views.set(e.id,'/api/view/'+encodeURIComponent(e.id));
    menu.add(new Option(`${date(e.updated,{month:'short',day:'numeric'})} · ${e.mode} / ${e.id.split('-')[1].slice(0,4)}`,e.id));
  }
  menu.value=views.has(stored.get('id'))?stored.get('id'):selected;
  $('#filter').value=stored.get('filter')||'all';
  if(!$('#filter').value) $('#filter').value='all';
  await openView(menu.value,stored.get('pr'));
  menu.onchange=()=>{
    $('main').hidden=true;$('#filter').value='all';
    void openView(menu.value);
  };
  $('#filter').onchange=()=>choose();
  $('#pr').onchange=()=>choose($('#pr').value);
  for(const b of document.querySelectorAll('nav button')) b.onclick=()=>{if(view) navigate(b.dataset.page);};
  $('#close').onclick=()=>$('dialog').close();
  $('#copy').onclick=async()=>{
    try { await navigator.clipboard.writeText(view.markdown); $('#copy').lastChild.textContent='Copied'; }
    catch { $('#copy').lastChild.textContent='Use Markdown'; }
    setTimeout(()=>{$('#copy').lastChild.textContent='Copy brief';},2300);
  };
  window.addEventListener('resize',()=>{if(view)plot();});
  setInterval(()=>{
    if(view?.status==='running' && view.id===menu.value && !document.hidden && !$('dialog').open) void openView(view.id,wanted,true);
  },15000);
}
init().catch(unavailable);
