'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Game}=require('../game.cjs'),{Adventure:Desktop}=require('../adventure.cjs'),{Adventure:Mobile}=require('../../mobile/adventure.cjs');
const battle=require('../battle.cjs');
const now=Date.parse('2026-10-19T02:00:00Z');
function fixture(Type=Game,{hp=.5,foe=144,foeMoves=[33],heroMoves=[55]}={}){
  const saved=new Game({},now,{random:()=>.73}).data,g=new Type(saved,now,{random:()=>.73});
  if(g.data.mobileStory){g.data.mobileStory.scene=null;g.data.mobileStory.onboarding='done';}
  const uid=g.addPokemon(9,50,'fixture',now);g.data.slots=[uid,null,null,null,null,null];g.data.activeId=uid;g.data.owned[uid].moves=heroMoves;
  const b=g.data.battle={kind:'wild',party:{[uid]:g.memberCombatant(g.data.owned[uid])},foe:battle.combatant(foe,50,foeMoves),turn:0,captureAttempts:0};
  b.foe.hp=Math.max(1,Math.floor(b.foe.maxHp*hp));g.data.workTokens=50000;
  // Seed the native battle independently, then force failed balls without
  // controlling the simulator's damage/accuracy/status RNG.
  battle.engine(g,b);g.random=()=>.999999;return {g,b,uid};
}
function advance(g){const at=Math.max(now,g.nextTick,g.data.switchUntil);assert.ok(g.tick(at));return at;}
for(const [platform,Type]of [['PC',Desktop],['Android',Mobile]])test(platform+' spends one player action per ball and lets a faster opponent retaliate after each failed throw',()=>{
  const {g,b,uid}=fixture(Type),sim=battle.engine(g,b),hero=sim.p1.active[0],foe=sim.p2.active[0];
  assert.ok(foe.getStat('spe')>hero.getStat('spe'));const hp=hero.hp,pp=hero.moveSlots[0].pp,foePp=foe.moveSlots[0].pp;
  advance(g);assert.equal(g.data.animation.kind,'capture');assert.equal(b.captureAttempts,1);assert.equal(b.party[uid].hp,hp);
  assert.equal(b.foe.pp[33],foePp);assert.equal(b.party[uid].pp[55],pp);
  assert.equal(g.tick(g.data.switchUntil-1),false);advance(g);
  assert.equal(g.data.animation.actor,'foe');assert.equal(b.captureAttempts,1);assert.ok(b.party[uid].hp<hp);assert.equal(b.foe.pp[33],foePp-1);
  for(let i=0;b.captureAttempts<2;i++){assert.ok(i<4);advance(g);}
  assert.equal(b.foe.pp[33],foePp-1);assert.equal(b.party[uid].pp[55],pp);
});
test('a failed ball survives reload with the opponent action still queued and no extra ball',()=>{
  let {g,b,uid}=fixture();advance(g);const c=structuredClone(g.data.captureAnimation),hp=b.party[uid].hp,pp=b.foe.pp[33];
  g=new Game(g.data,c.at+100,{random:()=>.999999});b=g.data.battle;
  assert.equal(g.tick(g.data.switchUntil-1),false);assert.deepEqual(g.data.captureAnimation,c);advance(g);
  assert.equal(b.captureAttempts,1);assert.ok(b.party[uid].hp<hp);assert.equal(b.foe.pp[33],pp-1);
});
test('a successful native ball ends the battle only after playback, before retaliation or HP recovery',()=>{
  const {g,b,uid}=fixture();g.random=()=>0;b.party[uid].hp=50;battle.invalidate(b);const pp=b.foe.pp[33];
  advance(g);assert.equal(g.data.captureAnimation.caught,true);assert.equal(b.foe.pp[33],pp);assert.equal(b.party[uid].hp,50);assert.ok(!g.data.caught[144]);
  assert.equal(g.tick(g.data.switchUntil-1),false);advance(g);
  assert.ok(g.data.caught[144]);assert.equal(g.data.battle,null);assert.equal(b.foe.pp[33],pp);
});
test('poison can knock out a target after a failed ball; capture does not clamp HP or cancel residuals',()=>{
  const {g,b}=fixture(Game,{hp:.01,foe:144,foeMoves:[150]});b.foe.status='poison';battle.invalidate(b);
  advance(g);assert.equal(b.captureAttempts,1);assert.equal(g.data.animation.kind,'capture');assert.ok(b.foe.hp>0);
  for(let i=0;g.data.battle;i++){assert.ok(i<8);advance(g);}
  assert.equal(b.foe.hp,0);assert.ok(!g.data.caught[144]);assert.equal(b.captureAttempts,1);
});
test('mandatory faint replacement is free and preserves capture focus and quota for the next partner',()=>{
  const {g,b,uid}=fixture(Game,{foeMoves:[98]}),reserve=g.addPokemon(143,50,'fixture',now);g.data.slots[1]=reserve;b.party[reserve]=g.memberCombatant(g.data.owned[reserve]);
  b.party[uid].hp=1;battle.invalidate(b);advance(g);assert.equal(b.captureAttempts,1);advance(g);assert.equal(b.party[uid].hp,0);
  for(let i=0;g.data.activeId===uid;i++){assert.ok(i<8);advance(g);}
  assert.equal(g.data.activeId,reserve);assert.equal(b.captureAttempts,1);assert.ok(b.captureStarted);
  for(let i=0;b.captureAttempts<2;i++){assert.ok(i<8);advance(g);}
  assert.equal(b.captureAttempts,2);assert.equal(b.party[reserve].hp,b.party[reserve].maxHp);
});
test('healing over half HP after the first ball keeps using the same quota',()=>{
  const {g,b}=fixture(Game,{foe:150,foeMoves:[105],hp:.45});advance(g);advance(g);
  assert.ok(b.foe.hp>b.foe.maxHp*.5);assert.equal(b.captureAttempts,1);assert.ok(g.captureOpportunity());
  for(let i=0;b.captureAttempts<2;i++){assert.ok(i<4);advance(g);}assert.equal(b.captureAttempts,2);
});
test('caught wild Pokemon are attacked unless another capture has been reserved',()=>{
  for(const reserved of [false,true]){
    const {g,b}=fixture(Game,{foe:19,foeMoves:[150]});g.data.caught[19]=g.data.caught[20]=now;if(reserved)assert.ok(g.reserveCapture(19,1,now));
    advance(g);assert.equal(g.data.animation.kind,reserved?'capture':'attack');assert.equal(b.captureAttempts,reserved?1:0);
  }
});
for(const [platform,Type] of [['PC',Desktop],['Android',Mobile]]){
  test(platform+' catches only enough Eevee to fill the missing final forms and preserves the existing partner',()=>{
    const {g,b}=fixture(Type,{foe:133});
    const existing=g.addPokemon(133,5,'fixture',now);
    g.data.caught[134]=now;
    assert.equal(g.evolutionCaptureNeeded(133),true);
    assert.equal(g.panelState(now).collection.find(p=>p.id===133).evolutionCapture,true);
    assert.equal(g.data.captureReservations[133],undefined);
    g.random=()=>0;
    advance(g);
    assert.ok(g.data.captureAnimation.caught);
    assert.equal(g.data.pendingBattle.evolutionCapture,true);
    assert.equal(g.data.pendingBattle.replacementUid,undefined);
    const saved=new Type(g.data,now+100,{random:()=>0});
    assert.equal(saved.tick(saved.data.switchUntil-1),false);
    assert.equal(Object.values(saved.data.owned).filter(p=>p.id===133).length,1);
    const settledAt=advance(saved);
    const eevee=Object.values(saved.data.owned).filter(p=>p.id===133);
    assert.deepEqual(eevee.map(p=>p.level),[5,b.foe.level]);
    assert.equal(eevee[0].uid,existing);
    assert.equal(saved.panelState(settledAt).collection.find(p=>p.id===133).evolutionCapture,false);
    assert.ok(!saved.data.journal.some(e=>e.kind==='release'));
    saved.data.inventory[83]=1;
    assert.ok(saved.evolve(existing,135,Math.max(settledAt,saved.data.switchUntil)));
    assert.ok(saved.data.caught[135]);
    assert.equal(saved.evolutionCaptureNeeded(133),false);
  });
  test(platform+' replaces exactly one lower-level owned partner only after a successful ball survives reload',()=>{
    const {g,b,uid}=fixture(Type,{foe:19}),weak=g.addPokemon(19,12,'fixture',now);
    const stronger=g.addPokemon(19,24,'fixture',now),registered=g.data.caught[19];
    g.data.slots[2]=weak;g.data.slots[3]=stronger;
    g.data.activeId=weak;b.party[weak]=g.memberCombatant(g.data.owned[weak]);battle.invalidate(b);
    g.random=()=>0;
    advance(g);
    assert.ok(g.data.captureAnimation.caught);
    assert.equal(g.data.pendingBattle.replacementUid,weak);
    assert.equal(g.data.slots[2],weak);
    assert.ok(g.data.owned[weak]);
    const saved=new Type(g.data,now+100,{random:()=>.999999});
    assert.ok(saved.data.owned[weak]);
    assert.equal(saved.tick(saved.data.switchUntil-1),false);
    const settledAt=advance(saved),next=saved.data.slots[2];
    assert.notEqual(next,weak);assert.equal(saved.data.owned[weak],undefined);
    assert.equal(saved.data.activeId,next);assert.equal(saved.data.owned[next].level,50);
    assert.equal(saved.data.slots[0],uid);assert.equal(saved.data.slots[3],stronger);
    assert.equal(saved.data.caught[19],registered);
    assert.deepEqual(Object.values(saved.data.owned).filter(p=>p.id===19).map(p=>p.level).sort((a,b)=>a-b),[24,50]);
    assert.equal(saved.data.journal.filter(entry=>entry.kind==='release').length,1);
    assert.ok(saved.panelState(settledAt).summary.highlights.some(entry=>entry.kind==='release'));
    const repeat=new Type(saved.data,settledAt+1,{random:()=>.999999});
    assert.equal(repeat.data.slots[2],next);assert.ok(!repeat.data.owned[weak]);
    assert.equal(repeat.data.journal.filter(entry=>entry.kind==='release').length,1);
  });
}
test('higher-level recapture uses the wild threshold, and failed or equal-level encounters cannot retire a partner',()=>{
  for(const [level,hp,launches] of [[12,.5,true],[12,.7,false],[50,.5,false],[52,.5,false]]){
    const {g,b}=fixture(Game,{foe:19,hp}),old=g.addPokemon(19,level,'fixture',now);
    g.data.slots[1]=old;
    assert.equal(g.capture(now),false);
    assert.equal(b.captureAttempts,launches?1:0);
    assert.equal(g.data.slots[1],old);assert.ok(g.data.owned[old]);
    assert.equal(g.data.pendingBattle,null);
  }
});
test('protected individuals and scripted or explicitly reserved catches are never auto-released',()=>{
  for(const protect of ['shiny','boarded','device','queued-daycare','queued-device','queued-evolution','story','reservation','missing']){
    const {g,b}=fixture(Game,{foe:19}),old=g.addPokemon(19,12,'fixture',now);
    if(protect==='shiny')g.data.owned[old].shiny=true;
    if(protect==='boarded')g.data.daycare={parents:[old,25]};
    if(protect==='device')g.data.trainingDevice.learnerUid=old;
    if(protect==='queued-daycare')g.data.pendingActions.push({kind:'daycare-start',parents:[old,25]});
    if(protect==='queued-device')g.data.pendingActions.push({kind:'device-learner',uid:old});
    if(protect==='queued-evolution')g.data.pendingActions.push({kind:'evolve',uid:old});
    if(protect==='story')b.storyId='scripted';
    if(protect==='reservation')assert.ok(g.reserveCapture(19,1,now));
    if(protect==='missing'){delete g.data.owned[old];g.data.caught[20]=now;}
    g.random=()=>0;
    assert.equal(g.capture(now),protect==='reservation',protect);
    if(protect==='reservation'){
      assert.equal(g.data.pendingBattle.replacementUid,undefined);
      advance(g);assert.ok(!g.data.captureReservations[19]);
      assert.equal(Object.values(g.data.owned).filter(p=>p.id===19).length,2);
    }
    if(protect!=='missing')assert.ok(g.data.owned[old]);
    assert.ok(!g.data.journal.some(e=>e.kind==='release'));
  }
});
test('a recapture upgrade above half HP uses capture preparation and then keeps its queued slot assignment',()=>{
  const {g,b,uid}=fixture(Game,{hp:1,foe:74,foeMoves:[150],heroMoves:[56,33]});
  const old=g.addPokemon(74,12,'fixture',now);g.random=()=>0;
  assert.ok(g.requestAction('slot',{slot:1,id:old},now));
  advance(g);assert.equal(b.party[uid].pp[33],34);assert.equal(b.party[uid].pp[56],5);
  for(let i=0;!g.data.captureAnimation?.caught;i++){assert.ok(i<80);advance(g);}
  advance(g);
  const newest=Object.values(g.data.owned).find(p=>p.id===74);
  assert.equal(newest.level,50);assert.equal(g.data.owned[old],undefined);
  assert.equal(g.data.pendingActions.find(a=>a.kind==='slot').uid,newest.uid);
  advance(g);assert.equal(g.data.slots[1],newest.uid);
});
test('a queued care assignment made after a successful throw preserves that partner and the new catch',()=>{
  const {g}=fixture(Game,{foe:19}),old=g.addPokemon(19,12,'fixture',now);
  g.data.trainingDevice.obtainedAt=now;g.random=()=>0;
  assert.ok(g.capture(now));
  assert.ok(g.requestAction('device-learner',old,now));
  advance(g);
  assert.ok(g.data.owned[old]);
  assert.equal(Object.values(g.data.owned).filter(p=>p.id===19).length,2);
  assert.ok(!g.data.journal.some(e=>e.kind==='release'));
});
test('an old pending free throw is acknowledged without rolling or consuming a quota',()=>{
  const {g,b}=fixture();g.data.pendingBattle={kind:'capture',at:now};advance(g);
  assert.equal(b.captureAttempts,0);assert.equal(g.data.captureAnimation||null,null);assert.equal(g.data.pendingBattle,null);
  advance(g);assert.equal(b.captureAttempts,1);assert.equal(g.data.workTokens,49750);
});
test('crossing half HP waits until the next player choice instead of adding a free throw after an attack',()=>{
  const {g,b}=fixture(Game,{hp:.65,heroMoves:[69],foeMoves:[150]});
  for(let i=0;b.foe.hp/b.foe.maxHp>.5;i++){assert.ok(i<4);advance(g);}
  assert.equal(b.captureAttempts,0);assert.equal(g.data.pendingBattle,null);const hp=b.foe.hp;
  for(let i=0;b.captureAttempts===0;i++){assert.ok(i<5);advance(g);}
  assert.equal(b.captureAttempts,1);assert.equal(b.foe.hp,hp);assert.equal(battle.engine(g,b).turn,2);
});
for(const [platform,Type] of [['PC',Desktop],['Android',Mobile]]){
  test(platform+' uses a weaker legal attack to reach its first throw without knocking out an unregistered wild target',()=>{
    const {g,b,uid}=fixture(Type,{hp:1,foe:74,foeMoves:[150],heroMoves:[56,33]});
    const sim=battle.engine(g,b);
    assert.ok(battle.dex.moves.get('hydropump').basePower>battle.dex.moves.get('tackle').basePower);
    assert.equal(require('../battle-ai.cjs').capturePlan(sim,['u'+uid]),'move tackle');
    advance(g);assert.equal(b.party[uid].pp[33],34);assert.equal(b.party[uid].pp[56],5);
    for(let i=0;b.captureAttempts===0;i++){assert.ok(i<45);advance(g);}
    assert.ok(b.foe.hp>0&&b.foe.hp<=b.foe.maxHp/2);
  });
}
test('capture preparation may use a useful status and switches only to a deployed eligible partner',()=>{
  const {g,b,uid}=fixture(Game,{hp:1,foe:74,foeMoves:[150],heroMoves:[56,86,79]});
  const reserve=g.addPokemon(96,48,'fixture',now);g.data.owned[reserve].moves=[69];
  g.data.slots[1]=reserve;
  b.party[reserve]=g.memberCombatant(g.data.owned[reserve]);
  battle.invalidate(b);
  const ai=require('../battle-ai.cjs'),sim=battle.engine(g,b),target=sim.p2.active[0];
  assert.equal(ai.capturePlan(sim,['u'+uid]),'move sleeppowder'); // Ground type blocks Thunder Wave.
  target.setStatus('slp');
  assert.equal(ai.capturePlan(sim,['u'+uid]),null);
  assert.equal(ai.capturePlan(sim,['u'+uid,'u'+reserve]),'switch 2');
  advance(g);
  assert.equal(g.data.activeId,reserve);assert.equal(b.captureAttempts,0);
});
test('throwing is the trainer action even when the partner is asleep and has no PP',()=>{
  const {g,b,uid}=fixture();b.party[uid].status='sleep';b.party[uid].pp[55]=0;battle.invalidate(b);
  const hp=b.party[uid].hp;advance(g);assert.equal(b.captureAttempts,1);assert.equal(b.party[uid].hp,hp);
  assert.equal(b.party[uid].pp[55],0);assert.equal(g.data.animation.kind,'capture');
});
test('a committed two-turn technique finishes before the next legal capture choice',()=>{
  const {g,b}=fixture(Game,{hp:1,heroMoves:[76],foeMoves:[150]}),sim=battle.engine(g,b);
  sim.makeChoices('move solarbeam','move splash');
  for(let n=0;!sim.requestState&&!sim.ended;n++){assert.ok(n<8);sim.turnLoop();}
  assert.equal(sim.p1.active[0].getLockedMove(),'solarbeam');sim.p2.active[0].hp=Math.floor(sim.p2.active[0].maxhp*.5);b.foe.hp=sim.p2.active[0].hp;
  for(let n=0;sim.p1.active[0].getLockedMove();n++){assert.ok(n<5);advance(g);assert.equal(b.captureAttempts,0);}
  assert.ok(b.foe.hp>0);for(let n=0;b.captureAttempts===0;n++){assert.ok(n<5);advance(g);}
  assert.equal(b.captureAttempts,1);
});
