'use strict';
const strategy=require('./party-strategy.cjs');
const K=require('./kanto-journey.cjs'), J=require('./johto.cjs');
const KW=require('./kanto-world.cjs'), JW=require('./johto-world.cjs');
const {data}=require('../desktop/pokemon.cjs');

const kantoBattles={
 pewter:[0], 'route-22':['rival-league'], 'route-24':['rival-cerulean'], cerulean:[1],
 'ss-anne':['rival-surge'], vermilion:[2], celadon:[3,'rocket-grunt','rocket-duo','rocket-giovanni'],
 tower:['rival-middle','tower-grunt-1','tower-grunt-2','tower-grunt-3'],
 saffron:['rival-silph','silph-grunt','silph-duo','silph-giovanni',5],
 'route-12':['road-snorlax'], 'route-16':['road-snorlax'], fuchsia:[4],
 safari:['safari-start'], mansion:['mansion-investigate'], cinnabar:[6], viridian:[7], indigo:[8]
};
const kantoLocations=new Map(K.cases.map(({location})=>[location,[]]));
for(const n of K.nodes.values())if(!n.automatic)kantoLocations.get(n.location).push(n.id);
const johtoLocations=new Map();
for(const n of J.nodes.values()){
 const location=JW.locationFor(n.id);
 if(!location||n.starter||n.type==='league')continue;
 if(!johtoLocations.has(location))johtoLocations.set(location,[]);
 johtoLocations.get(location).push(n.id);
}

// Route to the actual one-time event. Its existing dialogue/battle still owns
// the receipt, so a reload, an evolution or a previous season cannot duplicate it.
const kantoRewards=[...K.nodes.values()].filter(n=>n.gift||['Lapras','Device'].includes(n.offer)||
 n.id==='k-fossil-restore'||n.id==='k-fishing-rod');
const johtoRewards=[...J.nodes.values()].filter(n=>!n.starter&&
 (n.gift||n.egg||n.type==='odd-egg'||n.type==='dialogue'&&(n.item||n.inventory)));
// Some side events open wild encounters without giving an item. Include the
// tower's prerequisite battle and each actual floor, never a synthetic win.
const johtoEncounters=[...J.nodes.values()].filter(n=>
 ['j-ruins','j-eusine','j-shrine'].includes(n.id)||n.group==='j-bell-tower');
const transitRewards=new Set([...kantoRewards,...johtoRewards,...johtoEncounters].filter(n=>!n.team).map(n=>n.id));
// An optional stop on the way, never a reason to redirect a trip.
transitRewards.add('k-flight');
function johtoDestination(game,stops){
 const w=game.data.johtoWorld;
 if(!w||!J.active(game))return null;
 for(const n of stops){
  const location=JW.locationFor(n.id);
  // Repeat eggs and optional starter choices always stay with the player.
  if(J.done(game,n.id)||!J.available(game,n,location))continue;
  if(w.location===location||JW.canReach(game,JW.byId.get(location)))return location;
 }
 return null;
}
function encounterDestination(game){return johtoDestination(game,johtoEncounters);}
function rewardDestination(game){
 if(J.active(game))return johtoDestination(game,johtoRewards);
 const d=game.data,w=d.kantoWorld;
 if(!w||!K.modern(game)||!d.kantoStory.mapAt)return null;
 for(const n of kantoRewards){
  const location=n.location;
  if(K.done(game,n.id)||!K.prerequisite(game,n))continue;
  if(n.id==='k-fishing-rod'&&(!K.done(game,'k-robber')||d.kantoStory.items?.['fishing-rod']))continue;
  if(n.id==='k-fossil-restore'&&!w.visited.cinnabar&&!d.mobileStory.mansion.completedAt)continue;
  if(n.offer==='Device'&&!w.visited[location]&&!d.kantoStory.roads['route-16']&&!d.kantoStory.roads['route-12'])continue;
  if(w.location===location||KW.canReach(game,KW.byId.get(location),true))return location;
 }
 return null;
}

