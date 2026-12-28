'use strict';
// All observations come from resolved actions. Ignore reserves and practice bouts.
function observe(b,sim,lines,actor,foe,hp){
  if(b.kind!=='trainer'||b.activityTrainer||b.retryRecorded)return;
  const report=b.contributions||={};
  function stats(mon){
    const uid=Number(mon.name.slice(1));
    return report[uid]||={id:mon.baseSpecies.num,dealt:0,taken:0,kos:0,faints:0,support:0};
  }
  for(const p of sim.p1.pokemon){
    const before=b.party[Number(p.name.slice(1))];
    if(!before||before.hp<=0)continue;
    if(before.hp>p.hp){
      const row=stats(p);row.taken+=before.hp-p.hp;
      if(p.fainted||!p.hp)row.faints++;
    }
  }
  if(lines.some(l=>l.startsWith('|move|p1'))){
    const row=stats(actor);
    // Count only damage to this opponent, never the replacement's lower HP.
    row.dealt+=Math.max(0,hp-foe.hp);
    if(hp>0&&!foe.hp)row.kos++;
    if(lines.some(l=>/^\|(?:-status|-unboost|-start)\|p2|^\|(?:-boost|-heal|-sidestart)\|p1/.test(l)))row.support++;
  }
}
function remember(d,id,b){
  if(b.kind!=='trainer')return;
  const studies=d.challengeStudy||={},previous=studies[id]?.losses||[];
  const stage=b.johtoLeague?b.foeStage:id===8?b.bossIndex-8:0;
  const loss={stage,foe:b.foeIndex,team:Object.keys(b.party).map(Number),members:b.contributions||{}};
  studies[id]={losses:[...previous.slice(-3),loss],practice:b.practice};
}
function clear(d,id){
  if(!d.challengeStudy)return;
  delete d.challengeStudy[id];
  if(!Object.keys(d.challengeStudy).length)delete d.challengeStudy;
}
function contribution(losses,uid,member){
  let total=0;
  for(const loss of losses){
    const m=loss.members[uid];
    if(!m||m.id!==member.id)continue;
    // Low-damage support and a member left on the bench aren't failed attackers.
    const impact=Math.min(1,m.dealt/Math.max(member.maxHp,m.taken))+m.kos*.6+m.support*.35;
    total+=Math.max(-1,Math.min(1,impact-.65*m.faints));
  }
  return total;
}
function sameParty(a,b){return a.length===b.length&&a.every(uid=>b.includes(uid));}

