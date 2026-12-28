'use strict';
const friendship=require('../shared/friendship.cjs');
const {monthOf,levelOf}=require('./season.cjs');
const {data:db,species,moves,xpAt,levelAt,learnedMoves,view,pickWild,rarity,balance,wildMinimum,wildLevelCap,wildEligible,statsAt,possibleEvolution,encounterChances,championBonus,milestoneBonuses,captureBonus,wildDistribution}=require('./pokemon.cjs');
const battleEngine=require('./battle.cjs');
const {combatant,tryCatch,abilityFor}=battleEngine;
const journal=require('./journal.cjs');
const {captureTiming,captureText}=require('./capture-animation.js');
const pacing=require('./battle-pacing.js');
const consumables=require('./consumables.cjs');
const moveAccess=require('./move-access.cjs');
const regionTransfer=require('./region-transfer.cjs');
const validCount=n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const STARTERS=[25],PARTY_SIZE=6;
const STARTER_GIFTS=[{badge:'brock',id:1},{badge:'misty',id:4},{badge:'surge',id:7}];
const SECRET_TRAINERS=new Set(['giovanni','champion']);
const nursery=require('./daycare.cjs');
const {collectionHints}=require('./acquisition.cjs');
const training=require('./training-device.cjs');
const discovery=require('../shared/challenge-discovery.cjs');
const acquiredOrigins=new Set(['gift','hatch','fossil','safari']);
const lockedSlotNotice='슬롯의 잠금을 먼저 풀어 주세요.';
const ACTION_KINDS=new Set(['select','slot','evolve','daycare-start','daycare-withdraw','abandon','johto-stay','johto-unlock','device-claim','device-learner','travel','world-pass']);
function moveDetails(p,entry){
  const saved=moves.get(entry.move),move=battleEngine.dex.moves.get(saved.identifier);
  const type=db.types.find(t=>t.identifier===(move.type==='???'?'unknown':move.type.toLowerCase()));
  // Variable and fixed-damage moves have no single base power to multiply.
  const basePower=move.category!=='Status'&&!move.damage&&!move.damageCallback&&!move.basePowerCallback&&move.basePower>0?move.basePower:null;
  const stab=basePower!==null&&battleEngine.dex.species.get(species.get(p.id).identifier).types.includes(move.type);
  return {id:entry.move,name:saved.name,type:type.id,typeName:type.name,pp:move.pp,power:basePower===null?null:basePower*(stab?1.5:1),stab,level:entry.level,active:entry.level<=p.level};
}
function actionPayload(kind,value){
  if(!ACTION_KINDS.has(kind))return null;
  if(kind==='world-pass')return typeof value==='string'&&/^[a-z][a-z0-9-]{0,40}$/.test(value)?{location:value}:null;
  if(kind==='travel'){
    const location=typeof value==='string'?value:value?.location,position=typeof value==='object'?value?.position:null;
    if(typeof location!=='string'||!/^[a-z][a-z0-9-]{0,40}$/.test(location)||position&&(!Number.isInteger(position.x)||!Number.isInteger(position.y)||position.x<0||position.x>=192||position.y<0||position.y>=144))return null;
    return {location,...(position?{position:{x:position.x,y:position.y}}:{})};
  }
  if(kind==='select')return Number.isSafeInteger(Number(value))&&Number(value)>0?{uid:Number(value)}:null;
  if(kind==='device-learner')return value===null?{uid:null}:Number.isSafeInteger(value)&&value>0?{uid:value}:null;
  if(kind==='slot')return Number.isInteger(value?.slot)&&value.slot>=0&&value.slot<PARTY_SIZE&&(value.id===null||Number.isSafeInteger(value.id)&&value.id>0)?{slot:value.slot,uid:value.id}:null;
  if(kind==='evolve')return Number.isSafeInteger(value?.id)&&value.id>0&&Number.isInteger(value.to)&&species.has(value.to)?{uid:value.id,to:value.to,...(value.deviceAuto===true?{deviceAuto:true}:{})}:null;
  if(kind==='daycare-start')return Array.isArray(value)&&value.length===2&&value.every(uid=>Number.isSafeInteger(uid)&&uid>0)&&value[0]!==value[1]?{parents:[...value]}:null;
  if(kind==='johto-unlock')return Array.isArray(value?.speciesIds)&&value.speciesIds.length>=1&&value.speciesIds.length<=10&&value.speciesIds.every(id=>Number.isSafeInteger(id)&&id>0)&&new Set(value.speciesIds).size===value.speciesIds.length?{speciesIds:[...value.speciesIds]}:null;
  return {};
}
function restoreAction(a){
  if(!a||!Number.isSafeInteger(a.id)||a.id<1||!validCount(a.queuedAt))return null;
  const value=a.kind==='world-pass'?a.location:a.kind==='travel'?{location:a.location,position:a.position}:['select','device-learner'].includes(a.kind)?a.uid:a.kind==='slot'?{slot:a.slot,id:a.uid}:a.kind==='evolve'?{id:a.uid,to:a.to,deviceAuto:a.deviceAuto}:a.kind==='johto-unlock'?{speciesIds:a.speciesIds}:a.parents;
  const payload=actionPayload(a.kind,value);if(!payload)return null;
  if(a.kind==='evolve'&&!species.has(a.from))return null;
  return {id:a.id,kind:a.kind,queuedAt:a.queuedAt,...payload,...(a.kind==='evolve'?{from:a.from}:{}),...(['travel','world-pass'].includes(a.kind)&&a.useBank?{useBank:true,...(typeof a.departFrom==='string'?{departFrom:a.departFrom}:{})}:{})};
}
function healthView(p){return {hp:p.hp/p.maxHp,currentHp:Math.max(0,Math.ceil(p.hp)),maxHp:p.maxHp,status:p.status||null,...(p.shiny?{shiny:true}:{}),
  ...(p.id?{appearance:p.appearance||{speciesId:p.id,transformed:false,substitute:false,hidden:null}}:{})};}
