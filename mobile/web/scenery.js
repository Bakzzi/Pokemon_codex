'use strict';
// Align the clearing to the actors at every viewport height. Extra rows extend the sky.
const field=document.getElementById('field');
const repaint=()=>{
  const height=Math.round(field.clientHeight*field.width/field.clientWidth);
  if(!height||!Number.isFinite(height))return;
  field.height=height;
  scenery(field);
};
function scenery(canvas){
 const c=canvas.getContext('2d');c.imageSmoothingEnabled=false;
 let seed=481;const r=()=>((seed=(seed*16807)%2147483647)/2147483647);
 const box=(x,y,w,h,col)=>{c.fillStyle=col;c.fillRect(Math.round(x),Math.round(y),Math.ceil(w),Math.ceil(h))};
 const ellipse=(x,y,a,b,color)=>{for(let v=-b;v<=b;v++){let w=Math.round(Math.sqrt(1-v*v/(b*b))*a); box(x-w,y+v,2*w+1,1,color)}};
 const horizon=canvas.height-135; // Grass at row 100, 35 rows above the bottom.
 c.translate(0,horizon);
 const sky=c.createLinearGradient(0,-horizon,0,85);sky.addColorStop(0,'#142837');sky.addColorStop(.38,'#28495d');sky.addColorStop(.72,'#5b8b91');sky.addColorStop(1,'#98bc9c');box(0,-horizon,200,100+horizon,sky);
 for(let i=0;i<76;i++)box(r()*200,r()*(50+horizon)-horizon,1,1,'rgba(202,241,236,'+(0.16+r()*.65)+')');
 for(const [x,y] of [[73,25],[138,15],[21,36],[186,31],[98,10]]){box(x-1,y,3,1,'#b1ddd6');box(x,y-1,1,3,'#b1ddd6');box(x,y,1,1,'#fff4cb')}
 const moonY=Math.round(24-horizon*.65);
 const light=c.createRadialGradient(111,moonY,3,111,moonY,23);light.addColorStop(0,'#ddffd633');light.addColorStop(1,'#deffef00');box(85,moonY-24,55,52,light);
 ellipse(111,moonY,8,8,'#f5f0cb');ellipse(114,moonY-3,7,7,'#35596a');
 for(const [x,y] of [[5,41],[45,30],[98,42],[152,29],[195,50]]){
  for(let j=0;j<15;j++)box(x+r()*33-25,y+r()*5,r()*25,1,'#bedfde27');
 }
 const range=(pts,col,shine,snow)=>{
  for(let i=1;i<pts.length;i++){
   const [x0,y0]=pts[i-1],[x1,y1]=pts[i];
   for(let x=x0;x<x1;x++){
    const f=(x-x0)/(x1-x0),y=Math.round(y0+(y1-y0)*f+r()*1.8);
    box(x,y,1,101-y,col);
    if(y1<y0)box(x,y,1,1+r()*5+f*3,shine);
    if(snow&&y<54)box(x,y,1,(54-y)*.6+r()*4,y1<y0?'#b8cebf':'#7fa2a6');
   }
  }
 };
 range([[0,54],[12,48],[40,66],[54,58],[76,69],[105,44],[112,51],[117,49],[136,65],[155,56],[185,62],[200,56]],'#476d7b','#5a8190',true);
 range([[0,54],[18,60],[31,56],[71,74],[85,68],[103,79],[133,61],[153,70],[190,47],[200,50]],'#295162','#366476',false);
 const tree=(x,y,h,a,b)=>{box(x,y-h,1,h,a);for(let i=1;i<h-2;i++){let w=Math.floor(i*.21+(i%4)*.38);box(x-w,y-h+i,w*2+1,1,a);box(x-w,y-h+i,Math.ceil(w*.67),1,b)}};
 for(let x=-1;x<202;x+=2)tree(x,89,6+r()*10+Math.pow(Math.abs(x-100)/95,1.1)*18,'#1f424b','#2b5358');
 for(let x=-4;x<206;x+=4)tree(x,95,7+r()*10+Math.pow(Math.abs(x-100)/95,1.5)*29,'#143438','#20484a');
 box(0,91,200,48,'#112420');
 for(let x=0;x<200;x++){
  const y=89+Math.floor(2*Math.cos(x/14)+3*r());
  box(x,y,1,35,'#24463b');box(x,y,1,2,'#47654c');
 }
 for(let i=0;i<250;i++)box(r()*200,91+r()*28,1+r()*4,1,r()>.5?'#325642':'#1a392f');
 for(const x of [46,154]){
  ellipse(x,102,45,10,'#142f2d');ellipse(x,100,44,9,'#476749');ellipse(x,99,42,8,'#648955');ellipse(x,99,37,6,'#789755');
  for(let i=0;i<45;i++)box(x+r()*60-30,96+r()*7,1+r()*4,1,r()>.5?'#678853':'#9ab365');
  for(let i=0;i<16;i++){const xx=x+(r()>.5?1:-1)*(29+r()*11),yy=97+r()*5;box(xx,yy,1,2,'#abc96f');box(xx+1,yy-1,1,2,'#86a965')}
 }
 const fade=c.createLinearGradient(0,102,0,137);fade.addColorStop(0,'#13252200');fade.addColorStop(1,'#132522');box(0,102,200,37,fade);
}
new ResizeObserver(repaint).observe(field);
repaint();
const retry=document.getElementById('retry-progress');
window.buddy.onState(state=>{
  const progress=!state.notice&&state.activity?.match(/재도전 대기 \((\d+)\/(\d+)\)$/);
  retry.hidden=!progress;
  if(progress){retry.max=Number(progress[2]);retry.value=Number(progress[1]);}
});
