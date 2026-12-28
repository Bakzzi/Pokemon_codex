'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs');
const K=require('../../shared/kanto-journey.cjs'),W=require('../../shared/kanto-world.cjs');
const map=require('../../shared/kanto-map.json'),steps=require('../../shared/step-travel.cjs');
const now=Date.parse('2026-12-27T03:00Z'),cell=steps.cost;
function setup(location='indigo',count=8,Type=Android){
 const g=existing(Type,now,{random:()=>.5}),d=g.data,w=d.kantoWorld;
 Object.assign(d.mobileStory,{onboarding:'done',scene:null});
 Object.assign(w,{location,position:{...map.points[location]},leaguePass:true});
 d.badges=['brock','misty','surge','erika','koga','sabrina','blaine','giovanni'];
 d.kantoStory.roads={'route-12':now,'route-16':now};
 d.mapTravel={cellCost:cell,bank:count*cell,credit:0,touchesObserved:0};
 g.nextTick=now;d.switchUntil=0;
 return g;
}
function finish(g){
 for(let i=1;i<15&&(g.data.kantoWorld.journey||g.data.pendingActions.length);i++)
  g.controlTick(now+5000*i);
 assert.equal(g.data.kantoWorld.journey,null);
 assert.equal(g.data.pendingActions.length,0);
}
test('only the Android house conversation unlocks flight, and only for this season',()=>{
 const g=setup('route-16'),d=g.data;
 delete d.kantoStory.cleared['k-flight'];
 assert.equal(g.flightPreview('pewter'),null);
 assert.ok(g.automaticStoryTick(now));
 assert.equal(g.presentation().next,'kanto-complete:k-flight');
 assert.equal(g.flightPreview('pewter'),null);
 for(let i=1;i<=2;i++)assert.ok(g.automaticStoryTick(now+i*5000));
 assert.ok(g.flightPreview('pewter'));
 const reopened=new Android(structuredClone(d),now+15000);
 assert.ok(reopened.flightPreview('pewter'));
 reopened.resetSeason(Date.parse('2027-01-01T03:00Z'));
 assert.equal(K.done(reopened,'k-flight'),false);
 assert.equal(reopened.flightPreview('pewter'),null);
 const pc=setup('route-16',8,PC);
 delete pc.data.kantoStory.cleared['k-flight'];
 assert.equal(pc.canChallenge('k-flight'),false);
 assert.equal(pc.flightPreview('pewter'),null);
 assert.ok(pc.requestAction('travel','pewter',now));
 assert.equal(pc.data.mapTravel.bank,8*cell);
 assert.notEqual(pc.data.kantoWorld.location,'pewter');
});
test('manual or bank button lands immediately for one, with no intermediate visits or trainer results',()=>{
 for(const action of ['travel','travel-bank']){
  const g=setup(),d=g.data,w=d.kantoWorld;
  const missed=[...K.nodes.values()].find(n=>n.location==='route-3'&&n.automatic);
  delete d.kantoStory.cleared[missed.id];
  const seen=structuredClone(w.visited),wins=structuredClone(d.kantoStory.cleared);
  assert.deepEqual(g.flightPreview('pewter'),{name:'회색시티',cost:1,spend:1});
  assert.ok(g.requestAction(action,'pewter',now));
  assert.equal(w.location,'pewter');assert.equal(w.journey,null);assert.equal(w.walk,null);
  assert.deepEqual(w.visited,{...seen,pewter:now});
  assert.deepEqual(d.kantoStory.cleared,wins);
  g.requestAction(action,'pewter',now);
  assert.equal(d.mapTravel.bank,7*cell);
 }
});
test('exact road point, reload during last leg and completed opponents never duplicate spending or battles',()=>{
 for(const [target,price] of [['route-16',3],[{location:'route-16',position:{x:92,y:68}},2]]){
  const g=setup(),d=g.data,w=d.kantoWorld;
  assert.equal(W.distance(g,W.byId.get('route-16')),30);
  assert.deepEqual(g.flightPreview(target),{name:'무지개시티',cost:price,spend:price});
  assert.ok(g.requestAction('travel-bank',target,now));
  assert.equal(w.location,'celadon');assert.equal(d.mapTravel.bank,7*cell);
  assert.equal(w.journey.bankCells,price-1);
  assert.equal(g.requestAction('travel-bank',target,now),false);
  assert.ok(g.advanceTravel(now));assert.equal(d.mapTravel.bank,6*cell);
  const restored=new Android(structuredClone(d),now+2000);finish(restored);
  assert.equal(restored.data.kantoWorld.location,'route-16');
  assert.deepEqual(restored.data.kantoWorld.position,target.position||map.points['route-16']);
  assert.equal(restored.data.mapTravel.bank,(8-price)*cell);
  assert.ok(!restored.data.battle&&!restored.presentation());
 }
});
test('only an undefeated trainer on the actual last leg can stop a banked journey',()=>{
 const g=setup(),d=g.data;
 const trainers=[...K.nodes.values()].filter(n=>n.location==='route-16'&&n.automatic);
 assert.ok(trainers.length>=2);
 const remaining=trainers[1].id;delete d.kantoStory.cleared[remaining];
 g.requestAction('travel','route-16',now);assert.ok(g.advanceTravel(now));
 assert.equal(g.movementTrainerNode(),remaining);
 assert.equal(g.advanceTravel(now+5000),false);
 assert.ok(g.startMovementTrainer(now+5000));
 assert.equal(d.battle.kantoNode,remaining);
 assert.ok(K.done(g,trainers[0].id));assert.ok(!K.done(g,remaining));
 assert.equal(d.mapTravel.bank,6*cell);
});
test('empty wallet, tied adjacent walk, partial balance and story destinations keep ordinary travel rules',()=>{
 const g=setup('indigo',0);
 assert.equal(g.flightPreview('celadon'),null);assert.ok(g.requestAction('travel','celadon',now));
 assert.equal(g.data.kantoWorld.journey.segments.length,28);
 const near=setup('celadon');
 assert.equal(near.flightPreview({location:'route-16',position:{x:92,y:68}}),null);
 const auto=setup();assert.ok(W.travel(auto,'celadon',now,undefined,true));
 assert.equal(auto.data.mapTravel.bank,8*cell);assert.equal(auto.data.kantoWorld.location,'indigo');
 const partial=setup('indigo',1);
 partial.requestAction('travel','route-16',now);
 assert.equal(partial.data.kantoWorld.location,'celadon');assert.equal(partial.data.mapTravel.bank,0);
 assert.equal(partial.advanceTravel(now),false);
 partial.recordTravelTouches(2*steps.touchPrice(partial));finish(partial);
 assert.equal(partial.data.kantoWorld.location,'route-16');assert.equal(partial.data.mapTravel.bank,0);
});
test('queued flights reserve once, allow cancellation and recheck funds and badges before departure',()=>{
 for(const mode of ['cancel','restore','changed']){
  const g=setup();g.nextTick=now+1000;
  assert.ok(g.requestAction('travel','viridian',now));
  assert.ok(g.requestAction('travel','viridian',now));
  assert.equal(g.data.pendingActions.length,1);assert.ok(steps.bankRequest(g));
  assert.equal(g.data.mapTravel.bank,8*cell);
  if(mode==='cancel'){
   assert.ok(g.cancelAction(g.data.pendingActions[0].id,now));
   assert.equal(g.data.mapTravel.bank,8*cell);assert.equal(steps.actionWallet(g).available,8);
   continue;
  }
  if(mode==='changed'){g.data.badges.pop();g.data.mapTravel.bank=0;}
  const loaded=new Android(structuredClone(g.data),now+2000);
  assert.ok(loaded.processActions(now+5000));
  assert.equal(loaded.data.mapTravel.bank,mode==='changed'?0:7*cell);
  assert.equal(loaded.data.kantoWorld.location,mode==='changed'?'indigo':'viridian');
 }
});
test('no direct flight to an unearned gym, a gated destination or a blocked crossing',()=>{
 const g=setup(),d=g.data;
 d.badges.pop();
 assert.notEqual(W.flightPlan(g,'viridian')?.city,'viridian');
 d.kantoStory.drinkAt=0;assert.equal(g.flightPreview('saffron'),null);
 d.mobileStory.safari.completedAt=0;assert.equal(g.flightPreview('cinnabar'),null);
 delete d.kantoStory.roads['route-16'];assert.equal(g.flightPreview('route-17'),null);
 assert.equal(g.flightPreview({location:'celadon',position:map.points.indigo}),null);
 assert.equal(g.flightPreview('indigo'),null);
});
test('an obstacle on a skipped road is neither a flight barrier nor a completed event',()=>{
 const g=setup('cerulean'),d=g.data;
 delete d.kantoStory.roads['route-12'];
 assert.equal(W.distance(g,W.byId.get('fuchsia')),Infinity);
 assert.equal(W.manualDistance(g,W.byId.get('fuchsia')),1);
 assert.ok(g.requestAction('travel','fuchsia',now));
 assert.equal(d.kantoWorld.location,'fuchsia');
 assert.equal(d.mapTravel.bank,7*cell);
 assert.ok(!d.kantoStory.roads['route-12']);
 assert.equal(g.flightPreview('cerulean-cave'),null);
 d.kantoWorld.leaguePass=false;
 assert.equal(g.flightPreview('indigo'),null);
});
test('using the wallet on a previously unfunded walk rechecks the remaining route',()=>{
 const g=setup('indigo',0),d=g.data;
 assert.ok(g.requestAction('travel','celadon',now));
 d.mapTravel.bank=cell;
 assert.ok(g.requestAction('travel-bank',null,now+1));
 assert.equal(d.kantoWorld.location,'celadon');assert.equal(d.kantoWorld.journey,null);
 assert.equal(d.mapTravel.bank,0);
});
test('wild handoff charges only after escape and never duplicates a queued flight',()=>{
 const g=setup();g.newWild(now);
 assert.ok(g.data.battle);
 assert.ok(g.requestAction('travel','celadon',now));
 assert.equal(g.data.battle,null);assert.equal(g.data.animation.text,'성공적으로 도망쳤다!');
 assert.equal(g.data.mapTravel.bank,8*cell);
 finish(g);
 assert.equal(g.data.kantoWorld.location,'celadon');assert.equal(g.data.mapTravel.bank,7*cell);
});
test('a same-cell facility costs just the flight and honors its own gate',()=>{
 const g=setup('indigo',1);
 assert.ok(g.requestAction('travel-bank','safari',now));
 assert.equal(g.data.kantoWorld.location,'safari');assert.equal(g.data.mapTravel.bank,0);
 assert.equal(g.data.kantoWorld.journey,null);
});
test('switching to a banked flight while walking retains the selected habitat and resume setting',()=>{
 const g=setup('indigo',0),d=g.data;
 assert.ok(g.requestAction('dex-travel',{kind:'habitat',id:10,location:'viridian'},now));
 const trip=structuredClone(d.storyTravel);
 g.grantMovementResource();
 assert.ok(g.requestAction('travel-bank',undefined,now+5000));finish(g);
 assert.equal(d.kantoWorld.location,'viridian');assert.equal(d.mapTravel.bank,0);
 assert.deepEqual(d.storyTravel,trip);
 assert.ok(g.requestAction('dex-stop',null,now+10000));assert.equal(d.storyTravel.enabled,trip.outing.resume);
});
test('dex nearest habitat and training recommendation price and execute the same shortcut',()=>{
 for(const kind of ['habitat','training']){
  const g=setup(),d=g.data,id=kind==='habitat'?10:d.activeId;
  const site=kind==='habitat'?g.panelState(now).collection.find(p=>p.id===id).habitat:g.trainingGround(id);
  const plan=g.flightPreview(site.id);
  assert.ok(plan);assert.equal(site.distance,plan.cost);
  assert.ok(g.requestAction('dex-travel',{kind,id,location:site.id},now));
  assert.equal(d.mapTravel.bank,7*cell);
  finish(g);assert.equal(d.kantoWorld.location,site.id);
  assert.equal(d.mapTravel.bank,(8-plan.cost)*cell);
  assert.equal(d.storyTravel.outing.kind,kind);
 }
});
