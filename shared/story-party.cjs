'use strict';
// Resolve a story encounter once for both the preview and automatic assist.
// A segment is an ordered list of encounters, not a new shared defeat counter.
const K=require('./kanto-journey.cjs'),J=require('./johto.cjs');
const KW=require('./kanto-world.cjs'),JW=require('./johto-world.cjs');
const {kantoStages,johtoOrder}=require('./story-travel.cjs');
const {localIds,localRetry}=require('./story-actions.cjs');
const {rocketOrder}=require('../desktop/training-device.cjs');
const cases=new Map(K.cases.map(c=>[c.id,c]));
const trainers=id=>(cases.get(id)?.entries||[]).filter(key=>{
  const n=K.nodes.get(key);return n.team?.length&&!n.automatic;
});
const gymIndex=new Map(K.order.map(i=>[cases.get('trainers-gym-'+i).location,i]));
const gymTitle=place=>place.replace(/(시티|마을|섬)$/,'')+'체육관';
const silph=[...require('./silph.cjs').byId.keys()],tower=[...require('./rescue.cjs').byId.keys()];
const sections={
  hideout:{title:'로켓단 아지트',ids:[rocketOrder[0],...trainers('trainers-hideout'),...rocketOrder.slice(1)]},
  silph:{title:'실프주식회사',ids:[silph[0],...trainers('trainers-silph'),'rival-silph',...silph.slice(1)]},
  tower:{title:'포켓몬타워',ids:['rival-middle',tower[0],...trainers('trainers-tower'),...tower.slice(1)]},
  ship:{title:'상트안느호',ids:[...trainers('anne-visit'),'rival-surge']},
  bridge:{title:'금구슬다리',ids:['rival-cerulean',...trainers('nugget-bridge')]}
};
function beaten(g,id){
  const d=g.data,m=d.mobileStory;
  if(Number.isInteger(id))return d.badges.includes(K.badges[id]);
  if(J.nodes.has(id))return J.done(g,id)||d.johto.rivals[id]?.state==='won';
  if(id.startsWith('rival-'))return ['won','completed'].includes(g.rivalProgress(id)?.state);
  if(rocketOrder.includes(id))return !!d.trainingDevice[['gruntWonAt','duoWonAt','rocketWonAt'][rocketOrder.indexOf(id)]];
  if(silph.includes(id))return !!m.silph.wins[silph.indexOf(id)];
  if(tower.includes(id))return !!m.rescue.wins[tower.indexOf(id)];
  return K.done(g,id);
}
function kantoGroup(id){
  const n=K.nodes.get(id),c=cases.get(n?.case);
  const i=Number.isInteger(id)?id:c?.id.startsWith('trainers-gym-')?gymIndex.get(c.location):undefined;
  if(i!=null&&i>=0&&i<8){
    const name='trainers-gym-'+i,place=KW.byId.get(cases.get(name).location);
    return {title:gymTitle(place.name),ids:[...trainers(name),i],gym:true};
  }
  const section=Object.values(sections).find(s=>s.ids.includes(id));
  if(section)return section;
  if(c)return {title:c.title,ids:trainers(c.id)};
  return {title:'라이벌전',ids:[id]};
}
function johtoGroup(id){
  const n=J.nodes.get(id),anchor=n.type==='rival'?J.nodes.get(n.target):n;
  if(n.type==='gym'||n.type==='kanto-gym'){
    return {title:gymTitle(n.location),ids:[id],gym:true};
  }
  const group=J.groups.find(c=>c.id===anchor.group);
  if(!group||group.id==='j-side')return {title:n.type==='rival'?'라이벌전':n.title,ids:[id]};
  const ids=[];
  for(const other of J.nodes.values()){
    if(other.group!==group.id)continue;
    for(const rival of J.rivalNodes)if(rival.target===other.id)ids.push(rival.id);
    if(other.type==='trainer')ids.push(other.id);
  }
  return {title:group.title,ids};
}
function segment(g,id){
  const boss=g.challengeAssistBoss(id);
  if(!boss?.team?.length)return null;
  if(id===8||id==='j-league'){
    return {id,target:id===8?'석영고원 · 포켓몬리그':'성도 포켓몬리그',scope:'사천왕과 챔피언 연속전',...boss};
  }
  const group=J.nodes.has(id)?johtoGroup(id):kantoGroup(id);
  // The current defeat study indexes its own opponent as wave zero. Put that
  // opponent first even if a save has completed later trainers out of order.
  const teams=[boss.team];
  for(const other of group.ids){
    if(other===id||beaten(g,other))continue;
    const otherBoss=g.challengeAssistBoss(other);
    if(otherBoss?.team?.length)teams.push(otherBoss.team);
  }
  const scope=group.gym?(teams.length>1?'남은 관원 '+(teams.length-1)+'명과 관장':'관장전'):'남은 승부 전체';
  return {id,target:group.title,scope,team:teams.flat(),stages:teams.map(t=>t.length)};
}

