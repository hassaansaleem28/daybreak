import { key, select, unique, matches, changed, label, score, worker } from './selection.js';
const $ = s => document.querySelector(s);
function el(tag,text='',cls='') {
  const n=document.createElement(tag);
  n.className=cls;
  n.textContent=text;
  return n;
}
function group(cls,...nodes) {
  const n=el('div','',cls);
  n.append(...nodes);
  return n;
}
function action(text,fn,cls='') {
  const b=el('button',text,cls);
  b.onclick=fn;
  return b;
}
const day=at=>new Date(at).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
const clock=at=>new Date(at).toLocaleTimeString('en-GB',{hour12:false});
const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
function duration(ms) {
  if(ms<1000) return `${ms} ms`;
  const s=Math.floor(ms/1000);
  return [s>=3600?`${Math.floor(s/3600)}h`:'',s>=60?`${Math.floor(s/60)%60}m`:'',`${s%60}s`].filter(Boolean).join(' ');
}
const stored=new URLSearchParams(location.hash.slice(1));
const menu=$('#shift'), filter=$('#filter'), search=$('#search'), story=$('#story');
const views=new Map();
let view,item,wanted='',request=0,queueY=0,allCases=false,allEvents=false,offset=0;
let page=['activity','evidence'].includes(stored.get('page'))?stored.get('page'):'brief';
const mobile=matchMedia('(max-width: 800px)');
const snapshot=()=>view.status==='snapshot';
const scope=p=>p.ref.startsWith('gh-')?'Review':'Verification';
function save() {
  const state=new URLSearchParams({id:view.id,page,filter:filter.value,pr:wanted,q:search.value,detail:document.body.classList.contains('detail')?'1':'0'});
  history.replaceState(null,'','#'+state);
}
function verdict(status) {
  return el('span',status,status==='BLOCKED'?'badge blocked':'badge');
}
function reason(p) {
  if(p.stale) return 'Stale review · revision changed';
  if(p.regression) return 'Batch import accepts missing quantity';
  if(!p.rows.length) return p.replay==='completed'?'No comparable cases':`Replay ${p.replay}`;
  const changes=p.rows.filter(changed).length;
  return changes?`${changes} changed assertions`:'No changes in sampled cases';
}
function empty() {
  const discovery=view.events.findLast(e=>e.stage==='discovery' && e.outcome!=='backoff');
  if(view.items.length) return 'No matching PRs';
  if(discovery?.outcome==='failed') return 'Discovery failed';
  if(discovery?.outcome==='empty') return 'No eligible updates this poll';
  return view.status==='running'?'Waiting for a review':'No current review available';
}
function briefing(prs) {
  const counts=new Map();
  for(const p of prs) counts.set(p.original,(counts.get(p.original)??0)+1);
  const summary=Array.from(counts,([status,n])=>n+' '+status.toLowerCase()).join('  ·  ');
  const title=snapshot()?'Verification snapshot':view.mode==='rehearsal'?'Shift rehearsal':'Morning brief';
  const description=snapshot()?view.workerSummary:summary || empty();
  $('#briefing').replaceChildren(el('b',title),el('span',description));
}
function overview() {
  const prs=unique(view.items);
  briefing(prs);
  $('#repo').textContent=view.repo;
  const modes={live:'GitHub read-only',fixture:'Fixture',rehearsal:'Fixture rehearsal',verification:'Verification'};
  $('#mode').textContent=`${modes[view.mode]} · ${view.status}`;
  $('#observed').textContent=`${day(view.updated)} · ${clock(view.updated)} ${zone}`;
  $('#count').textContent=`${prs.length} PR${prs.length===1?'':'s'}`;
  $('#summary').textContent=[snapshot()?'Saved snapshot':`${duration(view.elapsedMs)} measured`,`${view.items.length} comparison${view.items.length===1?'':'s'}`].join(' · ');
  const poll=view.events.findLast(e=>e.stage==='discovery' && e.outcome!=='backoff');
  const notes=[];
  const last=view.events.at(-1);
  if(view.status==='running' && last) {
    const age=Math.max(0,Math.floor((Date.now()-Date.parse(view.updated))/1000));
    const pr=last.pr ? ' · PR #'+last.pr : '';
    notes.push(`Poll ${last.cycle}${pr} · ${stages[last.stage]} · ${last.outcome} · updated ${age}s ago.`);
  }
  if(poll?.outcome==='truncated') notes.push('Partial poll · Up to three PRs rotate into each poll. Others may be waiting.');
  else if(poll?.outcome==='failed') notes.push('Discovery failed. Check activity before acting.');
  else if(view.partial) notes.push('Partial evidence · See activity for missing observations.');
  if(snapshot()) notes.push('Historical evidence only. Not a measured shift.');
  if(view.status==='running' && Date.now()-Date.parse(view.updated)>120000) notes.push('Stale checkpoint · Confirm the runner is active.');
  if(view.gaps) notes.push(`${view.gaps} continuity gap(s).`);
  $('#coverage').textContent=notes.join(' ');
  $('#download').href='/export/'+view.id;
  const prior=$('#earlier');
  prior.replaceChildren();
  if(view.earlier.length) prior.append(el('h3',`Earlier handoffs · ${view.earlier.length}`),el('p','Historical only · Refresh before acting.'));
  for(const e of view.earlier) prior.append(action(`#${e.pr} · ${e.outcome} · ${clock(e.at)}`,()=>handoff(e,true)));
}
function queue() {
  const box=$('#queue');
  box.replaceChildren();
  const rows=unique(view.items).filter(p=>matches(p,filter.value,search.value));
  $('#summary').textContent+=(search.value||filter.value!=='all')?' · '+rows.length+' matching':'';
  for(const p of rows) {
    const b=action('',()=>openPR(p),'row');
    b.dataset.pr=p.number;
    b.setAttribute('aria-current',String(p.number===item?.number));
    b.append(group('line',el('b',label(p)),verdict(p.original)),el('span',reason(p)),el('code',`${p.versions.length?'#'+p.number+'  ·  ':''}${p.head.slice(0,7)}  ·  ${scope(p)}`));
    box.append(b);
  }
  if(!rows.length) box.append(el('p',empty()));
}
const glyphs={
  package:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5M12 12v10M8 4.5l9 5',
  shared:'M12 3l10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  orders:'M2 4h3l3 12h11l3-9H6M9 20h1m7 0h1',
  importer:'M4 14v6h16v-6M12 3v12m-5-5 5 5 5-5'
};
function icon(name) {
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(ns,'path');
  path.setAttribute('d',glyphs[name]);
  svg.append(path);
  return svg;
}
function nodeLabel(name,text) {
  const b=el('b',text);
  b.prepend(icon(name));
  return b;
}
function impact(p) {
  story.append(el('h2','Service impact'));
  if(!p.rows.length || !p.versions.length && !p.regression) {
    story.append(el('p','Dependency path unavailable for this comparison.'));
    return;
  }
  const consumers=group('consumers');
  for(const [id,name] of [['orders','Checkout'],['importer','Batch importer']]) {
    const rows=p.rows.filter(r=>r.service===id);
    const count=rows.filter(r=>r.baseline!==r.candidate).length;
    let result=rows.length?'Unchanged in sample':'Unavailable';
    if(count) result=`${count} changed`;
    if(id==='importer' && p.regression) result='Missing quantity accepted';
    if(id==='orders' && !count && rows.some(r=>r.quantity==='missing' && r.expected && r.candidate)) result='Default allowed · unchanged';
    consumers.append(group(count?'consumer changed':'consumer',nodeLabel(id,name),el('span',result)));
  }
  story.append(group('flow',nodeLabel('package','Zod'),nodeLabel('shared','Shared validation'),consumers));
}
function comparison(p) {
  const scopes=group('scopes');
  for(const s of view.items.filter(x=>x.number===p.number)) {
    const b=action(scope(s),()=>openPR(s,page));
    b.setAttribute('aria-pressed',String(p===s));
    scopes.append(b);
  }
  if(scopes.childElementCount===1) scopes.replaceChildren(el('small',`${scope(p)} scope`));
  story.append(group('line section',el('h2','Contract replay'),scopes));
  const grid=group('comparison');
  for(const [side,name] of [['baseline','Baseline'],['candidate','Upgrade'],['proposal','Local proposal']]) {
    const count=score(p.rows,side);
    const cell=group('',el('b',name));
    if(count===null) cell.append(el('strong','—'),el('small',side==='proposal'?'Not measured':'Unavailable'));
    else {
      const n=el('strong',String(count),count===p.rows.length?'good':'bad');
      n.append(el('span',` / ${p.rows.length} passed`));
      const bars=group(p.rows.length>24?'bars dense':'bars');
      bars.setAttribute('aria-hidden','true');
      for(const r of p.rows) bars.append(el('i','',r[side]===r.expected?'pass':'fail'));
      cell.append(n,bars);
    }
    grid.append(cell);
  }
  story.append(grid);
}
function proposal(p) {
  story.append(group('line section',el('h2','Proposal'),verdict(p.proposal)));
  if(p.workerSummary) story.append(el('p',worker(p.workerSummary)));
  else if(view.items.some(x=>x.number===p.number && scope(x)==='Verification')) story.append(el('p','Switch to Verification to inspect the separate proposal harness.'));
  else story.append(el('p','No paired proposal in this review.'));
  if(!snapshot()) story.append(el('p',`Shift record · ${worker(view.workerSummary)}`));
  if(!p.diff) return;
  const pre=el('pre');
  pre.tabIndex=0;
  pre.setAttribute('aria-label','Local patch');
  const toggle=action('Full context',()=>{
    pre.classList.toggle('full');
    toggle.textContent=pre.classList.contains('full')?'Changed lines':'Full context';
  });
  toggle.id='context';
  for(const line of p.diff.trimEnd().split('\n')) {
    const cls=line.startsWith('+ ')?'added':line.startsWith('- ')?'removed':'context';
    pre.append(el('span',line,cls));
  }
  story.append(group('line',el('b',p.fixture?'Fixture guard · local diff':'Local diff'),toggle),pre);
}
function cases(p) {
  const changes=p.rows.filter(changed);
  const toggle=action(allCases?'Changed only':`All cases (${p.rows.length})`,()=>{
    allCases=!allCases;
    renderStory();
    $('#cases').focus({preventScroll:true});
  });
  toggle.id='cases';
  if(!p.rows.length) { story.append(el('p',`No comparable cases · ${p.replay}`)); return; }
  story.append(group('section line',el('h2',allCases?'All cases':`Changed cases · ${changes.length}`),toggle));
  if(!allCases && !changes.length) story.append(el('p','No assertion changed in this sample.'));
  for(const r of allCases?p.rows:changes) {
    const row=group('case',group('input',el('b',`${r.service==='orders'?'Checkout':'Batch importer'} · ${r.id}`),el('code',`quantity: ${r.quantity}`)));
    for(const [field,title] of [['expected','Expected'],['baseline','Baseline'],['candidate','Upgrade'],['proposal','Proposal']]) {
      const v=r[field];
      row.append(group(v!==null && v!==r.expected?'bad':'',el('small',title),el('b',v===null?'N/A':v?'Accept':'Reject')));
    }
    story.append(row);
  }
}
function signals(p) {
  story.append(el('h2','Revision checks','section'));
  const details=el('details');
  details.id='refs';
  details.append(el('summary','Full revisions & observations'));
  for(const [name,value,ref] of [['Original PR · CI',p.build,p.head],['Original PR · GitHub Sonar',p.githubSonar,p.head],['Published candidate · CI',p.ci,p.published],['Published candidate · independent gate',p.gate,p.published],['Project main · Sonar',view.main,view.tip]]) {
    story.append(group('signal',el('b',name),el('code',ref?.slice(0,7)??(name.startsWith('Published')?'Not published':'Unknown')),el('span',value,value==='passed'?'good':value==='failed'?'bad':'')));
    details.append(el('small',`${name} · ${value}`),el('code',ref??'Unavailable'));
  }
  for(const [name,value] of [['Merge base',p.mergeBase],['PR base',p.base],['Input',p.ref],['Observed UTC',p.at],['Run',view.id]]) details.append(el('small',name),el('code',value??'Unknown'));
  story.append(details);
}
const stages={shift:'Shift runner',discovery:'Discovery',selection:'PR selection',impact:'Impact analyst',contracts:'Contract replay',checks:'Check refresh',review:'Review agent',handoff:'Evidence handoff',verification:'Verification',idle:'Scheduler',clock:'Continuity',main:'Project main',cerebras:'Direct Cerebras',groq:'Direct Groq'};
function result(e) {
  if(e.workerSummary) return worker(e.workerSummary);
  if(snapshot() && e.stage==='verification') return view.items[0].proposal;
  if(e.outcome==='reused') return 'Receipt reused';
  return e.outcome;
}
function handoff(e,historical=false) {
  const title=el('h2',stages[e.stage]);
  title.id='eventTitle';
  const d=$('#detail');
  d.replaceChildren(el('small',historical?'Historical handoff':`${view.mode} · ${view.status}`),title,el('p',result(e)));
  for(const [name,value] of [['Time · UTC',e.at],['Cycle',snapshot()?'Snapshot':e.cycle],['PR',e.pr],['Input',e.input??view.repo],['Evidence',e.ref??view.id]]) {
    if(value!==undefined) d.append(el('small',name),el('code',value));
  }
  $('dialog').showModal();
}
function activity() {
  story.append(el('h2',snapshot()?'Verification activity':'Shift activity'));
  story.append(el('p',snapshot()?'Historical snapshot · not a measured shift':`Measured ${duration(view.elapsedMs)} · Longest continuous ${duration(view.longestMs)} · ${view.gaps} gaps`),el('p',worker(view.workerSummary)),el('code',view.id));
  const events=allEvents || !item?view.events:view.events.filter(e=>!e.pr || e.pr===item.number);
  const size=40;
  offset=Math.min(offset,Math.max(0,Math.ceil(events.length/size)-1));
  const controls=group('line section',el('b',`${events.length} events · ${zone}`));
  if(item) controls.append(action(allEvents?`Relevant to #${item.number}`:'All events',()=>showEvents(0,!allEvents)));
  story.append(controls);
  const log=group('log');
  let last;
  for(const e of events.slice(offset*size,(offset+1)*size)) {
    const groupName=`${snapshot()?'Snapshot':'Cycle '+e.cycle} · ${e.pr?'PR #'+e.pr:'Run'} · ${day(e.at)}`;
    if(groupName!==last) log.append(el('h3',groupName));
    last=groupName;
    const b=action('',()=>handoff(e));
    b.dataset.event=[e.at,e.cycle,e.stage,e.pr].join(':');
    b.append(el('time',clock(e.at)),el('b',stages[e.stage]),el('span',result(e)),el('span','›'));
    log.append(b);
  }
  story.append(log);
  if(events.length>size) {
    const prev=action('Previous',()=>showEvents(offset-1,allEvents));
    const next=action('Next',()=>showEvents(offset+1,allEvents));
    prev.disabled=!offset;
    next.disabled=(offset+1)*size>=events.length;
    story.append(group('line',prev,el('span',`Page ${offset+1} of ${Math.ceil(events.length/size)}`),next));
  }
}
function showEvents(index,all) {
  offset=index;
  allEvents=all;
  renderStory();
  const h=$('#story h2');
  h.tabIndex=-1;
  h.focus();
  h.scrollIntoView();
}
function trail() {
  const root=$('#trail');
  root.replaceChildren();
  root.hidden=page!=='brief' || !item || snapshot();
  if(root.hidden) return;
  const review=view.items.find(p=>p.number===item.number && p.ref.startsWith('gh-'));
  const source=review && view.events.findLast(e=>e.stage==='review' && e.ref===review.ref);
  if(!source) {root.hidden=true;return;}
  const steps=['impact','contracts','checks','review','cerebras','groq','verification','handoff'];
  const records=view.events.filter(e=>e.cycle===source.cycle && e.pr===item.number && steps.includes(e.stage));
  for(const e of records) {
    const b=action('',()=>handoff(e));
    b.dataset.event=[e.at,e.cycle,e.stage,e.pr].join(':');
    const name=stages[e.stage];
    b.append(el('b',name),el('span',e.outcome));
    b.className=['BLOCKED','rejected','failed','unavailable','payment required','quota','timeout','denied','uncertain'].includes(e.outcome)?'attention':'';
    b.title=clock(e.at)+' · Open recorded event';
    root.append(b);
  }
  root.hidden=!records.length;
}
function renderStory() {
  trail();
  story.replaceChildren();
  if(page==='activity') return activity();
  if(!item) { story.append(action('Open activity →',()=>navigate('activity'),'primary')); return; }
  if(item.stale) story.append(el('p','Stale comparison · do not act on these checks.','bad'));
  if(page==='brief') impact(item);
  comparison(item);
  if(page==='evidence') cases(item);
  proposal(item);
  signals(item);
}
function render() {
  overview(); queue(); heading(); renderStory(); save();
  for(const b of document.querySelectorAll('nav button')) b.setAttribute('aria-current',b.dataset.page===page?'page':'false');
}
function navigate(next) {
  if(!document.body.classList.contains('detail')) queueY=scrollY;
  document.body.classList.add('detail');
  page=next;
  render();
  window.scrollTo(0,0);
  $('h1').focus({preventScroll:true});
}
function openPR(p,next='brief') {
  wanted=key(p);
  item=p;
  allCases=allEvents=false;
  offset=0;
  navigate(next);
}
function back() {
  document.body.classList.remove('detail');
  save();
  ($('#queue [aria-current=true]')??$('#activity')).focus({preventScroll:true});
  window.scrollTo(0,queueY);
}
function replaceView(next,ref,refresh) {
  const active=document.activeElement;
  const y=scrollY, left=$('aside').scrollTop, patch=$('pre')?.scrollLeft;
  const full=$('pre.full'), refs=$('#refs')?.open;
  const buttons=[...story.querySelectorAll('button')];
  const index=buttons.indexOf(active);
  view=next;
  item=select(filteredItems(),ref);
  wanted=item?key(item):ref||'';
  $('main').hidden=false;
  $('#export').hidden=false;
  render();
  if(!refresh) return;
  if(full) $('#context')?.click();
  if(patch && $('pre')) $('pre').scrollLeft=patch;
  if(refs && $('#refs')) $('#refs').open=true;
  if(!active.isConnected) {
    const match=[...document.querySelectorAll('button,summary')].find(b=>
      active.dataset.event?b.dataset.event===active.dataset.event:active.dataset.pr?b.dataset.pr===active.dataset.pr:
      active.id?b.id===active.id:b.textContent===active.textContent);
    (match??story.querySelectorAll('button')[index]??$('h1')).focus({preventScroll:true});
  }
  $('aside').scrollTop=left;
  window.scrollTo(0,y);
  $('#announce').textContent=item||!wanted?`Updated ${clock(view.updated)}`:'Selected comparison is no longer current.';
}
async function fetchLocal(path) {
  const res=await fetch(path,{signal:AbortSignal.timeout(8000)});
  if(!res.ok) throw Error('Unavailable');
  return res.json();
}
function unavailable(retry,refresh=false) {
  $('#notice').hidden=false;
  $('#notice').replaceChildren(refresh?'Stale view · local refresh failed. ':'Local run unavailable. ',action('Retry local read',retry));
}
async function openView(id,ref,refresh=false) {
  const token=++request;
  if(!refresh) {
    view=undefined;
    $('main').hidden=$('#export').hidden=true;
    $('#export').open=false;
    $('#repo').textContent=$('#mode').textContent=$('#observed').textContent='';
    $('#notice').hidden=false;
    $('#notice').textContent='Reading local evidence…';
  }
  try {
    const path=views.get(id);
    if(!path) throw Error('Unknown run');
    const next=await fetchLocal(path);
    if(token!==request) return;
    if(next.id!==id) throw Error('Unexpected run');
    $('#notice').hidden=true;
    if(refresh && $('dialog').open) return;
    if(refresh && next.updated===view.updated && next.status===view.status) {
      if(Date.now()-Date.parse(view.updated)>120000 && !$('#coverage').textContent.includes('Stale checkpoint')) $('#coverage').append(' Stale checkpoint · Confirm the runner is active.');
      return;
    }
    replaceView(next,refresh?wanted:ref,refresh);
  } catch {
    if(token===request) unavailable(()=>openView(id,ref,refresh),refresh);
  }
}
async function init() {
  const {selected,entries}=await fetchLocal('/api/index');
  menu.replaceChildren();
  for(const e of entries) {
    if(!/^(shift|verify)-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(e.id)) continue;
    views.set(e.id,'/api/view/'+e.id);
    const stamp=new Date(e.updated).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
    menu.add(new Option(`${stamp} · ${e.mode==='live'?'GitHub':e.mode} · ${e.id.split('-')[1]}`,e.id));
  }
  const valid=!stored.has('id') || views.has(stored.get('id'));
  menu.value=valid?stored.get('id')||selected:'';
  filter.value=stored.get('filter')||'all';
  if(!filter.value) filter.value='all';
  search.value=stored.get('q')||'';
  document.body.classList.toggle('detail',stored.has('detail')?stored.get('detail')==='1':page!=='brief'||!!stored.get('pr'));
  menu.onchange=()=>{
    document.body.classList.remove('detail');
    filter.value='all'; search.value=''; page='brief'; offset=0; allCases=allEvents=false;
    void openView(menu.value);
  };
  if(!valid) {
    unavailable(()=>location.reload());
    $('#notice').prepend('Requested run is not in the local index. Choose a listed run. ');
    return;
  }
  await openView(menu.value,stored.get('pr'));
}
function filteredItems() {
  const ids=new Set(unique(view.items).filter(p=>matches(p,filter.value,search.value)).map(p=>p.number));
  return view.items.filter(p=>ids.has(p.number));
}
search.oninput=filter.onchange=()=>{
  const options=filteredItems();
  if(!options.includes(item)) {
    item=undefined;
    wanted='';
    allCases=allEvents=false;
    offset=0;
    page='brief';
  }
  render();
  $('#announce').textContent=unique(options).length+' matching pull requests';
};
$('#back').onclick=back;
$('#activity').onclick=()=>{ allEvents=true; offset=0; navigate('activity'); };
for(const b of document.querySelectorAll('nav button')) b.onclick=()=>navigate(b.dataset.page);
$('#close').onclick=()=>$('dialog').close();
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape' || $('dialog').open) return;
  if($('#export').open) { $('#export').open=false; $('#export summary').focus(); }
  else if(view && mobile.matches && document.body.classList.contains('detail')) back();
});
document.addEventListener('click',e=>{ if(!e.target.closest('#export')) $('#export').open=false; });
$('#copy').onclick=async()=>{
  try { await navigator.clipboard.writeText(view.markdown); $('#copy').textContent='Copied'; }
  catch { $('#copy').textContent='Use download instead'; }
  setTimeout(()=>{ $('#copy').textContent='Copy brief'; },2300);
};
setInterval(()=>{
  if(view?.status==='running' && view.id===menu.value && !document.hidden && !$('dialog').open) void openView(view.id,wanted,true);
},15000);
init().catch(()=>unavailable(()=>location.reload()));

