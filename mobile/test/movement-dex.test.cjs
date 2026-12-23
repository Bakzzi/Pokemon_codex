'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {Adventure}=require('../adventure.cjs'),travel=require('../../shared/step-travel.cjs');
const now=Date.parse('2026-11-30T18:00:00+09:00'),next=Date.parse('2026-12-01T00:00:00+09:00');
test('permanent dex tiers only change the value of new touches, never the saved distance',()=>{
 const g=new Adventure({},now);
 const d=g.data;
 d.mapTravel={cellCost:6000,touchesObserved:3000,bank:7500,credit:3000};
 d.kantoWorld.journey={mode:'steps',segments:[{}],index:0};
 for(const [n,price] of [[1,1000],[49,1000],[50,750],[99,750],[100,600],[150,600],[151,500],[250,500],[251,400]]){
  d.caught=Object.fromEntries(Array.from({length:n},(_,i)=>[i+1,now]));
  const account=d.mapTravel,before=account.credit;
  const ui=travel.snapshot(g,d.kantoWorld);
  assert.equal(ui.touchProgress.required,price);assert.equal(ui.movement.required,price);
  assert.equal(ui.movement.count,1);assert.equal(ui.movement.remainder,Math.floor(price/4));
  assert.equal(travel.observe(g,account.touchesObserved),false);
  assert.ok(travel.observe(g,account.touchesObserved+price));
  assert.equal(d.mapTravel.credit,before+6000);assert.equal(d.mapTravel.bank,7500);
 }
 const total=d.mapTravel.credit+d.mapTravel.bank;
 const saved=structuredClone(d);saved.kantoWorld.journey=null;
 const loaded=new Adventure(saved,next);assert.equal(loaded.data.mapTravel.bank,total);
 assert.equal(loaded.data.mapTravel.credit,0);assert.equal(travel.touchPrice(loaded),400);
 assert.equal(loaded.experienceBoost().percent,251);
 assert.equal(loaded.data.johtoUnlocked,false);assert.deepEqual(loaded.data.badges,[]);
});
test('overflow uses the current dex price without rounding banked distance or changing desktop saves',()=>{
 const PC=require('../../desktop/adventure.cjs').Adventure;
 const saved=new Adventure({},now).data;
 saved.mapTravel={cellCost:6000,touchesObserved:0,bank:21*6000+1,credit:0,bonusActions:3};
 const pc=new PC(structuredClone(saved),now);
 assert.deepEqual(pc.data.mapTravel,saved.mapTravel);
 const g=new Adventure(saved,now);
 for(const [n,price] of [[50,750],[100,600],[151,500],[251,400]]){
  g.data.caught=Object.fromEntries(Array.from({length:n},(_,i)=>[i+1,now]));
  const {touchesObserved,bonusActions}=g.data.mapTravel;
  g.recordTravelTouches(touchesObserved+price-1);assert.equal(g.actionWallet().remaining,bonusActions);
  g.recordTravelTouches(touchesObserved+price);assert.equal(g.actionWallet().remaining,bonusActions+10);
  assert.equal(g.data.mapTravel.bank,120001);
 }
});
