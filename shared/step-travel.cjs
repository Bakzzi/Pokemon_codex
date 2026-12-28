'use strict';
// Mobile map distance is independent of battle activity and lock-time credits.
const walking=require('../desktop/map-walk.js'),cost=6000;
// One cell always costs 6,000 internal units. Previously earned balances and
// in-flight reservations never change when the permanent dex reaches a tier.
const touchesPerCell=1000;
function touchPrice(game){
 const n=game.experienceBoost().count;
 return n>=251?400:n>=151?500:n>=100?600:n>=50?750:touchesPerCell;
}
const actionsPerResource=10,bankLimit=20;
const friendship=require('./friendship.cjs');
const valid=n=>Number.isSafeInteger(n)&&n>=0;
function world(game){return game.data.johtoUnlocked?game.data.johtoWorld:game.data.kantoWorld;}
function hasIntent(game){return !!world(game)?.journey||game.data.pendingActions?.some(a=>['travel','world-pass'].includes(a.kind));}
const count=n=>valid(n)?n:0;
function migrateAccount(game){
 const a=game.data.mapTravel;
 if(game.platform!=='mobile'||!a||a.cellCost===cost)return;
 const scaled=n=>Math.min(Number.MAX_SAFE_INTEGER,count(n)*3);
 a.bank=scaled(a.bank);a.credit=scaled(a.credit);a.cellCost=cost;
}
function bankRemainder(game){
 const a=game.data.mapTravel;if(!a)return false;
 const credit=count(a.credit);
 a.bank=Math.min(Number.MAX_SAFE_INTEGER,count(a.bank)+credit);a.credit=0;
 return convertOverflow(game)||credit>0;
}
function beginIntent(game,previous){if(game.platform==='mobile'&&!previous&&hasIntent(game))bankRemainder(game);}
function observe(game,total,day){
 if(game.platform!=='mobile'||!valid(total))return false;
 const saved=game.data.mapTravel;
 const previous=count(saved?.touchesObserved);
 if(total<previous)return false;
 const delta=total===previous?0:(total-previous)*(cost/touchPrice(game));
 const moving=hasIntent(game),credit=moving?Math.min(Number.MAX_SAFE_INTEGER,count(saved?.credit)+delta):0;
 const bank=Math.min(Number.MAX_SAFE_INTEGER,count(saved?.bank)+(moving?0:count(saved?.credit)+delta));
 if(saved?.touchesObserved===total&&saved.credit===credit&&saved.bank===bank)return convertOverflow(game);
 game.data.mapTravel={...saved,touchesObserved:total,credit,bank,cellCost:cost};
 // Count cells earned, even if movement or overflow spends them on this tick.
 // A partial cell can span days and dex pricing changes. Persist it with the cursor.
 if(delta>0&&/^\d{4}-\d{2}-\d{2}$/.test(day)){
  const a=game.data.mapTravel,days=a.movementDays??={};
  const remainder=saved?.earnedRemainder??((count(saved?.credit)+count(saved?.bank))%cost);
  days[day]=count(days[day])+Math.floor((remainder+delta)/cost);
  a.earnedRemainder=(remainder+delta)%cost;
 }
 convertOverflow(game);return true;
}
function useBank(game,executing=false){
 if(game.platform!=='mobile'||count(game.data.mapTravel?.bank)<cost)return false;
 const queued=!executing&&game.data.pendingActions?.find(a=>['travel','world-pass'].includes(a.kind));
 if(queued){if(queued.useBank)return false;queued.useBank=true;queued.departFrom=world(game)?.location;return true;}
 const trip=world(game)?.journey;if(!trip||trip.mode!=='steps'||trip.index>=trip.segments.length)return false;
 if(!executing&&bankActive(game))return false;
 // Reserve only the cells requested now. Future walks do not silently spend the bank.
 const remaining=trip.segments.slice(trip.index).filter(s=>!s.arrival).length;if(!remaining)return false;
 trip.bankCells=Math.min(Math.floor(game.data.mapTravel.bank/cost),remaining);trip.bankLeg=true;trip.departFrom=world(game).location;return true;
}
function bankRequest(game){return game.platform==='mobile'&&game.data.pendingActions?.find(a=>['travel','world-pass'].includes(a.kind)&&a.useBank);}
function departing(game){const w=world(game),request=bankRequest(game);return game.platform==='mobile'&&((request?.departFrom===w?.location)||(bankActive(game)&&w.journey.departFrom===w.location));}
function trainerPending(game){return departing(game)?null:game.movementTrainerNode?.()||null;}
function bankActive(game){const trip=world(game)?.journey;return game.platform==='mobile'&&!!trip&&(trip.bankLeg||trip.bankCells>0);}
function actionWallet(game){
 const account=game.data.mapTravel,bank=count(account?.bank),stock=Math.floor(bank/cost);
 const reserved=bankRequest(game)?stock:count(world(game)?.journey?.bankCells);
 return {stock,available:Math.max(0,stock-reserved),remaining:count(account?.bonusActions)};
}
function exchange(game,quantity){
 if(game.platform!=='mobile')return false;
 const {available,remaining}=actionWallet(game);
 // Reservations count toward the limit. Keep them funded even for old saves
 // with a longer trip, and never spend the active route's separate credit.
 const units=Math.min(quantity,available,Math.floor((Number.MAX_SAFE_INTEGER-remaining)/actionsPerResource));
 if(units<=0)return false;
 const account=game.data.mapTravel;
 account.bank-=units*cost;account.bonusActions=remaining+units*actionsPerResource;
 return true;
}
function convertOverflow(game){
 const excess=Math.floor(count(game.data.mapTravel?.bank)/cost)-bankLimit;
 return excess>0&&exchange(game,excess);
}
function exchangeForActions(game,now){
 if(!exchange(game,1))return false;
 game.log('이동 자원 1개로 모험 행동 '+actionsPerResource+'회를 받았다!','item',null,now);return true;
}
function handoff(game,now,immediate=false){
 const request=bankRequest(game),d=game.data,b=d.battle;
 const committed=d.pendingBattle&&d.pendingBattle.kind!=='capture'||b&&(b.foe.hp<=0||b.party[d.activeId]?.hp<=0);
 if(immediate&&(request||bankActive(game))&&b?.kind==='wild'&&!b.storyId&&!committed&&!d.pendingChallenge&&!d.suspendedWild&&!game.presentation?.()){
  d.animation=null;game.nextTick=now;d.switchUntil=now;
 }
 if(!request&&!bankActive(game)||!b||b.kind!=='wild'||b.storyId||d.pendingChallenge||d.suspendedWild||game.presentation?.()||now<game.nextTick||now<d.switchUntil)return false;
 if(request&&['invalid','done'].includes(game.actionStatus(request,now).state))return false;
 // Finish outcomes already committed by the last attack or ball. Never turn a
 // successful capture/knockout into an escape, or buy another attack for free.
 if(d.pendingBattle&&d.pendingBattle.kind!=='capture'||b.foe.hp<=0||b.party[d.activeId]?.hp<=0)return game.tick(now);
 d.pendingBattle=null;d.battle=null;d.captureAnimation=null;
 game.log('성공적으로 도망쳤다!','flee',b.foe.id,now);
 game.animate('result',{text:'성공적으로 도망쳤다!'},now);return true;
}
function requestBank(game,now){
 if(!useBank(game))return false;
 // Explicit input reacts immediately; never fast-forward a decided outcome
 // or a trainer/story battle merely to make map travel look quicker.
 if(handoff(game,now,true)){
  if(game.data.animation?.text==='성공적으로 도망쳤다!'){
   game.data.animation.duration=350;game.nextTick=now+350;game.data.switchUntil=now+350;
  }
 }
 return true;
}
function segments(map,path,id,blocked,current){
 const result=[];
 for(const [i,p]of path.entries()){
  if(i)result.push({location:map.roads.find(c=>c.x===p.x&&c.y===p.y).place,path:[path[i-1],p]});
  const transit=map.transits?.find(t=>t.x===p.x&&t.y===p.y);
  if(transit&&(result.at(-1)?.location||current)!==transit.location)result.push({location:transit.location,path:[{...p}],arrival:true});
 }
 if(result.length&&!blocked&&result.at(-1).location!==id)result.push({location:id,path:[{...path.at(-1)}],arrival:true});return result;
}
function land(game,state,city,point,now){
 friendship.finishTravel(game,state,now);
 game.data.mapTravel.bank-=cost;
 state.journey=null;state.walk=null;state.blocked=null;
 state.location=city;state.position={...point};state.visited[city] ||= now;
}
function start(game,state,map,result,id,to,name,now){
 state.journey={mode:'steps',destination:id,position:{...to},name,segments:segments(map,result.path,id,result.blocked,state.location),index:0,blocked:result.blocked?{location:id,checkpoint:result.blocked,position:{...to},gatePosition:result.gate,edgeFrom:result.edgeFrom,at:now}:null};
 state.walk=null;state.blocked=null;
 // An interior sharing the current map cell has no additional map distance.
 if(!state.journey.segments.length&&!result.blocked){state.location=id;state.position={...to};state.visited[id] ||= now;}
 return true;
}
function migrate(state){
 const trip=state.journey;if(!trip||trip.mode==='steps')return;
 const cells=trip.segments.slice(trip.index+1).flatMap(s=>s.arrival?[{...s,path:[{...s.path.at(-1)}]}]:s.path.slice(1).map(p=>({location:s.location,path:[p]})));
 let from=state.position||trip.segments[trip.index].path.at(-1);
 for(const s of cells){const to=s.path[0];s.path=s.arrival?[to]:[from,to];from=to;}
 trip.mode='steps';trip.segments=cells;trip.index=0;state.walk=null;
}
function advance(game,state,now){
 migrate(state);const trip=state.journey;if(!trip)return false;
 // Every ordinary opponent in the entered area must be resolved before leaving.
 if(trip.bankLeg&&trainerPending(game))return false;
 const bankArrival=trip.bankLeg;trip.bankLeg=false;
 if(trip.index<trip.segments.length){
  const s=trip.segments[trip.index],account=game.data.mapTravel,charge=s.arrival?0:cost,banked=s.arrival?bankArrival:trip.bankCells>0;
  if(charge&&(!account||count(account[banked?'bank':'credit'])<charge))return false;
  trip.index++;const end=s.path.at(-1);if(charge)account[banked?'bank':'credit']-=charge;
  if(banked){if(charge)trip.bankCells--;trip.bankLeg=true;}
  if(!s.arrival){
   state.walk={from:state.location,to:s.location,destination:trip.destination,path:s.path,at:now,duration:walking.duration(s.path),stepTravel:true};
   friendship.startTravel(game,state.walk);game.holdUntil(now+state.walk.duration);
  }
  state.location=s.location;state.position={...end};state.visited[s.location] ||= now;
  if(trip.departFrom!==state.location)delete trip.departFrom;return true;
 }
 state.blocked=trip.blocked;state.journey=null;bankRemainder(game);
 game.log(state.blocked?'길목에 도착했다. 앞을 지키는 사람과 이야기해 보자.':trip.name+'에 도착했다. 주변을 탐험해 보자.','travel',null,now);return true;
}
function snapshot(game,state){
 const price=touchPrice(game),unitsPerTouch=cost/price;
 const trip=state.journey,bank=count(game.data.mapTravel?.bank),queued=game.data.pendingActions?.some(a=>['travel','world-pass'].includes(a.kind)&&a.useBank)||false;
 const usingBank=queued||!!(trip?.bankLeg||trip?.bankCells>0),remaining=trip?.mode==='steps'?trip.segments.slice(trip.index).filter(s=>!s.arrival).length:null;
 const phase=queued?'queued':game.data.battle?.movementTrainer?'trainer':usingBank&&trainerPending(game)?'trainer-wait':usingBank?'moving':null;
 return {travelMode:'touches',roadProgress:null,movement:{count:Math.floor(bank/cost),remainder:Math.floor(bank%cost/unitsPerTouch),required:price,usingBank,phase},touchProgress:trip&&remaining!==0&&!usingBank?{completed:Math.floor(Math.min(cost,count(game.data.mapTravel?.credit))/unitsPerTouch),required:price,remainingCells:remaining}:null};
}
module.exports={cost,touchesPerCell,touchPrice,migrateAccount,observe,hasIntent,beginIntent,bankRemainder,useBank,requestBank,bankActive,bankRequest,actionWallet,convertOverflow,exchangeForActions,departing,trainerPending,handoff,land,start,migrate,advance,snapshot};