function heading() {
  const box=$('#heading');
  box.replaceChildren();
  const p=item;
  const title=el('h1',p?label(p):wanted?'Comparison no longer current':filteredItems().length?'Choose a pull request':empty());
  title.tabIndex=-1;
  if(!p) {
    box.append(title,el('p',wanted?'This selection rotated out or is unavailable. Earlier handoffs are historical only.':view.items.length?'Choose a result or change the queue filters.':'Inspect activity for discovery and recovery details.'));
    return;
  }
  const meta=group('meta',el('code',`PR #${p.number}  /  ${p.head.slice(0,7)}  ·  Original`),verdict(p.original));
  if(p.fixture) meta.append(el('b',`Fixture · not AI · ${p.proposal}`));
  const decision=p.regression?'Should batch imports still require an explicit positive integer?':p.stale?'Refresh the revision before deciding.':'Review the original checks before deciding.';
  const next=action(p.rows.some(changed)?'Inspect changed cases →':'Inspect evidence →',()=>navigate('evidence'),'primary');
  if(page==='evidence') next.hidden=true;
  box.append(meta,group('line',title,next),el('p',p.regression?'A missing quantity now defaults to 1. The batch importer accepts a row it used to reject.':reason(p)));
  if(page==='brief') box.append(el('p',decision,'decision'));
}
