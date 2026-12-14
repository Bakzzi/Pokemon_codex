'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const PC=require('../adventure.cjs').Adventure,Android=require('../../mobile/adventure.cjs').Adventure;
const K=require('../../shared/kanto-journey.cjs'),W=require('../../shared/kanto-world.cjs'),story=require('../../shared/story-travel.cjs');
const Mobile=require('../../mobile/web/progression.js');
globalThis.MobileCore={nursery:require('../daycare.cjs')};
const now=Date.parse('2026-12-04T01:00:00+09:00');
function afterKoga(Type){
 const g=new Type({},now,{random:()=>0}),d=g.data,m=d.mobileStory,s=d.kantoStory,w=W.init(g);
 m.onboarding='done';m.scene=null;
 Object.assign(s,{mapAt:now,dexAt:now,parcelAt:now,deliveredAt:now,drinkAt:now});
 for(const id of K.nodes.keys())if(!id.startsWith('k-seafoam'))s.cleared[id]=now;
 s.roads['route-16']=now;m.rescue.completedAt=m.silph.completedAt=m.scopeObtainedAt=d.trainingDevice.snorlaxWonAt=now;
 d.badges=['brock','misty','surge','erika','sabrina','koga'];
 w.visited.diglett=w.visited.fuchsia=now;w.location='fuchsia';w.position={...W.snapshot(g).map.points.fuchsia};
 d.switchUntil=0;g.nextTick=now;return g;
}
for(const Type of [PC,Android])test((Type===PC?'PC':'Android')+' visits Safari automatically, respects an early exit and resumes the required visit after reload',()=>{
 let t=now,touches=0,usageMillis=0,g=afterKoga(Type),p;
 const resume=()=>{if(Type===Android){p=new Mobile(g);p.resume(t);}};
 const advance=()=>{
  t+=4000;
  if(p){if(g.data.kantoWorld.journey)touches+=1000;p.live(t,{touches,usageMillis,usageBonusActions:0,usageActive:true});}
  else if(!g.automaticStoryTick(t))g.tick(t);
 };
 const arrive=()=>{
  assert.equal(story.goal(g),'safari');
  for(let i=0;i<60&&(!g.data.mobileStory.safari.trip||g.presentation());i++)advance();
  assert.equal(g.data.kantoWorld.location,'safari');assert.ok(g.data.mobileStory.safari.trip);assert.equal(g.presentation(),null);
 };
 resume();arrive();
 assert.ok(g.returnSafari(t));assert.equal(g.data.storyTravel.enabled,false);
 for(let i=0;i<5;i++)advance();
 assert.ok(!g.data.mobileStory.safari.trip&&!g.data.mobileStory.safari.completedAt);
 assert.ok(g.requestAction('story-travel',true,t));
 g=new Type(structuredClone(g.data),t,{random:()=>0});resume();arrive();
 const s=g.data.mobileStory.safari;assert.equal(s.serial,2);
 if(p){
  for(let i=0;i<150;i++){usageMillis+=20000;advance();}
 }else{
  for(const n of [0,37500])g.observe('safari',{type:'event_msg',timestamp:new Date(t).toISOString(),payload:{type:'token_count',info:{total_token_usage:{output_tokens:n,total_tokens:n}}}},{now:t});
 }
 assert.ok(s.completedAt);assert.equal(s.last.encounters.length,30);assert.ok(s.last.caught.length>0);
 assert.equal(s.trip,null);assert.equal(story.goal(g),'seafoam');
 assert.ok(g.data.journal.some(e=>e.text.includes('사파리존 탐험 완료 · 만남 30회')));
 g=new Type(structuredClone(g.data),t);assert.equal(story.goal(g),'seafoam');
 assert.equal(g.data.mobileStory.safari.serial,2);
});
