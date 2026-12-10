import {movePool,reclaimSettledCredit} from './company-credit.mjs';
import { recordProfile } from './request-profiles.mjs';
import express from 'express';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { HttpError,hash,id,text,token,transaction,audit,vault } from './core.mjs';
import { isManager } from './organizations.mjs';
import { readPersonalUsage,readPersonalCalls,readPersonalUsageChart } from './personal-usage.mjs';
import { OFFICIAL_MODELS,findOfficialModel,priceMultiplier,capabilityTags,publicCapabilities,defaultOutputTokens } from './official-models.mjs';
import { listedIds } from './model-listing.mjs';
import { routeFetch } from './output-guard.mjs';
import { createGate,createSeatGate,gatewayLimits,estimateTokens,SEAT_CONCURRENT,SEAT_TPM } from './gateway-limits.mjs';
import { OFFICIAL_VENDORS,STANDBY_VENDORS } from './eval-keys.mjs';
import { GATEWAY_INSTANCE } from './gateway-instance.mjs';
import {effectiveModelIds,filterModelsForPool,modelAllowed,resolveEmployeeMintPool} from './sell-pools.mjs';

// One 10-yuan grant per employee, never topped up automatically. Usage is charged at official list prices.
export const GRANT_YUAN='10.000000000000';
export const MAX_BODY='8mb';
// Person seat (owner decision 2026-11-12, items 5–6): defaults are a guardrail. All of one person's keys share the
// concurrent count and the seat TPM. A manager may still raise one key (e.g. batch jobs) up to the ceilings.
export const MAX_CONCURRENT=SEAT_CONCURRENT,PER_MINUTE=60,KEY_CONCURRENT_CEILING=64,KEY_PER_MINUTE_CEILING=1200;
const MAX_KEYS=5,MAX_OUTPUT=32768,MAX_MESSAGES=500;
// How long one request may run (owner decision 2026-11-12, docs/14-gateway-settings.md D1/D3): 15 minutes in total, which
// lets a 32K-token answer finish at about 50 tokens/s; a streamed request is also cut when the upstream sends nothing for
// 60 seconds. A non-streamed reply arrives in one piece, so only the total applies to it.
export const UPSTREAM_TIMEOUT_MS=900000,UPSTREAM_IDLE_MS=60000;
// A call still open after this can no longer be running; it must stay above UPSTREAM_TIMEOUT_MS.
const STALE_PENDING='20 minutes',BILL_GRACE='24 hours';
const KERAPI_ORIGIN='https://kerapi.cn',DEEPSEEK_BASE='https://api.deepseek.com';
const STANDBY_ORIGINS=new Set(STANDBY_VENDORS.map(v=>new URL(OFFICIAL_VENDORS[v].base_url).origin));
const SCALE=1000000000000n;
const keyPattern=/^Bearer (sf_emp_[A-Za-z0-9_-]{43})$/;
const decimalPattern=/^\d{1,12}(\.\d{1,12})?$/;
const OPEN="status IN ('pending','awaiting_bill')";
// Settled amount, plus the hold for calls still open: what a key has used against its cap.
const USED_ON_KEY=`coalesce(sum(coalesce(charged_yuan,CASE WHEN ${OPEN} THEN hold_yuan END)),0)`;
const moneyPattern=/^\d{1,6}(\.\d{1,2})?$/;

const units=v=>{const [whole,fraction='']=String(v).split('.');return BigInt(whole)*SCALE+BigInt(fraction.padEnd(12,'0').slice(0,12));};
const format=v=>`${v/SCALE}.${String(v%SCALE).padStart(12,'0')}`;
const tokens=v=>Number.isSafeInteger(v)&&v>=0?v:null;

/** Price of a usage amount at the given time-of-day multiplier, rounded up to the ledger's precision. */
export function holdYuan(rate,{input,cached=0,output},multiplier=1){
 const base=BigInt(input-cached)*units(rate.input)+BigInt(cached)*units(rate.cached??rate.input)+BigInt(output)*units(rate.output);
 // Multiplier can now be fractional (0.5x / 0.75x); keep it in the same 12-decimal
 // fixed-point scale as the rates instead of BigInt(multiplier), which rejects fractions.
 return format((base*units(multiplier)+SCALE*1000000n-1n)/(SCALE*1000000n));
}
// Effective charge multiplier = peak time-of-day factor x the model's credit (point) rate.
// creditMultiplier is persisted into price_snapshot via the multiplier field, so hold and
// settlement use the same number. Kept as a helper so the gateway and the customer backend agree.
export function effectiveMultiplier(model,date=new Date(),holidays){
 const peak=priceMultiplier(model,date,holidays);
 const credit=Number(model?.creditMultiplier);
 return peak*(Number.isFinite(credit)&&credit>0?credit:1);
}
// Platform channel fee when KerAPI charged nothing (owner decision 2026-11-13, gateway settings #15): bandwidth cost ≈ ¥0.005 / M submitted tokens.
export const CHANNEL_FEE_YUAN_PER_MILLION='0.005';
/** Channel fee for submitted input tokens, rounded up to the ledger's precision. Zero tokens → "0". */
export function channelFeeYuan(inputTokens){
 const n=Number.isSafeInteger(inputTokens)&&inputTokens>0?inputTokens:0;
 if(!n)return format(0n);
 return format((BigInt(n)*units(CHANNEL_FEE_YUAN_PER_MILLION)+999999n)/1000000n);
}

/** Validates the caller's body and returns the upstream payload plus its billing bound. */
// GLM 5.3 always thinks and only accepts reasoning_effort low, high or max (confirmed against 智谱's official API:
// "该模型始终思考，不支持关闭思考；请使用 low、high 或 max"). Tools also send none, minimal, medium, or thinking.type=disabled;
// those become the lowest level rather than a 400, so the agent keeps working.
const GLM_EFFORT={none:'low',minimal:'low',low:'low',medium:'high',high:'high',xhigh:'max',max:'max'};
// KerAPI's GLM models reject or mishandle response_format json_schema, while json_object works on all of them.
// Ask for json_object and put the schema into the instructions, so the caller still gets JSON in the requested shape.
export function glmJsonSchema(payload){
 const rf=payload.response_format;if(rf?.type!=='json_schema')return payload;
 const schema=rf.json_schema?.schema??rf.json_schema??{};
 payload.response_format={type:'json_object'};
 const rule=`只输出一个 JSON 对象，不要输出任何其他内容。它必须严格符合下面的 JSON Schema：\n${JSON.stringify(schema)}`;
 const messages=[...payload.messages],first=messages[0];
 if(first?.role==='system'&&typeof first.content==='string')messages[0]={...first,content:first.content+'\n\n'+rule};else messages.unshift({role:'system',content:rule});
 payload.messages=messages;return payload;
}
export function glmEffort(payload){
 if(payload.thinking?.type==='disabled'){delete payload.thinking;if(payload.reasoning_effort===undefined)payload.reasoning_effort='low';}
 if(payload.reasoning_effort===undefined)return payload;
 const mapped=GLM_EFFORT[String(payload.reasoning_effort).toLowerCase()];
 if(mapped)payload.reasoning_effort=mapped;else delete payload.reasoning_effort;
 return payload;
}
// Agent 检测 recording: notified of every employee call (and every gateway rejection) with the key that made it.
let captureHook=null;
export function setCaptureHook(fn){captureHook=fn;}
export function employeeRequest(body){
 if(!body||typeof body!=='object'||Array.isArray(body))throw new HttpError(400,'请求必须是 JSON 对象');
 const model=findOfficialModel(body.model);if(!model)throw new HttpError(403,'这个模型未开放给公司额度');
 if(!Array.isArray(body.messages)||body.messages.length<1||body.messages.length>MAX_MESSAGES)throw new HttpError(400,`messages 需包含 1 至 ${MAX_MESSAGES} 条消息`);
 if(body.n!==undefined&&body.n!==1)throw new HttpError(400,'公司额度仅支持 n=1');
 if(body.max_tokens!==undefined&&body.max_completion_tokens!==undefined)throw new HttpError(400,'max_tokens 与 max_completion_tokens 只能传一个');
 // Per-model default when omitted (B5): always-thinking GLM 8192, everyone else 4096.
 const output=body.max_tokens??body.max_completion_tokens??defaultOutputTokens(model);
 if(!Number.isInteger(output)||output<1||output>MAX_OUTPUT)throw new HttpError(400,`max_tokens 必须在 1 至 ${MAX_OUTPUT} 之间`);
 const {max_completion_tokens:_ignored,...rest}=body,stream=body.stream===true;
 const payload={...rest,model:model.upstreamModel,max_tokens:output,stream};
 if(stream)payload.stream_options={...(body.stream_options||{}),include_usage:true};
 if(model.family==='glm'){glmEffort(payload);glmJsonSchema(payload);}
 // One token never encodes fewer than one UTF-8 byte of the serialized prompt.
 const input=Buffer.byteLength(JSON.stringify({messages:body.messages,tools:body.tools,functions:body.functions}));
 return {model,payload,stream,input,output};
}

