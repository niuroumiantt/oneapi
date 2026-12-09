import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../web/screen-pages.js',import.meta.url),'utf8');
function fixture({height=240,content=900,width=400,contentWidth=400,workspace=false,gateway=false,vip=false}={}){
 const frames=[],listeners={},controls=[],classes=new Set();let observer;
 const body={append(el){controls.push(el);},classList:{contains:()=>false}};
 const region={id:'content',isConnected:true,clientHeight:height,scrollHeight:content,clientWidth:width,scrollWidth:contentWidth,scrollTop:0,scrollLeft:0,style:{paddingBottom:''},parentElement:body,
  classList:{add(c){classes.add(c)},remove(c){classes.delete(c)}},getClientRects:()=>[{}],
  closest:selector=>{
   if(workspace&&/(^|,)\.personal-console(,|$)/.test(selector))return {};
   if(vip&&/(^|,)\.cv-dashboard-scroll(,|$)/.test(selector))return {};
   return null;
  },matches:()=>false,
  getBoundingClientRect:()=>({top:100,bottom:100+height,left:20,right:20+width,width,height}),addEventListener(){},removeEventListener(){},scrollTo({top,left}){this.scrollTop=top;this.scrollLeft=left;}};
 const document={body,readyState:'complete',documentElement:{classList:{contains:name=>(gateway&&name==='gateway-console')||(vip&&name==='cw-personal')}},querySelector:()=>null,querySelectorAll:s=>s==='main,aside,section,article,nav,pre,div,dialog'?[region]:[],addEventListener(){},
  createElement(){const nodes=new Map();return {style:{},setAttribute(){},addEventListener(type,fn){this[type]=fn},querySelector(s){if(!nodes.has(s))nodes.set(s,{});return nodes.get(s)},remove(){this.removed=true}};}};
 const context={window:{},document,location:{pathname:gateway?'/api/staff/gateway/console':'/'},innerHeight:720,innerWidth:1280,getComputedStyle:()=>({overflowY:'auto',overflowX:'auto',paddingBottom:'0'}),requestAnimationFrame:fn=>(frames.push(fn),frames.length),addEventListener:(key,fn)=>listeners[key]=fn,MutationObserver:class{constructor(fn){observer=fn}observe(){}}};
 vm.runInNewContext(source,context);
 const flush=()=>{while(frames.length)frames.shift()();};flush();
 return {region,controls,flush,listeners,context,changed:()=>observer([{type:'childList',target:{}}]),click(action){controls[0].click({target:{closest:()=>({dataset:{sp:action}})}})}};
}
test('paging overlaps boundaries and reaches the exact final edge without moving the frame',()=>{
 const f=fixture(),c=f.controls[0];assert.equal(c.querySelector('output').textContent,'1 / 5');assert.equal(c.style.top,'308px');
 const starts=[0];for(let i=0;i<4;i++){f.click('down');starts.push(f.region.scrollTop);}
 assert.deepEqual(starts,[0,164,328,492,660]);assert.equal(c.querySelector('[data-sp="down"]').disabled,true);
 assert.equal(c.querySelector('output').textContent,'5 / 5');assert.equal(c.style.top,'308px');
 f.click('up');assert.equal(f.region.scrollTop,496);
});
test('wide tables are accessible by field groups and reset on route changes',()=>{
 const f=fixture({content:240,contentWidth:1100});f.click('right');assert.equal(f.region.scrollLeft,352);f.click('right');assert.equal(f.region.scrollLeft,700);
 assert.equal(f.controls[0].querySelector('[data-sp="right"]').disabled,true);
 f.listeners.hashchange();f.flush();assert.equal(f.region.scrollLeft,0);assert.equal(f.region.scrollTop,0);
});
test('removed content releases controls and fitting content has no pager',()=>{
 const fitting=fixture({content:240});assert.equal(fitting.controls.length,0);
 const f=fixture();f.region.isConnected=false;f.changed();f.flush();assert.equal(f.controls[0].removed,true);
});

test('compact docs layout sets both columns and rows at the same breakpoint',()=>{
 const css=readFileSync(new URL('../../web/screen-pages.css',import.meta.url),'utf8');
 assert.match(css,/@media\(max-width:860px\)\{#docs-view \.doc-layout\{grid-template-columns:minmax\(0,1fr\);grid-template-rows:76px minmax\(0,1fr\)\}/);
});

test('personal workspace uses native scrolling without injected page controls',()=>{
 const f=fixture({workspace:true});
 assert.equal(f.controls.length,0);
 assert.equal(f.region.style.paddingBottom,'');
});

test('VIP promo tables use native scrolling without injected page controls',()=>{
 const f=fixture({vip:true});
 assert.equal(f.controls.length,0);
 assert.equal(f.region.style.paddingBottom,'');
});

test('gateway console uses native scrolling without injected page controls',()=>{
 const f=fixture({gateway:true});
 assert.equal(f.controls.length,0);
 assert.equal(f.region.style.paddingBottom,'');
});

test('recharge estimate switches the workspace to native scrolling until leaving recharge',()=>{
 const f=fixture();
 f.region.matches=selector=>selector==='.pc-stage:has(#pb-recharge-estimate)';
 f.changed();f.flush();
 assert.equal(f.controls[0].removed,true);
 assert.equal(f.region.style.paddingBottom,'');
 f.region.matches=()=>false;
 f.changed();f.flush();
 assert.equal(f.controls.length,2);
 assert.equal(f.controls[1].hidden,false);
});
