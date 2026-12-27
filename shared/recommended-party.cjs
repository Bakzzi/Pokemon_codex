'use strict';
const battle=require('../desktop/battle.cjs');
const {data,species,moves}=require('../desktop/pokemon.cjs');
const strategy=require('./party-strategy.cjs');
const {localRetry}=require('./story-actions.cjs');
const J=require('./johto.cjs'),JW=require('./johto-world.cjs');
const typeNames=new Map(data.types.map(t=>[t.identifier,t.name]));
const cache=new WeakMap();

// Johto's ordinary canChallenge also initializes map progress. Inspect only
// the already-loaded location, so opening a comparison can never roll a quota.
function waiting(game){
  const d=game.data;
  if(!d.mobileStory||game.presentation()||d.mobileStory.safari?.trip||
     !(d.johtoUnlocked?d.johtoWorld:d.kantoWorld))return null;
  const view=d.johtoUnlocked?Object.assign(Object.create(game),{
    canChallenge:id=>JW.locationFor(id)===d.johtoWorld.location&&J.available(game,J.nodes.get(id))
  }):game;
  const pending=d.pendingChallenge?.index,id=pending??localRetry(view);
  if(id==null||!view.canChallenge(id))return null;
  // Never anticipate a surprise interruption or fill in an unseen lineup.
  if(d.johtoUnlocked){
    if(J.rivalNodes.some(n=>n.target===id&&!d.johto.rivals[n.id]?.state))return null;
  }else if(game.rivalProgress(game.rivalGate(id)?.id)?.state==='unseen')return null;
  // A league reservation identifies only the opening opponent. Later stages
  // must not influence either the proposed team or the labels.
  const boss=id===8?data.bosses[8]:id==='j-league'?J.league[0]:
    id==='road-snorlax'?game.battleBoss({storyId:id,bossIndex:id}):
    d.johtoUnlocked?J.battleBoss(game,id):game.challengeAssistBoss(id);
  if(!boss||!game.challengeLevelsKnown(boss.id))return null;
  const team=boss.type==='wild'?[{id:boss.pokemon,level:boss.level}]:boss.team;
  if(!team?.length)return null;
  return {kind:pending==null?'retry':'pending',target:boss.name,team,id};
}
function opponent(game){
  const d=game.data,b=d.battle;
  if(!b)return waiting(game);
  if(!b.foe||b.kind==='wild'&&d.mobileStory?.safari?.trip)return null;
  if(b.kind==='wild')return {kind:'wild',target:species.get(b.foe.id).name,team:[b.foe]};
  const boss=game.battleBoss(b);
  // Ambient trainers have no visible lineup card. Assess only the Pokémon
  // actually sent out. Use the saved battle revision for story opponents.
  const visible=!b.activityTrainer&&game.challengeLevelsKnown(boss.id)&&boss.team[b.foeIndex]?.id===b.foe.id;
  const team=visible?boss.team.map((p,i)=>i===b.foeIndex?b.foe:p):[b.foe];
  const stage=b.johtoLeague?b.foeStage:!b.storyId&&b.bossIndex>=8?b.bossIndex-8:0;
  return {kind:'trainer',target:boss.name,team,id:game.challengeAssistId(b),stage,focus:visible?b.foeIndex:0};
}

function reason(member,foe,multiple){
  let best=null,damage=0,support=null;
  for(const id of member.moves){
    const entry=moves.get(id);
    if(!entry||!member.pp[id])continue;
    const move=battle.dex.moves.get(entry.identifier);
    if(move.category==='Status'){support??=entry.name;continue;}
    const hit=battle.previewDamage(member,foe,move);
    if(hit>damage){damage=hit;best={move,name:entry.name};}
  }
  if(!best)return support?support+' · 보조기':'유효한 공격기 없음';
  const {move,name}=best;
  const types=battle.dex.species.get(species.get(foe.id).identifier).types;
  const type=typeNames.get(move.type.toLowerCase());
  const multiplier=2**battle.dex.getEffectiveness(move.type,types);
  const effect=move.damage||move.ohko||move.damageCallback?'':' ×'+multiplier;
  const detail=move.id==='hiddenpower'?'':'('+type+')'+effect;
  return (multiple?species.get(foe.id).name+'에게 ':'')+name+detail;
}

