'use strict';
const $ = (selector, root=document) => root.querySelector(selector);
const $$ = (selector, root=document) => [...root.querySelectorAll(selector)];
const icon = name => '<svg class="icon" aria-hidden="true"><use href="#i-'+name+'"/></svg>';
function theme(mode){
  document.documentElement.dataset.mode=mode;
  $('.mode').setAttribute('aria-label','Switch to '+(mode==='dark'?'light':'dark')+' theme');
}
try { theme(localStorage.getItem('sitepulse-theme')==='dark'?'dark':'light'); } catch { theme('light'); }
$('.mode').onclick=()=>{
  const mode=document.documentElement.dataset.mode==='dark'?'light':'dark';
  theme(mode);
  try {localStorage.setItem('sitepulse-theme',mode)} catch {}
};
const menu=$('.menu-btn');
function showMenu(value){
  menu.setAttribute('aria-expanded',String(value));
  $('.head').classList.toggle('open',value);
}
menu.onclick=()=>showMenu(menu.getAttribute('aria-expanded')!=='true');
document.addEventListener('click',e=>{if(!menu.contains(e.target)) showMenu(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape' && menu.getAttribute('aria-expanded')==='true'){showMenu(false);menu.focus()}});
if($('#output')) setupDemo();
// The preview never interacts with tabs or the extension. Keep one deadline
// in memory so switching demo views or backgrounding the page costs no time.
function setupFocusPreview(){
  const root=$('.focus-preview');
  const timer=$('[role="timer"]',root);
  const status=$('[role="status"]',root);
  const toggle=$('#preview-toggle',root);
  const totals=$$('.preview-totals b',root);
  const choices=$$('[data-minutes]',root);
  const sites=$$('input',root);
  let minutes=25, deadline=0, interval;

  function draw(ms){
    const seconds=Math.ceil(ms/1000);
    const pad=n=>String(n).padStart(2,'0');
    timer.textContent=pad(Math.floor(seconds/60))+':'+pad(seconds%60);
    root.style.setProperty('--left',Math.min(100,100*ms/(minutes*60000))+'%');
  }
  function stop(completed){
    clearInterval(interval);
    deadline=0;
    if(completed){
      totals[0].textContent=Number(totals[0].textContent)+1;
      totals[1].textContent=Number(totals[1].textContent)+minutes;
    }
    draw(minutes*60000);
    status.textContent=completed?'Session complete':'Minutes';
    toggle.textContent='Start demo';
    choices.concat(sites).forEach(control=>control.disabled=false);
  }
  function tick(){
    const left=deadline-Date.now();
    if(left<=0) stop(true);
    else draw(left);
  }
  choices.forEach(choice=>choice.onclick=()=>{
    minutes=Number(choice.dataset.minutes);
    choices.forEach(b=>b.setAttribute('aria-pressed',String(b===choice)));
    stop(false);
  });
  toggle.onclick=()=>{
    if(deadline) return stop(Date.now()>=deadline);
    deadline=Date.now()+minutes*60000;
    choices.concat(sites).forEach(control=>control.disabled=true);
    const count=sites.filter(site=>site.checked).length;
    status.textContent=count ? count+(count===1?' site selected':' sites selected') : 'Timer only';
    toggle.textContent='End demo';
    interval=setInterval(tick,1000);
  };
  document.addEventListener('visibilitychange',()=>{if(deadline) tick()});
  return visible=>{
    root.hidden=!visible;
    if(visible && deadline) tick();
  };
}

function setupDemo(){
 const output=$('#output'),select=$('.period select');
 const showFocus=setupFocusPreview();
 let view='focus', graph='bar', mask=false;
 // Sample minutes are local constants. The demo never reads browser history.
 const periods={
   today:{values:[2,0,0,0,19,32,18,21,40,24,6,0],labels:['12am','','4am','','8am','','12pm','','4pm','','8pm',''],max:60,sessions:21,shares:[45,24,14,10,7]},
   week:{values:[184,265,143,321,223,98,162],labels:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],max:360,sessions:142,shares:[42,25,16,10,7]},
   month:{values:[130,140,54,145,230,160,298,226,105,62,320,130,184,202,165,80,114,208,292,156,275,165,101,184,265,143,321,223,98,162],max:360,sessions:582,labels:Array.from({length:30},(_,i)=>i%5===0?'D'+(i+1):''),shares:[38,28,14,11,9]}
 };
 const names=['Work','Social','Video','Reading','Other'];
 const sites=['GitHub','YouTube','Reddit'], colors=['#774ee4','#ff846e','#45c8af'];
 const siteIcons=[icon('github'),'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" stroke="none" style="stroke:none"><rect fill="#f2262a" y="4" width="24" height="16" rx="5"/><path d="M10 8v8l6-4Z" fill="white"/></svg>','<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" style="stroke:none"><circle cx="12" cy="12" r="12" fill="#ff5800"/><ellipse fill="white" cx="12" cy="14" rx="8" ry="5.6"/><path d="M12 10l1-5 5 1" stroke="white"/><circle fill="white" cx="18" cy="6" r="1.5"/><path stroke="#ff5800" d="M9 13h.1m5.8 0h.1m-5 3q2 1 4 0"/></svg>'];
 const limits=[90,45,30];
 const siteMinutes=total=>[.23,.14,.12].map(x=>Math.round(total*x));
 const todayUsage=siteMinutes(periods.today.values.reduce((a,b)=>a+b,0));
 const duration=m=>m>=60?Math.floor(m/60)+'h '+m%60+'m':m+'m';
 const dot=i=>'<span class="dot" style="--c:var(--t'+(i+1)+')"></span>';
 function render(){
   const p=periods[select.value], v=p.values, total=v.reduce((a,b)=>a+b,0);
   const amounts=siteMinutes(total);
   $$('.tabs button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===view));
   $('.panel h2').textContent={focus:'Focus Mode',dashboard:'Dashboard',limits:'Usage limits',categories:'Categories',recap:'Recap'}[view];
   $('.period').hidden=view==='limits' || view==='focus';
   showFocus(view==='focus');
   output.hidden=view==='focus';
   if(view==='focus') return;
   if(view==='limits'){
     output.innerHTML='<div class="limit-list"><div class="card"><h3>Try a daily limit</h3><p>Drag a slider to see when a site would pause. These examples only affect this demo.</p></div>'+sites.map((site,i)=>'<div class="limit card"><div><h3>'+site+'</h3><p id="usage'+i+'"></p></div><input aria-label="'+site+' daily limit in minutes" type="range" min="5" max="180" step="5" value="'+limits[i]+'"><output></output></div>').join('')+'</div>';
     $$('.limit input').forEach((el,i)=>{
       el.oninput=()=>{
         limits[i]=Number(el.value);
         const used=todayUsage[i];
         el.nextElementSibling.textContent=duration(limits[i]);
         el.setAttribute('aria-valuetext',duration(limits[i]));
         $('#usage'+i).textContent=duration(used)+' used · '+(limits[i]<=used?'Site paused':duration(limits[i]-used)+' left');
       };
       el.oninput();
     });
     return;
   }
   if(view==='categories'){
     output.innerHTML='<div class="card"><h3>Time by category</h3>'+names.map((name,i)=>'<div class="webrow"><span>'+dot(i)+name+'</span><div class="track"><div style="--c:var(--t'+(i+1)+');width:'+p.shares[i]+'%"></div></div><strong>'+duration(Math.round(p.shares[i]*total/100))+'</strong></div>').join('')+'</div><div class="card list"><h3>Your most visited sites</h3>'+sites.map((s,i)=>'<div class="webrow"><span>'+siteIcons[i]+s+'</span><span>'+names[[0,2,1][i]]+'</span><strong>'+duration(amounts[i])+'</strong></div>').join('')+'</div>';
     return;
   }
   if(view==='recap'){
     output.innerHTML='<div class="demo-recap"><h3>'+select.selectedOptions[0].text+' · Your SitePulse recap</h3><b>'+duration(total)+'</b><p>'+p.sessions+' sessions · 18 websites</p>'+sites.map((s,i)=>'<div class="between rank"><span>'+(mask?'Website '+(i+1):s)+'</span><strong>'+duration(amounts[i])+'</strong></div>').join('')+'<button class="button secondary" id="mask">'+(mask?'Show website names':'Hide website names')+'</button></div>';
     $('#mask').onclick=()=>{mask=!mask;render();$('#mask').focus({preventScroll:true})};
     return;
   }
   const marks=[0,1,2,3].map(i=>'<div class="guide" style="bottom:'+i*100/3+'%"><span>'+(select.value==='today'?i*20+'m':i*2+'h')+'</span></div>').join('');
   const columns=v.map((m,i)=>{
     const label=select.value==='month'?'Day '+(i+1):select.value==='today'?i*2+':00':p.labels[i];
     return '<div class="col '+(m===Math.max(...v)?'max':'')+'" style="--h:'+100*m/p.max+'%" tabindex="0" role="img" aria-label="'+label+', '+duration(m)+'"><b></b><small>'+p.labels[i]+'</small><span class="tip">'+label+' · '+duration(m)+'</span></div>';
   }).join('');
   const points=v.map((m,i)=>(i+.5)*400/v.length+','+150*(1-m/p.max)).join(' ');
   const line=graph==='line'?'<svg class="trend" viewBox="0 0 400 150" preserveAspectRatio="none" aria-hidden="true"><polyline points="'+points+'" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/></svg>':'';
   let offset=0;
   const slices=p.shares.map((per,i)=>{
     const arc='<circle cx="60" cy="60" r="49" pathLength="100" fill="none" stroke="var(--t'+(i+1)+')" stroke-width="19" stroke-dasharray="'+(per-.7)+' 100" stroke-dashoffset="-'+offset+'"/>';
     offset+=per; return arc;
   }).join('');
   output.innerHTML='<div class="metrics"><div class="card"><div class="between chart-head"><div><h3>Browsing time</h3><div class="total">'+duration(total)+'</div></div><div class="segment">'+['bar','line'].map(type=>'<button aria-label="Show '+type+' chart" aria-pressed="'+(type===graph)+'" data-type="'+type+'">'+icon(type)+'</button>').join('')+'</div></div><div class="graph">'+marks+'<div class="bars '+(line?'lines':'')+'">'+columns+'</div>'+line+'</div></div>'+
   '<div class="card"><h3>Categories</h3><div class="donut-area"><div class="donut"><svg viewBox="0 0 120 120" aria-hidden="true">'+slices+'</svg><strong>18<small>Sites</small></strong></div><div class="legend">'+names.map((name,i)=>'<div>'+dot(i)+name+'<b>'+p.shares[i]+'%</b></div>').join('')+'</div></div></div></div>'+
   '<div class="card list"><h3>Top websites</h3>'+sites.map((s,i)=>'<div class="webrow"><span>'+siteIcons[i]+s+'</span><div class="track"><div style="--c:'+colors[i]+';width:'+amounts[i]/amounts[0]*91+'%"></div></div><strong>'+duration(amounts[i])+'</strong></div>').join('')+'</div>';
   $$('[data-type]').forEach(b=>b.onclick=()=>{graph=b.dataset.type;render();$('[data-type="'+graph+'"]').focus({preventScroll:true})});
 }
 $$('[data-view],[data-try]').forEach(b=>b.onclick=()=>{
    view=b.dataset.view||b.dataset.try;render();
    if(b.dataset.try) $('[data-view="'+view+'"]').focus({preventScroll:true});
 });
 select.onchange=render;
 render();
}

if($('#copy')){
  const copy=$('#copy'),label=$('span',copy),url=$('#url');
  let reset;
  $$('[data-browser]').forEach(btn=>btn.onclick=()=>{
    const browser=btn.dataset.browser;
    const edge=browser==='edge';
    $$('[data-browser]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
    $$('[data-name]').forEach(b=>b.textContent=edge?'Edge':'Chrome');
    url.textContent=browser+'://extensions/';
    $('#location').textContent=edge?'in the sidebar':'in the top right';
    $('#pin').textContent=edge?'Open the Extensions menu and choose Show in toolbar for SitePulse.':'Pin SitePulse from the Extensions menu in the Chrome toolbar.';
    label.textContent='Copy';
  });
  copy.onclick=async()=>{
    clearTimeout(reset);
    const address=url.textContent;
    try{
      await navigator.clipboard.writeText(address);
      if(url.textContent!==address) return;
      label.textContent='Copied';
    }catch{
      if(url.textContent!==address) return;
      const selection=window.getSelection();
      const range=document.createRange();
      range.selectNodeContents(url);
      selection.removeAllRanges();
      selection.addRange(range);
      label.textContent='Select & copy';
    }
    reset=setTimeout(()=>label.textContent='Copy',2500);
  };
}
