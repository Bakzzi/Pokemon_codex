'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const PC=require('../adventure.cjs').Adventure,Android=require('../../mobile/adventure.cjs').Adventure;
const J=require('../../shared/johto.cjs'),world=require('../../shared/johto-world.cjs');
const {finishJourney}=require('./helpers/travel-fixture.cjs');
const now=Date.parse('2026-12-10T03:00:00Z'),options={random:()=>.61};
const clock=g=>Math.max(now,g.nextTick,g.data.switchUntil||0,g.presentation()?.at||0)+5000;
const reload=g=>new g.constructor(JSON.parse(JSON.stringify(g.data)),clock(g),options);
const complete=g=>g.panelState(clock(g)).johtoWorld.storyTravel.complete;

function fixture(Type,missing){
 const g=new Type({},now,options),d=g.data;
 d.mobileStory.onboarding='done';d.mobileStory.scene=null;d.champion=true;d.switchUntil=0;g.nextTick=now;
 assert.ok(g.unlockJohto(now,[25]));
 // An older itinerary reached the final mountain without visiting every side area.
 for(const n of J.nodes.values()){
  if(!n.starter&&!n.needsDex&&!n.needsBeasts&&!missing.includes(n.id))d.johto.cleared[n.id]=now;
 }
 d.johto.champion=true;
 const w=world.init(g);
 Object.assign(w,{location:'j-silver',position:{...world.byId.get('j-silver').point}});
 w.visited[w.location]=now;
 return reload(g);
}
function arrive(g,location){
 assert.ok(g.storyTravelTick(clock(g)));
 assert.equal(g.data.johtoWorld.journey.destination,location);
 g=reload(g);
 finishJourney(g,clock(g));
 assert.equal(g.data.johtoWorld.location,location);
 assert.ok(!g.data.johtoWorld.journey);
 return g;
}
function pages(g){
 for(let turn=0;g.presentation();turn++){
  assert.ok(turn<20);
  const at=clock(g);
  assert.ok(g.automaticStoryTick(at)||g.sceneTick(at));
 }
}
function win(g,id){
 assert.ok(g.automaticStoryTick(clock(g)));
 assert.equal(g.data.battle.storyId,id);
 for(let turn=0;g.data.battle;turn++){
  assert.ok(turn<10);
  pages(g);
  g.data.battle.foe.hp=0;g.defeatOpponent(clock(g));pages(g);
 }
 assert.ok(J.done(g,id));
}
for(const [name,Type] of Object.entries({PC,Android})){
 test(name+' revisits an omitted encounter area without overriding a pause or making a partner choice',()=>{
  let g=fixture(Type,['j-ruins','j-shrine']);
  assert.equal(complete(g),false);
  assert.ok(g.requestAction('story-travel',false,clock(g)));
  g=reload(g);assert.equal(g.storyTravelTick(clock(g)),false);
  assert.ok(g.requestAction('story-travel',true,clock(g)));
  g=arrive(g,'j-ruins');
  assert.ok(g.automaticStoryTick(clock(g)));g=reload(g);
  assert.equal(J.done(g,'j-ruins'),false);
  assert.ok(J.wildExclusions(g).includes(201));
  pages(g);g=reload(g);
  assert.ok(J.done(g,'j-ruins'));assert.ok(!J.wildExclusions(g).includes(201));
  assert.equal(complete(g),true);assert.equal(g.storyTravelTick(clock(g)),false);
  assert.ok(!g.data.johto.starterChoice&&!g.data.egg);
 });
 test(name+' visits the missing trainer sequence in order and respects a saved rematch wait',()=>{
  let g=fixture(Type,['j-eusine','j-bell-sage-0','j-bell-sage-1','j-bell-sage-2','j-shrine']);
  assert.ok(J.wildExclusions(g).includes(245));
  g=arrive(g,'j-cianwood');win(g,'j-eusine');
  g=arrive(g,'j-ecruteak');
  assert.ok(g.automaticStoryTick(clock(g)));pages(g);
  assert.equal(g.data.battle.storyId,'j-bell-sage-0');
  g.endChallenge(false,clock(g));pages(g);g=reload(g);
  assert.equal(g.data.storyRetries['j-bell-sage-0'],1);
  assert.equal(g.storyTravelTick(clock(g)),false);assert.equal(g.automaticStoryTick(clock(g)),false);
  g.newWild(clock(g));g.defeatOpponent(clock(g));
  for(let i=0;i<3;i++)win(g,'j-bell-sage-'+i);
  assert.ok(!J.wildExclusions(g).includes(245));
  assert.equal(complete(reload(g)),true);
 });
 test(name+' follows a late item receipt to its encounter without inferring it from prior progress',()=>{
  let g=fixture(Type,['j-shrine']);
  assert.equal(complete(g),true);
  for(let id=152;id<=250;id++)g.data.caught[id]=now;
  assert.equal(complete(g),false);
  g=arrive(g,'j-ecruteak');
  assert.ok(g.automaticStoryTick(clock(g)));pages(g);
  g=arrive(g,'j-goldenrod');
  assert.ok(g.automaticStoryTick(clock(g)));pages(g);g=reload(g);
  const receipt=g.data.johto.items['gs-ball'];
  assert.ok(receipt);assert.equal(complete(g),false);assert.ok(J.wildExclusions(g).includes(251));
  g=arrive(g,'j-ilex');
  assert.ok(g.automaticStoryTick(clock(g)));assert.equal(J.done(g,'j-shrine'),false);
  pages(g);g=reload(g);
  assert.ok(!J.wildExclusions(g).includes(251));
  assert.equal(g.data.johto.items['gs-ball'],receipt);
  assert.equal(complete(g),true);assert.equal(g.storyTravelTick(clock(g)),false);
 });
}
