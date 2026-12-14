'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs');
const battle=require('../battle.cjs'),{capturePlan}=require('../battle-ai.cjs');
const {xpAt,balance}=require('../pokemon.cjs');
const {grantEvolutionItem}=require('../consumables.cjs');
const now=Date.parse('2026-12-14T00:00:00Z');
const clock=g=>Math.max(now,g.nextTick,g.data.switchUntil||0);
const advance=g=>assert.ok(g.tick(clock(g)));
const reload=(g,Type)=>new Type(g.data,clock(g),{random:()=>.73});
function fixture(Type,johto=false){
  const g=existing(Type,now,{random:()=>.73});
  if(johto){g.data.champion=true;assert.ok(g.unlockJohto(now,[25]));g.data.trainingDevice.obtainedAt=now;}
  g.data.storyTravel.enabled=false;
  return g;
}
function wild(g,id=19,level=4,moves){
  const party=Object.fromEntries(g.data.slots.filter(Boolean).map(uid=>[uid,g.memberCombatant(g.data.owned[uid])]));
  return g.data.battle={kind:'wild',foe:battle.combatant(id,level,moves),party,turn:0,captureAttempts:0,startedAt:now};
}
function deviceBattle(g,id){
  const at=clock(g),uid=g.addPokemon(id,30,'catch',at);
  g.data.owned[uid].xp=xpAt(id,31)-1;
  assert.ok(g.requestAction('device-learner',uid,at));
  if(g.data.trainingDevice.learnerUid!==uid)advance(g);
  assert.equal(g.data.trainingDevice.learnerUid,uid);
  wild(g,19,25);
  return uid;
}
function finishWin(g){
  g.data.battle.foe.hp=0;advance(g);advance(g);assert.equal(g.data.battle,null);
}
for(const [label,Type] of Object.entries({PC,Android})){
  test(label+' device level keeps a reserved water stone evolution and its last shared seasonal tool',()=>{
    let g=fixture(Type,true);
    assert.ok(grantEvolutionItem(g.data,198));
    const first=deviceBattle(g,61);finishWin(g);advance(g);
    assert.equal(g.data.owned[first].id,186);
    assert.ok(grantEvolutionItem(g.data,198));g.data.inventory[84]=1;
    const second=deviceBattle(g,61);
    assert.ok(g.requestAction('evolve',{id:second,to:62},clock(g)));
    finishWin(g);g=reload(g,Type);
    assert.deepEqual(g.data.pendingActions.map(a=>a.to),[62]);advance(g);
    assert.equal(g.data.owned[second].id,62);
    assert.equal(g.data.inventory[84],0);assert.equal(g.data.inventory[198],1);
    const third=deviceBattle(g,79);finishWin(g);advance(g);
    assert.equal(g.data.owned[third].id,199);assert.equal(g.data.inventory[198],0);
    assert.equal(grantEvolutionItem(g.data,198),false);
  });
  test(label+' device proof does not override a competing manual choice even with both branches unregistered',()=>{
    const g=fixture(Type,true),uid=deviceBattle(g,61);
    assert.ok(grantEvolutionItem(g.data,198));
    assert.ok(g.requestAction('evolve',{id:uid,to:62},clock(g)));
    finishWin(g);assert.deepEqual(g.data.pendingActions.map(a=>a.to),[62]);
    assert.equal(g.data.inventory[198],1);assert.equal(g.data.owned[uid].id,61);
    g.data.inventory[84]=1;advance(g);assert.equal(g.data.owned[uid].id,62);
  });
  test(label+' competing automatic reservations recheck limited items after reload and keep explicit evolution possible',()=>{
    let g=fixture(Type,true);
    const a=deviceBattle(g,61);finishWin(g);
    const b=deviceBattle(g,61);finishWin(g);
    assert.equal(g.data.pendingActions.filter(a=>a.deviceAuto).length,2);
    assert.ok(grantEvolutionItem(g.data,198));assert.ok(grantEvolutionItem(g.data,198));
    g=reload(g,Type);advance(g);advance(g);
    assert.equal(g.data.owned[a].id,186);assert.equal(g.data.owned[b].id,61);
    assert.equal(g.data.inventory[198],1);assert.equal(g.data.pendingActions.length,0);
    assert.ok(g.requestAction('evolve',{id:b,to:186},clock(g)));
    assert.equal(g.data.owned[b].id,186);assert.equal(g.data.inventory[198],0);
  });
  test(label+' all available False Swipe users leave a low-level target at one HP for the first ball',()=>{
    for(const id of [83,104,105,123]){
      const g=fixture(Type),uid=g.addPokemon(id,50,'catch',now);
      g.data.activeId=uid;g.data.slots=[uid,null,null,null,null,null];g.data.workTokens=5000;
      const b=wild(g);advance(g);
      assert.equal(b.foe.hp,1);assert.equal(b.party[uid].pp[206],39);
      for(let i=0;i<4&&!b.captureAttempts;i++)advance(g);
      assert.equal(b.captureAttempts,1);
      assert.equal(g.data.captureAnimation.text,'몬스터볼을 던졌다! (1/5)');
    }
  });
  test(label+' an available reserve with False Swipe is selected for a fragile unregistered target',()=>{
    const g=fixture(Type),uid=g.addPokemon(123,50,'catch',now);
    g.gainXp(25,xpAt(25,50)-g.data.owned[25].xp,now);
    g.data.slots[1]=uid;g.data.workTokens=5000;
    const b=wild(g);
    for(let i=0;i<10&&!b.captureAttempts&&b.foe.hp>0;i++)advance(g);
    assert.equal(g.data.activeId,uid);assert.equal(b.party[uid].pp[206],39);
    assert.equal(b.foe.hp,1);assert.equal(b.captureAttempts,1);
  });
  test(label+' predictive damage respects immunities, PP and native residual damage',()=>{
    for(const condition of ['immune','exhausted','poison']){
      const g=fixture(Type),uid=g.addPokemon(123,50,'catch',now);
      g.data.owned[uid].moves=[206];g.data.activeId=uid;g.data.slots=[uid,null,null,null,null,null];g.data.workTokens=5000;
      const b=wild(g,condition==='immune'?92:19,4,[150]);
      if(condition==='exhausted')b.party[uid].pp[206]=0;
      if(condition==='poison')b.foe.status='poison';
      const sim=battle.engine(g,b);
      if(condition!=='poison'){assert.equal(capturePlan(sim,['u'+uid]),null);continue;}
      advance(g);assert.equal(b.foe.hp,1);advance(g);
      assert.equal(b.foe.hp,0);assert.equal(b.captureAttempts,0);
    }
  });
  test(label+' a voluntary switch during wild arrival spends the turn with a slotted or unslotted partner after reload',()=>{
    for(const slotted of [true,false]){
      let g=fixture(Type);
      const uid=g.addPokemon(9,40,'fixture',now);
      if(slotted)g.data.slots[1]=uid;
      g.data.workTokens=2500;
      for(const id of [16,17,18,19,20])g.data.caught[id]=now;
      g.newWild(now);assert.equal(g.data.battle.foe.id,19);
      assert.ok(g.requestAction('select',uid,now+100));advance(g);
      g=reload(g,Type);
      const b=g.data.battle,sim=battle.engine(g,b),before=b.foe.hp;
      assert.equal(sim.p1.active[0].name,'u25');assert.equal(g.canAdvanceFreeBattle(),false);
      advance(g);assert.equal(g.data.workTokens,2500-balance.tokensPerAction);
      assert.equal(sim.p1.active[0].name,'u'+uid);assert.equal(b.foe.hp,before);
      advance(g);assert.equal(g.data.animation.actor,'foe');assert.equal(b.foe.hp,before);
    }
  });
  test(label+' a forced wild replacement and the cancelled old action need no additional activity',()=>{
    let g=fixture(Type);
    const uid=g.addPokemon(9,50,'fixture',now);g.data.slots[1]=uid;
    const b=wild(g,19,15,[98]);b.party[25].hp=1;g.data.workTokens=balance.tokensPerAction;
    advance(g);assert.equal(b.party[25].hp,0);assert.equal(g.data.workTokens,0);
    advance(g);advance(g);assert.equal(b.pendingSwitch,uid);
    g=reload(g,Type);assert.equal(g.canAdvanceFreeBattle(),true);
    advance(g);assert.equal(g.data.battle.pendingSwitch,undefined);
    for(let i=0;i<4&&g.canAdvanceFreeBattle();i++)advance(g);
    assert.equal(g.canAdvanceFreeBattle(),false);
    assert.equal(g.tick(clock(g)),false);assert.equal(g.data.workTokens,0);
    assert.equal(g.data.activeId,uid);assert.equal(g.data.battle.foe.pp[98],29);
    assert.equal(battle.engine(g,g.data.battle).turn,2);
  });
  test(label+' only achievable Tyrogue branches are shown in both directions',()=>{
    const g=fixture(Type,true),uid=g.addPokemon(236,10,'gift',now);
    g.gainXp(uid,xpAt(236,20)-g.data.owned[uid].xp,now);
    const state=g.panelState(now);
    assert.deepEqual(state.roster.find(p=>p.uid===uid).evolutions.map(e=>e.to),[237]);
    assert.deepEqual(state.collection.filter(c=>c.acquisition.routes.some(r=>r.kind==='evolution'&&r.from===236)).map(c=>c.id),[237]);
    assert.ok(g.autoLevelEvolution(now));assert.equal(g.data.owned[uid].id,237);
  });
}
