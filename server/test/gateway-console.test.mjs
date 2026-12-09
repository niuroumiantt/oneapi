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
 assert.match(html,/技术后台|网关技术台/);
 assert.match(html,/observe \+ operate/);
 assert.match(html,/能力池 · 上海/);
 assert.match(html,/--accent:#ff4f00|#fffefb|tech-console-visual/);
 assert.match(html,/formgrid/);
 assert.match(html,/供应商管理|data-zone="suppliers"/);
 assert.match(html,/vendor-tabs/);
 assert.match(html,/model-pick|disabled-fold|key-cards/);
 assert.match(html,/data-zone="suppliers"[^>]*class="active"|供应商管理<small>/);
 assert.match(js,/\/api\/staff\/gateway\/overview/);
 assert.doesNotMatch(js,/data-confirm="tech"|技术确认|商务确认/);
 assert.match(js,/key-danger|三次|sortModelIds|展开看型号/);
 assert.match(js,/upstreamKeyForm|探测并继续|registerWizard|attach-models/);
 assert.match(js,/data-upstream-refresh/);
 assert.match(js,/data-open-supplier/);
 assert.match(js,/renderSupplierDetail|vendorTabsHtml|ensureSupplierZone|pickDefaultSupplier/);
 assert.match(js,/本厂 Key|健康看板|同步用量|attached_models|models_24h|key-models-fold|dash-bands|上游用量|连通检查/);
 assert.match(js,/同步目录|测连通|data-probe|data-disable-stale|healthMatrixHtml|stale_models|last_check_models|data-count|非官网抓取/);
 assert.match(js,/groupKeysBySupplier|按厂商 · Key × 型号|连通检查|vendor-block|已通|不通|health-dash/);
 assert.doesNotMatch(js,/全量 Key · 用量与操作|keysByVendorHtml/);
 assert.match(html,/key-cards\[data-count|--key-cols|vendor-block|vendor-block\.bare|muted-stats|panel\.bare|key-label|health-detail/);
 assert.match(js,/panel bare|vendor-block bare|健康看板|售卖 Pool|poolHealthStrip|pool-strip/);
 assert.match(readFileSync(new URL('../src/key-watch.mjs',import.meta.url),'utf8'),/catalog_stale_at/);
 assert.match(js,/ops:false|去供应商操作|disabledKeysFold|data-disabled-count/);
 assert.match(js,/\/api\/staff\/lab\/credentials/);
 assert.match(js,/upstream\/tools|UPSTREAM_TOOL_TABS|和官方比|供应扣费核对/);
 assert.doesNotMatch(js,/recentProbeEventsHtml|最近连通事件|probe-event-scroll/);
 assert.doesNotMatch(js,/\[\['board','看板'\],\['billing','对账'/);
 assert.doesNotMatch(js,/toolTabsHtml\(\[\[\'board\',\'看板\'\],\[\'billing\',\'对账\'\],\[\'tools\',\'工具\'\]\]/);
 assert.match(js,/healthMatrixHtml|health-dash|data-health-pick|healthModelSel|再点同一芯片收起|上次连通/);
 assert.doesNotMatch(js,/title=\"收起\">收起</);
 assert.match(js,/lab-config-bar|返回和官方比|lab-tab|official/);
 assert.match(html,/health-dash|health-detail|health-chip\.on/);
 assert.match(js,/UPSTREAM_TOOL_TABS=\[\['official','和官方比'\],\['stress','压测'\]\]/);
 assert.doesNotMatch(js,/upstreamToolTabs=\(\)=>toolTabsHtml\(\[\[\'board\',\'看板\'\],\[\'monitor\'/);
 assert.doesNotMatch(js,/supplierToolTabs=\(\)=>toolTabsHtml\(\[\[\'board\',\'看板\'\],\[\'identity\'/);
 assert.match(js,/renderPool|renderPoolServers|renderPoolRouting|服务器.*路由|POOL_LEGACY/);
 assert.match(js,/服务器明细|路由与总闸|loadPoolRouting|poolGatewayLimits/);
 assert.match(js,/showTool=Boolean\(tool\)&&parentSection\(\)!=='pool'/);
 assert.doesNotMatch(js,/data-zone="downstream">去下游售卖铺/);
 assert.doesNotMatch(js,/poolToolTabs=\(\)=>toolTabsHtml\(\[\[\'board\',\'采样/);
 assert.doesNotMatch(js,/活跃下游 Key/);
 assert.match(js,/groupRoutableByFamily|一键全选|一键清空|更新本池型号|pool-model-grid|pool-model-n|隐藏本池|poolProtected/);
 assert.match(readFileSync(new URL('../src/sell-pools.mjs',import.meta.url),'utf8'),/family_label|促销示例.*不可隐藏/);
 assert.match(readFileSync(new URL('../src/gateway-console.mjs',import.meta.url),'utf8'),/live_note|live_scope/);
 assert.match(js,/sellPoolTabsHtml|data-sell-pool|售卖 Pool|推广码|routable_models|跟随本池/);
 assert.match(html,/下游售卖 Pool|health-chip|probe-dot|model-split-head|pool-model-grid|服务器 · 路由|lab-config-bar|lab-dock/);
 assert.doesNotMatch(html,/probe-event-scroll/);
 assert.match(doc,/观察 \+ 操作/);
 assert.match(doc,/\/api\/staff\/gateway\/console/);
 assert.match(doc,/唯一技术后台|#console\/technical|主入口/);
 assert.match(doc,/GONE_AFTER|心跳/);
 assert.match(doc,/登记|供应商/);
 assert.match(doc,/厂商|四区|和官方比|三档探针|catalog_stale|供应扣费核对|连通矩阵/);
 assert.doesNotMatch(doc,/最近连通事件（滚动）/);
 assert.match(doc,/售卖 Pool|customer_default|推广码|整表覆盖|按供应商分组/);
 assert.match(doc,/服务器.*路由|定价.*不在本区|深测/);
 assert.match(doc,/评测 Key|逐笔|不是.*测试总/);
 assert.match(readFileSync(new URL('../src/migrate.mjs',import.meta.url),'utf8'),/103_endpoint_catalog_stale\.sql|104_credential_confirmations\.sql/);
 assert.match(readFileSync(new URL('../src/supplier-lab.mjs',import.meta.url),'utf8'),/attach-models|disable-stale|catalog_stale_at/);
 assert.match(doc,/同步用量|同步目录|测连通|停用 Key|清过期型号/);
 assert.match(js,/测连通|key-models-fold[\s\S]*data-probe/);
 const labJs=readFileSync(new URL('../private/supplier-lab.js',import.meta.url),'utf8');
 assert.match(labJs,/下游调用 ↔ 上游扣费|供应扣费核对|traffic=pool|bill-cal|pool-chip|还没有可对的下游调用/);
 assert.match(html,/pool-employee|pool-customer_default|pool-campaign/);
 assert.match(labJs,/function officialView|是不是同款|谁答得好|返回和官方比|并发档位/);
 assert.match(readFileSync(new URL('../private/supplier-lab.html',import.meta.url),'utf8'),/lab-embed.*overflow:auto|height:100dvh/);
});

test('gatewayConsoleRoutes registers overview, console and sell-pool paths',()=>{
 const paths=[];
 const app={
  get(path){paths.push(['GET',path]);},
  post(path){paths.push(['POST',path]);},
  patch(path){paths.push(['PATCH',path]);}
 };
 gatewayConsoleRoutes(app,{},()=>{},{source:'test'},createGate());
 assert.deepEqual(paths.map(p=>p[1]).sort(),[
  '/api/staff/gateway/console',
  '/api/staff/gateway/console.js',
  '/api/staff/gateway/credentials/:id/confirm',
  '/api/staff/gateway/overview',
  '/api/staff/gateway/sell-pools',
  '/api/staff/gateway/sell-pools',
  '/api/staff/gateway/sell-pools/:id',
  '/api/staff/gateway/sell-pools/:id/promos',
  '/api/staff/gateway/sell-pools/:id/promos',
  '/api/staff/gateway/sell-pools/:id/promos/:promoId/disable',
  '/api/staff/gateway/upstream/refresh'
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
  sellPools:{rows:[{
   id:'33333333-3333-3333-3333-333333333333',name:'内部员工',kind:'employee',model_ids:[],status:'active',
   key_ttl_days:null,ends_at:null,benefit_copy:null,created_at:null,updated_at:null,promo_active:0
  }]},
  latency:{rows:[{avg:null,p95:null,n:0}]},
  rej:{rows:[{n:0}]}
 };
 const sqlLog=[];
 const pool={async query(sql){
  sqlLog.push(sql);
  if(sql.includes('supplier_lab_credentials'))return rows.creds;
  if(sql.includes('FROM gateway_limits'))return rows.limits;
  if(sql.includes('FROM gateway_instances'))return rows.instances;
  if(sql.includes('FROM sell_pools'))return rows.sellPools;
  if(sql.includes('FROM supplier_lab_endpoints'))return {rows:[]};
  if(sql.includes('FROM employee_api_keys')&&sql.includes('sell_pool_id')&&sql.includes('GROUP BY'))return {rows:[]};
  if(sql.includes('FROM employee_api_keys')&&sql.includes('sell_pool_id'))return {rows:[{active:0,total:0}]};
  if(sql.includes('FROM employee_calls')&&sql.includes('sell_pool_id')&&sql.includes('charged_yuan'))return {rows:[{charged:'0'}]};
  if(sql.includes('FROM employee_calls')&&sql.includes('sell_pool_id'))return {rows:[{tokens:0,calls:0,pending:0}]};
  if(sql.includes('FROM supplier_lab_transactions')&&sql.includes('percentile_cont'))return rows.latency;
  if(sql.includes('gateway_rejection_counts'))return rows.rej;
  return {rows:[]};
 }};
 const handlers={};
 const app={
  get(path,...fns){handlers['GET '+path]=fns.at(-1);},
  post(path,...fns){handlers['POST '+path]=fns.at(-1);},
  patch(path,...fns){handlers['PATCH '+path]=fns.at(-1);}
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
 assert.ok(sqlLog.some(s=>s.includes('last_token_usage')),'upstream query must select token usage snapshot');
 assert.ok(sqlLog.some(s=>s.includes('supplier_usage_records')&&s.includes('24 hours')),'overview aggregates 24h upstream usage');
 assert.equal(body.upstream.aggregate_24h.calls,0);
 assert.ok(Array.isArray(body.upstream.suppliers));
 assert.ok(Array.isArray(body.vendors.items));
 assert.match(body.meta.note,/技术后台|售卖池|健康看板|挂型号/);
 assert.ok(sqlLog.some(s=>s.includes('attached_models')),'upstream query must aggregate attached model ids');
 assert.equal(body.downstream.pools.length,1);
 assert.equal(body.downstream.pools[0].name,'内部员工');
 assert.equal(body.downstream.pools[0].keys.active,0);
 assert.ok(Array.isArray(body.downstream.catalog_models));
 assert.ok(Array.isArray(body.downstream.routable_models));
});

test('overview maps per-key 24h usage, models and token snapshot',async()=>{
 const keyId='11111111-1111-1111-1111-111111111111';
 const pool={async query(sql){
  if(sql.includes('supplier_lab_credentials')&&sql.includes('last_token_usage'))return {rows:[{
   id:keyId,label:'ker-prod',base_url:'https://kerapi.cn',credential_fingerprint:'abcdef123456',
   created_at:new Date().toISOString(),disabled_at:null,purpose:'default',priority:1,
   last_token_usage:{unlimited_quota:true,total_used:100,source:'kerapi_usage_token'},last_token_usage_at:new Date().toISOString(),
   supplier_name:'KerAPI',supplier_kind:'supplier',supplier_id:'22222222-2222-2222-2222-222222222222',
   model_count:2,attached_models:['GLM-5.4','kimi-k3.1-pro'],last_test_at:null,latency_avg_7d:null,latency_p95_7d:null,probes_7d:0,probes_ok_7d:0,probe_cost_7d:'0'
  }]};
  if(sql.includes('FROM supplier_usage_records')&&sql.includes('GROUP BY credential_id,model_id'))return {rows:[
   {credential_id:keyId,model_id:'GLM-5.4',calls:3,amount:'0.01'}
  ]};
  if(sql.includes('FROM supplier_usage_records'))return {rows:[
   {credential_id:keyId,calls_24h:3,tokens_24h:900,amount_24h:'0.01'}
  ]};
  if(sql.includes('FROM suppliers p'))return {rows:[{id:'22222222-2222-2222-2222-222222222222',name:'KerAPI',kind:'supplier',key_count:1}]};
  if(sql.includes('FROM supplier_usage_syncs'))return {rows:[{credential_id:keyId,created_at:new Date().toISOString(),record_count:3}]};
  if(sql.includes('FROM gateway_limits'))return {rows:[{max_concurrent:50,tpm:'15000000',org_max_concurrent:10,org_tpm:'2000000',updated_at:null}]};
  if(sql.includes('FROM gateway_instances'))return {rows:[]};
  if(sql.includes('FROM sell_pools'))return {rows:[]};
  if(sql.includes('FROM supplier_lab_endpoints'))return {rows:[]};
  if(sql.includes('FROM supplier_lab_transactions'))return {rows:[{avg:null,p95:null,n:0}]};
  if(sql.includes('gateway_rejection_counts'))return {rows:[{n:0}]};
  return {rows:[]};
 }};
 const handlers={};
 const app={
  get(path,...fns){handlers['GET '+path]=fns.at(-1);},
  post(path,...fns){handlers['POST '+path]=fns.at(-1);},
  patch(path,...fns){handlers['PATCH '+path]=fns.at(-1);}
 };
 gatewayConsoleRoutes(app,pool,(req,_res,next)=>next(),{source:'deadbeef'},createGate());
 let body=null;
 await handlers['GET /api/staff/gateway/overview']({staff:{role:'platform_admin',status:'active'}},{json(v){body=v;},set(){return this;},type(){return this;},sendFile(){}});
 const k=body.upstream.keys[0];
 assert.equal(k.calls_24h,3);
 assert.equal(k.amount_24h,'0.01');
 assert.equal(k.token_usage.unlimited_quota,true);
 assert.equal(k.models_24h[0].model_id,'GLM-5.4');
 assert.deepEqual(k.attached_models,['GLM-5.4','kimi-k3.1-pro']);
 assert.equal(k.kerapi,true);
 assert.equal(body.upstream.aggregate_24h.calls,3);
 assert.equal(body.upstream.suppliers[0].name,'KerAPI');
 assert.equal(body.vendors.items[0].name,'KerAPI');
 assert.equal(body.vendors.items[0].calls_24h,3);
 assert.equal(body.vendors.items[0].tokens_24h,'900');
 assert.equal(body.vendors.items[0].models_24h[0].model_id,'GLM-5.4');
 assert.equal(body.vendors.items[0].kerapi,true);
 assert.equal(k.confirm_durable,true);
 assert.equal(k.tech_ok,false);
 assert.equal(body.upstream.awaiting_tech,1);
 assert.deepEqual(body.downstream.pools,[]);
 assert.deepEqual(body.downstream.routable_models,[]);
});

test('confirm endpoint persists flags and audits',async()=>{
 const keyId='11111111-1111-1111-1111-111111111111';
 const sql=[];
 const pool={
  async connect(){
   return {
    async query(q,params){
     sql.push({q,params});
     if(q==='BEGIN'||q==='COMMIT'||q==='ROLLBACK')return {rows:[]};
     if(q.includes('FOR UPDATE'))return {rows:[{tech_ok:false,business_ok:false}]};
     if(q.includes('UPDATE supplier_lab_credentials SET'))return {rows:[{
      tech_ok:true,business_ok:false,tech_confirmed_at:new Date().toISOString(),business_confirmed_at:null,confirm_updated_at:new Date().toISOString()
     }]};
     if(q.includes('INSERT INTO audit_events'))return {rows:[]};
     return {rows:[]};
    },
    release(){}
   };
  },
  async query(){return {rows:[]};}
 };
 const handlers={};
 const app={
  get(path,...fns){handlers['GET '+path]=fns.at(-1);},
  post(path,...fns){handlers['POST '+path]=fns.at(-1);},
  patch(path,...fns){handlers['PATCH '+path]=fns.at(-1);}
 };
 gatewayConsoleRoutes(app,pool,(req,_res,next)=>next(),{source:'deadbeef'},createGate());
 let body=null;
 await handlers['POST /api/staff/gateway/credentials/:id/confirm']({
  params:{id:keyId},body:{tech_ok:true},
  actor:{kind:'staff',id:'staff-1'},
  staff:{role:'platform_admin',status:'active'}
 },{json(v){body=v;}});
 assert.equal(body.tech_ok,true);
 assert.equal(body.confirm_durable,true);
 assert.ok(sql.some(x=>String(x.q).includes('UPDATE supplier_lab_credentials SET')));
 assert.ok(sql.some(x=>String(x.q).includes('INSERT INTO audit_events')));
 assert.ok(sql.some(x=>Array.isArray(x.params)&&x.params.includes('gateway.credential_confirm')));
});
