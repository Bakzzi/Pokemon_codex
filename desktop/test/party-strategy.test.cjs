'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs');
const battle=require('../battle.cjs'),strategy=require('../../shared/party-strategy.cjs');
const now=Date.parse('2026-12-22T02:00:00Z');
function fixture(Type,level=18){
  const g=existing(Type,now,{random:()=>.43}),d=g.data;
  for(let i=1;i<29;i++)if(i!==25)g.addPokemon(i,level,'fixture',now);
  d.slots=[25,10,13,14,15,16];d.slotLocks=Array(6).fill(false);d.activeId=25;
  d.kantoWorld.location='pewter';d.storyTravel.enabled=false;
  d.challengeDefeats={0:29,1:30,5:9};
  return g;
}
function advance(g){
  const scene=g.presentation();
  const time=Math.max(g.nextTick,g.data.switchUntil||0,scene?.at||0,now)+10000;
  if(!scene)g.tick(time);
  else if(!g.automaticStoryTick(time))g.sceneTick(time);
}
for(const [name,Type] of Object.entries({PC,Android})){
  test(name+' uses coverage at ten, lineup tactics at twenty and isolated practice at thirty',()=>{
    const g=fixture(Type),d=g.data;
    assert.equal(g.recommendedChallengeParty(5),null);
    d.challengeDefeats[5]=10;
    const original=g.recommendedChallengeParty(5);
    assert.deepEqual(original,battle.recommendedParty(g,Object.values(d.owned),g.challengeAssistBoss(5).team));
    d.challengeDefeats[5]=19;
    assert.deepEqual(g.recommendedChallengeParty(5),original);
    d.challengeDefeats[5]=20;
    const tactical=g.recommendedChallengeParty(5);
    assert.notDeepEqual(tactical.slice().sort(),original.slice().sort());
    d.challengeDefeats[5]=29;
    assert.deepEqual(g.recommendedChallengeParty(5),tactical);
    assert.equal(g.challengeAssistCache.practice,undefined);
    d.challengeDefeats[5]=30;
    g.random=()=>assert.fail('practice consumed game RNG');
    const save=JSON.stringify(d);
    const selected=g.recommendedChallengeParty(5),memo=g.challengeAssistCache.practice;
    assert.equal(memo.length,2);
    assert.ok(memo.every(m=>Number.isFinite(m.score)));
    assert.notEqual(memo[0].key,memo[1].key);
    // A tie must keep the tactical team rather than shuffle it arbitrarily.
    assert.equal(memo[0].score,memo[1].score);
    assert.deepEqual(selected,tactical);
    assert.equal(g.recommendedChallengeParty(5),selected);
    assert.equal(JSON.stringify(d),save);
  });
  test(name+' rehearsal can replace a weak reserve even when both rankings agree',()=>{
    // At 34 the optimized reserves now tie. At 38 the alternate wins the rehearsal.
    const g=fixture(Type,38);
    g.data.challengeDefeats[5]=20;
    const primary=g.recommendedChallengeParty(5);
    g.data.challengeDefeats[5]=30;
    const recommended=g.recommendedChallengeParty(5);
    const [a,b]=g.challengeAssistCache.practice;
    assert.ok(b.score>a.score);
    assert.notDeepEqual(recommended.slice().sort(),primary.slice().sort());
    assert.deepEqual(recommended.map(uid=>g.data.owned[uid].id),JSON.parse(b.key)[0].map(p=>p[0]));
  });
  test(name+' carries real observations across reloads, skips abandoned challenges and restores locked slots',()=>{
    let g=fixture(Type),d=g.data;
    d.slots[5]=null;d.slotLocks[0]=d.slotLocks[5]=true;
    const original=d.slots.slice();
    assert.ok(g.challenge(0,now));
    for(let i=0;i<25&&!d.battle?.contributions;i++)advance(g);
    assert.ok(Object.keys(d.battle.contributions).length);
    assert.equal(d.battle.practice,undefined);
    g=new Type(JSON.parse(JSON.stringify(d)),now,{random:()=>.43});d=g.data;
    const events=structuredClone(d.battle.contributions);
    g.endChallenge(false,now+50000);
    for(let i=0;i<20&&d.battle;i++)advance(g);
    assert.deepEqual(d.challengeStudy[0].losses[0].members,events);
    assert.equal(d.storyRetries[0],30);assert.equal(d.challengeStudy[1],undefined);
    assert.deepEqual(d.slots,original);
    const at=Math.max(g.nextTick,d.switchUntil||0,now+80000)+5000;
    assert.ok(g.challenge(0,at));
    assert.equal(d.slots[0],25);assert.equal(d.slots[5],null);
    assert.equal(d.battle.practice.length,2);
    for(let i=0;i<25&&g.presentation();i++)advance(g);
    assert.equal(g.presentation(),null);
    assert.ok(g.abandon(at+50000));
    for(let i=0;i<20&&d.battle;i++)advance(g);
    assert.equal(d.challengeStudy[0].losses.length,1);assert.equal(d.challengeDefeats[0],30);
    assert.deepEqual(d.slots,original);
    g.resetSeason(now+32*86400000);
    assert.equal(g.data.challengeStudy,undefined);assert.equal(g.challengeAssistCache,undefined);
  });
  test(name+' all fixed slots, including empty slots, bypass virtual battles',()=>{
    const g=fixture(Type),d=g.data;
    d.slots[3]=null;d.slotLocks.fill(true);
    assert.deepEqual(g.recommendedChallengeParty(1),d.slots.filter(Boolean));
    assert.equal(g.challengeAssistCache.practice,undefined);
  });
  test(name+' league keeps five-stage coverage and rehearses the stage that caused the loss',()=>{
    const g=fixture(Type),d=g.data;
    d.challengeDefeats[8]=30;
    d.challengeStudy={8:{losses:[{stage:3,foe:0,members:{},team:[]}]}};
    const league=g.challengeAssistBoss(8);
    assert.equal(league.stages.length,5);
    const party=g.recommendedChallengeParty(8);
    assert.equal(party.length,6);
    for(const trial of g.challengeAssistCache.practice){
      const foeIds=JSON.parse(trial.key)[1].map(m=>m[0]);
      const start=league.stages.slice(0,3).reduce((a,b)=>a+b,0);
      assert.deepEqual(foeIds,league.team.slice(start,start+league.stages[3]).map(m=>m.id));
    }
  });
}
test('recent losses inform selection; memoized trials survive serialization and invalidate on moves',()=>{
  const rows=[1,2,3].map(uid=>({uid,member:{id:uid,stats:{6:30},maxHp:60,moves:[1]},metrics:[{hit:.6,incoming:.5}],scores:[100]}));
  const foes=[{id:4,stats:{6:40},moves:[]}];
  let runs=0;
  const tools={moves:()=>[],preview:()=>{runs++;return 0;}};
  const d={};
  for(let i=0;i<6;i++)strategy.remember(d,0,{kind:'trainer',bossIndex:0,foeIndex:0,party:{1:{},2:{}},
    contributions:{1:{id:1,taken:60,dealt:0,kos:0,faints:1,support:0},2:{id:2,taken:60,dealt:55,kos:1,faints:1,support:1}}});
  const study=d.challengeStudy[0];
  assert.equal(study.losses.length,4);
  const options={study,losses:30};
  const selected=strategy.plan(rows,foes,[],2,options,tools);
  assert.deepEqual(selected,[2,3]);assert.equal(runs,2);
  study.practice=JSON.parse(JSON.stringify(options.practice));
  strategy.plan(rows,foes,[],2,options,tools);
  assert.equal(runs,2);
  rows[1].member.moves.push(2);
  strategy.plan(rows,foes,[],2,options,tools);
  assert.equal(runs,4);
  strategy.clear(d,0);assert.equal(d.challengeStudy,undefined);
});
