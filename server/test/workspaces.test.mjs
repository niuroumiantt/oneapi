import test from 'node:test';
import assert from 'node:assert/strict';
import {requireTechnical,requireBusiness,acceptanceResult,workspaceRoutes} from '../src/workspaces.mjs';
import {requireFinance,businessConsoleRoutes} from '../src/business-console.mjs';
import {staffRoutes} from '../src/staff.mjs';

function routeHarness(register,pool={query(){assert.fail('authorization must not query the database');}}){
 const routes=new Map(),app={};
 for(const method of ['get','post','put','patch','delete'])app[method]=(path,...handlers)=>routes.set(method+' '+path,handlers.at(-1));
 register(app,pool,()=>{},{secret:'test-only-access-policy-secret'});
 return routes;
}
test('retired authorization writes return 410 only to active owners, without database writes',()=>{
 for(const [register,kind] of [[workspaceRoutes,'technical'],[businessConsoleRoutes,'finance']]){
  const handler=routeHarness(register).get(`put /api/staff/members/:subject/${kind}-access`);
  for(const enabled of [true,false,undefined])for(const role of ['platform_admin','operations','support','finance','supply','pending'])for(const status of ['active','pending','suspended']){
   const staff={role,status,technical_access:true,finance_access:true};
   assert.throws(()=>handler({staff,params:{subject:'target'},body:{enabled}},{}),{status:role==='platform_admin'&&status==='active'?410:403});
  }
 }
});
test('workspace access and member listings expose effective privileges rather than historical flags',async()=>{
 const members=['platform_admin','operations','support','finance','supply','pending'].flatMap(role=>['active','pending','suspended'].map(status=>({role,status,technical_access:true,finance_access:true})));
 const access=routeHarness(workspaceRoutes).get('get /api/staff/workspace/access');
 for(const staff of members)access({staff},{json(value){const effective=staff.role==='platform_admin'&&staff.status==='active';for(const key of ['owner','technical','finance'])assert.equal(value[key],effective);}});
 const routes=routeHarness((app,pool)=>staffRoutes(app,pool,{secret:'test-only-access-policy-secret'}),{async query(sql){assert.doesNotMatch(sql,/staff_(technical|finance)_access/);return {rows:members};}});
 await routes.get('get /api/staff/members')({}, {json(rows){assert.equal(rows.length,members.length);for(const row of rows){const effective=row.role==='platform_admin'&&row.status==='active';assert.equal(row.technical_access,effective);assert.equal(row.finance_access,effective);}}});
});
test('technical and finance access require active owner identity, never legacy flags',()=>{
 for(const requireAccess of [requireTechnical,requireFinance]){
  for(const role of ['operations','supply','support','finance','pending'])assert.throws(()=>requireAccess({staff:{role,status:'active',technical_access:true,finance_access:true}}),{status:403});
  for(const status of ['suspended','pending',undefined])assert.throws(()=>requireAccess({staff:{role:'platform_admin',status,technical_access:true,finance_access:true}}),{status:403});
  assert.throws(()=>requireAccess({}),{status:403});
  assert.doesNotThrow(()=>requireAccess({staff:{role:'platform_admin',status:'active',technical_access:false,finance_access:false}}));
 }
 assert.doesNotThrow(()=>requireBusiness({staff:{role:'supply',status:'active'}}));
 assert.throws(()=>requireBusiness({staff:{role:'pending',status:'pending'}}));
});
test('acceptance cannot confuse missing accounting evidence with a passing report',()=>{
 const ids=['arithmetic','json','chinese','context'],run={status:'completed',case_ids:ids};
 const tx=ids.map(case_id=>({case_id,created_at:'2026-11-10T01:00:00Z',quality_score:100,error_code:null,estimated_cost_yuan:'0.0001',checks:{usage_present_and_consistent:true,model_matches_request:true}}));
 const bill={period_start:'2026-11-10T00:00:00Z',period_end:'2026-11-10T02:00:00Z',difference_yuan:'0.000000000000'};
 assert.equal(acceptanceResult(run,tx,null).conclusion,'inconclusive');
 assert.equal(acceptanceResult(run,tx,bill).conclusion,'passed');
 assert.equal(acceptanceResult(run,tx,{...bill,difference_yuan:'0.000000000001'}).usage,'mismatched');
 assert.equal(acceptanceResult(run,tx,{...bill,period_end:'2026-11-10T00:30:00Z'}).conclusion,'inconclusive');
 assert.throws(()=>acceptanceResult(run,tx.slice(0,3),bill));
 assert.throws(()=>acceptanceResult(run,[tx[0],tx[0],tx[2],tx[3]],bill));
 assert.equal(acceptanceResult(run,[{...tx[0],checks:{model_matches_request:false}},...tx.slice(1)],bill).conclusion,'failed');
});
