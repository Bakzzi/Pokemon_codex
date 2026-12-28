'use strict';
const $=id=>document.getElementById(id),native=window.Android;
let partyOpen=false,returnHome=false;
const tabs=['adventure','collection','challenge','daycare','journal','usage'];
const tabButton=tab=>$(tab==='usage'?'usage-open':'nav-'+tab);
function markTab(tab){
  for(const key of tabs)tabButton(key).setAttribute('aria-pressed',String(key===tab));
}
function partyControls(open){
  partyOpen=open;
  $('dock').inert=open;
  $('settings-open').disabled=open;
  $('recommend').disabled=open;
  $('back').disabled=open;
}
function usageSnapshot(){
  const today=MobileProgression.localDay(),days=JSON.parse(native.dailyHistory());
  for(const [date,movement] of Object.entries(game.data.mapTravel?.movementDays||{})){
    (days[date]??={}).movement=movement;
  }
  const status=JSON.parse(native.status());
  return {platform:'mobile',today,days,month:{touches:status.monthlyTouches,usageMillis:status.usageMonthlyMillis}};
}
window.addEventListener('message',e=>{
  if(e.origin!==location.origin||e.source!==$('panel').contentWindow)return;
  const {type,id,kind,open}=e.data||{};
  if(type==='party-view'){
    partyControls(!!open);
    if(!open&&returnHome)showAdventure();
    return;
  }
  if(type!=='insights'||!['usage','party','training','flight'].includes(kind))return;
  const reply={type:'insights-result',id};
  try{reply.value=kind==='usage'?usageSnapshot():kind==='training'?game.trainingGround(e.data.uid):kind==='flight'?game.flightPreview(e.data.uid):game.recommendedParty();}
  catch(error){reply.error=true;native.reportError(String(error));}
  e.source.postMessage(reply,location.origin);
});
let saved,game,progression,active=false,updatePaused=false,ready=false,notice='',fatal=false,lastSave=0,panelTab='collection',panelDetail=false,nativeState={touches:0};
let touchSettingsPage=null,lastCommitted;
function load(){
  lastCommitted=native.load();
  return JSON.parse(lastCommitted);
}
try{saved=load();game=new MobileCore.Adventure(saved.game||{});progression=new MobileProgression(game,saved.mobile);}catch(e){fatal=true;notice='저장을 읽지 못했어요. 기존 데이터는 보존돼요. 앱을 다시 열어 주세요.';$('app-notice').textContent=notice;native.reportError(String(e));}
function saveError(){
  fatal=true;active=false;
  notice='진행을 저장하지 못했어요. 저장 공간을 확인한 뒤 다시 저장해 주세요.';
  $('app-notice').textContent=$('save-error-message').textContent=notice;
  if(!$('save-error').open)$('save-error').showModal();
  return false;
}
function save(){
  if(fatal)return false;
  try{
    const raw=JSON.stringify({format:1,game:game.data,mobile:progression.checkpoint(),savedAt:Date.now()});
    if(!native.save(raw))return saveError();
    lastCommitted=raw;progression.dirty=false;lastSave=Date.now();return true;
  }catch(e){native.reportError(String(e));return saveError();}
}
function retrySave(){
  if(!$('save-error').open||!native.foreground())return;
  // Reacquire the current UI generation. A background writer may have made
  // progress while the player freed space. Never replace a newer snapshot.
  let current;
  try{current=native.load();}catch(e){native.reportError(String(e));return saveError();}
  const changed=current!==lastCommitted;
  fatal=false;
  if(!changed&&!save())return;
  $('save-error').close();
  if($('reset-confirm').open){$('reset-confirm').close();$('settings').close();}
  notice=changed?'다른 화면에서 저장한 최신 모험을 불러왔어요.':'다시 저장했어요.';
  window.mobileLifecycle(true,changed);
}
$('save-error').oncancel=e=>e.preventDefault();
$('save-retry').onclick=retrySave;
function snapshot(){return {...game.panelState(),scene:game.automaticStoryScene(),phase:'working',source:{connected:true},compact:false,pinned:false,demo:false,notice,remote:{connections:[]}};}
function formatUsage(millis){const minutes=Math.floor((Number.isFinite(millis)&&millis>0?millis:0)/60000);return Math.floor(minutes/60).toLocaleString('ko-KR')+'시간 '+minutes%60+'분';}
function publish(){if(fatal){$('app-notice').textContent=notice;return;}const s=snapshot();
  tabButton('challenge').disabled=!!s.kantoStory?.guided;
  tabButton('collection').disabled=!!s.kantoStory?.guided&&!s.kantoStory.dexObtained;
  for(const id of ['battle','panel'])$(id).contentWindow.postMessage({type:'state',state:s},location.origin);renderScene(s);renderActionWallet();$('app-notice').textContent=notice;}
