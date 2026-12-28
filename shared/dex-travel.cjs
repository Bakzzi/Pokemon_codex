'use strict';
const {wildDistribution,species,moves,wildMinimum}=require('../desktop/pokemon.cjs');
const battle=require('../desktop/battle.cjs');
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
// Use the combat engine's type chart, abilities and usable moves. A sleeping
// target, counterable hit or second turn isn't available for free.
function pressure(user,foe,incoming){
 let best=0,category;
 for(const id of user.moves){
  const m=battle.dex.moves.get(moves.get(id).identifier);
  if(m.category==='Status'||!user.pp[id])continue;
  let damage=battle.previewDamage(user,foe,m);
  if(m.id==='counter'||m.id==='mirrorcoat'){
   const expected=m.id==='counter'?'Physical':'Special';
   damage=damage&&incoming?.category===expected&&incoming.hit<1?incoming.hit*user.maxHp*2:0;
  }
  if(m.id==='bide')continue;
  if(m.id==='present')damage*=.7;
  if(damage>best){best=damage;category=m.category;}
 }
 return {hit:best/foe.maxHp,category};
}
function estimate(hero,mon,level){
 let gain=0,cost=0,advantage=0;
 for(let abilitySlot=0;abilitySlot<mon.abilities.length;abilitySlot++){
  const foe=battle.combatant(mon.id,level,null,{abilitySlot});
  const incoming=pressure(foe,hero),attack=pressure(hero,foe,incoming).hit;
  const turns=attack>0?Math.ceil(1/attack):Infinity;
  const survive=incoming.hit>0?Math.ceil(1/incoming.hit):Infinity;
  const first=hero.stats[6]>foe.stats[6];
  const hits=Math.min(turns,12)-(first?1:0);
  const risk=incoming.hit*hits;
  // Very long fights are not safe just because the opponent starts with
  // no direct damage (Transform, poison or exhausting the only usable PP).
  const safety=turns<=12?1/(1+risk**4):0;
  if(attack>0&&risk<1)advantage++;
  gain+=Math.max(1,Math.floor(mon.baseExperience*level/7))*safety;
  cost+=1+Math.min(12,turns,survive);
 }
 return {gain:gain/mon.abilities.length,cost:cost/mon.abilities.length,advantage:advantage/mon.abilities.length};
}
function trainingGround(g,uid){
 const member=g.data.owned[uid];
 if(!Number.isSafeInteger(uid)||!member||member.level>=100||!unlocked(g)||g.isBoarded(uid))return null;
 const map=region(g),index=habitatHints(g,map,g.wildOptions());
 let cache=rankings.get(index);
 if(!cache)rankings.set(index,cache=new Map());
 const key=[member.id,member.level,member.ability,member.abilitySlot,member.happiness,...member.moves].join('/');
 if(cache.has(key))return cache.get(key);
 const hero=g.memberCombatant(member),matchups=new Map();
 let best=null,high=-1;
 for(const place of map.places){
  const distance=(map.manualDistance||map.distance)(g,place);
  if(!Number.isFinite(distance))continue;
  const options=g.wildOptions(place);
  const pool=wildDistribution(g.maxGeneration(),hero.level,options).pokemon;
  let min=100,max=0,gain=0,cost=0,advantage=0;
  for(const {id,chance} of pool){
   if(chance<=0)continue;
   const mon=species.get(id),floor=wildMinimum(mon),cap=options.maximumLevel;
   const low=Math.max(floor,options.minimumEncounterLevel??Math.min(cap,hero.level-5));
   const upper=Math.max(low,options.minimumEncounterLevel===undefined?Math.min(cap,hero.level+5):cap);
   min=Math.min(min,low);max=Math.max(max,upper);
   // Sample the low, middle and high parts of the real encounter range.
   for(const q of [1/6,.5,5/6]){
    const raw=options.minimumEncounterLevel===undefined?hero.level-5+Math.floor(11*q):low+Math.floor((upper-low+1)*q);
    const level=Math.max(low,Math.min(upper,raw)),key=id+'/'+level;
    if(!matchups.has(key))matchups.set(key,estimate(hero,mon,level));
    const match=matchups.get(key);
    gain+=chance*match.gain;cost+=chance*match.cost;advantage+=chance*match.advantage/3;
   }
  }
  // Prefer a sustainable level range over isolated easy targets in an
  // otherwise lethal area. Distance breaks equal scores only.
  const excess=Math.max(0,(min+max)/2-hero.level);
  const score=cost&&min<=hero.level+5?gain/cost/(1+(excess/5)**2):0;
  if(score>0&&(score>high||score===high&&distance<best.distance)){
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
 if(!site||location!==site.id)return false;
 const d=g.data,w=region(g).init(g),previous=d.storyTravel;
 const resume=previous.outing?.resume??previous.enabled!==false;
 if(site.here){
  if(value.stay!==true||w.journey||w.blocked||d.pendingActions.some(a=>a.kind==='travel')||
    d.pendingChallenge||d.suspendedWild||d.trainerSequence||d.mobileStory.safari.trip||g.presentation()||
    d.battle&&!g.isOrdinaryWild(d.battle))return false;
 }else if(!g.requestAction('travel',location,now))return false;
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
// Only influence the next ordinary encounter at the chosen destination.
// Never change slots, interfere with forced replacements or spend a turn.
function lead(g){
 const d=g.data,trip=d.storyTravel?.outing;
 if(!trip||d.battle||d.suspendedWild||d.pendingChallenge)return;
 const w=region(g).init(g);
 if(w.location!==trip.location||w.journey||w.blocked)return;
 const available=g.availablePartners();
 if(trip.kind==='training')return available.includes(trip.id)?trip.id:null;
 const options=g.wildOptions();
 const eligible=uid=>wildDistribution(g.maxGeneration(),d.owned[uid].level,options).pokemon.some(p=>p.id===trip.id&&p.chance>0);
 if(available.includes(d.activeId)&&eligible(d.activeId))return d.activeId;
 return available.find(eligible)??null;
}
module.exports={nearest,trainingGround,attach,start,stop,lead};
