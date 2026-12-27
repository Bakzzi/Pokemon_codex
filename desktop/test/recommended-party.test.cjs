'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs');
const {snapshot}=require('../../shared/recommended-party.cjs');
const battle=require('../battle.cjs'),{data,species}=require('../pokemon.cjs');
const now=Date.parse('2026-12-27T03:00:00Z'),options={random:()=>.43};
function fixture(Type){
  const game=existing(Type,now,options),d=game.data;
  d.kantoWorld.location='pewter';
  for(const id of [10,13,14,16,19,21,29,7,9])game.addPokemon(id,id===9?40:5,'fixture',now);
  d.slots=[25,10,13,14,16,19];d.activeId=25;
  return game;
}
function inspect(game){
  const before=structuredClone(game.data),cache=game.challengeAssistCache,random=game.random;
  game.random=()=>assert.fail('comparison consumed gameplay RNG');
  try{
    const view=snapshot(game);
    assert.equal(snapshot(game),view);
    assert.deepEqual(game.data,before);
    assert.equal(game.challengeAssistCache,cache);
    return view;
  }finally{game.random=random;}
}
function pages(game){
  for(let i=0;game.presentation();i++){
    assert.ok(i<30);
    const s=game.presentation(),at=Math.max(now,game.nextTick,s.at+(s.duration||0))+5000;
    assert.ok(game.automaticStoryTick(at)||game.sceneTick(at));
  }
}
const uids=rows=>rows.map(r=>r.uid);
for(const [platform,Type] of Object.entries({PC,Android})){
  test(platform+' compares the real roster, moves and locks without changing a saved battle',()=>{
    const game=fixture(Type),d=game.data;
    d.slots[5]=null;d.slotLocks[0]=d.slotLocks[5]=true;
    d.daycare={parents:[7,21],progress:0,required:1000,produced:false,offspring:[],startedAt:now};
    assert.ok(game.challenge(0,now));
    const view=inspect(game);
    assert.equal(view.kind,'trainer');assert.equal(view.target,game.battleBoss().name);
    assert.deepEqual(uids(view.current),d.slots);
    assert.equal(view.recommended[0].uid,25);assert.equal(view.recommended[5].uid,null);
    assert.ok(view.recommended[0].locked&&view.recommended[5].locked);
    assert.ok(!view.recommended.some(r=>[7,21].includes(r.uid)));
    const leader=view.recommended.find(r=>r.lead);
    assert.equal(leader.uid,9);assert.match(leader.reason,/물대포\(물\) ×4/);
    assert.match(view.summary,/현재 0\/2 · 추천 2\/2/);
    const copy=new Type(structuredClone(d),now,options);
    assert.deepEqual(inspect(copy),view);
    d.slotLocks.fill(true);
    assert.deepEqual(uids(inspect(game).recommended),d.slots);
  });
  test(platform+' tracks a revealed rematch and uses the tactical planner across saves',()=>{
    const game=fixture(Type),d=game.data;
    assert.equal(inspect(game),null);
    d.switchUntil=now+200;
    assert.ok(game.challenge(0,now));assert.equal(inspect(game),null);
    assert.ok(game.cancelChallenge(now));d.switchUntil=0;
    assert.ok(game.challenge(0,now));pages(game);
    game.endChallenge(false,game.nextTick+3000);pages(game);
    assert.equal(d.battle,null);assert.equal(inspect(game).kind,'retry');
    const copy=new Type(structuredClone(d),game.nextTick+3000,options);
    for(const n of [10,20,30]){
      copy.data.challengeDefeats[0]=n;
      const view=inspect(copy);
      assert.equal(view.kind,'retry');
      assert.deepEqual(uids(view.recommended).sort(),[...copy.recommendedChallengeParty(0)].sort());
    }
    d.pendingChallenge={index:0,queuedAt:now};
    assert.equal(inspect(game).kind,'pending');
    d.pendingChallenge=null;d.kantoWorld.location='pallet';
    assert.equal(inspect(game),null);
  });
  test(platform+' prioritizes the current wild encounter, invalidates moves and conceals reserves',()=>{
    const game=fixture(Type),d=game.data;
    game.newWild(now);d.battle.foe=battle.combatant(129,9,[150]);
    assert.ok(game.challenge(0,now));
    const view=inspect(game);
    assert.equal(view.kind,'wild');assert.equal(view.target,species.get(129).name);
    assert.match(view.current[0].reason,/전기쇼크\(전기\) ×2/);
    d.owned[25].moves=[45];
    assert.match(inspect(game).current[0].reason,/울음소리/);
    d.battle=null;assert.equal(inspect(game),null);
    d.pendingChallenge=null;d.switchUntil=0;game.nextTick=now;
    assert.ok(game.challenge(0,now));
    d.battle.activityTrainer=true;
    const limited=inspect(game);
    assert.match(limited.summary,/\/1/);
    for(const p of game.battleBoss().team.slice(1))assert.ok(!JSON.stringify(limited).includes(species.get(p.id).name));
  });
  test(platform+' restricts league analysis to the current stage and preserves the native turn',()=>{
    const game=fixture(Type),d=game.data;
    d.badges=data.bosses.slice(0,8).map(b=>b.id);d.kantoWorld.location='indigo';
    assert.ok(game.challenge(8,now));pages(game);
    battle.step(game,d.battle);
    assert.ok(d.battle.sim);
    const view=inspect(game),boss=game.battleBoss();
    assert.equal(view.target,boss.name);assert.ok(view.summary.endsWith('/'+boss.team.length));
    const expected=battle.recommendedParty(game,Object.values(d.owned),boss.team);
    assert.deepEqual(uids(view.recommended).sort(),expected.sort());
    assert.ok(!JSON.stringify(view).includes(data.bosses[12].name));
    assert.doesNotMatch(JSON.stringify(view),/level|Lv\.|"team"/);
  });
  test(platform+' updates the recommended lead when the same trainer changes opponents',()=>{
    const game=existing(Type,now,options),d=game.data;
    for(const id of [6,9,15,26,51,65,68,76,94,103,125,130,135,143,149])game.addPokemon(id,50,'fixture',now);
    d.badges=data.bosses.slice(0,8).map(b=>b.id);d.kantoWorld.location='indigo';
    assert.ok(game.challenge(8,now));
    const first=inspect(game).recommended.find(r=>r.lead);
    d.battle.foeIndex=3;game.nextTrainer(now);
    const next=inspect(game).recommended.find(r=>r.lead);
    assert.notEqual(next.uid,first.uid);
    assert.ok(next.reason.includes(species.get(d.battle.foe.id).name));
  });
  test(platform+' honors the actual wild ability and avoids recommending an ineffective attack',()=>{
    const game=fixture(Type),d=game.data;
    game.newWild(now);d.battle.foe=battle.combatant(170,12,[33],{ability:10});
    assert.doesNotMatch(inspect(game).current[0].reason,/전기쇼크/);
    d.battle.foe.ability=35;
    assert.match(inspect(game).current[0].reason,/전기쇼크/);
  });
  test(platform+' reads known regional retries without initializing travel or exposing future events',()=>{
    const game=existing(Type,now,options),d=game.data;
    d.champion=true;d.badges=data.bosses.slice(0,8).map(b=>b.id);
    assert.ok(game.unlockJohto(now,[25]));
    d.mobileStory.scene=null;d.switchUntil=0;game.nextTick=now;
    const id='j-sprout-sage-1';
    d.johtoWorld.location='j-violet';d.storyRetries={[id]:1};
    assert.equal(inspect(game),null);
    assert.ok(game.challenge(id,now));
    const current=inspect(game);
    assert.equal(current.target,game.battleBoss().name);
    d.mobileStory.scene=null;d.battle=null;
    assert.equal(inspect(game).kind,'retry');
    d.johtoWorld.location='j-route32';delete d.johtoWorld.roadProgress;
    assert.equal(inspect(game),null);
  });
}