// Each opponent owns its wait. A league run has one entry id including late losses.
function restoreRetries(d){
 // Old saves only remembered the party that lost. Start one finite wait for
 // each such opponent without replaying historical wins or counting a new loss.
 for(const id of Object.keys(d.storyLosses||{})){
  if(!Object.hasOwn(d.storyRetries||{},id))(d.storyRetries||={})[id]=d.challengeDefeats?.[id]||1;
 }
 delete d.storyLosses;
}
function rememberLoss(game,battle,abandoned=false){
 if(!battle||battle.activityTrainer||(!battle.storyId&&battle.kind!=='trainer')||battle.retryRecorded)return;
 const id=game.challengeAssistId(battle);
 if(id==null||id==='tutorial-green'||id==='j-rival-0')return;
 battle.retryRecorded=true;
 const d=game.data,wait=d.storyRetries||={};
 // Abandoning or drawing a match must not count as a defeat or trigger a
 // free immediate loop. Preserve any outstanding wait on a manual challenge.
 if(abandoned||battle.drawn){wait[id] ||= 1;return;}
 const counts=d.challengeDefeats||={};
 if(!battle.assistDefeatRecorded)counts[id]=Math.min(Number.MAX_SAFE_INTEGER,(counts[id]||0)+1);
 wait[id]=counts[id]||1;
 strategy.remember(d,id,battle);
}
function clearRetry(game,b){
 if(!b||b.activityTrainer||b===game.data.battle)return;
 const id=game.challengeAssistId(b);
 if(game.data.storyRetries){
  delete game.data.storyRetries[id];
  if(!Object.keys(game.data.storyRetries).length)delete game.data.storyRetries;
 }
 delete game.data.challengeDefeats?.[id];
 strategy.clear(game.data,id);
 if(game.challengeAssistCache?.id===id)delete game.challengeAssistCache;
}
function wildEnded(game,b){
 const waits=game.data.storyRetries;
 if(!waits||!b||b.kind!=='wild'||b.storyId||b.retryCounted||b!==game.data.battle)return;
 b.retryCounted=true;
 for(const id of Object.keys(waits))if(waits[id]>0)waits[id]--;
}
function kantoPending(d,id,location){
 if(Number.isInteger(id))return id===8?!d.champion:!d.badges.includes(data.bosses[id].id);
 if(id==='road-snorlax')return !d.kantoStory.roads[location];
 if(id==='safari-start')return !d.mobileStory.safari.completedAt&&(!d.mobileStory.safari.last?.returned||d.storyTravel?.enabled===true);
 return true;
}
function localIds(game){
 const d=game.data,johto=!!d.johtoUnlocked,location=(johto?d.johtoWorld:d.kantoWorld).location;
 const ids=johto?(johtoLocations.get(location)||[]).filter(id=>!J.done(game,id)&&(id!=='j-league'||!d.johto.champion)):
  [...(kantoLocations.get(location)||[]),...(kantoBattles[location]||[])].filter(id=>kantoPending(d,id,location));
 if(!johto&&location==='route-22'&&!d.badges.includes('brock')&&game.rivalProgress('rival-brock')?.state==='retry')ids.push('rival-brock');
 return ids;
}
function localRetry(game,ids){
 const waits=game.data.storyRetries;
 if(!waits)return;
 // A completed wait takes priority over later trainers in the same building.
 const retries=(ids||localIds(game)).filter(id=>Object.hasOwn(waits,id)&&game.canChallenge(id));
 return retries.find(id=>waits[id]===0)??retries[0];
}
function candidateActions(game){
 const d=game.data,johto=!!d.johtoUnlocked,w=johto?d.johtoWorld:d.kantoWorld;
 if(d.mobileStory.onboarding!=='done'||d.battle||d.pendingBattle||d.pendingChallenge||d.suspendedWild||
    d.trainerSequence||d.mobileStory.safari.trip||d.pendingActions.some(a=>['travel','world-pass'].includes(a.kind))||!w)return [];
 const checkpoint=w.blocked&&(johto?JW:KW).checkpoint(game);
 if(checkpoint?.canPass)return [{checkpoint}];
 if(d.storyTravel?.outing?.location===w.location&&!w.journey&&!w.blocked)return [];
 if(w.journey&&!w.blocked){
  // Do not cancel or rebuild a paid trip. A newly eligible local gift can
  // interrupt a story leg, but never a manual route or a pending rematch.
  if(!w.journey.storyAuto||d.storyTravel?.enabled===false||localRetry(game)!==undefined)return [];
  return localIds(game).filter(id=>transitRewards.has(id)&&game.canChallenge(id)).map(id=>({id}));
 }
 if(!johto&&!d.kantoStory?.mapAt&&K.modern(game))return [];
 const ids=localIds(game),retry=localRetry(game,ids);
 if(retry!==undefined)return d.storyRetries[retry]===0?[{id:retry}]:[];
 return ids.filter(id=>game.canChallenge(id)).map(id=>({id}));
}
function autoPage(scene){return scene?.mode==='dialogue'&&!scene.awaitChoice&&scene.next!=='close-recollection';}
function pageDuration(scene){return Math.min(3200,Math.max(1400,(scene.pages[scene.index]?.length||0)*55));}
function workPending(game){
 const scene=game.presentation();
 if(scene)return autoPage(scene);
 return candidateActions(game).length>0;
}
function tick(game,now){
 const scene=game.presentation();
 if(scene){
  if(!autoPage(scene)||now<scene.at+pageDuration(scene))return false;
  const index=scene.index;
  const changed=game.advanceScene(scene.id+':'+index,now);
  if(changed&&game.presentation()===scene)scene.at=now;
  return changed;
 }
 const d=game.data,w=d.johtoUnlocked?d.johtoWorld:d.kantoWorld;
 if(!game.storySafe(now)||w?.walk&&now<w.walk.at+w.walk.duration)return false;
 for(const {id,checkpoint} of candidateActions(game)){
  if(checkpoint){
   game.dialogue('checkpoint',checkpoint.name,checkpoint.sprite,checkpoint.pages,'story-pass:'+checkpoint.location,now);
   return true;
  }
  if(game.startChallenge(id,now))return true;
 }
 return false;
}
module.exports={tick,autoPage,workPending,rewardDestination,encounterDestination,restoreRetries,rememberLoss,clearRetry,wildEnded,localRetry,localIds};
