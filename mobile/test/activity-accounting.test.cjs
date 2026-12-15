'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Adventure}=require('../adventure.cjs'),{Game}=require('../../desktop/game.cjs');
const {combatant}=require('../../desktop/battle.cjs'),nursery=require('../../desktop/daycare.cjs');
const {Adventure:Desktop}=require('../../desktop/adventure.cjs');
const Progression=require('../web/progression.js');
globalThis.MobileCore={Adventure,Game,nursery};require('../web/background.js');
const now=Date.parse('2026-12-14T06:00:00Z');
const totals=(n,active=true,bonus=0)=>({usageActive:active,usageMillis:n*20000,usageBonusActions:bonus});
function ready(Type=Adventure){
  const g=new Type(new Game({},now).data,now,{random:()=>0,storyAuto:false});
  g.requestAction('story-travel',false,now);
  return g;
}
function board(g){
  const d=g.data;d.kantoWorld.location='route-5';
  const first=g.addPokemon(1,10,'fixture',now),second=g.addPokemon(132,10,'fixture',now);
  assert(nursery.start(g,[first,second],now));
}
function safari(g){
  board(g);
  const d=g.data;d.badges=['brock','misty','surge','erika','koga'];d.kantoWorld.location='safari';
  assert(g.automaticStoryTick(now));assert.equal(g.presentation().next,'safari-depart');
  for(let n=1;g.presentation()&&n<=4;n++)assert(g.automaticStoryTick(now+n*4000));
  assert(d.mobileStory.safari.trip);
}
function basicFight(mode){
  const g=ready();board(g);const d=g.data;
  d.kantoWorld.location='route-1';
  assert.notEqual(g.newWild(now),false);
  const foe=d.battle.foe=combatant(19,mode==='ball'?10:2,[150]);
  if(mode==='ball')foe.hp=1;
  else {
    d.caught[19]=now;d.seasonCaught[19]=now;
    d.battle.party[25]=combatant(25,90,[85]);
  }
  const p=new Progression(g);p.resume(now);
  return {g,d,p,start:Math.max(g.nextTick,d.switchUntil)+1};
}
for(const outcome of ['ball','knockout'])for(const method of ['time','hourly','exchange']){
  test(outcome+' result settles after exactly one '+method+' action even on empty balance',()=>{
    const {g,d,p,start}=basicFight(outcome);
    if(method==='exchange')d.mapTravel={cellCost:6000,credit:0,bank:0,bonusActions:1};
    const input=totals(method==='time'?1:0,true,method==='hourly'?1:0);
    const before=d.owned[25].xp;
    assert(p.live(start,input));p.dirty=false;
    assert.equal(d.pendingBattle?.kind,outcome==='ball'?'capture-result':'after-action');
    assert.equal(p.checkpoint().battlePending,true);
    assert.equal(p.live(start+1,input),false);
    assert.equal(d.owned[25].xp,before);
    const loaded=new Adventure(d,start+1,{random:()=>0});
    const r=new Progression(loaded,p.checkpoint());r.resume(start+1);
    for(let i=1;i<=4;i++){r.live(start+i*12000,input);r.dirty=false;}
    assert.equal(loaded.data.battle,null);assert.equal(loaded.data.pendingBattle,null);
    assert.ok(loaded.data.owned[25].xp>before);assert(loaded.data.caught[19]);
    assert.equal(r.usageConsumed,input.usageMillis);assert.equal(r.usageBonusConsumed,input.usageBonusActions);
    assert.equal(loaded.actionWallet().remaining,0);assert.equal(loaded.data.daycare.progress,250);
  });
}
test('background reload with no actions finishes an existing result only while the phone is active',()=>{
  const {g,d,p,start}=basicFight('ball');
  p.live(start,totals(1));p.pause(start);assert.equal(d.pendingBattle.kind,'capture-result');
  const raw=JSON.stringify({format:1,game:g.data,mobile:p.checkpoint()});
  const run=(s,active)=>JSON.parse(MobileBackground.run(s,totals(1,active),start+60000));
  assert.deepEqual(run(raw,false),{used:0});
  const result=run(raw,true);
  assert.equal(result.used,0);assert.equal(result.save.mobile.usageConsumed,20000);
  assert.equal(result.save.game.battle,null);assert.equal(result.save.game.daycare.progress,250);
  assert(result.save.game.caught[19]);
  assert.deepEqual(run(JSON.stringify(result.save),true),{used:0});
});
test('background spends the last phone action on a ball and finishes it within the same batch',()=>{
  const {g,d,p,start}=basicFight('ball');
  // Deterministic draw for this direct engine scenario.
  p.pause(start);
  assert.equal(p.catchUp(totals(1),start,1),1);
  assert.equal(d.battle,null);assert(d.caught[19]);assert.equal(d.daycare.progress,250);
  assert.equal(p.catchUp(totals(1),start+60000),0);
  assert.equal(p.usageConsumed,20000);
});
test('free trainer challenges, including results, never produce nursery progress',()=>{
  const g=ready();board(g);
  g.data.kantoWorld.location='route-22';assert(g.challenge('rival-brock',now));
  const p=new Progression(g);p.resume(now);
  for(let i=1;g.data.battle&&i<=100;i++)p.live(now+i*5000,totals(0));
  assert.equal(g.data.battle,null);
  assert.equal(g.data.daycare.progress,0);assert.equal(p.usageConsumed,0);
});
test('Safari uses only paid actions, including exchanged and hourly credit, without repeated nursery awards',()=>{
  const g=ready();safari(g);
  const d=g.data,p=new Progression(g),at=now+20000;
  p.resume(at);
  assert.equal(p.live(at,totals(0)),false);
  assert.equal(d.mobileStory.safari.trip.steps,0);
  d.mapTravel={cellCost:6000,credit:0,bank:6000};
  assert.ok(g.requestAction('travel-actions',null,at));
  p.live(at+100,totals(0));assert.equal(d.daycare.progress,250);assert.equal(d.mapTravel.bonusActions,9);
  assert.equal(d.mobileStory.safari.trip.steps,10);
  p.pause(at+100);
  assert.equal(p.catchUp(totals(0,false),at+6000),0);
  assert.equal(d.mobileStory.safari.trip.steps,10);
  for(let i=1;i<=79;i++){
    assert.equal(p.catchUp({...totals(0,true,1),usageMillis:Math.floor(1380000*i/79)},at+6000+Math.floor(1380000*i/79)),1);
  }
  assert.equal(d.mobileStory.safari.trip.steps,800);assert.equal(d.daycare.progress,20000);assert.ok(d.egg);
  assert.equal(p.catchUp(totals(69,true,1),at+1610000),0);
  assert.equal(d.egg.progress,0);assert.equal(d.mapTravel.bonusActions,0);
  for(let i=1;i<=70;i++)assert.equal(p.catchUp(totals(69+i,true,1),at+1610000+20000*i),1);
  assert.equal(d.mobileStory.safari.trip,null);assert.ok(d.mobileStory.safari.completedAt);
  assert.equal(p.usageConsumed,139*20000);assert.equal(p.usageBonusConsumed,1);
});
test('PC Safari preserves prior work, consumes fresh activity only and returns the surplus unchanged',()=>{
  const g=ready(Desktop);g.data.workTokens=3000;safari(g);
  const send=(n,t)=>g.observe('work',{type:'event_msg',timestamp:new Date(t).toISOString(),payload:{type:'token_count',info:{total_token_usage:{output_tokens:n,total_tokens:n}}}},{now:t,baseline:n===0});
  send(0,now+20000);send(20000,now+21000);send(20000,now+22000);
  assert.equal(g.data.workTokens,3000);assert.equal(g.data.mobileStory.safari.trip.steps,800);
  assert.equal(g.data.daycare.progress,20000);assert.ok(g.data.egg);
  send(38000,now+23000);
  assert.equal(g.data.workTokens,3500);assert.ok(g.data.mobileStory.safari.completedAt);
});