// Add one partner at a time. A backup matters most against the threats
// that the first counter cannot cover again after it faints.
function assemble(rows,fixed,capacity,backup,depth){
  const available=rows.slice(),party=[],coverage=rows[0].scores.map(()=>[0,0]);
  function add(i){
    const [pick]=available.splice(i,1);party.push(pick.uid);
    for(const [j,s] of pick.scores.entries()){
      const [first,second]=coverage[j];
      coverage[j]=[Math.max(first,s),Math.max(second,Math.min(first,s))];
    }
  }
  for(const uid of fixed)add(available.findIndex(row=>row.uid===uid));
  while(available.length&&party.length<capacity){
    let best=-Infinity,index=0;
    for(const [i,row] of available.entries()){
      const value=row.scores.reduce((sum,s,j)=>{
        const [first,second]=coverage[j];
        return sum+Math.max(0,s-first)+backup*Math.max(0,Math.min(s,first)-second)+depth*s;
      },0);
      if(value>best){best=value;index=i;}
    }
    add(index);
  }
  return party;
}
// Keep the greedy coverage plan as a seed, then measure the whole party.
// A trainer's coverage move matters even when it doesn't match their type.
function teamPlanner(rows,opponents,fixed,tools){
  const attacks=new Map();
  for(const foe of opponents){
    const types=new Set();
    for(const m of tools.moves(foe)){
      if(m.category==='Status'||m.damage||m.damageCallback||m.ohko)continue;
      if(!attacks.has(m.type))attacks.set(m.type,{moves:new Set(),count:0});
      const entry=attacks.get(m.type);
      entry.moves.add(m);
      if(!types.has(m.type))entry.count++;
      types.add(m.type);
    }
  }
  const threats=[...attacks.values()];
  const profiles=new Map(rows.map(row=>{
    const {member}=row;
    const exposure=threats.map(t=>Math.max(...Array.from(t.moves,m=>tools.multiplier(member,m))));
    const coverage=new Set(tools.moves(member).filter(m=>m.category!=='Status'&&m.basePower>0).map(m=>m.type));
    return [row.uid,{row,exposure,coverage,canHit:row.scores.some(s=>s>=1)}];
  }));
  function quality(party,backup,depth){
    let total=0;
    for(let j=0;j<opponents.length;j++){
      let first=0,second=0,covered=false;
      for(const row of party){
        const s=row.scores[j];
        if(s>first){second=first;first=s;}else if(s>second)second=s;
        if(profiles.get(row.uid).row.scores[j]>=100)covered=true;
        total+=depth*s;
      }
      total+=first+backup*second+(covered?65:0);
    }
    const group=party.map(r=>profiles.get(r.uid));
    let risk=0;
    for(let i=0;i<threats.length;i++){
      let weak=0,critical=0,resists=0;
      for(const p of group){
        const x=p.exposure[i];
        if(x>1)weak++;
        if(x>=4)critical++;
        if(x<1)resists++;
      }
      // Escalate common weaknesses and especially pairs of 4x targets.
      const weight=Math.min(1,threats[i].count/Math.sqrt(opponents.length));
      risk+=weight*(1.5*Math.max(0,weak-1)**2+13*Math.max(0,critical-1)**2+
        (weak&&!resists?2:0));
    }
    // A resistance alone is not a counter if none of its moves can hit.
    risk+=group.filter(p=>!p.canHit).length*15;
    for(let i=0;i<group.length;i++)for(let j=0;j<i;j++){
      const a=group[i],b=group[j];
      if(a.row.member.id===b.row.member.id)risk+=8;
      if(a.coverage.size&&a.coverage.size===b.coverage.size&&[...a.coverage].every(t=>b.coverage.has(t)))risk+=1;
    }
    return total/opponents.length-risk;
  }
  return function improve(pool,capacity,backup,depth){
    const seed=assemble(pool,fixed,capacity,backup,depth);
    const party=seed.map(uid=>pool.find(row=>row.uid===uid));
    let high=quality(party,backup,depth);
    for(let pass=0;pass<capacity;pass++){
      let change=null;
      for(let i=fixed.length;i<party.length;i++){
        const original=party[i];
        for(const candidate of pool){
          if(party.includes(candidate))continue;
          party[i]=candidate;
          const score=quality(party,backup,depth);
          party[i]=original;
          if(score>high+1e-6){high=score;change={i,candidate};}
        }
      }
      if(!change)break;
      party[change.i]=change.candidate;
    }
    return party.map(r=>r.uid);
  };
}
function profile(foe,tools){
  const {moves}=tools;
  const list=moves(foe);
  return {foe,control:list.map(m=>m.status).filter(Boolean),
    setup:list.some(m=>m.boosts&&m.target==='self'||m.sideCondition),
    recovery:list.some(m=>m.heal||m.drain||m.id==='rest')};
}
function resistsStatus(status,member,tools){
  const types=tools.types(member),ability=tools.ability(member);
  return (status==='psn'||status==='tox')&&(types.includes('Poison')||types.includes('Steel')||ability==='immunity')
    ||status==='slp'&&['insomnia','vitalspirit'].includes(ability)
    ||status==='par'&&ability==='limber'||status==='brn'&&(types.includes('Fire')||ability==='waterveil');
}
// Trainer plans derive from the actual moveset and stats, including mixed
// teams and different revisions of the same rival, rather than a type label.
function rating(member,moves,enemy,{hit,incoming},tools){
  const {foe,control,setup,recovery}=enemy;
  const speed=member.stats[6]>=foe.stats[6];
  let quick=0,utility=0;
  for(const m of moves){
    if(m.category==='Status'){
      if(m.status&&!resistsStatus(m.status,foe,tools))utility=Math.max(utility,m.status==='slp'?8:4);
      if(m.heal||m.id==='rest')utility=Math.max(utility,5);
      if(setup&&['haze','encore','taunt'].includes(m.id))utility=Math.max(utility,6);
      continue;
    }
    if(m.priority>0&&!speed)quick=Math.max(quick,tools.damage(member,foe,m)/foe.maxHp);
  }
  const actsFirst=speed||quick>=1;
  const pressure=Math.min(hit,1.25)*(setup||recovery?28:18);
  const survival=Math.max(0,1-Math.min(incoming,1))*18;
  const safe=control.some(s=>resistsStatus(s,member,tools))?9:0;
  const tempo=actsFirst?(hit>=1?12:5):incoming>=1?-12:0;
  return Math.max(0,pressure+survival+utility+safe+tempo);
}
function plan(rows,opponents,fixed,capacity,options,tools){
  if(!rows.length)return [];
  if(capacity<=fixed.length||rows.length<=capacity)return assemble(rows,fixed,capacity,.25,.01);
  const optimize=tools?.multiplier&&opponents.length?teamPlanner(rows,opponents,fixed,tools):
    (pool,n,b,d)=>assemble(pool,fixed,n,b,d);
  const base=()=>optimize(rows,capacity,.25,.01);
  if(!options||options.losses<20)return base();
  const profiles=opponents.map(p=>profile(p,tools));
  const history=options.losses>=30?options.study?.losses||[]:[];
  const last=history.at(-1),stages=options.stages||[opponents.length];
  const stage=stages[last?.stage]?last.stage:0,start=stages.slice(0,stage).reduce((a,b)=>a+b,0);
  const focus=start+(last?.foe||0),wave=opponents.slice(start,start+stages[stage]);
  const adjusted=rows.map(row=>{
    const form=contribution(history,row.uid,row.member),moves=tools.moves(row.member);
    return {...row,scores:row.scores.map((s,j)=>{
      const tactic=rating(row.member,moves,profiles[j],row.metrics[j],tools);
      const priority=last&&j===focus?1.6:1;
      return Math.max(0,(s+tactic+form*6)*priority);
    })};
  });
  const primary=optimize(adjusted,capacity,.42,.045);
  if(options.losses<30)return primary;
  // Preserve the old coverage team as a control. When the two are identical,
  // try a different reserve in place of the weakest unlocked contributor.
  let other=base();
  if(sameParty(primary,other)){
    const free=adjusted.filter(r=>primary.includes(r.uid)&&!fixed.includes(r.uid));
    const impact=row=>contribution(history,row.uid,row.member)*35+Math.max(...row.scores);
    const drop=free.sort((a,b)=>impact(a)-impact(b))[0];
    other=optimize(adjusted.filter(r=>r!==drop),capacity,.60,.09);
  }
  const members=new Map(rows.map(row=>[row.uid,row.member]));
  const memo=options.practice=[];
  function evaluate(team){
    const own=team.map(uid=>members.get(uid));
    const identity=p=>[p.id,p.level,p.moves,p.ability,p.happiness,p.gender];
    const key=JSON.stringify([own.map(identity),wave.map(identity)]);
    const old=options.study?.practice?.find(r=>r.key===key);
    const score=old?.score??tools.preview(own,wave);
    memo.push({key,score});
    // Penalize repeatedly unsuccessful combinations, not individual unlucky losses.
    const defeats=history.filter(loss=>sameParty(loss.team,team)).length;
    return score-Math.max(0,defeats-1)*.08;
  }
  try{
    const first=evaluate(primary),second=evaluate(other);
    // A partial rehearsal cannot establish a tiny advantage. Prefer the
    // tactical lineup inside 5% of team health unless repeated losses tip it.
    return second-first>.05?other:primary;
  }catch(error){
    // A practice-only error must never cost an actual challenge or a save.
    delete options.practice;
    console.error('Party comparison failed, using the matchup team.',error);
    return primary;
  }
}
module.exports={observe,remember,clear,plan};
