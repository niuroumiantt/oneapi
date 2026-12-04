import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {employeeInferenceRoutes,employeeRoutes,employeeRequest,holdYuan,officialFromLog} from '../src/employee-credit.mjs';
import {createGate,createSeatGate} from '../src/gateway-limits.mjs';
import {findOfficialModel} from '../src/official-models.mjs';
import {vault} from '../src/core.mjs';

const secret='gateway-lifecycle-test-only-secret-123456789';
const body={model:'glm-5.3',messages:[{role:'user',content:'hello'}],max_tokens:100};
const usage={input:100,cached:20,output:10};
const reply=()=>new Response(JSON.stringify({choices:[],usage:{prompt_tokens:100,prompt_tokens_details:{cached_tokens:20},completion_tokens:10}}),{headers:{'x-request-id':'upstream-fixture'}});

class ClientResponse extends EventEmitter {
 constructor(){super();this.destroyed=false;this.writableEnded=false;this.headersSent=false;this.chunks=[];this.headers={};}
 set(name,value){if(typeof name==='object')Object.assign(this.headers,name);else this.headers[name]=value;return this;}
 status(code){this.statusCode=code;return this;}
 flushHeaders(){this.headersSent=true;}
 write(chunk){this.chunks.push(String(chunk));return this.onWrite?.(chunk)??true;}
 end(){this.writableEnded=true;this.emit('close');}
 json(value){this.data=value;this.end();return this;}
 disconnect(){this.destroyed=true;this.emit('close');}
 destroy(){this.disconnect();}
}

function fixture(t,options={}){
 const old=process.env.SUPPLIER_LAB_SECRET;
 process.env.SUPPLIER_LAB_SECRET=secret;
 t.after(()=>{if(old===undefined)delete process.env.SUPPLIER_LAB_SECRET;else process.env.SUPPLIER_LAB_SECRET=old;});
 const model={...findOfficialModel('glm-5.3'),rates:{...findOfficialModel('glm-5.3').rates},creditMultiplier:options.multiplier??0.5};
 const route={model,baseUrl:'https://upstream.invalid/v1',credentialId:'credential-fixture',ciphertext:vault(secret).seal({key:'never-sent-to-network'})};
 const res=new ClientResponse(),queries=[],state={fetches:0,reservations:[],answers:[]};
 const pool={async query(sql,args){
  queries.push({sql,args});
  const supplied=await options.query?.(sql,args);
  if(supplied)return supplied;
  if(sql.includes('INSERT INTO request_limits'))return {rows:[{count:1}]};
  if(sql.includes('count(*)::int AS n FROM model_catalog'))return {rows:[{n:0}]};
  return {rows:[]};
 }};
 const backend={table:'customer_calls',matches:()=>true,
  authenticate:async()=>{await options.authenticate?.(res);return {key_id:'key',owner_id:'person',organization_id:'org'};},
  routes:async()=>[route],
  reserve:async input=>{state.reservations.push(input);await options.reserve?.(res,input);return 'call-fixture';},
  answered:async(call,requestId,counts)=>{state.answers.push({call,requestId,usage:counts});await options.answered?.(res);}
 };
 const gate=createGate(),seat=createSeatGate();
 let handler;
 const app={use(){},get(){},post(_path,...handlers){handler=handlers.at(-1);}};
 const cfg={employeeCredit:{timeouts:{total:1000,idle:1000,...options.timeouts}}};
 employeeInferenceRoutes(app,pool,cfg,async(url,init)=>{state.fetches++;state.signal=init.signal;return options.fetch?options.fetch(url,init,route,res):reply();},gate,seat,backend);
 const req={body:{...body,...options.body},get:()=>'',requestId:'test-request'};
 return {run:()=>handler(req,res),res,route,state,queries,gate,seat,pool};
}

