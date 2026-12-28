'use strict';
// Select destinations from confirmed progress. Story actions use the same
// local challenge and passage rules as player requests.
const K=require('./kanto-journey.cjs'),J=require('./johto.cjs');
const KW=require('./kanto-world.cjs'),JW=require('./johto-world.cjs');
const actions=require('./story-actions.cjs');
const dex=require('./dex-travel.cjs');
const steps=require('./step-travel.cjs');
function opponentLabel(id){
 if(id===8||id==='j-league')return '리그';
 if(Number.isInteger(id)||/gym/.test(id)||['gym','kanto-gym'].includes(J.nodes.get(id)?.type))return '체육관';
 if(/rival|tutorial-green/.test(id))return '라이벌전';
 if(/silph/.test(id)||K.nodes.get(id)?.originalLocation==='silph')return '실프주식회사';
 if(id==='road-snorlax'||J.nodes.get(id)?.type==='wild')return '특별한 만남';
 if(/rocket|hideout/.test(id))return '로켓단';
 return '트레이너전';
}
function activity(g,now){
 const d=g.data,w=state(g),b=d.battle;
 if(!w)return '';
 if(d.mobileStory?.safari?.trip)return '사파리 탐험 중';
 if(b?.kind==='trainer'||b?.storyId||b?.johtoId){
  const label=opponentLabel(g.challengeAssistId(b));
  if(label==='실프주식회사')return label+' 공략 중';
  if(label==='특별한 만남')return label+' 진행 중';
  if(label==='트레이너전')return (g.battleBoss(b)?.name||'트레이너')+' 상대 중';
  return label+' 도전 중';
 }
 if(g.presentation())return g.presentation().awaitChoice?'선택 대기 중':'대화 중';
 if(d.pendingChallenge)return opponentLabel(d.pendingChallenge.index)+' 도전 대기 중';
 if(d.storyTravel?.outing?.location===w.location&&!w.journey&&!w.blocked&&!d.pendingActions.some(a=>a.kind==='travel')){
  const training=d.storyTravel.outing.kind==='training';
  if(dex.lead(g)===null)return training?'훈련할 동료를 출전시켜 주세요':'출현 조건을 만족하는 동료가 필요해요';
  return training?'동료 훈련 중':'포켓몬 탐색 중';
 }
 if(d.storyRetries&&!d.storyTravel?.outing){
  const ids=actions.localIds(g);
  const id=actions.localRetry(g,ids)??ids.find(id=>Object.hasOwn(d.storyRetries,id));
  if(id!==undefined){
   const remaining=d.storyRetries[id],total=Math.max(1,remaining,d.challengeDefeats?.[id]||0);
   return opponentLabel(id)+' 재도전 대기 ('+(total-remaining)+'/'+total+')';
  }
 }
 if(w.blocked)return '통행 대기 중';
 const path=w.journey,queued=d.pendingActions.find(a=>a.kind==='travel');
 if(queued)return '이동 예약 중';
 if(path){
  const moving=w.walk&&now<w.walk.at+w.walk.duration;
  if(!moving&&path.mode==='steps'&&path.segments[path.index]&&!path.segments[path.index].arrival&&
     !steps.bankActive(g)&&(d.mapTravel?.credit||0)<steps.cost)return '이동 대기 중';
  const name=path.name||g.travelName(path.destination);
  if(name){
   const end=(name.charCodeAt(name.length-1)-44032)%28;
   return name+(end>0&&end!==8?'으로':'로')+' 이동 중';
  }
 }
 return d.storyTravel?.outing?.kind==='training'?'동료 훈련 중':'포켓몬 탐색 중';
}
function kantoStages(g){
 const d=g.data,s=d.kantoStory,m=d.mobileStory,w=d.kantoWorld;
 if(!s?.mapAt||m.onboarding!=='done')return [];
 const done=id=>K.done(g,id),badge=id=>d.badges.includes(id);
 return [
  ['pewter',badge('brock')],['mt-moon',K.cases.find(c=>c.id==='moon-path').entries.every(done)],['cerulean',badge('misty')],
  ['route-24',done('k-bridge-rocket')],['sea-cottage',done('k-bill')],['cerulean',done('k-robber')],
  // The ship has no land encounters to train after a loss. Stop at the
  // fishing guru first, including for old saves already stranded aboard.
  ['vermilion',done('k-captain')||done('k-fishing-rod')||!!s.items?.['fishing-rod']],
  ['ss-anne',done('k-captain')],['vermilion',badge('surge')],['diglett',!!w.visited.diglett],
  ['route-2',done('k-aide')],['rock-tunnel',K.trainersDone(g,'tunnel-path')],
  ['tower',done('k-tower-visit')||!!m.scopeObtainedAt||!!m.rescue.completedAt],
  ['celadon',badge('erika')&&!!m.scopeObtainedAt],['tower',!!m.rescue.completedAt],
  ['saffron',!!s.drinkAt&&!!m.silph.completedAt&&badge('sabrina')],
  ['route-16',!!s.roads['route-16']],['fuchsia',badge('koga')],['safari',!!m.safari.completedAt],
  ['seafoam',done('k-seafoam-2')],['mansion',!!m.mansion.completedAt],['cinnabar',badge('blaine')],
  ['viridian',badge('giovanni')],['route-22',['won','completed'].includes(g.rivalProgress('rival-league')?.state)],
  ['route-23',!!w.leaguePass],['victory-road',K.trainersDone(g,'victory-path')],
  ['indigo',!!d.champion]
 ];
}
function kantoGoal(g){return kantoStages(g).find(([,done])=>!done)?.[0]||null;}
const johtoOrder=[
 'j-sprout','j-falkner','j-well-boss','j-bugsy','j-ilex','j-whitney','j-sudowoodo','j-burned','j-morty',
 'j-kimono-4','j-lighthouse','j-chuck','j-medicine','j-amphy','j-jasmine','j-red-gyarados','j-generator-3',
 'j-pryce','j-radio-final','j-ice-path','j-clair','j-dragon-den','j-victory-road','j-league-lance',
 'j-ship','j-k-surge','j-k-sabrina','j-power-return','j-k-misty','j-k-erika','j-k-janine','j-k-snorlax',
 'j-k-brock','j-k-blaine','j-k-blue','j-red'
];
function johtoGoal(g){
 const id=johtoOrder.find(id=>!J.done(g,id));
 return id==='j-league-lance'?'j-k-indigo':id?JW.locationFor(id):null;
}
function goal(g){return g.data.johtoUnlocked?johtoGoal(g):kantoGoal(g);}
function destination(g){return actions.rewardDestination(g)||actions.encounterDestination(g)||goal(g);}
function state(g){return g.data.johtoUnlocked?g.data.johtoWorld:g.data.kantoWorld;}
function enabled(g){return g.data.storyTravel?.enabled!==false;}
function progressKey(g,target){
 const d=g.data,k=d.kantoStory,m=d.mobileStory;
 return JSON.stringify([target,d.badges,d.champion,k?.cleared,k?.roads,k?.drinkAt,m.scopeObtainedAt,
  m.rescue.completedAt,m.silph.completedAt,m.safari.completedAt,m.mansion.completedAt,d.johto?.cleared]);
}
function withStoryTravel(Base){return class StoryTravel extends Base{
 constructor(saved={},now=Date.now(),options={}){
  super(saved,now,options);
  // Discard only the old training bonus, preserving defeat counts and saved parties.
  delete this.data.rematchTraining;
  actions.restoreRetries(this.data);
  // Let an existing trip finish before choosing the following story destination.
  this.data.storyTravel ||= {enabled:options.storyAuto!==false};
  this.finishTraining(now);
 }
 finishTraining(now){
  const trip=this.data.storyTravel?.outing;
  if(trip?.kind==='training'){
   const member=this.data.owned[trip.id];
   if(!member||member.level>=100)dex.stop(this,now);
  }
 }
 gainXp(uid,gained,now){
  const result=super.gainXp(uid,gained,now);
  this.finishTraining(now);
  return result;
 }
 resetSeason(now){super.resetSeason(now);this.data.storyTravel={enabled:true};delete this.data.storyLosses;this.autoTravelAttempt=null;}
 automaticStoryTick(now=Date.now()){
  // An unanswered choice cannot complete itself. Match cold season rollover
  // without selecting a reward or interrupting an unresolved battle.
  const d=this.data;
  if(this.presentation()?.awaitChoice&&!d.battle&&!d.pendingBattle&&this.seasonDue(now)&&now>=this.nextTick&&now>=d.switchUntil){
   this.resetSeason(now);return true;
  }
  return actions.tick(this,now);
 }
 storyWorkPending(){return actions.workPending(this);}
 storyRetryReady(){
  const d=this.data;
  if(!d.storyRetries||d.battle||d.pendingBattle||this.presentation())return false;
  const id=actions.localRetry(this);
  return id!==undefined&&d.storyRetries[id]===0&&this.storyWorkPending();
 }
 automaticStoryScene(){const s=this.presentation();return actions.autoPage(s)?{...s,autoAdvance:true}:s;}
 advanceScene(key,now=Date.now()){
  const scene=this.presentation(),prefix='story-pass:';
  if(scene?.next?.startsWith(prefix)&&key===scene.id+':'+scene.index&&scene.index===scene.pages.length-1){
   this.data.mobileStory.scene=null;
   require('./adventure-records.cjs').remember(this,scene,now);
   return this.requestAction('world-pass',scene.next.slice(prefix.length),now);
  }
  return super.advanceScene(key,now);
 }
 endChallenge(won,now){
  if(!won)actions.rememberLoss(this,this.data.battle,this.abandoningChallenge);
  return super.endChallenge(won,now);
 }
 abandon(now=Date.now()){
  const battle=this.data.battle;let ok;
  this.abandoningChallenge=true;
  try{ok=super.abandon(now);}finally{this.abandoningChallenge=false;}
  if(ok)actions.rememberLoss(this,battle,true);
  return ok;
 }
 // Release only the opponent whose victory actually committed. A league
 // keeps the same battle object until its final result is acknowledged.
 finishTrainerWin(now){
  const b=this.data.battle,result=super.finishTrainerWin(now);
  actions.clearRetry(this,b);return result;
 }
 finishJohtoWin(now){
  const b=this.data.battle,result=super.finishJohtoWin(now);
  if(result)actions.clearRetry(this,b);return result;
 }
 completeRival(won,now){
  const b=this.data.battle,result=super.completeRival(won,now);
  if(won)actions.clearRetry(this,b);return result;
 }
 defeatOpponent(now,captured=false){
  const b=this.data.battle,result=super.defeatOpponent(now,captured);
  if(b?.kind==='wild'&&b.storyId)actions.clearRetry(this,b);
  const outing=this.data.storyTravel?.outing;
  if(captured&&outing?.kind==='habitat'&&this.isOrdinaryWild(b)&&b.foe.id===outing.id)dex.stop(this,now);
  return result;
 }
 onWildEnd(b,now){
  actions.wildEnded(this,b);
  return super.onWildEnd(b,now);
 }
 newWild(now){
  const uid=dex.lead(this);
  if(uid===null)return false;
  if(uid!==undefined)this.data.activeId=uid;
  const result=super.newWild(now);
  if(result!==false||actions.localRetry(this)===undefined)return result;
  // A training outing uses only an accessible neighbouring habitat. Keep
  // the story anchor, route credit and visits intact for the return.
  const w=state(this),johto=!!this.data.johtoUnlocked,world=johto?JW:KW;
  const area=w.location,prefix=area.startsWith('j-k-')?'j-k-':'';
  const nearby=new Set();
  if(!johto||prefix){
   for(const path of KW.links)for(let i=0;i<path.length;i++){
    if(prefix+path[i]!==area)continue;
    for(const id of [path[i-1],path[i+1]])if(id)nearby.add(prefix+id);
   }
  }else for(const id of JW.townRoads[area.slice(2)]||[])nearby.add('j-'+id);
  for(const id of nearby){
   const place=world.byId.get(id);
   if(!place||!world.canReach(this,place))continue;
   if(super.newWild(now,this.wildOptions(place))!==false){
    this.data.battle.trainingArea=id;
    return true;
   }
  }
  return false;
 }
 snapshot(now=Date.now()){
  const s=super.snapshot(now),id=this.data.battle?.trainingArea;
  const place=id&&(this.data.johtoUnlocked?JW:KW).byId.get(id);
  if(place)s.location={id,name:place.name};
  s.activity=activity(this,now);
  return s;
 }
 unlockJohto(now=Date.now(),ids){const ok=super.unlockJohto(now,ids);if(ok){this.data.storyTravel={enabled:true};this.autoTravelAttempt=null;}return ok;}
 advanceTravel(now){
  const w=state(this),automatic=(w?.journey||w?.blocked)?.storyAuto;
  const changed=super.advanceTravel(now);
  // A replan can replace the journey, and arrival can replace it with a
  // checkpoint. Preserve who requested the route across both transitions.
  if(changed&&automatic){
   const next=w.journey||w.blocked;
   if(next)next.storyAuto=true;
  }
  return changed;
 }
 passCheckpoint(id,now){
  const w=state(this),automatic=w?.blocked?.storyAuto;
  const passed=super.passCheckpoint(id,now);
  if(passed&&automatic&&w.journey){
   w.journey.storyAuto=true;
   if(!enabled(this))this.stopStoryJourney(w);
  }
  return passed;
 }
 stopStoryJourney(w){
  if(!w?.journey?.storyAuto)return;
  w.journey=null;
  if(this.platform==='mobile')require('./step-travel.cjs').bankRemainder(this);
 }
 storyTravelTick(now){
  const d=this.data,w=state(this);
  if(!enabled(this)||!w||!this.storySafe(now)||d.suspendedWild||d.trainerSequence||d.mobileStory.safari.trip||this.hasTravelConflict(now)||w.journey||w.walk&&now<w.walk.at+w.walk.duration)return false;
  // A fast-forwarded result can make the current NPC ready between ticks.
  // Do not let the travel planner win that race.
  if(actions.workPending(this))return false;
  const target=destination(this);
  // Stay for a local rematch even if the normal itinerary points elsewhere.
  // Preserve the existing recovery trip for an old save stranded aboard.
  if(!(w.location==='ss-anne'&&target==='vermilion')&&actions.localRetry(this)!==undefined)return false;
  // A migrated save may already stand inside an unchecked entrance. Restore
  // its local checkpoint rather than waiting forever with no passage action.
  const checkpoint=!d.johtoUnlocked&&!w.blocked&&(target==='saffron'&&!d.kantoStory.drinkAt||target==='route-23'&&!w.leaguePass);
  if(!target||w.location===target&&!checkpoint)return false;
  const key=progressKey(this,target);if(key===this.autoTravelAttempt)return false;
  this.autoTravelAttempt=key;
  const steps=require('./step-travel.cjs'),before=steps.hasIntent(this);
  const started=d.johtoUnlocked?this.travelTo(target,now):KW.travel(this,target,now,undefined,true);
  if(!started)return false;
  if(w.journey)w.journey.storyAuto=true;
  if(this.platform==='mobile')steps.beginIntent(this,before);
  return true;
 }
 controlTick(now=Date.now()){return super.controlTick(now)||this.storyTravelTick(now);}
 tick(now=Date.now()){return this.storyTravelTick(now)||super.tick(now);}
 requestAction(kind,value,now=Date.now()){
  if(kind==='dex-travel')return dex.start(this,value,now);
  if(kind==='dex-stop')return dex.stop(this,now);
  if(kind==='story-travel'){
   if(this.data.storyTravel?.outing)dex.stop(this,now,value===true);
   const on=value===true,w=state(this);this.data.storyTravel={enabled:on};this.autoTravelAttempt=null;
   if(!on)this.stopStoryJourney(w);
   return true;
  }
  const ok=super.requestAction(kind,value,now);
  if(ok&&kind==='travel'){
   const destination=typeof value==='string'?value:value?.location;
   if(this.data.storyTravel?.outing?.location!==destination)this.data.storyTravel={enabled:false};
   this.autoTravelAttempt=null;
  }
  return ok;
 }
 trainingGround(uid){return dex.trainingGround(this,uid);}
 cancelAction(id,now=Date.now(),reason){
  const d=this.data,trip=d.storyTravel?.outing;
  const travel=trip&&d.pendingActions.find(a=>a.id===Number(id)&&a.kind==='travel'&&a.location===trip.location);
  const ok=super.cancelAction(id,now,reason);
  if(ok&&travel&&reason!=='새 선택으로 변경')dex.stop(this,now);
  return ok;
 }
 panelState(now=Date.now()){
  const s=super.panelState(now),key=this.data.johtoUnlocked?'johtoWorld':'kantoWorld',w=s[key];
  dex.attach(this,s);
  if(w)w.storyTravel={enabled:enabled(this),complete:!destination(this),available:!!this.data.johtoUnlocked||!!this.data.kantoStory?.mapAt,
   ...(s.outing?{outing:{...s.outing,name:this.travelName(s.outing.location)}}:{})};
  return s;
 }
};}
module.exports={withStoryTravel,goal,kantoGoal,kantoStages,johtoGoal,johtoOrder};
