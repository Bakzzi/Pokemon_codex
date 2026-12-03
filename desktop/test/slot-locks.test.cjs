'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs');
const {combatant}=require('../battle.cjs');
const {xpAt}=require('../pokemon.cjs');
const Progression=require('../../mobile/web/progression.js');

const boundary=Date.parse('2026-12-31T15:00:00Z'),now=boundary-3000;
const unlocked=Array(6).fill(false),initial=[25,null,null,null,null,null];
function fixture(Type){
  const g=existing(Type,now,{random:()=>0});
  g.data.mobileStory.scene=null;g.data.mobileStory.onboarding='done';g.data.storyTravel.enabled=false;
  return g;
}
const set=(g,slot,locked=true)=>g.requestAction('slot-lock',{slot,locked},now);
function prepareCapture(g,id,level){
  assert.notEqual(g.newWild(now),false);
  const foe=g.data.battle.foe=combatant(id,level,[150]);foe.hp=1;
  return Math.max(now,g.data.switchUntil);
}

for(const [platform,Type] of [['PC',PC],['Android',Android]]){
  test(platform+' persists occupied and empty slot locks; placements and the ordinary lead switch respect their distinct roles',()=>{
    let g=fixture(Type);
    const other=g.addPokemon(16,20,'gift',now),reserve=g.addPokemon(19,6,'fixture',now);
    assert.equal(set(g,6),false);assert.equal(set(g,0,1),false);
    assert.ok(set(g,0));assert.ok(set(g,2));
    g=new Type(g.data,now,{random:()=>0});
    assert.deepEqual(g.snapshot(now).slots.map(slot=>slot.locked),[true,false,true,false,false,false]);
    assert.equal(g.requestAction('slot',{slot:0,id:reserve},now),false);
    assert.equal(g.setSlot(1,25,now),false);
    assert.equal(g.setSlot(0,null,now),false);
    assert.equal(g.setSlot(2,other,now),false);
    assert.ok(g.select(other,now));
    assert.deepEqual(g.data.slots,[25,other,null,null,null,null]);
    assert.ok(set(g,2,false));
    assert.ok(g.setSlot(2,reserve,g.data.switchUntil));
    const evolving=g.data.owned[other];evolving.level=21;evolving.xp=xpAt(16,21);
    assert.ok(set(g,1));assert.ok(g.evolve(other,17,g.data.switchUntil));
    assert.equal(g.data.slots[1],other);assert.equal(g.data.owned[other].id,17);
  });

  test(platform+' skips locked vacant slots and locked rotation targets, even when a placement was already queued',()=>{
    const g=fixture(Type);
    assert.ok(set(g,0));assert.ok(set(g,1));
    const reserve=g.addPokemon(10,5,'fixture',now),onTeam=g.addPokemon(16,7,'gift',now);
    assert.deepEqual(g.data.slots,[25,null,onTeam,null,null,null]);
    assert.equal(g.rotateCollectionParty(now),false);
    const start=prepareCapture(g,132,15);
    assert.ok(g.requestAction('slot',{slot:3,id:reserve},now));
    assert.ok(set(g,3));assert.equal(g.data.pendingActions.length,0);
    assert.ok(g.capture(start));assert.ok(g.tick(g.data.pendingBattle.at));
    assert.deepEqual(g.data.slots,[25,null,onTeam,null,132,null]);
    assert.ok(set(g,0,false));
    assert.ok(g.rotateCollectionParty(g.data.switchUntil));
    assert.equal(g.data.slots[0],reserve);
    assert.equal(g.data.slots[4],132);
  });

  test(platform+' honors a lock applied while a higher-level recapture is already playing',()=>{
    const g=fixture(Type),previous=g.addPokemon(19,5,'gift',now);
    const start=prepareCapture(g,19,17);
    assert.ok(g.capture(start));
    assert.equal(g.data.pendingBattle.replacementUid,previous);
    assert.ok(set(g,1));assert.ok(g.tick(g.data.pendingBattle.at));
    assert.equal(g.data.slots[1],previous);assert.ok(g.data.owned[previous]);
    assert.equal(g.data.owned[g.data.slots[2]].level,17);
  });

  test(platform+' preserves locked slots during a temporary recommended team',()=>{
    const g=fixture(Type);
    for(const id of [7,8,9,16,19,21,23])g.addPokemon(id,40,'fixture',now);
    assert.ok(set(g,0));assert.ok(set(g,2));
    g.data.challengeDefeats={0:10};
    const b=g.data.battle={kind:'trainer',bossIndex:0,foeIndex:0};
    g.useChallengeAssist(b,now);
    assert.ok(b.previousTrainingParty);
    assert.equal(g.data.slots[0],25);assert.equal(g.data.slots[2],null);assert.equal(Object.keys(b.party).length,5);
    assert.equal(set(g,2,false),false);
    g.restoreWild(now);
    assert.deepEqual(g.data.slots,initial);assert.equal(g.data.slotLocks[2],true);
  });

  test(platform+' clears all slot locks at the KST month boundary in both an idle app and a reopened save',()=>{
    const g=fixture(Type);
    g.addPokemon(16,17,'gift',now);assert.ok(set(g,0));assert.ok(set(g,5));
    const saved=structuredClone(g.data);
    assert.equal(g.controlTick(boundary-1),false);
    assert.equal(g.data.slotLocks[5],true);
    if(platform==='Android'){
      const progression=new Progression(g);progression.resume(boundary-1);
      assert.ok(progression.live(boundary,{usageMillis:0,usageActive:true}));
    }else assert.ok(g.tick(boundary));
    for(const next of [g,new Type(saved,boundary)]){
      assert.equal(next.data.season.key,'2027-01');
      assert.deepEqual(next.data.slots,initial);assert.deepEqual(next.data.slotLocks,unlocked);
      assert.ok(next.data.caught[16]);
      assert.equal(next.data.slots[1],null);
      next.addPokemon(19,5,'gift',boundary);
      assert.equal(next.data.slots[1],19);
    }
  });

  test(platform+' settles the rolled ball across midnight before clearing locks and preserves the dex entry',()=>{
    const g=fixture(Type);assert.ok(set(g,0));assert.ok(set(g,1));
    assert.ok(g.capture(prepareCapture(g,19,10)));
    const at=g.data.pendingBattle.at;assert.ok(at>boundary);
    const saved=structuredClone(g.data);
    assert.equal(g.controlTick(boundary),false);
    assert.equal(g.data.slotLocks[1],true);
    assert.ok(g.controlTick(at));assert.equal(g.data.season.key,'2026-12');
    assert.equal(g.data.slots[2],19);
    assert.ok(g.controlTick(at+1));
    for(const next of [g,new Type(saved,at+1)]){
      assert.ok(next.data.caught[19]);
      assert.equal(next.data.season.key,'2027-01');
      assert.deepEqual(next.data.slots,initial);assert.deepEqual(next.data.slotLocks,unlocked);
    }
  });
}
