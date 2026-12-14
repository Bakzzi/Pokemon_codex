'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Store}=require('../store.cjs'),{Adventure}=require('../adventure.cjs'),{Game}=require('../game.cjs');
const {CodexReader}=require('../codex-reader.cjs'),{ClaudeReader}=require('../claude-reader.cjs');
const edge=Date.parse('2026-12-31T15:00:00Z'),now=edge-60000;
const workspace=()=>fs.mkdtempSync(path.join(os.tmpdir(),'buddy-progress-'));
const count=(n,at)=>({type:'event_msg',timestamp:new Date(at).toISOString(),payload:{type:'token_count',info:{total_token_usage:{output_tokens:n,total_tokens:2*n}}}});
function started(){
  const g=new Adventure(new Game({},now).data,now,{storyAuto:false,random:()=>.3});
  g.requestAction('story-travel',false,now);
  return g;
}
test('unsupported or incomplete PC game data cannot be normalized to a new starter or overwritten',()=>{
  const dir=workspace(),g=started();
  g.addPokemon(16,40,'fixture',now);g.data.champion=true;
  const saved={version:2,game:g.data,settings:{compact:true}};
  for(const change of [v=>delete v.game.version,v=>v.game.version=9,v=>v.game.rulesRevision=4,
    v=>v.version=1,v=>v.game.owned={},v=>delete v.game.owned[25].xp,v=>delete v.game.caught,
    v=>delete v.game.baselines,v=>v.game.slots=null,v=>delete v.game]){
    const value=structuredClone(saved);change(value);
    const s=new Store(dir),raw=JSON.stringify(value);
    fs.writeFileSync(s.file,raw);
    assert.throws(()=>s.load(),/복구/);assert.throws(()=>s.save(saved),/복구/);
    assert.equal(fs.readFileSync(s.file,'utf8'),raw);
  }
  const store=new Store(dir);
  store.save(saved);assert.deepEqual(new Store(dir).load(),JSON.parse(JSON.stringify(saved)));
});
test('a valid pre-rules v2 party is still upgraded without a new starter or reset',()=>{
  const dir=workspace(),g=started(),uid=g.addPokemon(16,15,'fixture',now);
  delete g.data.rulesRevision;delete g.data.season;
  const s=new Store(dir);s.save({version:2,game:g.data});
  const loaded=new Adventure(s.load().game,now);
  s.save({version:2,game:loaded.data});
  assert.equal(loaded.data.owned[uid].level,15);
  assert.equal(fs.readdirSync(dir).filter(f=>f.startsWith('progress.pre-rules3-')).length,1);
});
for(const Reader of [CodexReader,ClaudeReader]){
  const line=(n,at,id='first')=>JSON.stringify(Reader===CodexReader?count(n,at):{
    type:'assistant',timestamp:new Date(at).toISOString(),message:{id,usage:{input_tokens:n,output_tokens:n}}
  })+'\n';
  test(Reader.name+' records short sessions created between scans, excluding past records and mirrors',async()=>{
    const root=workspace(),g=started(),r=new Reader(root,g);
    fs.writeFileSync(path.join(root,'rollout-old.jsonl'),line(900,now-1000,'old'));
    await r.poll(now);assert.equal(g.data.outputTokens,0);
    const file=path.join(root,'rollout-new.jsonl');
    fs.writeFileSync(file,line(250,now+500)+line(1250,now+1000));
    const past=path.join(root,'rollout-past.jsonl');
    fs.writeFileSync(past,line(8000,now-20000,'past'));
    await r.poll(now+6000);assert.equal(g.data.workTokens,1250);
    fs.appendFileSync(file,line(1500,now+6010));await r.poll(now+6200);
    assert.equal(g.data.workTokens,1500);
    const mirror=path.join(root,'2026');fs.mkdirSync(mirror);
    fs.copyFileSync(file,path.join(mirror,path.basename(file)));
    await r.poll(now+12000);assert.equal(g.data.workTokens,1500);
    const resumed=new Adventure(g.data,now+12001);
    const reader=new Reader(root,resumed);await reader.poll(now+12002);
    fs.appendFileSync(file,line(1750,now+13000));await reader.poll(now+14000);
    assert.equal(resumed.data.workTokens,1750);
  });
  test(Reader.name+' follows a new root and a partial first record without doubling use',async()=>{
    const root=path.join(workspace(),'2026'),g=started(),r=new Reader(root,g);
    await r.poll(now);fs.mkdirSync(root);
    const file=path.join(root,'rollout-new.jsonl'),row=line(650,now+500);
    fs.writeFileSync(file,row.slice(0,-6));await r.poll(now+6000);assert.equal(g.data.workTokens,0);
    fs.appendFileSync(file,row.slice(-6));await r.poll(now+6300);await r.poll(now+6600);
    assert.equal(g.data.workTokens,650);
  });
}
test('first new-month work survives a delayed reset, while prior balance and old events do not',()=>{
  const g=started();g.data.workTokens=5000;
  g.observe('a',count(1000,now),{now,baseline:true});
  g.observe('a',count(1250,edge-1000),{now:edge+10});
  g.observe('a',count(2250,edge+5),{now:edge+10});
  assert.equal(g.data.workTokens,6250);
  const reloaded=new Adventure(g.data,edge+20);
  assert.equal(reloaded.data.workTokens,1000);
  assert.ok(g.tick(edge+20));
  assert.equal(g.data.season.key,'2027-01');assert.equal(g.data.workTokens,1000);
  g.observe('a',count(2250,edge+5),{now:edge+30});
  g.observe('b',count(1000,edge-10),{now:edge+30,newSession:true});
  assert.equal(g.data.workTokens,1000);
  g.observe('a',count(2500,edge+40),{now:edge+40});
  assert.equal(g.data.workTokens,1250);assert.equal(g.data.newMonthWork,undefined);
});
test('an attack paid after midnight cannot be reused after the pending battle',()=>{
  const g=started();g.newWild(now);
  g.observe('a',count(1000,now),{now,baseline:true});
  g.observe('a',count(1750,edge+100),{now:edge+100});
  assert.ok(g.tick(edge+100));assert.equal(g.data.workTokens,500);
  g.observe('a',count(2000,edge+200),{now:edge+200});
  const reloaded=new Adventure(g.data,edge+60000);
  assert.equal(reloaded.data.workTokens,750);
});
