// Gateway technical console: observe + operate (upstream / Shanghai pool / downstream).
import { readFile } from 'node:fs/promises';
import { requireTechnical } from './workspaces.mjs';
import { HttpError, audit, id, transaction, vault } from './core.mjs';
import { GATEWAY_DEFAULTS, SEAT_CONCURRENT, SEAT_TPM } from './gateway-limits.mjs';
import { GONE_AFTER } from './gateway-instance.mjs';
import { projectMetrics } from './server-observation.mjs';
import { syncKerapi } from './usage-reconciliation.mjs';
import { routablePoolCatalog, sellPoolStaffRoutes } from './sell-pools.mjs';
import { OFFICIAL_MODELS } from './official-models.mjs';

const privateFile=(name)=>new URL('../private/'+name,import.meta.url).pathname;
const labBox=()=>{const s=process.env.SUPPLIER_LAB_SECRET;return s?.length>=32?vault(s):null;};

async function shanghaiObservation(cfg){
 const path=cfg.metricsFile||process.env.ONEAPI_METRICS_FILE||'/run/oneapi-observability/snapshot.json';
 try{
  const raw=await readFile(path,'utf8');
  if(raw.length>32768)throw Error('TOO_LARGE');
  return {...projectMetrics(JSON.parse(raw)),provider:'aliyun',site:'shanghai',metrics_file:path};
 }catch{
  return {status:'unavailable',site:'shanghai',provider:'aliyun',error:'本地没有上海站采样文件（生产由采集服务写入）。能力池仍显示总闸与网关实例。',metrics_file:path};
 }
}

