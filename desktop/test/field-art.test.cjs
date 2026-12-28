'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const policy=require('../scripts/asset-policy.cjs');
const assets=path.join(__dirname,'../assets');

// Both builds filter the shared artwork. Check the native pixel grids used by
// the card crops, the two map-pin frames and the controls before packaging.
for(const [sheet,tiles] of Object.entries({
  'story-panels.css':{'safari-wetlands':[704,72],'abandoned-manor':[704,72]},
  'world-map.css':{'event-pin':[32,22]},
  'widget.css':{'slot-open':[14,14],'slot-locked':[14,14]},
  'friendship.css':{friendship:[14,12]}
})){
  test(sheet+' uses packaged pixel artwork at the expected grid size',()=>{
    const css=fs.readFileSync(path.join(__dirname,'..',sheet),'utf8');
    for(const [name,size] of Object.entries(tiles)){
      const file=path.join(assets,'ui',name+'.png');
      assert.ok(css.includes('assets/ui/'+name+'.png'),name);
      assert.ok(policy.include(file,assets),name);
      const png=fs.readFileSync(file);
      assert.equal(png.toString('ascii',1,4),'PNG');
      assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],size,name);
    }
  });
}
