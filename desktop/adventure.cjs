'use strict';
const {Adventure:SharedAdventure}=require('../shared/adventure.cjs');
const {balance}=require('./pokemon.cjs');
const {monthOf}=require('./season.cjs');
const safari=require('../shared/safari.cjs');
const calendarDay=at=>new Date(at+9*3600000).toISOString().slice(0,10);
class Adventure extends SharedAdventure{
  recordUsage(at,output,total){
    // Only the deltas accepted by observe(), never session baselines or message content.
    const history=this.data.usageDays??={},key=calendarDay(at);
    const row=history[key]??={output:0,total:0};
    row.output+=output;row.total+=total;
  }
  usageSnapshot(now=Date.now()){
    return {platform:'desktop',today:calendarDay(now),days:this.data.usageDays||{}};
  }
  constructor(saved={},now=Date.now(),options={}){super(saved,now,{...options,platform:'desktop'});}
  snapshot(now=Date.now()){return {...super.snapshot(now),scene:this.presentation(),activityMode:'tokens'};}
  tick(now=Date.now()){return this.presentation()?this.sceneTick(now):super.tick(now);}
  resetSeason(now){
    const {newMonthWork,workTokens,usageDays}=this.data;
    super.resetSeason(now);
    if(usageDays)this.data.usageDays=usageDays;
    // A live encounter may have used part of the new activity before it ended.
    if(newMonthWork?.key===this.data.season.key)this.data.workTokens=Math.min(workTokens,newMonthWork.amount);
  }
  creditWork(gained,now,at){
    if(gained<=0)return;
    const d=this.data,month=monthOf(at).key;
    if(this.seasonDue(now)){
      // Keep new work spendable until the battle is settled. Only the unused
      // portion from the new month survives the reset, including a saved wait.
      if(month===monthOf(now).key){
        const prior=d.newMonthWork?.key===month?Math.min(d.workTokens,d.newMonthWork.amount):0;
        d.newMonthWork={key:month,amount:prior+gained};
        d.workTokens+=gained;
      }else if(month===d.season.key)d.workTokens+=gained;
      return;
    }
    if(d.season.resetAt&&month<d.season.key)return;
    super.creditWork(gained,now,at);
    const t=d.mobileStory.safari.trip;
    if(!t||this.presentation())return;
    // A walking action is ten steps; the same expedition takes the equivalent
    // number of agent-work actions on PC. Only new, deduplicated work is routed.
    const perStep=balance.tokensPerAction/10,remainder=t.activityRemainder||0;
    const used=Math.min(gained,Math.max(0,(safari.DISTANCE-t.steps)*perStep-remainder));
    const credit=remainder+used,steps=Math.floor(credit/perStep);
    t.activityRemainder=credit-steps*perStep;this.data.workTokens-=used;
    if(steps)this.walkingStep(steps,now);
  }
  resetProgress(now=Date.now()){
    const baselines=structuredClone(this.data.baselines),sessions=this.sessions,lastEvent=this.lastEvent;
    Object.assign(this,new Adventure({},now));
    this.data.baselines=baselines;this.sessions=sessions;this.lastEvent=lastEvent;
  }
}
module.exports={Adventure};
