'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs');
const W=require('../../shared/kanto-map.json'),{xpAt}=require('../pokemon.cjs');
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
for(const [platform,Type] of [['PC',PC],['Android',Android]]){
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