// Header patterns for tools that name themselves; generic SDKs only reveal the language.
const CLIENTS=[[/workbuddy|codebuddy/i,'WorkBuddy'],[/qoder/i,'Qoder'],[/trae/i,'Trae'],[/cursor/i,'Cursor'],[/roo-?code|roocode|roo-cline/i,'Roo Code'],[/kilo-?code/i,'Kilo Code'],[/cline/i,'Cline'],[/opencode/i,'OpenCode'],[/continue/i,'Continue'],[/cherry/i,'Cherry Studio'],[/chatbox/i,'Chatbox'],[/langchain/i,'LangChain'],[/llama_?index/i,'LlamaIndex'],[/dify/i,'Dify'],[/n8n/i,'n8n'],[/postman/i,'Postman'],[/^curl\//i,'curl'],[/openai\/python|openai-python/i,'Python（OpenAI SDK）'],[/openai\/js|openai-node/i,'Node（OpenAI SDK）'],[/python-requests|python-httpx|aiohttp|python\//i,'Python 脚本'],[/node-fetch|undici|axios|^node\b/i,'Node 脚本'],[/go-http-client/i,'Go 程序'],[/okhttp|java\//i,'Java 程序'],[/mozilla|chrome|safari/i,'浏览器']];
/** Names the calling tool from X-Semifly-Client, X-Title, Referer or User-Agent. */
export function callClient(get){
 const clip=(value,n)=>String(value||'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
 // Header values are ASCII, so Chinese names arrive percent-encoded.
 const decode=value=>{try{return decodeURIComponent(String(value||''));}catch{return String(value||'');}};
 const declared=clip(decode(get('x-semifly-client')),40),title=clip(get('x-title'),60),ref=clip(get('http-referer')||get('referer'),120),ua=clip(get('user-agent'),200);
 const detail=[title&&'X-Title: '+title,ref&&'Referer: '+ref,ua&&'UA: '+ua].filter(Boolean).join(' · ').slice(0,300)||null;
 if(declared)return {client:declared,detail};
 const hit=[title,ref,ua].map(v=>CLIENTS.find(([pattern])=>pattern.test(v))).find(Boolean);
 return {client:hit?hit[1]:ua?'未识别':'未提供',detail};
}
const REDACT=[[/\b(?:sk|sf_emp|sf_test|pk|rk|ak|ghp|gho|glpat|xox[abp])[-_][A-Za-z0-9_-]{8,}/gi,'[密钥]'],[/(password|passwd|pwd|token|secret|密码|口令)\s*[:=：]\s*\S+/gi,'$1: [已隐去]'],[/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,'[邮箱]'],[/(?<!\d)\d{17}[\dXx](?!\d)/g,'[证件号]'],[/(?<!\d)1[3-9]\d{9}(?!\d)/g,'[手机号]'],[/(?<!\d)\d{12,19}(?!\d)/g,'[长数字]'],[/[A-Za-z0-9+/_-]{32,}={0,2}/g,'[长串]']];
export const SUMMARY_CHARS=60;
/** First characters of the latest typed question, with tags, secrets and contact details removed. Never the full text. */
export function callSummary(messages){
 if(!Array.isArray(messages))return null;
 for(let i=messages.length-1;i>=0;i--){
  const m=messages[i];if(m?.role!=='user')continue;
  const raw=typeof m.content==='string'?m.content:Array.isArray(m.content)?m.content.filter(p=>p?.type==='text'&&typeof p.text==='string').map(p=>p.text).join(' '):'';
  let text=raw.slice(0,20000).replace(/<([A-Za-z_][\w-]*)[^>]*>[\s\S]*?<\/\1>/g,' ').replace(/\s+/g,' ').trim();
  if(!text)continue;
  for(const [pattern,replacement] of REDACT)text=text.replace(pattern,replacement);
  const chars=Array.from(text);return chars.slice(0,SUMMARY_CHARS).join('')+(chars.length>SUMMARY_CHARS?'…':'');
 }
 return null;
}
const summaryFlag={at:0,on:false};
async function summariesOn(db,cfg){
 if(Date.now()-summaryFlag.at<30000)return summaryFlag.on;
 const on=Boolean((await db.query('SELECT record_call_summaries FROM organizations WHERE id=$1',[cfg.employeeCredit.organizationId])).rows[0]?.record_call_summaries);
 summaryFlag.at=Date.now();summaryFlag.on=on;return on;
}

export function usageFrom(usage){
 const input=tokens(usage?.prompt_tokens),output=tokens(usage?.completion_tokens);
 if(input===null||output===null)return null;
 const cached=tokens(usage?.prompt_tokens_details?.cached_tokens??usage?.prompt_cache_hit_tokens??0);
 return {input,output,cached:cached===null||cached>input?0:cached};
}

function enabled(cfg){return Boolean(cfg.employeeCredit?.organizationId&&process.env.SUPPLIER_LAB_SECRET);}

async function deepseekKey(cfg){
 if(!cfg.pilot?.keyFile)return '';
 try{return (await readFile(cfg.pilot.keyFile,'utf8')).trim();}catch{return '';}
}

/** Official models that currently have a working upstream route. */
export async function employeeRoutes(db,cfg,{includePaused=false}={}){
 const cm=(await db.query('SELECT id,credit_multiplier FROM model_catalog')).rows;
 const creditMultipliers=new Map(cm.map(r=>[r.id,Number(r.credit_multiplier)]));
 const wanted=OFFICIAL_MODELS.filter(m=>m.upstream==='kerapi').map(m=>m.upstreamModel);
 const rows=(await db.query(`SELECT e.model_id,e.base_url,e.credential_id,c.credential_ciphertext,c.credential_fingerprint,c.priority
  FROM supplier_lab_endpoints e JOIN supplier_lab_credentials c ON c.id=e.credential_id JOIN supplier_lab_suppliers s ON s.id=e.supplier_id
  WHERE e.model_id=ANY($1::text[]) AND e.kind='supplier' AND e.disabled_at IS NULL AND e.catalog_stale_at IS NULL
   AND c.disabled_at IS NULL AND s.disabled_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM suppliers p WHERE p.id=s.canonical_supplier_id AND p.status='blocked')
  ORDER BY e.model_id,c.priority,c.created_at DESC,e.created_at DESC`,[wanted])).rows.filter(r=>{try{return new URL(r.base_url).origin===KERAPI_ORIGIN;}catch{return false;}});
 const byModel=new Map(),hasDeepseek=Boolean(await deepseekKey(cfg));
 // A key registered twice (same fingerprint, address written differently) is no standby: it fails exactly when the first does.
 for(const r of rows){const list=byModel.get(r.model_id)||[];if(!list.some(x=>x.credential_id===r.credential_id||(r.credential_fingerprint&&x.credential_fingerprint===r.credential_fingerprint)))list.push(r);byModel.set(r.model_id,list);}
 // Official standby keys (docs/14-gateway-settings.md F5) come last, only for the models staff mapped to an official id.
 const standby=(await db.query(`SELECT c.id,c.base_url,c.credential_ciphertext,c.standby_models FROM supplier_lab_credentials c JOIN supplier_lab_suppliers s ON s.id=c.supplier_id
  WHERE c.purpose='gateway_standby' AND c.disabled_at IS NULL AND s.disabled_at IS NULL ORDER BY c.created_at DESC`)).rows.filter(r=>{try{return STANDBY_ORIGINS.has(new URL(r.base_url).origin);}catch{return false;}});
 const paused=includePaused?new Set():new Set((await db.query('SELECT model_id FROM channel_states WHERE paused')).rows.map(r=>r.model_id));
 return OFFICIAL_MODELS.filter(m=>!paused.has(m.id)).flatMap(m=>{
  const cm=creditMultipliers.get(m.id);
  const model=cm!==undefined&&Number.isFinite(cm)&&cm>0?{...m,creditMultiplier:cm}:m;
  if(model.upstream==='deepseek')return hasDeepseek?[{model,baseUrl:DEEPSEEK_BASE,credentialId:null}]:[];
  const [row,...rest]=byModel.get(model.upstreamModel)||[];
  const toRoute=r=>({model,baseUrl:r.base_url,credentialId:r.credential_id,ciphertext:r.credential_ciphertext,upstreamModel:model.upstreamModel});
  const official=standby.filter(r=>typeof r.standby_models?.[model.id]==='string').map(r=>({model,baseUrl:r.base_url,credentialId:r.id,ciphertext:r.credential_ciphertext,upstreamModel:r.standby_models[model.id],official:true}));
  // A standby backs up KerAPI; it never serves a model KerAPI has no key for.
  return row?[{...toRoute(row),fallbacks:[...rest.map(toRoute),...official]}]:[];
 });
}

export async function upstreamSecret(route,cfg){
 const secret=route.credentialId?vault(process.env.SUPPLIER_LAB_SECRET).open(route.ciphertext).key:await deepseekKey(cfg);
 if(!secret)throw Error('UPSTREAM_KEY_MISSING');
 return secret;
}

const publicModel=model=>{const {id,name,family,tags,uses,rates,peakPricing}=model;const credit=Number(model.creditMultiplier);return {id,name,family,tags,uses,capability_tags:capabilityTags(model),capabilities:publicCapabilities(model,MAX_OUTPUT),input_yuan:rates.input,cached_yuan:rates.cached,output_yuan:rates.output,peak_multiplier:peakPricing?2:1,credit_multiplier:Number.isFinite(credit)&&credit>0?credit:1};};

async function activeMember(db,cfg,userId){
 return (await db.query("SELECT o.id,o.name FROM memberships m JOIN organizations o ON o.id=m.organization_id WHERE m.organization_id=$1 AND m.user_id=$2 AND m.status='active'",[cfg.employeeCredit.organizationId,userId])).rows[0];
}

/** Grants the one-time allowance. The primary key on user_id makes repeat calls and re-joins no-ops. */
async function ensureAccount(pool,cfg,req){
 return transaction(pool,async db=>{
  await db.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[cfg.employeeCredit.organizationId]);
  if(!await activeMember(db,cfg,req.customer.id))throw new HttpError(403,'当前账号不是公司员工');
  const created=(await db.query('INSERT INTO employee_credit_accounts(user_id,organization_id,granted_yuan) VALUES($1,$2,$3) ON CONFLICT(user_id) DO NOTHING RETURNING granted_yuan',[req.customer.id,cfg.employeeCredit.organizationId,GRANT_YUAN])).rows[0];
  if(created)await audit(db,req.actor,'employee_credit.granted',cfg.employeeCredit.organizationId,req.customer.id,{yuan:GRANT_YUAN});
  return (await db.query('SELECT * FROM employee_credit_accounts WHERE user_id=$1',[req.customer.id])).rows[0];
 });
}

async function balance(db,userId){
 return (await db.query(`SELECT a.granted_yuan,a.spent_yuan,coalesce(h.held,0) AS held_yuan,a.granted_yuan-a.spent_yuan-coalesce(h.held,0) AS available_yuan
  FROM employee_credit_accounts a LEFT JOIN LATERAL (SELECT sum(hold_yuan) AS held FROM employee_calls WHERE owner_id=a.user_id AND ${OPEN}) h ON true WHERE a.user_id=$1`,[userId])).rows[0];
}

const HEALTH_TTL_MS=10*60*1000,HEALTH_TIMEOUT_MS=20000,HEALTH_MIN_GAP_MS=60*1000;

export function employeeCreditRoutes(app,pool,cfg,requireCustomer,upstreamFetch=fetch,{assignedOnly=false}={}){
 const account=async req=>{
  if(!assignedOnly)return ensureAccount(pool,cfg,req);
  const row=(await pool.query('SELECT * FROM employee_credit_accounts WHERE user_id=$1 AND organization_id=$2',[req.customer.id,cfg.employeeCredit.organizationId])).rows[0];
  if(!row)throw new HttpError(403,'公司尚未为你分配 API 额度');
  return row;
 };
 const member=async req=>{
  if(!enabled(cfg))return null;
  return activeMember(pool,cfg,req.customer.id);
 };
 const requireMember=async req=>{if(!await member(req))throw new HttpError(403,'当前账号不是公司员工，未开放公司额度');return account(req);};
 const requireManager=async(req,db=pool)=>{
  if(!enabled(cfg))throw new HttpError(404,'公司额度尚未开通');
  const org=cfg.employeeCredit.organizationId,m=(await db.query("SELECT role FROM memberships WHERE organization_id=$1 AND user_id=$2 AND status='active'",[org,req.customer.id])).rows[0];
  if(!m||!isManager(m.role))throw new HttpError(403,'仅企业管理者可以操作');
  return org;
 };
 // Public, for the 模型广场: which catalog models can be called right now. No keys, prices or routes.
 const open={at:0,ids:[]};
 app.get('/api/public/models',async(req,res)=>{
  if(Date.now()-open.at>60000){const listed=await listedIds(pool);open.ids=(await employeeRoutes(pool,cfg)).filter(r=>!listed||listed.has(r.model.id)).map(r=>r.model.id);open.at=Date.now();}
  res.set('Cache-Control','public, max-age=60').json({models:OFFICIAL_MODELS.map(m=>({id:m.id,available:open.ids.includes(m.id)}))});
 });
 const companyCalls="employee_calls c JOIN employee_credit_accounts a ON a.user_id=c.owner_id AND a.organization_id=$1";
 // Usage metadata only: prompts and answers are never stored or returned.
 app.get('/api/employee-credit/team',requireCustomer,async(req,res)=>{
  const org=await requireManager(req);
  const [members,models,daily,recent,keys,month]=await Promise.all([
   pool.query(`SELECT m.user_id,u.name,u.email,m.department,m.role,m.status,coalesce(a.granted_yuan,$2::numeric) AS granted_yuan,coalesce(a.spent_yuan,0) AS spent_yuan,coalesce(h.held,0) AS held_yuan,coalesce(c.calls,0)::int AS calls_30d,coalesce(c.tokens,0)::bigint AS tokens_30d,c.last_call_at,coalesce(k.keys,0)::int AS active_keys
    FROM memberships m JOIN "user" u ON u.id=m.user_id LEFT JOIN employee_credit_accounts a ON a.user_id=m.user_id
    LEFT JOIN LATERAL (SELECT sum(hold_yuan) AS held FROM employee_calls WHERE owner_id=m.user_id AND ${OPEN}) h ON true
    LEFT JOIN LATERAL (SELECT count(*) AS calls,sum(coalesce(input_tokens,0)+coalesce(output_tokens,0)) AS tokens,max(created_at) AS last_call_at FROM employee_calls WHERE owner_id=m.user_id AND created_at>=now()-interval '30 days') c ON true
    LEFT JOIN LATERAL (SELECT count(*) AS keys FROM employee_api_keys WHERE owner_id=m.user_id AND revoked_at IS NULL) k ON true
    WHERE m.organization_id=$1 ORDER BY coalesce(a.spent_yuan,0) DESC,m.created_at`,[org,'0']),
   pool.query(`SELECT c.model_id,count(*)::int AS calls,count(*) FILTER(WHERE c.status='failed')::int AS failed,coalesce(sum(c.input_tokens),0)::bigint AS input_tokens,coalesce(sum(c.output_tokens),0)::bigint AS output_tokens,coalesce(sum(c.charged_yuan),0) AS yuan,count(*) FILTER(WHERE c.created_at>now()-interval '24 hours')::int AS calls_24h,coalesce(sum(coalesce(c.input_tokens,0)+coalesce(c.output_tokens,0)) FILTER(WHERE c.created_at>now()-interval '24 hours'),0)::bigint AS tokens_24h,coalesce((SELECT max(n) FROM (SELECT count(*) AS n FROM employee_calls x JOIN employee_credit_accounts xa ON xa.user_id=x.owner_id AND xa.organization_id=$1 WHERE x.model_id=c.model_id AND x.created_at>now()-interval '24 hours' GROUP BY date_trunc('minute',x.created_at)) q),0)::int AS peak_rpm FROM ${companyCalls} WHERE c.created_at>=now()-interval '30 days' GROUP BY 1 ORDER BY 6 DESC`,[org]),
   pool.query(`SELECT to_char(c.created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') AS day,c.model_id,count(*)::int AS calls,coalesce(sum(c.charged_yuan),0) AS yuan FROM ${companyCalls} WHERE c.created_at>=now()-interval '14 days' GROUP BY 1,2 ORDER BY 1,2`,[org]),
   pool.query(`SELECT c.id,c.owner_id,c.created_at,c.model_id,c.status,c.input_tokens,c.cached_input_tokens,c.output_tokens,c.charged_yuan,c.hold_yuan,c.latency_ms,c.client,c.summary,u.name,k.label AS key_label FROM ${companyCalls} JOIN "user" u ON u.id=c.owner_id JOIN employee_api_keys k ON k.id=c.key_id ORDER BY c.created_at DESC LIMIT 50`,[org]),
   pool.query(`SELECT k.id,k.owner_id,k.label,k.key_hint,k.created_at,k.revoked_at,k.model_ids,k.limit_yuan,k.max_concurrent,k.per_minute,(SELECT ${USED_ON_KEY} FROM employee_calls WHERE key_id=k.id) AS used_yuan,u.name,coalesce(s.calls,0)::int AS calls,coalesce(s.tokens,0)::bigint AS tokens,coalesce(s.yuan,0) AS yuan,s.last_call_at,coalesce(s.active,0)::int AS active_calls,s.last_client,coalesce(s.calls_24h,0)::int AS calls_24h,coalesce(s.tokens_24h,0)::bigint AS tokens_24h,coalesce(p.peak,0)::int AS peak_rpm
    FROM employee_api_keys k JOIN employee_credit_accounts a ON a.user_id=k.owner_id AND a.organization_id=$1 JOIN "user" u ON u.id=k.owner_id
    LEFT JOIN (SELECT c.key_id,count(*) AS calls,sum(coalesce(c.input_tokens,0)+coalesce(c.output_tokens,0)) AS tokens,sum(coalesce(c.charged_yuan,0)) AS yuan,max(c.created_at) AS last_call_at,count(*) FILTER(WHERE c.status='pending' AND c.created_at>now()-interval '10 minutes') AS active,(array_agg(c.client ORDER BY c.created_at DESC))[1] AS last_client,count(*) FILTER(WHERE c.created_at>now()-interval '24 hours') AS calls_24h,coalesce(sum(coalesce(c.input_tokens,0)+coalesce(c.output_tokens,0)) FILTER(WHERE c.created_at>now()-interval '24 hours'),0) AS tokens_24h FROM ${companyCalls} GROUP BY c.key_id) s ON s.key_id=k.id
    LEFT JOIN (SELECT key_id,max(n) AS peak FROM (SELECT c.key_id,count(*) AS n FROM ${companyCalls} WHERE c.created_at>now()-interval '24 hours' GROUP BY c.key_id,date_trunc('minute',c.created_at)) x GROUP BY key_id) p ON p.key_id=k.id
    ORDER BY k.revoked_at IS NULL DESC,k.created_at DESC LIMIT 100`,[org]),
   pool.query(`SELECT coalesce(sum(c.charged_yuan),0) AS yuan FROM ${companyCalls} WHERE c.settled_at>=(date_trunc('month',now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai')`,[org])
  ]);
  const active=members.rows.filter(m=>m.status==='active'),sum=f=>active.reduce((t,m)=>t+units(m[f]),0n),granted=sum('granted_yuan'),spent=sum('spent_yuan'),held=sum('held_yuan');
  const summariesEnabled=Boolean((await pool.query('SELECT record_call_summaries FROM organizations WHERE id=$1',[org])).rows[0]?.record_call_summaries);
  const companyPool=(await pool.query('SELECT available_yuan FROM company_credit_pools WHERE organization_id=$1',[org])).rows[0]||{available_yuan:'0'};
  res.json({company_pool:companyPool,summaries_enabled:summariesEnabled,totals:{granted_yuan:format(granted),spent_yuan:format(spent),held_yuan:format(held),available_yuan:format(granted-spent-held>0n?granted-spent-held:0n),month_yuan:month.rows[0].yuan,calls_30d:active.reduce((t,m)=>t+m.calls_30d,0),active_members:active.filter(m=>m.calls_30d>0).length,members:active.length},members:members.rows,models:models.rows,daily:daily.rows,recent_calls:recent.rows,keys:keys.rows});
 });
 app.get('/api/employee-credit/team/members/:user',requireCustomer,async(req,res)=>{
  const org=await requireManager(req),userId=text(req.params.user,'员工',64);
  if(!(await pool.query('SELECT 1 FROM memberships WHERE organization_id=$1 AND user_id=$2',[org,userId])).rowCount)throw new HttpError(404,'员工不存在');
  const [calls,models,clients,flag]=await Promise.all([
   pool.query(`SELECT c.id,c.key_id,c.created_at,c.model_id,c.status,c.input_tokens,c.output_tokens,c.charged_yuan,c.hold_yuan,c.latency_ms,c.client,c.client_detail,c.summary,k.label AS key_label FROM employee_calls c JOIN employee_api_keys k ON k.id=c.key_id WHERE c.owner_id=$1 ORDER BY c.created_at DESC LIMIT 30`,[userId]),
   pool.query(`SELECT model_id,count(*)::int AS calls,coalesce(sum(coalesce(input_tokens,0)+coalesce(output_tokens,0)),0)::bigint AS tokens,coalesce(sum(charged_yuan),0) AS yuan,max(created_at) AS last_call_at,count(*) FILTER(WHERE status='pending' AND created_at>now()-interval '10 minutes')::int AS active_calls,count(*) FILTER(WHERE created_at>now()-interval '24 hours')::int AS calls_24h,coalesce(sum(coalesce(input_tokens,0)+coalesce(output_tokens,0)) FILTER(WHERE created_at>now()-interval '24 hours'),0)::bigint AS tokens_24h,coalesce((SELECT max(n) FROM (SELECT count(*) AS n FROM employee_calls x WHERE x.owner_id=$1 AND x.model_id=employee_calls.model_id AND x.created_at>now()-interval '24 hours' GROUP BY date_trunc('minute',x.created_at)) q),0)::int AS peak_rpm FROM employee_calls WHERE owner_id=$1 AND created_at>=now()-interval '30 days' GROUP BY 1 ORDER BY max(created_at) DESC`,[userId]),
   pool.query(`SELECT coalesce(client,'未记录') AS client,count(*)::int AS calls,max(created_at) AS last_call_at,array_agg(DISTINCT model_id) AS models FROM employee_calls WHERE owner_id=$1 AND created_at>=now()-interval '30 days' GROUP BY 1 ORDER BY max(created_at) DESC`,[userId]),
   pool.query('SELECT record_call_summaries FROM organizations WHERE id=$1',[org])
  ]);
  res.json({summaries_enabled:Boolean(flag.rows[0]?.record_call_summaries),calls:calls.rows,models:models.rows,clients:clients.rows});
 });
 // Range, bucket and minutes come from this table only, so they are safe to interpolate.
 const ANALYTICS={'24h':['24 hours','hour',1440],'7d':['7 days','day',10080],'30d':['30 days','day',43200]};
 app.get('/api/employee-credit/team/analytics',requireCustomer,async(req,res)=>{
  const org=await requireManager(req),range=Object.hasOwn(ANALYTICS,req.query.range)?req.query.range:'24h',[span,unit,minutes]=ANALYTICS[range];
  const tok='coalesce(c.input_tokens,0)+coalesce(c.output_tokens,0)';
  const [buckets,models,peak]=await Promise.all([
   pool.query(`SELECT to_char(date_trunc('${unit}',c.created_at AT TIME ZONE 'Asia/Shanghai'),'YYYY-MM-DD HH24:00') AS bucket,c.model_id,count(*)::int AS calls,coalesce(sum(${tok}),0)::bigint AS tokens,coalesce(sum(c.charged_yuan),0) AS yuan FROM ${companyCalls} WHERE c.created_at>now()-$2::interval GROUP BY 1,2 ORDER BY 1,2`,[org,span]),
   pool.query(`SELECT c.model_id,count(*)::int AS calls,count(*) FILTER(WHERE c.status='failed')::int AS failed,coalesce(sum(${tok}),0)::bigint AS tokens,coalesce(sum(c.charged_yuan),0) AS yuan FROM ${companyCalls} WHERE c.created_at>now()-$2::interval GROUP BY 1 ORDER BY 2 DESC`,[org,span]),
   pool.query(`SELECT coalesce(max(n),0)::int AS peak_rpm,coalesce(max(t),0)::bigint AS peak_tpm FROM (SELECT count(*) AS n,sum(${tok}) AS t FROM ${companyCalls} WHERE c.created_at>now()-$2::interval GROUP BY date_trunc('minute',c.created_at)) x`,[org,span])
  ]);
  res.json({range,unit,minutes,generated_at:new Date().toISOString(),buckets:buckets.rows,models:models.rows,peak:peak.rows[0]});
 });
 app.put('/api/employee-credit/team/summaries',requireCustomer,async(req,res)=>{
  const org=await requireManager(req);if(typeof req.body?.enabled!=='boolean')throw new HttpError(400,'请选择开启或关闭');
  const enabled=req.body.enabled;
  await transaction(pool,async db=>{
   await db.query('UPDATE organizations SET record_call_summaries=$2 WHERE id=$1',[org,enabled]);
   // Turning it off removes what was kept.
   const cleared=enabled?0:(await db.query('UPDATE employee_calls c SET summary=NULL FROM employee_credit_accounts a WHERE a.user_id=c.owner_id AND a.organization_id=$1 AND c.summary IS NOT NULL',[org])).rowCount;
   await audit(db,req.actor,enabled?'employee_credit.summaries_enabled':'employee_credit.summaries_disabled',org,org,{cleared});
  });
  summaryFlag.at=0;res.json({enabled});
 });
 // Raising one key's limits is how an automated pipeline gets more room without lifting them for everyone.
 // null (or an empty value) puts the key back on the platform default.
 app.post('/api/employee-credit/team/keys/:key/limits',requireCustomer,async(req,res)=>{
  const org=await requireManager(req),keyId=id(req.params.key);
  const whole=(value,label,max)=>{if(value===undefined||value===null||value==='')return null;const n=Number(value);if(!Number.isInteger(n)||n<1||n>max)throw new HttpError(400,`${label}需为 1 至 ${max} 的整数，留空则恢复默认`);return n;};
  const maxConcurrent=whole(req.body?.max_concurrent,'同时请求数',KEY_CONCURRENT_CEILING),perMinute=whole(req.body?.per_minute,'每分钟次数',KEY_PER_MINUTE_CEILING);
  const result=await transaction(pool,async db=>{
   const before=(await db.query('SELECT k.max_concurrent,k.per_minute FROM employee_api_keys k JOIN employee_credit_accounts a ON a.user_id=k.owner_id AND a.organization_id=$2 WHERE k.id=$1 AND k.revoked_at IS NULL FOR UPDATE OF k',[keyId,org])).rows[0];
   if(!before)throw new HttpError(404,'有效 Key 不存在');
   const key=(await db.query('UPDATE employee_api_keys SET max_concurrent=$2,per_minute=$3 WHERE id=$1 RETURNING id,max_concurrent,per_minute',[keyId,maxConcurrent,perMinute])).rows[0];
   await audit(db,req.actor,'employee_credit.key_limits_set',org,keyId,{before,after:{max_concurrent:maxConcurrent,per_minute:perMinute}});return key;
  });
  res.json({key:result,defaults:{max_concurrent:MAX_CONCURRENT,per_minute:PER_MINUTE}});
 });
 app.post('/api/employee-credit/team/keys/:key/revoke',requireCustomer,async(req,res)=>{
  const org=await requireManager(req),keyId=id(req.params.key);
  const result=await transaction(pool,async db=>{
   const key=(await db.query('UPDATE employee_api_keys k SET revoked_at=now() FROM employee_credit_accounts a WHERE k.id=$1 AND k.revoked_at IS NULL AND a.user_id=k.owner_id AND a.organization_id=$2 RETURNING k.id',[keyId,org])).rows[0];
   if(!key)throw new HttpError(404,'有效 Key 不存在');
   await audit(db,req.actor,'employee_credit.key_revoked_by_manager',org,keyId);return key;
  });
  res.json(result);
 });
 app.post('/api/employee-credit/team/members/:user/grant',requireCustomer,async(req,res)=>{
  const org=await requireManager(req),userId=text(req.params.user,'员工',64),raw=String(req.body?.yuan??'');
  if(!/^\d{1,4}(\.\d{1,2})?$/.test(raw)||units(raw)<=0n||units(raw)>1000n*SCALE)throw new HttpError(400,'追加金额需在 0.01 至 1000 元之间');
  const account=await transaction(pool,async db=>{
   await db.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[org]);
   await requireManager(req,db);
   if(!(await db.query("SELECT 1 FROM memberships WHERE organization_id=$1 AND user_id=$2 AND status='active'",[org,userId])).rowCount)throw new HttpError(404,'有效员工不存在');
   if((await db.query('SELECT reclaim_pending FROM employee_credit_accounts WHERE user_id=$1 FOR UPDATE',[userId])).rows[0]?.reclaim_pending)throw new HttpError(409,'上次离职的调用仍在结算，请结算完成后分配');
   await movePool(db,org,userId,'-'+raw,'quota_added');
   const row=(await db.query('INSERT INTO employee_credit_accounts(user_id,organization_id,granted_yuan) VALUES($1,$2,$3::numeric+$4::numeric) ON CONFLICT(user_id) DO UPDATE SET granted_yuan=employee_credit_accounts.granted_yuan+$4::numeric RETURNING granted_yuan,spent_yuan',[userId,org,'0',raw])).rows[0];
   await audit(db,req.actor,'employee_credit.topped_up',org,userId,{yuan:raw});return row;
  });
  res.json(account);
 });
 // Sets the total allowance: raising tops up, lowering takes back what has not been used or reserved.
 app.post('/api/employee-credit/team/members/:user/quota',requireCustomer,async(req,res)=>{
  const org=await requireManager(req),userId=text(req.params.user,'员工',64),raw=String(req.body?.yuan??'');
  if(!/^\d{1,5}(\.\d{1,2})?$/.test(raw)||units(raw)>10000n*SCALE)throw new HttpError(400,'额度需在 0 至 10000 元之间');
  const account=await transaction(pool,async db=>{
   await db.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[org]);
   await requireManager(req,db);
   if(!(await db.query("SELECT 1 FROM memberships WHERE organization_id=$1 AND user_id=$2 AND status='active'",[org,userId])).rowCount)throw new HttpError(404,'有效员工不存在');
   await db.query('INSERT INTO employee_credit_accounts(user_id,organization_id,granted_yuan) VALUES($1,$2,$3) ON CONFLICT(user_id) DO NOTHING',[userId,org,'0']);
   await db.query('SELECT user_id FROM employee_credit_accounts WHERE user_id=$1 FOR UPDATE',[userId]);
   if((await db.query('SELECT reclaim_pending FROM employee_credit_accounts WHERE user_id=$1',[userId])).rows[0]?.reclaim_pending)throw new HttpError(409,'上次离职的调用仍在结算，请结算完成后分配');
   const money=await balance(db,userId);
   if(units(raw)<units(money.spent_yuan)+units(money.held_yuan))throw new HttpError(409,'额度不能低于已用和结算中的金额');
   const delta=(await db.query('SELECT $1::numeric-$2::numeric AS delta',[money.granted_yuan,raw])).rows[0].delta;
   await movePool(db,org,userId,delta,'quota_changed');
   const row=(await db.query('UPDATE employee_credit_accounts SET granted_yuan=$2 WHERE user_id=$1 RETURNING granted_yuan,spent_yuan',[userId,raw])).rows[0];
   await audit(db,req.actor,'employee_credit.quota_set',org,userId,{before:money.granted_yuan,after:raw});return row;
  });
  res.json(account);
 });
 app.post('/api/employee-credit/team/pool',requireCustomer,async(req,res)=>{
  const org=await requireManager(req),raw=String(req.body?.yuan??'');
  if(!/^\d{1,6}(\.\d{1,2})?$/.test(raw)||units(raw)<=0n||units(raw)>100000n*SCALE)throw new HttpError(400,'新增预算需在 0.01 至 100000 元之间');
  const available=await transaction(pool,async db=>{
   await db.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[org]);
   await requireManager(req,db);
   const value=await movePool(db,org,null,raw,'budget_added');
   await audit(db,req.actor,'employee_credit.pool_budget_added',org,org,{yuan:raw});return value;
  });res.json({available_yuan:available});
 });
 const health={at:0,models:[],running:null};
 async function probeModels(){
  const [routes,paused]=await Promise.all([employeeRoutes(pool,cfg,{includePaused:true}),pool.query('SELECT model_id FROM channel_states WHERE paused')]);
  const live=new Map(routes.map(r=>[r.model.id,r])),stopped=new Set(paused.rows.map(r=>r.model_id));
  return Promise.all(OFFICIAL_MODELS.filter(model=>live.has(model.id)).map(async model=>{
   const route=live.get(model.id),checked_at=new Date().toISOString(),base={model_id:model.id,name:model.name};
   if(!route)return {...base,status:'unavailable',latency_ms:null,checked_at};
   if(stopped.has(model.id))return {...base,status:'paused',latency_ms:null,checked_at};
   const started=performance.now();
   try{
    const secret=await upstreamSecret(route,cfg);
    const response=await routeFetch(pool,upstreamFetch,model.upstreamModel,`${route.baseUrl}/chat/completions`,{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({model:model.upstreamModel,messages:[{role:'user',content:'ping'}],max_tokens:1,stream:false}),redirect:'error',signal:AbortSignal.timeout(HEALTH_TIMEOUT_MS)});
    const latency_ms=Math.round(performance.now()-started);await response.body?.cancel().catch(()=>{});
    return {...base,status:response.ok?'ok':'failed',latency_ms,checked_at};
   }catch(error){return {...base,status:'failed',latency_ms:null,error:error.name==='TimeoutError'?'timeout':'network',checked_at};}
  }));
 }
 // Platform-paid probes with max_tokens 1; never charged to an employee and never stored.
 app.get('/api/employee-credit/model-health',requireCustomer,async(req,res)=>{
  if(!await member(req))throw new HttpError(403,'当前账号不是公司员工，未开放公司额度');
  if(Date.now()-health.at>HEALTH_TTL_MS){health.running??=probeModels().then(models=>{health.models=models;health.at=Date.now();}).finally(()=>{health.running=null;});await health.running;}
  res.json({checked_at:new Date(health.at).toISOString(),refresh_seconds:HEALTH_TTL_MS/1000,models:health.models});
 });
 app.post('/api/employee-credit/model-health/refresh',requireCustomer,async(req,res)=>{
  if(!await member(req))throw new HttpError(403,'当前账号不是公司员工，未开放公司额度');
  const throttled=Date.now()-health.at<HEALTH_MIN_GAP_MS;
  if(!throttled){health.running??=probeModels().then(models=>{health.models=models;health.at=Date.now();}).finally(()=>{health.running=null;});await health.running;}
  res.json({throttled,retry_after_seconds:throttled?Math.ceil((HEALTH_MIN_GAP_MS-(Date.now()-health.at))/1000):0,checked_at:new Date(health.at).toISOString(),refresh_seconds:HEALTH_TTL_MS/1000,models:health.models});
 });
 // Company accounts read their own usage here, scoped to the company allowance (never the personal wallet).
 app.get('/api/employee-credit/usage/chart',requireCustomer,async(req,res)=>{
  await requireMember(req);res.set('Cache-Control','no-store');
  res.json(await readPersonalUsageChart(pool,req.customer.id,new Date(),{allocated:true}));
 });
 app.get('/api/employee-credit/usage/calls',requireCustomer,async(req,res)=>{await requireMember(req);res.json(await readPersonalCalls(pool,req.customer.id,req.query,{allocated:true}));});
 app.get('/api/employee-credit/usage',requireCustomer,async(req,res)=>{await requireMember(req);res.json(await readPersonalUsage(pool,req.customer.id,req.query.period||'month',{allocated:true}));});
 app.get('/api/employee-credit/status',requireCustomer,async(req,res)=>{
  const organization=await member(req);
  if(!organization)return res.json({enabled:false});
  await account(req);
  const [money,keys,calls,available,daily,period]=await Promise.all([
   balance(pool,req.customer.id),
   pool.query(`SELECT k.id,k.label,k.key_hint,k.created_at,k.revoked_at,k.model_ids,k.limit_yuan,k.max_concurrent,k.per_minute,(SELECT ${USED_ON_KEY} FROM employee_calls WHERE key_id=k.id) AS used_yuan,coalesce(u.calls,0)::int AS calls,coalesce(u.tokens,0)::bigint AS tokens,coalesce(u.yuan,0) AS yuan,u.last_call_at
    ,coalesce(u.active,0)::int AS active_calls,u.last_client,coalesce(u.calls_24h,0)::int AS calls_24h,coalesce(u.tokens_24h,0)::bigint AS tokens_24h,coalesce(p.peak,0)::int AS peak_rpm
    FROM employee_api_keys k LEFT JOIN (SELECT key_id,count(*) AS calls,sum(coalesce(input_tokens,0)+coalesce(output_tokens,0)) AS tokens,sum(coalesce(charged_yuan,0)) AS yuan,max(created_at) AS last_call_at,count(*) FILTER(WHERE status='pending' AND created_at>now()-interval '10 minutes') AS active,(array_agg(client ORDER BY created_at DESC))[1] AS last_client,count(*) FILTER(WHERE created_at>now()-interval '24 hours') AS calls_24h,coalesce(sum(coalesce(input_tokens,0)+coalesce(output_tokens,0)) FILTER(WHERE created_at>now()-interval '24 hours'),0) AS tokens_24h FROM employee_calls WHERE owner_id=$1 GROUP BY key_id) u ON u.key_id=k.id
    LEFT JOIN (SELECT key_id,max(n) AS peak FROM (SELECT key_id,count(*) AS n FROM employee_calls WHERE owner_id=$1 AND created_at>now()-interval '24 hours' GROUP BY key_id,date_trunc('minute',created_at)) x GROUP BY key_id) p ON p.key_id=k.id
    WHERE k.owner_id=$1 AND k.purpose='api' ORDER BY k.created_at DESC LIMIT 20`,[req.customer.id]),
   pool.query('SELECT c.id,k.label AS key_label,c.model_id,c.status,c.hold_yuan,c.charged_yuan,c.settlement_source,c.input_tokens,c.cached_input_tokens,c.output_tokens,c.latency_ms,c.error_code,c.client,c.created_at FROM employee_calls c JOIN employee_api_keys k ON k.id=c.key_id WHERE c.owner_id=$1 ORDER BY c.created_at DESC LIMIT 30',[req.customer.id]),
   employeeRoutes(pool,cfg),
   pool.query("SELECT to_char(created_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD') AS day,model_id,count(*)::int AS calls,coalesce(sum(charged_yuan),0) AS yuan FROM employee_calls WHERE owner_id=$1 AND created_at>=now()-interval '14 days' GROUP BY 1,2 ORDER BY 1,2",[req.customer.id]),
   pool.query("SELECT count(*)::int AS calls_30d,count(*) FILTER(WHERE status='failed')::int AS failed_30d,coalesce(sum(charged_yuan) FILTER(WHERE settled_at>=(date_trunc('month',now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai')),0) AS month_yuan FROM employee_calls WHERE owner_id=$1 AND created_at>=now()-interval '30 days'",[req.customer.id])
  ]);
  const sellPool=await resolveEmployeeMintPool(pool);
  const poolAllow=sellPool?.model_ids?.length?new Set(sellPool.model_ids):null;
  const shown=poolAllow?available.filter(r=>poolAllow.has(r.model.id)):available;
  res.json({enabled:true,...(assignedOnly?{user_id:req.customer.id}:{}),summaries_enabled:await summariesOn(pool,cfg),summary_chars:SUMMARY_CHARS,organization_id:organization.id,organization_name:organization.name,...money,base_url:cfg.origin+'/v1',model_ids:shown.map(r=>r.model.id),models:shown.map(r=>publicModel(r.model)),daily:daily.rows,...period.rows[0],key_limit:MAX_KEYS,max_output_tokens:MAX_OUTPUT,keys:keys.rows,recent_calls:calls.rows,sell_pool:sellPool?{id:sellPool.id,name:sellPool.name,kind:sellPool.kind,model_ids:sellPool.model_ids||[]}:null});
 });
 app.post('/api/employee-credit/keys',requireCustomer,async(req,res)=>{
  await requireMember(req);
  const label=text(req.body?.label,'Key 名称',50),secret='sf_emp_'+token(),b=req.body||{};
  let models=null,limit=null;
  if(b.models!==undefined&&b.models!==null){
   if(!Array.isArray(b.models)||!b.models.length||b.models.length>OFFICIAL_MODELS.length||b.models.some(m=>!OFFICIAL_MODELS.some(x=>x.id===m)))throw new HttpError(400,'请至少勾选一个可用模型');
   models=[...new Set(b.models)];
  }
  if(b.limit_yuan!==undefined&&b.limit_yuan!==null&&b.limit_yuan!==''){const raw=String(b.limit_yuan);if(!moneyPattern.test(raw)||Number(raw)<=0)throw new HttpError(400,'消费上限需为大于 0 的金额，最多两位小数');limit=raw;}
  const key=await transaction(pool,async db=>{
   await db.query('SELECT user_id FROM employee_credit_accounts WHERE user_id=$1 FOR UPDATE',[req.customer.id]);
   if(!await activeMember(db,cfg,req.customer.id))throw new HttpError(403,'当前账号不是公司员工');
   const sellPool=await resolveEmployeeMintPool(db);
   const legacy=OFFICIAL_MODELS.map(m=>m.id);
   if(sellPool?.model_ids?.length){
    if(models===null)models=[...sellPool.model_ids];
    else models=filterModelsForPool(models,sellPool,legacy);
   }
   const count=(await db.query("SELECT count(*)::int AS count FROM employee_api_keys WHERE owner_id=$1 AND revoked_at IS NULL AND purpose='api'",[req.customer.id])).rows[0].count;
   if(count>=MAX_KEYS)throw new HttpError(409,`最多保留 ${MAX_KEYS} 枚有效 Key，请先停用旧 Key`);
   const created=(await db.query('INSERT INTO employee_api_keys(owner_id,label,secret_hash,key_hint,model_ids,limit_yuan,sell_pool_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,label,key_hint,created_at,model_ids,limit_yuan,sell_pool_id',[req.customer.id,label,hash(secret),secret.slice(-6),models,limit,sellPool?.id||null])).rows[0];
   await audit(db,req.actor,'employee_credit.key_created',cfg.employeeCredit.organizationId,created.id,{models,limit_yuan:limit,sell_pool_id:sellPool?.id||null});return created;
  });
  res.status(201).json({key,secret,show_once:true});
 });
 // Account lock matches the gateway reservation lock; caps cannot race with new holds.
 const manageKey=manager=>async(req,res)=>{
  const org=manager?await requireManager(req):(await requireMember(req)).organization_id,keyId=id(req.params.key);
  const label=req.body?.label===undefined?null:text(req.body.label,'Key 名称',50),raw=req.body?.limit_yuan;
  const cap=raw===null||raw===''?null:String(raw??'');
  if(cap!==null&&(!moneyPattern.test(cap)||units(cap)<=0n))throw new HttpError(400,'消费上限需大于 0，最多两位小数；留空则共用员工额度');
  const result=await transaction(pool,async db=>{
   const target=(await db.query(`SELECT k.owner_id FROM employee_api_keys k JOIN employee_credit_accounts a ON a.user_id=k.owner_id
    JOIN memberships m ON m.user_id=k.owner_id AND m.organization_id=a.organization_id AND m.status='active'
    WHERE k.id=$1 AND a.organization_id=$2 AND ($3::text IS NULL OR k.owner_id=$3) AND k.purpose='api' AND k.revoked_at IS NULL`,[keyId,org,manager?null:req.customer.id])).rows[0];
   if(!target)throw new HttpError(404,'有效 Key 不存在');
   await db.query('SELECT user_id FROM employee_credit_accounts WHERE user_id=$1 FOR UPDATE',[target.owner_id]);
   const before=(await db.query("SELECT label,limit_yuan FROM employee_api_keys WHERE id=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now()) FOR UPDATE",[keyId])).rows[0];
   if(!before)throw new HttpError(404,'有效 Key 不存在');
   const used=(await db.query(`SELECT ${USED_ON_KEY} AS used FROM employee_calls WHERE key_id=$1`,[keyId])).rows[0].used,money=await balance(db,target.owner_id);
   if(cap!==null&&units(cap)<units(used))throw new HttpError(409,'上限不能低于已消费和调用中预留的额度');
   if(cap!==null&&units(cap)>units(used)+units(money.available_yuan))throw new HttpError(409,'上限超过员工当前可用额度，请先由管理员调整员工总额度');
   // Omitted label keeps the stored name so a cap change cannot replay a stale rename.
   const name=label??before.label,key=(await db.query('UPDATE employee_api_keys SET label=$2,limit_yuan=$3 WHERE id=$1 RETURNING id,label,limit_yuan',[keyId,name,cap])).rows[0];
   await audit(db,req.actor,'employee_credit.key_updated',org,keyId,{before,after:{label:name,limit_yuan:cap}});return key;
  });
  res.json({key:result});
 };
 app.post('/api/employee-credit/keys/:key/label',requireCustomer,async(req,res)=>{
  const {organization_id:org}=await requireMember(req),keyId=id(req.params.key),label=text(req.body?.label,'Key 名称',50);
  const key=await transaction(pool,async db=>{
   const updated=(await db.query(`UPDATE employee_api_keys SET label=$3
    WHERE id=$1 AND owner_id=$2 AND purpose='api' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now())
    RETURNING id,label,limit_yuan`,[keyId,req.customer.id,label])).rows[0];
   if(!updated)throw new HttpError(404,'有效 Key 不存在');
   await audit(db,req.actor,'employee_credit.key_renamed',org,keyId,{label});return updated;
  });
  res.json({key});
 });
 app.post('/api/employee-credit/keys/:key/manage',requireCustomer,manageKey(false));
 app.post('/api/employee-credit/team/keys/:key/manage',requireCustomer,manageKey(true));
 app.post('/api/employee-credit/keys/:key/revoke',requireCustomer,async(req,res)=>{
  const keyId=id(req.params.key);
  const result=await transaction(pool,async db=>{
   const key=(await db.query('UPDATE employee_api_keys SET revoked_at=now() WHERE id=$1 AND owner_id=$2 AND revoked_at IS NULL RETURNING id',[keyId,req.customer.id])).rows[0];
   if(!key)throw new HttpError(404,'有效 Key 不存在');
   await audit(db,req.actor,'employee_credit.key_revoked',cfg.employeeCredit.organizationId,keyId);return key;
  });
  res.json(result);
 });
}

