'use strict';
// Shared panel. Ask the host for counters or an estimate only while the view is open.
globalThis.Insights=(()=>{
  const byId=id=>document.getElementById(id);
  function el(tag,cls,text){
    const e=document.createElement(tag);
    if(cls)e.className=cls;
    if(text!==undefined)e.textContent=text;
    return e;
  }
  const pad=n=>String(n).padStart(2,'0');
  const fmt=(n,unit='')=>Number.isFinite(n)?n.toLocaleString('ko-KR')+unit:'—';
  function time(ms){
    if(!Number.isFinite(ms))return '—';
    if(ms>0&&ms<60000)return '1분 미만';
    const m=Math.floor(ms/60000);
    return (m>=60?Math.floor(m/60)+'시간 ':'')+m%60+'분';
  }
  function button(text,action,label){
    const b=el('button','',text);b.type='button';b.onclick=action;
    if(label)b.setAttribute('aria-label',label);
    return b;
  }
  function stat(label,value,sub){
    const s=el('div','usage-stat');s.append(el('span','',label),el('strong','',value));
    if(sub)s.append(el('small','',sub));
    return s;
  }
  function monthStats(data,month,key,format){
    const values=Object.keys(data.days).filter(d=>d.startsWith(month+'-')&&d<=data.today)
      .map(d=>data.days[d][key]).filter(Number.isFinite);
    const sum=values.reduce((a,b)=>a+b,0);
    // Old clients kept a month total without its daily breakdown.
    const aggregate=month===data.today.slice(0,7)?data.month?.[key]:undefined;
    const total=Number.isFinite(aggregate)?Math.max(aggregate,sum):values.length?sum:null;
    return [format(total),values.length?'기록일 평균 '+format(Math.round(sum/values.length)):null];
  }
  let selected,history,active=false,hidden=false,timer,serial=0,last='',readState;
  function draw(){
    const box=byId('journal-usage'),mobile=history.platform==='mobile';
    const month=selected.slice(0,7),[year,num]=month.split('-').map(Number);
    const start=new Date(Date.UTC(year,num-1,1)).getUTCDay(),length=new Date(Date.UTC(year,num,0)).getUTCDate();
    const current=history.today.slice(0,7);
    const first=Object.keys(history.days).filter(k=>/^\d{4}-\d\d-\d\d$/.test(k)&&k<=history.today).sort()[0]||history.today;
    const main=mobile?'usageMillis':'total',second=mobile?'touches':'output';
    const primary=mobile?'폰 사용 시간':'전체 토큰',secondary=mobile?'터치 횟수':'출력 토큰';
    const format=mobile?time:n=>fmt(n),count=n=>fmt(n,mobile?'회':'');
    const calendar=el('div','usage-calendar'),head=el('div','usage-head');
    function shift(delta){
      const ym=new Date(Date.UTC(year,num-1+delta,1)).toISOString().slice(0,7);
      const dates=Object.keys(history.days).filter(d=>d.startsWith(ym+'-')).sort();
      selected=ym===current?history.today:(dates.at(-1)||ym+'-01');draw();
    }
    const prev=button('‹',()=>shift(-1),'이전 달'),next=button('›',()=>shift(1),'다음 달');
    prev.disabled=month<=first.slice(0,7);next.disabled=month>=current;
    head.append(prev,el('strong','',year+'년 '+num+'월'),next);
    const monthly=el('div','usage-stats');
    monthly.append(stat(primary,...monthStats(history,month,main,format)),stat(secondary,...monthStats(history,month,second,count)));
    const grid=el('div','usage-grid'),detail=el('section','usage-day');
    detail.setAttribute('aria-live','polite');
    for(const d of '일월화수목금토')grid.append(el('span','weekday',d));
    for(let i=0;i<start;i++)grid.append(el('span'));
    const peak=Math.max(1,...Object.entries(history.days).filter(([d])=>d.startsWith(month+'-')).map(([,r])=>r[main]||0));
    const show=()=>{
      for(const b of grid.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.date===selected));
      const r=history.days[selected],title=el('h3','',num+'월 '+Number(selected.slice(-2))+'일');
      if(selected===history.today)title.append(el('span','today-tag','오늘'));
      detail.replaceChildren(title);
      if(!r){detail.append(el('p','muted','기록이 없는 날이에요.'));return;}
      const stats=el('div','usage-stats');
      stats.append(stat(primary,format(r[main])),stat(secondary,count(r[second])));
      if(mobile)stats.append(stat('획득 행동',fmt(r.actions,'회'),r.bonusActions?'연속 사용 '+fmt(r.bonusActions,'회 포함'):null),stat('획득 이동',fmt(r.movement,'회')));
      detail.append(stats);
    };
    for(let i=1;i<=length;i++){
      const key=month+'-'+pad(i),r=history.days[key],amount=r?.[main];
      const b=button(i,()=>{
        selected=key;show();
        detail.scrollIntoView({block:'nearest'});
      },num+'월 '+i+'일'+(key>history.today?'':r?', '+format(amount)+', '+count(r[second]):', 기록 없음'));
      b.dataset.date=key;b.disabled=key>history.today;
      if(r)b.dataset.heat=amount>0?String(Math.ceil(4*amount/peak)):'0';
      if(key===history.today)b.setAttribute('aria-current','date');
      grid.append(b);
    }
    const legend=el('div','usage-scale');legend.append(el('span','',primary+' 적음'));
    for(let i=0;i<5;i++){const mark=el('i');mark.dataset.heat=i;legend.append(mark);}
    legend.append(el('span','','많음'));
    const today=button('오늘',()=>{selected=history.today;draw();},'오늘로 이동');today.className='usage-today';
    legend.append(today);
    calendar.append(head,monthly,grid,legend);show();
    const focus=document.activeElement?.dataset.date;
    box.replaceChildren(calendar,detail);
    if(focus)grid.querySelector('[data-date="'+focus+'"]')?.focus({preventScroll:true});
  }
  function stop(){active=false;serial++;clearInterval(timer);}
  function showCalendar(){
    if(active||hidden)return;
    active=true;const token=++serial,box=byId('journal-usage');
    if(!history)box.textContent='기록을 불러오는 중…';
    async function update(){
      if(document.hidden)return;
      try{
        const data=await window.buddy.insights('usage');
        if(serial!==token)return;
        const key=JSON.stringify(data);
        if(key===last)return;
        if(!selected||selected===history?.today||selected>data.today)selected=data.today;
        history=data;draw();last=key;
      }catch{if(serial===token&&!history)box.textContent='기록을 불러오지 못했어요.';}
    }
    update();timer=setInterval(update,15000);
  }
  function memberCard(slot,m,compact){
    const c=el('div',compact?'party-short':'party-member');
    if(!m){c.append(el('span','muted',slot.locked?'잠긴 칸':'빈칸'));return c;}
    const icon=el('img');icon.src='assets/'+m.id+'.gif';icon.alt='';
    const words=el('div'),name=el('b','',m.name);
    if(slot.lead){c.classList.add('is-lead');c.title=compact?'현재 출전':'추천 선두';}
    if(slot.locked)name.append(el('small','slot-tag','잠금'));
    words.append(name,el('span','party-level','Lv.'+m.level));
    if(!compact){
      if(slot.lead)words.append(el('span','slot-tag','선두'));
      words.append(el('p','',slot.reason));
    }
    c.append(icon,words);return c;
  }
  let partyKey,partyRequest=0;
  function open(){
    const dialog=byId('party-view');
    const state=readState();if(!state||dialog.open)return;
    byId('party-body').textContent='상대와 기술을 확인하는 중…';
    dialog.showModal();dialog.scrollTop=0;window.buddy.partyView?.(true);
    partyKey=null;refreshParty();
  }
  async function refreshParty(){
    const dialog=byId('party-view');
    if(!dialog?.open)return;
    const state=readState(),body=byId('party-body');
    const mode=state.partyMode||'dex';
    const key=JSON.stringify([mode,state.modeWait,state.lineup,state.slots.map(s=>[s.uid,s.locked,s.selected,s.level]),
      state.location?.id,state.badges,state.battles,state.roster.length,state.generation]);
    if(key===partyKey)return;
    partyKey=key;
    const request=++partyRequest;
    for(const button of dialog.querySelectorAll('[data-party-mode]')){
      button.setAttribute('aria-pressed',String(button.dataset.partyMode===mode));
    }
    byId('party-mode-note').textContent=state.modeWait||(mode==='clear'?
      '다음 공략에 맞는 동료를 편성하고 키워요.':'아직 도감에 없는 모습으로 진화할 동료를 키워요.');
    try{
      const data=await window.buddy.insights('party');
      if(!dialog.open||request!==partyRequest)return;
      const roster=new Map(state.roster.map(p=>[p.uid,p]));
      const current=data?.current||state.slots,team=el('div','party-current');
      for(const slot of current)team.append(memberCard(slot,roster.get(slot.uid),true));
      body.replaceChildren(el('h3','','현재 파티'),team);
      if(!data){body.append(el('p','party-empty','다음 도전이 정해지면 추천 파티가 표시돼요.'));return;}
      const label={story:'다음 공략',trainer:'공략 중',pending:'도전 예약',retry:'재도전'}[data.kind];
      const target=el('div','party-target');
      target.append(el('small','',label),el('strong','',data.target),el('p','',data.scope),el('p','',data.summary));
      if(data.status)target.append(el('p','assist-status',data.status));
      body.prepend(target);
      const proposed=el('div','party-proposed');
      for(const slot of data.recommended)proposed.append(memberCard(slot,roster.get(slot.uid),false));
      body.append(el('h3','','추천 파티'),proposed);
    }catch{if(request===partyRequest)body.textContent='파티를 확인하지 못했어요. 다시 열어 주세요.';}
  }
  function init(getState){
    readState=getState;
    const dialog=byId('party-view');
    byId('party-open').onclick=open;
    for(const button of dialog.querySelectorAll('[data-party-mode]')){
      button.onclick=()=>window.buddy.action('party-mode',button.dataset.partyMode);
    }
    window.buddy.onPartyOpen?.(()=>{
      if(!readState()){window.buddy.partyView(false);return;}
      open();
    });
    byId('party-close').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>window.buddy.partyView?.(false));
    dialog.addEventListener('click',e=>{
      if(e.target!==dialog)return;
      const r=dialog.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
    });
    window.buddy.onPartyBack?.(()=>dialog.close());
    window.buddy.onHide?.(()=>{hidden=true;stop();if(dialog.open)dialog.close();});
    window.buddy.onTab(()=>{hidden=false;});
  }
  return {init,stop,showCalendar,refreshParty};
})();
