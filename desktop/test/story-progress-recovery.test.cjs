'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const PC=require('../adventure.cjs').Adventure,Android=require('../../mobile/adventure.cjs').Adventure;
const K=require('../../shared/kanto-journey.cjs'),W=require('../../shared/kanto-world.cjs');
const J=require('../../shared/johto.cjs'),JW=require('../../shared/johto-world.cjs'),story=require('../../shared/story-travel.cjs');
const {species,wildDistribution,xpAt}=require('../pokemon.cjs');
const {touchPrice}=require('../../shared/step-travel.cjs');
const start=Date.parse('2026-12-14T04:00:00Z'),nextMonth=Date.parse('2027-01-01T00:00:01+09:00');
const options={random:()=>.62};
function place(g,id){
 const w=W.init(g,start);
 Object.assign(w,{location:id,position:{...W.snapshot(g,start).map.points[id]},journey:null,walk:null,blocked:null});
 w.visited[id]=start;
}
function setup(Type,phase='kanto'){
 const g=new Type({},start,options),d=g.data,k=d.kantoStory;
 d.mobileStory.onboarding='done';d.mobileStory.scene=null;d.switchUntil=0;g.nextTick=start;
 place(g,'pallet');
 if(phase==='guide')return g;
 Object.assign(k,{mapAt:start,dexAt:start,parcelAt:start,deliveredAt:start});
 if(phase==='ship'){
  d.badges=['brock','misty'];k.fossil=138;
  for(const id of [...K.cases.find(c=>c.id==='moon-path').entries,'k-bridge-rocket','k-bill','k-robber'])k.cleared[id]=start;
  g.rivalProgress('rival-cerulean').state='won';
  place(g,'cerulean');
 }
 if(['post','johto'].includes(phase)){
  d.badges=[...K.badges];d.champion=true;
  for(const id of K.nodes.keys())k.cleared[id]=start;
  Object.assign(k,{fossil:138,drinkAt:start,roads:{'route-16':start,'route-12':start}});
  for(const event of ['rescue','silph','safari','mansion'])d.mobileStory[event].completedAt=start;
  d.mobileStory.laprasResolved=true;d.mobileStory.scopeObtainedAt=start;
  d.kantoWorld.visited.diglett=start;d.kantoWorld.leaguePass=true;
  g.rivalProgress('rival-league').state='won';
  if(phase==='johto')assert.ok(g.requestAction('johto-unlock',{speciesIds:[25]},start));
 }
 return g;
}
function drive(g,until,now=start){
 const w=g.data.kantoWorld;
 for(let i=0;i<100&&!until();i++){
  now=Math.max(now+6000,g.nextTick,g.data.switchUntil);
  if(g.automaticStoryTick(now)||g.sceneTick(now))continue;
  if(g.data.battle){
   assert.ok(g.data.battle.activityTrainer);
   g.data.battle.foe.hp=0;g.defeatOpponent(now);continue;
  }
  if(w.journey){
   if(g.platform==='mobile')g.recordTravelTouches((g.data.mapTravel?.touchesObserved||0)+touchPrice(g));
   else for(let n=0;n<20;n++)g.onWildEnd({kind:'wild',location:w.location},now);
  }
  if(g.controlTick(now))continue;
  const trainer=g.movementTrainerNode();
  if(trainer){g.data.workTokens=250;assert.ok(g.startAutomaticTrainer(trainer,now));}
 }
 assert.ok(until(),w.location);
 return now;
}
for(const [label,Type] of Object.entries({PC,Android})){
 test(label+' actually visits the fishing guru before boarding and recovers a stranded save',()=>{
  for(const stranded of [false,true]){
   let g=setup(Type,'ship');
   if(stranded){
    place(g,'ss-anne');
    for(const id of K.cases.find(c=>c.id==='anne-visit').entries)if(id!=='k-captain')g.data.kantoStory.cleared[id]=start;
    g.rivalProgress('rival-surge').state='retry';
    g.data.storyLosses={'rival-surge':'25:25:5'};
    g=new Type(structuredClone(g.data),start,options);
    assert.equal(g.wildOptions().habitat.length,0);
   }
   assert.equal(story.goal(g),'vermilion');
   const w=g.data.kantoWorld,k=g.data.kantoStory;
   let at=drive(g,()=>g.presentation()?.next==='kanto-complete:k-fishing-rod');
   assert.equal(w.location,'vermilion');assert.ok(!k.items['fishing-rod']);
   at=drive(g,()=>w.location==='ss-anne'&&!w.journey,at);
   assert.equal(k.items['fishing-rod'],1);assert.ok(K.done(g,'k-fishing-rod'));assert.ok(!K.done(g,'k-captain'));
   assert.ok(g.wildOptions().habitat.length);assert.ok(!g.canChallenge('k-fishing-rod'));
   if(stranded){assert.equal(g.rivalProgress('rival-surge').state,'retry');assert.equal(g.automaticStoryTick(at+5000),false);g.data.workTokens=250;g.tick(at+5000);assert.equal(g.data.battle.kind,'wild');}
  }
 });
 test(label+' waiting evolution survives a journey, then executes once after the item is obtained',()=>{
  for(const [phase,target] of [['guide','viridian'],['kanto','pewter'],['johto','j-violet']]){
   let g=setup(Type,phase);
   assert.ok(g.requestAction('evolve',{id:25,to:26},start));
   const [a]=g.pendingActions(start);assert.equal(a.state,'waiting');
   g=new Type(structuredClone(g.data),start,options);
   assert.ok(g.tick(start));
   const d=g.data,w=d.johtoUnlocked?d.johtoWorld:d.kantoWorld;
   assert.equal(w.journey.destination,target);assert.equal(d.pendingActions[0].id,a.id);
   const stone=species.get(25).evolutions.find(e=>e.to===26).item;d.inventory[stone]=2;
   for(let i=1;i<=5&&d.pendingActions.length;i++)g.tick(start+6000*i);
   assert.equal(d.owned[25].id,26,phase);assert.equal(d.inventory[stone],1);assert.equal(d.pendingActions.length,0);
   g.controlTick(start+36000);assert.equal(d.inventory[stone],1);
  }
 });
 test(label+' first errand and unanswered choice roll into the same season as reload',()=>{
  for(const phase of ['guide','choice']){
   const g=setup(Type,phase);
   if(phase==='guide')assert.ok(g.controlTick(start));
   else{
    g.dialogue('kanto-event','연구원','super-nerd',['선택'],'kanto-complete:k-fossil-choice',start);
    g.presentation().awaitChoice=true;assert.equal(g.automaticStoryTick(start+4000),false);
   }
   const cold=new Type(structuredClone(g.data),nextMonth,options);
   assert.ok(g.automaticStoryTick(nextMonth)||g.tick(nextMonth));
   assert.equal(g.data.season.key,'2027-01');assert.equal(g.data.kantoStory.fossil,null);assert.equal(g.presentation(),null);
   assert.deepEqual(g.data.kantoStory,cold.data.kantoStory);
   const resume=new Type(structuredClone(g.data),nextMonth+6000,options);
   assert.ok(resume.controlTick(nextMonth+6000));assert.equal(resume.data.kantoWorld.journey.destination,'viridian');
  }
 });
 test(label+' an already decided capture registers before rollover, including after reload',()=>{
  const g=setup(Type),at=nextMonth-1100;
  g.random=()=>0;
  g.newWild(at-8000);g.data.battle.foe=require('../battle.cjs').combatant(16,5,[150]);g.data.battle.foe.hp=1;
  assert.ok(g.capture(at));const end=g.data.pendingBattle.at;
  assert.ok(g.seasonDue(end));
  const saved=structuredClone(g.data);
  assert.ok(g.tick(end));assert.ok(g.data.caught[16]);assert.equal(g.data.season.key,'2026-12');
  assert.ok(g.tick(end+5000));assert.equal(g.data.season.key,'2027-01');
  const loaded=new Type(saved,end+5000,options);
  for(const v of [loaded,g]){
   assert.ok(v.data.caught[16]);assert.equal(v.registeredThisSeason(16),false);
   assert.equal(Object.keys(v.data.owned).length,1);assert.equal(v.data.kantoWorld.location,'pallet');
  }
 });
 test(label+' automatic passage preserves pause after replan and reload, manual routes remain manual',()=>{
  for(const target of ['route-23','saffron'])for(const automatic of [true,false]){
   let g=setup(Type,'post'),d=g.data;
   d.champion=false;d.kantoWorld.leaguePass=false;
   if(target==='saffron'){d.kantoStory.drinkAt=0;d.kantoWorld.visited.celadon=start;place(g,'route-7');}
   else place(g,'route-22');
   assert.equal(story.goal(g),target);
   assert.ok(automatic?g.storyTravelTick(start):g.requestAction('travel',target,start));
   d.kantoWorld.journey.revalidate=true;
   let at=drive(g,()=>!!d.kantoWorld.blocked);
   assert.ok(W.checkpoint(g).canPass);
   g=new Type(structuredClone(d),at,options);d=g.data;
   at=drive(g,()=>!!d.kantoWorld.journey,at);
   const w=d.kantoWorld,position={...w.position};
   assert.equal(!!w.journey.storyAuto,automatic);assert.ok(g.requestAction('story-travel',false,at+1));
   if(!automatic){assert.equal(w.journey.destination,target);continue;}
   assert.equal(w.journey,null);
   if(g.platform==='mobile')g.recordTravelTouches((d.mapTravel.touchesObserved||0)+touchPrice(g));
   g.controlTick(at+7000);assert.deepEqual(w.position,position);assert.equal(w.journey,null);
  }
 });
 test(label+' dex wild routes match all fully unlocked habitats and retain fossil decisions',()=>{
  for(const phase of ['post','johto'])for(const fossil of [138,140]){
   const g=setup(Type,phase),d=g.data,region=phase==='post'?W:JW;
   d.kantoStory.fossil=fossil;
   if(d.johtoUnlocked){for(const id of J.nodes.keys())d.johto.cleared[id]=start;d.johto.champion=true;}
   d.owned[25].level=100;d.owned[25].xp=xpAt(25,100);
   const possible=new Set();
   for(const p of region.places)for(const row of wildDistribution(g.maxGeneration(),100,g.wildOptions(p)).pokemon)if(row.chance>0)possible.add(row.id);
   const dex=g.panelState(start).collection;
   for(const p of dex){
    assert.equal(p.acquisition.wildAllowed,possible.has(p.id),String(p.id));
    assert.equal(p.acquisition.routes.some(r=>r.kind==='wild'),possible.has(p.id),String(p.id));
    assert.ok(p.acquisition.summary,p.id);
   }
   const excluded=fossil===138?140:138;
   for(const id of [excluded,excluded+1]){assert.match(dex[id-1].acquisition.note,/다음 시즌/);assert.equal(dex[id-1].acquisition.routes.length,0);}
   for(const id of [29,123,143,149,excluded])d.caught[id]=start;
   assert.equal(g.canReserveCapture(excluded),false);
   if(phase==='post'){
    assert.equal(dex[148].acquisition.summary,'진화');assert.equal(g.canReserveCapture(149),false);
    assert.ok(g.canReserveCapture(29));
   }else{
    assert.match(dex[28].acquisition.note,/관동/);assert.match(dex[103].acquisition.summary,/부화/);assert.equal(dex[122].acquisition.wildAllowed,true);
    assert.equal(g.canReserveCapture(29),false);assert.ok(g.canReserveCapture(123));assert.ok(g.canReserveCapture(143));assert.ok(g.canReserveCapture(149));
   }
  }
 });
}
