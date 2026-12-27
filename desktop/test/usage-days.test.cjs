'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs');
const {Adventure:Android}=require('../../mobile/adventure.cjs');
const Progression=require('../../mobile/web/progression.js');
const cutoff=Date.parse('2026-12-31T15:00:00Z');
function count(game,at,output,total,options={}){
  game.observe('local',{type:'event_msg',timestamp:new Date(at).toISOString(),
    payload:{type:'token_count',info:{total_token_usage:{output_tokens:output,total_tokens:total}}}},{now:at,...options});
}
test('PC history stores only accepted deltas by Korea date across a live and cold season boundary',()=>{
  const pc=new PC({},cutoff-10000);
  count(pc,cutoff-9000,25000,50000,{baseline:true});
  assert.deepEqual(pc.usageSnapshot().days,{});
  count(pc,cutoff-2000,25001,51000);
  count(pc,cutoff-3000,25010,51050);
  count(pc,cutoff-1000,25001,51000);
  const cold=new PC(pc.data,cutoff+10);
  pc.resetSeason(cutoff);
  for(const game of [pc,cold]){
    count(game,cutoff+100,25501,55000);
    assert.deepEqual(game.usageSnapshot(cutoff+100),{today:'2027-01-01',platform:'desktop',days:{
      '2026-12-31':{output:1,total:1000},'2027-01-01':{output:500,total:4000}}});
    game.resetProgress(cutoff+150);
    count(game,cutoff+200,25501,55000);
    assert.deepEqual(game.usageSnapshot().days,{});
  }
});
test('mobile movement credits cross dates, dex tiers, saves and a season change without replay',()=>{
  const game=new Android({},cutoff-10000),p=new Progression(game);
  p.observe({touches:500,usageDay:'2026-12-31'},cutoff-500);
  assert.equal(game.data.mapTravel.movementDays['2026-12-31'],0);
  const restored=new Android(game.data,cutoff+20),next=new Progression(restored,p.checkpoint());
  restored.experienceBoost=()=>({count:151});
  for(const touches of [750,750,501,1250])next.observe({touches,usageDay:'2027-01-01'},cutoff+50);
  assert.deepEqual(restored.data.mapTravel.movementDays,{'2026-12-31':0,'2027-01-01':2});
  assert.equal(restored.data.mapTravel.bank,12000);
  next.observe({touches:11250,usageDay:'2027-01-01'},cutoff+100);
  assert.equal(restored.data.mapTravel.movementDays['2027-01-01'],22);
  assert.equal(restored.data.mapTravel.bank,120000);
  assert.equal(restored.data.mapTravel.bonusActions,20);
});
test('a pre-calendar account does not replay old touches or invent old days',()=>{
  const g=new Android({},cutoff);
  g.data.mapTravel={cellCost:6000,touchesObserved:1999,credit:0,bank:11994};
  const p=new Progression(g);
  p.observe({touches:1999},cutoff);
  assert.equal(g.data.mapTravel.movementDays,undefined);
  p.observe({touches:2000},cutoff+500);
  assert.deepEqual(g.data.mapTravel.movementDays,{[Progression.localDay(cutoff+500)]:1});
});
