'use strict';
const fs=require('node:fs');
const path=require('node:path');
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const count=n=>Number.isSafeInteger(n)&&n>=0;
function validate(value){
  const g=value?.game;
  if(!record(g)||![1,2].includes(value.version))throw Error('Invalid progress envelope');
  // Genuine v1 saves may not have an inner version. Never route a v2 party
  // through the v1 migration, which constructs a completely new roster.
  if(value.version===1){
    if(g.version!==undefined&&g.version!==1||!count(g.outputTokens)||g.owned!==undefined)throw Error('Invalid v1 progress');
    return;
  }
  if(g.version!==2||g.rulesRevision!==undefined&&(!count(g.rulesRevision)||g.rulesRevision>3))throw Error('Unsupported game version');
  if(![g.owned,g.seen,g.caught,g.inventory,g.baselines].every(record)||
      ![g.slots,g.badges].every(Array.isArray)||!count(g.activeId)||!Object.hasOwn(g.owned,g.activeId)||
      ![g.outputTokens,g.totalTokens,g.workTokens].every(count)||typeof g.champion!=='boolean')throw Error('Invalid game state');
  for(const p of Object.values(g.owned)){
    if(!record(p)||!Number.isInteger(p.id)||p.id<1||!Number.isInteger(p.level)||p.level<1||p.level>100||
       !count(p.xp)||!Array.isArray(p.moves))throw Error('Invalid roster');
  }
}
class Store {
  constructor(dir){this.dir=dir;this.file=path.join(dir,'progress.json');this.last='';this.loadedVersion=null;}
  load(){
    try{
      const value=JSON.parse(fs.readFileSync(this.file,'utf8'));
      validate(value);this.readFailed=false;
      this.loadedVersion=value.version;this.loadedRules=value.game?.rulesRevision||0;this.loadedSeason=value.game?.season?.key||null;return value;
    }catch(error){
      if(error.code!=='ENOENT'){
        this.readFailed=true;
        try{fs.copyFileSync(this.file,this.file+'.damaged-'+Date.now());}catch{}
        throw new Error('진행 기록을 읽을 수 없습니다. 원본을 보존했으니 복구 후 다시 실행해 주세요.',{cause:error});
      }
      return {};
    }
  }
  save(data){
    if(this.readFailed)throw Error('기존 진행 기록을 복구한 뒤 다시 열어 주세요.');
    const text=JSON.stringify(data,null,2)+'\n';if(text===this.last)return;
    validate(data);
    fs.mkdirSync(this.dir,{recursive:true});
    const season=data.game?.season?.key;
    if(this.loadedSeason&&season&&this.loadedSeason!==season){
      fs.copyFileSync(this.file,path.join(this.dir,'progress.before-season-'+Date.now()+'.json'));
    }
    if(this.loadedVersion===1&&data.version===2){
      fs.copyFileSync(this.file,path.join(this.dir,'progress.pre-v2-'+Date.now()+'.json'));
      this.loadedVersion=2;
    }
    if(this.loadedVersion===2&&this.loadedRules<3&&data.game?.rulesRevision===3){
      fs.copyFileSync(this.file,path.join(this.dir,'progress.pre-rules3-'+Date.now()+'.json'));
      this.loadedRules=3;
    }
    const tmp=this.file+'.tmp';fs.writeFileSync(tmp,text);fs.renameSync(tmp,this.file);this.last=text;this.loadedSeason=season||null;
  }
}
module.exports={Store};
