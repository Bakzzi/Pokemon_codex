'use strict';
const {wildDistribution,species,moves,learnedMoves,effective,statsAt,wildMinimum}=require('../desktop/pokemon.cjs');
const {habitatHints}=require('../desktop/acquisition.cjs');
const kanto=require('./kanto-world.cjs'),johto=require('./johto-world.cjs');
const steps=require('./step-travel.cjs');
const region=g=>g.data.johtoUnlocked?johto:kanto;
const unlocked=g=>g.data.johtoUnlocked||!!g.data.kantoStory?.mapAt||g.data.kantoStory?.legacy===true;
const rankings=new WeakMap();

function nearest(g,id,hints,local,location=region(g).init(g).location){
 if(!unlocked(g))return null;
 const map=region(g);
 const here=local??wildDistribution(g.maxGeneration(),g.data.owned[g.data.activeId].level,g.wildOptions()).pokemon.some(p=>p.id===id&&p.chance>0);
 if(here)return {id:location,name:g.travelName(location),distance:0,here:true};
 // The hint text remains probability ordered. For equal path lengths prefer the higher chance.
 const places=(hints||habitatHints(g,map,g.wildOptions())).get(id);
 const site=places?.reduce((a,b)=>a.distance<=b.distance?a:b);
 return site?{id:site.id,name:site.name,distance:site.distance}:null;
}
// Estimate ordinary damage per turn from usable moves, including accuracy,
// physical/special stats and type matchups. Never roll an actual battle.
function pressure(user,foe){
 let best=0;
 for(const id of user.moves){
  const m=moves.get(id);
  if(!m||m.damageClass===1)continue;
  const multiplier=effective(m.type,foe.types);
  if(!multiplier)continue;
  const physical=m.damageClass===2,ratio=user.stats[physical?2:4]/foe.stats[physical?3:5];
  const power=m.power||0,stab=user.types.includes(m.type)?1.5:1;
  const damage=power?((2*user.level/5+2)*power*ratio/50+2)*stab*multiplier:
   [69,101].includes(id)?user.level:id===82?40:id===49?20:0;
  best=Math.max(best,damage*(m.accuracy??100)/100);
 }
 return best/foe.stats[1];
}
function profile(id,level,known){
 return {level,types:species.get(id).types,stats:statsAt(id,level),moves:known||learnedMoves(id,level)};
}
function trainingGround(g,uid){
 const member=g.data.owned[uid];
 if(!Number.isSafeInteger(uid)||!member||member.level>=100||!unlocked(g)||g.isBoarded(uid))return null;
 const map=region(g),index=habitatHints(g,map,g.wildOptions());
 let cache=rankings.get(index);
 if(!cache)rankings.set(index,cache=new Map());
 const key=[member.id,member.level,...member.moves].join('/');
 if(cache.has(key))return cache.get(key);
 const hero=profile(member.id,member.level,member.moves),matchups=new Map();
 let best=null,high=-1;
 for(const place of map.places){
  const distance=(map.manualDistance||map.distance)(g,place);
  if(!Number.isFinite(distance))continue;
  const options=g.wildOptions(place);
  const pool=wildDistribution(g.maxGeneration(),hero.level,options).pokemon;
  let min=100,max=0,yieldPerTurn=0,advantage=0;
  for(const {id,chance} of pool){
   if(chance<=0)continue;
   const mon=species.get(id),floor=wildMinimum(mon),cap=options.maximumLevel;
   const low=Math.max(floor,options.minimumEncounterLevel??Math.min(cap,hero.level-5));
   const upper=Math.max(low,options.minimumEncounterLevel===undefined?Math.min(cap,hero.level+5):cap);
   min=Math.min(min,low);max=Math.max(max,upper);
   const level=Math.round((low+upper)/2),key=id+'/'+level;
   if(!matchups.has(key)){
    const foe=profile(id,level),attack=pressure(hero,foe),risk=pressure(foe,hero);
    const turns=Math.max(1,Math.ceil(1/attack)),incoming=Math.max(0,turns-Number(hero.stats[6]>foe.stats[6]));
    const safety=1/(1+(risk*incoming)**2);
    const xp=Math.max(1,Math.floor(mon.baseExperience*level/7));
    matchups.set(key,{yield:attack>0?xp*safety/turns:0,favorable:attack>risk&&attack>0});
   }
   const match=matchups.get(key);
   yieldPerTurn+=chance*match.yield;
   if(match.favorable)advantage+=chance;
  }
  const score=yieldPerTurn/(1+distance*.08);
  if(score>0&&score>high){
   high=score;best={id:place.id,name:place.name,distance,min,max,favorable:advantage>=.65,here:map.init(g).location===place.id};
  }
 }
 cache.set(key,best);return best;
}
function attach(g,s){
 if(!unlocked(g))return;
 const options=g.wildOptions(),hints=habitatHints(g,region(g),options);
 for(const p of s.collection){
  const wild=p.acquisition.routes.find(r=>r.kind==='wild');
  if(!wild||!p.acquisition.wildAllowed)continue;
  const site=nearest(g,p.id,hints,wild.chance>0,options.location);
  if(site)p.habitat=site;
 }
 s.outing=g.data.storyTravel.outing||null;
}
function start(g,value,now){
 const {kind,id,location}=value||{};
 if(!Number.isSafeInteger(id)||!['habitat','training'].includes(kind))return false;
 const site=kind==='habitat'?nearest(g,id):trainingGround(g,id);
 if(!site||site.here||location!==site.id)return false;
 const d=g.data,w=region(g).init(g),previous=d.storyTravel;
 const resume=previous.outing?.resume??previous.enabled!==false;
 if(!g.requestAction('travel',location,now))return false;
 // An existing auto trip with the same endpoint now belongs to this explicit choice.
 if(w.journey?.destination===location)delete w.journey.storyAuto;
 d.storyTravel={enabled:false,outing:{kind,id,location,resume}};
 return true;
}
function stop(g,now,enabled){
 const d=g.data,trip=d.storyTravel?.outing;if(!trip)return false;
 const w=region(g).init(g);
 const queued=d.pendingActions.find(a=>a.kind==='travel'&&a.location===trip.location);
 d.storyTravel={enabled:enabled??trip.resume};g.autoTravelAttempt=null;
 if(queued)g.cancelAction(queued.id,now);
 if(w.journey?.destination===trip.location){
  w.journey=null;
  if(g.platform==='mobile')steps.bankRemainder(g);
 }
 return true;
}
module.exports={nearest,trainingGround,attach,start,stop};