test('runtime route pricing is fixed for reservation, immediate usage and later log settlement',async t=>{
 for(const multiplier of [0.5,0.75,1,2])await t.test(String(multiplier),async t=>{
  const f=fixture(t,{multiplier,fetch:async(_url,_init,route)=>{route.model.creditMultiplier=9;route.model.rates.input='999';return reply();}});
  await f.run();
  const reserved=f.state.reservations[0],answered=f.state.answers[0];
  const snapshot={...reserved.model.rates,multiplier:reserved.model.multiplier,credit_multiplier:reserved.model.creditMultiplier};
  assert.equal(snapshot.multiplier,multiplier);
  assert.equal(snapshot.credit_multiplier,multiplier);
  assert.equal(snapshot.input,'8');
  assert.ok(Object.isFrozen(reserved.model));
  assert.ok(Object.isFrozen(reserved.model.rates));
  assert.equal(reserved.hold,holdYuan(snapshot,employeeRequest(body),multiplier));
  const immediate=holdYuan(answered.call.rates,answered.usage,answered.call.multiplier);
  assert.equal(immediate,holdYuan(snapshot,usage,multiplier));
  assert.equal(officialFromLog(snapshot,{input_tokens:100,cached_input_tokens:20,output_tokens:10}),immediate);
  assert.equal(f.state.signal.aborted,true);
  assert.equal(f.gate.snapshot().active,0);
  assert.equal(f.res.listenerCount('close'),0);
 });
});

test('upstream failover cannot change the frozen billing model',async t=>{
 const f=fixture(t,{fetch:async(_url,_init,route)=>{
  route.model.creditMultiplier=3;
  return f.state.fetches===1?new Response('unavailable',{status:503}):reply();
 }});
 f.route.fallbacks=[{...f.route,credentialId:'fallback-fixture',model:{...f.route.model,creditMultiplier:8}}];
 await f.run();
 assert.equal(f.state.fetches,2);
 assert.equal(f.state.reservations[0].model.multiplier,0.5);
 assert.equal(f.state.answers[0].call.multiplier,0.5);
 assert.equal(f.gate.snapshot().active,0);
});

test('catalog errors reject routing instead of silently charging a default multiplier',async()=>{
 const error=Error('catalog unavailable');
 await assert.rejects(employeeRoutes({query:async()=>{throw error;}},{}),e=>e===error);
});

test('disconnect during authentication never reserves or sends upstream',async t=>{
 const f=fixture(t,{authenticate:async res=>res.disconnect()});
 await f.run();
 assert.equal(f.state.fetches,0);assert.equal(f.state.reservations.length,0);
 assert.deepEqual(f.gate.snapshot(),{active:0,tpm:0,organizations:[]});
});

test('disconnect during reservation releases the new hold without sending upstream',async t=>{
 const f=fixture(t,{reserve:async res=>res.disconnect()});
 await f.run();
 assert.equal(f.state.fetches,0);assert.equal(f.state.answers.length,0);
 assert.ok(f.queries.some(q=>q.sql.includes("SET status='failed'")&&q.args[1]==='CLIENT_CLOSED'));
 assert.deepEqual(f.gate.snapshot(),{active:0,tpm:0,organizations:[]});
 assert.deepEqual(f.seat.snapshot().people,[]);
 assert.equal(f.res.listenerCount('close'),0);
});

test('reservation errors release both admission counters',async t=>{
 const f=fixture(t,{reserve:async()=>{throw Error('reservation failed');}});
 await assert.rejects(f.run(),/reservation failed/);
 assert.deepEqual(f.gate.snapshot(),{active:0,tpm:0,organizations:[]});
 assert.deepEqual(f.seat.snapshot().people,[]);
 assert.equal(f.res.listenerCount('close'),0);
});

for(const kind of ['idle','total'])test(`${kind} timeout interrupts downstream backpressure and keeps usage reconciliation`,{timeout:2000},async t=>{
 let cancelled=false;
 const f=fixture(t,{body:{stream:true},timeouts:{[kind]:30},fetch:async()=>new Response(new ReadableStream({
  start(controller){controller.enqueue(new TextEncoder().encode('data: {"choices":[]}\n\n'));},
  cancel(){cancelled=true;}
 }),{headers:{'x-request-id':'upstream-backpressure'}})});
 f.res.onWrite=()=>false;
 await f.run();
 assert.equal(cancelled,true);assert.equal(f.res.writableEnded,true);
 assert.equal(f.state.answers[0].requestId,'upstream-backpressure');
 assert.equal(f.state.answers[0].usage,null);
 assert.match(f.res.chunks.join(''),/upstream_timeout/);
 assert.ok(f.queries.some(q=>q.args?.[1]===(kind==='idle'?'UPSTREAM_IDLE_TIMEOUT':'UPSTREAM_TIMEOUT')));
 assert.equal(f.gate.snapshot().active,0);
 assert.equal(f.res.listenerCount('drain'),0);assert.equal(f.res.listenerCount('close'),0);
});

