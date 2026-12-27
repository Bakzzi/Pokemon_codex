'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
test('an ordinary scene cannot take over the calendar, and each decision is surfaced once',()=>{
  const panel={hidden:false},battle={style:{}};
  let exits=0;
  const ctx=vm.createContext({StoryPresentation:{create:()=>({render(){}})},
    $:id=>id==='panel-wrap'?panel:battle,showAdventure(){panel.hidden=true;exits++;}});
  vm.runInContext(fs.readFileSync(require.resolve('../web/story-ui.js'),'utf8'),ctx);
  ctx.renderScene({scene:{id:'intro',automatic:true}});
  assert.equal(exits,0);
  const choice={scene:{id:'fork',awaitChoice:true}};
  ctx.renderScene(choice);
  assert.equal(exits,1);
  panel.hidden=false;
  ctx.renderScene(choice);
  assert.equal(panel.hidden,false);
  ctx.renderScene({scene:null});
  assert.equal(battle.style.visibility,'');
  ctx.renderScene(choice);
  assert.equal(exits,2);
});
