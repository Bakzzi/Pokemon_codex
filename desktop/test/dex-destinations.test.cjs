'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs'),{finishJourney}=require('./helpers/travel-fixture.cjs');
const {combatant}=require('../battle.cjs'),{wildDistribution,xpAt,data}=require('../pokemon.cjs');
const kanto=require('../../shared/kanto-world.cjs'),johto=require('../../shared/johto-world.cjs');
const map=require('../../shared/kanto-map.json');
const now=Date.parse('2026-12-27T03:00Z');
function ready(Type,location='route-1'){
 const g=existing(Type,now,{random:()=>.5}),d=g.data;
 Object.assign(d.mobileStory,{onboarding:'done',scene:null});
 Object.assign(d.kantoWorld,{location,position:{...map.points[location]}});
 d.switchUntil=0;g.nextTick=now;
 return g;
}
function wild(g,id,t){
 g.newWild(t);assert.ok(g.data.battle);g.data.battle.foe=combatant(id,8);
}
for(const [platform,T] of Object.entries({PC,Android})){
 test(platform+' nearest reachable habitat is distinct from highest odds, gates and non-wild forms',()=>{
  const g=ready(T,'pewter'),s=g.panelState(now);
  const target=s.collection.find(p=>p.id===56);
  assert.match(target.acquisition.routes.find(r=>r.kind==='wild').text,/22번도로/);
  assert.equal(target.habitat.id,'viridian');
  assert.equal(target.habitat.distance,kanto.distance(g,kanto.byId.get('viridian')));
  for(const id of [1,4,7,25,65,68,76,94,131,143])assert.ok(!s.collection[id-1].habitat,String(id));
  assert.equal(g.requestAction('dex-travel',{kind:'habitat',id:56,location:'route-22'},now),false);
  assert.ok(!g.data.kantoWorld.journey);
  const here=s.collection.find(p=>p.habitat?.here);assert.ok(here);
  assert.ok(!g.requestAction('dex-travel',{kind:'habitat',id:here.id,location:'pewter'},now));
 });
 test(platform+' explicitly selected habitat preserves bank, restarts, and resumes only on committed capture',()=>{
  let g=ready(T);
  g.grantMovementResource();
  const destination=g.panelState(now).collection[9].habitat,bank=g.data.mapTravel.bank;
  assert.ok(g.requestAction('dex-travel',{kind:'habitat',id:10,location:destination.id},now));
  assert.equal(g.data.mapTravel.bank,bank);
  assert.equal(g.data.storyTravel.enabled,false);
  if(T===Android)assert.match(g.snapshot(now).activity,/이동 대기/);
  const t=finishJourney(g,now)+10000;
  assert.equal(g.data.kantoWorld.location,destination.id);
  g=new T(g.data,t,{random:()=>0});assert.equal(g.data.storyTravel.outing.id,10);
  wild(g,10,t);g.defeatOpponent(t);assert.equal(g.data.storyTravel.enabled,false);
  wild(g,10,t+10000);g.data.battle.foe.hp=1;
  assert.ok(g.capture(t+10000));assert.ok(!g.data.storyTravel.enabled);
  assert.ok(g.finishCapture(g.data.pendingBattle,t+25000));
  assert.ok(g.data.storyTravel.enabled);assert.ok(!g.data.storyTravel.outing);
 });
 test(platform+' queued route cancellation, previous manual mode and rollover',()=>{
  const g=ready(T);wild(g,19,now);
  const start=()=>g.requestAction('dex-travel',{kind:'habitat',id:10,location:'viridian'},now);
  assert.ok(start());assert.ok(g.data.battle);
  assert.ok(g.cancelAction(g.data.pendingActions.find(a=>a.kind==='travel').id,now));
  assert.deepEqual(g.data.storyTravel,{enabled:true});
  g.requestAction('story-travel',false,now);assert.ok(start());
  assert.ok(g.requestAction('dex-stop',null,now));assert.deepEqual(g.data.storyTravel,{enabled:false});
  assert.ok(start());g.resetSeason(Date.parse('2027-01-01T00:00Z'));
  assert.deepEqual(g.data.storyTravel,{enabled:true});assert.equal(g.data.pendingActions.length,0);
 });
 test(platform+' training recommendations use accessible wild data and never change the party',()=>{
  const g=ready(T),uid=g.addPokemon(93,29,'fixture',now),before=[...g.data.slots];
  const site=g.trainingGround(uid);
  assert.ok(site&&site.max>=site.min&&site.min>0&&!site.here);
  assert.ok(kanto.canReach(g,kanto.byId.get(site.id)));
  const options=g.wildOptions(kanto.byId.get(site.id));
  assert.ok(wildDistribution(1,29,options).pokemon.length);
  assert.ok(!g.trainingGround(-1));
  assert.ok(g.requestAction('dex-travel',{kind:'training',id:uid,location:site.id},now));
  const t=finishJourney(g,now)+20000;
  assert.equal(g.data.kantoWorld.location,site.id);
  assert.match(g.snapshot(t).activity,/출전시켜/);
  assert.deepEqual(g.data.slots,before);
  assert.equal(g.newWild(t),false);
  g.data.slots[1]=uid;
  assert.match(g.snapshot(t).activity,/훈련 중/);
  assert.ok(g.requestAction('dex-stop',null,t));assert.ok(g.data.storyTravel.enabled);
  g.data.champion=true;g.data.badges=data.bosses.slice(0,8).map(b=>b.id);
  assert.ok(g.unlockJohto(t,[25]));
  const j=g.panelState(t),other=j.collection.find(p=>p.habitat&&!p.habitat.here);
  assert.ok(johto.canReach(g,johto.byId.get(other.habitat.id)));
  assert.ok(g.trainingGround(g.data.activeId).id.startsWith('j-'));
 });
 test(platform+' direct training rejects impossible attacks and prioritizes sustainable XP regardless of travel distance',()=>{
  const g=ready(T,'indigo'),d=g.data;
  d.badges=data.bosses.slice(0,8).map(b=>b.id);d.kantoWorld.leaguePass=true;
  d.kantoStory.roads={'route-12':now,'route-16':now};
  for(const id of [93,50,51,104,105]){
   const uid=g.addPokemon(id,32,'fixture',now),p=d.owned[uid];
   const site=g.trainingGround(uid);assert.ok(site&&site.min<=37);
   if(id===93){
    assert.equal(site.id,'tower');
    p.moves=[138];assert.equal(g.trainingGround(uid),null);
   }else assert.notEqual(site.id,'tower');
  }
 });
 test(platform+' deliberate local outing holds automatic league retries and does not consume travel credit',()=>{
  const g=ready(T,'indigo'),d=g.data;
  d.badges=data.bosses.slice(0,8).map(b=>b.id);d.kantoWorld.leaguePass=true;
  d.storyRetries={8:0};d.challengeDefeats={8:10};
  const id=g.addPokemon(93,40,'fixture',now);
  d.slots[1]=id;d.activeId=id;
  const target=g.panelState(now).collection.find(p=>p.habitat?.here);
  const before=structuredClone(d.mapTravel);
  assert.ok(g.requestAction('dex-travel',{kind:'habitat',location:'indigo',id:target.id,stay:true},now));
  assert.deepEqual(d.mapTravel,before);
  assert.equal(g.automaticStoryTick(now),false);
  assert.equal(g.snapshot(now).activity,'포켓몬 탐색 중');
  assert.ok(g.requestAction('dex-stop',null,now));
  assert.ok(g.automaticStoryTick(now));assert.equal(d.battle.bossIndex,8);
 });
 test(platform+' an outing checks the actual lead before spending an encounter, even after reload',()=>{
  const g=ready(T,'diglett'),d=g.data;
  d.badges=data.bosses.slice(0,8).map(b=>b.id);
  const high=g.addPokemon(93,32,'fixture',now),low=g.addPokemon(9,23,'fixture',now);
  d.slots=[high,low,null,null,null,null];d.activeId=high;d.slotLocks.fill(true);
  assert.ok(g.requestAction('dex-travel',{kind:'habitat',location:'diglett',id:51,stay:true},now));
  d.activeId=low;d.manualSelection=false;d.workTokens=5000;
  const loaded=new T(d,now,{random:()=>.5});
  assert.notEqual(loaded.newWild(now+1000),false);
  assert.equal(loaded.data.activeId,high);assert.deepEqual(loaded.data.slots,d.slots);
  d.slots[0]=null;d.activeId=low;d.battle=null;
  assert.equal(g.newWild(now+1000),false);assert.match(g.snapshot(now+1000).activity,/출현 조건/);
 });
 test(platform+' the training target follows a committed upgrade, never a protected copy',()=>{
  for(const locked of [false,true]){
   const g=ready(T,'route-22'),d=g.data;
   const id=g.addPokemon(19,5,'fixture',now);d.slots=[id,null,null,null,null,null];d.activeId=id;
   d.slotLocks[0]=locked;d.seasonCaught[19]=d.caught[19]=d.caught[20]=now;
   d.storyTravel={enabled:false,outing:{kind:'training',location:'route-22',id,resume:true}};
   g.random=()=>0;wild(g,19,now);d.battle.foe.hp=1;
   if(locked){
    assert.equal(g.captureReplacementTarget(d.battle),null);assert.equal(d.storyTravel.outing.id,id);
   }else{
    assert.ok(g.capture(now));assert.ok(g.finishCapture(d.pendingBattle,now+15000));
    assert.equal(d.owned[id],undefined);assert.equal(d.storyTravel.outing.id,d.slots[0]);
    assert.equal(new T(d,now+20000).data.storyTravel.outing.id,d.slots[0]);
   }
  }
 });
 test(platform+' training uses the requested teammate and stops on reaching level 100',()=>{
  const g=ready(T,'pewter'),d=g.data;
  const id=g.addPokemon(93,99,'fixture',now);
  d.slots[1]=id;d.slotLocks.fill(true);d.manualSelection=false;
  d.storyTravel={enabled:false,outing:{kind:'training',location:'pewter',id,resume:true}};
  const before=[...d.slots];d.workTokens=10000;
  assert.ok(g.tick(now));assert.equal(d.activeId,id);assert.ok(d.battle);
  assert.deepEqual(d.slots,before);
  d.owned[id].xp=xpAt(93,100)-1;
  g.gainXp(id,1,now+5000);
  assert.deepEqual(d.storyTravel,{enabled:true});
  assert.deepEqual(new T(d,now+6000).data.storyTravel,{enabled:true});
 });
 test(platform+' league wait shows completed wild battles only and is independent of the evolution queue',()=>{
  const g=ready(T,'indigo'),d=g.data;
  d.badges=data.bosses.slice(0,8).map(b=>b.id);d.kantoWorld.leaguePass=true;
  d.storyRetries={8:20};d.challengeDefeats={8:20};
  const uid=g.addPokemon(64,29,'fixture',now);
  g.requestAction('evolve',{id:uid,to:65},now);
  assert.equal(g.snapshot(now).activity,'리그 재도전 대기 (0/20)');
  const b=d.battle={kind:'wild',foe:combatant(19,10),party:{25:combatant(25,5)}};
  g.onWildEnd(b,now);g.onWildEnd(b,now);
  assert.equal(g.snapshot(now).activity,'리그 재도전 대기 (1/20)');
  d.battle=null;assert.ok(g.challenge(8,now));
  assert.equal(g.snapshot(now).activity,'리그 도전 중');
 });
 test(platform+' a queued evolution is not device ownership, while awards survive registration and reload',()=>{
  let g=ready(T,'route-15');const uid=g.addPokemon(64,29,'fixture',now);
  g.nextTick=now+10000;g.requestAction('evolve',{id:uid,to:65},now);
  assert.match(g.pendingActions(now)[0].reason,/학습장치를 얻은/);
  assert.ok(!new T(g.data,now).panelState(now).trainingDevice.obtained);
  g.data.badges.push('erika');for(let id=1;id<=50;id++)g.data.caught[id]=now;
  g.nextTick=now;assert.ok(g.offerDevice(now));
  for(let i=0;i<6&&g.presentation();i++){const s=g.presentation();g.advanceScene(s.id+':'+s.index,now+i*2000);}
  const stamp=g.data.trainingDevice.obtainedAt;assert.ok(stamp);
  g.requestAction('device-learner',uid,now+30000);g.processActions(now+30000);
  assert.equal(g.data.trainingDevice.learnerUid,uid);
  delete g.data.trainingDevice.obtainedAt;
  g=new T(g.data,now+40000);
  const panel=g.panelState(now+40000);
  assert.equal(panel.trainingDevice.obtainedAt,stamp);
  assert.equal(panel.inventory.filter(p=>p.id==='training-device').length,1);
  assert.equal(panel.trainingDevice.learner.uid,uid);
  wild(g,19,now+40000);g.nextTick=now+42000;
  assert.match(g.pendingActions(now+40000)[0].reason,/학습장치로 1레벨/);
  g.data.owned[uid].xp=xpAt(64,30)-1;
  g.awardXp(combatant(19,30),false,now+42000);
  assert.equal(g.data.owned[uid].level,30);
  assert.match(g.pendingActions(now+43000)[0].reason,/배틀|동작/);
  g.data.battle=null;g.processActions(now+60000);
  assert.equal(g.data.owned[uid].id,65);assert.ok(g.panelState(now+60000).trainingDevice.obtained);
  g.resetSeason(Date.parse('2027-01-01T00:00Z'));assert.ok(!g.data.trainingDevice.obtainedAt);
 });
}