export function gatewayConsoleRoutes(app,pool,requireStaff,cfg,gate){
 const access=(req)=>{requireTechnical(req);};
 sellPoolStaffRoutes(app,pool,requireStaff,access);

 app.get('/api/staff/gateway/console',requireStaff,(req,res)=>{
  access(req);res.set('Cache-Control','no-store');
  res.sendFile(privateFile('gateway-console.html'),{dotfiles:'allow'});
 });
 app.get('/api/staff/gateway/console.js',requireStaff,(req,res)=>{
  access(req);res.set('Cache-Control','no-store');
  res.type('js').sendFile(privateFile('gateway-console.js'),{dotfiles:'allow'});
 });

 app.get('/api/staff/gateway/overview',requireStaff,async(req,res)=>{
  access(req);
  const [creds,limits,instances,sellPools,latency,rej,shanghai,usage24h,models24h,suppliers,lastSync]=await Promise.all([
   pool.query(`SELECT c.id,c.label,c.base_url,c.credential_fingerprint,c.created_at,c.disabled_at,c.purpose,c.priority,
     c.last_token_usage,c.last_token_usage_at,
     c.last_check_at,c.last_check_ok,c.last_check_ms,c.last_check_models,c.last_check_error,c.last_check_model,
     c.tech_ok,c.business_ok,c.confirm_updated_at,c.tech_confirmed_at,c.business_confirmed_at,
     s.name AS supplier_name,s.kind AS supplier_kind,s.canonical_supplier_id AS supplier_id,
     count(DISTINCT e.model_id) FILTER(WHERE e.disabled_at IS NULL AND e.model_id IS NOT NULL)::int AS model_count,
     coalesce(array_agg(DISTINCT e.model_id ORDER BY e.model_id) FILTER(WHERE e.disabled_at IS NULL AND e.model_id IS NOT NULL),'{}') AS attached_models,
     coalesce(array_agg(DISTINCT e.model_id ORDER BY e.model_id) FILTER(WHERE e.disabled_at IS NULL AND e.catalog_stale_at IS NOT NULL),'{}') AS stale_models,
     max(t.created_at) AS last_test_at,
     round(avg(t.latency_ms) FILTER(WHERE t.created_at>now()-interval '7 days'),0) AS latency_avg_7d,
     round((percentile_cont(0.95) WITHIN GROUP(ORDER BY t.latency_ms) FILTER(WHERE t.created_at>now()-interval '7 days'))::numeric,0) AS latency_p95_7d,
     count(t.id) FILTER(WHERE t.created_at>now()-interval '7 days')::int AS probes_7d,
     count(t.id) FILTER(WHERE t.created_at>now()-interval '7 days' AND t.error_code IS NULL)::int AS probes_ok_7d,
     coalesce(sum(t.estimated_cost_yuan) FILTER(WHERE t.created_at>now()-interval '7 days'),0)::text AS probe_cost_7d
     FROM supplier_lab_credentials c
     JOIN supplier_lab_suppliers s ON s.id=c.supplier_id
     LEFT JOIN supplier_lab_endpoints e ON e.credential_id=c.id
     LEFT JOIN supplier_lab_transactions t ON t.endpoint_id=e.id
     GROUP BY c.id,s.id ORDER BY c.disabled_at NULLS FIRST,c.priority NULLS LAST,c.created_at DESC LIMIT 200`),
   pool.query('SELECT max_concurrent,tpm,org_max_concurrent,org_tpm,updated_at FROM gateway_limits WHERE id'),
   pool.query(`SELECT id,host,seen_at,stopped_at,
     (stopped_at IS NULL AND seen_at>now()-interval '${GONE_AFTER}') AS alive
     FROM gateway_instances
     WHERE coalesce(stopped_at,seen_at)>now()-interval '1 day' ORDER BY seen_at DESC LIMIT 20`),
   pool.query(`SELECT p.id,p.name,p.kind,p.model_ids,p.status,p.key_ttl_days,p.ends_at,p.benefit_copy,p.created_at,p.updated_at,
     (SELECT count(*)::int FROM sell_pool_promo_codes c WHERE c.pool_id=p.id AND c.status='active') AS promo_active
     FROM sell_pools p
     ORDER BY CASE p.kind WHEN 'employee' THEN 0 WHEN 'customer_default' THEN 1 ELSE 2 END, p.created_at`),
   pool.query(`SELECT round(avg(latency_ms),0) AS avg,round((percentile_cont(0.95) WITHIN GROUP(ORDER BY latency_ms))::numeric,0) AS p95,
     count(*)::int AS n FROM supplier_lab_transactions WHERE created_at>now()-interval '7 days'`),
   pool.query(`SELECT coalesce(sum(count),0)::int AS n FROM gateway_rejection_counts WHERE day=CURRENT_DATE`).catch(()=>({rows:[{n:0}]})),
   shanghaiObservation(cfg),
   pool.query(`SELECT credential_id,
     count(*)::int AS calls_24h,
     coalesce(sum(coalesce((evidence->>'input_tokens')::bigint,0)+coalesce((evidence->>'output_tokens')::bigint,0)),0)::bigint AS tokens_24h,
     coalesce(sum(finance_amount_yuan),0)::text AS amount_24h
     FROM supplier_usage_records WHERE occurred_at>now()-interval '24 hours'
     GROUP BY credential_id`).catch(()=>({rows:[]})),
   pool.query(`SELECT credential_id,model_id,count(*)::int AS calls,
     coalesce(sum(finance_amount_yuan),0)::text AS amount
     FROM supplier_usage_records WHERE occurred_at>now()-interval '24 hours'
     GROUP BY credential_id,model_id
     ORDER BY sum(finance_amount_yuan) DESC NULLS LAST,count(*) DESC LIMIT 200`).catch(()=>({rows:[]})),
   pool.query(`SELECT p.id,p.display_name AS name,
     CASE WHEN p.source_type='official' THEN 'reference' ELSE 'supplier' END AS kind,
     count(DISTINCT c.id) FILTER(WHERE c.disabled_at IS NULL)::int AS key_count
     FROM suppliers p
     LEFT JOIN supplier_lab_suppliers s ON s.canonical_supplier_id=p.id
     LEFT JOIN supplier_lab_credentials c ON c.supplier_id=s.id
     WHERE p.status<>'blocked'
     GROUP BY p.id ORDER BY p.display_name LIMIT 200`),
   pool.query(`SELECT DISTINCT ON (credential_id) credential_id,created_at,record_count
     FROM supplier_usage_syncs ORDER BY credential_id,created_at DESC`).catch(()=>({rows:[]}))
  ]);

  const live=typeof gate?.snapshot==='function'?gate.snapshot():{active:0,tpm:0,organizations:[]};
  const g=limits.rows[0]||GATEWAY_DEFAULTS;
  const usageBy=new Map(usage24h.rows.map(r=>[r.credential_id,r]));
  const modelsBy=new Map();
  for(const r of models24h.rows){
   const list=modelsBy.get(r.credential_id)||[];
   list.push({model_id:r.model_id,calls:r.calls,amount:r.amount});
   modelsBy.set(r.credential_id,list);
  }
  const syncBy=new Map(lastSync.rows.map(r=>[r.credential_id,r]));
  const upstream=creds.rows.map(c=>{
   const probes=c.probes_7d||0;
   const u=usageBy.get(c.id);
   const sync=syncBy.get(c.id);
   const models=modelsBy.get(c.id)||[];
   const amountSum=models.reduce((s,m)=>s+Number(m.amount||0),0);
   return {
    id:c.id,label:c.label,base_url:c.base_url,fingerprint:c.credential_fingerprint,
    created_at:c.created_at,disabled_at:c.disabled_at,purpose:c.purpose,priority:c.priority,
    supplier_name:c.supplier_name,supplier_kind:c.supplier_kind,supplier_id:c.supplier_id,
    model_count:c.model_count,attached_models:c.attached_models||[],
    stale_models:c.stale_models||[],
    last_test_at:c.last_test_at,
    last_check_at:c.last_check_at||null,
    last_check_ok:c.last_check_ok??null,
    last_check_ms:c.last_check_ms??null,
    last_check_model:c.last_check_model||null,
    last_check_error:c.last_check_error||null,
    last_check_models:Array.isArray(c.last_check_models)?c.last_check_models:(c.last_check_models||null),
    latency_avg_7d:c.latency_avg_7d===null?null:Number(c.latency_avg_7d),
    latency_p95_7d:c.latency_p95_7d===null?null:Number(c.latency_p95_7d),
    probes_7d:probes,probes_ok_7d:c.probes_ok_7d||0,
    success_rate_7d:probes?Number(((c.probes_ok_7d||0)/probes).toFixed(3)):null,
    probe_cost_7d:c.probe_cost_7d,
    calls_24h:u?.calls_24h||0,tokens_24h:String(u?.tokens_24h??0),amount_24h:u?.amount_24h||'0',
    models_24h:models.map(m=>({...m,share:amountSum>0?Number((Number(m.amount)/amountSum).toFixed(3)):null})),
    token_usage:c.last_token_usage||null,token_usage_at:c.last_token_usage_at||null,
    last_sync_at:sync?.created_at||null,last_sync_records:sync?.record_count??null,
    kerapi: (()=>{try{return new URL(c.base_url).origin==='https://kerapi.cn';}catch{return false;}})(),
    tech_ok:Boolean(c.tech_ok),business_ok:Boolean(c.business_ok),
    tech_confirmed_at:c.tech_confirmed_at||null,business_confirmed_at:c.business_confirmed_at||null,
    confirm_updated_at:c.confirm_updated_at||null,confirm_durable:true
   };
  });

  const vendors=suppliers.rows.map(s=>{
   const keys=upstream.filter(k=>k.supplier_id===s.id);
   const active=keys.filter(k=>!k.disabled_at);
   const hosts=[...new Set(keys.map(k=>{try{return new URL(k.base_url).host;}catch{return null;}}).filter(Boolean))];
   const modelMap=new Map();
   for(const k of keys){
    for(const m of k.models_24h||[]){
     const cur=modelMap.get(m.model_id)||{model_id:m.model_id,calls:0,amount:0};
     cur.calls+=m.calls||0;cur.amount+=Number(m.amount||0);modelMap.set(m.model_id,cur);
    }
   }
   const models=[...modelMap.values()].sort((a,b)=>b.amount-a.amount||b.calls-a.calls).slice(0,12)
    .map(m=>({model_id:m.model_id,calls:m.calls,amount:String(m.amount)}));
   const modelAmountSum=models.reduce((n,m)=>n+Number(m.amount||0),0);
   return {
    id:s.id,name:s.name,kind:s.kind,
    key_count:active.length,total_keys:keys.length,
    calls_24h:keys.reduce((n,k)=>n+(k.calls_24h||0),0),
    tokens_24h:String(keys.reduce((n,k)=>n+Number(k.tokens_24h||0),0)),
    amount_24h:String(keys.reduce((n,k)=>n+Number(k.amount_24h||0),0)),
    models_24h:models.map(m=>({...m,share:modelAmountSum>0?Number((Number(m.amount)/modelAmountSum).toFixed(3)):null})),
    probes_7d:keys.reduce((n,k)=>n+(k.probes_7d||0),0),
    probes_ok_7d:keys.reduce((n,k)=>n+(k.probes_ok_7d||0),0),
    probe_cost_7d:String(keys.reduce((n,k)=>n+Number(k.probe_cost_7d||0),0)),
    hosts,kerapi:keys.some(k=>k.kerapi),
    last_sync_at:keys.map(k=>k.last_sync_at).filter(Boolean).sort().at(-1)||null
   };
   }).sort((a,b)=>b.key_count-a.key_count||a.name.localeCompare(b.name,'zh'));

  const catalogModels=OFFICIAL_MODELS.map(m=>({id:m.id,name:m.name}));
  const paidModels=(cfg.customerPaid?.models||[]).map(id=>{
   const m=OFFICIAL_MODELS.find(x=>x.id===id);return {id,name:m?.name||id};
  });
  const routable=await routablePoolCatalog(pool).catch(()=>[]);
  const poolDashboards=await Promise.all(sellPools.rows.map(async p=>{
   const isEmp=p.kind==='employee';
   const keyTable=isEmp?'employee_api_keys':'customer_api_keys';
   const callTable=isEmp?'employee_calls':'customer_calls';
   const [keys,usage,cost,top,promos]=await Promise.all([
    pool.query(`SELECT count(*) FILTER(WHERE revoked_at IS NULL AND purpose='api')::int AS active,
      count(*) FILTER(WHERE purpose='api')::int AS total FROM ${keyTable} WHERE sell_pool_id=$1`,[p.id]),
    pool.query(`SELECT coalesce(sum(coalesce(c.input_tokens,0)+coalesce(c.output_tokens,0)),0)::bigint AS tokens,
      count(*)::int AS calls,count(*) FILTER(WHERE c.status='pending')::int AS pending
      FROM ${callTable} c JOIN ${keyTable} k ON k.id=c.key_id
      WHERE k.sell_pool_id=$1 AND c.created_at>now()-interval '24 hours'`,[p.id]),
    pool.query(`SELECT coalesce(sum(c.charged_yuan),0)::text AS charged FROM ${callTable} c
      JOIN ${keyTable} k ON k.id=c.key_id
      WHERE k.sell_pool_id=$1 AND c.created_at>now()-interval '24 hours' AND c.status IN ('settled','awaiting_bill')`,[p.id]),
    pool.query(`SELECT k.id,k.label,k.key_hint,k.owner_id,u.name AS owner_name,
      count(c.id)::int AS calls_24h,
      coalesce(sum(coalesce(c.input_tokens,0)+coalesce(c.output_tokens,0)),0)::bigint AS tokens_24h,
      coalesce(sum(c.charged_yuan),0)::text AS charged_24h
      FROM ${keyTable} k JOIN "user" u ON u.id=k.owner_id
      LEFT JOIN ${callTable} c ON c.key_id=k.id AND c.created_at>now()-interval '24 hours'
      WHERE k.revoked_at IS NULL AND k.purpose='api' AND k.sell_pool_id=$1
      GROUP BY k.id,u.name ORDER BY sum(coalesce(c.input_tokens,0)+coalesce(c.output_tokens,0)) DESC NULLS LAST LIMIT 15`,[p.id]),
    p.kind==='campaign'
     ?pool.query(`SELECT id,code,starts_at,ends_at,min_cash_fen,benefit_copy,status,created_at
       FROM sell_pool_promo_codes WHERE pool_id=$1 ORDER BY created_at DESC LIMIT 20`,[p.id])
     :Promise.resolve({rows:[]})
   ]);
   return {
    id:p.id,name:p.name,kind:p.kind,status:p.status,model_ids:p.model_ids||[],
    key_ttl_days:p.key_ttl_days,ends_at:p.ends_at,benefit_copy:p.benefit_copy,
    promo_active:p.promo_active||0,updated_at:p.updated_at,
    keys:keys.rows[0],
    last_24h:{
     tokens:String(usage.rows[0].tokens),calls:usage.rows[0].calls,pending:usage.rows[0].pending,
     charged_yuan:cost.rows[0].charged
    },
    top_keys:top.rows.map(r=>({...r,tokens_24h:String(r.tokens_24h)})),
    promos:promos.rows
   };
  }));

  res.json({
   meta:{
    source_sha:cfg.source||null,
    generated_at:new Date().toISOString(),
    note:'唯一技术后台：供应商登记挂型号；上游 Key 健康看板与工具；能力池看上海采样与总闸；下游管售卖池。',
    credential_ready:Boolean(labBox())
   },
   upstream:{
    focus:'健康看板：每 Key×型号最近探针延迟；监测 / 对账 / 验真对比等工具挂本区。',
    keys:upstream,
    suppliers:suppliers.rows,
    default_base_url:'https://kerapi.cn',
    active:upstream.filter(k=>!k.disabled_at).length,
    awaiting_tech:upstream.filter(k=>!k.disabled_at&&!k.tech_ok).length,
    awaiting_business:upstream.filter(k=>!k.disabled_at&&!k.business_ok).length,
    aggregate_7d:{
     latency_avg:latency.rows[0]?.avg===null?null:Number(latency.rows[0].avg),
     latency_p95:latency.rows[0]?.p95===null?null:Number(latency.rows[0].p95),
     probes:latency.rows[0]?.n||0
    },
    aggregate_24h:{
     calls:upstream.reduce((s,k)=>s+(k.calls_24h||0),0),
     amount:String(upstream.reduce((s,k)=>s+Number(k.amount_24h||0),0))
    },
    actions:[
     {id:'verify',label:'验真 · 身份/对比',href:'#upstream/verify/identity'},
     {id:'billing',label:'逐笔对账',href:'#upstream/billing'}
    ]
   },
   vendors:{
    focus:'厂商 Tab 直达 Dashboard。登记 sk-、同步目录与用量；验真/对比请进「上游 Key → 验真」。同步窗口≠完整账户账单。',
    items:vendors,
    actions:[
     {id:'billing',label:'逐笔对账',href:'#upstream/billing'},
     {id:'verify',label:'验真 / 对比',href:'#upstream/verify/identity'}
    ]
   },
   pool:{
    site:{name:'上海站',provider:'阿里云',purpose:'api_production'},
    shanghai,
    settings:{
     max_concurrent:g.max_concurrent??GATEWAY_DEFAULTS.max_concurrent,
     tpm:Number(g.tpm??GATEWAY_DEFAULTS.tpm),
     org_max_concurrent:g.org_max_concurrent??GATEWAY_DEFAULTS.org_max_concurrent,
     org_tpm:Number(g.org_tpm??GATEWAY_DEFAULTS.org_tpm),
     updated_at:g.updated_at||null
    },
    seat:{max_concurrent:SEAT_CONCURRENT,tpm:SEAT_TPM},
    live:{active:live.active||0,tpm:live.tpm||0,organizations:live.organizations||[]},
    instances:instances.rows.map(r=>({id:r.id,host:r.host,seen_at:r.seen_at,stopped_at:r.stopped_at,alive:Boolean(r.alive)})),
    rejections_today:rej.rows[0]?.n||0,
    live_scope:'process_local',
    live_note:'在途与窗口 TPM 仅本进程内存计数；多实例协调尚未落地，扩到第二台前以实例心跳与总闸为准。',
    actions:[
     {id:'limits',label:'调整总闸 / 路由',href:'#pool/routing'},
     {id:'capacity',label:'云成本与容量',href:'#pool/capacity'},
     {id:'servers',label:'服务器明细',href:'#pool/servers'}
    ]
   },
   downstream:{
    focus:'官网默认池：跨供应商已挂通型号的可勾选目录；改池后客户 Key 运行时跟随，无需换 Key。',
    pools:poolDashboards,
    catalog_models:catalogModels,
    paid_models:paidModels.length?paidModels:catalogModels,
    routable_models:routable,
    gap_note:'只能从上游已挂载型号里勾选进池，不能凭空加型号。收入看本池 charged_yuan；成本仍对照供应商 Key 用量。',
    actions:[
     {id:'suppliers',label:'去供应商管理挂型号',href:'#suppliers'},
     {id:'reconcile',label:'逐笔对账',href:'#upstream/billing'},
     {id:'upstream_logs',label:'上游原始日志',href:'#upstream/billing'}
    ]
   }
  });
 });

 app.post('/api/staff/gateway/credentials/:id/confirm',requireStaff,async(req,res)=>{
  access(req);
  const keyId=id(req.params.id);
  const b=req.body||{};
  if(typeof b.tech_ok!=='boolean'&&typeof b.business_ok!=='boolean')throw new HttpError(400,'需要 tech_ok 或 business_ok');
  const actor=req.actor; if(!actor?.kind||!actor?.id)throw new HttpError(401,'缺少操作者');
  const out=await transaction(pool,async db=>{
   const cur=(await db.query('SELECT tech_ok,business_ok FROM supplier_lab_credentials WHERE id=$1 FOR UPDATE',[keyId])).rows[0];
   if(!cur)throw new HttpError(404,'上游 Key 不存在');
   const techOk=typeof b.tech_ok==='boolean'?b.tech_ok:Boolean(cur.tech_ok);
   const businessOk=typeof b.business_ok==='boolean'?b.business_ok:Boolean(cur.business_ok);
   const who=String(actor.id).slice(0,200);
   const row=(await db.query(`UPDATE supplier_lab_credentials SET
     tech_ok=$2,
     business_ok=$3,
     tech_confirmed_at=CASE WHEN $2 THEN CASE WHEN tech_ok THEN tech_confirmed_at ELSE now() END ELSE NULL END,
     business_confirmed_at=CASE WHEN $3 THEN CASE WHEN business_ok THEN business_confirmed_at ELSE now() END ELSE NULL END,
     tech_confirmed_by=CASE WHEN $2 THEN CASE WHEN tech_ok THEN tech_confirmed_by ELSE $4 END ELSE NULL END,
     business_confirmed_by=CASE WHEN $3 THEN CASE WHEN business_ok THEN business_confirmed_by ELSE $4 END ELSE NULL END,
     confirm_updated_at=now()
     WHERE id=$1
     RETURNING tech_ok,business_ok,tech_confirmed_at,business_confirmed_at,confirm_updated_at`,
    [keyId,techOk,businessOk,who])).rows[0];
   await audit(db,actor,'gateway.credential_confirm',null,keyId,{
    tech_ok:row.tech_ok,business_ok:row.business_ok,
    prev:{tech_ok:Boolean(cur.tech_ok),business_ok:Boolean(cur.business_ok)}
   });
   return row;
  });
  res.json({
   id:keyId,tech_ok:Boolean(out.tech_ok),business_ok:Boolean(out.business_ok),
   tech_confirmed_at:out.tech_confirmed_at||null,business_confirmed_at:out.business_confirmed_at||null,
   confirm_updated_at:out.confirm_updated_at||null,confirm_durable:true
  });
 });

 /** Sync all active KerAPI keys (usage log + token quota), then client reloads overview. */
 app.post('/api/staff/gateway/upstream/refresh',requireStaff,async(req,res)=>{
  access(req);
  const box=labBox();
  if(!box)throw new HttpError(503,'凭据服务未配置');
  const keys=(await pool.query(`SELECT c.id FROM supplier_lab_credentials c
    JOIN supplier_lab_suppliers s ON s.id=c.supplier_id
    JOIN suppliers p ON p.id=s.canonical_supplier_id
    WHERE c.disabled_at IS NULL AND s.disabled_at IS NULL AND p.status<>'blocked'
      AND c.base_url IN ('https://kerapi.cn','https://kerapi.cn/v1')
    ORDER BY c.priority NULLS LAST,c.created_at DESC LIMIT 20`)).rows;
  const results=[];
  for(const k of keys){
   try{
    const r=await syncKerapi(pool,box,k.id,req.actor);
    results.push({id:k.id,ok:true,cached:Boolean(r.cached),records:r.record_count??null,token_usage:!r.token_usage?.unavailable});
   }catch(err){
    results.push({id:k.id,ok:false,error:err.message||String(err)});
   }
  }
  res.json({ok:true,synced:results.filter(r=>r.ok).length,failed:results.filter(r=>!r.ok).length,results,scope:'kerapi_keys_only'});
 });
}
