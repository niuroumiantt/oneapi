// Local-only: open the gateway console without company OIDC.
// Uses your local Postgres; binds 127.0.0.1 only. Do not expose or deploy.
import express from 'express';
import pg from 'pg';
import { createApp } from '../../server/src/app.mjs';
import { migrate } from '../../server/src/migrate.mjs';
import { config } from '../../server/src/core.mjs';
import { createGate } from '../../server/src/gateway-limits.mjs';
import { gatewayConsoleRoutes } from '../../server/src/gateway-console.mjs';

const port=Number(process.env.LOCAL_GATEWAY_PORT||4190);
const origin=`http://127.0.0.1:${port}`;
const database=process.env.LOCAL_GATEWAY_DATABASE_URL||process.env.DATABASE_URL;
if(!database)throw Error('先 export DATABASE_URL（或 LOCAL_GATEWAY_DATABASE_URL）指向本机库，例如 postgresql://m5@127.0.0.1:5432/oneapi_local');
const host=new URL(database).hostname;
if(!['127.0.0.1','localhost'].includes(host))throw Error('仅允许本机数据库');

const pool=new pg.Pool({connectionString:database,max:5});
const cfg=config({
 APP_ORIGIN:origin,
 DATABASE_URL:database,
 BETTER_AUTH_SECRET:process.env.BETTER_AUTH_SECRET||'local-only-gateway-preview-secret-32ch',
 PORT:String(port)
});
const service=createApp(pool,cfg,{sendMail:async()=>({}),verify:async()=>true});
// Prod tunnel / read-only checks: SKIP_MIGRATE=1
if(process.env.SKIP_MIGRATE!=='1')await migrate(pool,service.auth);
else console.log(JSON.stringify({event:'gateway_console_preview_skip_migrate'}));

const requireStaff=(req,_res,next)=>{
 req.staff={
  subject:'local-gateway-preview',
  email:'gateway-preview@local.test',
  name:'本地网关预览',
  role:'platform_admin',
  status:'active',
  technical_access:true,
  finance_access:true
 };
 req.actor={kind:'staff',id:req.staff.subject};
 next();
};

const app=express();
app.use((req,res,next)=>{
 if(req.get('host')!==`127.0.0.1:${port}`)return res.sendStatus(403);
 if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin&&req.headers.origin!==origin)return res.sendStatus(403);
 next();
});
app.use(express.json({limit:'16kb'}));
gatewayConsoleRoutes(app,pool,requireStaff,cfg,createGate());
app.get('/',(_req,res)=>res.redirect('/api/staff/gateway/console'));
app.use((err,_req,res,_next)=>res.status(err.status||500).json({error:err.status?err.message:'本地预览出错'}));

app.listen(port,'127.0.0.1',()=>{
 console.log(JSON.stringify({
  event:'gateway_console_preview',
  open:origin+'/api/staff/gateway/console',
  note:'免 OIDC 本地评审；确认状态仅内存；勿对公网开放'
 }));
});
