'use strict';
// Opt-in, isolated --smoke-test verification through the production publisher/IPC.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Adventure}=require('./adventure.cjs'),{Game}=require('./game.cjs'),K=require('../shared/kanto-journey.cjs'),W=require('../shared/kanto-world.cjs');
module.exports=async function(h){
 const checks=[],errors=[],wait=ms=>new Promise(r=>setTimeout(r,ms)),check=(ok,label)=>{assert.ok(ok,label);checks.push(label);};
 const read=async code=>{try{return await h.getPanel().webContents.executeJavaScript(code);}catch(e){throw new Error(code+'\n'+e.message);}};
 try{
  const now=Date.now(),old=new Adventure(new Game({},now).data,now);old.data.badges=['brock','misty'];
  Object.assign(old.data.kantoStory,{revision:1,legacy:true,cleared:{},fossil:null});Object.assign(old.data.kantoWorld,{location:'mt-moon',position:{...W.snapshot(old).map.points['mt-moon']},visited:{cerulean:now,'mt-moon':now}});
  old.newWild(now);const before=structuredClone(old.data);h.setGame(new Adventure(before,now));let g=h.getGame();
  check(JSON.stringify(g.data.battle)===JSON.stringify(before.battle)&&JSON.stringify(g.data.owned)===JSON.stringify(before.owned),'import preserves encounter and owned progress');
  check(!g.data.kantoStory.legacy&&!K.done(g,'k-moon-duo')&&!g.data.kantoStory.fossil,'badges do not invent the incident or reward');
  await h.openPanel('challenge');for(const w of [h.getPanel(),h.getWidget()])w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(d.message);});h.publish(true);await wait(180);
  check(h.snapshot().location.id==='mt-moon','actual widget publisher preserves imported location');
  check(await read('document.getElementById("kanto-case-moon-path").checkVisibility()&&!document.getElementById("kanto-case-moon-path").open'),'missing incident has a collapsed local card');
  await read('document.querySelector("#kanto-case-moon-path>summary").click()');await wait(80);
  check(await read('document.querySelectorAll("#kanto-case-moon-path [data-story-step]").length===6&&!document.querySelector("#kanto-case-moon-path").textContent.includes("지나온 단계")'),'full incident remains visible without invented passed stages');
  check(await read('document.querySelector("[data-story-step=k-moon-duo] h3").textContent.includes("???")'),'unmet future identity remains hidden');
  for(const id of K.cases.find(c=>c.id==='route3-path').entries)g.data.kantoStory.cleared[id]=now;
  g.data.battle=null;g.data.pendingBattle=null;g.data.switchUntil=0;g.nextTick=now;g.data.workTokens=250;
  const id=K.cases.find(c=>c.id==='moon-path').entries.find(id=>K.nodes.get(id).source?.class==='ROCKET');
  const steps=K.cases.find(c=>c.id==='moon-path').entries;
  for(const key of steps)if(K.nodes.get(key).automatic)g.data.kantoStory.cleared[key]=now;
  check(g.automaticStoryTick(now)&&g.data.battle?.storyId===id,'restored incident starts its first story opponent');h.publish(true);await wait(120);
  check(await h.getWidget().webContents.executeJavaScript('!document.getElementById("story-scene").hidden&&document.getElementById("story-portrait").dataset.sprite==="rocket-grunt"&&document.getElementById("story-portrait").naturalWidth>0'),'actual widget receives the Rocket pixel portrait');
  function finishLocalBattle(){
    for(let i=0;i<60&&g.data.battle;i++){
      const scene=g.presentation(),t=Math.max(now,g.nextTick,g.data.switchUntil||0,(scene?.at||0)+5000);
      if(scene){if(!g.automaticStoryTick(t))g.sceneTick(t);continue;}
      g.data.battle.foe.hp=0;g.defeatOpponent(t);
    }
  }
  finishLocalBattle();
  h.publish(true);await wait(120);check(K.done(g,id)&&await read('document.querySelector('+JSON.stringify('[data-story-step="'+id+'"] button')+').disabled'),'actual win updates its persistent row');
  for(const n of steps.slice(steps.indexOf(id)+1,steps.indexOf('k-fossil-choice'))){
    const at=Math.max(now,g.nextTick,g.data.switchUntil||0)+5000;
    if(!g.sequenceTick(at))g.automaticStoryTick(at);
    check(g.data.battle?.storyId===n,'story sequence reaches '+n);finishLocalBattle();
  }
  g.data.switchUntil=0;g.nextTick=Date.now();h.publish(true);await wait(100);
  await read('document.querySelector("[data-challenge=k-fossil-choice]").click()');await wait(100);
  check(g.presentation()?.next==='kanto-complete:k-fossil-choice'&&!g.data.kantoStory.fossil,'real panel IPC opens manual selection without granting a reward');
  check(K.gate(g,'cerulean')==='moon','forward passage remains closed before confirmation and final encounter');
  fs.writeFileSync(path.join(h.dataDir,'migration-panel.png'),(await h.getPanel().webContents.capturePage()).toPNG());
  g=new Adventure(new Game({},now).data,now);g.data.mobileStory.onboarding='done';g.data.mobileStory.scene=null;g.data.battle=null;g.data.pendingBattle=null;g.data.switchUntil=0;g.nextTick=now;g.data.kantoWorld.location='vermilion';h.setGame(g);h.publish(true);await wait(150);
  check(!g.wildOptions().habitat.some(p=>p.id===129),'unearned aquatic encounters absent from actual PC game');
  check(await read('document.getElementById("kanto-case-fishing-guru").checkVisibility()&&!document.getElementById("kanto-case-fishing-guru").open'),'local fishing NPC is initially collapsed');
  await read('document.querySelector("#kanto-case-fishing-guru>summary").click()');await wait(100);
  check(await read('[...document.querySelectorAll("#kanto-case-fishing-guru img")].some(i=>i.dataset.npcPortrait==="fishing-guru"&&i.dataset.npcState==="ready"&&i.naturalWidth>0)'),'fishing NPC uses a loaded original pixel sprite');
  await read('document.querySelector("[data-challenge=k-fishing-rod]").click()');await wait(150);g=h.getGame();
  check(g.presentation()?.next==='kanto-complete:k-fishing-rod'&&!g.data.kantoStory.items['fishing-rod'],'actual IPC opens dialogue without premature reward');
  while(g.presentation()?.mode==='dialogue'){const s=g.presentation();g.advanceScene(s.id+':'+s.index,Date.now());}h.publish(true);await wait(100);
  check(g.data.kantoStory.items['fishing-rod']===1&&g.wildOptions().habitat.some(p=>p.id===129),'confirmed reward enables aquatic encounters');
  check(h.snapshot().kantoStory.cases.find(c=>c.id==='fishing-guru').completed,'widget publisher carries confirmed local reward');
  check(!g.canChallenge('k-fishing-rod')&&await read('document.querySelector("[data-challenge=k-fishing-rod]").textContent.includes("대화 다시보기")'),'completed NPC only offers dialogue replay');
  await read('document.querySelector("[data-challenge=k-fishing-rod]").click()');await wait(150);
  check(g.presentation()?.next==='close-recollection','actual IPC replays the completed conversation');
  while(g.presentation()?.mode==='dialogue'){const s=g.presentation();g.advanceScene(s.id+':'+s.index,Date.now());}
  check(g.data.kantoStory.items['fishing-rod']===1,'replaying the conversation does not grant a second item');
  check(!W.unlocked(g,W.byId.get('route-19')),'rod never bypasses sea passage');
  fs.writeFileSync(path.join(h.dataDir,'water-access-panel.png'),(await h.getPanel().webContents.capturePage()).toPNG());
  g.data.mobileStory.scene=null;g.data.battle=null;g.data.pendingBattle=null;g.data.switchUntil=0;g.nextTick=Date.now();g.data.kantoWorld.location='viridian';h.publish(true);await wait(150);
  check(await read('document.querySelector("#world-local-gym .gym-closed")?.dataset.closedGym==="giovanni"&&!document.querySelector(".world-local #kanto-case-trainers-gym-7")'),'early Viridian renders a sealed gym, not interior opponents');
  await read('document.querySelector("#world-local-gym>summary").click()');await wait(80);
  check(await read('document.querySelector("#world-local-gym").textContent.includes("문이 닫혀")&&!document.querySelector("#world-local-gym img")'),'closed gym displays no leader portrait or lineup');
  check(!g.canChallenge(K.cases.find(c=>c.id==='trainers-gym-7').entries[1]),'early Blackbelt admission is rejected by game logic');
  fs.writeFileSync(path.join(h.dataDir,'closed-viridian.png'),(await h.getPanel().webContents.capturePage()).toPNG());
  g.data.badges=K.order.slice(0,7).map(i=>K.badges[i]);h.publish(true);await wait(150);
  check(await read('document.querySelector("#world-local-gym .gym-title h3").textContent==="관장 비주기"'),'seven badges reveal the original final leader');
  const trainers=K.cases.find(c=>c.id==='trainers-gym-7').entries;
  check(await read('document.querySelector("#world-local-gym").open=true;'+JSON.stringify(trainers)+'.every(id=>document.querySelector("#world-local-gym [data-story-step="+id+"]")?.checkVisibility())'),'interior opponents appear with their leader after entry opens');
  g.data.badges=['brock','misty','surge'];g.data.kantoWorld.location='celadon';h.publish(true);await wait(150);
  check(await read('!document.querySelector("#world-local-gym").textContent.includes("아지트의 로켓단을 모두 물리친 뒤")'),'Erika card follows memo order instead of obsolete hideout prerequisite');
  for(const id of K.cases.find(c=>c.id==='trainers-gym-3').entries)g.data.kantoStory.cleared[id]=now;
  h.publish(true);await wait(120);
  await read('document.querySelector("#world-local-gym").open=true');
  check(await read(`document.querySelector('.world-local [data-challenge="3"]').checkVisibility()&&!document.querySelector('.world-local [data-challenge="3"]').disabled`),'eligible Erika challenge is visibly enabled before earning her badge');
  await read(`document.querySelector('.world-local [data-challenge="3"]').click()`);await wait(120);
  check(h.getGame().data.battle?.bossIndex===3,'Erika challenge starts through actual panel IPC');
  g=new Adventure(new Game({},now).data,now);g.data.mobileStory.onboarding='done';g.data.mobileStory.scene=null;g.data.battle=null;g.data.kantoStory.mapAt=now;g.data.badges=['brock','misty'];g.data.kantoWorld.location='cerulean';g.data.kantoWorld.position={...W.snapshot(g).map.points.cerulean};h.setGame(g);h.publish(true);await wait(120);
  check(await read(`!document.querySelector('.world-marker[aria-label="이수재의 집"]').classList.contains('has-event')`),'unintroduced destination has no guidance marker');
  g.rivalProgress('rival-cerulean').state='won';h.publish(true);await wait(120);
  check(g.panelState().kantoWorld.places.find(p=>p.id==='sea-cottage').guidance,'production panel snapshot includes the confirmed errand');
  check(await read(`document.querySelector('.world-marker[aria-label="이수재의 집"]').textContent==='!'`),'distant story destination shows the existing event marker');
  check(!W.unlocked(g,W.byId.get('sea-cottage'))&&!g.canChallenge('k-bill'),'marker does not bypass route or event gates');
  fs.writeFileSync(path.join(h.dataDir,'story-destination.png'),(await h.getPanel().webContents.capturePage()).toPNG());
  g.data.kantoStory.cleared['k-bill']=now;h.publish(true);await wait(120);
  check(await read(`!document.querySelector('.world-marker[aria-label="이수재의 집"]').classList.contains('has-event')&&document.querySelector('.world-marker[aria-label="상트안느호"]').textContent==='!'`),'resolved errand clears and next introduced destination is marked');
  const JW=require('../shared/johto-world.cjs');
  for(const [id,pre]of [['j-ilex','j-bugsy'],['j-ice-path','j-radio-final'],['j-dragon-den','j-clair'],['j-victory-road','j-dragon-den']]){
   const old=new Game({},now);old.data.champion=true;g=new Adventure(old.data,now);check(g.unlockJohto(now,[25]),'regional UI fixture starts '+id);
   g.data.johto.cleared[pre]=now;const location=JW.locationFor(id);Object.assign(g.data.johtoWorld,{location,position:{...JW.byId.get(location).point}});g.nextTick=Date.now();g.data.switchUntil=0;g.data.animation=null;
   h.setGame(g);h.publish(true);await wait(150);await read('for(const d of document.querySelectorAll(".world-local details"))d.open=true');
   check(await read(`(()=>{const b=document.querySelector('.world-local [data-challenge="${id}"]');return b?.checkVisibility()&&!b.disabled})()`),'local event has an enabled visible action '+id);
   await read(`document.querySelector('.world-local [data-challenge="${id}"]').click()`);await wait(120);
   check(!!h.getGame().presentation(),'local event starts through actual IPC '+id);
  }
  check(errors.length===0,'no renderer errors');fs.writeFileSync(path.join(h.dataDir,'migration-main-result.json'),JSON.stringify({ok:true,checks,errors,version:h.app.getVersion()},null,2));h.app.exit(0);
 }catch(e){fs.mkdirSync(h.dataDir,{recursive:true});fs.writeFileSync(path.join(h.dataDir,'migration-main-error.txt'),JSON.stringify({error:e.stack||String(e),checks,errors},null,2));h.app.exit(1);}
};
