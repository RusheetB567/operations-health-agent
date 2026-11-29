/* SignalDesk motion layer. Motion 14.14.0 is self-hosted under the MIT license.
 * Original interactions informed by motion.dev/docs; no Motion+ source required.
 */
(()=>{
 'use strict';
 const byId=id=>document.getElementById(id);
 const media=window.matchMedia('(prefers-reduced-motion: reduce)');
 const engine=window.Motion;
 let preference='auto',view=null,cleanups=[],animations=new Map();
 try{preference=localStorage.getItem('signaldesk-motion')==='off'?'off':'auto';}catch{}
 const enabled=()=>Boolean(engine)&&!media.matches&&preference!=='off';
 function settle(element){element.style.removeProperty('transform');element.style.removeProperty('opacity');}
 function stopAll(){
  for(const cleanup of cleanups.splice(0)){try{cleanup();}catch{}}
  for(const [element,animation] of animations){try{animation.complete();animation.stop();}catch{}settle(element);}
  animations.clear();
  byId('about-reading-progress').style.removeProperty('transform');
 }
 function play(element,keyframes,options={}){
  if(!element||!enabled())return;
  try{
   const previous=animations.get(element);if(previous){previous.complete();previous.stop();}
   const animation=engine.animate(element,keyframes,{duration:.35,ease:[.22,1,.36,1],...options});
   animations.set(element,animation);
   // Completed animations must not accumulate or keep rendering resources alive.
   Promise.resolve(animation).then(()=>{if(animations.get(element)===animation)animations.delete(element);},()=>{if(animations.get(element)===animation){animations.delete(element);settle(element);}});
   return animation;
  }catch{settle(element);}
 }
 function updateControl(){
  const button=byId('motion-toggle');
  button.textContent=!engine?'Motion unavailable':media.matches?'Reduced motion':enabled()?'Motion on':'Motion off';
  button.disabled=!engine||media.matches;button.setAttribute('aria-pressed',String(enabled()));
  document.body.classList.toggle('motion-paused',!enabled());
 }
 function enter(next){
  stopAll();view=next;updateControl();
  if(!enabled())return;
  const page=byId(`page-${next}`);if(!page)return;
  play(page,{opacity:[.65,1],transform:['translateY(8px)','translateY(0px)']},{duration:.28});
  if(next==='about'){
   const cards=Array.from(page.querySelectorAll('.about-feature-grid article,.about-flow li,.about-explainer,.about-section-heading'));
   cleanups.push(engine.inView(cards,element=>{play(element,{opacity:[.45,1],transform:['translateY(16px)','translateY(0px)']});},{amount:.15}));
   const hero=page.querySelector('.about-intro');
   if(hero){const children=Array.from(hero.children);children.forEach((element,index)=>play(element,{opacity:[.4,1],transform:['translateY(12px)','translateY(0px)']},{delay:Math.min(index*.055,.22),duration:.45}));}
   const hoverTargets=page.querySelectorAll('.about-feature-grid article');
   cleanups.push(engine.hover(hoverTargets,element=>{play(element,{transform:'translateY(-5px)'},{type:'spring',stiffness:280,damping:24});return()=>play(element,{transform:'translateY(0px)'},{type:'spring',stiffness:280,damping:24});}));
   const bar=byId('about-reading-progress');
   const progress=engine.animate(bar,{scaleX:[0,1]},{ease:'linear'});
   cleanups.push(engine.scroll(progress,{target:page,offset:['start start','end end']}));
   cleanups.push(()=>{progress.stop();bar.style.removeProperty('transform');});
  }
 }
 function chooseMotion(allow){
  preference=allow?'auto':'off';
  try{localStorage.setItem('signaldesk-motion',preference);}catch{}
  enter(view||location.hash.slice(1)||'overview');
 }
 byId('motion-toggle').addEventListener('click',()=>chooseMotion(!enabled()));
 media.addEventListener('change',()=>enter(view||'overview'));
 // Dialog semantics/focus stay native; the animation never delays opening/closing.
 const dialogs=new MutationObserver(records=>{
  for(const {target} of records){
   if(target.tagName!=='DIALOG')continue;
   if(target.open)play(target,{opacity:[.7,1],transform:[target.id==='service-inspector'?'translateX(28px)':'translateY(12px)','translate(0px,0px)']},{duration:.24});
   else{const control=animations.get(target);if(control){control.stop();animations.delete(target);settle(target);}}
  }
 });
 dialogs.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
 const steps=[
  ['OBSERVATION SAVED','Begin with a real check.','The console probes a configured local endpoint and records the observed result, completion time and probe duration.','A single result describes one moment. Collect more observations before judging reliability.'],
  ['WARNING OBSERVED','A failure becomes visible.','A warning observation opens or updates a service incident. It preserves a response trail instead of leaving the failure only on a dashboard.','A warning is evidence of the configured probe outcome. It does not prove a root cause.'],
  ['RESPONSE IN PROGRESS','Connect the evidence.','Review recent checks, compare observations and inspect log patterns. Assign an owner and record what you investigated.','Configuration changes and timing patterns provide context. Your investigation determines the next action.'],
  ['RECOVERY OBSERVED','Verify with a new observation.','After a fix, run another check. A healthy observation resolves the active incident for that service configuration.','Pausing checks is not recovery. Retained history and previewed handoffs keep the outcome reviewable.']
 ];
 let stage=0;
 function selectStage(index,focus=false){
  if(!Number.isInteger(index)||index<0||index>=steps.length)return;
  stage=index;
  const buttons=Array.from(document.querySelectorAll('[data-workflow-step]'));
  buttons.forEach((button,i)=>{button.setAttribute('aria-selected',String(i===index));button.tabIndex=i===index?0:-1;});
  if(focus)buttons[index].focus();
  ['workflow-state','workflow-title','workflow-description','workflow-explanation'].forEach((id,i)=>{byId(id).textContent=steps[index][i];});
  byId('workflow-panel').setAttribute('aria-labelledby',`workflow-tab-${index}`);
  byId('workflow-stage-count').textContent=`0${index+1} / 04`;
  byId('workflow-next').textContent=index===3?'Back to beginning ↗':'Next step ↗';
  document.querySelectorAll('.workflow-node').forEach((node,i)=>node.classList.toggle('active',i<=index));
  // Update the final state before animating so the explanation works without Motion.
  byId('workflow-progress-fill').style.transform=`scaleX(${(index+1)/4})`;
  play(byId('workflow-panel'),{opacity:[.45,1],transform:['translateY(8px)','translateY(0px)']},{duration:.3});
 }
 document.querySelectorAll('[data-workflow-step]').forEach(button=>{
  button.addEventListener('click',()=>selectStage(Number(button.dataset.workflowStep)));
  button.addEventListener('keydown',event=>{
   const offsets={ArrowRight:1,ArrowLeft:-1,Home:-stage,End:3-stage};
   if(!Object.hasOwn(offsets,event.key))return;event.preventDefault();selectStage((stage+offsets[event.key]+4)%4,true);
  });
 });
 byId('workflow-next').addEventListener('click',()=>selectStage((stage+1)%4));
 document.querySelectorAll('.about-faq details').forEach(detail=>detail.addEventListener('toggle',()=>{if(detail.open)play(detail.querySelector('p'),{opacity:[.4,1],transform:['translateY(5px)','translateY(0px)']},{duration:.22});}));
 window.SignalMotion={enter,chooseMotion,selectStage};
 window.addEventListener('pagehide',()=>{stopAll();dialogs.disconnect();});
 enter(byId('page-about').hidden?(location.hash.slice(1)||'overview'):'about');
})();