test('timed-out output that still cannot drain closes the socket instead of queuing an endless end',async t=>{
 const f=fixture(t,{body:{stream:true},timeouts:{total:30},fetch:async()=>new Response('data: {"choices":[]}\n\n')});
 f.res.writableNeedDrain=true;f.res.onWrite=()=>false;
 await f.run();
 assert.equal(f.res.destroyed,true);assert.equal(f.gate.snapshot().active,0);
 assert.equal(f.res.listenerCount('drain'),0);assert.equal(f.res.listenerCount('close'),0);
});

test('client disconnect while backpressured cancels reader and removes drain listeners',async t=>{
 let cancelled=false;
 const f=fixture(t,{body:{stream:true},fetch:async()=>new Response(new ReadableStream({
  start(controller){controller.enqueue(new TextEncoder().encode('data: {"choices":[]}\n\n'));},cancel(){cancelled=true;}
 }))});
 f.res.onWrite=()=>{queueMicrotask(()=>f.res.disconnect());return false;};
 await f.run();
 assert.equal(cancelled,true);assert.equal(f.state.answers.length,1);
 assert.ok(f.queries.some(q=>q.args?.[1]==='CLIENT_CLOSED'));
 assert.equal(f.gate.snapshot().active,0);assert.equal(f.res.listenerCount('drain'),0);
});

test('repeated backpressure does not accumulate close or drain listeners',async t=>{
 const f=fixture(t,{body:{stream:true},fetch:async()=>new Response(new ReadableStream({
  start(controller){for(let i=0;i<30;i++)controller.enqueue(new TextEncoder().encode('data: {"choices":[]}\n\n'));controller.close();}
 }))});
 f.res.onWrite=()=>{assert.ok(f.res.listenerCount('close')<=1);queueMicrotask(()=>f.res.emit('drain'));return false;};
 await f.run();
 assert.equal(f.res.chunks.length,30);assert.equal(f.res.writableEnded,true);
 assert.equal(f.res.listenerCount('drain'),0);assert.equal(f.res.listenerCount('close'),0);
});

test('transient request-id persistence failure still reaches settlement with the upstream identity',async t=>{
 let failed=false;
 const f=fixture(t,{query:async sql=>{
  if(sql.includes('SET upstream_request_id=$2')&&!failed){failed=true;throw Error('temporary database failure');}
 }});
 await f.run();
 assert.equal(failed,true);assert.equal(f.state.answers.length,1);
 assert.equal(f.state.answers[0].requestId,'upstream-fixture');
 assert.equal(f.res.writableEnded,true);assert.equal(f.gate.snapshot().active,0);
 assert.equal(f.queries.some(q=>q.sql.includes("SET status='failed'")),false);
});

test('stream settlement failure still ends response and preserves persisted upstream identity',async t=>{
 const f=fixture(t,{body:{stream:true},fetch:async()=>new Response('data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":10}}\n\n',{headers:{'x-request-id':'upstream-settlement'}}),answered:async()=>{throw Error('settlement failed');}});
 await assert.rejects(f.run(),/settlement failed/);
 assert.equal(f.res.writableEnded,true);assert.equal(f.gate.snapshot().active,0);
 assert.equal(f.state.signal.aborted,true);assert.equal(f.res.listenerCount('close'),0);
 assert.ok(f.queries.some(q=>q.sql.includes('SET upstream_request_id=$2')&&q.args[1]==='upstream-settlement'));
 assert.equal(f.queries.some(q=>q.sql.includes("SET status='failed'")),false);
});

test('non-stream settlement failure clears the upstream signal and admission counters',async t=>{
 const f=fixture(t,{answered:async()=>{throw Error('settlement failed');}});
 await assert.rejects(f.run(),/settlement failed/);
 assert.equal(f.state.signal.aborted,true);assert.equal(f.gate.snapshot().active,0);
 assert.equal(f.res.listenerCount('close'),0);
});

test('cancellation during output-safety lookup cannot send a late upstream request',async t=>{
 let f;
 f=fixture(t,{query:async sql=>{if(sql.includes('FROM upstream_model_flags'))f.res.disconnect();}});
 await assert.rejects(f.run(),e=>e.status===502);
 assert.equal(f.state.fetches,0);
 assert.ok(f.queries.some(q=>q.args?.[1]==='CLIENT_CLOSED'));
 assert.deepEqual(f.gate.snapshot(),{active:0,tpm:0,organizations:[]});
});