/** Must be mounted before the app-wide 16 KB JSON parser; agent requests carry whole conversations and tool schemas. */
export function employeeInferenceRoutes(app,pool,cfg,upstreamFetch=fetch,gate=createGate(),seat=createSeatGate(),backend=null){
 const calls=backend?.table||'employee_calls';
 const isEmployee=req=>backend?backend.matches(req):keyPattern.test(req.get('authorization')||'');
 app.use('/v1',(req,res,next)=>{req.requestId='req_'+token().slice(0,24);res.set('X-Semifly-Request-Id',req.requestId);next();});
 const json=express.json({limit:MAX_BODY});
 const parser=(req,res,next)=>json(req,res,err=>next(err?.type==='entity.too.large'?new HttpError(413,`请求内容超过 ${MAX_BODY.toUpperCase()}，请在智能体中新开对话或压缩上下文后重试`):err));
 async function authenticate(req){
  if(backend){
   const key=await backend.authenticate(req);
   key.effective_model_ids=await effectiveModelIds(pool,key);
   return key;
  }
  if(!enabled(cfg))throw new HttpError(503,'公司额度尚未开放');
  const secret=keyPattern.exec(req.get('authorization'))[1];
  const key=(await pool.query(`SELECT k.id AS key_id,k.owner_id,k.model_ids,k.limit_yuan,k.max_concurrent,k.per_minute,k.purpose,k.sell_pool_id,m.organization_id FROM employee_api_keys k JOIN "user" u ON u.id=k.owner_id
   JOIN memberships m ON m.user_id=k.owner_id AND m.organization_id=$2 AND m.status='active'
   WHERE k.secret_hash=$1 AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at>now()) AND (u."emailVerified" OR u."phoneOnly") AND NOT coalesce(u.disabled,false)`,[hash(secret),cfg.employeeCredit.organizationId])).rows[0];
  if(!key)throw new HttpError(401,'平台 Key 无效或已停用');
  key.effective_model_ids=await effectiveModelIds(pool,key);
  req.employeeAuth=key;
  return key;
 }
 async function limit(key,res){
  const keyId=key.key_id,perMinute=key.per_minute??PER_MINUTE;
  // Per key, not per IP: a whole office usually shares one egress address. RPM stays an abuse floor (item 5).
  const count=(await pool.query("INSERT INTO request_limits(key,count,expires_at) VALUES($1,1,now()+interval '1 minute') ON CONFLICT(key) DO UPDATE SET count=CASE WHEN request_limits.expires_at<now() THEN 1 ELSE request_limits.count+1 END,expires_at=CASE WHEN request_limits.expires_at<now() THEN now()+interval '1 minute' ELSE request_limits.expires_at END RETURNING count",[hash('employee-v1|'+keyId)])).rows[0].count;
  if(count>perMinute){res.set('Retry-After','60');throw Object.assign(new HttpError(429,`请求过于频繁：这把 Key 每分钟最多 ${perMinute} 次`,'rate_limit_exceeded'),{layer:'key'});}
 }
 const fail=(callId,code,started,detail=null)=>pool.query(`UPDATE ${calls} SET status='failed',error_code=$2,latency_ms=$3,error_detail=$4,finished_at=now() WHERE id=$1 AND status='pending'`,[callId,code,Math.round(performance.now()-started),detail?String(detail).slice(0,300):null]);
 /** Charges the official price as soon as usage is known; without usage the hold stays until a bill arrives. */
 async function answered(call,requestId,usage,started){
  const latency=Math.round(performance.now()-started);
  call.slot?.settle(usage);call.seatSlot?.settle(usage);
  if(backend)return backend.answered(call,requestId,usage,started);
  // An official standby line has no KerAPI log to settle from later; without usage the call is free (docs/14-gateway-settings.md F5).
  if(!usage&&call.official){await pool.query(`UPDATE ${calls} SET status='settled',upstream_request_id=$2,latency_ms=$3,charged_yuan=0,actual_yuan=NULL,settlement_source='official_unmetered',finished_at=now(),settled_at=now() WHERE id=$1 AND status='pending'`,[call.id,requestId,latency]);return;}
  if(!usage){await pool.query(`UPDATE ${calls} SET status='awaiting_bill',upstream_request_id=$2,latency_ms=$3,finished_at=now() WHERE id=$1 AND status='pending'`,[call.id,requestId,latency]);return;}
  const amount=holdYuan(call.rates,usage,call.multiplier);
  await transaction(pool,async db=>{
   const account=(await db.query('SELECT granted_yuan-spent_yuan AS remaining FROM employee_credit_accounts WHERE user_id=$1 FOR UPDATE',[call.ownerId])).rows[0];
   // Never overdrawn, even when real usage exceeds the pre-call bound; actual_yuan keeps the true price.
   const charged=(await db.query(`UPDATE ${calls} SET status='settled',upstream_request_id=$2,input_tokens=$3,cached_input_tokens=$4,output_tokens=$5,actual_yuan=$6::numeric,charged_yuan=LEAST($6::numeric,$7::numeric),settlement_source='official_price',latency_ms=$8,finished_at=now(),settled_at=now() WHERE id=$1 AND status='pending' RETURNING charged_yuan`,
    [call.id,requestId,usage.input,usage.cached,usage.output,amount,account.remaining,latency])).rows[0];
   if(charged)await db.query('UPDATE employee_credit_accounts SET spent_yuan=spent_yuan+$2 WHERE user_id=$1',[call.ownerId,charged.charged_yuan]);
  });
 }
 app.get('/v1/models',(req,res,next)=>isEmployee(req)?next():next('route'),async(req,res)=>{
  const key=await authenticate(req);
  const listed=await listedIds(pool);
  const allow=key.effective_model_ids;
  res.json({object:'list',data:(await (backend?backend.routes():employeeRoutes(pool,cfg))).filter(r=>!listed||listed.has(r.model.id)).filter(r=>modelAllowed(allow,r.model.id))
   // name, tags and capabilities are our additions; OpenAI clients ignore fields they do not know.
   .map(r=>({id:r.model.id,object:'model',owned_by:'semifly',name:r.model.name,tags:capabilityTags(r.model),capabilities:publicCapabilities(r.model,MAX_OUTPUT)}))});
 });
 app.post('/v1/chat/completions',(req,res,next)=>isEmployee(req)?parser(req,res,next):next('route'),async(req,res)=>{
  const abort=new AbortController();
  let slot,seatSlot,totalTimer,idleTimer,response,upstreamStarted=false;
  const freeSlots=()=>{const action=upstreamStarted?'release':'cancel';seatSlot?.[action]();slot?.[action]();};
  const disconnected=()=>{if(!res.writableEnded)abort.abort();freeSlots();};
  res.once('close',disconnected);
  try{
  if(res.destroyed)return;
  const key=await authenticate(req);
  await limit(key,res);
  const origin=callClient(name=>req.get(name));
  let shaped;try{shaped=employeeRequest(req.body);}catch(e){if(e instanceof HttpError&&e.status===400){const rejected=recordProfile(pool,origin,req.body,e.message);!backend&&key.purpose!=='compare'&&captureHook?.(key.key_id,rejected,origin,e.message);}throw e;}
  const {model:requestedModel,payload,stream,input,output}=shaped,signature=recordProfile(pool,origin,req.body);
  const modelId=requestedModel.id;
  !backend&&key.purpose!=='compare'&&captureHook?.(key.key_id,signature,origin,null);
  if(!modelAllowed(key.effective_model_ids,modelId))throw new HttpError(403,`这把 Key 只能调用：${(key.effective_model_ids||[]).join('、')}`,'model_not_allowed');
  const listed=await listedIds(pool);
  if(listed&&!listed.has(modelId))throw new HttpError(503,'这个模型暂未开放','model_unavailable');
  const route=(await (backend?backend.routes():employeeRoutes(pool,cfg))).find(r=>r.model.id===modelId);
  if(!route)throw new HttpError(503,'这个模型暂时不可用','model_unavailable');
  const model=Object.freeze({...route.model,rates:Object.freeze({...route.model.rates}),multiplier:effectiveMultiplier(route.model,new Date(),cfg.employeeCredit?.holidays)});
  // Company/org gates (C6/C10) then person seat TPM (items 5–6). Slots free when the response closes.
  const estimate=estimateTokens(input),admittedTokens=estimate+output;
  const limits=await gatewayLimits(pool,key.organization_id);
  if(abort.signal.aborted)return;
  try{slot=gate.admit(key.organization_id??key.account_id,admittedTokens,limits);}catch(e){if(e.retryAfter)res.set('Retry-After',String(e.retryAfter));throw e;}
  try{seatSlot=seat.admit(key.owner_id,admittedTokens,SEAT_TPM);}catch(e){if(e.retryAfter)res.set('Retry-After',String(e.retryAfter));throw e;}
  const {multiplier}=model,hold=holdYuan(model.rates,{input,output},multiplier);
  const summary=!backend&&key.purpose!=='compare'&&await summariesOn(pool,cfg)?callSummary(req.body.messages):null;
  if(abort.signal.aborted)return;
  const callId=await (backend?backend.reserve({key,model,route,hold,origin}):transaction(pool,async db=>{
   // The row lock serialises reservations so concurrent calls cannot overspend.
   await db.query('SELECT user_id FROM employee_credit_accounts WHERE user_id=$1 FOR UPDATE',[key.owner_id]);
   if(!await activeMember(db,cfg,key.owner_id))throw new HttpError(403,'当前账号不是公司员工');
   const currentKey=(await db.query('SELECT limit_yuan,revoked_at,expires_at FROM employee_api_keys WHERE id=$1',[key.key_id])).rows[0];
   if(!currentKey||currentKey.revoked_at||(currentKey.expires_at&&new Date(currentKey.expires_at)<=new Date()))throw new HttpError(401,'Key 已失效');
   key.limit_yuan=currentKey.limit_yuan;
   const money=await balance(db,key.owner_id);
   const active=(await db.query(`SELECT count(*)::int AS count FROM ${calls} WHERE owner_id=$1 AND status='pending' AND created_at>now()-interval '${STALE_PENDING}'`,[key.owner_id])).rows[0].count;
   // Concurrent slots are counted per person across all keys (item 6); this key's setting is the cap while it is in use.
   const concurrent=key.max_concurrent??MAX_CONCURRENT;
   if(active>=concurrent){res.set('Retry-After','5');throw Object.assign(new HttpError(429,`同时最多 ${concurrent} 个请求（你名下所有 Key 合计）`,'concurrency_limit_exceeded'),{layer:'person'});}
   if(units(money.available_yuan<0?0:money.available_yuan)<units(hold))throw new HttpError(402,'公司额度不足以覆盖这次调用的上限，可调小 max_tokens');
   if(key.limit_yuan!==null){const used=(await db.query(`SELECT ${USED_ON_KEY} AS used FROM ${calls} WHERE key_id=$1`,[key.key_id])).rows[0].used;if(units(used)+units(hold)>units(key.limit_yuan))throw new HttpError(402,`这把 Key 已接近消费上限 ¥${Number(key.limit_yuan)}（已用 ¥${Number(used).toFixed(4)}），可调小 max_tokens 或换一把 Key`,'key_limit_reached');}
   // gateway_instance: a restart releases the calls this process leaves open (gateway-instance.mjs).
   // estimated_input_tokens: used for channel fee when KerAPI's log says it charged nothing (H6 / #15).
   return (await db.query(`INSERT INTO ${calls}(key_id,owner_id,model_id,credential_id,upstream,price_snapshot,status,hold_yuan,estimated_input_tokens,client,client_detail,summary,profile_signature,gateway_instance) VALUES($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9,$10,$11,$12,$13) RETURNING id`,[key.key_id,key.owner_id,model.id,route.credentialId,model.upstream,{...model.rates,multiplier,credit_multiplier:model.creditMultiplier??1},hold,estimate,origin.client,origin.detail,summary,signature,GATEWAY_INSTANCE])).rows[0].id;
  // Refused here (balance, key cap, this person's own limit): the call never reaches KerAPI, so it uses no tokens.
  }));
  const call={id:callId,ownerId:key.owner_id,rates:model.rates,multiplier,slot,seatSlot};
  const started=performance.now();
  if(abort.signal.aborted){await fail(callId,'CLIENT_CLOSED',started);return;}
  const totalMs=cfg.employeeCredit?.timeouts?.total??UPSTREAM_TIMEOUT_MS,idleMs=cfg.employeeCredit?.timeouts?.idle??UPSTREAM_IDLE_MS;
  // cut: which of our own limits ended the upstream request ('idle' or 'total'); null while neither has.
  const limitHit=new AbortController(),signal=AbortSignal.any([abort.signal,limitHit.signal]);let cut=null;
  const stop=kind=>{cut??=kind;limitHit.abort(Object.assign(new Error('upstream '+kind+' timeout'),{name:'TimeoutError'}));};
  totalTimer=setTimeout(()=>stop('total'),totalMs);
  // Called whenever the upstream shows life. Streams only: a non-streamed reply is silent until it is complete.
  const touch=()=>{if(!stream)return;clearTimeout(idleTimer);idleTimer=setTimeout(()=>stop('idle'),idleMs);};
  const timeoutText=()=>cut==='idle'?`上游连续 ${Math.round(idleMs/1000)} 秒没有输出，已中断`:`这次请求超过了 ${Math.round(totalMs/60000)} 分钟的时长上限，已中断`;
  touch();
  let upstreamKey,used=route;
  const candidates=[route,...(route.fallbacks||[])];
  for(let i=0;i<candidates.length;i++){
  const candidate=candidates[i],last=i===candidates.length-1;
  try{
   signal.throwIfAborted();
   upstreamKey=await upstreamSecret(candidate,cfg);
   signal.throwIfAborted();
   const upstreamModel=candidate.upstreamModel||candidate.model.upstreamModel;
   response=await routeFetch(pool,(...args)=>{signal.throwIfAborted();upstreamStarted=true;return upstreamFetch(...args);},upstreamModel,`${candidate.baseUrl}/chat/completions`,{method:'POST',headers:{Authorization:'Bearer '+upstreamKey,'Content-Type':'application/json'},body:JSON.stringify({...payload,model:upstreamModel}),redirect:'error',signal});
  }catch(error){
   if(!last&&!cut&&error.name!=='TimeoutError'&&!abort.signal.aborted){console.warn(JSON.stringify({event:'upstream_failover',call:callId,from:candidate.credentialId,reason:error.name}));continue;}
   const timedOut=Boolean(cut)||error.name==='TimeoutError',clientGone=!timedOut&&abort.signal.aborted;
   // The caller hung up before the upstream answered: not an upstream failure, and KerAPI bills nothing for it.
   await fail(callId,cut==='idle'?'UPSTREAM_IDLE_TIMEOUT':timedOut?'UPSTREAM_TIMEOUT':clientGone?'CLIENT_CLOSED':'UPSTREAM_FAILED',started,String(error.cause?.code||error.cause?.message||error.message||error.name).replaceAll(upstreamKey||'\u0000','[REDACTED]'));
   if(timedOut)throw new HttpError(504,timeoutText()+'；本次未扣额度','upstream_timeout');
   throw new HttpError(502,'上游调用失败；本次未扣额度');
  }
  // Nothing has been sent to the caller yet, so trying the next line is invisible to it (owner decision 2026-11-12,
  // docs/14-gateway-settings.md F4): a key refused (401/403), rate-limited (429) or failing (5xx). Timeouts never switch.
  if(!last&&([401,403,429].includes(response.status)||response.status>=500)){await response.body?.cancel().catch(()=>{});console.warn(JSON.stringify({event:'upstream_failover',call:callId,from:candidate.credentialId,reason:'http_'+response.status}));continue;}
  used=candidate;break;
  }
  if(used!==route)await pool.query(`UPDATE ${calls} SET credential_id=$2 WHERE id=$1`,[callId,used.credentialId]);
  call.official=Boolean(used.official);
  const requestId=String(response.headers.get('x-request-id')||response.headers.get('x-oneapi-request-id')||'').slice(0,120)||null;
  if(!response.ok){
   const raw=(await response.text().catch(()=>'')).slice(0,4000);
   let message='';try{const m=JSON.parse(raw)?.error?.message;if(typeof m==='string')message=m.replaceAll(upstreamKey,'[REDACTED]').slice(0,500);}catch{}
   await fail(callId,'UPSTREAM_HTTP_'+response.status,started,message||raw.replaceAll(upstreamKey,'[REDACTED]').slice(0,300)||null);
   if(response.status===429){
    // KerAPI's own limit (20 million tokens a minute for the whole platform), not this caller's quota.
    const wait=Number(response.headers.get('retry-after'));res.set('Retry-After',String(Number.isInteger(wait)&&wait>=1&&wait<=60?wait:5));
    throw Object.assign(new HttpError(429,`上游 KerAPI 繁忙（限流），不是你的额度问题，请稍后重试${message?'。上游说明：'+message:''}；本次未扣额度`,'upstream_rate_limited'),{layer:'upstream'});
   }
   throw new HttpError(response.status>=400&&response.status<500?response.status:502,`上游返回 HTTP ${response.status}${message?'：'+message:''}；本次未扣额度`);
  }
  res.set('X-Semifly-Call-Id',callId);
  // Kept while the answer is still coming: if this process stops midway, the call settles from KerAPI's log (D6).
  if(requestId)await pool.query(`UPDATE ${calls} SET upstream_request_id=$2 WHERE id=$1 AND status='pending'`,[callId,requestId]).catch(()=>{
   console.error(JSON.stringify({event:'call_request_id_save_failed',call:callId}));
  });
  if(!stream){
   let result;
   try{result=await response.json();}
   catch{
    await answered(call,requestId,null,started);
    // The upstream had started answering, so it may bill us: the call waits for the supplier's log instead of being free.
    if(cut){await pool.query(`UPDATE ${calls} SET error_code=$2 WHERE id=$1`,[call.id,'UPSTREAM_TIMEOUT']);throw new HttpError(504,timeoutText(),'upstream_timeout');}
    if(abort.signal.aborted){await pool.query(`UPDATE ${calls} SET error_code=$2 WHERE id=$1`,[call.id,'CLIENT_CLOSED']);throw new HttpError(499,'客户端已断开','client_closed');}
    throw new HttpError(502,'上游响应格式异常','upstream_bad_response');
   }
   // A reply the output guard cut short has no reliable usage; billing waits for the supplier's own log.
   await answered(call,requestId,response.headers.get('x-semifly-guard-cut')?null:usageFrom(result.usage),started);
   return res.json(result);
  }
  res.status(200).set({'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache','X-Accel-Buffering':'no'});res.flushHeaders();
  const decoder=new TextDecoder(),reader=response.body.getReader();let tail='',usage=null;
  const cancelReader=()=>{reader.cancel().catch(()=>{});};
  signal.addEventListener('abort',cancelReader,{once:true});
  const inspect=line=>{if(!line.startsWith('data:')||!line.includes('"usage"'))return;try{const seen=usageFrom(JSON.parse(line.slice(5)).usage);if(seen)usage=seen;}catch{}};
  try{
   signal.throwIfAborted();
   while(true){
    touch();
    const {done,value}=await reader.read();
    if(done)break;
    const lines=(tail+decoder.decode(value,{stream:true})).split('\n');tail=lines.pop();if(tail.length>1048576)tail='';
    lines.forEach(inspect);
    signal.throwIfAborted();
    if(!res.write(value))await once(res,'drain',{signal});
    if(res.destroyed)break;
   }
   inspect(tail);
  }catch{/* A dropped stream may still be billed, so it keeps the hold below. */}
  finally{
   signal.removeEventListener('abort',cancelReader);
   clearTimeout(totalTimer);clearTimeout(idleTimer);
   await reader.cancel().catch(()=>{});
   try{
    await answered(call,requestId,usage,started);
    if(!cut&&abort.signal.aborted)await pool.query(`UPDATE ${calls} SET error_code=$2 WHERE id=$1`,[call.id,'CLIENT_CLOSED']).catch(()=>{});
    if(cut){
     await pool.query(`UPDATE ${calls} SET error_code=$2 WHERE id=$1`,[call.id,cut==='idle'?'UPSTREAM_IDLE_TIMEOUT':'UPSTREAM_TIMEOUT']).catch(()=>{});
     if(!res.destroyed)res.write(`data: ${JSON.stringify({error:{message:timeoutText(),type:'server_error',code:'upstream_timeout',request_id:req.requestId||null}})}\n\n`);
    }
   }finally{
    if(!res.destroyed){
     if(signal.aborted&&res.writableNeedDrain)res.destroy();
     else res.end();
    }
   }
  }
  }finally{
   clearTimeout(totalTimer);clearTimeout(idleTimer);
   res.off('close',disconnected);
   abort.abort();
   freeSlots();
   if(response?.body&&!response.body.locked)await response.body.cancel().catch(()=>{});
  }
 });
}

