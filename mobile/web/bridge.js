'use strict';
// Only same-origin bundled frames participate. The Android bridge lives in the host.
let initialStateRequested=false,requestId=0;
function requestInitialState(){if(initialStateRequested)return;initialStateRequested=true;parent.postMessage({type:'ready'},location.origin);}
document.addEventListener('DOMContentLoaded',requestInitialState,{once:true});
window.buddy={
  insights(kind,uid){
    const id=++requestId;
    return new Promise((resolve,reject)=>{
      const done=()=>{clearTimeout(timer);window.removeEventListener('message',reply);};
      function reply(e){
        if(e.origin!==location.origin||e.source!==parent||e.data?.type!=='insights-result'||e.data.id!==id)return;
        done();if(e.data.error)reject(Error('Unavailable'));else resolve(e.data.value);
      }
      const timer=setTimeout(()=>{done();reject(Error('No response'));},8000);
      window.addEventListener('message',reply);
      parent.postMessage({type:'insights',id,kind,uid},location.origin);
    });
  },
  previewFlight(button,target,label){
    const request=Symbol();
    button.flightRequest=request;
    this.insights('flight',target).then(plan=>{
      if(!plan||button.flightRequest!==request||!button.isConnected)return;
      const leg=plan.cost>1?' '+plan.name+' 경유':label.endsWith(' · '+plan.name)?'':' '+plan.name;
      const remaining=plan.cost-plan.spend;
      button.textContent=label+' · 공중날기'+leg+' · 자원 '+plan.spend+'개'+(remaining?' + 도보 '+remaining+'칸':'');
    }).catch(()=>{ /* The route is rechecked at departure. */ });
  },
  partyView(open){parent.postMessage({type:'party-view',open},location.origin);},
  onHide(fn){window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===parent&&e.data.type==='panel-hide')fn();});},
  onPartyOpen(fn){window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===parent&&e.data.type==='party-open')fn();});},
  onPartyBack(fn){window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===parent&&e.data.type==='party-back')fn();});},
  onState(fn){window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===parent&&e.data.type==='state')fn(e.data.state);});if(document.readyState!=='loading')requestInitialState();},
  onTab(fn){window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===parent&&e.data.type==='tab')fn(e.data.tab);});},
  onDexBack(fn){window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===parent&&e.data.type==='dex-back')fn();});},
  dexView(detail){parent.postMessage({type:'dex-view',detail},location.origin);},
  onKeyFile(){},
  action(action,value){parent.postMessage({type:'action',action,value},location.origin);}
};
