'use strict';
const battle=require('../desktop/battle.cjs');
const {data,species,moves}=require('../desktop/pokemon.cjs');
const {upcoming}=require('./story-party.cjs');
const typeNames=new Map(data.types.map(t=>[t.identifier,t.name]));
const cache=new WeakMap();

function reason(member,foe,showName){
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
  return (showName?species.get(foe.id).name+'에게 ':'')+name+detail;
}

// Compare fresh teams, not a mid-turn switch. Never open the live simulator,
// assign a slot, or populate the gameplay assist/practice cache from this view.
function snapshot(game){
  const match=upcoming(game);
  if(!match)return null;
  const {kind,target,scope,team,id,stages}=match,d=game.data,{slots,slotLocks}=d;
  const b=kind==='trainer'?d.battle:null;
  const stage=b?.johtoLeague?b.foeStage:id===8&&b?b.bossIndex-8:0;
  const focus=Math.min(team.length-1,stages.slice(0,stage).reduce((sum,n)=>sum+n,0)+(b?.foeIndex||0));
  // Only the opponent already on the field may be named in a recommendation.
  const visible=b?.foe?.id===team[focus]?.id;
  const owned=Object.values(d.owned).filter(p=>!game.isBoarded(p.uid)&&species.get(p.id).generation<=game.maxGeneration());
  const losses=game.challengeLossCount(id),study=losses>=30?d.challengeStudy?.[id]:null;
  const identity=p=>[p.uid,p.id,p.level,p.moves,p.ability,p.abilitySlot,p.gender,p.happiness];
  const key=JSON.stringify([kind,target,scope,id,focus,visible,stages,team.map(identity),slots,slotLocks,d.activeId,owned.map(identity),losses,study,d.partyMode,d.partyModePending]);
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
  const selected=game.planStoryParty(match);
  const next=game.arrangeStoryParty(selected);
  const score=uid=>row(d.owned[uid]).scores[focus];
  const lead=selected.reduce((best,uid)=>best===null||score(uid)>score(best)?uid:best,null);
  function describe(uids,first){
    return uids.map((uid,i)=>{
      let text='';
      if(uid!=null){
        if(game.isBoarded(uid))text='키우미집에 맡김';
        else{
          const {member,scores}=row(d.owned[uid]);
          const index=uid===first?focus:scores.indexOf(Math.max(...scores));
          text=reason(member,foes[index],visible&&index===focus);
        }
      }
      return {uid,locked:slotLocks[i],reason:text,lead:uid!=null&&uid===first};
    });
  }
  // matchupScore reserves its 100+ range for a favorable damage/speed race.
  const favorable=uids=>foes.filter((_,i)=>uids.some(uid=>uid!=null&&!game.isBoarded(uid)&&row(d.owned[uid]).scores[i]>=100)).length;
  const summary='HP·PP 회복 후 예상 우세 · 현재 '+favorable(slots)+'/'+foes.length+' · 추천 '+favorable(next)+'/'+foes.length;
  const assisted=losses>=10;
  const counter=id===8||id==='j-league'?'리그':'같은 상대에게';
  const status=d.partyModePending||d.partyMode==='clear'?'':assisted?(b?'추천 파티로 도전 중':'다음 도전에 자동 편성'):
    losses?losses+'패 · 10패 후 자동 편성':counter+' 10패 후 자동 편성';
  const value={kind,target,scope,status,summary,current:describe(slots,d.activeId),recommended:describe(next,lead)};
  cache.set(game,{key,value});
  return value;
}
module.exports={snapshot};
