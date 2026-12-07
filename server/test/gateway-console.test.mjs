import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gatewayConsoleRoutes } from '../src/gateway-console.mjs';
import { createGate } from '../src/gateway-limits.mjs';
import { GONE_AFTER } from '../src/gateway-instance.mjs';

test('gateway console private assets and design doc exist',()=>{
 const html=readFileSync(new URL('../private/gateway-console.html',import.meta.url),'utf8');
 const js=readFileSync(new URL('../private/gateway-console.js',import.meta.url),'utf8');
 const doc=readFileSync(new URL('../../docs/design/gateway-console.md',import.meta.url),'utf8');
 assert.match(html,/网关技术台/);
 assert.match(html,/observe \+ operate/);
 assert.match(html,/能力池 · 上海/);
 assert.match(html,/--lab-bg|--accent:#bbff7a|#14241a/);
 assert.match(js,/\/api\/staff\/gateway\/overview/);
 assert.match(js,/data-confirm/);
 assert.match(js,/renderPool|上海/);
 assert.match(js,/心跳超时/);
 assert.match(js,/live_note/);
 assert.match(doc,/观察 \+ 操作/);
 assert.match(doc,/\/api\/staff\/gateway\/console/);
 assert.match(doc,/主入口|#console\/technical/);
 assert.match(doc,/GONE_AFTER|心跳/);
});

test('gatewayConsoleRoutes registers overview and console paths',()=>{
 const paths=[];
 const app={get(path){paths.push(['GET',path]);},post(path){paths.push(['POST',path]);}};
 gatewayConsoleRoutes(app,{},()=>{},{source:'test'},createGate());
 assert.deepEqual(paths.map(p=>p[1]).sort(),[
  '/api/staff/gateway/console',
  '/api/staff/gateway/console.js',
  '/api/staff/gateway/credentials/:id/confirm',
  '/api/staff/gateway/overview'
 ].sort());
});

test('overview maps instance liveness with heartbeat timeout, not only stopped_at',async()=>{
 const now=Date.now();
 const rows={
  creds:{rows:[]},
  limits:{rows:[{max_concurrent:50,tpm:'15000000',org_max_concurrent:10,org_tpm:'2000000',updated_at:null}]},
  instances:{rows:[
   {id:'alive-1',host:'api-a',seen_at:new Date(now).toISOString(),stopped_at:null,alive:true},
   {id:'stale-1',host:'api-b',seen_at:new Date(now-120000).toISOString(),stopped_at:null,alive:false},
   {id:'stop-1',host:'api-c',seen_at:new Date(now-5000).toISOString(),stopped_at:new Date(now-1000).toISOString(),alive:false}
  ]},
  employeeKeys:{rows:[{active:0,total:0}]},
  customerKeys:{rows:[{active:0,total:0}]},
  empUsage:{rows:[{tokens:0,calls:0,pending:0}]},
  custUsage:{rows:[{tokens:0,calls:0,pending:0}]},
  empCost:{rows:[{charged:'0'}]},
  custCost:{rows:[{charged:'0'}]},
  topEmp:{rows:[]},
  topCust:{rows:[]},
  latency:{rows:[{avg:null,p95:null,n:0}]},
  rej:{rows:[{n:0}]}
 };
 const sqlLog=[];
 const pool={async query(sql){
  sqlLog.push(sql);
  if(sql.includes('supplier_lab_credentials'))return rows.creds;
  if(sql.includes('FROM gateway_limits'))return rows.limits;
  if(sql.includes('FROM gateway_instances'))return rows.instances;
  if(sql.includes('FROM employee_api_keys k'))return rows.topEmp;
  if(sql.includes('FROM customer_api_keys k'))return rows.topCust;
  if(sql.includes('FROM employee_api_keys'))return rows.employeeKeys;
  if(sql.includes('FROM customer_api_keys'))return rows.customerKeys;
  if(sql.includes('FROM employee_calls')&&sql.includes('status IN'))return rows.empCost;
  if(sql.includes('FROM customer_calls')&&sql.includes('status IN'))return rows.custCost;
  if(sql.includes('FROM employee_calls'))return rows.empUsage;
  if(sql.includes('FROM customer_calls'))return rows.custUsage;
  if(sql.includes('FROM supplier_lab_transactions')&&sql.includes('percentile_cont'))return rows.latency;
  if(sql.includes('gateway_rejection_counts'))return rows.rej;
  return {rows:[]};
 }};
 const handlers={};
 const app={
  get(path,...fns){handlers['GET '+path]=fns.at(-1);},
  post(path,...fns){handlers['POST '+path]=fns.at(-1);}
 };
 const requireStaff=(req,_res,next)=>next();
 gatewayConsoleRoutes(app,pool,requireStaff,{source:'deadbeef'},createGate());
 const req={staff:{role:'platform_admin',status:'active'}};
 let body=null;
 const res={json(v){body=v;},set(){return this;},type(){return this;},sendFile(){}};
 await handlers['GET /api/staff/gateway/overview'](req,res);
 assert.equal(body.pool.instances.length,3);
 assert.equal(body.pool.instances[0].alive,true);
 assert.equal(body.pool.instances[1].alive,false);
 assert.equal(body.pool.instances[2].alive,false);
 assert.equal(body.pool.live_scope,'process_local');
 assert.match(body.pool.live_note,/多实例/);
 assert.ok(sqlLog.some(s=>s.includes(`interval '${GONE_AFTER}'`)),'instance query must use GONE_AFTER');
 assert.ok(sqlLog.some(s=>s.includes('latency_p95_7d')),'upstream query must compute per-key p95');
});
