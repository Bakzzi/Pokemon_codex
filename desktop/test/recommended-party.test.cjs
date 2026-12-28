'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs');
const {snapshot}=require('../../shared/recommended-party.cjs');
const {upcoming,segment}=require('../../shared/story-party.cjs');
const K=require('../../shared/kanto-journey.cjs');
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
const resetSection=(d,id)=>{
  const ids=K.cases.find(c=>c.id===id).entries;
  for(const key of ids)delete d.kantoStory.cleared[key];
  return ids;
};
function saffron(Type){
  const game=fixture(Type),d=game.data,m=d.mobileStory;
  d.badges=['brock','misty','surge','erika'];
  d.trainingDevice.rocketWonAt=m.scopeObtainedAt=m.rescue.completedAt=d.kantoWorld.visited.diglett=now;
  Object.assign(m.silph,{completedAt:now,wins:[now,now,now]});
  d.kantoWorld.location='route-7';
  return {game,d,ids:resetSection(d,'trainers-gym-5')};
}
function leagueRoster(Type,losses,extra=[]){
  const game=existing(Type,now,{random:()=>.5}),d=game.data;
  d.badges=data.bosses.slice(0,8).map(b=>b.id);d.kantoWorld.location='indigo';d.kantoWorld.leaguePass=true;
  const roster=[[25,67],[78,40],[93,34],[111,40],[140,38],[89,40],[75,45],[80,42],[22,47],[105,47],[87,42],...extra];
  for(const [id,level] of roster){
    if(id!==25)game.addPokemon(id,level,'fixture',now);
    Object.assign(d.owned[id],{level,xp:require('../pokemon.cjs').xpAt(id,level),moves:[],moveMemory:[],formEntryLevel:level});
    require('../move-access.cjs').update(d.owned[id]);
  }
  d.slots=roster.slice(0,6).map(([id])=>id);d.activeId=93;d.slotLocks=[true,false,false,false,false,false];
  d.challengeDefeats={8:losses};
  return game;
}
for(const [platform,Type] of Object.entries({PC,Android})){
  test(platform+' compares the real roster, moves and locks without changing a saved battle',()=>{
    const game=fixture(Type),d=game.data;
    d.slots[5]=null;d.slotLocks[0]=d.slotLocks[5]=true;
    d.daycare={parents:[7,21],progress:0,required:1000,produced:false,offspring:[],startedAt:now};
    assert.ok(game.challenge(0,now));
    const view=inspect(game);
    assert.equal(view.kind,'trainer');assert.equal(view.target,'회색체육관');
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
    assert.equal(inspect(game).target,'회색체육관');
    d.switchUntil=now+200;
    assert.ok(game.challenge(0,now));assert.equal(inspect(game).kind,'pending');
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
    assert.equal(inspect(game).kind,'story');
  });
  test(platform+' keeps story recommendations through wild encounters, queues and ambient trainers',()=>{
    const game=fixture(Type),d=game.data;
    const expected=inspect(game);
    game.newWild(now);d.battle.foe=battle.combatant(129,9,[150]);
    assert.deepEqual(inspect(game),expected);
    assert.ok(game.challenge(0,now));
    const view=inspect(game);
    assert.deepEqual(view,{...expected,kind:'pending'});
    d.owned[9].moves=[45];
    assert.ok(view.recommended.some(p=>p.uid===9));
    assert.ok(!inspect(game).recommended.some(p=>p.uid===9));
    d.battle=null;assert.equal(inspect(game).kind,'pending');
    d.pendingChallenge=null;d.switchUntil=0;game.nextTick=now;
    assert.ok(game.challenge(0,now));
    d.battle.activityTrainer=true;
    const limited=inspect(game);
    assert.match(limited.summary,/\/2/);
    for(const p of game.battleBoss().team.slice(1))assert.ok(!JSON.stringify(limited).includes(species.get(p.id).name));
  });
  test(platform+' league recommendation and live assists avoid two redundant 4x weaknesses when a better answer is owned',()=>{
    for(const losses of [0,10,20,30]){
      const game=existing(Type,now,{random:()=>.5}),d=game.data;
      d.badges=data.bosses.slice(0,8).map(b=>b.id);d.kantoWorld.location='indigo';d.kantoWorld.leaguePass=true;
      const ids=[22,25,28,45,59,76,101,106,107,110,112,121,122];
      for(const id of ids){
        if(id!==25)game.addPokemon(id,48,'fixture',now);
        Object.assign(d.owned[id],{level:48,xp:require('../pokemon.cjs').xpAt(id,48),moves:[],moveMemory:[],formEntryLevel:48});
        require('../move-access.cjs').update(d.owned[id]);
      }
      d.slots=ids.slice(0,6);d.activeId=25;d.challengeDefeats={8:losses};
      const view=inspect(game),chosen=uids(view.recommended);
      assert.ok(!chosen.includes(76)||!chosen.includes(112));
      assert.ok(chosen.includes(45));assert.match(view.summary,/추천 23\/26/);
      if(losses>=10){assert.ok(game.challenge(8,now));assert.deepEqual(d.slots,chosen);}
    }
  });
  test(platform+' league considers shared 4x and 2x threats on both sides of assist and rehearsal thresholds',()=>{
    for(const [losses,stage,foe] of [[0],[9],[10],[18],[20],[30,1,0],[34,2,3]]){
      const game=leagueRoster(Type,losses),d=game.data;
      if(stage!=null)d.challengeStudy={8:{losses:[{stage,foe,team:[25,75,80,22,105,87],members:{}}]}};
      const team=uids(inspect(game).recommended);
      assert.equal(team[0],25);
      assert.equal(new Set(team).size,6);
      assert.ok(!team.includes(75)||!team.includes(105));
      for(const type of [11,15]){
        const weak=team.filter(uid=>require('../pokemon.cjs').effective(type,species.get(d.owned[uid].id).types)>1);
        assert.ok(weak.length<=(type===11?1:2));
      }
      if(losses>=10){
        assert.ok(game.challenge(8,now));
        assert.deepEqual(d.slots,team);
      }else assert.equal(game.recommendedChallengeParty(8),null);
    }
  });
  test(platform+' a backup able to relieve the sole counter in successive fights earns a place',()=>{
    const game=leagueRoster(Type,18,[[3,55]]),d=game.data;
    const team=uids(inspect(game).recommended);
    const foes=segment(game,8).team.map(p=>battle.combatant(p.id,p.level,p.moves,p));
    const handles=(uid,foe)=>battle.matchupScore(game.memberCombatant(d.owned[uid]),foe)>=100;
    const alone=ids=>foes.filter(foe=>handles(25,foe)&&!ids.some(uid=>uid!==25&&handles(uid,foe))).length;
    assert.equal(alone([25,75,80,22,105,87]),5);
    assert.ok(alone(team)<=2);
    assert.ok(game.challenge(8,now));
    assert.deepEqual(d.slots,team);
  });
  test(platform+' covers the whole league before and during a live turn without disclosing the champion',()=>{
    const game=fixture(Type),d=game.data;
    d.badges=data.bosses.slice(0,8).map(b=>b.id);d.kantoWorld.location='indigo';
    const preview=inspect(game);
    assert.equal(preview.target,'석영고원 · 포켓몬리그');
    assert.equal(upcoming(game).stages.length,5);
    assert.ok(game.challenge(8,now));pages(game);
    battle.step(game,d.battle);
    assert.ok(d.battle.sim);
    const view=inspect(game),boss=game.challengeAssistBoss(8);
    assert.equal(view.target,preview.target);assert.ok(view.summary.endsWith('/'+boss.team.length));
    assert.deepEqual(uids(view.recommended),uids(preview.recommended));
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
  test(platform+' ignores wild abilities and checks immunity against the actual story team',()=>{
    const game=fixture(Type),d=game.data;
    game.newWild(now);d.battle.foe=battle.combatant(170,12,[33],{ability:10});
    assert.doesNotMatch(inspect(game).current[0].reason,/전기쇼크/);
    d.battle.foe.ability=35;
    assert.doesNotMatch(inspect(game).current[0].reason,/전기쇼크/);
    d.owned[25].moves=[84];
    assert.match(inspect(game).current[0].reason,/유효한 공격기 없음/);
  });
  test(platform+' reads known regional retries without initializing travel or exposing future events',()=>{
    const game=existing(Type,now,options),d=game.data;
    d.champion=true;d.badges=data.bosses.slice(0,8).map(b=>b.id);
    assert.ok(game.unlockJohto(now,[25]));
    d.mobileStory.scene=null;d.switchUntil=0;game.nextTick=now;
    const id='j-sprout-sage-1';
    d.johtoWorld.location='j-violet';d.storyRetries={[id]:1};
    assert.equal(inspect(game).target,'모다피탑의 수행');
    assert.deepEqual(upcoming(game).stages,[1,2,3]);
    assert.ok(game.challenge(id,now));
    const current=inspect(game);
    assert.equal(current.target,'모다피탑의 수행');
    d.mobileStory.scene=null;d.battle=null;
    assert.equal(inspect(game).kind,'retry');
    d.johtoWorld.location='j-route32';delete d.johtoWorld.roadProgress;
    assert.equal(inspect(game).kind,'story');
    d.johtoWorld.location='j-k-indigo';
    Object.assign(d.johto.cleared,{'j-dragon-den':now,'j-victory-road':now});
    assert.equal(inspect(game).target,'성도 포켓몬리그');
    assert.deepEqual(upcoming(game).stages,[5,5,5,5,6]);
    assert.doesNotMatch(JSON.stringify(inspect(game)),/목호/);
  });
  test(platform+' previews both gym trainers and the leader on approach and drops only completed stages',()=>{
    const {game,d,ids}=saffron(Type);
    d.kantoWorld.journey={destination:'saffron',storyAuto:true};
    const initial=inspect(game);
    assert.equal(initial.target,'노랑체육관');
    assert.deepEqual(upcoming(game).stages,[2,4,4]);
    assert.deepEqual(upcoming(game).team,[...ids,5].flatMap(id=>game.challengeAssistBoss(id).team));
    assert.match(initial.scope,/관원 2명과 관장/);
    d.kantoWorld.journey=null;d.kantoWorld.location='saffron';
    resetSection(d,'trainers-saffron');
    assert.deepEqual(inspect(game),initial);
    d.kantoStory.cleared[ids[0]]=now;
    assert.match(inspect(game).scope,/관원 1명과 관장/);
    assert.deepEqual(upcoming(game).stages,[4,4]);
    d.kantoStory.cleared[ids[1]]=now;
    assert.equal(inspect(game).scope,'관장전');
    assert.equal(upcoming(game).id,5);
  });
  test(platform+' uses the displayed gym party on the attempt after ten losses and restores the training party',()=>{
    const {game,d,ids:[id,second]}=saffron(Type);
    d.kantoWorld.location='saffron';
    const original=[...d.slots];d.slotLocks[0]=true;
    d.challengeDefeats={[id]:9};
    assert.match(inspect(game).status,/9패/);
    assert.equal(game.recommendedChallengeParty(id),null);
    assert.ok(game.challenge(id,now));pages(game);
    assert.deepEqual(d.slots,original);
    game.endChallenge(false,game.nextTick+3000);pages(game);
    assert.equal(game.challengeLossCount(id),10);
    assert.equal(game.recommendedChallengeParty(second),null);
    assert.equal(game.recommendedChallengeParty(5),null);
    const expected=inspect(game);
    assert.match(expected.status,/자동 편성/);
    assert.notDeepEqual(uids(expected.recommended),original);
    assert.ok(game.challenge(id,game.nextTick+5000));pages(game);
    assert.deepEqual(d.slots,uids(expected.recommended));
    assert.equal(d.slots[0],25);
    assert.match(inspect(game).status,/도전 중/);
    game.endChallenge(false,game.nextTick+3000);pages(game);
    assert.deepEqual(d.slots,original);
  });
  test(platform+' includes unfinished building encounters without naming unannounced opponents',()=>{
    const {game,d}=saffron(Type);
    Object.assign(d.mobileStory.silph,{completedAt:0,wins:[now,0,0]});
    game.rivalProgress('rival-silph').state='unseen';
    const ids=resetSection(d,'trainers-silph');
    assert.equal(upcoming(game).stages.length,ids.length+3);
    assert.equal(inspect(game).target,'실프주식회사');
    assert.doesNotMatch(JSON.stringify(inspect(game)),/비주기|그린|로이|로사|silph/);
    d.kantoStory.cleared[ids[0]]=now;
    assert.equal(upcoming(game).stages.length,ids.length+2);
    d.trainingDevice.rocketWonAt=0;
    assert.equal(segment(game,'rocket-grunt').stages.length,3);
    const others=resetSection(d,'trainers-hideout');
    assert.equal(segment(game,'rocket-grunt').stages.length,3+others.length);
  });
  test(platform+' includes the actual leader and both remaining trainers in every Kanto gym',()=>{
    const game=fixture(Type),d=game.data;
    for(const index of K.order){
      const ids=resetSection(d,'trainers-gym-'+index);
      assert.equal(ids.length,2);
      const expected=[...ids,index].flatMap(id=>game.challengeAssistBoss(id).team);
      const group=segment(game,ids[0]);
      assert.deepEqual(group.team,expected);
      assert.match(group.target,/체육관$/);
      assert.equal(group.stages.length,3);
    }
  });
  test(platform+' keeps the league lineup on the way, at entry and after changing stages',()=>{
    const game=fixture(Type),d=game.data;
    d.badges=data.bosses.slice(0,8).map(b=>b.id);
    d.kantoWorld.location='victory-road';d.kantoWorld.journey={destination:'indigo'};
    d.challengeDefeats={8:10};
    const preview=inspect(game);
    assert.equal(preview.target,'석영고원 · 포켓몬리그');
    d.kantoWorld.location='indigo';d.kantoWorld.journey=null;
    assert.ok(game.challenge(8,now));pages(game);
    assert.deepEqual(d.slots,uids(preview.recommended));
    for(let i=9;i<=12;i++){
      d.battle.bossIndex=i;d.battle.foeIndex=0;game.nextTrainer(now);
      assert.deepEqual(uids(inspect(game).recommended),uids(preview.recommended));
      assert.deepEqual(d.slots,uids(preview.recommended));
    }
  });
}