// Compare fresh teams, not a mid-turn switch. Never open the live simulator,
// assign a slot, or populate the gameplay assist/practice cache from this view.
function snapshot(game){
  const match=opponent(game);
  if(!match)return null;
  const {kind,target,team,id,focus=0,stage=0}=match,d=game.data,{slots,slotLocks}=d;
  const generation=game.maxGeneration();
  const owned=Object.values(d.owned).filter(p=>!game.isBoarded(p.uid)&&species.get(p.id).generation<=generation);
  const losses=id==null?0:game.challengeLossCount(id);
  let study=losses>=30?d.challengeStudy?.[id]:undefined;
  if(study?.losses&&(id===8||id==='j-league')){
    study={...study,losses:study.losses.filter(loss=>loss.stage===stage).map(loss=>({...loss,stage:0}))};
  }
  const identity=p=>[p.uid,p.id,p.level,p.moves,p.ability,p.abilitySlot,p.gender,p.happiness];
  const key=JSON.stringify([kind,target,id,focus,team.map(identity),slots,slotLocks,d.activeId,owned.map(identity),losses,study]);
  const old=cache.get(game);
  if(old?.key===key)return old.value;
  const foes=team.map(p=>battle.combatant(p.id,p.level,p.moves,p));
  const rows=new Map();
  function row(p){
    if(!rows.has(p.uid)){
      const member=game.memberCombatant(p);
      rows.set(p.uid,{uid:p.uid,member,scores:foes.map(foe=>battle.matchupScore(member,foe))});
    }
    return rows.get(p.uid);
  }
  const fixed=slots.filter((uid,i)=>slotLocks[i]&&owned.some(p=>p.uid===uid));
  const capacity=fixed.length+slotLocks.filter(locked=>!locked).length;
  // For ordinary coverage use the rolled ability of the live wild encounter.
  // Tactical retries use the engine's own isolated rehearsal and loss history.
  const selected=losses>=20?battle.recommendedParty(game,owned,team,fixed,capacity,{losses,study}):
    strategy.plan(owned.map(row),foes,fixed,capacity);
  const additions=selected.filter(uid=>!slots.includes(uid));
  const next=slots.map((uid,i)=>slotLocks[i]||selected.includes(uid)?uid:additions.shift()??null);
  const score=uid=>row(d.owned[uid]).scores[focus];
  const lead=selected.reduce((best,uid)=>best===null||score(uid)>score(best)?uid:best,
    selected.includes(d.activeId)?d.activeId:null);
  function describe(uids,first){
    return uids.map((uid,i)=>{
      let text='';
      if(uid!=null){
        if(game.isBoarded(uid))text='키우미집에 맡김';
        else{
          const {member,scores}=row(d.owned[uid]);
          const index=uid===first?focus:scores.indexOf(Math.max(...scores));
          text=reason(member,foes[index],foes.length>1);
        }
      }
      return {uid,locked:slotLocks[i],reason:text,lead:uid!=null&&uid===first};
    });
  }
  // matchupScore reserves its 100+ range for a favorable damage/speed race.
  const favorable=uids=>foes.filter((_,i)=>uids.some(uid=>uid!=null&&!game.isBoarded(uid)&&row(d.owned[uid]).scores[i]>=100)).length;
  const summary='HP·PP 회복 후 예상 우세 · 현재 '+favorable(slots)+'/'+foes.length+' · 추천 '+favorable(next)+'/'+foes.length;
  const value={kind,target,summary,current:describe(slots,d.activeId),recommended:describe(next,lead)};
  cache.set(game,{key,value});
  return value;
}
module.exports={snapshot};
