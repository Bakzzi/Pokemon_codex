'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs');
const {data}=require('../pokemon.cjs'),battle=require('../battle.cjs');
const J=require('../../shared/johto.cjs'),JW=require('../../shared/johto-world.cjs');
const now=Date.parse('2026-12-28T03:00:00Z'),options={random:()=>.43};
const clock=g=>Math.max(now,g.nextTick,g.data.switchUntil||0);
function pages(g){
  for(let i=0;g.presentation();i++){
    assert.ok(i<32);
    const s=g.presentation(),at=Math.max(clock(g),s.at+(s.duration||0)+1);
    if(s.mode==='dialogue')assert.ok(g.advanceScene(s.id+':'+s.index,at));
    else assert.ok(g.sceneTick(at));
  }
}
function enter(Type,id,assist=false){
  const g=existing(Type,now,options),d=g.data;
  d.badges=data.bosses.slice(0,8).map(b=>b.id);
  if(id==='j-league'){
    d.champion=true;assert.ok(g.unlockJohto(now,[25]));
    for(const key of J.nodes.get(id).requires)d.johto.cleared[key]=now;
    d.johtoWorld.location=JW.locationFor(id);
  }else d.kantoWorld.location='indigo';
  d.storyTravel.enabled=false;
  for(const i of [6,9,65,94,143,149])g.addPokemon(i,i===143?100:65,'fixture',now);
  d.slots=[25,6,9,65,94,143];d.activeId=25;
  if(assist)d.challengeDefeats={[id]:10};
  assert.ok(g.challenge(id,clock(g)));pages(g);
  return g;
}
function last(g){
  const b=g.data.battle;
  b.foeIndex=g.battleBoss().team.length-1;b.foe.hp=0;
  g.defeatOpponent(clock(g));
}
const reload=g=>new g.constructor(JSON.parse(JSON.stringify(g.data)),clock(g),options);
const journal=g=>g.data.battleJournal.filter(e=>e.text.startsWith('다음 승부 준비'));
for(const [platform,Type] of Object.entries({PC,Android}))for(const id of [8,'j-league']){
  const title=platform+' '+id+' ';
  test(title+'spends several bag items only between trainers, keeping the entered team and resetting no turns early',()=>{
    const g=enter(Type,id),d=g.data,b=d.battle;
    const entered=[...d.slots],uids=Object.keys(b.party);
    d.inventory={25:6,27:2,28:2,38:3};
    const reserve=b.party[143],other=b.party[9],attacker=b.party[65];
    reserve.hp=1;other.hp=0;attacker.status='sleep';attacker.statusTurns=3;
    attacker.moves=[94,45];attacker.pp={94:0,45:0};
    const stock={...d.inventory};
    b.foe.hp=0;g.defeatOpponent(clock(g));pages(g);
    assert.equal(b.foeIndex,1);assert.deepEqual(d.inventory,stock);
    assert.equal(g.setSlot(2,149,clock(g)),false);
    last(g);assert.deepEqual(d.inventory,stock);
    pages(g);
    assert.equal(g.data.battle,b);assert.equal(b.turn,0);
    assert.equal(b.foeIndex,0);assert.equal(b.johtoLeague?b.foeStage:b.bossIndex-8,1);
    assert.equal(other.hp,other.maxHp);assert.equal(reserve.hp,401);
    assert.equal(attacker.status,null);assert.equal(attacker.statusTurns,0);
    assert.equal(attacker.pp[94],10);assert.equal(attacker.pp[45],0);
    assert.deepEqual(d.inventory,{25:3,27:1,28:1,38:2});
    assert.deepEqual(d.slots,entered);assert.deepEqual(Object.keys(b.party),uids);
    assert.equal(journal(g).length,3);
    assert.equal(d.adventure.totals.item||0,0);
    assert.ok(journal(g).some(e=>e.text.includes('고급상처약 2개')));
    const restored=battle.engine(g,b);
    const mon=uid=>restored.p1.pokemon.find(p=>p.name==='u'+uid);
    assert.equal(mon(9).fainted,false);assert.equal(mon(9).hp,other.maxHp);
    assert.equal(mon(65).status,'');assert.equal(mon(65).moveSlots[0].pp,10);
  });
  test(title+'applies each transition once across saves, including the fourth, never after the champion',()=>{
    let g=enter(Type,id,true);
    const party=[...g.data.slots];
    g.data.inventory={27:8};
    for(let stage=0;stage<5;stage++){
      const mon=g.data.battle.party[party[1]];mon.status='burn';
      last(g);g=reload(g);pages(g);g=reload(g);
      const spent=Math.min(4,stage+1);
      assert.equal(g.data.inventory[27],8-spent);
      assert.equal(journal(g).length,spent);
      if(stage<4){
        assert.deepEqual(g.data.slots,party);
        assert.equal(g.data.battle.party[party[1]].status,null);
        assert.equal(g.data.battle.turn,0);
      }
    }
    assert.equal(g.data.battle,null);
    assert.deepEqual(g.data.slots,[25,6,9,65,94,143]);
  });
  test(title+'does not discard conditions, revive without stock or spend for tiny losses',()=>{
    const g=enter(Type,id),d=g.data,b=d.battle;
    d.inventory={25:1,38:1};
    b.party[6].hp=0;b.party[9].status='poison';
    b.party[143].hp--;b.party[65].moves=[94];b.party[65].pp={94:9};
    last(g);pages(g);
    assert.equal(b.party[6].hp,0);assert.equal(b.party[9].status,'poison');
    assert.equal(b.party[143].hp,b.party[143].maxHp-1);
    assert.deepEqual(d.inventory,{25:1,38:1});
    assert.equal(journal(g).length,0);
    b.party[143].hp=3;d.inventory[27]=1;
    g.endChallenge(false,clock(g));pages(g);
    assert.equal(d.battle,null);assert.deepEqual(d.inventory,{25:1,27:1,38:1});
  });
  test(title+'uses the final native move PP and a saved victory dialogue before preparing the next trainer',()=>{
    let g=enter(Type,id);
    const d=g.data,b=d.battle;
    b.foeIndex=g.battleBoss().team.length-1;g.nextTrainer(clock(g));
    d.activeId=65;d.owned[65].moves=[94];
    b.party[65]=g.memberCombatant(d.owned[65]);b.party[65].pp[94]=1;
    for(const [uid,member] of Object.entries(b.party))if(+uid!==65)member.hp=0;
    b.foe.hp=1;d.inventory={38:2};
    for(let i=0;i<6&&b.foe.hp>0;i++)battle.step(g,b);
    assert.equal(b.foe.hp,0);assert.equal(b.party[65].pp[94],0);
    assert.ok(b.sim);assert.equal(d.inventory[38],2);
    g.defeatOpponent(clock(g));g=reload(g);
    assert.equal(g.data.inventory[38],2);
    pages(g);
    const next=g.data.battle;
    assert.equal(next.party[65].pp[94],10);
    assert.equal(g.data.inventory[38],1);
    assert.equal(battle.engine(g,next).p1.active[0].moveSlots.find(s=>s.id==='psychic').pp,10);
    assert.equal(journal(g).length,1);
  });
}
test('the only revive and Ether go to a counter for the next team even if it is fainted and out of PP',()=>{
  const g=enter(PC,8),b=g.data.battle;
  g.data.inventory={28:1,38:1};
  for(const uid of [6,9]){
    b.party[uid]=battle.combatant(uid,65,uid===6?[53]:[57]);
    b.party[uid].hp=0;b.party[uid].pp[b.party[uid].moves[0]]=0;
  }
  battle.prepareNextTrainer(g,b,[{id:76,level:50,moves:[88]},{id:112,level:50,moves:[88]}],now);
  assert.equal(b.party[6].hp,0);assert.equal(b.party[6].pp[53],0);
  assert.equal(b.party[9].hp,Math.floor(b.party[9].maxHp/2));assert.equal(b.party[9].pp[57],10);
  assert.deepEqual(g.data.inventory,{28:0,38:0});
});
test('an exhausted sole utility move is recovered without using items on a healthy teammate',()=>{
  const g=enter(PC,8),b=g.data.battle;
  g.data.inventory={25:1,27:1,28:1,38:2};
  const p=b.party[65];p.moves=[144];p.pp={144:0};
  last(g);pages(g);
  assert.equal(p.pp[144],10);
  assert.deepEqual(g.data.inventory,{25:1,27:1,28:1,38:1});
});
