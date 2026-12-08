import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeKerapi,normalizeKerapiTokenUsage,reconcile,redactEvidence,difference,recomputeKerapi,poolUsageView} from '../src/usage-reconciliation.mjs';
import {readAliyun,rpcBody} from '../src/aliyun-readonly.mjs';
const expr='(tier("base", p * 0.142857142857 + c * 0.571428571429 + cr * 0.002857142857)) * (weekday("Asia/Shanghai") >= 1 && weekday("Asia/Shanghai") < 6 && hour("Asia/Shanghai") >= 9 && hour("Asia/Shanghai") < 12 ? 2 : 1) * (weekday("Asia/Shanghai") >= 1 && weekday("Asia/Shanghai") < 6 && hour("Asia/Shanghai") >= 14 && hour("Asia/Shanghai") < 18 ? 2 : 1)';
const bill=(i=44,o=20,amount='0.000126')=>normalizeKerapi({request_id:'r1',model_name:'deepseek-v4.1-flash',created_at:1794284857,type:2,prompt_tokens:i,completion_tokens:o,quota:9,other:JSON.stringify({cache_tokens:0,billing_amount:amount,billing_currency:{code:'CNY',exchange_rate:7,quota_per_unit:500000},pricing_ratio:1,billing_mode:'tiered_expr',expr_b64:Buffer.from(expr).toString('base64'),duration_ms:1043})});
const local=(i=44,o=20)=>({upstream_request_id:'r1',model_id:'deepseek-v4.1-flash',input_tokens:i,cached_input_tokens:0,output_tokens:o,estimated_cost_yuan:null,latency_ms:2143});
test('all four observed billing amounts reproduce independently from local tokens including quota rounding',()=>{
 for(const [i,o,amount] of [[44,20,'0.000126'],[57,35,'0.000196'],[45,48,'0.000238'],[56,42,'0.000224']]){const r=reconcile(local(i,o),[bill(i,o,amount)]);assert.equal(r.status,'matched');assert.equal(Number(r.expected_amount),Number(amount));assert.equal(r.contract_verified,false)}
 const r=reconcile(local(),[bill()]);assert.equal(r.latency_difference_ms,1100);assert.equal(r.rule.multiplier,1);
});
test('missing cache and unknown formula or currency cannot produce a full billing match',()=>{
 const b=bill();assert.equal(reconcile({...local(),cached_input_tokens:null},[b]).status,'incomplete');
 assert.equal(reconcile(local(),[{...b,expression:'process.exit()'}]).status,'incomplete');
 assert.equal(reconcile(local(),[{...b,currency:'USD'}]).status,'incomplete');
 assert.equal(reconcile(local(),[]).status,'pending');assert.equal(reconcile(local(),[b,b]).status,'ambiguous');
 assert.equal(reconcile(local(),[{...b,model_id:'other'}]).status,'different');
 assert.equal(reconcile(local(),[{...b,input_tokens:45}]).status,'different');
 assert.equal(reconcile(local(),[{...b,amount:'0.000127'}]).status,'different');
});
test('peak rules use Beijing time and boundary-crossing calls remain unverified',()=>{
 const b={...bill(),created_at:'2026-11-10T03:07:29Z'};assert.equal(recomputeKerapi(local(),b).multiplier,2);
 assert.equal(recomputeKerapi({...local(),checks:{started_at:'2026-11-10T02:59:59Z'}},b),null);
 assert.equal(difference('0.000001','0.000003'),'-0.000002000000');
});
test('raw metadata keeps original field names but credentials are redacted',()=>{
 const d=redactEvidence({token_name:'team',token_id:12,authorization:'Bearer secret',other:'contains sk-live'},'sk-live');assert.equal(d.token_id,12);assert.equal(d.authorization,'[REDACTED]');assert.ok(!d.other.includes('sk-live'));
 assert.equal(bill().raw_other.cache_tokens,0);assert.equal(JSON.parse(bill().raw_log.other).cache_tokens,0);
});
test('normalizeKerapiTokenUsage accepts NewAPI envelopes and unlimited quota',()=>{
 const u=normalizeKerapiTokenUsage({code:true,message:'ok',data:{object:'token_usage',name:'prod',total_granted:1000,total_used:200,total_available:800,unlimited_quota:false,expires_at:0}});
 assert.equal(u.total_used,200);assert.equal(u.total_available,800);assert.equal(u.unlimited_quota,false);assert.equal(u.source,'kerapi_usage_token');
 const open=normalizeKerapiTokenUsage({success:true,data:{unlimited_quota:true,total_used:9,total_available:-1,total_granted:1}});
 assert.equal(open.unlimited_quota,true);assert.equal(open.total_available,null);
 assert.equal(normalizeKerapiTokenUsage({success:false}),null);
 assert.equal(normalizeKerapiTokenUsage(null),null);
});
test('poolUsageView joins downstream calls to KerAPI evidence and builds Shanghai day calendar',async()=>{
 const sid='11111111-1111-4111-8111-111111111111',cid='22222222-2222-4222-8222-222222222222';
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const created=new Date().toISOString();
 const evidence=bill(10,2,'0.000014');
 const pool={query:async(sql,params)=>{
  if(sql.includes('FROM supplier_lab_credentials'))return {rows:[{id:cid,label:'k',base_url:'https://kerapi.cn',disabled_at:null}]};
  if(sql.includes('FROM supplier_usage_records'))return {rows:[{credential_id:cid,request_id:'r1',model_id:evidence.model_id,occurred_at:created,evidence}]};
  if(sql.includes('FROM supplier_usage_syncs'))return {rows:[{credential_id:cid,record_count:1,created_at:created}]};
  if(sql.includes('FROM employee_calls'))return {rows:[{id:'33333333-3333-4333-8333-333333333333',created_at:created,model_id:evidence.model_id,credential_id:cid,upstream_request_id:'r1',input_tokens:10,cached_input_tokens:0,output_tokens:2,latency_ms:100,charged_yuan:'0.01',status:'settled',sell_pool_id:null,pool_kind:'employee',pool_name:'内部员工',traffic:'employee'}]};
  if(sql.includes('FROM customer_calls'))return {rows:[]};
  throw new Error('unexpected sql '+sql.slice(0,80));
 }};
 const view=await poolUsageView(pool,sid,{days:7});
 assert.equal(view.traffic,'pool');assert.equal(view.rows.length,1);assert.equal(view.rows[0].status,'matched');assert.equal(view.rows[0].pool_kind,'employee');
 assert.ok(view.calendar.some(d=>d.day===day&&d.matched===1&&d.by_pool.employee===1));
 assert.equal(view.totals.matched,1);
});
test('Aliyun reader uses only fixed read operations and keeps denied billing unknown',async()=>{
 const calls=[];const d=await readAliyun({region:'cn-shanghai',product:'ecs'},async(a,s,op,p)=>{calls.push(op);if(s==='bss'){const e=Error();e.code='Forbidden';throw e}return {TotalCount:1,Instances:{Instance:[{InstanceId:'i-test',Status:'Running',InternetMaxBandwidthOut:5}]}}});
 assert.deepEqual(calls.slice(0,4),['DescribeInstances','QueryAccountBill','DescribeInstanceBill','DescribeInstanceBill']);assert.equal(d.resources.items[0].bandwidth_out_mbps,5);assert.equal(d.billing.status,'unavailable');assert.equal(d.billing.items,undefined);
 const body=rpcBody({Action:'DescribeInstances',Format:'JSON',Timestamp:'2026-11-10T06:00:00Z'},'fixture');assert.ok(body.includes('Signature='));assert.ok(!body.includes('fixture'));
});
