// Gateway technical console: observe + operate (upstream / Shanghai pool / downstream).
// Confirmations stay in-process until the layout is approved.
import { readFile } from 'node:fs/promises';
import { requireTechnical } from './workspaces.mjs';
import { HttpError, id } from './core.mjs';
import { GATEWAY_DEFAULTS, SEAT_CONCURRENT, SEAT_TPM } from './gateway-limits.mjs';
import { GONE_AFTER } from './gateway-instance.mjs';
import { projectMetrics } from './server-observation.mjs';

/** credentialId → { tech_ok, business_ok, updated_at } — not durable. */
const confirmations=new Map();
const privateFile=(name)=>new URL('../private/'+name,import.meta.url).pathname;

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
  const [creds,limits,instances,employeeKeys,customerKeys,empUsage,custUsage,empCost,custCost,topEmp,topCust,latency,rej,shanghai]=await Promise.all([
   pool.query(`SELECT c.id,c.label,c.base_url,c.credential_fingerprint,c.created_at,c.disabled_at,c.purpose,c.priority,
     s.name AS supplier_name,s.kind AS supplier_kind,s.canonical_supplier_id AS supplier_id,
     count(DISTINCT e.id) FILTER(WHERE e.disabled_at IS NULL)::int AS model_count,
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
   pool.query(`SELECT count(*) FILTER(WHERE revoked_at IS NULL AND purpose='api')::int AS active,
     count(*)::int AS total FROM employee_api_keys`),
   pool.query(`SELECT count(*) FILTER(WHERE revoked_at IS NULL AND purpose='api')::int AS active,
     count(*)::int AS total FROM customer_api_keys`),
   pool.query(`SELECT coalesce(sum(coalesce(input_tokens,0)+coalesce(output_tokens,0)),0)::bigint AS tokens,
     count(*)::int AS calls,count(*) FILTER(WHERE status='pending')::int AS pending
     FROM employee_calls WHERE created_at>now()-interval '24 hours'`),
   pool.query(`SELECT coalesce(sum(coalesce(input_tokens,0)+coalesce(output_tokens,0)),0)::bigint AS tokens,
     count(*)::int AS calls,count(*) FILTER(WHERE status='pending')::int AS pending
     FROM customer_calls WHERE created_at>now()-interval '24 hours'`),
   pool.query(`SELECT coalesce(sum(charged_yuan),0)::text AS charged FROM employee_calls
     WHERE created_at>now()-interval '24 hours' AND status IN ('settled','awaiting_bill')`),
   pool.query(`SELECT coalesce(sum(charged_yuan),0)::text AS charged FROM customer_calls
     WHERE created_at>now()-interval '24 hours' AND status IN ('settled','awaiting_bill')`),
   pool.query(`SELECT k.id,k.label,k.key_hint,k.owner_id,u.name AS owner_name,
     count(c.id)::int AS calls_24h,
     coalesce(sum(coalesce(c.input_tokens,0)+coalesce(c.output_tokens,0)),0)::bigint AS tokens_24h,
     coalesce(sum(c.charged_yuan),0)::text AS charged_24h
     FROM employee_api_keys k JOIN "user" u ON u.id=k.owner_id
     LEFT JOIN employee_calls c ON c.key_id=k.id AND c.created_at>now()-interval '24 hours'
     WHERE k.revoked_at IS NULL AND k.purpose='api'
     GROUP BY k.id,u.name ORDER BY sum(coalesce(c.input_tokens,0)+coalesce(c.output_tokens,0)) DESC NULLS LAST LIMIT 15`),
   pool.query(`SELECT k.id,k.label,k.key_hint,k.owner_id,u.name AS owner_name,
     count(c.id)::int AS calls_24h,
     coalesce(sum(coalesce(c.input_tokens,0)+coalesce(c.output_tokens,0)),0)::bigint AS tokens_24h,
     coalesce(sum(c.charged_yuan),0)::text AS charged_24h
     FROM customer_api_keys k JOIN "user" u ON u.id=k.owner_id
     LEFT JOIN customer_calls c ON c.key_id=k.id AND c.created_at>now()-interval '24 hours'
     WHERE k.revoked_at IS NULL AND k.purpose='api'
     GROUP BY k.id,u.name ORDER BY sum(coalesce(c.input_tokens,0)+coalesce(c.output_tokens,0)) DESC NULLS LAST LIMIT 15`),
   pool.query(`SELECT round(avg(latency_ms),0) AS avg,round((percentile_cont(0.95) WITHIN GROUP(ORDER BY latency_ms))::numeric,0) AS p95,
     count(*)::int AS n FROM supplier_lab_transactions WHERE created_at>now()-interval '7 days'`),
   pool.query(`SELECT coalesce(sum(count),0)::int AS n FROM gateway_rejection_counts WHERE day=CURRENT_DATE`).catch(()=>({rows:[{n:0}]})),
   shanghaiObservation(cfg)
  ]);

  const live=typeof gate?.snapshot==='function'?gate.snapshot():{active:0,tpm:0,organizations:[]};
  const g=limits.rows[0]||GATEWAY_DEFAULTS;
  const upstream=creds.rows.map(c=>{
   const conf=confirmations.get(c.id)||{tech_ok:false,business_ok:false,updated_at:null};
   const probes=c.probes_7d||0;
   return {
    id:c.id,label:c.label,base_url:c.base_url,fingerprint:c.credential_fingerprint,
    created_at:c.created_at,disabled_at:c.disabled_at,purpose:c.purpose,priority:c.priority,
    supplier_name:c.supplier_name,supplier_kind:c.supplier_kind,supplier_id:c.supplier_id,
    model_count:c.model_count,last_test_at:c.last_test_at,
    latency_avg_7d:c.latency_avg_7d===null?null:Number(c.latency_avg_7d),
    latency_p95_7d:c.latency_p95_7d===null?null:Number(c.latency_p95_7d),
    probes_7d:probes,probes_ok_7d:c.probes_ok_7d||0,
    success_rate_7d:probes?Number(((c.probes_ok_7d||0)/probes).toFixed(3)):null,
    probe_cost_7d:c.probe_cost_7d,
    tech_ok:Boolean(conf.tech_ok),business_ok:Boolean(conf.business_ok),
    confirm_updated_at:conf.updated_at,confirm_durable:false
   };
  });

  res.json({
   meta:{
    source_sha:cfg.source||null,
    generated_at:new Date().toISOString(),
    note:'工作台：观察 + 操作。确认仍为本进程内存；深度探测 / 压测 / 验收走旧 Lab。',
    old_lab:'/api/staff/lab/view#overview'
   },
   upstream:{
    focus:'目前主用上游通常一把 KerAPI；观察延迟/成功率/探测费用，并做确认与同步操作。各厂商专页后续单独做。',
    keys:upstream,
    active:upstream.filter(k=>!k.disabled_at).length,
    awaiting_tech:upstream.filter(k=>!k.disabled_at&&!k.tech_ok).length,
    awaiting_business:upstream.filter(k=>!k.disabled_at&&!k.business_ok).length,
    aggregate_7d:{
     latency_avg:latency.rows[0]?.avg===null?null:Number(latency.rows[0].avg),
     latency_p95:latency.rows[0]?.p95===null?null:Number(latency.rows[0].p95),
     probes:latency.rows[0]?.n||0
    },
    actions:[
     {id:'probe',label:'探测连通（旧 Lab）',href:'/api/staff/lab/view#keys'},
     {id:'sync',label:'同步 KerAPI 用量',href:'/api/staff/lab/view#billing'},
     {id:'watch',label:'上游监测',href:'/api/staff/lab/view#monitor'}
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
     {id:'limits',label:'调整总闸',href:'/api/staff/lab/view#routing'},
     {id:'capacity',label:'云成本与容量模型',href:'/api/staff/lab/view#capacity'},
     {id:'servers',label:'旧台·服务器',href:'/api/staff/lab/view#servers'}
    ]
   },
   downstream:{
    focus:'内部=员工 Key；外部=客户付费 Key。看在运作量、Token、本台记账费用；与上游实扣差额第二步做深。',
    internal:{
     label:'内部 · 员工',
     keys:employeeKeys.rows[0],
     last_24h:{
      tokens:String(empUsage.rows[0].tokens),calls:empUsage.rows[0].calls,pending:empUsage.rows[0].pending,
      charged_yuan:empCost.rows[0].charged
     },
     top_keys:topEmp.rows.map(r=>({...r,tokens_24h:String(r.tokens_24h)}))
    },
    external:{
     label:'外部 · 客户',
     keys:customerKeys.rows[0],
     last_24h:{
      tokens:String(custUsage.rows[0].tokens),calls:custUsage.rows[0].calls,pending:custUsage.rows[0].pending,
      charged_yuan:custCost.rows[0].charged
     },
     top_keys:topCust.rows.map(r=>({...r,tokens_24h:String(r.tokens_24h)}))
    },
    gap_note:'本台 charged_yuan 是网关记账；与 KerAPI 账单逐笔对齐仍走旧台对账，后续迁入本台。',
    actions:[
     {id:'reconcile',label:'逐笔对账（旧 Lab）',href:'/api/staff/lab/view#billing'},
     {id:'upstream_logs',label:'上游原始日志',href:'/api/staff/lab/view#upstream'}
    ]
   }
  });
 });

 app.post('/api/staff/gateway/credentials/:id/confirm',requireStaff,async(req,res)=>{
  access(req);
  const keyId=id(req.params.id);
  const exists=(await pool.query('SELECT id FROM supplier_lab_credentials WHERE id=$1',[keyId])).rowCount;
  if(!exists)throw new HttpError(404,'上游 Key 不存在');
  const b=req.body||{};
  const prev=confirmations.get(keyId)||{tech_ok:false,business_ok:false};
  const next={
   tech_ok:typeof b.tech_ok==='boolean'?b.tech_ok:prev.tech_ok,
   business_ok:typeof b.business_ok==='boolean'?b.business_ok:prev.business_ok,
   updated_at:new Date().toISOString()
  };
  confirmations.set(keyId,next);
  res.json({...next,id:keyId,confirm_durable:false,note:'待持久化：仅本进程有效'});
 });
}