/** Price of what KerAPI's log says a call used, at the official rates recorded on the call; null when the log has no usable counts. */
export function officialFromLog(snapshot,evidence){
 const n=v=>{const x=Number(v);return Number.isSafeInteger(x)&&x>=0?x:null;};
 const input=n(evidence?.input_tokens),output=n(evidence?.output_tokens),cached=n(evidence?.cached_input_tokens??0);
 if(input===null||output===null||cached===null||cached>input||!snapshot?.input||!snapshot?.output)return null;
 return holdYuan(snapshot,{input,cached,output},Number(snapshot.multiplier)||1);
}
// KerAPI writes a log line for failed requests too (type 5, quota 0): it charged us nothing for them.
const freeOnKerapi=e=>String(e?.type)==='5'||(Number(e?.quota)===0&&!(Number(e?.amount)>0));

/**
 * Settles calls whose response carried no usage. Safe to repeat. Rules (docs/14-gateway-settings.md D4/H6/H7):
 *  - KerAPI's log has the call: charge its token counts at the official price; if KerAPI charged nothing, charge the
 *    platform channel fee on submitted tokens (owner decision 2026-11-13, #15).
 *  - The gateway itself stopped before the upstream answered (restart while the call was open, so no request ID): not charged.
 *  - The gateway stopped while the answer was coming (GATEWAY_INTERRUPTED or STALE_PENDING) and KerAPI never logged it: not charged.
 *  - Otherwise, after 24 hours with a request ID still unmatched: charge the hold (H7, owner decided 2026-11-12).
 */