function openPanel(tab){
  if(!tabs.includes(tab)||partyOpen||tabButton(tab).disabled)return;
  if(tab==='adventure'){showAdventure();return;}
  if(!$('panel-wrap').hidden&&tab===panelTab){
    if(panelDetail)back();
    return;
  }
  panelTab=tab;panelDetail=false;$('back').hidden=true;
  $('adventure').hidden=true;$('panel-wrap').hidden=false;
  markTab(tab);
  $('panel').contentWindow.postMessage({type:'tab',tab},location.origin);
  publish();
}
function showAdventure(){
  returnHome=false;
  if(partyOpen)partyControls(false);
  $('adventure').hidden=false;$('panel-wrap').hidden=true;
  $('adventure').scrollTop=0;
  markTab('adventure');resize();
  $('panel').contentWindow.postMessage({type:'panel-hide'},location.origin);
}
for(const tab of tabs)tabButton(tab).onclick=()=>openPanel(tab);
markTab('adventure');
$('recommend').onclick=()=>{
  returnHome=$('panel-wrap').hidden;
  if(returnHome){
    $('adventure').hidden=true;$('panel-wrap').hidden=false;$('back').hidden=true;
  }
  partyControls(true);
  $('panel').contentWindow.postMessage({type:'party-open'},location.origin);
};
function back(){
  if(partyOpen){$('panel').contentWindow.postMessage({type:'party-back'},location.origin);return true;}
  for(const id of ['reset-confirm','touch-guide','settings']){
    if($(id).open){$(id).close();return true;}
  }
  if($('panel-wrap').hidden)return false;
  if(panelDetail){
    panelDetail=false;$('back').hidden=true;
    $('panel').contentWindow.postMessage({type:'dex-back'},location.origin);
  }else showAdventure();
  return true;
}
window.mobileBack=()=>$('save-error').open||back();
function action(action,value){
  if(fatal||updatePaused)return;
  if(action==='panel'){openPanel(value);return;}
  if(action==='story-open'){showAdventure();return;}
  let ok=true;
  try{
    if(['dex-travel','dex-stop','travel','world-pass','travel-bank','travel-actions','fossil-choice'].includes(action))refreshNative();
    if(['select','slot','slot-lock','party-mode','evolve','daycare-start','daycare-withdraw','abandon','johto-stay','johto-unlock','device-claim','device-learner','travel','world-pass','travel-bank','travel-actions','fossil-choice','npc-review','story-travel','dex-travel','dex-stop'].includes(action))ok=game.requestAction(action,value);
    else if(action==='action-cancel')ok=game.cancelAction(value);
    else if(action==='capture-reserve')ok=game.reserveCapture(value,1);
    else if(action==='capture-cancel')ok=game.reserveCapture(value,0);
    else if(action==='challenge'){ok=game.challenge(value);if(ok)showAdventure();}
    else if(action==='scene-next'){if(!game.advanceScene(value))return;}
    else if(action==='challenge-cancel')ok=game.cancelChallenge();
    else if(action==='safari-return')ok=game.returnSafari();
    else if(action==='daycare-preview')game.daycareSelection=Array.isArray(value)?value.slice(0,2).map(Number):[];
    else return;
    notice=ok===false?(action==='travel-actions'?'지금 쓸 수 있는 이동 자원이 없어요.':'지금은 예약할 수 없어요. 동료와 도전 조건을 확인해 주세요.'):'';
    save();publish();
  }catch(e){native.reportError(String(e));notice='이 행동을 처리하지 못했어요. 다시 선택해 주세요.';publish();}
}
function frameReady(id){
  if(fatal)return;
  publish();
  if(id==='panel'){
    $('recommend').disabled=partyOpen;
    $('panel').contentWindow.postMessage({type:'tab',tab:panelTab},location.origin);
  }
}
window.addEventListener('message',e=>{
  if(e.origin!==location.origin)return;
  const id=['battle','panel'].find(id=>$(id).contentWindow===e.source);
  if(!id)return;
  if(e.data.type==='ready')frameReady(id);
  else if(e.data.type==='dex-view'&&id==='panel'){
    panelDetail=panelTab==='collection'&&!!e.data.detail;
    $('back').hidden=!panelDetail||returnHome;
  }else if(e.data.type==='action')action(e.data.action,e.data.value);
});
// A cached frame can post ready before the host finishes loading the game bundle.
window.addEventListener('load',()=>{
  if($('recommend').disabled&&!partyOpen)frameReady('panel');
  else if(!fatal)publish();
});
function renderActionWallet(){
  if(!game||!progression)return;
  const {stock,available,remaining}=game.actionWallet();
  $('move-stock').textContent=stock.toLocaleString('ko-KR')+'개';
  $('exchange-actions').disabled=available===0;
  $('exchange-cost').textContent=stock>0&&available===0?'이동에 사용 중':'이동 자원 1개 사용';
  const actions=remaining+progression.usageActions(nativeState.usageMillis,nativeState.usageBonusActions);
  $('remaining-actions').textContent='남은 행동 '+actions.toLocaleString('ko-KR')+'회';
}
function refreshNative(){
  nativeState=JSON.parse(native.status());
  progression?.observe(nativeState,Date.now());
  const tracking=!!nativeState.touchTracking,touchState=tracking?'켜짐':'꺼짐',guideStatus=$('touch-guide-status');
  $('touch-status').textContent=['터치 기록 · '+touchState,nativeState.monitorError,nativeState.backgroundError].filter(Boolean).join(' ');
  if(guideStatus.textContent!==touchState){guideStatus.textContent=touchState;guideStatus.dataset.enabled=String(tracking);}
  $('touch-home-open').hidden=tracking;
  $('touch-settings-open').textContent=tracking?'터치 기록 설정':'터치 기록 켜기';
  $('touch-enable-steps').hidden=tracking;
  $('touch-blocked-help').hidden=tracking;
  $('touch-today').textContent=(nativeState.todayTouches||0).toLocaleString('ko-KR')+'회';
  $('touch-month').textContent=(nativeState.monthlyTouches||0).toLocaleString('ko-KR')+'회';
  $('touch-total').textContent=(nativeState.touches||0).toLocaleString('ko-KR')+'회';
  $('usage-today').textContent=formatUsage(nativeState.usageTodayMillis);$('usage-month').textContent=formatUsage(nativeState.usageMonthlyMillis);$('usage-total').textContent=formatUsage(nativeState.usageMillis);
  renderActionWallet();
  $('update-status').textContent=nativeState.update;$('update-confirm').hidden=!nativeState.pendingInstall;$('install-permission').hidden=nativeState.canInstall;
  $('update-check').disabled=!!nativeState.updateChecking||!!nativeState.installing;$('version').textContent='Android v'+(nativeState.versionName||MobileConfig.name);
}
function openTouchGuide(){
  refreshNative();
  const guide=$('touch-guide');
  $('touch-blocked-help').open=false;
  guide.showModal();guide.scrollTop=0;
}
function resumeTouchGuide(){
  const page=touchSettingsPage,guide=$('touch-guide');touchSettingsPage=null;
  if(!page||!guide.open)return;
  if(nativeState.touchTracking||page==='app-info'){guide.scrollTop=0;return;}
  const help=$('touch-blocked-help');help.open=true;help.scrollIntoView({block:'nearest'});
}
window.mobileLifecycle=function(visible,reload=false){
  if(fatal)return;const now=Date.now();
  if(!visible){refreshNative();active=false;progression.pause(now);save();return;}
  if(reload){active=false;try{saved=load();game=new MobileCore.Adventure(saved.game||{},now);progression=new MobileProgression(game,saved.mobile);}catch(e){fatal=true;notice='저장을 읽지 못했어요. 기존 데이터는 보존돼요.';native.reportError(String(e));publish();return;}}
  if(progression.claimMovementFixReward(now)){notice='업데이트 보상으로 이동 자원 1개를 받았어요.';if(!save()){publish();return;}}
  refreshNative();resumeTouchGuide();if(applyReadyUpdate())return;
  updatePaused=false;active=true;progression.resume(now);
  // Resume the ordinary presentation clock. Never drain the wallet on open.
  if(progression.dirty&&!save())return;
  publish();
};
function applyReadyUpdate(){
  if(nativeState.installing||nativeState.pendingInstall){
    if(!updatePaused){active=false;updatePaused=true;progression.pause(Date.now());save();}
    return true;
  }
  if(!nativeState.updateReady||!nativeState.canInstall)return false;
  active=false;updatePaused=true;progression.pause(Date.now());
  if(save())native.installUpdate();return true;
}
setInterval(()=>{
  if(fatal||!native.foreground())return;
  try{refreshNative();if(applyReadyUpdate())return;if(updatePaused){updatePaused=false;window.mobileLifecycle(true);return;}if(!active)return;const changed=progression.live(Date.now(),nativeState);if(changed){save();publish();}else if(Date.now()-lastSave>15000)save();}catch(e){active=false;native.reportError(String(e));notice='모험을 잠시 멈췄어요. 앱을 다시 열어 주세요.';publish();}
},250);
$('back').onclick=back;$('settings-open').onclick=()=>{refreshNative();$('settings').showModal();};$('settings-close').onclick=()=>$('settings').close();
$('exchange-actions').onclick=()=>action('travel-actions');
$('touch-home-open').onclick=$('touch-settings-open').onclick=openTouchGuide;
$('touch-guide-close').onclick=()=>$('touch-guide').close();
$('accessibility-settings').onclick=()=>{touchSettingsPage='accessibility';native.openAccessibilitySettings();};
$('touch-app-info').onclick=()=>{touchSettingsPage='app-info';native.openTouchAppInfo();};
$('install-permission').onclick=()=>native.allowUpdates();$('update-check').onclick=()=>{native.checkUpdate();refreshNative();};$('update-confirm').onclick=()=>{if(save())native.confirmUpdate();};$('version').textContent='Android v'+MobileConfig.name;
function resize(){
  const wrap=$('battle-wrap'),width=wrap.clientWidth;
  // A hidden adventure has no layout. Never persist a zero-sized battle frame.
  if(!width||!wrap.clientHeight)return;
  const scale=width/380;
  $('battle').style.transform='scale('+scale+')';$('battle').style.height=Math.ceil(wrap.clientHeight/scale)+'px';
}
window.addEventListener('resize',resize);
if(window.ResizeObserver)new ResizeObserver(resize).observe($('battle-wrap'));
resize();
installStoryUI();
if(!fatal){ready=true;native.ready();}
