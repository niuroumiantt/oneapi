import {refundRecovery} from './payments.mjs';
import { generateNextVipStatement } from './vip-statements.mjs';
import {syncAliyun} from './aliyun-readonly.mjs';
import {wechatpayClient,wechatBillsConfigured} from './wechatpay.mjs';
import {syncDueWechatBills} from './wechat-bills.mjs';
import {alipayClient} from './alipay.mjs';
import {syncDueAlipayBills} from './alipay-bills.mjs';
import {settleCustomerCalls} from './customer-credit.mjs';
import {expirePackGifts} from './pack-ledger.mjs';
import { settleEmployeeCalls } from './employee-credit.mjs';
import {syncKerapi} from './usage-reconciliation.mjs';
import {vault} from './core.mjs';
import { runKeyWatch, WATCH_INTERVAL_MS } from './key-watch.mjs';
import { runOfficialPriceWatch, PRICE_WATCH_INTERVAL_MS } from './official-price-watch.mjs';
import { syncMarketListingFromMounts } from './model-listing.mjs';
import pg from 'pg';
import { queueNextVipNotice } from './vip-notifications.mjs';
import { config } from './core.mjs';
import { createApp } from './app.mjs';
import { heartbeat,markStopped,releaseInterruptedCalls,HEARTBEAT_MS } from './gateway-instance.mjs';
const cfg=config(),pool=new pg.Pool({connectionString:cfg.databaseURL,max:10,connectionTimeoutMillis:5000,idleTimeoutMillis:30000});
// Idle client errors must not become unhandled events; never log connection/error details.
pool.on('error',()=>console.error(JSON.stringify({event:'db_pool_error'})));
const {app,mail}=createApp(pool,cfg);await pool.query('SELECT 1');
// Register this process and release calls a stopped one left open, before taking new calls (docs/14-gateway-settings.md C4, D6).
const lifeline=async()=>{try{await heartbeat(pool);const r=await releaseInterruptedCalls(pool);if(r.released)console.log(JSON.stringify({event:'gateway_interrupted_calls_released',...r}));}catch(e){console.error('gateway_heartbeat_unavailable',String(e?.message||e).slice(0,200));}};
await heartbeat(pool);await lifeline();const lifelineWorker=setInterval(lifeline,HEARTBEAT_MS);
// 模型广场 listed 跟随上游 Key 活挂载；进程起来先对齐一次，不等 key-watch。
try{const market=await syncMarketListingFromMounts(pool);console.log(JSON.stringify({event:'market_listing_sync',...market}));}catch(e){console.error('market_listing_sync_unavailable',String(e?.message||e).slice(0,200));}
const server=app.listen(cfg.port,'0.0.0.0',()=>console.log(JSON.stringify({event:'identity_ready',port:cfg.port,mail_configured:mail.ready,source:cfg.source})));
let sending=false;
const worker=setInterval(async()=>{if(sending)return;sending=true;try{for(let i=0;i<5&&await queueNextVipNotice(pool,cfg,mail);i++);for(let i=0;i<5&&await mail.drain();i++);}catch{console.error('mail_worker_unavailable');}finally{sending=false;}},3000);
const cleanup=setInterval(async()=>{try{await pool.query("DELETE FROM staff_oidc_states WHERE expires_at<now(); DELETE FROM staff_sessions WHERE expires_at<now(); DELETE FROM request_limits WHERE expires_at<now()-interval '1 hour'; UPDATE mail_outbox SET payload=NULL,status='failed',error_code='EXPIRED' WHERE expires_at<now() AND status IN ('pending','sending','failed') AND payload IS NOT NULL;");await expirePackGifts(pool);}catch{console.error('cleanup_unavailable');}},600000);
let syncingUsage=false;
const usageWorker=setInterval(async()=>{if(syncingUsage||!process.env.SUPPLIER_LAB_SECRET)return;syncingUsage=true;try{const keys=(await pool.query("SELECT DISTINCT ON (credential_fingerprint) id FROM supplier_lab_credentials WHERE disabled_at IS NULL AND base_url IN ('https://kerapi.cn','https://kerapi.cn/v1') ORDER BY credential_fingerprint,priority,created_at LIMIT 20")).rows;for(const key of keys){try{await syncKerapi(pool,vault(process.env.SUPPLIER_LAB_SECRET),key.id,{kind:'system',id:'kerapi-usage-sync'})}catch{console.error('supplier_usage_sync_unavailable')}}await settleEmployeeCalls(pool);await settleCustomerCalls(pool)}catch{console.error('supplier_usage_worker_unavailable')}finally{syncingUsage=false}},300000);
// Key watch: what each purchase key really serves, every 30 minutes (first run 2 minutes after start).
let watching=false;const watchOnce=async()=>{if(watching||!process.env.SUPPLIER_LAB_SECRET)return;watching=true;try{const r=await runKeyWatch(pool,{box:vault(process.env.SUPPLIER_LAB_SECRET),mail});console.log(JSON.stringify({event:'key_watch',new_events:r.new_events,events:r.events,mailed:r.mailed}));}catch(e){console.error('key_watch_unavailable',String(e?.message||e).slice(0,200));}finally{watching=false;}};
const watchStart=setTimeout(watchOnce,120000),watchWorker=setInterval(watchOnce,WATCH_INTERVAL_MS);
// Official price watch: scrape vendor pricing pages ~every 6 hours (first run 5 minutes after start). Never writes the catalog.
let priceWatching=false;const priceWatchOnce=async()=>{if(priceWatching)return;priceWatching=true;try{const r=await runOfficialPriceWatch(pool,{trigger:'schedule'});console.log(JSON.stringify({event:'official_price_watch',run_id:r.run_id,match:r.match,price_diff:r.price_diff,fetch_failed:r.fetch_failed,page_changed:r.page_changed}));}catch(e){console.error('official_price_watch_unavailable',String(e?.message||e).slice(0,200));}finally{priceWatching=false;}};
const priceWatchStart=setTimeout(priceWatchOnce,300000),priceWatchWorker=setInterval(priceWatchOnce,PRICE_WATCH_INTERVAL_MS);
// Daily statements become available the following morning; retry/backfill every hour.
const billClient=cfg.alipay?.enabled?alipayClient(cfg.alipay):null;const wxBillClient=wechatBillsConfigured(cfg.wechat)?wechatpayClient(cfg.wechat):null;let syncingBills=false;
const billOnce=async()=>{if(syncingBills)return;syncingBills=true;try{if(billClient)await syncDueAlipayBills(pool,billClient);}catch{console.error('alipay_bill_sync_unavailable');}try{await syncDueWechatBills(pool,wxBillClient);}catch{console.error('wechat_bill_sync_unavailable');}finally{syncingBills=false;}};
const billStart=setTimeout(billOnce,60000),billWorker=setInterval(billOnce,3600000);
const recoverRefunds=refundRecovery(cfg,pool,{
 alipay:billClient,
 wechat:cfg.wechat?.enabled||cfg.wechat?.pilotEnabled?wxBillClient:null
});
let recoveringRefunds=false;
const refundWorker=setInterval(async()=>{
 if(recoveringRefunds)return;
 recoveringRefunds=true;
 try{await recoverRefunds();}
 catch(e){console.error(JSON.stringify({event:'refund_worker_unavailable',code:e.code||e.name}));}
 finally{recoveringRefunds=false;}
},60000);
// The persisted attempt time makes restart and multiple workers reuse the same six-hour cadence.
let syncingCloud=false;const cloudOnce=async()=>{if(syncingCloud||!process.env.SUPPLIER_LAB_SECRET)return;syncingCloud=true;try{await syncAliyun(pool,vault(process.env.SUPPLIER_LAB_SECRET),{scheduled:true})}catch{console.error('aliyun_sync_unavailable')}finally{syncingCloud=false}};
const cloudStart=setTimeout(cloudOnce,90000),cloudWorker=setInterval(cloudOnce,60000);
// Beijing calendar months. Durable inbox/PDF revisions survive restarts; catch up after downtime.
let makingVipStatements=false;
const vipStatementOnce=async()=>{if(makingVipStatements||!cfg.cw.enabled)return;makingVipStatements=true;try{for(let i=0;i<10&&await generateNextVipStatement(pool);i++);}catch{console.error('vip_monthly_statement_unavailable');}finally{makingVipStatements=false;}};
const vipStatementStart=setTimeout(vipStatementOnce,15000),vipStatementWorker=setInterval(vipStatementOnce,60000);
// A stopping process serves its open calls for at most 20 seconds, less than gateway-instance.mjs GONE_AFTER.
for(const signal of ['SIGTERM' ,'SIGINT'])process.on(signal,()=>{clearTimeout(vipStatementStart);clearInterval(vipStatementWorker);clearTimeout(cloudStart);clearInterval(cloudWorker);clearTimeout(billStart);clearInterval(billWorker);clearInterval(refundWorker);clearInterval(lifelineWorker);clearInterval(worker);clearInterval(cleanup);clearInterval(usageWorker);clearTimeout(watchStart);clearInterval(watchWorker);clearTimeout(priceWatchStart);clearInterval(priceWatchWorker);server.close(async()=>{await markStopped(pool).catch(()=>{});await pool.end();process.exit(0);});setTimeout(()=>process.exit(1),20000).unref();});
