'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs');
const W=require('../../shared/kanto-map.json'),{xpAt}=require('../pokemon.cjs');
const {combatant}=require('../battle.cjs');
const now=Date.parse('2026-12-02T05:00:00Z');
const clock=g=>Math.max(now,g.nextTick,g.data.switchUntil||0);
function finishDialogue(g){
 for(let i=0;g.presentation();i++){
  assert.ok(i<20);
  const s=g.presentation();
  if(s.mode==='sendout')g.sceneTick(s.at+s.duration);
  else assert.ok(g.advanceScene(s.id+':'+s.index,clock(g)+3000));
 }
 return clock(g);
}
function catchWild(g,id,level){
 const start=clock(g);
 g.random=()=>0;
 assert.notEqual(g.newWild(start),false);
 const foe=g.data.battle.foe=combatant(id,level);
 foe.hp=1;
 assert.ok(g.capture(start));
 return clock(g);
}
for(const [platform,Type] of [['PC',PC],['Android',Android]]){
 for(const id of [132,133])test(platform+' keeps a newly caught partner in the first vacant slot through the immediate collection rotation ('+id+')',()=>{
  let g=existing(Type,now);
  const lead=g.addPokemon(16,16,'fixture',now),candidate=g.addPokemon(10,5,'fixture',now);
  g.data.slots=[lead,null,25,null,null,null];g.data.activeId=lead;
  const original=id===133?g.addPokemon(id,5,'fixture',now):null;
  const settledAt=catchWild(g,id,21);
  if(original){assert.equal(g.data.pendingBattle.evolutionCapture,true);assert.equal(g.data.pendingBattle.replacementUid,undefined);}
  assert.equal(g.data.slots[1],null);
  assert.ok(g.tick(settledAt));
  const joined=g.data.slots[1];
  assert.equal(g.data.owned[joined].id,id);
  g=new Type(g.data,settledAt,{random:()=>0});
  g.rotateCollectionParty(clock(g));
  assert.equal(g.data.slots[1],joined);
  assert.equal(g.data.slots[2],candidate);
  if(original)assert.ok(g.data.owned[original]);
  // A later evolution can still trigger the normal collection rotation.
  const other=g.addPokemon(13,5,'fixture',now);
  const member=g.data.owned[lead];member.level=20;member.xp=xpAt(16,20);
  assert.ok(g.evolve(lead,17,clock(g)));
  assert.ok(g.rotateCollectionParty(clock(g)));
  assert.equal(g.data.slots[1],other);
 });
 test(platform+' keeps a new wild catch in reserve when all six training slots are occupied',()=>{
  const g=existing(Type,now),slots=[16,19,21,23,27,29].map(id=>g.addPokemon(id,5,'fixture',now));
  g.data.slots=[...slots];g.data.activeId=slots[0];
  const settledAt=catchWild(g,132,20);
  assert.ok(g.tick(settledAt));
  assert.equal(g.data.owned[132].origin,'catch');
  g.rotateCollectionParty(clock(g));
  assert.deepEqual(g.data.slots,slots);
 });
 test(platform+' fills new party slots in acquisition order, then rotates eligible slots by dex number at the next safe boundary',()=>{
  const g=existing(Type,now),d=g.data;
  for(const id of [17,19,10,7,1])g.addPokemon(id,5,'gift',now);
  assert.deepEqual(d.slots,[25,17,19,10,7,1]);
  g.addPokemon(23,5,'gift',now);g.addPokemon(13,5,'gift',now);
  assert.deepEqual(d.slots,[25,17,19,10,7,1]);
  g.newWild(now);assert.equal(g.rotateCollectionParty(clock(g)),false);
  d.battle=null;assert.ok(g.rotateCollectionParty(clock(g)));assert.deepEqual(d.slots,[13,17,19,10,7,1]);
  assert.ok(d.owned[25]);assert.equal(d.activeId,13);
  const rattata=d.owned[19];rattata.level=20;rattata.xp=xpAt(19,20);
  assert.ok(g.evolve(19,20,clock(g)));assert.ok(g.rotateCollectionParty(clock(g)));
  assert.deepEqual(d.slots,[13,17,23,10,7,1]);
  assert.equal(d.owned[19].id,20);assert.ok(d.caught[20]);
 });
 test(platform+' starts gym assistance after ten defeats, restores the original party on victory and preserves a retry across save/reload',()=>{
  let g=existing(Type,now,{random:()=>.5});g.data.kantoWorld.location='pewter';g.data.kantoWorld.position={...W.points.pewter};
  const options=[16,19,21,23,27].map(id=>g.addPokemon(id,5,'fixture',now));
  const counters=[9,8].map(id=>g.addPokemon(id,55,'fixture',now));
  const slots=[25,...options];
  g.data.slots=slots.slice();
  assert.ok(g.challenge(0,clock(g)));finishDialogue(g);assert.ok(g.abandon(clock(g)));finishDialogue(g);
  assert.equal(g.data.challengeDefeats?.[0]||0,0);
  for(let n=1;n<=10;n++){
   assert.ok(g.challenge(0,clock(g)));
   assert.equal(g.data.battle.previousTrainingParty,undefined);
   assert.deepEqual(g.data.slots,slots);
   finishDialogue(g);
   g.endChallenge(false,clock(g));g.endChallenge(false,clock(g));finishDialogue(g);
   assert.equal(g.data.challengeDefeats[0],n);
  }
  for(let n=0;n<10;n++){
   assert.equal(g.automaticStoryTick(clock(g)),false);
   const b=g.data.battle={kind:'wild'};g.onWildEnd(b,clock(g));g.data.battle=null;
  }
  assert.ok(g.automaticStoryTick(clock(g)));
  assert.ok(g.data.battle.previousTrainingParty);
  assert.ok(counters.includes(g.data.activeId));
  assert.ok(counters.every(uid=>g.data.slots.includes(uid)));
  const assist=[...g.data.slots];
  g=new Type(structuredClone(g.data),clock(g));
  assert.deepEqual(g.data.slots,assist);
  assert.deepEqual(g.data.battle.previousTrainingParty.slots,slots);
  finishDialogue(g);g.endChallenge(false,clock(g));finishDialogue(g);
  assert.equal(g.data.challengeDefeats[0],11);
  assert.deepEqual(g.data.slots,slots);
  assert.equal(g.automaticStoryTick(clock(g)),false);
  assert.ok(g.challenge(0,clock(g)));finishDialogue(g);
  const b=g.data.battle;b.foeIndex=g.battleBoss(b).team.length-1;b.foe.hp=0;g.defeatOpponent(clock(g));finishDialogue(g);
  assert.deepEqual(g.data.slots,slots);assert.ok(g.data.badges.includes('brock'));
 });
 test(platform+' tracks each rival encounter separately and restores the team when that rematch ends',()=>{
  const g=existing(Type,now),d=g.data;
  d.badges=['brock','misty'];d.kantoWorld.location='route-24';d.kantoWorld.position={...W.points['route-24']};
  const id='rival-cerulean';
  g.rivalProgress(id).state='retry';
  d.challengeDefeats={'rival-brock':30,[id]:9};
  const stronger=g.addPokemon(9,45,'fixture',now),slots=[...d.slots];
  assert.ok(g.challenge(id,clock(g)));finishDialogue(g);
  assert.equal(d.battle.previousTrainingParty,undefined);
  g.endChallenge(false,clock(g));finishDialogue(g);assert.equal(d.challengeDefeats[id],10);
  assert.ok(g.challenge(id,clock(g)));finishDialogue(g);assert.ok(d.battle.party[stronger]);
  assert.ok(g.abandon(clock(g)));finishDialogue(g);
  assert.equal(d.challengeDefeats[id],10);assert.deepEqual(d.slots,slots);
 });
}
