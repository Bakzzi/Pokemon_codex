'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs');
const K=require('../../shared/kanto-journey.cjs'),W=require('../../shared/kanto-map.json');
const now=Date.parse('2026-12-21T00:00:00Z'),opts={random:()=>.61};
const clock=g=>Math.max(now,g.nextTick,g.data.switchUntil||0)+5000;
const company=K.cases.find(c=>c.id==='trainers-silph').entries,opponent=company.at(-1);
function place(d,id){Object.assign(d.kantoWorld,{location:id,position:{...W.points[id]},walk:null,blocked:null,journey:null});}
function companySave(Type,count=0){
 const g=existing(Type,now,opts),d=g.data;
 place(d,'saffron');d.badges=['brock','misty','surge','erika'];
 d.mobileStory.silph.wins=[now,0,0];delete d.kantoStory.cleared[opponent];delete d.kantoStory.cleared['k-card-key'];
 d.storyTravel.enabled=false;d.challengeDefeats={[opponent]:count};
 const team=[25,...[10,13,16,19,21].map(id=>g.addPokemon(id,5,'fixture',now))];
 for(const id of [6,9,65,149,143,150])g.addPokemon(id,70,'fixture',now);
 d.slots=team;d.activeId=25;d.slotLocks=team.map(()=>false);
 return g;
}
function pages(g){
 for(let i=0;g.presentation();i++){
  assert.ok(i<30);
  const s=g.presentation(),at=Math.max(clock(g),s.at+(s.duration||0)+5000);
  assert.ok(g.automaticStoryTick(at)||g.sceneTick(at));
 }
}
function lose(g){
 pages(g);g.endChallenge(false,clock(g));g.endChallenge(false,clock(g));pages(g);
 assert.equal(g.data.battle,null);
}
function finishWild(g){
 const b=g.data.battle={kind:'wild',location:g.data.kantoWorld.location};
 g.onWildEnd(b,clock(g));g.onWildEnd(b,clock(g));g.data.battle=null;
}
for(const [label,Type] of Object.entries({PC,Android})){
 for(const count of [1,10,11,100,1000])test(label+' retries the same opponent after exactly '+count+' wild results across saves',()=>{
  let g=companySave(Type,count-1);
  const original=[...g.data.slots];assert.equal(company.length,28);
  assert.ok(g.challenge(opponent,clock(g)));lose(g);
  assert.equal(g.challengeLossCount(opponent),count);
  assert.deepEqual(g.data.slots,original);
  for(const b of [{kind:'trainer'},{kind:'wild',storyId:'road-snorlax'}]){
   g.data.battle=b;g.onWildEnd(b,clock(g));g.data.battle=null;
  }
  for(let n=0;n<count;n++){
   if(n===Math.floor(count/2))g=new Type(g.data,clock(g),opts);
   assert.equal(g.automaticStoryTick(clock(g)),false);
   assert.equal(g.data.storyRetries[opponent],count-n);
   finishWild(g);
  }
  g=new Type(g.data,clock(g),opts);
  assert.equal(g.storyWorkPending(),true);
  assert.ok(g.automaticStoryTick(clock(g)));assert.equal(g.data.battle.storyId,opponent);
  assert.equal(!!g.data.battle.previousTrainingParty,count>=10);
  pages(g);
  const b=g.data.battle;b.foeIndex=g.battleBoss().team.length-1;b.foe.hp=0;g.defeatOpponent(clock(g));
  assert.equal(g.challengeLossCount(opponent),count);
  pages(g);
  assert.equal(g.challengeLossCount(opponent),0);assert.equal(g.data.storyRetries?.[opponent],undefined);
  assert.deepEqual(g.data.slots,original);assert.ok(g.canChallenge('k-card-key'));
 });
 test(label+' old party lock becomes a finite wait and an explicit rematch bypasses it',()=>{
  const source=companySave(Type,11).data;source.storyLosses={[opponent]:'25:25:5'};
  const g=new Type(source,now,opts);
  assert.equal(g.data.storyLosses,undefined);assert.equal(g.data.storyRetries[opponent],11);
  assert.ok(g.challenge(opponent,clock(g)));lose(g);
  assert.equal(g.data.storyRetries[opponent],12);
  g.resetSeason(now+32*86400000);
  assert.equal(g.challengeLossCount(opponent),0);assert.equal(g.data.storyRetries,undefined);
 });
 test(label+' keeps an unfinished building in order and does not award credit for starting a wild battle',()=>{
  const g=companySave(Type),d=g.data;delete d.kantoStory.cleared[company[0]];
  assert.ok(g.challenge(company[0],clock(g)));lose(g);
  assert.equal(g.automaticStoryTick(clock(g)),false);
  g.newWild(clock(g));assert.equal(d.storyRetries[company[0]],1);
  g.defeatOpponent(clock(g));assert.equal(d.storyRetries[company[0]],0);
  assert.ok(g.automaticStoryTick(clock(g)));assert.equal(d.battle.storyId,company[0]);
 });
 test(label+' a dry ship uses the adjacent shore without changing route or story credits',()=>{
  const g=existing(Type,now,opts),d=g.data;
  d.badges=['brock','misty'];d.storyTravel.enabled=false;place(d,'ss-anne');
  d.mobileStory.safari.completedAt=0;d.kantoStory.items={};
  delete d.kantoStory.cleared['k-fishing-rod'];delete d.kantoStory.cleared['k-captain'];
  const id='rival-surge';g.rivalProgress(id).state='retry';
  assert.ok(g.challenge(id,clock(g)));lose(g);
  assert.equal(g.wildOptions().habitat.length,0);
  const movement=structuredClone(d.mapTravel);
  d.workTokens=250;assert.ok(g.tick(clock(g)));assert.equal(d.battle.location,'vermilion');
  assert.equal(g.snapshot(clock(g)).location.id,'vermilion');
  g.defeatOpponent(clock(g));assert.equal(g.snapshot(clock(g)).location.id,'ss-anne');
  assert.deepEqual(d.mapTravel,movement);assert.ok(g.automaticStoryTick(clock(g)));
  assert.equal(d.battle.storyId,id);
 });
}
