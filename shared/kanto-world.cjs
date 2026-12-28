'use strict';
// Geography is shared by both products. Story state remains the source of truth.
const habitats=require('./kanto-habitats.json');
const map=require('./kanto-map.json');
const walking=require('../desktop/map-walk.js');
const journey=require('./world-travel.cjs');
const steps=require('./step-travel.cjs');
const {merge,accessible,waterAccess}=require('./local-habitats.cjs');
const story=require('./kanto-journey.cjs');
const badges=['brock','misty','surge','erika','koga','sabrina','blaine','giovanni'];
// id, name, map x/y, required badges, local range, habitat, activity/card
const rows=[
 ['pallet','태초마을',2,11,0,2,5,'kanto-route-1'],
 ['route-1','1번도로',2,10,0,2,5,'kanto-route-1'],
 ['viridian','상록시티',2,8,0,3,7,'kanto-route-2','gym:7'],
 ['route-2','2번도로',2,6,0,3,7,'kanto-route-2'],
 ['forest','상록숲',2,4,0,4,10,'viridian-forest'],
 ['pewter','회색시티',2,3,0,4,10,'viridian-forest','gym:0'],
 ['route-3','3번도로',4,3,1,6,12,'kanto-route-3'],
 ['mt-moon','달맞이산',6,2,1,8,14,'mt-moon'],
 ['route-4','4번도로',8,2,1,8,14,'kanto-route-4'],
 ['cerulean','블루시티',10,2,1,8,14,'kanto-route-4','gym:1'],
 ['route-24','24번도로',10,1,1,8,14,'kanto-route-24'],
 ['route-25','25번도로',11,0,1,9,14,'kanto-route-25'],
 ['sea-cottage','이수재의 집',12,0,1,9,14,'kanto-route-25'],
 ['route-5','5번도로',10,3,2,10,16,'kanto-route-5'],
 ['route-6','6번도로',10,8,2,10,16,'kanto-route-6'],
 ['vermilion','갈색시티',10,9,2,10,16,'kanto-route-11','gym:2'],
 ['ss-anne','상트안느호',9,10,2,10,16,'ss-anne'],
 ['route-11','11번도로',12,9,2,11,16,'kanto-route-11'],
 ['diglett','디그다의 굴',3,4,2,10,30,'digletts-cave'],
 ['route-9','9번도로',13,2,3,15,21,'kanto-route-9'],
 ['rock-tunnel','돌산터널',14,3,3,15,21,'rock-tunnel'],
 ['route-10','10번도로',14,4,3,15,21,'kanto-route-10'],
 ['lavender','보라타운',14,5,3,15,21,'kanto-route-8'],
 ['tower','포켓몬타워',15,5,3,17,25,'pokemon-tower','rescue'],
 ['route-8','8번도로',13,5,3,15,21,'kanto-route-8'],
 ['route-7','7번도로',8,5,3,15,21,'kanto-route-7'],
 ['celadon','무지개시티',7,5,3,15,21,'celadon-city','gym:3'],
 ['route-12','12번도로',14,9,4,23,34,'kanto-route-12','road'],
 ['route-16','16번도로',5,5,4,23,34,'kanto-route-16','road'],
 ['route-13','13번도로',13,11,4,24,34,'kanto-route-13'],
 ['route-14','14번도로',11,12,4,24,34,'kanto-route-14'],
 ['route-15','15번도로',10,13,4,24,34,'kanto-route-15'],
 ['route-17','17번도로',4,8,4,24,34,'kanto-route-17'],
 ['route-18','18번도로',6,13,4,24,34,'kanto-route-18'],
 ['fuchsia','연분홍시티',8,13,4,24,34,'kanto-route-15','gym:4'],
 ['safari','사파리존',8,12,4,24,34,'kanto-route-15','safari'],
 ['saffron','노랑시티',10,5,5,26,32,'kanto-route-7','gym:5'],
 ['route-19','19번수로',6,15,6,28,34,'kanto-sea-route-19'],
 ['seafoam','쌍둥이섬',5,15,6,28,52,'seafoam-islands'],
 ['route-20','20번수로',4,15,6,28,34,'kanto-sea-route-20'],
 ['cinnabar','홍련섬',2,15,6,28,34,'cinnabar-island','gym:6'],
 ['mansion','포켓몬저택',1,15,6,28,40,'pokemon-mansion','mansion'],
 ['power-plant','무인발전소',15,4,6,28,52,'kanto-power-plant'],
 ['route-21','21번수로',2,13,7,30,36,'kanto-sea-route-21'],
 ['route-22','22번도로',0,8,0,3,7,'kanto-route-22'],
 ['route-23','23번도로',0,6,8,38,47,'kanto-route-23'],
 ['victory-road','챔피언로드',0,4,8,39,52,'kanto-victory-road-2'],
 ['indigo','석영고원',0,2,8,39,47,'kanto-victory-road-2','league'],
 ['cerulean-cave','블루시티 동굴',9,1,9,45,52,'cerulean-cave']
];
const places=rows.map(([id,name,x,y,stage,min,max,habitat,activity])=>({id,name,x,y,stage,min,max,habitat,activity:activity||null}));
const byId=new Map(places.map(p=>[p.id,p]));
const maximumLocalLevel=Math.max(...places.map(p=>p.max));
const townRoads={pallet:['route-1','route-21'],viridian:['route-1','route-2','route-22'],pewter:['route-2','route-3'],cerulean:['route-4','route-5','route-9','route-24'],vermilion:['route-6','route-11'],lavender:['route-8','route-10','route-12'],celadon:['route-7','route-16'],fuchsia:['route-15','route-18','route-19'],saffron:['route-5','route-6','route-7','route-8'],cinnabar:['route-20','route-21'],indigo:['route-23','victory-road']};
function sources(game,p){return [p,...(townRoads[p.id]||[]).map(id=>byId.get(id)).filter(q=>unlocked(game,q))];}
function habitat(game,p=current(game)){return merge([...new Set(sources(game,p).map(q=>q.habitat))].map(key=>accessible(habitats[key],waterAccess(game))));}
const roadPlaces=new Set(['route-13','route-14','route-15','route-17','route-18','fuchsia','safari']);
const links=[['pallet','route-1','viridian','route-2','forest','pewter','route-3','mt-moon','route-4','cerulean','route-9','rock-tunnel','route-10','lavender','route-8','route-7','celadon','route-16','route-17','route-18','fuchsia','route-15','route-14','route-13','route-12','route-11','vermilion','route-6','saffron','route-5','cerulean','route-24','route-25','sea-cottage'],['viridian','route-22','route-23','victory-road','indigo'],['fuchsia','route-19','seafoam','route-20','cinnabar','route-21','pallet'],['celadon','saffron','lavender'],['route-10','power-plant'],['forest','diglett','route-11'],['vermilion','ss-anne'],['fuchsia','safari'],['cinnabar','mansion'],['cerulean','cerulean-cave']];
function active(game){return !game.data.johtoUnlocked;}
function reachedStage(game){const order=story.modern(game)?story.order.map(i=>badges[i]):badges;return game.data.champion?9:order.findIndex(b=>!game.data.badges.includes(b))<0?8:order.findIndex(b=>!game.data.badges.includes(b));}
function roadOpen(game){return !!(game.data.trainingDevice?.snorlaxWonAt||game.data.trainingDevice?.legacyRoadAccess);}
function gate(game,id,point=map.points[id]){
 const rule=story.gate(game,id);if(!rule||!point)return rule;
 // The same road spans both sides of these caves. Its entrance is reachable
 // before the cave is cleared; only the onward side requires the exit result.
 if(id==='route-4'&&rule==='moon'&&point.x<=map.points['mt-moon'].x)return null;
 if(id==='route-10'&&rule==='tunnel'&&point.y<=map.points['rock-tunnel'].y)return null;
 if(id==='route-20'&&rule==='seafoam'&&point.x>=map.points.seafoam.x)return null;
 return rule;
}
function crossingGate(game,a,b){
 if(!story.modern(game)||game.data.kantoStory.roads?.['route-12']||!a||!b)return null;
 const p=map.points['route-12'];
 return a.x===p.x&&b.x===p.x&&Math.min(a.y,b.y)===p.y&&Math.max(a.y,b.y)===p.y+8?'snorlax12':null;
}
function unlocked(game,p,point){
 if(!p)return false;
 if(!story.modern(game))return reachedStage(game)>=p.stage&&(!roadPlaces.has(p.id)||roadOpen(game))&&(p.id!=='tower'||!!game.data.mobileStory?.scopeObtainedAt);
 const stage=p.id==='saffron'?4:p.id==='route-21'?6:p.stage;
 return reachedStage(game)>=stage&&!gate(game,p.id,point);
}
function reason(game,p){
 if(unlocked(game,p))return '';
 if(story.modern(game)&&story.gate(game,p.id))return story.gateText[story.gate(game,p.id)];
 if(p.stage>reachedStage(game))return '앞선 체육관을 통과하면 갈 수 있어요.';
 if(roadPlaces.has(p.id))return '길을 막는 잠만보를 해결해야 해요.';
 return '이곳을 탐험할 방법을 먼저 찾아야 해요.';
}
function init(game,now=Date.now()){
 if([1,2,3,4].includes(game.data.kantoWorld?.revision)&&byId.has(game.data.kantoWorld.location)){
  const s=game.data.kantoWorld;
  if(s.revision<4){if(s.journey)s.journey.revalidate=true;if(s.blocked)s.blocked.revalidate=true;s.revision=4;}
  journey.init(s,game.random);return s;
 }
 const defaults=['route-1','route-3','route-5','route-9',roadOpen(game)?'route-15':'route-12','saffron','route-19','route-21','route-23','cerulean-cave'];
 const location=defaults[reachedStage(game)];
 game.data.kantoWorld={revision:4,location,visited:{[location]:now}};journey.init(game.data.kantoWorld,game.random);return game.data.kantoWorld;
}
function current(game){return byId.get(init(game).location);}
function range(game,p=current(game)){
 const nearby=sources(game,p),max=Math.min(Math.max(...nearby.map(q=>q.max)),game.wildLevelCap());return {min:Math.min(...nearby.map(q=>q.min),max),max};
}
function options(game,p=current(game)){
 const levels=range(game,p);
 return {habitat:habitat(game,p),minimumEncounterLevel:levels.min,maximumLevel:levels.max};
}
function position(game){const state=init(game);return state.position||map.points[state.location];}
function validPosition(id,point){return !point||point.x===map.points[id]?.x&&point.y===map.points[id]?.y||map.roads.some(p=>p.place===id&&p.x===point.x&&p.y===point.y);}
function status(game,id,point){
 if(story.modern(game)&&!game.data.kantoStory.mapAt&&!game.guiding)return {state:'invalid',reason:'타운맵을 받기 전에는 정해진 길로 모험해요.'};
 if(!active(game))return {state:'invalid',reason:'지금 모험 중인 지방에서 장소를 선택해 주세요.'};
 const p=byId.get(id);if(!p)return {state:'invalid',reason:'갈 수 없는 장소예요.'};
 if(!validPosition(id,point))return {state:'invalid',reason:'지도에 표시된 길을 선택해 주세요.'};
 const target=point||map.points[id],here=position(game);
 if(init(game).journey?.destination===id&&journey.same(init(game).journey.position,target)&&!flightPlan(game,id,target))return {state:'done',reason:'이곳으로 모험하고 있어요.'};
 if(current(game).id===id&&here.x===target.x&&here.y===target.y&&!init(game).blocked&&!init(game).journey)return {state:'done',reason:'지금 탐험 중이에요.'};
 if(game.data.mobileStory?.safari?.trip)return {state:'waiting',reason:'사파리 탐험을 마치면 이동해요.'};
 return null;
}
function routeOptions(game,state,id,to){
 // Imported players can already stand beyond a newly enforced story gate.
 // Let them return through the same blocked area to an open road, while a
 // destination behind that unfinished gate still remains inaccessible.
 const from=state.position||map.points[state.location];
 const retreat=new Set(),owner=map.roads.find(c=>journey.same(c,from))?.place;
 const missing=new Set([story.gate(game,state.location),story.gate(game,owner)].filter(Boolean));
 if(missing.size&&unlocked(game,byId.get(id))){for(const p of (walking.route(map,from,to)||[]).slice(1)){const place=map.roads.find(c=>journey.same(c,p)).place;if(unlocked(game,byId.get(place)))break;if(!missing.has(story.gate(game,place)))break;retreat.add(place);}}
 const forest=story.modern(game)&&!story.trainersDone(game,'forest-path');
 const passesForest=forest&&(walking.route(map,from,to)||[]).some(p=>journey.same(p,map.points.forest));
 // The forest shares a road cell on the town map, but its ordinary opponents
 // are part of passing through. Visiting it adds no distance or manual event.
 const routeMap=passesForest?{...map,transits:[{location:'forest',...map.points.forest}]}:map;
 const open=(place,point)=>(unlocked(game,byId.get(place),point)||retreat.has(place)||place==='pewter'&&passesForest&&story.gate(game,place)==='forest'||place==='saffron'&&id!=='saffron'&&game.data.badges.includes('misty'))&&(!['route-23','victory-road','indigo'].includes(place)||!!state.leaguePass);
 return {routeMap,open,cross:(a,b)=>!crossingGate(game,a,b)};
}
function travel(game,id,now,point,allowDetour=false){
 if(!byId.has(id)||!active(game)||!validPosition(id,point)||game.data.battle||game.data.suspendedWild||story.modern(game)&&!game.data.kantoStory.mapAt&&!game.guiding)return false;
 const state=init(game,now),to=point||map.points[id],{routeMap,open,cross}=routeOptions(game,state,id,to);
 return journey.move(game,state,routeMap,id,to,open,byId.get(id).name,now,cross,allowDetour);
}
function distance(game,p,allowDetour=false){
 const state=init(game);
 if(state.location===p.id)return 0;
 if(story.modern(game)&&!game.data.kantoStory.mapAt||!unlocked(game,p))return Infinity;
 const to=map.points[p.id],{routeMap,open,cross}=routeOptions(game,state,p.id,to);
 if(!open(p.id,to))return Infinity;
 const result=journey.plan(routeMap,position(game),to,open,cross,allowDetour);
 return result&&!result.blocked?result.path.length-1:Infinity;
}
// Only player-selected destinations can draw from the movement wallet. Keep
// story planning, checkpoints and the recorded walk independent of flight.
function flightAvailable(game){
 return game.platform==='mobile'&&active(game)&&!!game.data.kantoStory?.mapAt&&
  story.done(game,'k-flight')&&game.data.mapTravel?.bank>=steps.cost;
}
function flightPlan(game,id,point,walkingCost){
 if(!flightAvailable(game)||!byId.has(id)||!validPosition(id,point))return null;
 const state=init(game),to=point||map.points[id];
 if(!unlocked(game,byId.get(id),to))return null;
 if(walkingCost===undefined){
  const opts=routeOptions(game,state,id,to);
  const walk=journey.plan(opts.routeMap,position(game),to,opts.open,opts.cross);
  // A checkpoint on a skipped road doesn't close an earned landing. The
  // destination and every crossing after landing must still be open.
  walkingCost=walk&&!walk.blocked&&opts.open(id,to)?walk.path.length-1:Infinity;
 }
 if(walkingCost<=1)return null;
 let best=null;
 for(const city of places){
  if(!city.activity?.startsWith('gym:')||!game.data.badges.includes(badges[Number(city.activity.slice(4))])||!unlocked(game,city))continue;
  const from=map.points[city.id],limit=best?.cost??walkingCost;
  // Lower bound only. Compare actual traversable cells, including the landing.
  if(1+(Math.abs(from.x-to.x)+Math.abs(from.y-to.y))/8>=limit)continue;
  const landing={location:city.id,position:from,leaguePass:state.leaguePass};
  const {routeMap,open,cross}=routeOptions(game,landing,id,to);
  if(!open(id,to))continue;
  const leg=journey.plan(routeMap,from,to,open,cross);
  if(!leg||leg.blocked||leg.path.length>=limit)continue;
  best={city:city.id,name:city.name,cost:leg.path.length,routeMap,leg,to};
 }
 return best;
}
function manualDistance(game,p){
 const walk=distance(game,p);
 return flightPlan(game,p.id,undefined,walk)?.cost??walk;
}
function fly(game,id,point,now){
 if(game.data.battle||game.data.suspendedWild||game.data.mobileStory?.safari?.trip)return false;
 const plan=flightPlan(game,id,point);
 if(!plan)return false;
 const state=init(game);
 steps.land(game,state,plan.city,map.points[plan.city],now);
 game.log('공중날기로 '+plan.name+'에 도착했다!','travel',null,now);
 if(plan.leg.path.length===1){
  state.location=id;state.visited[id] ||= now;
  steps.bankRemainder(game);return true;
 }
 // Only the real ground leg goes through ordinary encounters and debits.
 steps.start(game,state,plan.routeMap,plan.leg,id,plan.to,byId.get(id).name,now);
 steps.useBank(game,true);
 return true;
}
function canReach(game,p,allowDetour=false){return Number.isFinite(distance(game,p,allowDetour));}
function advance(game,now){
 const s=init(game),old=s.journey,block=old?.blocked||s.blocked;
 const newlyOpen=old?.blocked&&unlocked(game,byId.get(block.checkpoint),block.gatePosition)&&!crossingGate(game,block.edgeFrom,block.gatePosition)&&(!['route-23','victory-road','indigo'].includes(block.checkpoint)||s.leaguePass);
 if(old?.revalidate||s.blocked?.revalidate||newlyOpen){
  if(!journey.ready(game,now))return false;
  if(!travel(game,old?.destination||block.location,now,old?.position||block.position,!!(old||block).storyAuto))return false;
  if(s.journey?.mode==='steps'&&old){s.journey.bankCells=Math.min(old.bankCells||0,s.journey.segments.filter(p=>!p.arrival).length);s.journey.bankLeg=!!old.bankLeg;if(old.departFrom===s.location)s.journey.departFrom=old.departFrom;}
  return true;
 }
 return journey.advance(game,s,now);
}
function checkpoint(game){
 const state=init(game),block=state.blocked;if(!block)return null;
 const p=byId.get(block.checkpoint),destination=byId.get(block.location);if(!p||!destination)return null;
 const league=['route-23','victory-road','indigo'].includes(p.id),road=roadPlaces.has(p.id)&&!roadOpen(game),rule=story.modern(game)&&(crossingGate(game,block.edgeFrom,block.gatePosition)||gate(game,p.id,block.gatePosition)),ready=!rule&&unlocked(game,p,block.gatePosition)&&unlocked(game,destination,block.position);
 // The bridge incident already has its own local card. Do not invent a second
 // guide or advertise the encounter through a checkpoint popup.
 if(story.modern(game)&&(p.id==='forest'&&!rule||rule==='late-rival'||rule==='bridge'))return null;
 if(rule==='drink')return {...block,name:'노랑시티 경비원',sprite:'overworld:gate-guard',pages:game.data.kantoWorld.visited.celadon&&game.data.mobileStory.rescue.completedAt?['목이 말라서 꼼짝하기 싫군요…… 어? 음료수를 주시겠다고요?','무지개시티에서 사 둔 음료수를 건넸다.','정말 고맙습니다! 다른 경비원들에게도 나눠 주죠. 이제 지나가셔도 좋습니다.']:['잠깐! 지금은 지나갈 수 없습니다.','경비원은 목이 마른 듯 지쳐 보인다.'],canPass:!!game.data.kantoWorld.visited.celadon&&!!game.data.mobileStory.rescue.completedAt,destination:destination.name};
 if(rule)return {...block,name:rule.startsWith('snorlax')?'길을 막는 잠만보':rule==='aide'?'터널 입구의 안내원':p.name+' 안내원',sprite:rule.startsWith('snorlax')?'pokemon:143':rule.includes('rival')?'overworld:gate-guard':'j-sage',pages:[story.gateText[rule]],canPass:false,destination:destination.name,nearby:rule.startsWith('snorlax')?'snorlax-road':null};
 let name=p.id==='saffron'?'노랑시티 경비원':p.name+' 안내원',sprite=p.id==='saffron'?'overworld:gate-guard':'gentleman',pages;
 if(league){name='포켓몬리그 경비원';sprite='overworld:gate-guard';const earned=badges.filter(b=>game.data.badges.includes(b));pages=['포켓몬리그로 향하는 트레이너인가요? 배지를 확인하겠습니다.',...earned.map(id=>require('../desktop/pokemon.cjs').data.bosses.find(b=>b.id===id).badge+'를 확인했습니다.'),ready?'모든 배지를 확인했습니다. 챔피언로드로 가셔도 좋습니다.':'아직 확인하지 못한 배지가 있습니다. 체육관에서 실력을 증명하고 돌아오세요.'];}
 else if(road){name='길을 막는 잠만보';sprite='pokemon:143';pages=['커다란 포켓몬이 길 한가운데 잠들어 있다.','아무리 불러도 일어나지 않는다. 깨울 방법을 찾아보자.'];}
 else if(p.id==='tower'){name='포켓몬타워의 주민';pages=['탑 안에서 정체를 알 수 없는 기척이 느껴져요.','보이지 않는 존재를 확인할 방법이 필요하겠어요.'];}
 else {const required=badges[Math.max(0,p.stage-1)],boss=require('../desktop/pokemon.cjs').data.bosses.find(b=>b.id===required);pages=ready?['길이 열렸어요. 조심히 다녀오세요.']:[boss?'이 앞은 조금 더 준비가 필요한 길이에요. '+boss.badge+'를 보여 주시겠어요?':'지금은 이 길로 들어갈 수 없어요.'];}
 return {...block,name,sprite,pages,canPass:ready,destination:destination.name,nearby:road?'snorlax-road':null};
}
function passageStatus(game,id){const b=checkpoint(game);return !b||b.location!==id?{state:'invalid',reason:'이곳에 확인할 길목이 없어요.'}:!b.canPass?{state:'invalid',reason:'아직 이 길을 지나갈 수 없어요.'}:null;}
function pass(game,id,now){if(passageStatus(game,id))return false;const state=init(game),block=state.blocked;if(story.modern(game)&&story.gate(game,block.checkpoint)==='drink'){game.data.kantoStory.drinkAt=now;game.log('무지개시티에서 사 둔 음료수를 경비원에게 건넸다. 노랑시티의 길이 열렸다.','story',null,now);}state.leaguePass ||= ['route-23','victory-road','indigo'].includes(block.checkpoint);game.log(checkpoint(game).name+'에게 통행을 확인받았다.','gate',null,now);return travel(game,id,now,block.position);}
function snapshot(game,now=Date.now()){
 const guidance=require('./story-notices.cjs').kanto(game);
 const state=init(game),here=current(game),levels=range(game);
 const selected=game.data.pendingActions?.find(a=>['travel','world-pass'].includes(a.kind));
 return {active:active(game),flightAvailable:flightAvailable(game),location:here.id,name:here.name,levels,map,facilities:require('./known-facilities.cjs')(state),manualTravel:!story.modern(game)||!!game.data.kantoStory.mapAt,...journey.snapshot(state,game.random),...(game.platform==='mobile'&&(!story.modern(game)||game.data.kantoStory.mapAt)?require('./step-travel.cjs').snapshot(game,state):{}),position:position(game),checkpoint:checkpoint(game),facing:state.walk?walking.frame(state.walk,state.walk.at+state.walk.duration).direction:'down',walk:active(game)&&state.walk&&now<state.walk.at+state.walk.duration?state.walk:null,pending:selected?.location||null,places:places.map(p=>({id:p.id,guidance:guidance.has(p.id),name:p.name,x:p.x,y:p.y,activity:p.activity,open:unlocked(game,p),visited:!!state.visited[p.id],current:p.id===here.id,levels:range(game,p),reason:reason(game,p)})),links};
}
function locationsFor(id){return places.filter(p=>[p,...(townRoads[p.id]||[]).map(id=>byId.get(id))].some(q=>(habitats[q.habitat]||[]).some(h=>h.id===id)));}
module.exports={places,byId,maximumLocalLevel,links,townRoads,habitat,active,init,current,range,options,status,travel,snapshot,unlocked,locationsFor,distance,manualDistance,flightAvailable,flightPlan,fly,canReach,position,checkpoint,passageStatus,pass,advance,encounterEnded:(game,b)=>journey.encounterEnded(init(game),b,game.random)};
