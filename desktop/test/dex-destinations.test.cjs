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
  assert.match(g.snapshot(t).activity,/훈련 중/);
  assert.deepEqual(g.data.slots,before);
  assert.ok(g.requestAction('dex-stop',null,t));assert.ok(g.data.storyTravel.enabled);
  g.data.champion=true;g.data.badges=data.bosses.slice(0,8).map(b=>b.id);
  assert.ok(g.unlockJohto(t,[25]));
  const j=g.panelState(t),other=j.collection.find(p=>p.habitat&&!p.habitat.here);
  assert.ok(johto.canReach(g,johto.byId.get(other.habitat.id)));
  assert.ok(g.trainingGround(g.data.activeId).id.startsWith('j-'));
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