function nextKanto(g){
  const d=g.data,m=d.mobileStory;
  if(d.champion)return;
  const first=keys=>keys.find(id=>!beaten(g,id));
  for(const [place,done] of kantoStages(g)){
    if(done)continue;
    let id;
    if(place==='celadon'&&d.badges.includes('erika'))id=first(sections.hideout.ids);
    else if(place==='saffron'&&!m.silph.completedAt)id=first(sections.silph.ids);
    else if(place==='tower'&&m.scopeObtainedAt)id=first(sections.tower.ids);
    else if(place==='ss-anne')id=first(sections.ship.ids);
    else if(place==='route-24')id=first(sections.bridge.ids);
    else if(place==='mt-moon')id=first(trainers('moon-path'));
    else if(place==='cerulean'&&d.badges.includes('misty'))id=first(['k-robber']);
    else if(place==='indigo')id=8;
    else if(gymIndex.has(place)){
      const i=gymIndex.get(place);
      // The first Vermilion stop is the fishing guru, before the ship.
      if(i===2&&!K.done(g,'k-captain'))continue;
      if(i===7&&!K.gymEntry(g,i).open)continue;
      id=first([...trainers('trainers-gym-'+i),i]);
    }
    if(id!=null)return id;
  }
}
function nextJohto(g){
  if(J.done(g,'j-red'))return;
  for(const id of johtoOrder){
    if(J.done(g,id))continue;
    if(id==='j-league-lance')return 'j-league';
    const n=J.nodes.get(id);
    if(n.group&&n.group!=='j-side'){
      const first=[...J.nodes.values()].find(c=>c.group===n.group&&c.type==='trainer'&&!J.done(g,c.id));
      if(first)return first.id;
    }
    if(n.team?.length)return id;
  }
}
function upcoming(game){
  const d=game.data,b=d.battle,johto=d.johtoUnlocked,world=johto?d.johtoWorld:d.kantoWorld;
  if(!world||d.mobileStory?.onboarding!=='done')return null;
  if(b?.kind==='trainer'&&!b.activityTrainer){
    const current=segment(game,game.challengeAssistId(b));
    if(current)return {...current,kind:'trainer'};
  }
  // canChallenge normally initializes Johto travel. A read-only panel must
  // never roll a road quota or modify a suspended battle.
  const view=Object.assign(Object.create(game),{presentation:()=>null});
  if(johto)view.canChallenge=id=>JW.locationFor(id)===world.location&&J.available(game,J.nodes.get(id));
  const pending=d.pendingChallenge?.index,retry=localRetry(view);
  const inspect=(id,kind)=>{
    if(id==null)return null;
    const s=segment(game,id);if(!s)return null;
    // Unannounced rivals are accounted for privately inside their venue.
    if(id==='rival-brock'||id==='rival-league'){
      const progress=game.rivalProgress(id);
      if(!progress?.metAt&&progress?.state!=='retry')return null;
    }
    return {...s,kind};
  };
  const queued=inspect(pending,'pending')||inspect(retry,'retry');
  if(queued)return queued;
  const next=johto?nextJohto(game):nextKanto(game);
  if(world.journey&&!world.blocked){
    if(!johto&&world.journey.destination==='indigo'&&d.badges.length===8&&!d.champion)return inspect(8,'story');
    return inspect(next,'story');
  }
  const local=localIds(view).filter(id=>view.canChallenge(id));
  // A side venue in the same city must not mask the main route.
  if(local.includes(next))return inspect(next,'story');
  for(const id of local){
    if(K.nodes.get(id)?.case==='trainers-saffron'&&next!=null)continue;
    const s=inspect(id,'story');if(s)return s;
  }
  return inspect(next,'story');
}
module.exports={segment,upcoming};