export async function settleEmployeeCalls(pool){
 await pool.query("UPDATE employee_api_keys SET revoked_at=now() WHERE purpose='compare' AND revoked_at IS NULL AND expires_at<=now()");
 await pool.query("UPDATE employee_calls SET summary=NULL WHERE summary IS NOT NULL AND created_at<now()-interval '30 days'");
 // Open past the longest possible request, so the process that served it is gone. Without a request ID the upstream never answered.
 await pool.query(`UPDATE employee_calls SET status='failed',finished_at=coalesce(finished_at,now()),error_code='GATEWAY_INTERRUPTED' WHERE upstream_request_id IS NULL AND (status='pending' AND created_at<now()-interval '${STALE_PENDING}' OR status='awaiting_bill' AND error_code='STALE_PENDING')`);
 await pool.query(`UPDATE employee_calls SET status='awaiting_bill',finished_at=now(),error_code='STALE_PENDING' WHERE status='pending' AND created_at<now()-interval '${STALE_PENDING}'`);
 const logged=(await pool.query(`SELECT c.id,c.owner_id,c.price_snapshot,c.estimated_input_tokens,r.evidence FROM employee_calls c JOIN supplier_usage_records r ON r.credential_id=c.credential_id AND r.request_id=c.upstream_request_id
  WHERE c.status='awaiting_bill' ORDER BY c.created_at LIMIT 1000`)).rows;
 const billed=[];
 for(const r of logged){
  if(freeOnKerapi(r.evidence)){
   const fromLog=tokens(r.evidence?.input_tokens),submitted=fromLog??(Number.isSafeInteger(r.estimated_input_tokens)&&r.estimated_input_tokens>=0?r.estimated_input_tokens:0);
   billed.push({id:r.id,owner_id:r.owner_id,amount:channelFeeYuan(submitted),source:'supplier_free',input_tokens:submitted||null});
   continue;
  }
  const official=officialFromLog(r.price_snapshot,r.evidence);
  if(official!==null)billed.push({id:r.id,owner_id:r.owner_id,amount:official,source:'supplier_tokens'});
  // A log line with an amount but no token counts: charge what KerAPI charged.
  else if(r.evidence?.currency==='CNY'&&decimalPattern.test(r.evidence?.amount||''))billed.push({id:r.id,owner_id:r.owner_id,amount:r.evidence.amount,source:'supplier_log'});
 }
 const unbilled=(await pool.query(`SELECT id,owner_id,hold_yuan AS amount FROM employee_calls WHERE status='awaiting_bill' AND created_at<now()-interval '${BILL_GRACE}' AND error_code IS DISTINCT FROM 'GATEWAY_INTERRUPTED' AND error_code IS DISTINCT FROM 'STALE_PENDING' ORDER BY created_at LIMIT 1000`)).rows;
 const billedIds=new Set(billed.map(r=>r.id));
 const work=[...billed,...unbilled.filter(r=>!billedIds.has(r.id)).map(r=>({...r,source:'hold_fallback'}))];
 let settled=0;
 for(const row of work){
  await transaction(pool,async db=>{
   const account=(await db.query('SELECT granted_yuan-spent_yuan AS remaining FROM employee_credit_accounts WHERE user_id=$1 FOR UPDATE',[row.owner_id])).rows[0];
   // A registered rate below the real price can exceed the hold; the employee is never overdrawn.
   const charged=(await db.query("UPDATE employee_calls SET status='settled',actual_yuan=$2::numeric,charged_yuan=LEAST($2::numeric,$3::numeric),settlement_source=$4,input_tokens=coalesce($5,input_tokens),settled_at=now() WHERE id=$1 AND status='awaiting_bill' RETURNING charged_yuan",[row.id,row.amount,account.remaining,row.source,row.input_tokens??null])).rows[0];
   if(charged){await db.query('UPDATE employee_credit_accounts SET spent_yuan=spent_yuan+$2 WHERE user_id=$1',[row.owner_id,charged.charged_yuan]);settled++;}
  });
 }
 // Interrupted by the gateway and still not in KerAPI's log after the grace period: the employee is not charged.
 await pool.query(`UPDATE employee_calls c SET status='failed' WHERE c.status='awaiting_bill' AND c.error_code IN ('GATEWAY_INTERRUPTED','STALE_PENDING') AND c.created_at<now()-interval '${BILL_GRACE}'
  AND NOT EXISTS(SELECT 1 FROM supplier_usage_records r WHERE r.credential_id=c.credential_id AND r.request_id=c.upstream_request_id)`);
 await reclaimSettledCredit(pool);
 return {settled};
}
