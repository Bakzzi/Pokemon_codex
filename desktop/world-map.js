'use strict';
(()=>{
 const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;},$=id=>document.getElementById(id);
 const shell=el('section','world-shell'),nav=el('nav','world-tabs'),status=el('div','ongoing world-status'),root=el('section','story-board world-card'),badges=el('section','world-badges'),badgeHost=el('div'),extraBadges=el('div');
 shell.id='world-shell';root.id='kanto-world';badges.id='world-badge-view';badgeHost.id='world-badge-host';badges.append(el('h2','','배지함'),badgeHost,extraBadges);badgeHost.append(document.querySelector('#kanto-gyms .badge-case'));
 const mapButton=el('button','','지도'),badgeButton=el('button','','배지함');nav.setAttribute('aria-label','지도와 배지함');nav.append(mapButton,badgeButton);
 const caption=el('p','muted'),zoneNav=el('nav','world-regions'),layout=el('div','world-layout'),map=el('div','world-map'),controls=el('div','world-controls'),selected=el('h3'),range=el('p','muted'),note=el('p','muted'),cards=el('div','world-links'),local=el('div','world-local');note.setAttribute('role','status');map.setAttribute('aria-label','길이나 마을 살펴보기');map.tabIndex=0;controls.append(selected,range,note,local,cards);layout.append(map,controls);root.append(caption,zoneNav,layout);shell.append(nav,status,root,badges);$('challenge').insertBefore(shell,$('kanto-challenges'));
 const store=el('div','world-content-store');store.hidden=true;store.id='world-content-store';$('challenge').append(store);store.append($('kanto-challenges'),$('johto-challenges'));
 const movement=el('div','world-movement'),movementCount=el('p','muted'),movementUse=el('button','','이동 자원 사용');movement.id='world-movement';movementUse.id='world-movement-use';movementUse.onclick=()=>{const target=inspecting?destination():undefined;arrival=inspecting?choice:world.journey?.destination||world.pending;inspecting=false;movementUse.disabled=true;movementUse.textContent='이동 중';window.buddy.action('travel-bank',target);};movement.append(movementCount,movementUse);root.insertBefore(movement,layout);movement.hidden=true;
 const movementBonus=el('p','muted world-movement-note','도감을 채울수록 더 적은 터치로 이동해요.');movementBonus.id='world-movement-bonus';movement.append(movementBonus);
 const autoTravel=el('div','world-movement'),autoLabel=el('p','muted'),autoToggle=el('button');autoTravel.id='world-auto-travel';autoToggle.id='world-auto-travel-toggle';autoTravel.append(autoLabel,autoToggle);root.insertBefore(autoTravel,movement);
 const daycare=el('details','story-board challenge-card'),daycareHeading=el('summary');daycare.id='world-daycare';daycareHeading.append($('daycare-title'));daycare.append(daycareHeading,$('daycare-contact'));store.append(daycare);
 const badgeInfo=el('p','world-badge-detail');badgeInfo.id='world-badge-detail';badgeInfo.hidden=true;badgeInfo.setAttribute('role','status');badges.append(badgeInfo);
 let state=null,world=null,zone=null,pane='map',choice=null,choicePoint=null,inspecting=false,shapeKey='',placeKey='',adventureKey='',actor,sprite,raf=0,arrival=null,badgeSignature='';const markers=new Map(),facilityMarkers=new Map(),homes=new WeakMap(),folds=new Map();let inlineMounted=[];
 const travelButton=el('button','','이곳으로 이동');travelButton.id='world-travel-start';controls.insertBefore(travelButton,local);
 const destination=()=>choicePoint?{location:choice,position:{...choicePoint}}:choice;
 travelButton.onclick=()=>{arrival=choice;inspecting=false;window.buddy.action('travel',destination());};
 function showPane(value){pane=value;root.hidden=value!=='map';badges.hidden=value!=='badges';mapButton.setAttribute('aria-selected',String(value==='map'));badgeButton.setAttribute('aria-selected',String(value==='badges'));}
 mapButton.onclick=()=>showPane('map');badgeButton.onclick=()=>showPane('badges');showPane('map');
 function restoreList(list){for(const n of list){const home=homes.get(n);if(home?.parent.isConnected)home.parent.insertBefore(n,home.next?.parentNode===home.parent?home.next:null);}}
 function restoreInline(){for(const n of local.children)if(n.tagName==='DETAILS'&&n.dataset.foldKey)folds.set(n.dataset.foldKey,n.open);restoreList(inlineMounted);inlineMounted=[];}
 function restore(){restoreInline();}
 function mount(n,target=local){if(!n)return;if(!homes.has(n))homes.set(n,{parent:n.parentElement,next:n.nextSibling});inlineMounted.push(n);n.hidden=false;target.append(n);}
 function fold(n,key){n.classList.add('world-event');n.dataset.foldKey=state.season.startedAt+':'+state.generation+':'+world.location+':'+key;n.open=folds.get(n.dataset.foldKey)||false;return n;}
 function prepareEntry(entry,id){if(!entry.johto)return;for(const b of entry.node.querySelectorAll('[data-challenge]')){const row=b.closest('.gym,.johto-event-entry,.rival-entry');if(row)row.hidden=world.locations[b.dataset.challenge]!==id;else b.hidden=world.locations[b.dataset.challenge]!==id;}for(const badge of entry.node.querySelectorAll('.badge-case'))badge.hidden=true;}
 const button=(text,fn)=>{const b=el('button','',text);b.onclick=fn;return b;};
 function activities(id){
  if(!state||state.challengeReadOnly)return [];const p=world.places.find(p=>p.id===id);if(!p)return [];
  const facilities=state.daycare?.access.locationId===id?[{key:'world-daycare',title:'키우미집',ready:state.daycare.access.atLocation,node:daycare}]:[];
  if(state.johto?.active){const result=[...facilities],nodes=new Set([...$('johto-challenges').children,...inlineMounted.filter(n=>homes.get(n)?.parent===$('johto-challenges'))]);for(const n of nodes){if(n.classList.contains('ongoing'))continue;const rows=[...n.querySelectorAll('[data-challenge]')].filter(b=>world.locations[b.dataset.challenge]===id);if(rows.length)result.push({key:n.id,title:n.querySelector('h2')?.textContent||p.name,node:n,johto:true});}return result;}
  const a=[...facilities],add=(key,title,ready=true)=>{const n=$(key);if(n&&!n.hidden)a.push({key,title,ready,node:n});};
  for(const n of document.querySelectorAll('#kanto-journey-cases > [data-world-location],.world-local > [data-world-location]'))if(n.dataset.worldLocation===id)a.push({key:n.id,title:n.querySelector('h2').textContent,ready:!!n.querySelector('button:not(:disabled)'),node:n});
  if(p.activity?.startsWith('gym:')){const i=Number(p.activity.slice(4));add('kanto-gyms','체육관',state.gymAccess[i]);if(a.length)a.at(-1).gym=i;}
  if(id==='celadon'&&state.discovery?.rocket)add('rocket-hideout','게임코너 지하',state.trainingDevice.steps.some(p=>p.available&&p.id!=='road-snorlax'));
  if(id==='tower'&&state.rescue?.visible)add('rescue-details','포켓몬타워',state.rescue.steps.some(p=>p.canChallenge));
  if(id==='saffron'&&state.silph?.visible)add('silph-details','실프주식회사',state.silph.steps.some(p=>p.canChallenge));
  if(['route-12','route-16'].includes(id)&&state.discovery?.road)add('snorlax-road','길을 막는 잠만보',state.trainingDevice.steps.some(p=>p.id==='road-snorlax'&&p.available));
  if(id==='safari'&&state.safari?.visible)add('safari-details','사파리존',state.safari.canStart);
  if(id==='mansion'&&state.mansion?.visible)add('mansion-details','폐저택 조사',state.mansion.canStart);
  if(id==='indigo'){add('pokemon-league','포켓몬리그',state.badges.length>=8);if(state.champion&&!state.johtoUnlocked)add('johto-choice','다음 지방으로');}
  const retry=(state.rivals||[]).find(r=>r.state==='retry'),places={'rival-brock':state.kantoStory&&!state.kantoStory.legacy?'route-22':'pewter','rival-cerulean':'route-24','rival-surge':state.kantoStory&&!state.kantoStory.legacy?'ss-anne':'vermilion','rival-middle':'tower','rival-silph':'saffron','rival-league':state.kantoStory&&!state.kantoStory.legacy?'route-22':'indigo'};
  if(retry&&places[retry.id]===id)add('rival-details','그린과 다시 승부하기');return a;
 }
 function knownNotice(p){return p.guidance||(p.notice??(p.open&&activities(p.id).some(a=>a.ready)));}
 function currentMap(){return world.maps?.[zone]||world.map;}
 function draw(){
  raf=0;if(!world||!actor)return;const ownZone=!world.maps||zone===world.zone,walk=ownZone?world.walk:null,frame=walk?MapWalk.frame(walk,Date.now()):{...world.position,walking:false,direction:world.facing,sprite:{up:1,left:2,right:2}[world.facing]||0};
  actor.hidden=!ownZone;actor.classList.toggle('walking',frame.walking);actor.style.left=frame.x/currentMap().width*100+'%';actor.style.top=frame.y/currentMap().height*100+'%';actor.dataset.x=frame.x;actor.dataset.y=frame.y;map.dataset.moving=String(frame.walking);
  caption.textContent=world.name+' · '+(!world.active?'지나온 길':frame.walking?'이동 중':world.movement?.phase?.startsWith('trainer')?'트레이너와 승부 중':world.movement?.phase==='queued'?'이동 준비 중':world.touchProgress?'다음 칸까지 '+world.touchProgress.completed.toLocaleString('ko-KR')+' / '+world.touchProgress.required.toLocaleString('ko-KR')+'회':world.roadProgress?'야생 만남 '+world.roadProgress.completed+' / '+world.roadProgress.required:'현재 위치');if(frame.walking)raf=requestAnimationFrame(draw);
 }
 function pick(id,position){
  const p=world?.places.find(p=>p.id===id);if(!p)return;choice=id;choicePoint=position?{...position}:null;inspecting=true;showPane('map');renderChoice();
 }
 function checkpointCard(){
  const c=world.checkpoint,section=fold(ChallengeUI.section('world-checkpoint',el('h2','',c.name)),'checkpoint:'+c.checkpoint+':'+c.location),body=el('div','world-checkpoint-body'),image=el('img','world-npc'),speech=el('div','world-npc-dialogue');
  const overworld=c.sprite.startsWith('overworld:'),src=overworld?'assets/trainers/'+c.sprite.slice(10)+'.png':c.sprite.startsWith('pokemon:')?'assets/'+c.sprite.slice(8)+'.gif':'assets/trainers/battle/'+c.sprite+'.png';
  image.classList.toggle('world-overworld',overworld&&!NpcPortraits.has(c.sprite));NpcPortraits.set(image,c.sprite,src);image.alt=c.name;
  for(const page of c.pages)speech.append(el('p','',page));body.append(image,speech);
  if(c.canPass){const b=button('통과하기',()=>{arrival=c.location;window.buddy.action('world-pass',c.location);});b.dataset.worldPass=c.location;body.append(b);}
  section.append(body);return section;
 }
 function localGym(p){
  if(!world.active||!p?.current||world.walk||world.maps&&zone!==world.zone)return null;
  if(state.johto?.active){const row=[...state.johto.gyms,...state.johto.kantoGyms].find(r=>world.locations[r.id]===p.id);if(!row)return null;return {row,card:document.querySelector('[data-challenge="'+row.id+'"]')?.closest('.gym')};}
  if(!p.activity?.startsWith('gym:'))return null;const i=Number(p.activity.slice(4));return {row:state.bosses[i],trainersKey:'kanto-case-trainers-gym-'+i,card:document.querySelector('#gyms [data-challenge="'+i+'"]')?.closest('.gym')};
 }
 function renderChoice(){
  if(!world)return;const p=world.places.find(p=>p.id===choice)||world.places.find(p=>p.id===world.location);choice=p.id;selected.textContent=p.name;range.textContent=p.current?'현재 머무는 곳':p.visited?'다녀온 곳':'';
  const to=choicePoint||currentMap().points[p.id],here=world.position,atChoice=p.current&&to.x===here.x&&to.y===here.y;
  travelButton.hidden=!world.active||world.manualTravel===false||atChoice;
  travelButton.textContent='이곳으로 이동';
  travelButton.flightRequest=null;
  if(world.flightAvailable&&!travelButton.hidden&&inspecting)window.buddy.previewFlight?.(travelButton,destination(),'이동');
  note.textContent=state.challengeReadOnly?'이전 모험은 모험 기록에서 볼 수 있어요.':world.pending?'진행 중인 배틀이 끝나면 이동해요.':world.journey?world.journey.name+'로 모험 중 · '+(world.travelMode==='touches'?'터치 '+world.movement.required.toLocaleString('ko-KR')+'회마다 한 칸 이동해요.':'지나치는 도로의 풀숲에서 야생 포켓몬을 만날 수 있어요!'):world.walk?'레드가 길을 따라 이동하고 있어요.':'지나치는 도로의 풀숲에서 야생 포켓몬을 만날 수 있어요!';
  if(p.current&&!state.johto?.active&&!state.challengeReadOnly&&!world.pending&&!world.journey&&!world.walk&&state.kantoStory?.placeSummary)note.textContent=state.kantoStory.placeSummary;
  movement.hidden=!world.movement||!world.active;
  const automatic=world.storyTravel;autoTravel.hidden=!world.active||!automatic?.available;
  if(automatic){
   const trip=automatic.outing;
   autoLabel.textContent=trip?trip.name+' · '+(trip.kind==='habitat'?'서식지 탐색':'동료 훈련'):
    automatic.enabled?(automatic.complete?'이야기를 마쳤어요. 자유롭게 둘러보세요.':'이야기를 따라 자동으로 모험해요.'):'자동 이동을 쉬고 있어요. 가고 싶은 곳을 골라 이동하세요.';
   autoToggle.textContent=trip?(trip.resume?'종료하고 자동 이동 이어가기':'종료하기'):automatic.enabled?'자동 이동 멈추기':'자동 이동 이어가기';
   autoToggle.setAttribute('aria-pressed',String(automatic.enabled));
   autoToggle.onclick=()=>trip?window.buddy.action('dex-stop'):window.buddy.action('story-travel',!automatic.enabled);
  }
  if(world.movement){const m=world.movement;movementCount.textContent='이동 '+m.count.toLocaleString('ko-KR')+'개 · '+m.remainder.toLocaleString('ko-KR')+' / '+m.required.toLocaleString('ko-KR')+'회';movementUse.disabled=m.count<1||((!inspecting||atChoice)&&!world.journey&&!world.pending)||m.usingBank;movementUse.textContent=m.phase==='queued'?'이동 준비 중':m.phase?.startsWith('trainer')?'트레이너와 승부 중':m.usingBank?'이동 중':'이동 자원 사용';if(m.usingBank)note.textContent=m.phase==='queued'?'진행 중인 동작을 마치고 이동해요.':m.phase?.startsWith('trainer')?'길에서 만난 트레이너와 승부하고 있어요.':'이동 자원으로 길을 지나가요.';}
  restoreInline();local.replaceChildren();const gym=localGym(p);note.hidden=!!gym&&!world.pending&&!world.journey;
  const entries=world.active&&p.current&&!world.walk?activities(p.id).filter(a=>a.gym===undefined&&!['johto-gym-details','johto-kanto-gyms'].includes(a.key)):[];
  const trainers=gym?.card&&entries.find(entry=>entry.key===gym.trainersKey);
  if(gym?.card){range.textContent='';const heading=gym.card.querySelector('.gym-title h3');if(heading)heading.textContent='관장 '+gym.row.name;const title=p.name.replace(/(?:시티|마을|섬)$/,'')+'체육관',section=fold(ChallengeUI.section('world-local-gym',el('h2','',title)),'gym:'+gym.row.id);local.append(section);
   if(trainers)for(const row of [...trainers.node.children].filter(n=>n.tagName!=='SUMMARY'))mount(row,section);
   mount(gym.card,section);
  }
  for(const entry of entries.filter(entry=>entry!==trainers)){prepareEntry(entry,p.id);if(entry.node.tagName==='DETAILS'){fold(entry.node,entry.key);mount(entry.node,local);}else{const section=fold(ChallengeUI.section('world-local-'+entry.key,el('h2','',entry.title)),entry.key);local.append(section);mount(entry.node,section,true);}}
  cards.replaceChildren();if(world.active&&p.current&&!world.walk&&world.checkpoint&&(!world.maps||zone===world.zone))local.append(checkpointCard());
  if(!p.current&&p.visited){for(const entry of activities(p.id))cards.append(el('p','world-place-memory',entry.title));}
  for(const facility of world.facilities||[]){if(facility.location===choice&&!p.current)cards.append(el('p','world-place-memory',facility.name));}
  for(const [id,marker]of facilityMarkers)if(!(world.facilities||[]).some(f=>f.id===id&&currentMap().points[f.location])){marker.remove();facilityMarkers.delete(id);}
  for(const facility of world.facilities||[]){const point=currentMap().points[facility.location];if(!point)continue;let marker=facilityMarkers.get(facility.id);if(!marker){marker=el('button','world-facility-marker');marker.dataset.facility=facility.id;const icon=el('img');icon.src=facility.icon;icon.alt='';marker.append(icon);marker.onclick=e=>{e.stopPropagation();pick(facility.location);};map.append(marker);facilityMarkers.set(facility.id,marker);}marker.title=facility.name;marker.setAttribute('aria-label',facility.name);marker.style.left=point.x/currentMap().width*100+'%';marker.style.top=point.y/currentMap().height*100+'%';}
  const eventPoints=new Map();for(const p of world.places){const point=currentMap().points[p.id];if(!point||!world.active||!knownNotice(p))continue;const key=point.x+','+point.y,list=eventPoints.get(key)||[];list.push(p);eventPoints.set(key,list);}
  for(const list of eventPoints.values())list.sort((a,b)=>Number(!!b.guidance)-Number(!!a.guidance)||Number(b.current)-Number(a.current));
  for(const [id,m]of markers){const point=currentMap().points[id],events=eventPoints.get(point.x+','+point.y)||[];m.classList.toggle('event-pin',events[0]?.id===id);m.classList.toggle('pin-below',point.y/currentMap().height<.12);const q=world.places.find(p=>p.id===id);m.disabled=false;m.classList.toggle('chosen',choice===id);m.classList.toggle('current',q.current);m.classList.toggle('locked',!q.open);m.classList.toggle('has-event',world.active&&knownNotice(q));m.textContent=world.active&&knownNotice(q)?'!':'';m.title=events[0]?.id===id?events.map(p=>p.name).join(' · ')+' · 새로운 소식':q.name;m.setAttribute('aria-pressed',String(choice===id));}
  if(raf)cancelAnimationFrame(raf);draw();
 }
 map.onclick=e=>{if(!world||e.target.closest('button'))return;const r=map.getBoundingClientRect(),m=currentMap(),x=(e.clientX-r.left-map.clientLeft)/map.clientWidth*m.width,y=(e.clientY-r.top-map.clientTop)/map.clientHeight*m.height,cell=m.roads.reduce((a,b)=>!a||Math.hypot(b.x-x,b.y-y)<Math.hypot(a.x-x,a.y-y)?b:a,null);if(cell&&Math.hypot(cell.x-x,cell.y-y)<=7)pick(cell.place,{x:cell.x,y:cell.y});};
 map.onkeydown=e=>{const d={ArrowUp:[0,-8],ArrowRight:[8,0],ArrowDown:[0,8],ArrowLeft:[-8,0]}[e.key];if(!d||!world)return;e.preventDefault();const p=choicePoint||currentMap().points[choice]||world.position,c=currentMap().roads.find(c=>c.x===p.x+d[0]&&c.y===p.y+d[1]);if(c)pick(c.place,{x:c.x,y:c.y});};
 function renderBadges(){
  badgeHost.hidden=!!state.johto?.active;const signature=JSON.stringify([state.johto?.active,state.johto?.badges,state.johto?.kantoBadges]);if(signature===badgeSignature)return;badgeSignature=signature;badgeInfo.hidden=true;extraBadges.replaceChildren();if(!state.johto?.active)return;
  for(const id of ['johto-badge-slots','johto-kanto-badge-slots']){const holder=$(id)?.closest('.badge-case');if(holder){const clone=holder.cloneNode(true);for(const n of clone.querySelectorAll('[id]'))n.removeAttribute('id');for(const n of clone.querySelectorAll('canvas[data-badge-sprite]'))n.replaceWith(ChallengeUI.badgeImage(n.dataset.badgeSprite,n.className,n.getAttribute('aria-label')));clone.hidden=false;extraBadges.append(clone);}}
 }
 function render(s){
  state=s;world=s.johto?.active?s.johtoWorld:s.kantoWorld;if(!world)return;world={...world,active:world.active&&!s.challengeReadOnly};
  if(world.active&&world.journey&&!inspecting)arrival=world.journey.destination;
  const epoch=(s.johto?.active?'2:':'1:')+s.season.startedAt,identity=epoch+':'+world.location;
  if(adventureKey&&adventureKey!==epoch){inspecting=false;arrival=null;choicePoint=null;choice=null;zone=null;}adventureKey=epoch;
  if(identity!==placeKey){placeKey=identity;if(!arrival&&!inspecting){choice=world.location;choicePoint=null;}}
  if(!world.maps)zone=null;else if(!zone||!(zone in world.maps)||!inspecting&&arrival&&world.location===arrival)zone=world.zone;
  const geometry=currentMap();if(!geometry)return;zoneNav.replaceChildren();zoneNav.hidden=!world.maps;if(world.maps)for(const [id,name]of [['johto','성도'],['kanto','관동']]){const b=button(name,()=>{zone=id;choice=world.places.find(p=>p.zone===zone)?.id;choicePoint=null;inspecting=true;shapeKey='';render(state);});b.disabled=!world.places.some(p=>p.zone===id&&p.open);b.setAttribute('aria-selected',String(zone===id));zoneNav.append(b);}
  const shape=(s.johto?.active?'johto:':'kanto:')+geometry.image;
  if(shapeKey!==shape){shapeKey=shape;map.replaceChildren();markers.clear();facilityMarkers.clear();map.style.aspectRatio=geometry.width+'/'+geometry.height;map.style.setProperty('--map-width',geometry.width);const art=el('img','world-art');art.src=geometry.image;art.alt=world.maps&&zone==='johto'?'크리스탈 성도 타운맵':'파이어레드·리프그린 관동 타운맵';art.draggable=false;map.append(art);
   for(const p of world.places.filter(p=>!!geometry.points[p.id])){const point=geometry.points[p.id],b=el('button','world-marker');b.style.left=point.x/geometry.width*100+'%';b.style.top=point.y/geometry.height*100+'%';b.setAttribute('aria-label',p.name);b.onclick=e=>{e.stopPropagation();pick(p.id);};map.append(b);markers.set(p.id,b);}
   actor=el('div','world-player');actor.setAttribute('role','img');actor.setAttribute('aria-label','주인공 레드');sprite=el('span');actor.append(sprite);map.append(actor);
  }
  if(!choice||!geometry.points[choice]){choice=geometry.points[world.location]?world.location:world.places.find(p=>geometry.points[p.id])?.id;choicePoint=null;}
  renderBadges();renderChoice();status.replaceChildren();status.hidden=!s.pendingChallenge&&s.battle?.kind!=='trainer';if(!status.hidden)status.append(el('span','',s.pendingChallenge?s.pendingChallenge.name+' · 도전 예약':s.battle.boss+'와 배틀 중'),button(s.pendingChallenge?'예약 취소':'배틀 보기',()=>window.buddy.action(s.pendingChallenge?'challenge-cancel':'story-open')));
  if(arrival&&!world.journey&&!world.walk&&!world.pending&&(world.blocked||world.checkpoint||world.location===arrival)){arrival=null;if(!inspecting){choice=world.location;choicePoint=null;renderChoice();}}
 }
 document.addEventListener('panel-rendered',({detail:s})=>render(s));
 globalThis.WorldMap={beforeRender:restore,pick,badge(id){const slot=document.querySelector('[data-badge="'+id+'"]');if(slot){showPane('badges');badgeInfo.textContent=slot.getAttribute('aria-label');badgeInfo.hidden=false;}},show(){showPane('map');},close(){badgeInfo.hidden=true;}};
})();