function experienceView(p){
  const expRequired=p.level>=100?0:xpAt(p.id,p.level+1)-xpAt(p.id,p.level),expCurrent=expRequired?Math.max(0,Math.min(expRequired,p.xp-xpAt(p.id,p.level))):0;
  return {expCurrent,expRequired,expPercent:p.level>=100?100:Math.min(99,Math.floor(expCurrent*100/expRequired))};
}
function restoreCapture(b){
  b.captureAttempts=validCount(b.captureAttempts)?b.captureAttempts:0;
  // A battle already throwing balls stays in that phase, including older saves.
  if(b.captureStarted||b.captureAttempts>0)b.captureStarted=true;
  delete b.captureByHealth;
}
function hasJohtoProgress(data){
  const ids=[...Object.keys(data.seen||{}),...Object.keys(data.caught||{}),...Object.values(data.owned||{}).map(p=>p.id),data.egg?.id,...(data.daycare?.offspring||[])];
  return ids.some(id=>species.get(Number(id))?.generation===2);
}
function freshData(saved={}){
  return {version:2,partyRevision:1,starterGifts:{},outputTokens:saved.outputTokens||0,totalTokens:saved.totalTokens||0,baselines:saved.baselines||{},owned:{},seen:saved.seen||{},caught:saved.caught||{},seasonCaught:{},captureReservations:{},challengeSeen:{},slots:[25,null,null,null,null,null],slotLocks:Array(PARTY_SIZE).fill(false),activeId:25,badges:[],champion:false,johtoUnlocked:false,johtoDeferred:false,leagueBest:0,inventory:{},workTokens:0,battles:0,journal:[],eventSerial:saved.eventSerial||0,animation:null,battle:null,suspendedWild:null,switchUntil:0};
}
class Game {
  constructor(saved={},now=Date.now(),{random=Math.random}={}){
    this.random=random;this.sessions=new Map();this.limits={};this.lastEvent=0;this.nextTick=now;this.seasonResetOnLoad=false;
    this.data=saved.version===2?JSON.parse(JSON.stringify(saved)):freshData(saved);
    this.data.partyMode=this.data.partyMode==='clear'?'clear':'dex';
    discovery.init(this.data);
    const month=monthOf(now);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(this.data.season?.key))this.data.season={key:month.key,startedAt:now};
    this.data.seasonCaught ||= {...this.data.caught};
    consumables.initEvolutionItems(this.data);
    this.data.nextUid=this.data.nextUid||1000;this.data.daycare=this.data.daycare||null;this.data.egg=this.data.egg||null;this.daycareSelection=null;
    this.data.pendingBattle=this.data.pendingBattle||null;
    // Keep existing Gen II progress available; old champions with no Gen II progress choose now.
    if(typeof this.data.johtoUnlocked!=='boolean')this.data.johtoUnlocked=!!this.data.champion&&hasJohtoProgress(this.data);
    this.data.johtoDeferred=!!this.data.johtoDeferred&&!this.data.johtoUnlocked;
    this.data.captureReservations=Object.fromEntries(Object.entries(this.data.captureReservations||{}).filter(([id,p])=>species.has(Number(id))&&!!this.data.caught[id]&&Number.isInteger(p?.remaining)&&p.remaining>0&&p.remaining<=99&&validCount(p.revision)).map(([id,p])=>[id,{remaining:1,revision:p.revision}]));
    this.data.captureReservationSerial=Math.max(validCount(this.data.captureReservationSerial)?this.data.captureReservationSerial:0,...Object.values(this.data.captureReservations).map(p=>p.revision));
    for(const b of [this.data.battle,this.data.suspendedWild])if(b?.kind==='wild')restoreCapture(b);
    const queued=this.data.pendingChallenge;
    this.data.pendingChallenge=queued&&(training.battles[queued.index]||Number.isInteger(queued.index)&&queued.index>=0&&queued.index<=8)?queued:null;
    this.data.trainerSeen=Object.fromEntries(Object.entries(this.data.trainerSeen||{}).filter(([id,at])=>SECRET_TRAINERS.has(id)&&validCount(at)&&at>0));
    for(const boss of db.bosses.filter(b=>SECRET_TRAINERS.has(b.id))){
      const met=this.trainerRevealed(boss)||(this.data.journal||[]).some(e=>
        e.kind==='challenge'&&e.text===boss.name+' 체육관 도전 시작'||
        ['loss','badge'].includes(e.kind)&&e.text?.startsWith(boss.name+'에게 '));
      if(met)this.data.trainerSeen[boss.id] ||= now;
    }
    journal.init(this.data,now);
    const changedMoves=new Set();
    for(const [uid,p] of Object.entries(this.data.owned)){
      friendship.init(p);
      const previousMoves=JSON.stringify(p.moves);
      p.uid=Number(uid);p.gender=p.gender||nursery.genderFor(p.id,this.random);
      if(!Number.isInteger(p.formEntryLevel)||p.formEntryLevel<1||p.formEntryLevel>p.level)p.formEntryLevel=p.level;
      p.abilitySlot=p.abilitySlot??Math.floor(this.random()*species.get(p.id).abilities.length);p.ability=abilityFor(p.id,p.abilitySlot);
      if(this.data.rulesRevision!==3){
        let recovered=[];
        if(['starter','migration'].includes(p.origin)){
          let child=species.get(p.id),parent=species.get(child.preEvolution);
          while(parent&&parent.generation<=species.get(p.id).generation&&parent.generation<=this.maxGeneration()){const e=parent.evolutions.find(e=>e.to===child.id);recovered=learnedMoves(parent.id,Math.min(p.level,e?.level||p.level),recovered);child=parent;parent=species.get(child.preEvolution);}
        }
        p.moves=learnedMoves(p.id,p.level,[...recovered,...p.moves]);
      }
      moveAccess.update(p);if(JSON.stringify(p.moves)!==previousMoves)changedMoves.add(Number(uid));
    }
    for(const b of [this.data.battle,this.data.suspendedWild].filter(Boolean))for(const [uid,m] of Object.entries(b.party))if(changedMoves.has(Number(uid))){const p=this.data.owned[uid];m.moves=[...p.moves];for(const id of p.moves)if(m.pp[id]===undefined)m.pp[id]=moves.get(id).pp;}
    if(this.data.rulesRevision!==3)for(const b of [this.data.battle,this.data.suspendedWild].filter(Boolean)){
      for(const [uid,m] of Object.entries(b.party)){const p=this.data.owned[uid];m.moves=[...p.moves];m.ability=p.ability;m.gender=p.gender;for(const id of p.moves)if(m.pp[id]===undefined)m.pp[id]=moves.get(id).pp;}
      delete b.round;battleEngine.invalidate(b);
    }
    this.data.rulesRevision=3;
    const newRoster=Object.keys(this.data.owned).length===0;
    if(newRoster)this.addPokemon(25,5,'starter',now);
    const oldParty=this.data.partyRevision!==1;
    this.data.starterGifts ||= {};
    if(oldParty)for(const gift of STARTER_GIFTS){
      const old=Object.values(this.data.owned).find(p=>p.origin==='starter'&&[gift.id,gift.id+1,gift.id+2].includes(p.id));
      if(old)this.data.starterGifts[gift.id] ||= old.obtainedAt||now;
    }
    this.data.partyRevision=1;
    if(saved.version!==2&&saved.family){
      const level=Math.max(5,levelOf((saved.outputTokens||0)/5000));
      const forms={electric:[25,25,26],fire:[4,5,6],water:[7,8,9],grass:[1,2,3]};
      const id=(forms[saved.family]||forms.electric)[level>=36?2:level>=16?1:0];
      const uid=Object.values(this.data.owned).find(p=>p.id===id)?.uid||this.addPokemon(id,level,'migration',now);
      const record=this.data.owned[uid];record.level=level;record.xp=xpAt(id,level);moveAccess.update(record);this.data.activeId=uid;
      if(!this.data.slots.includes(uid)){const slot=this.data.slots.indexOf((forms[saved.family]||forms.electric)[0]);this.data.slots[slot>=0?slot:0]=uid;}
    }
    const selected=new Set(),savedSlots=Array.isArray(this.data.slots)?this.data.slots:[];
    this.data.slots=Array.from({length:PARTY_SIZE},(_,i)=>{const uid=savedSlots[i],p=this.data.owned[uid];if(!p||selected.has(uid)||species.get(p.id)?.generation>this.maxGeneration())return null;selected.add(uid);return uid;});
    this.data.slotLocks=Array.from({length:PARTY_SIZE},(_,i)=>savedSlots[i]!==undefined&&savedSlots[i]===this.data.slots[i]&&this.data.slotLocks?.[i]===true);
    this.data.collectionPartyPending??=saved.version===2;
    if(!Array.isArray(this.data.collectionPartyJoined))delete this.data.collectionPartyJoined;
    if(!selected.size){
      const uid=this.data.owned[this.data.activeId]?this.data.activeId:Object.keys(this.data.owned).map(Number)[0];
      const slot=Math.max(0,this.openSlot());this.data.slots[slot]=uid;this.data.slotLocks[slot]=false;
    }
    if(!this.data.slots.includes(this.data.activeId))this.data.activeId=this.data.slots.find(uid=>uid!==null&&!this.isBoarded(uid))||this.data.slots.find(uid=>uid!==null);
    for(const b of [this.data.battle,this.data.suspendedWild])battleEngine.restoreAppearance(b);
    training.init(this,now);
    discovery.restore(this,db.bosses.map((b,index)=>({id:b.id,index,completed:index<8?this.data.badges.includes(b.id):this.data.champion||index-8<this.data.leagueBest,starts:[b.name+' 체육관 도전 시작'],loss:b.name+'에게 패배 ·'})),now);
    discovery.restore(this,training.snapshot(this).steps.map(b=>({id:b.id,completed:b.done,starts:[training.battles[b.id].name+' 도전 시작']})),now);
    if(this.data.battle?.kind==='trainer'&&this.data.battle.matchupRevision!==1){this.data.battle.matchupRevision=1;this.data.battle.matchupPending=true;}
    const actionIds=new Set();
    this.data.pendingActions=(Array.isArray(this.data.pendingActions)?this.data.pendingActions:[]).slice(0,32).map(restoreAction).filter(a=>a&&!actionIds.has(a.id)&&actionIds.add(a.id));
    this.data.actionSerial=Math.max(validCount(this.data.actionSerial)?this.data.actionSerial:0,...actionIds);
    if(this.seasonDue(now)&&now>=this.data.switchUntil){
      // An offline success was already rolled: register it before starting over.
      if(this.data.pendingBattle?.kind==='capture-result')this.finishCapture(this.data.pendingBattle,now);
      this.resetSeason(now);
      this.seasonResetOnLoad=true;
    }
  }
  maxGeneration(){return this.data.champion&&this.data.johtoUnlocked?2:1;}
  challengeLevelsKnown(id,completed=false){return discovery.known(this,id,completed);}
  registeredThisSeason(id){return !!this.data.caught[id]&&(!this.data.season.resetAt||!!this.data.seasonCaught[id]);}
  canReserveCapture(id){const p=species.get(id);return !!p&&!!this.data.caught[id]&&p.generation<=this.maxGeneration()&&(id===143||wildEligible(p,this.maxGeneration(),100));}
  evolutionCaptureNeeded(id){
    const root=species.get(id),generation=this.maxGeneration();
    if(!root?.evolutions.length||root.eggGroups.includes(15)||!wildEligible(root,generation,100))return false;
    const prior=species.get(root.preEvolution);
    // Hatch-only babies do not prevent catching the first wild form of a line.
    if(prior&&wildEligible(prior,generation,100)&&!prior.eggGroups.includes(15))return false;
    const targets=p=>[...new Set(p.evolutions.map(e=>e.to))].map(to=>species.get(to)).filter(p=>p&&p.generation<=generation);
    const owned=new Map();
    for(const p of Object.values(this.data.owned))owned.set(p.id,(owned.get(p.id)||0)+1);
    const shortage=(p,forms)=>{
      if(!forms.length)return this.data.caught[p.id]?0:1;
      const needed=forms.reduce((sum,form)=>sum+shortage(form,targets(form)),0);
      // An owned individual can reach one final form, including when its branch is undecided.
      return Math.max(0,needed-(owned.get(p.id)||0));
    };
    const forms=targets(root);
    return forms.length>0&&shortage(root,forms)>0;
  }
  captureRequested(id,b){
    return !this.registeredThisSeason(id)||(this.data.captureReservations?.[id]?.remaining||0)>0||
      b?.foe?.id===id&&this.isOrdinaryWild(b)&&(this.evolutionCaptureNeeded(id)||this.captureReplacementTarget(b)!==null);
  }
  isOrdinaryWild(b){return b?.kind==='wild'&&!b.storyId&&!b.johtoId&&!b.freeChallenge&&!b.allowDuplicateCapture;}
  canReplaceWithCatch(p,foe){
    return !!p&&p.id===foe.id&&p.level<foe.level&&!p.shiny&&!this.isBoarded(p.uid)&&
      p.uid!==this.data.trainingDevice.learnerUid&&!this.data.slotLocks[this.data.slots.indexOf(p.uid)]&&
      !this.data.pendingActions.some(a=>a.kind==='daycare-start'&&a.parents.includes(p.uid)||
        (a.kind==='evolve'||a.kind==='device-learner')&&a.uid===p.uid);
  }
  captureReplacementTarget(b){
    if(!this.isOrdinaryWild(b)||this.data.captureReservations?.[b.foe.id]?.remaining)return null;
    let weakest=null;
    for(const p of Object.values(this.data.owned)){
      if(this.canReplaceWithCatch(p,b.foe)&&(!weakest||p.level<weakest.level||p.level===weakest.level&&p.xp<weakest.xp))weakest=p;
    }
    return weakest?.uid??null;
  }
  reserveCapture(id,count,now=Date.now()){
    if(!Number.isSafeInteger(id)||count!==0&&count!==1)return false;
    this.data.captureReservations ||= {};
    if(count===0){if(!this.data.captureReservations[id])return false;delete this.data.captureReservations[id];}
    else{
      if(!this.canReserveCapture(id))return false;
      this.data.captureReservationSerial=(this.data.captureReservationSerial||0)+1;
      this.data.captureReservations[id]={remaining:count,revision:this.data.captureReservationSerial};
    }
    this.log(species.get(id).name+(count?' · 만나면 포획 예약':' · 포획 예약 취소'),'collection',id,now);return true;
  }
  seasonDue(now){return this.data.season.key<monthOf(now).key;}
  resetSeason(now){
    const previous=this.data,month=monthOf(now);
    this.data=freshData(previous);
    this.data.partyMode=previous.partyMode;
    delete this.challengeAssistCache;
    this.data.season={key:month.key,startedAt:now,resetAt:now};
    this.data.rulesRevision=3;this.data.nextUid=1000;this.data.pendingActions=[];this.data.actionSerial=0;this.data.pendingChallenge=null;this.data.pendingBattle=null;this.data.trainerSeen={};this.data.daycare=null;this.data.egg=null;
    this.nextTick=now;this.daycareSelection=null;
    journal.init(this.data,now);
    for(const id of STARTERS)this.addPokemon(id,5,'starter',now);
    training.init(this,now);
    const text=month.key+' 새 시즌! 피카츄와 다시 출발 · 도감 '+this.experienceBoost().count+'종 유지';
    this.log(text,'season',null,now);this.animate('result',{text},now);
  }
  kantoCaughtCount(){return Object.entries(this.data.caught).filter(([id,registered])=>registered&&species.get(Number(id))?.generation===1).length;}
  experienceBoost(){
    const count=new Set(Object.entries(this.data.caught).filter(([id,registered])=>registered&&species.has(Number(id))).map(([id])=>Number(id))).size;
    return {count,percent:count,multiplier:(100+count)/100};
  }
  encounterBonus(){
    if(!this.data.champion)return null;
    const selected=this.data.slots.map(uid=>this.data.owned[uid]).filter(Boolean),minimumLevel=selected.length?Math.min(...selected.map(p=>p.level)):0;
    return {...championBonus(minimumLevel),minimumLevel,selectedCount:selected.length,onlyUncaught:true};
  }
  wildLevelCap(){
    const count=new Set(this.data.badges.filter(id=>db.bosses.slice(0,8).some(b=>b.id===id))).size;
    const league=db.bosses.slice(8).map((_,i)=>this.battleBoss({kind:'trainer',bossIndex:8+i,mobileLeagueRevision:1}));
    return wildLevelCap(count,this.data.champion,{league});
  }
  wildOptions(){return {maximumLevel:this.wildLevelCap(),champion:this.data.champion,caught:this.data.caught,minimumLevel:this.encounterBonus()?.minimumLevel||0,additions:milestoneBonuses(this.data)};}
  specialEncounters(){
    const options=this.wildOptions();if(!options.additions.length)return null;
    const activeLevel=this.data.owned[this.data.activeId].level,distribution=wildDistribution(this.maxGeneration(),activeLevel,options);
    return {activeLevel,minimumLevel:50,entries:distribution.additions.map(b=>({...b,name:species.get(b.id).name}))};
  }
  stayInKanto(now=Date.now()){
    if(!this.data.champion||this.data.johtoUnlocked||this.data.johtoDeferred)return false;
    this.data.johtoDeferred=true;this.log('관동에 머물며 151종 도감 수집을 계속하기로 했다.','region',null,now);return true;
  }
  johtoUnlockPreview(){return regionTransfer.preview(this.data.caught);}
  unlockJohto(now=Date.now(),speciesIds){
    if(!this.data.champion||this.data.johtoUnlocked||this.data.battle||this.data.pendingBattle||now<this.data.switchUntil)return false;
    if(regionTransfer.validate(this.data.caught,speciesIds))return false;
    const original=Object.values(this.data.owned),changes=[],uids=[],targetLevel=regionTransfer.TARGET_LEVEL;
    for(const id of speciesIds){
      const matches=original.filter(p=>p.id===id),existing=matches.find(p=>p.uid===this.data.activeId)||matches.find(p=>this.data.slots.includes(p.uid))||matches[0];
      const uid=existing?.uid||this.addPokemon(id,targetLevel,'region',now);uids.push(uid);
      changes.push({uid,id,from:existing?.level??targetLevel,to:targetLevel});
    }
    const selected=new Set(uids),retiredCount=original.filter(p=>!selected.has(p.uid)).length;
    for(const [uid,p] of Object.entries(this.data.owned)){
      if(!selected.has(Number(uid))){delete this.data.owned[uid];continue;}
      p.level=targetLevel;p.formEntryLevel=targetLevel;p.xp=xpAt(p.id,targetLevel);moveAccess.update(p);
    }
    this.data.daycare=null;this.daycareSelection=null;
    if(!selected.has(this.data.trainingDevice.learnerUid))this.data.trainingDevice.learnerUid=null;
    this.data.slots=this.data.slots.map((uid,slot)=>{
      if(uid===null||selected.has(uid))return uid;
      this.data.slotLocks[slot]=false;return null;
    });
    if(!this.data.slots.some(Boolean))this.data.slots[this.openSlot()]=uids[0];
    if(!this.data.slots.includes(this.data.activeId))this.data.activeId=this.data.slots.find(Boolean);
    this.data.suspendedWild=null;this.data.manualSelection=false;
    this.data.johtoLevelReduction={at:now,revision:4,targetLevel,selectedSpecies:[...speciesIds],selectedUids:[...uids],retiredCount,changes};
    delete this.data.challengeStudy;delete this.challengeAssistCache;
    this.data.johtoUnlocked=true;this.data.johtoDeferred=false;
    this.log('성도로 출발! 선택한 '+uids.length+'마리와 Lv.'+targetLevel+'로 새 모험을 시작한다. 나머지 동료는 도감 기록으로 남겼다.','unlock',null,now);return true;
  }
  isBoarded(uid){return this.data.daycare?.parents.includes(Number(uid))||false;}
  openSlot(slots=this.data.slots){return slots.findIndex((uid,i)=>uid===null&&!this.data.slotLocks[i]);}
  selectionSlot(){
    const open=this.openSlot(),active=this.data.slots.indexOf(this.data.activeId);
    return open>=0?open:this.data.slotLocks[active]?-1:active;
  }
  slotChangeLocked(slot,uid){
    return this.data.slots[slot]!==uid&&!!(this.data.slotLocks[slot]||uid!==null&&this.data.slotLocks[this.data.slots.indexOf(uid)]);
  }
  canEditSlotLocks(now){return !this.data.battle?.previousTrainingParty&&!this.seasonDue(now);}
  setSlotLock(slot,locked,now=Date.now()){
    if(!Number.isInteger(slot)||slot<0||slot>=PARTY_SIZE||typeof locked!=='boolean'||!this.canEditSlotLocks(now))return false;
    this.data.slotLocks[slot]=locked;
    if(locked)for(const a of [...this.data.pendingActions]){
      if(a.kind==='slot'&&this.slotChangeLocked(a.slot,a.uid)||a.kind==='select'&&!this.data.slots.includes(a.uid)&&this.selectionSlot()<0){
        this.cancelAction(a.id,now,lockedSlotNotice);
      }
    }
    return true;
  }
  battleBoss(b=this.data.battle){return training.battles[b.bossIndex]||db.bosses[b.bossIndex];}
  actionName(a){
    if(a.kind==='world-pass')return '길목 통과';
    const name=uid=>species.get(this.data.owned[uid]?.id)?.name||'동료';
    if(a.kind==='travel')return (this.travelName?.(a.location)||'장소')+'로 이동';
    if(a.kind==='select')return name(a.uid)+' 출전';
    if(a.kind==='slot')return a.uid===null?(a.slot+1)+'번 칸 비우기':name(a.uid)+' · '+(a.slot+1)+'번 칸 배치';
    if(a.kind==='evolve')return (species.get(a.from)?.name||name(a.uid))+' → '+species.get(a.to).name+' 진화';
    if(a.kind==='daycare-start')return a.parents.map(name).join(' · ')+' 키우미집 맡기기';
    if(a.kind==='device-claim')return '학습장치 받기';
    if(a.kind==='device-learner')return a.uid===null?'학습장치 동료 데려오기':name(a.uid)+' 학습장치 등록';
    return {'daycare-withdraw':'키우미집 동료 데려오기',abandon:'도전 그만두기','johto-stay':'관동에 머물기','johto-unlock':'2세대 해금하기'}[a.kind];
  }
  deviceEvolutionWait(a){
    if(a.kind!=='evolve')return '';
    const d=this.data,p=d.owned[a.uid];
    if(!p||p.id!==a.from)return '';
    const rule=species.get(p.id).evolutions.find(e=>e.to===a.to&&e.trigger===2);
    if(!rule)return '';
    if(!training.has(this))return '학습장치를 얻은 뒤 동료를 등록해 주세요.';
    if(!training.hasLearnedLevel(this,p)){
      if(d.trainingDevice.learnerUid!==p.uid){
        const queued=d.pendingActions.some(q=>q.kind==='device-learner'&&q.uid===p.uid);
        return queued?'등록 후 학습장치로 1레벨 오르면 진화해요.':'학습장치에 등록하고 장치로 1레벨 올려 주세요.';
      }
      if(this.isBoarded(p.uid))return '키우미집에서 데려온 뒤 학습장치로 1레벨 올려 주세요.';
      return rule.item?'학습장치로 1레벨 상승 후 진화 도구가 필요해요.':'학습장치로 1레벨 상승 시 진화해요.';
    }
    if(rule.item&&!(d.inventory[rule.item]>0))return (db.items.find(i=>i.id===rule.item)?.name||'진화 도구')+' 1개가 필요해요.';
    return '';
  }
  actionStatus(a,now=Date.now()){
    const p=this.data.owned[a.uid],b=this.data.battle;
    const invalid=reason=>({state:'invalid',reason}),wait=reason=>({state:'waiting',reason}),done={state:'done',reason:'이미 완료했어요.'};
    if(a.kind==='travel'){const status=this.travelStatus?this.travelStatus(a.location,a.position):invalid('지금은 이동할 수 없어요.');if(status)return status;}
    if(a.kind==='world-pass'){const status=this.passageStatus?.(a.location);if(status)return status;}
    if(a.kind==='device-claim'&&training.has(this))return done;
    if(a.kind==='device-learner'){
      if(!training.has(this))return invalid('학습장치를 먼저 받아 주세요.');
      if(a.uid!==null&&(!p||species.get(p.id)?.generation>this.maxGeneration()))return invalid('해당 동료를 사용할 수 없어요.');
      if(a.uid===this.data.trainingDevice.learnerUid)return done;
    }
    if(['select','slot','evolve'].includes(a.kind)&&!(a.kind==='slot'&&a.uid===null)&&(!p||species.get(p.id)?.generation>this.maxGeneration()))return invalid('해당 동료를 사용할 수 없어요.');
    if(a.kind==='select'&&a.uid===this.data.activeId)return done;
    if(a.kind==='select'&&!this.data.slots.includes(a.uid)&&this.selectionSlot()<0||a.kind==='slot'&&this.slotChangeLocked(a.slot,a.uid))return invalid(lockedSlotNotice);
    if(a.kind==='slot'&&a.uid===null){
      if(this.data.slots[a.slot]===null)return done;
      if(!this.data.slots.some((uid,i)=>i!==a.slot&&uid!==null&&!this.isBoarded(uid)))return invalid('모험할 동료 한 마리는 남겨 주세요.');
    }
    if(a.kind==='evolve'){
      if(p.id===a.to)return done;
      if(p.id!==a.from||!this.evolutions(a.uid,now).some(e=>e.to===a.to))return invalid('동료의 진화 경로가 바뀌었어요.');
      const reason=this.deviceEvolutionWait(a);
      if(reason)return wait(reason);
    }
    if(a.kind==='daycare-start'){
      const access=nursery.access(this,now);if(!access.atLocation)return invalid(access.reason);
      const preview=nursery.predict(this,a.parents);if(!preview.compatible)return invalid(preview.reason);
    }
    if(a.kind==='daycare-withdraw'&&!this.data.daycare||a.kind==='abandon'&&b?.kind!=='trainer')return done;
    if(a.kind.startsWith('johto-')){
      if(!this.data.champion)return invalid('챔피언이 된 뒤 선택할 수 있어요.');
      if(this.data.johtoUnlocked||a.kind==='johto-stay'&&this.data.johtoDeferred)return done;
      if(a.kind==='johto-unlock'){const reason=regionTransfer.validate(this.data.caught,a.speciesIds);if(reason)return invalid(reason);}
    }
    // A persistent blocker should stay visible even while attacks keep playing.
    if(a.kind==='select'&&this.isBoarded(a.uid))return wait('키우미집에서 데려오면 출전해요.');
    if(this.data.pendingBattle||now<this.data.switchUntil||now<this.nextTick)return wait('진행 중인 동작이 끝나면 실행해요.');
    if(b&&(b.foe.hp<=0||b.party[this.data.activeId]?.hp<=0))return wait('기절과 배틀 결과를 기다려요.');
    if(a.kind==='select'){
      if(this.isBoarded(a.uid))return wait('키우미집에서 데려오면 출전해요.');
      if(b&&(b.party[a.uid]?.hp<=0||b.kind==='trainer'&&!b.party[a.uid]))return wait('배틀 종료 후 회복·출전해요.');
      if(b){const blocked=battleEngine.switchWait(this,b,a.uid);if(blocked)return wait(blocked==='turn'?'이번 턴이 끝나면 출전해요.':'교체할 수 있게 되면 출전해요.');}
    }else if(a.kind==='daycare-withdraw'||a.kind==='abandon'){
      // These can resolve a waiting request without needing another battle to finish.
    }else{
      if(b)return wait('현재 배틀이 끝나면 실행해요.');
      if(a.uid&&this.isBoarded(a.uid))return wait('키우미집에서 데려오면 실행해요.');
      if(a.kind==='slot'&&this.data.slots[a.slot]===a.uid)return done;
      if(a.kind==='evolve'){
        const rule=this.evolutions(a.uid,now).find(e=>e.to===a.to);
        if(a.deviceAuto&&training.reserveForMissingEvolution(this,rule))return invalid('미등록 진화에 필요한 한정 도구를 남겼어요.');
        if(!rule.ready)return wait('진화 조건 대기 · '+(rule.conditions||'조건을 충족하면 진화해요.'));
      }
      if(a.kind==='device-claim'&&!training.canClaim(this))return wait('학습장치를 아직 얻지 못했어요.');
      if(a.kind==='daycare-start'){
        if(this.data.egg)return wait('현재 알이 부화하면 맡겨요.');
        if(this.data.daycare&&!this.data.daycare.produced)return wait('키우미집에서 현재 알을 얻은 뒤 맡겨요.');
      }
    }
    return {state:'ready',reason:'곧 실행해요.'};
  }
  executeAction(a,now){
    let result=false;const previousActive=this.data.activeId;
    if(a.kind==='travel')result=this.travelTo?.(a.location,now,a.position)||false;
    if(a.kind==='world-pass')result=this.passCheckpoint?.(a.location,now)||false;
    if(a.kind==='select'){result=this.select(a.uid,now);if(result)this.data.manualSelection=true;}
    if(a.kind==='slot'){
      const removed=a.uid===null?this.data.slots[a.slot]:null;
      result=this.setSlot(a.slot,a.uid,now);
      if(result&&removed!==null)this.cancelPlacementRequests(removed,now,a.id);
    }
    if(result&&a.kind==='slot'&&previousActive!==this.data.activeId)this.data.manualSelection=true;
    if(result&&a.kind==='slot'&&a.uid!==null&&this.data.collectionPartyPending){
      // An explicit placement wins over the rotation already waiting to run.
      (this.data.collectionPartyJoined||=[]).push(a.uid);
    }
    if(a.kind==='evolve')result=this.evolve(a.uid,a.to,now);
    if(a.kind==='daycare-start')result=nursery.start(this,a.parents,now);
    if(a.kind==='daycare-withdraw')result=nursery.withdraw(this,now);
    if(a.kind==='abandon')result=this.abandon(now);
    if(a.kind==='johto-stay')result=this.stayInKanto(now);
    if(a.kind==='johto-unlock')result=this.unlockJohto(now,a.speciesIds);
    if(a.kind==='device-claim')result=training.claim(this,now);
    if(a.kind==='device-learner'){
      this.data.trainingDevice.learnerUid=a.uid;result=true;
      this.log(this.actionName(a)+' 완료','training',a.uid?this.data.owned[a.uid].id:null,now);
    }
    if(result&&['select','slot'].includes(a.kind))this.log(this.actionName(a)+' 완료','switch',this.data.owned[a.uid]?.id||null,now);
    return result;
  }
  requestAction(kind,value,now=Date.now()){
    if(kind==='slot-lock')return this.setSlotLock(value?.slot,value?.locked,now);
    const payload=actionPayload(kind,value);if(!payload)return false;
    const a={kind,...payload,queuedAt:now};
    if(kind==='evolve')a.from=this.data.owned[a.uid]?.id;
    const status=this.actionStatus(a,now);if(status.state==='invalid')return false;
    if(kind==='select'&&status.state==='done')return true;
    if(kind==='slot'&&a.uid===null)this.cancelPlacementRequests(this.data.slots[a.slot],now);
    const sameIntent=q=>q.kind===kind&&(kind==='evolve'?q.uid===a.uid:kind==='slot'?q.slot===a.slot:true)||kind.startsWith('johto-')&&q.kind.startsWith('johto-');
    const existing=this.data.pendingActions.find(sameIntent);
    if(existing&&existing.deviceAuto===a.deviceAuto&&existing.location===a.location&&JSON.stringify(existing.position)===JSON.stringify(a.position)&&existing.uid===a.uid&&existing.to===a.to&&existing.from===a.from&&existing.slot===a.slot&&JSON.stringify(existing.parents)===JSON.stringify(a.parents)&&JSON.stringify(existing.speciesIds)===JSON.stringify(a.speciesIds))return true;
    if(!existing&&this.data.pendingActions.length>=32&&status.state!=='done')return false;
    if(existing)this.cancelAction(existing.id,now,'새 선택으로 변경');
    if(status.state==='done')return true;
    a.id=++this.data.actionSerial;
    if(status.state==='ready'&&!this.data.pendingActions.length&&this.executeAction(a,now))return true;
    this.data.pendingActions.push(a);
    this.log(this.actionName(a)+' 예약','info',null,now);return true;
  }
  cancelAction(id,now=Date.now(),reason='예약 취소'){
    const i=this.data.pendingActions.findIndex(a=>a.id===Number(id));if(i<0)return false;
    const [a]=this.data.pendingActions.splice(i,1);this.log(this.actionName(a)+' · '+reason,'info',null,now);return true;
  }
  cancelPlacementRequests(uid,now,beforeId=Infinity){
    if(uid===null)return;
    for(const a of [...this.data.pendingActions])if(a.id<beforeId&&a.uid===uid&&['select','slot'].includes(a.kind))this.cancelAction(a.id,now,'선택 칸에서 빼기로 취소');
  }
  processActions(now){
    for(const a of [...this.data.pendingActions]){
      const status=this.actionStatus(a,now);
      if(status.state==='waiting')continue;
      if(status.state==='invalid'){this.cancelAction(a.id,now,status.reason);return true;}
      if(status.state==='done'||this.executeAction(a,now)){
        this.data.pendingActions=this.data.pendingActions.filter(q=>q.id!==a.id);return true;
      }
    }
    return false;
  }
  pendingActions(now=Date.now()){
    return this.data.pendingActions.map(a=>({...a,name:this.actionName(a),...this.actionStatus(a,now)}));
  }
  autoLevelEvolution(now){
    if(this.data.battle)return false;
    for(const p of Object.values(this.data.owned)){
      if(this.data.pendingActions.some(a=>a.kind==='evolve'&&a.uid===p.uid))continue;
      const rule=this.evolutions(p.uid,now).find(e=>e.automatic&&e.ready);
      if(rule&&this.requestAction('evolve',{id:p.uid,to:rule.to},now))return true;
    }
    return false;
  }
  placeAcquiredPartner(uid){
    const d=this.data,slots=d.battle?.previousTrainingParty?.slots||d.slots;
    const occupied=slots.indexOf(uid),slot=occupied===-1?this.openSlot(slots):occupied;
    if(slot!==-1){
      slots[slot]=uid;
      d.collectionPartyJoined=(d.collectionPartyJoined||[]).filter(member=>member!==uid&&slots.includes(member));
      d.collectionPartyJoined.push(uid);
    }
    d.collectionPartyPending=true;
  }
  rotateCollectionParty(now,explicit=false){
    const d=this.data;
    if(!d.collectionPartyPending||d.battle||d.suspendedWild||(!explicit&&d.pendingChallenge))return false;
    d.collectionPartyPending=false;
    // A capture can fill a slot and queue collection rotation at the same time.
    const joined=new Set(explicit?[]:d.collectionPartyJoined);
    if(d.storyTravel?.outing?.kind==='training')joined.add(d.storyTravel.outing.id);
    if(d.manualSelection)joined.add(d.activeId);
    for(const a of d.pendingActions){
      if(['slot','select','evolve','device-learner'].includes(a.kind))joined.add(a.uid);
      if(a.kind==='daycare-start')for(const uid of a.parents)joined.add(uid);
    }
    delete d.collectionPartyJoined;
    const hasMissing=id=>{
      const parent=species.get(id);
      return parent.evolutions.some(e=>e.trigger===1&&!e.item&&species.get(e.to)?.generation<=this.maxGeneration()&&
        possibleEvolution(parent,e)&&(!d.caught[e.to]||hasMissing(e.to)));
    };
    const activeSpecies=new Set(d.slots.map(uid=>d.owned[uid]?.id));
    const candidates=Object.values(d.owned).filter(p=>p.level<100&&!joined.has(p.uid)&&!d.slots.includes(p.uid)&&!activeSpecies.has(p.id)&&
      !this.isBoarded(p.uid)&&p.uid!==d.trainingDevice.learnerUid&&hasMissing(p.id))
      .sort((a,b)=>a.id-b.id||a.uid-b.uid);
    let changed=false;
    for(const [slot,uid] of d.slots.entries()){
      const old=d.owned[uid];
      if(d.slotLocks[slot]||(!old&&!explicit))continue;
      if(old&&(joined.has(uid)||this.isBoarded(uid)||d.trainingDevice.learnerUid===uid||old.level<100&&hasMissing(old.id)))continue;
      const index=candidates.findIndex(p=>!activeSpecies.has(p.id));
      if(index<0)break;
      const [next]=candidates.splice(index,1);
      d.slots[slot]=next.uid;activeSpecies.add(next.id);
      if(d.activeId===uid)d.activeId=next.uid;
      this.log('도감 육성 · '+species.get(next.id).name+' 출전 칸 배치','switch',next.id,now);
      changed=true;
    }
    return changed;
  }
  addPokemon(id,level,origin,now=Date.now(),register=true){
    if(!species.has(id)||species.get(id).generation>this.maxGeneration())return false;
    let uid=id;if(this.data.owned[uid]){while(this.data.owned[this.data.nextUid])this.data.nextUid++;uid=this.data.nextUid++;}
    const abilitySlot=Math.floor(this.random()*species.get(id).abilities.length);
    this.data.owned[uid]={uid,id,level,formEntryLevel:level,xp:xpAt(id,level),moves:learnedMoves(id,level),moveMemory:[],abilitySlot,ability:abilityFor(id,abilitySlot),happiness:70,gender:nursery.genderFor(id,this.random),origin,obtainedAt:now};
    moveAccess.update(this.data.owned[uid]);
    this.data.seen[id]=this.data.seen[id]||now;if(register){this.data.caught[id]=this.data.caught[id]||now;this.data.seasonCaught[id]=this.data.seasonCaught[id]||now;if(acquiredOrigins.has(origin))this.placeAcquiredPartner(uid);}return uid;
  }
  awardStarterGift(badge,now){
    const gift=STARTER_GIFTS.find(g=>g.badge===badge);
    if(!gift||!this.data.badges.includes(badge)||this.data.starterGifts[gift.id])return false;
    const uid=this.addPokemon(gift.id,10,'gift',now);if(!uid)return false;
    this.data.starterGifts[gift.id]=now;
    this.log(`${db.bosses.find(b=>b.id===badge).name}에게 ${species.get(gift.id).name} Lv.10을 받았다!`,'gift',gift.id,now);return uid;
  }
  log(text,kind='info',id=null,now=Date.now()){journal.record(this.data,{at:now,text,kind,id});}
  memberCombatant(p){return combatant(p.id,p.level,p.moves,p);}
  animate(kind,details={},now=Date.now()){
    if(kind!=='capture'&&this.data.captureAnimation&&!this.data.captureAnimation.caught)this.data.captureAnimation=null;
    this.data.animation={serial:++this.data.eventSerial,kind,at:now,...details};
    if(kind==='switch'){this.data.animation.fromName=species.get(details.from).name;this.data.animation.toName=species.get(details.to).name;}
    if(kind!=='capture'){
      this.data.animation.duration=pacing.duration(this.data.animation);
      this.holdUntil(now+this.data.animation.duration);
    }
  }
  holdUntil(at){this.data.switchUntil=Math.max(this.data.switchUntil||0,at);this.nextTick=Math.max(this.nextTick,at);}
  deferBattle(kind,at){this.data.pendingBattle={kind,at};this.holdUntil(at);}
  showFaint(now){
    const b=this.data.battle,hero=b.party[this.data.activeId],sides=[];
    if(hero.hp<=0)sides.push('hero');if(b.foe.hp<=0)sides.push('foe');
    this.animate('faint',{sides,text:sides.map(side=>species.get(side==='hero'?hero.id:b.foe.id).name+' 기절!').join(' · ')},now);
    this.deferBattle('faint',now+this.data.animation.duration);
  }
  finishBattleEvent(now){
    const pending=this.data.pendingBattle;this.data.pendingBattle=null;
    const b=this.data.battle;if(!b)return false;
    if(pending.kind==='story-next'){
      const next=training.nextRocket(this);if(!b.rocketChain||!next)return false;
      if(b.party[this.data.activeId]?.hp<=0){
        this.handleFaint(now);if(this.data.battle===b)this.deferBattle('story-next',this.data.switchUntil);return true;
      }
      b.bossIndex=next;b.storyId=next;b.foeIndex=0;this.nextTrainer(now);this.log(this.challengeName(next)+' 도전 시작','challenge',null,now);return true;
    }
    // Old saves scheduled a free throw between attacks. Resume the native turn;
    // the next legal player action will now spend its turn on a ball.
    if(pending.kind==='capture')return true;
    if(pending.kind==='capture-result')return this.finishCapture(pending,now);
    if(pending.kind==='after-action'){this.showFaint(now);return true;}
    if(pending.kind==='draw'){
      this.log('긴 배틀을 마치고 회복했다','draw',null,now);
      b.drawn=true;
      if(b.kind==='trainer'||b.storyId)this.endChallenge(false,now);else{this.onWildEnd?.(b,now);this.data.battle=null;this.animate('result',{text:'긴 배틀을 마치고 잠시 쉬어가요.'},now);}
      return true;
    }
    const hero=b.party[this.data.activeId];
    if(hero.hp<=0&&b.kind==='trainer'&&!this.availablePartners().length){this.endChallenge(false,now);return true;}
    if(b.foe.hp<=0){
      this.defeatOpponent(now);if(this.data.battle!==b)return true;
      if(b.simBoss!==b.bossIndex)battleEngine.invalidate(b);
      if(hero.hp<=0&&this.data.pendingBattle?.kind!=='story-next')this.deferBattle('replace',this.data.switchUntil);
    }else if(hero.hp<=0)this.handleFaint(now);
    return true;
  }
  availablePartners(){
    const b=this.data.battle;
    return this.data.slots.filter(uid=>{
      const p=this.data.owned[uid];
      return p&&species.get(p.id).generation<=this.maxGeneration()&&!this.isBoarded(uid)&&
        (!b||(b.party[uid]?b.party[uid].hp>0:b.kind==='wild'));
    });
  }
  switchToLowest(reason,now){
    if(reason==='balance'&&this.data.storyTravel?.outing&&require('../shared/dex-travel.cjs').lead(this)!==undefined)return false;
    const available=this.availablePartners();if(!available.length)return false;
    const levels=available.map(uid=>this.data.owned[uid].level),lowest=Math.min(...levels);
    if(reason==='balance'&&(this.data.battle||Math.max(...levels)-lowest<5))return false;
    const from=this.data.owned[this.data.activeId];
    // Keep an already-lowest partner; otherwise break ties by the user's slot order.
    const next=available.includes(from.uid)&&from.level===lowest?from.uid:available.find(uid=>this.data.owned[uid].level===lowest);
    if(!this.select(next,now))return false;
    const to=this.data.owned[next],text=reason==='faint'?
      `${species.get(from.id).name} 기절 · ${species.get(to.id).name} Lv.${to.level} 출전`:
      `레벨 균형 · ${species.get(from.id).name} Lv.${from.level} → ${species.get(to.id).name} Lv.${to.level}`;
    this.data.animation.reason=reason;this.data.animation.text=text;
    this.log(text,'switch',to.id,now);return true;
  }
  prepareTrainerLead(){
    const b=this.data.battle;
    // Choose before native entry: no recall, switch turn, or entry ability from
    // the partner that was adventuring in the wild.
    if(b?.kind!=='trainer'||b.foeIndex!==0||b.sim||b.simBoss!==undefined||b.pendingSwitch||b.manualMatchup)return false;
    const next=battleEngine.bestPartner(this,b);if(next===null)return false;
    this.data.activeId=next;delete b.matchupPending;return true;
  }
  switchToMatchup(reason,now){
    const b=this.data.battle,next=battleEngine.bestPartner(this,b);
    if(next===null||next===this.data.activeId){delete b.matchupPending;return false;}
    const from=this.data.owned[this.data.activeId];
    if(!this.select(next,now))return false;
    delete b.manualMatchup;
    const to=this.data.owned[next],text=(reason==='faint'?species.get(from.id).name+' 기절 · ':'상성 판단 · ')+species.get(to.id).name+' Lv.'+to.level+' 출전';
    this.data.animation.reason=reason;this.data.animation.text=text;this.log(text,'switch',to.id,now);return true;
  }
  handleFaint(now){
    if(this.data.battle.kind==='trainer'?this.switchToMatchup('faint',now):this.switchToLowest('faint',now))return;
    const b=this.data.battle;
    if(b.kind==='trainer'||b.storyId)this.endChallenge(false,now);
    else{const text=`${species.get(b.foe.id).name}에게 패배 · 동료들을 회복했다`;this.log(text,'loss',null,now);this.onWildEnd?.(b,now);this.data.battle=null;this.animate('result',{text},now);}
  }
  select(id,now=Date.now()){
    id=Number(id);
    if(!this.data.owned[id]||species.get(this.data.owned[id].id).generation>this.maxGeneration()||this.isBoarded(id)||id===this.data.activeId||this.data.pendingBattle||now<this.data.switchUntil)return false;
    const battle=this.data.battle;
    if(battle&&(battle.party[id]?.hp<=0||(battle.kind==='trainer'&&!battle.party[id])))return false;
    if(battle&&!battleEngine.canSwitch(this,battle,id))return false;
    if(!this.data.slots.includes(id)){
      const slot=this.selectionSlot();if(slot<0||battle?.kind==='trainer')return false;
      this.data.slots[slot]=id;
    }
    const from=this.data.activeId,fromPokemon=this.snapshot(now).hero;
    if(battle)battleEngine.addPartner(this,battle,id);
    this.data.activeId=id;
    if(battle){battle.pendingSwitch=id;delete battle.matchupPending;if(battle.kind==='trainer')battle.manualMatchup=true;}
    this.animate('switch',{from:this.data.owned[from].id,to:this.data.owned[id].id,fromPokemon,toPokemon:this.snapshot(now).hero,text:`${species.get(this.data.owned[id].id).name}, 너로 정했다!`},now);return true;
  }
  setSlot(slot,id,now=Date.now()){
    slot=Number(slot);id=id===null?null:Number(id);
    if(!Number.isInteger(slot)||slot<0||slot>=PARTY_SIZE||this.data.battle?.kind==='trainer'||this.data.pendingBattle||now<this.data.switchUntil)return false;
    if(this.slotChangeLocked(slot,id))return false;
    if(id===null){
      if(this.data.battle)return false;
      const next=this.data.slots.find((uid,i)=>i!==slot&&uid!==null&&!this.isBoarded(uid));if(next===undefined)return false;
      if(this.data.slots[slot]===this.data.activeId&&!this.select(next,now))return false;
      this.data.slots[slot]=null;return true;
    }
    if(!this.data.owned[id]||species.get(this.data.owned[id].id).generation>this.maxGeneration()||this.isBoarded(id))return false;
    const old=this.data.slots[slot],other=this.data.slots.indexOf(id);if(old===id)return true;
    if(old===this.data.activeId){
      const positions=[...this.data.slots];
      if(!this.select(id,now))return false;
      // select() may fill an empty slot; placement owns the final positions.
      this.data.slots=positions;
    }
    this.data.slots[slot]=id;if(other>=0)this.data.slots[other]=old;return true;
  }
  evolutions(id,now=Date.now()){
    const p=this.data.owned[id];if(!p)return [];
    const parent=species.get(p.id);
    return parent.evolutions.filter(e=>species.get(e.to)?.generation<=this.maxGeneration()&&possibleEvolution(parent,e)).map(e=>{
      const hour=new Date((e.happiness&&p.lastLevelUpAt||now)+9*3600000).getUTCHours(),day=hour>=4&&hour<18;
      let ready=(!e.level||p.level>=e.level)&&(!e.happiness||p.happiness>=e.happiness)&&(!e.item||(this.data.inventory[e.item]||0)>0)&&(!e.time||(e.time==='day'?day:!day));
      if(e.relativeStats!==null){const s=combatant(p.id,p.level,p.moves).stats;ready=ready&&Math.sign(s[2]-s[3])===e.relativeStats;}
      const item=db.items.find(i=>i.id===e.item);
      if(e.trigger===2)ready=ready&&training.hasLearnedLevel(this,p);
      const conditions=[e.level&&`Lv.${e.level}`,e.happiness&&`친밀도 ${p.happiness}/${e.happiness}`,e.time==='day'&&'낮',e.time==='night'&&'밤',item&&`${item.name} ${(this.data.inventory[e.item]||0)}개`,e.trigger===2&&(!training.has(this)?'학습장치 획득 필요':training.hasLearnedLevel(this,p)?'학습장치로 1레벨 상승 완료':'이 모습에서 학습장치로 1레벨 상승 필요')].filter(Boolean).join(' · ');
      const automatic=e.trigger===1,waitingForLevelUp=automatic&&(p.level<=p.formEntryLevel||e.happiness&&!p.friendshipEvolutionTargets?.includes(e.to));
      return {...e,name:species.get(e.to).name,automatic,waitingForLevelUp,...(e.trigger===2?{learned:training.hasLearnedLevel(this,p)}:{}),ready:ready&&!waitingForLevelUp&&!this.isBoarded(id),conditions};
    });
  }
  evolve(uid,to,now=Date.now()){
    uid=Number(uid);to=Number(to);if(this.data.battle?.kind==='trainer'||this.data.pendingBattle||now<this.data.switchUntil||this.isBoarded(uid))return false;
    const rule=this.evolutions(uid,now).find(e=>e.to===to&&e.ready);if(!rule)return false;
    const p=this.data.owned[uid],from=p.id,fromPokemon=this.snapshot(now).hero;if(rule.item){consumables.initEvolutionItems(this.data);this.data.inventory[rule.item]--;}
    moveAccess.update(p);p.id=to;p.formEntryLevel=p.level;delete p.deviceLevelUp;p.ability=abilityFor(to,p.abilitySlot);moveAccess.update(p);p.xp=xpAt(to,p.level)+Math.max(0,p.xp-xpAt(from,p.level));
    this.data.seen[to]=this.data.seen[to]||now;this.data.caught[to]=this.data.caught[to]||now;
    this.data.seasonCaught[to]=this.data.seasonCaught[to]||now;
    this.data.collectionPartyPending=true;
    const old=this.data.battle?.party[uid];
    if(old){const fresh=this.memberCombatant(p);fresh.hp=old.hp>0?Math.max(1,Math.round(fresh.maxHp*old.hp/old.maxHp)):0;this.data.battle.party[uid]=fresh;battleEngine.invalidate(this.data.battle);}
    this.log(species.get(from).name+' → '+species.get(to).name+' 진화!','evolution',to,now);
    if(this.data.activeId===uid)this.animate('switch',{from,to,fromPokemon,toPokemon:this.snapshot(now).hero,text:species.get(to).name+'로 진화했다!'},now);return true;
  }
  newWild(now,options=this.wildOptions()){
    const hero=this.data.owned[this.data.activeId],id=pickWild(this.maxGeneration(),this.random,hero.level,options),p=species.get(id);
    if(!p)return false;
    this.data.manualSelection=false;
    this.data.pendingBattle=null;
    this.data.captureAnimation=null;
    const low=options.minimumEncounterLevel===undefined?Math.max(wildMinimum(p),hero.level-5):Math.max(wildMinimum(p),options.minimumEncounterLevel);
    const high=options.minimumEncounterLevel===undefined?Math.min(options.maximumLevel,hero.level+5):options.maximumLevel;
    const level=options.minimumEncounterLevel===undefined?Math.max(wildMinimum(p),Math.min(options.maximumLevel,hero.level-5+Math.floor(this.random()*11))):low+Math.floor(this.random()*(Math.max(low,high)-low+1));
    const party=Object.fromEntries(this.data.slots.filter(uid=>uid!==null&&!this.isBoarded(uid)).map(uid=>[uid,this.memberCombatant(this.data.owned[uid])]));
    this.data.battle={kind:'wild',foe:combatant(id,level,null,{abilitySlot:Math.floor(this.random()*p.abilities.length),gender:nursery.genderFor(id,this.random)}),party,turn:0,captureAttempts:0,startedAt:now,...(options.location?{location:options.location}:{})};
    const first=!this.data.seen[id];this.data.seen[id]=this.data.seen[id]||now;
    this.animate('encounter',{text:`야생 ${p.name} Lv.${level} 등장!`,id},now);
    if(first||p.legendary||p.mythical)this.log(`${p.name} Lv.${level} 발견`,'encounter',id,now);
  }
  canChallenge(index){
    if(training.battles[index])return training.canChallenge(this,index);
    return Number.isInteger(index)&&index>=0&&index<=8&&(index!==3||!!this.data.trainingDevice.rocketWonAt)&&(index!==4||training.routeOpen(this))&&(index===8?this.data.badges.length>=8:index<=this.data.badges.length&&!this.data.badges.includes(db.bosses[index].id));
  }
  trainerRevealed(boss){
    return !SECRET_TRAINERS.has(boss.id)||!!this.data.trainerSeen[boss.id]||this.data.badges.includes(boss.id)||
      boss.id==='giovanni'&&this.canChallenge(7)||
      boss.id==='champion'&&(this.data.champion||this.data.leagueBest>=4)||
      this.data.battle?.kind==='trainer'&&!this.data.battle.storyId&&db.bosses[this.data.battle.bossIndex]?.id===boss.id;
  }
  challengeName(index){return training.battles[index]?.name||(index===8?'포켓몬 리그':(this.trainerRevealed(db.bosses[index])?db.bosses[index].name:'???')+' 체육관');}
  challenge(index,now=Date.now()){
    index=training.battles[index]?index:Number(index);
    if(!this.canChallenge(index)||this.data.battle?.kind==='trainer'&&index!=='road-snorlax'||this.data.battle?.kind==='wild'&&!!this.data.battle.storyId||this.data.battle?.storyId===index)return false;
    if(this.data.pendingChallenge)return this.data.pendingChallenge.index===index;
    if(this.data.battle||this.data.pendingBattle||now<this.data.switchUntil||now<this.nextTick){
      this.data.pendingChallenge={index,queuedAt:now};
      this.log(this.challengeName(index)+' 도전 예약 · 진행 중인 동작 후 시작','challenge',null,now);return true;
    }
    return this.startChallenge(index,now);
  }
  cancelChallenge(now=Date.now()){
    if(!this.data.pendingChallenge)return false;
    this.log(this.challengeName(this.data.pendingChallenge.index)+' 도전 예약 취소','challenge',null,now);
    this.data.pendingChallenge=null;return true;
  }
  handoffChallenge(now){
    const d=this.data,b=d.battle,q=d.pendingChallenge;
    if(!q||now<this.nextTick||now<d.switchUntil)return false;
    // A rolled capture, knockout and its rewards must resolve exactly once.
    // A future throw has not started yet and travels with the paused battle.
    if(!b||b.kind!=='wild'||d.suspendedWild||b.party[d.activeId]?.hp<=0||b.foe.hp<=0||d.pendingBattle&&d.pendingBattle.kind!=='capture')return false;
    if(!this.canChallenge(q.index)){this.cancelChallenge(now);return true;}
    b.suspension={activeId:d.activeId,manualSelection:d.manualSelection,pendingBattle:d.pendingBattle};
    d.suspendedWild=b;d.battle=null;d.pendingBattle=null;d.captureAnimation=null;
    if(!this.startChallenge(q.index,now)){this.restoreWild(now);this.cancelChallenge(now);}
    // Exploration opens a dialogue rather than a second battle.
    else if(!d.battle)this.restoreWild(now);
    return true;
  }
  restoreWild(now){
    const d=this.data,b=d.suspendedWild,trainingParty=d.battle?.previousTrainingParty;
    if(trainingParty){d.slots=trainingParty.slots;d.activeId=trainingParty.activeId;}
    d.pendingBattle=null;d.battle=b;d.suspendedWild=null;
    if(!b)return;
    d.captureAnimation=null;
    const paused=b.suspension;delete b.suspension;
    if(paused&&d.owned[paused.activeId]&&d.slots.includes(paused.activeId)&&!this.isBoarded(paused.activeId))d.activeId=paused.activeId;
    d.manualSelection=paused?.manualSelection||false;
    if(this.platform==='mobile')b.resumeAfterLock=this.lockEpoch||0;
    if(paused?.pendingBattle)d.pendingBattle={...paused.pendingBattle,at:now};
    if(!b.party[d.activeId])battleEngine.addPartner(this,b,d.activeId);
  }
  controlTick(now=Date.now()){
    if(this.presentation?.()||now<this.nextTick||now<this.data.switchUntil)return false;
    // Finish only the pending handoff/result, without buying another wild attack.
    if(this.data.pendingChallenge||this.seasonDue(now)&&(!this.data.battle||this.data.pendingBattle?.kind==='capture-result'))return this.tick(now);
    return this.processActions(now)||this.autoLevelEvolution(now)||this.rotateCollectionParty(now);
  }
  startChallenge(index,now){
    if(!this.canChallenge(index)||this.data.battle||this.data.pendingBattle||now<this.data.switchUntil)return false;
    this.data.pendingChallenge=null;
    this.data.manualSelection=false;
    this.data.captureAnimation=null;
    const party=Object.fromEntries(this.data.slots.filter(id=>id!==null&&!this.isBoarded(id)).map(id=>{const p=this.data.owned[id];return [id,this.memberCombatant(p)];}));
    const snorlax=index==='road-snorlax';
    this.data.battle={kind:snorlax?'wild':'trainer',bossIndex:index,storyId:training.battles[index]?index:null,rocketChain:training.rocketOrder.includes(index),foeIndex:0,party,turn:0,captureAttempts:0,startedAt:now};
    this.nextTrainer(now);
    this.log(this.challengeName(index)+' 도전 시작','challenge',null,now);return true;
  }
  challengeAssistId(b){
    if(b.johtoLeague)return 'j-league';
    if(!b.storyId&&Number.isInteger(b.bossIndex)&&b.bossIndex>=8&&b.bossIndex<db.bosses.length)return 8;
    return b.storyId??b.bossIndex;
  }
  challengeAssistBoss(id){
    if(Number.isInteger(id)&&id>=0&&id<8)return db.bosses[id];
    // The league is one attempt. Rank against all five actual teams once,
    // and keep that party (including its remaining HP and PP) between stages.
    if(id===8){
      const teams=db.bosses.slice(8).map((_,i)=>this.battleBoss({kind:'trainer',bossIndex:i+8,mobileLeagueRevision:1}).team);
      return {team:teams.flat(),stages:teams.map(t=>t.length)};
    }
    const rival=require('../shared/rivals.cjs').byId.get(id);
    if(rival?.stage>0)return rival;
    if(this.data.johtoUnlocked&&typeof id==='string'){
      const J=require('../shared/johto.cjs'),n=J.nodes.get(id);
      if(id==='j-league')return {team:J.league.flatMap(stage=>stage.team),stages:J.league.map(stage=>stage.team.length)};
      if(n&&(['gym','kanto-gym','trainer'].includes(n.type)||n.type==='rival'&&n.index>0))return J.battleBoss(this,id);
    }else if(typeof id==='string'){
      const n=require('../shared/kanto-journey.cjs').nodes.get(id);
      if(n?.team&&!n.automatic)return n;
      if(training.rocketOrder.includes(id)||require('../shared/rescue.cjs').byId.has(id)||require('../shared/silph.cjs').byId.has(id)){
        return this.battleBoss({kind:'trainer',storyId:id,bossIndex:id,mobileStoryRevision:3});
      }
    }
    return null;
  }
  challengeLossCount(id){
    return this.data.challengeDefeats?.[id]||0;
  }
  recommendedChallengeParty(id){
    if(this.data.partyMode!=='clear'&&this.challengeLossCount(id)<10)return null;
    const group=require('../shared/story-party.cjs').segment(this,id);
    return group?this.planStoryParty(group,false):null;
  }
  planStoryParty(boss,preview=true){
    const {id}=boss;
    const owned=Object.values(this.data.owned).filter(p=>!this.isBoarded(p.uid)&&species.get(p.id).generation<=this.maxGeneration());
    const fixed=this.data.slots.filter((uid,i)=>this.data.slotLocks[i]&&owned.some(p=>p.uid===uid));
    const capacity=fixed.length+this.data.slotLocks.filter(locked=>!locked).length;
    const losses=this.challengeLossCount(id),study=this.data.challengeStudy?.[id];
    const options={losses,study,stages:boss.stages};
    const key=JSON.stringify([id,losses>=30?30:losses>=20?20:10,losses>=30?study?.losses:null,boss.team,boss.stages,fixed,capacity,
      owned.map(p=>[p.uid,p.id,p.level,p.moves,p.ability,p.abilitySlot,p.gender,p.happiness])]);
    if(this.challengeAssistCache?.key===key)return this.challengeAssistCache.party;
    const party=battleEngine.recommendedParty(this,owned,boss.team,fixed,capacity,options);
    if(!preview)this.challengeAssistCache={id,key,party,practice:options.practice};
    return party;
  }
  arrangeStoryParty(team){
    const {slots,slotLocks}=this.data;
    const replacements=team.filter(uid=>!slots.includes(uid));
    return slots.map((uid,i)=>slotLocks[i]||team.includes(uid)?uid:replacements.shift()??null);
  }
  useChallengeAssist(b,now){
    if(b.foeIndex!==0||b.previousTrainingParty||b.activityTrainer)return;
    const id=this.challengeAssistId(b);
    if(id===8&&b.bossIndex!==8||b.johtoLeague&&b.foeStage!==0)return;
    const team=this.recommendedChallengeParty(id);
    if(!team?.length)return;
    if(this.challengeAssistCache?.practice)b.practice=this.challengeAssistCache.practice;
    const current=this.data.slots.filter(uid=>uid!==null&&!this.isBoarded(uid));
    if(current.length===team.length&&team.every(uid=>current.includes(uid)))return;
    // A suspended wild battle owns its original combatants until it resumes.
    const temporary=this.data.partyMode!=='clear'||!!this.data.suspendedWild;
    if(temporary)b.previousTrainingParty={slots:[...this.data.slots],activeId:this.data.activeId};
    else delete this.data.clearPartyTarget;
    this.data.slots=this.arrangeStoryParty(team);
    this.data.activeId=team[0];
    b.party=Object.fromEntries(team.map(uid=>[uid,this.memberCombatant(this.data.owned[uid])]));
    this.log(temporary?'추천 팀으로 도전했어요. 승부가 끝나면 기존 출전 팀으로 돌아와요.':'클리어 우선 · 이번 상대에 맞춰 파티를 편성했어요.','challenge',null,now);
  }
  nextTrainer(now){
    const b=this.data.battle,boss=this.battleBoss(b),enemy=boss.team[b.foeIndex];
    if(b.kind==='trainer')this.useChallengeAssist(b,now);
    if(b.kind==='trainer'&&b.foeIndex===0&&b.simBoss!==(b.storyId||b.bossIndex))battleEngine.invalidate(b);
    if(!b.storyId&&SECRET_TRAINERS.has(boss.id))this.data.trainerSeen[boss.id] ||= now;
    discovery.remember(this,boss.id,now);
    b.foe=combatant(enemy.id,enemy.level,enemy.moves);b.turn=0;
    if(b.kind==='trainer'){b.matchupRevision=1;b.matchupPending=true;delete b.manualMatchup;delete b.aiLastSwitch;delete b.shiftUsed;this.prepareTrainerLead();}
    this.data.seen[enemy.id]=this.data.seen[enemy.id]||now;this.animate('encounter',{id:enemy.id,text:b.storyId==='road-snorlax'?'포켓몬피리를 불었다! 잠만보 Lv.30이 깨어났다!':`${boss.name}의 ${species.get(enemy.id).name}!`},now);
  }
  abandon(now=Date.now()){
    if(this.data.battle?.kind!=='trainer')return false;
    this.data.pendingBattle=null;
    this.log('도전을 마치고 모험으로 돌아왔다','challenge',null,now);this.endChallenge(true,now);return true;
  }
  endChallenge(won,now){
    const b=this.data.battle,boss=this.battleBoss(b);if(!won)this.log(`${boss.name}에게 패배 · 포켓몬들이 회복했다`,'loss',null,now);
    this.data.pendingBattle=null;
    this.restoreWild(now);
    if(this.data.animation?.kind!=='champion')this.animate('result',{text:won?(b.storyId&&(b.storyId==='rocket-giovanni'?this.data.trainingDevice.rocketWonAt:this.data.trainingDevice.snorlaxWonAt)?boss.name+'에게 승리!':this.data.badges.includes(boss.id)?boss.badge+' 획득!':'모험으로 돌아왔어!'):'포켓몬들이 기절했다. 잠시 쉬고 다시 도전하자!'},now);
  }
  gainXp(uid,gained,now){
    const p=this.data.owned[uid],before=p.level;if(gained<=0)return 0;
    const actual=Math.max(0,Math.min(gained,xpAt(p.id,100)-p.xp));
    journal.increment(this.data,'xp',actual);
    p.xp+=actual;p.level=levelAt(p.id,p.xp);
    if(p.level>before){
      friendship.levelUp(p,p.level-before);
      p.lastLevelUpAt=now;
      const hour=new Date(now+9*3600000).getUTCHours(),day=hour>=4&&hour<18;
      p.friendshipEvolutionTargets=species.get(p.id).evolutions.filter(e=>e.trigger===1&&e.happiness&&p.happiness>=e.happiness&&(!e.time||(e.time==='day'?day:!day))).map(e=>e.to);
      moveAccess.update(p);this.log(`${species.get(p.id).name} Lv.${before} → Lv.${p.level}`,'level',p.id,now);
      const mon=this.data.battle?.party[p.uid];if(mon){const fresh=combatant(p.id,p.level,p.moves),diff=fresh.maxHp-mon.maxHp;mon.level=p.level;mon.stats=fresh.stats;mon.maxHp=fresh.maxHp;mon.hp=mon.hp>0?Math.min(mon.maxHp,mon.hp+diff):0;mon.moves=[...p.moves];for(const id of p.moves)if(mon.pp[id]===undefined)mon.pp[id]=moves.get(id).pp;}
    }return actual;
  }
  experienceDivisor(){return 2;}
  awardXp(foe,trainer,now){
    // Classic unscaled XP: only the defeated species/level determine the base.
    // Round before the trainer bonus, as in the original integer calculation.
    let base=Math.max(1,Math.floor(species.get(foe.id).baseExperience*foe.level/7));
    if(trainer)base+=Math.floor(base/2);
    const boost=this.experienceBoost();
    // Slow future rewards after the original formula and collection bonus.
    // Saved XP/growth tables stay intact; device XP is 10% of this final award.
    const gained=Math.max(1,Math.floor((base+Math.floor(base*boost.percent/100))/this.experienceDivisor(trainer)));
    this.gainXp(this.data.activeId,gained,now);
    const uid=this.data.trainingDevice.learnerUid,p=this.data.owned[uid];
    if(training.has(this)&&p&&uid!==this.data.activeId&&!this.isBoarded(uid)&&species.get(p.id).generation<=this.maxGeneration()&&!(this.data.battle?.party[uid]?.hp<=0)){
      const before=p.level,shared=this.gainXp(uid,Math.floor(gained/10),now);
      if(shared)this.log(`${species.get(p.id).name} 학습장치 +${shared} 경험치`,'training',p.id,now);
      if(p.level>before)training.learnedLevel(this,p,before,now);
    }
    return gained;
  }
  defeatOpponent(now,captured=false){
    const b=this.data.battle,foe=b.foe;this.awardXp(foe,b.kind==='trainer'&&this.battleBoss(b)?.xpTrainer!==false,now);this.data.battles++;journal.increment(this.data,'wins');
    if(b.kind==='wild'){
      this.onWildEnd?.(b,now);
      const roadCleared=b.storyId==='road-snorlax'&&training.win(this,b.storyId,now,captured);
      if(!captured)this.log(`야생 ${species.get(foe.id).name}에게 승리했다!`,'win',foe.id,now);
      if(this.random()<consumables.economy.evolutionDropChance){
        const candidates=[...new Set(db.pokemon.filter(p=>p.generation<=this.maxGeneration()).flatMap(p=>p.evolutions.filter(e=>species.get(e.to)?.generation<=this.maxGeneration()).map(e=>e.item)).filter(id=>id&&!consumables.limitedById.has(id)))];
        const id=consumables.pickEvolutionItem(candidates,this.data.inventory,this.random);if(id){this.data.inventory[id]=(this.data.inventory[id]||0)+1;this.log(`${db.items.find(i=>i.id===id)?.name||'진화 도구'} 발견`,'item',null,now);}
      }
      const evolutionItem=consumables.dropEvolutionItem(this,b,captured);if(evolutionItem)this.log(db.items.find(i=>i.id===evolutionItem).name+' 발견','item',null,now);
      const found=consumables.drop(this.random);if(found){this.data.inventory[found.id]=(this.data.inventory[found.id]||0)+1;this.log(found.name+' 발견','item',null,now);}
      this.data.battle=null;if(b.storyId)this.restoreWild(now);if(roadCleared)this.animate('result',{text:training.has(this)?'학습장치를 받았다! 독수에게 도전할 수 있어요.':'잠만보가 비켜서 길이 열렸어요.'},now);else if(!captured||b.storyId)this.animate('result',{text:'야생 '+species.get(foe.id).name+(captured?' 포획!':'에게 승리했다!')},now);return;
    }
    b.foeIndex++;
    if(b.foeIndex<this.battleBoss(b).team.length){this.nextTrainer(now);return;}
    if(b.storyId){
      training.win(this,b.storyId,now);
      const next=b.rocketChain&&training.nextRocket(this);
      if(next){
        this.animate('result',{text:this.battleBoss(b).name+'에게 승리! 다음은 '+training.battles[next].name+'!'},now);
        this.deferBattle('story-next',this.data.switchUntil);return;
      }
      this.endChallenge(true,now);this.data.animation.text='로켓단을 모두 물리쳤다! 민화에게 도전할 수 있어요.';return;
    }
    const boss=this.battleBoss(b);this.log(`${boss.name}에게 승리!${boss.badge?' '+boss.badge+' 획득':''}`,'badge',null,now);
    if(b.bossIndex<8){if(!this.data.badges.includes(boss.id))this.data.badges.push(boss.id);const gift=this.awardStarterGift(boss.id,now),flute=boss.id==='erika'&&training.awardFlute(this,now);this.endChallenge(true,now);if(gift)this.data.animation.text=boss.name+'에게 승리! '+species.get(this.data.owned[gift].id).name+' Lv.10이 동료가 됐다!';if(flute)this.data.animation.text='민화에게 승리! 무지개뱃지와 포켓몬피리를 받았다!';}
    else if(b.bossIndex<12){
      this.data.leagueBest=Math.max(this.data.leagueBest,b.bossIndex-7);
      const next=this.battleBoss({...b,bossIndex:b.bossIndex+1});
      battleEngine.prepareNextTrainer(this,b,next.team,now);
      b.bossIndex++;b.foeIndex=0;this.nextTrainer(now);
    }
    else {
      const first=!this.data.champion;this.data.champion=true;this.data.leagueBest=5;
      this.log(first?'관동 챔피언 달성! 출현 보너스를 얻었다. 성도 지방은 원할 때 선택할 수 있다.':'관동 챔피언 타이틀을 지켰다!','champion',null,now);
      this.animate('champion',{text:first?'관동 챔피언! 출현 보너스 획득!':'관동 챔피언 타이틀 방어!'},now);this.endChallenge(true,now);
    }
  }
  damageFoe(amount){
    const b=this.data.battle;b.foe.hp=Math.max(0,b.foe.hp-amount);
  }
  captureOpportunity(b=this.data.battle){
    if(!b||b.kind!=='wild'||b.foe.hp<=0||!this.captureRequested(b.foe.id,b))return null;
    if(!b.captureStarted&&b.foe.hp/b.foe.maxHp>.5)return null;
    const used=b.captureAttempts||0,limit=['rare','legendary','mythical'].includes(rarity(species.get(b.foe.id)))?10:5;
    return used<limit?{used,limit}:null;
  }
  capture(now){
    const b=this.data.battle,opportunity=this.captureOpportunity(b),playing=this.data.captureAnimation;
    if(!opportunity||this.data.pendingBattle?.kind==='capture-result'||playing&&now<playing.at+captureTiming(playing).duration)return false;
    const outcome=tryCatch(species.get(b.foe.id).catchRate,b.foe.hp,b.foe.maxHp,b.foe.status,this.random,captureBonus(b.foe.id,this.data.caught));b.captureAttempts++;
    b.captureStarted=true;
    const quota={attempt:b.captureAttempts,attemptLimit:opportunity.limit};
    const previous=this.data.animation,leadIn=previous?.kind==='attack'&&previous.moveId&&previous.at===now?previous:null;
    const startsAt=now+(leadIn?pacing.duration(leadIn):0);
    const reservationRevision=this.data.captureReservations?.[b.foe.id]?.revision;
    this.animate('capture',{id:b.foe.id,name:species.get(b.foe.id).name,level:b.foe.level,...healthView(b.foe),caught:outcome.caught,shakes:outcome.shakes,...(reservationRevision===undefined?{}:{reservationRevision}),...quota,leadIn,text:captureText(quota)},startsAt);
    this.data.captureAnimation={...this.data.animation};
    const finishedAt=startsAt+captureTiming(outcome).duration;
    if(outcome.caught){
      // Persist the rolled result, but keep HP, ownership and rewards unchanged until playback ends.
      this.deferBattle('capture-result',finishedAt);this.data.pendingBattle.serial=this.data.captureAnimation.serial;
      if(reservationRevision===undefined&&this.isOrdinaryWild(b)&&this.evolutionCaptureNeeded(b.foe.id)){
        this.data.pendingBattle.evolutionCapture=true;
      }else{
        const replacementUid=this.captureReplacementTarget(b);
        if(replacementUid!==null)this.data.pendingBattle.replacementUid=replacementUid;
      }
    }else{
      this.holdUntil(finishedAt);
    }
    return outcome.caught;
  }
  finishCapture(pending,now){
    const b=this.data.battle,c=this.data.captureAnimation;
    if(!b||b.kind!=='wild'||!c?.caught||c.serial!==pending.serial||c.id!==b.foe.id||c.attempt!==b.captureAttempts)return false;
    const replacementUid=pending.replacementUid;
    const replacement=this.isOrdinaryWild(b)&&c.reservationRevision===undefined&&Number.isSafeInteger(replacementUid)&&replacementUid>0;
    const evolutionCapture=this.isOrdinaryWild(b)&&pending.evolutionCapture===true;
    if(this.registeredThisSeason(b.foe.id)&&c.reservationRevision===undefined&&!b.allowDuplicateCapture&&!replacement&&!evolutionCapture)return false;
    const uid=this.addPokemon(b.foe.id,b.foe.level,'catch',now),p=this.data.owned[uid];
    const reservation=this.data.captureReservations?.[b.foe.id];
    if(reservation&&reservation.revision===c.reservationRevision){if(--reservation.remaining===0)delete this.data.captureReservations[b.foe.id];}
    p.ability=b.foe.ability||p.ability;p.abilitySlot=Math.max(0,species.get(p.id).abilities.indexOf(p.ability));p.gender=b.foe.gender||p.gender;
    if(b.foe.shiny)p.shiny=true;
    this.log(`${species.get(b.foe.id).name} Lv.${b.foe.level} 포획! (${b.captureAttempts}번째 몬스터볼)`,'catch',b.foe.id,now);
    this.defeatOpponent(now,true);
    // Award battle experience to the partner that fought before changing slots.
    const old=this.data.owned[replacementUid];
    if(replacement&&replacementUid!==uid&&this.canReplaceWithCatch(old,b.foe)){
      this.data.slots=this.data.slots.map(member=>member===replacementUid?uid:member);
      if(this.data.activeId===replacementUid)this.data.activeId=uid;
      const trip=this.data.storyTravel?.outing;
      if(trip?.kind==='training'&&trip.id===replacementUid)trip.id=uid;
      for(const action of this.data.pendingActions)if(action.uid===replacementUid&&['select','slot'].includes(action.kind))action.uid=uid;
      if(this.daycareSelection?.includes(replacementUid))this.daycareSelection=this.daycareSelection.filter(member=>member!==replacementUid);
      delete this.data.owned[replacementUid];
      this.log(`${species.get(p.id).name} Lv.${p.level} 합류 · Lv.${old.level} 동료를 자연으로 돌려보냈어요.`,'release',p.id,now);
    }
    this.placeAcquiredPartner(uid);
    return true;
  }
  canAdvanceFreeBattle(){
    const d=this.data,b=d.battle;
    return !!(d.pendingBattle||b&&(b.foe.hp<=0||b.party[d.activeId]?.hp<=0||battleEngine.freeReplacement(this,b)));
  }
  tick(now=Date.now()){
    if(now<this.nextTick||now<this.data.switchUntil)return false;let b=this.data.battle;
    if(this.handoffChallenge(now))return true;
    if(this.data.pendingBattle){
      if(now<this.data.pendingBattle.at)return false;
      if(this.data.pendingBattle.kind==='replace'){this.data.pendingBattle=null;this.handleFaint(now);return true;}
      return this.finishBattleEvent(now);
    }
    if(b&&(b.party[this.data.activeId]?.hp<=0||b.foe.hp<=0)){this.showFaint(now);return true;}
    if(!b&&this.seasonDue(now)){this.resetSeason(now);return true;}
    if(training.queueEvolutions(this,now)||this.processActions(now)||this.autoLevelEvolution(now)||this.rotateCollectionParty(now))return true;
    if(!b&&this.data.pendingChallenge){
      const index=this.data.pendingChallenge.index;
      if(this.startChallenge(index,now))return true;
      this.cancelChallenge(now);
    }
    if(b?.kind==='trainer'&&b.matchupPending&&this.switchToMatchup('matchup',now))return true;
    // Rotation is free and waits until the previous battle's result has been shown.
    // The next wild encounter is then scaled to the newly selected partner.
    if(!b&&!this.data.manualSelection&&this.switchToLowest('balance',now))return true;
    if((b?.activityTrainer||b?.kind!=='trainer'&&!b?.storyId)&&!this.canAdvanceFreeBattle()){
      if(this.data.workTokens<balance.tokensPerAction)return false;this.data.workTokens-=balance.tokensPerAction;
      if(!b){if(this.newWild(now)===false){this.data.workTokens+=balance.tokensPerAction;return false;}return true;}
    }
    if(!b.party[this.data.activeId]){const p=this.data.owned[this.data.activeId];b.party[p.uid]=this.memberCombatant(p);battleEngine.invalidate(b);}
    const previousHero=this.data.activeId,fromPokemon=this.snapshot(now).hero,partyBefore=Object.fromEntries(Object.entries(b.party).map(([uid,p])=>[uid,healthView(p)])),heroBefore=partyBefore[previousHero],foeBefore=healthView(b.foe),action=battleEngine.step(this,b);b.turn++;
    if(action.capture){this.capture(now);return true;}
    const hero=b.party[this.data.activeId],foe=b.foe,move=action.move&&moves.get(action.move);
    // Native-only acknowledgements and discarded stale actions have no second
    // attack or recall animation to present after the ball animation.
    if((!action.switched||previousHero===this.data.activeId)&&!move&&!action.lines.length&&hero.hp>0&&foe.hp>0){b.turn--;return true;}
    if(action.switched&&previousHero!==this.data.activeId){
      this.animate('switch',{from:this.data.owned[previousHero].id,to:hero.id,fromPokemon,toPokemon:this.snapshot(now).hero,text:species.get(hero.id).name+', 출전!'},now);
      this.log(species.get(hero.id).name+' 출전','switch',hero.id,now);
    }else{
      const text=move?species.get(action.id||hero.id).name+'의 '+move.name+'!':action.lines[0]||'배틀을 이어가고 있어.';
      this.animate(action.item?'item':'attack',{item:action.item,itemTargetBefore:partyBefore[action.item?.target],actor:action.actor||'hero',id:action.id||hero.id,move:move?.name,moveId:move?.id,moveType:move?.type,moveTarget:action.moveTarget,outcome:action.outcome,hitCount:action.hitCount,...(action.hitSubstitute?{hitSubstitute:true}:{}),damage:move?.damageClass===1?0:action.damage||0,damageCauses:action.damageCauses,beforeMove:action.beforeMove,afterMove:action.afterMove,hero:{...view(hero.id),level:hero.level,...healthView(hero)},heroBefore,foeBefore,foe:{...view(foe.id),level:foe.level,...healthView(foe)},text,detail:action.lines.filter(line=>line!==text&&!action.beforeMove?.some(m=>m.text===line)).join(' · ')},now);
    }
    if(action.lines.length)this.log(action.lines.join(' · '),'battle',action.id||hero.id,now);
    const finishedAt=now+this.data.animation.duration;
    if(foe.hp<=0||hero.hp<=0)this.deferBattle('after-action',finishedAt);
    else if(b.turn>=300)this.deferBattle('draw',finishedAt);
    return true;
  }
  creditWork(delta,now){
    this.data.workTokens+=delta;
    nursery.advance(this,delta,now);
  }
  observe(id,event,{baseline=false,now=Date.now(),agent='codex',activityId=id,newSession=false}={}){
    const at=Date.parse(event.timestamp);if(!Number.isFinite(at)||at>now+60000||event.type!=='event_msg')return;const p=event.payload||{};
    if(p.type==='token_count'){
      const counters=p.info?.total_token_usage;
      if(counters&&validCount(counters.output_tokens)&&validCount(counters.total_tokens)){
        const prev=this.data.baselines[id];
        if(!baseline&&(prev||agent==='claude'||newSession)&&(!prev||at>=prev.at)){
          const delta=Math.max(0,counters.output_tokens-(prev?.output||0));
          this.data.outputTokens+=delta;this.creditWork(delta,now,at);
          const total=Math.max(0,counters.total_tokens-(prev?.total||0));
          this.data.totalTokens+=total;
          if(delta||total)this.recordUsage?.(at,delta,total);
        }
        if(!prev||at>=prev.at)this.data.baselines[id]={output:counters.output_tokens,total:counters.total_tokens,at};
      }
      if(agent==='codex'&&p.rate_limits&&at>=(this.limits.at||0)){this.limits={at};for(const key of ['primary','secondary']){const l=p.rate_limits[key];if(l&&typeof l.used_percent==='number'&&Number.isFinite(l.used_percent))this.limits[key]={used:Math.max(0,Math.min(100,l.used_percent)),minutes:l.window_minutes,resetsAt:l.resets_at};}}
    }
    this.lastEvent=Math.max(this.lastEvent,at);const s=this.sessions.get(activityId)||{phase:'idle',at:0};if(at<s.at)return;
    const phases={task_started:'working',task_complete:'done',task_completed:'done',turn_aborted:'idle',error:'error'};
    const phase=phases[p.type]||(p.type==='token_count'?'working':null);
    if(phase){s.phase=baseline&&(phase==='done'||phase==='working'&&now-at>=600000)?'idle':phase;s.at=at;s.agent=agent;this.sessions.set(activityId,s);}
  }
  snapshot(now=Date.now()){
    const p=this.data.owned[this.data.activeId],b=this.data.battle,hero=b?.party[p.uid],next=xpAt(p.id,Math.min(100,p.level+1)),floor=xpAt(p.id,p.level),maxHp=hero?.maxHp||statsAt(p.id,p.level)[1];
    const active=[...this.sessions.values()].filter(s=>s.phase==='working'&&now-s.at<600000),recent=[...this.sessions.values()].sort((a,b)=>b.at-a.at)[0];
    const uncertain=[...this.sessions.values()].some(s=>s.phase==='working'&&now-s.at>=600000);
    const phase=active.length?'working':uncertain?'unknown':recent&&now-recent.at<16000?recent.phase:'idle',available=[this.limits.primary,this.limits.secondary].filter(Boolean);
    const limits=[300,10080].map(minutes=>{const l=available.find(x=>x.minutes===minutes),fresh=l&&l.resetsAt*1000>now;return {label:minutes===300?'5시간':'주간',left:fresh?Math.round(100-l.used):null,resetsAt:fresh?l.resetsAt:null};});
    const slots=this.data.slots.map((uid,i)=>{
      const member=this.data.owned[uid],locked=this.data.slotLocks[i];
      if(uid===null)return {uid:null,id:null,name:'빈칸',empty:true,selected:false,boarded:false,fainted:false,locked};
      return {...view(member.id),uid,empty:false,shiny:!!member.shiny,level:member.level,...experienceView(member),selected:uid===p.uid,boarded:this.isBoarded(uid),fainted:!!b&&b.party[uid]?.hp<=0,locked};
    });
    return {season:{...this.data.season,nextResetAt:monthOf(now).end,pending:this.seasonDue(now)},trainingDevice:training.snapshot(this),pendingActions:this.pendingActions(now),experienceBoost:this.experienceBoost(),version:2,phase,active:active.length,hero:{...view(p.id),uid:p.uid,level:p.level,friendship:friendship.snapshot(p),...healthView(hero||{hp:maxHp,maxHp,shiny:p.shiny}),status:hero?.status},level:p.level,accent:view(p.id).accent,xp:p.xp,expCurrent:p.xp-floor,expRequired:next-floor,progress:p.level===100?1:(p.xp-floor)/(next-floor),foe:b?{...view(b.foe.id),level:b.foe.level,...healthView(b.foe),status:b.foe.status}:null,slots,canEditSlotLocks:this.canEditSlotLocks(now),battle:b?{kind:b.kind,storyId:b.storyId||null,turn:b.turn,captureAttempts:b.captureAttempts,boss:b.kind==='trainer'?this.battleBoss(b).name:null,foeIndex:b.kind==='trainer'?Math.min(b.foeIndex,this.battleBoss(b).team.length-1):b.foeIndex,teamSize:b.kind==='trainer'?this.battleBoss(b).team.length:null}:null,pendingChallenge:this.data.pendingChallenge?{...this.data.pendingChallenge,name:this.challengeName(this.data.pendingChallenge.index)}:null,animation:this.data.animation,capture:this.data.captureAnimation||null,limits,outputTokens:this.data.outputTokens,workTokens:this.data.workTokens,generation:this.maxGeneration(),caughtCount:Object.keys(this.data.caught).filter(id=>Number(id)<=(this.maxGeneration()===1?151:251)).length,seenCount:Object.keys(this.data.seen).length,badges:this.data.badges,champion:this.data.champion,battles:this.data.battles,evolution:this.evolutions(p.uid,now),month:monthOf(now).key};
  }
  panelState(now=Date.now()){
    const hints=collectionHints(this);
    const roster=Object.values(this.data.owned).map(p=>({...view(p.id),uid:p.uid,shiny:!!p.shiny,level:p.level,xp:p.xp,...experienceView(p),gender:p.gender,origin:p.origin,friendship:friendship.snapshot(p),boarded:this.isBoarded(p.uid),moves:moveAccess.catalog(p).map(entry=>moveDetails(p,entry)),ability:db.abilities.find(a=>a.id===p.ability)?.name,evolutions:this.evolutions(p.uid,now)}));
    return {...this.snapshot(now),lineup:[...(this.data.battle?.previousTrainingParty?.slots||this.data.slots)],roster,daycare:nursery.snapshot(this,now),johtoUnlocked:this.maxGeneration()===2,johtoDeferred:this.data.johtoDeferred,johtoUnlockPreview:this.johtoUnlockPreview(),
      kantoCaughtCount:this.kantoCaughtCount(),
      encounterBonus:this.encounterBonus(),
      specialEncounters:this.specialEncounters(),
      collection:db.pokemon.filter(p=>p.generation<=this.maxGeneration()).map(p=>{const owned=roster.filter(m=>m.id===p.id),best=owned.reduce((best,m)=>!best||m.level>best.level||m.level===best.level&&m.xp>best.xp?m:best,null),canReserveCapture=this.canReserveCapture(p.id);return {id:p.id,seen:!!this.data.seen[p.id],caught:!!this.data.caught[p.id],seasonCaught:this.registeredThisSeason(p.id),captureReserved:this.data.captureReservations?.[p.id]?.remaining||0,canReserveCapture,evolutionCapture:canReserveCapture&&this.evolutionCaptureNeeded(p.id),name:this.data.seen[p.id]?p.name:'???',owned:owned.length>0,count:owned.length,level:best?.level??null,expPercent:best?.expPercent??null,types:this.data.seen[p.id]?view(p.id).types:[],description:this.data.seen[p.id]?p.description:'',acquisition:hints.get(p.id),rarity:rarity(p)};}),
      bosses:db.bosses.map((b,i)=>{const revealed=this.trainerRevealed(b);return {...b,revealed,levelsKnown:this.challengeLevelsKnown(b.id,i<8?this.data.badges.includes(b.id):this.data.champion||i-8<this.data.leagueBest),name:revealed?b.name:'???',team:revealed?b.team:[]};}),gymAccess:db.bosses.slice(0,8).map((_,i)=>this.canChallenge(i)),leagueBest:this.data.leagueBest,journal:[...this.data.journal,...(this.data.battleJournal||[])].map(e=>!this.trainerRevealed(db.bosses[7])&&e.kind==='challenge'&&e.text.startsWith(db.bosses[7].name+' 체육관 도전 예약')?{...e,text:e.text.replace(db.bosses[7].name,'???')}:e).sort((a,b)=>b.at-a.at),summary:journal.summary(this.data),inventory:[...(this.data.trainingDevice.fluteObtainedAt?[{id:'poke-flute',name:'포켓몬피리',count:1}]:[]),...(training.has(this)?[{id:'training-device',name:'학습장치',count:1}]:[]),...Object.entries(this.data.inventory).filter(([,n])=>n>0).map(([id,count])=>({id:Number(id),name:db.items.find(i=>i.id===Number(id))?.name||consumables.byId.get(Number(id))?.name,count,...(consumables.byId.has(Number(id))?{description:consumables.byId.get(Number(id)).description,automatic:true}:{})}))]};
  }
}
module.exports={Game,STARTERS,PARTY_SIZE,STARTER_GIFTS};
