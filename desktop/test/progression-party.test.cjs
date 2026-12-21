'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Adventure:PC}=require('../adventure.cjs'),{Adventure:Android}=require('../../mobile/adventure.cjs');
const {existing}=require('./helpers/kanto-fixture.cjs');
const {data,species}=require('../pokemon.cjs');
const K=require('../../shared/kanto-journey.cjs'),J=require('../../shared/johto.cjs');
const W=require('../../shared/kanto-map.json'),JW=require('../../shared/johto-world.cjs');
const now=Date.parse('2026-12-14T00:00:00Z');
const clock=g=>Math.max(now,g.nextTick,g.data.switchUntil||0);
function pages(g){
  for(let i=0;g.presentation();i++){
    assert.ok(i<32);
    const s=g.presentation(),at=Math.max(clock(g),s.at+(s.duration||0)+1);
    if(s.mode==='dialogue')assert.ok(g.advanceScene(s.id+':'+s.index,at));
    else assert.ok(g.sceneTick(at));
  }
}
function winStage(g){
  const b=g.data.battle;
  b.foeIndex=g.battleBoss().team.length-1;b.foe.hp=0;
  g.defeatOpponent(clock(g));pages(g);
}
function prepared(Type,id){
  const g=existing(Type,now,{random:()=>.73}),d=g.data;
  d.badges=data.bosses.slice(0,8).map(b=>b.id);
  if(String(id).startsWith('j-')){
    d.champion=true;assert.ok(g.unlockJohto(now,[25]));
    for(const key of J.nodes.get(id).requires)d.johto.cleared[key]=now;
    for(const n of J.rivalNodes)d.johto.rivals[n.id]={state:'won'};
    d.johtoWorld.location=JW.locationFor(id);
  }else{
    const location=id===8?'indigo':'saffron';
    d.kantoWorld.location=location;d.kantoWorld.position={...W.points[location]};
    if(K.nodes.has(id))delete d.kantoStory.cleared[id];
    d.mobileStory.silph.wins=[now,now,0];
  }
  d.storyTravel.enabled=false;
  d.slots=[25,...[16,19,21,23].map(i=>g.addPokemon(i,5,'fixture',now)),null];
  assert.ok(g.setSlotLock(0,true,now));assert.ok(g.setSlotLock(5,true,now));
  for(const i of [3,6,9,65,130,149])g.addPokemon(i,85,'fixture',now);
  d.challengeDefeats={[id]:9};
  return g;
}
for(const [label,Type] of Object.entries({PC,Android})){
  test(label+' rotation frees completed lines while protecting missing descendants, locks and manual selection',()=>{
    const g=existing(Type,now),d=g.data;
    const original=[16,19,21,23,27,29].map(id=>g.addPokemon(id,5,'fixture',now));
    d.slots=[...original];d.activeId=16;
    for(const id of [17,18,20,22,24,28,30])d.caught[id]=now;
    assert.ok(g.setSlotLock(0,true,now));
    assert.ok(g.requestAction('select',19,now));
    const target=g.addPokemon(54,16,'gift',now);
    assert.ok(g.rotateCollectionParty(clock(g)));
    assert.deepEqual(d.slots,[16,19,target,23,27,29]);
    assert.equal(d.activeId,19);assert.ok(d.owned[21]);
    // A missing final form still matters when the middle form is registered.
    delete d.caught[18];assert.ok(g.setSlotLock(0,false,clock(g)));
    const next=g.addPokemon(60,12,'gift',clock(g));
    assert.ok(g.rotateCollectionParty(clock(g)));
    assert.deepEqual(d.slots,[16,19,target,next,27,29]);
    assert.equal(g.rotateCollectionParty(clock(g)),false);
  });
  test(label+' rotation trains for missing friendship evolutions and skips unreachable stat branches',()=>{
    const g=existing(Type,now),d=g.data;
    d.champion=true;assert.ok(g.unlockJohto(now,[25]));
    const goal=g.addPokemon(42,25,'fixture',now);
    g.addPokemon(236,10,'fixture',now);d.caught[237]=now;
    d.collectionPartyPending=true;
    assert.ok(g.rotateCollectionParty(now));assert.equal(d.slots[0],goal);
    d.caught[169]=now;d.collectionPartyPending=true;
    assert.equal(g.rotateCollectionParty(now),false);
    const next=g.addPokemon(54,10,'fixture',now);
    d.collectionPartyPending=true;
    assert.ok(g.rotateCollectionParty(now));assert.equal(d.slots[0],next);
  });
  test(label+' direct slot placement takes precedence over a pending collection rotation',()=>{
    const g=existing(Type,now),d=g.data;
    const target=g.addPokemon(54,5,'fixture',now),placed=g.addPokemon(132,5,'fixture',now);
    d.collectionPartyPending=true;
    assert.ok(g.requestAction('slot',{slot:1,id:placed},now));
    assert.ok(g.rotateCollectionParty(now));assert.equal(d.slots[1],placed);
    assert.equal(d.slots[0],target);
  });
  test(label+' counts indoor losses separately for each opponent',()=>{
    const first='k-npc-silphco10f-1',second='k-npc-silphco2f-1',g=prepared(Type,first);
    assert.equal(g.recommendedChallengeParty(second),null);
    g.data.challengeDefeats[second]=1;
    assert.equal(g.challengeLossCount(first),9);
    assert.equal(g.challengeLossCount(second),1);
    assert.equal(g.recommendedChallengeParty(second),null);
    g.data.challengeDefeats[first]++;
    assert.ok(g.recommendedChallengeParty(first)?.length);
    assert.equal(g.recommendedChallengeParty(second),null);
    for(const other of [5,'silph-giovanni','k-npc-saffrongym-1','k-npc-fightingdojo-1']){
      assert.equal(g.challengeLossCount(other),0);assert.equal(g.recommendedChallengeParty(other),null);
    }
  });
  for(const id of [8,'j-league']){
    test(label+' keeps normal dex-boosted XP after losses and loading old training saves for '+id,()=>{
      const foe={id:19,level:30},divisor=Type===PC?2:3;
      const base=Math.floor(species.get(foe.id).baseExperience*foe.level/7);
      for(const losses of [1,5,10,11]){
        const g=prepared(Type,id),d=g.data;
        d.challengeDefeats[id]=losses-1;
        assert.ok(g.challenge(id,now));pages(g);
        g.endChallenge(false,clock(g));pages(g);
        assert.equal(g.challengeLossCount(id),losses);
        const count=Object.keys(d.caught).length;
        assert.ok(count>0);
        const expected=Math.floor((base+Math.floor(base*count/100))/divisor);
        const location=(id===8?d.kantoWorld:d.johtoWorld).location;
        const restored=new Type({...d,rematchTraining:{id,location,ceiling:100}},clock(g));
        for(const game of [g,restored]){
          assert.equal(game.challengeLossCount(id),losses);
          assert.equal(game.experienceBoost().percent,count);
          assert.equal(!!game.recommendedChallengeParty(id),losses>=10);
          game.data.battle={kind:'wild',party:{}};
          assert.equal(game.awardXp(foe,false,clock(game)),expected);
          assert.equal(game.data.rematchTraining,undefined);
        }
      }
    });
  }
  for(const id of ['k-npc-fightingdojo-1','silph-giovanni','j-red']){
    test(label+' story assistance restores training slots after a loss against '+id,()=>{
      let g=prepared(Type,id);
      const original=[...g.data.slots];
      assert.ok(g.challenge(id,now));pages(g);
      assert.equal(g.data.battle.previousTrainingParty,undefined);
      g.endChallenge(false,clock(g));pages(g);
      assert.equal(g.data.challengeDefeats[id],10);
      const beforeAssist=g.data.activeId;
      assert.ok(g.challenge(id,clock(g)));pages(g);
      assert.deepEqual(g.data.battle.previousTrainingParty.slots,original);
      assert.equal(g.data.slots[0],25);assert.equal(g.data.slots[5],null);
      g=new Type(g.data,clock(g),{random:()=>.73});
      g.endChallenge(false,clock(g));pages(g);
      assert.equal(g.data.challengeDefeats[id],11);assert.deepEqual(g.data.slots,original);
      assert.equal(g.data.activeId,beforeAssist);
      assert.deepEqual(g.data.slotLocks,[true,false,false,false,false,true]);
    });
  }
  for(const id of [8,'j-league']){
    test(label+' league '+id+' learns from a late defeat, then keeps the same assisted party until the last win',()=>{
      let g=prepared(Type,id);
      const original=[...g.data.slots];
      g.data.challengeDefeats[id]=29;
      assert.ok(g.challenge(id,now));pages(g);
      for(let i=0;i<3;i++)winStage(g);
      g.endChallenge(false,clock(g));pages(g);
      assert.equal(g.data.challengeStudy[id].losses[0].stage,3);
      assert.deepEqual(g.data.slots,original);
      g=new Type(JSON.parse(JSON.stringify(g.data)),clock(g),{random:()=>.73});
      assert.ok(g.challenge(id,clock(g)));pages(g);
      const assist=[...g.data.slots],trials=g.data.battle.practice;
      assert.equal(trials.length,2);
      for(let i=0;i<5;i++){
        assert.deepEqual(g.data.slots,assist);
        assert.equal(g.data.battle.practice,trials);
        if(i===3)assert.deepEqual(JSON.parse(trials[0].key)[1].map(p=>p[0]),g.battleBoss().team.map(p=>p.id));
        winStage(g);
      }
      assert.equal(g.data.challengeStudy,undefined);
      assert.equal(g.challengeAssistCache,undefined);
      assert.deepEqual(g.data.slots,original);
    });
    test(label+' league '+id+' counts late losses at entry, waits through training and preserves its team through five stages',()=>{
      let g=prepared(Type,id);
      const original=[...g.data.slots];
      assert.ok(g.challenge(id,now));pages(g);winStage(g);
      assert.equal(g.data.battle.previousTrainingParty,undefined);
      assert.equal(g.challengeAssistId(g.data.battle),id);
      g.endChallenge(false,clock(g));pages(g);
      assert.equal(g.data.challengeDefeats[id],10);
      const beforeAssist=g.data.activeId;
      for(let n=0;n<10;n++){
        assert.equal(g.automaticStoryTick(clock(g)),false);
        const b=g.data.battle={kind:'wild'};g.onWildEnd(b,clock(g));g.data.battle=null;
      }
      assert.ok(g.automaticStoryTick(clock(g)));pages(g);
      const assist=[...g.data.slots];
      assert.notDeepEqual(assist,original);
      assert.equal(assist[0],25);assert.equal(assist[5],null);
      g=new Type(g.data,clock(g),{random:()=>.73});
      winStage(g);g.endChallenge(false,clock(g));pages(g);
      assert.equal(g.data.challengeDefeats[id],11);
      assert.deepEqual(g.data.slots,original);
      for(let i=0;i<3;i++)assert.equal(g.automaticStoryTick(clock(g)+i*10000),false);
      assert.ok(g.challenge(id,clock(g)));pages(g);assert.ok(g.abandon(clock(g)));pages(g);
      assert.deepEqual(g.data.slots,original);assert.equal(g.data.challengeDefeats[id],11);
      assert.equal(g.automaticStoryTick(clock(g)),false);
      assert.ok(g.challenge(id,clock(g)));pages(g);
      const b=g.data.battle;
      const reserve=Object.keys(b.party).find(uid=>Number(uid)!==g.data.activeId&&Number(uid)!==25);
      const move=b.party[reserve].moves[0];b.party[reserve].hp=7;b.party[reserve].pp[move]=1;
      winStage(g);
      assert.equal(b.party[reserve].hp,7);assert.equal(b.party[reserve].pp[move],1);
      for(let stage=1;stage<5;stage++){
        assert.deepEqual(g.data.slots,assist);
        assert.deepEqual(b.previousTrainingParty.slots,original);
        winStage(g);
      }
      assert.equal(g.data.battle,null);assert.deepEqual(g.data.slots,original);
      assert.equal(g.challengeLossCount(id),0);assert.equal(g.data.storyRetries?.[id],undefined);
      assert.equal(g.data.activeId,beforeAssist);
      assert.equal(id===8?g.data.champion:g.data.johto.champion,true);
    });
  }
  test(label+' automatic route trainers, scripted wild encounters and tutorial have no assist counter',()=>{
    const g=prepared(Type,8),route=[...K.nodes.values()].find(n=>n.automatic);
    for(const id of [route.id,'road-snorlax','tutorial-green'])assert.equal(g.challengeAssistBoss(id),null);
    g.data.champion=true;assert.ok(g.unlockJohto(now,[25]));
    for(const id of ['j-red-gyarados','j-rival-0','j-sudowoodo'])assert.equal(g.challengeAssistBoss(id),null);
  });
}
