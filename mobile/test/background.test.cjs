'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),c=vm.createContext({});
for(const file of ['mobile/android/app/build/generated/gameAssets/web/game.bundle.js','mobile/android/app/build/generated/gameAssets/web/config.js','mobile/web/progression.js','mobile/web/background.js'])vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),c);
const now=Date.parse('2026-10-17T05:00:00Z'),run=(save,total,at=now)=>JSON.parse(c.MobileBackground.run(JSON.stringify(save),typeof total==='number'?{steps:0,usageActive:true,usageMillis:total*2000}:total,at));
// These lock-time regressions start with an existing, playable adventure.
const playable=()=>({format:1,game:new c.MobileCore.Game({},now).data,mobile:{consumed:0}});
test('headless engine uses no DOM or browser APIs and requires recorded lock time',()=>{
  assert.equal(vm.runInContext('typeof document',c),'undefined');assert.equal(vm.runInContext('typeof TextEncoder',c),'undefined');
  assert.equal(run(playable(),{steps:100000,usageActive:true,usageMillis:0}).used,0);assert.equal(run(playable(),9).used,0);const r=run(playable(),10);assert.equal(r.used,1);assert.equal(r.save.mobile.usageConsumed,20000);assert.ok(r.save.game.battle);
});
test('headless lock rewards start at twenty seconds and persist their exact cursor without replaying it',()=>{
  const initial=playable();assert.equal(run(initial,{steps:0,usageActive:true,usageMillis:19999}).used,0);
  let r=run(initial,{steps:0,usageActive:true,usageMillis:20000});assert.equal(r.used,1);assert.equal(r.save.mobile.usageConsumed,20000);assert.equal(r.save.mobile.consumed,0);
  assert.equal(run(r.save,{steps:0,usageActive:true,usageMillis:39999}).used,0);r=run(r.save,{steps:0,usageActive:true,usageMillis:40000});assert.equal(r.used,1);assert.equal(r.save.mobile.usageConsumed,40000);assert.equal(run(r.save,{steps:0,usageActive:true,usageMillis:40000}).used,0);
});
test('headless play spends the hourly bonus after regular time and never replays it', () => {
  const initial = playable();
  const active = { touches: 0, usageActive: true, usageMillis: 20000, usageBonusActions: 1 };
  const paused = run(initial, { ...active, usageActive: false });
  assert.equal(paused.used, 0);
  const regular = JSON.parse(c.MobileBackground.run(JSON.stringify(paused.save || initial), active, now, 1));
  assert.equal(regular.used, 1);
  assert.equal(regular.save.mobile.usageConsumed, 20000);
  assert.equal(regular.save.mobile.usageBonusConsumed, 0);

  const bonus = run(regular.save, active);
  assert.equal(bonus.used, 1);
  assert.equal(bonus.save.mobile.usageConsumed, 20000);
  assert.equal(bonus.save.mobile.usageBonusConsumed, 1);
  assert.equal(run(bonus.save, active).used, 0);
});
test('background checkpoints pay once, preserve remainders and resume without a long wait',()=>{
  let r=run(playable(),25);assert.equal(r.used,2);assert.equal(r.save.mobile.usageConsumed,40000);assert.equal(run(r.save,29).used,0);
  r=run(r.save,35,now+100000);assert.equal(r.used,1);assert.equal(r.save.mobile.usageConsumed,60000);
  const g=new c.MobileCore.Game(r.save.game,now+110000),p=new c.MobileProgression(g,r.save.mobile);p.resume(now+110000);assert.ok(g.nextTick-now-110000<10000);assert.ok(g.data.switchUntil-now-110000<10000);
});
test('background batches use current timestamps, preserve a UI change and never spend future lock time',()=>{
  let r=run(playable(),10000);assert.equal(r.used,32);assert.equal(r.save.mobile.usageConsumed,640000);r.save.game.fixtureMarker='latest UI';
  r=run(r.save,10000);assert.equal(r.save.game.fixtureMarker,'latest UI');assert.equal(r.save.mobile.usageConsumed,1280000);assert.ok(r.save.game.journal.every(e=>e.at<=now));
});
test('all six cleared positions survive headless actions and another background reload',()=>{
  for(let slot=0;slot<6;slot++){
    const g=new c.MobileCore.Game({},now),bulba=g.addPokemon(1,10,'fixture',now),ditto=g.addPokemon(132,10,'fixture',now),others=[25,...[19,16,21,23].map(id=>g.addPokemon(id,10,'fixture',now))];
    g.data.kantoWorld={location:'route-5'};
    g.data.slots=Array.from({length:6},(_,i)=>i===slot?bulba:others.shift());g.data.activeId=25;const expected=Array.from(g.data.slots);expected[slot]=null;
    assert.ok(g.requestAction('daycare-start',[bulba,ditto],now));assert.ok(g.requestAction('select',bulba,now));assert.ok(g.requestAction('slot',{slot,id:null},now));assert.ok(g.requestAction('daycare-withdraw',undefined,now));
    let result=run({format:1,game:g.data,mobile:{consumed:0}},40);assert.equal(result.used,4);assert.deepEqual(result.save.game.slots,expected);assert.ok(result.save.game.owned[bulba]);
    result=run(result.save,80,now+1000);assert.equal(result.used,4);assert.deepEqual(result.save.game.slots,expected);assert.equal(result.save.mobile.usageConsumed,160000);
  }
});
test('headless handoff starts a queued rival without charging an action or skipping dialogue',()=>{
  const old=new c.MobileCore.Game({},now);old.data.badges=['brock','misty'];const g=new c.MobileCore.Adventure(old.data,now);g.data.kantoWorld.location='ss-anne';for(const n of require('../../shared/kanto-journey.cjs').nodes.values())if(n.location==='ss-anne'&&n.trainer)g.data.kantoStory.cleared[n.id]=now;g.data.pendingChallenge={index:'k-captain',queuedAt:now};
  const r=run({format:1,game:g.data,mobile:{consumed:0}},1000);assert.equal(r.used,0);assert.equal(r.save.mobile.usageConsumed,0);assert.equal(r.save.game.battle.storyId,'rival-surge');assert.equal(r.save.game.mobileStory.scene.mode,'dialogue');
  assert.equal(run(r.save,1000,now+3600000).used,0);const reopened=new c.MobileCore.Adventure(r.save.game,now+3600000);assert.equal(reopened.presentation().index,0);assert.equal(reopened.data.battle.turn,0);
});
test('headless reload preserves the rescue namespace and triggers its rival before the first grunt',()=>{
  const old=new c.MobileCore.Game({},now);old.data.badges=['brock','misty','surge','erika'];const g=new c.MobileCore.Adventure(old.data,now);g.data.kantoWorld.location='tower';g.data.mobileStory.scopeObtainedAt=now;g.data.pendingChallenge={index:'tower-grunt-1',queuedAt:now};
  const r=run({format:1,game:g.data,mobile:{consumed:0}},1000);assert.equal(r.used,0);assert.equal(r.save.mobile.usageConsumed,0);assert.equal(r.save.game.battle.storyId,'rival-middle');assert.equal(r.save.game.trainingDevice.fluteObtainedAt,null);assert.equal(run(r.save,1000,now+3600000).used,0);
});
test('background actions never claim an elder reward before the player advances the saved dialogue',()=>{
  const old=new c.MobileCore.Game({},now);old.data.badges=['brock','misty','surge','erika'];const g=new c.MobileCore.Adventure(old.data,now);g.data.mobileStory.rescue.wins=[now,now,now];g.data.mobileStory.rescue.rewardPending=true;g.dialogue('elder','보라타운 촌장','mr-fuji',['fixture'],'rescue-reward',now);
  const saved={format:1,game:g.data,mobile:{consumed:0}};assert.equal(run(saved,1000).used,0);const reopened=new c.MobileCore.Adventure(g.data,now+1000);assert.equal(reopened.data.trainingDevice.fluteObtainedAt,null);assert.equal(reopened.presentation().next,'rescue-reward');
});
test('headless company queue triggers its hidden rival after the grunt, without advancing dialogue',()=>{
  const old=new c.MobileCore.Game({},now);old.data.badges=['brock','misty','surge','erika','koga'];const g=new c.MobileCore.Adventure(old.data,now);g.data.mobileStory.silph.wins[0]=now;g.data.kantoWorld.location='saffron';g.data.kantoStory.drinkAt=now;g.data.kantoStory.cleared['k-card-key']=now;g.data.pendingChallenge={index:'silph-duo',queuedAt:now};
  const r=run({format:1,game:g.data,mobile:{consumed:0}},1000);assert.equal(r.used,0);assert.equal(r.save.mobile.usageConsumed,0);assert.equal(r.save.game.battle.storyId,'rival-silph');assert.equal(r.save.game.mobileStory.silph.wins[1],0);assert.equal(run(r.save,1000,now+3600000).used,0);
});
test('headless automatic gifts finish once with no paid action and a locked phone pauses the invitation',()=>{
  const old=new c.MobileCore.Game({},now);old.data.badges=['brock','misty','surge','erika'];const g=new c.MobileCore.Adventure(old.data,now);g.data.kantoWorld.location='route-15';for(const n of require('../../shared/kanto-journey.cjs').nodes.values())if(n.location==='route-15')g.data.kantoStory.cleared[n.id]=now;for(let id=1;id<=50;id++)g.data.caught[id]=now;
  let r=run({format:1,game:g.data,mobile:{consumed:0}},{touches:0,usageActive:true,usageMillis:0});
  assert.equal(r.used,0);assert.equal(r.save.game.mobileStory.scene.next,'device-reward');assert.equal(r.save.game.trainingDevice.obtainedAt,null);assert.equal(r.save.mobile.storyPending,true);
  const locked=run(r.save,{touches:0,usageActive:false,usageMillis:0},now+10000);assert.equal(locked.save,undefined);
  for(let n=1;r.save.game.mobileStory.scene&&n<=6;n++){
   r=run(r.save,{touches:0,usageActive:true,usageMillis:n*4000},now+10000+n*4000);
   assert.equal(r.used,0);assert.equal(r.save.mobile.usageConsumed,0);
  }
  assert.ok(r.save.game.trainingDevice.obtainedAt);assert.equal(r.save.game.mobileStory.scene,null);
  const next=run(r.save,{touches:0,usageActive:true,usageMillis:0},now+39000);assert.ok(!next.save||next.save.game.trainingDevice.obtainedAt===r.save.game.trainingDevice.obtainedAt);
});
