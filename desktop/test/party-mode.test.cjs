'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs');
const {data}=require('../pokemon.cjs');
const {upcoming}=require('../../shared/story-party.cjs');
const J=require('../../shared/johto.cjs'),JW=require('../../shared/johto-world.cjs');
const now=Date.parse('2026-12-28T03:00:00Z'),options={random:()=>.43};
const clock=g=>Math.max(now,g.nextTick,g.data.switchUntil||0);
const change=(g,m)=>g.requestAction('party-mode',m,clock(g));
const recommended=g=>g.recommendedParty().recommended.map(s=>s.uid);
const reload=g=>new g.constructor(JSON.parse(JSON.stringify(g.data)),clock(g),options);
function pages(g){
  for(let i=0;g.presentation();i++){
    assert.ok(i<32);
    const s=g.presentation(),at=Math.max(clock(g),s.at+(s.duration||0)+1);
    if(s.mode==='dialogue')assert.ok(g.advanceScene(s.id+':'+s.index,at));
    else assert.ok(g.sceneTick(at));
  }
}
function roster(g){
  for(const id of [10,13,16,19,21,6,9,65,94,143,149])g.addPokemon(id,id<22&&id!==6&&id!==9?5:60,'fixture',now);
  const d=g.data;
  d.slots=[25,10,13,16,19,21];d.activeId=25;
  d.slotLocks[0]=true;d.storyTravel.enabled=false;
}
function fixture(Type){
  const g=existing(Type,now,options);
  g.data.kantoWorld.location='pewter';roster(g);
  return g;
}
for(const [name,Type] of Object.entries({PC,Android})){
  test(name+' explicitly switches between recommendation and missing evolutions, preserving both kinds of locks',()=>{
    let g=fixture(Type);
    delete g.data.partyMode;g.data.slots[2]=null;g.data.slotLocks[2]=true;
    g=reload(g);
    const expected=recommended(g),before=g.data.slots.slice();
    assert.equal(g.panelState(now).partyMode,'dex');
    assert.equal(change(g,'anything'),false);
    assert.notDeepEqual(expected,before);
    assert.ok(change(g,'clear'));assert.deepEqual(g.data.slots,expected);
    assert.ok(g.data.slots.includes(g.data.activeId));
    assert.equal(g.data.slots[0],25);assert.equal(g.data.slots[2],null);
    g=reload(g);assert.equal(g.panelState(now).partyMode,'clear');
    assert.deepEqual(g.data.slots,expected);
    g.addPokemon(23,5,'gift',now);
    g.controlTick(clock(g));assert.deepEqual(g.data.slots,expected);
    assert.ok(change(g,'dex'));
    assert.deepEqual(g.data.slots,[25,10,null,13,16,19]);
    assert.equal(reload(g).data.partyMode,'dex');
  });
  test(name+' tracks the next story target without spending work, taking a turn or changing the recommendation on inspection',()=>{
    const g=fixture(Type),d=g.data;
    assert.ok(change(g,'clear'));
    const target=upcoming(g).id,work=d.workTokens;
    assert.equal(target,0);
    assert.equal(g.rotateCollectionParty(now),false);
    d.badges=['brock'];d.kantoWorld.location='cerulean';
    assert.notEqual(upcoming(g).id,target);
    const next=recommended(g);
    g.rotateCollectionParty(now);
    assert.deepEqual(d.slots,next);assert.equal(d.workTokens,work);assert.equal(d.battle,null);
    assert.equal(g.rotateCollectionParty(now),false);
    assert.equal(change(g,'dex'),true);
    assert.equal(g.recommendedChallengeParty(1),null);
  });
  test(name+' keeps a wild battle intact and applies the last choice on the next safe tick after reloading',()=>{
    let g=fixture(Type);
    const slots=g.data.slots.slice(),expected=recommended(g);
    g.newWild(now);
    const battle=structuredClone(g.data.battle);
    for(const mode of ['clear','dex','clear'])assert.ok(change(g,mode));
    assert.deepEqual(g.data.battle,battle);assert.deepEqual(g.data.slots,slots);
    assert.match(g.panelState(now).modeWait,/배틀/);
    g=reload(g);assert.equal(g.data.partyModePending,true);
    g.data.battle.foe.hp=0;g.defeatOpponent(clock(g));
    for(let i=0;i<8&&g.data.partyModePending;i++)g.controlTick(clock(g)+5000);
    assert.deepEqual(g.data.slots,expected);assert.equal(g.panelState(clock(g)).modeWait,'');
  });
  test(name+' starts the first challenge with the clear team and retains only the preference on rollover',()=>{
    const g=fixture(Type),d=g.data,expected=recommended(g);
    assert.ok(change(g,'clear'));
    assert.ok(g.challenge(0,clock(g)));pages(g);
    assert.deepEqual(d.slots,expected);assert.ok(!d.battle.previousTrainingParty);
    assert.ok(g.abandon(clock(g)));pages(g);
    const jan=Date.parse('2027-01-02T01:00:00Z');
    for(const reset of [new Type(d,jan,options),g]){
      if(reset===g)reset.resetSeason(jan);
      assert.equal(reset.data.partyMode,'clear');assert.ok(!reset.data.clearPartyTarget);
      assert.deepEqual(reset.data.slots,[25,null,null,null,null,null]);
      assert.ok(reset.data.slotLocks.every(l=>!l));
    }
  });
  for(const id of [8,'j-league'])test(name+' defers mode changes through the whole league '+id,()=>{
    let g=existing(Type,now,options);
    const d=g.data;
    d.badges=data.bosses.slice(0,8).map(b=>b.id);
    if(id==='j-league'){
      d.champion=true;assert.ok(g.unlockJohto(now,[25]));
      for(const key of J.nodes.get(id).requires)d.johto.cleared[key]=now;
      d.johtoWorld.location=JW.locationFor(id);
    }else d.kantoWorld.location='indigo';
    roster(g);assert.ok(change(g,'clear'));
    assert.ok(g.challenge(id,clock(g)));pages(g);
    const team=d.slots.slice();
    assert.ok(change(g,'dex'));assert.match(g.panelState(clock(g)).modeWait,/리그/);
    g=reload(g);
    for(let stage=0;stage<5;stage++){
      assert.deepEqual(g.data.slots,team);
      assert.equal(g.data.partyModePending,true);
      const b=g.data.battle;
      b.foeIndex=g.battleBoss().team.length-1;b.foe.hp=0;
      g.defeatOpponent(clock(g));pages(g);
    }
    assert.equal(g.data.battle,null);
    g.controlTick(clock(g)+5000);
    assert.equal(g.data.partyModePending,undefined);
    assert.notDeepEqual(g.data.slots,team);
    assert.equal(g.data.slots[0],25);
  });
}
