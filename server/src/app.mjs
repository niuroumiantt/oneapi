import {codeActivityRoutes} from './code-activity.mjs';
import {staffApiRoutes} from './staff-api.mjs';
import {personalUsageRoutes} from './personal-usage.mjs';
import {cwRoutes} from './cw-partners.mjs';
import {passwordPolicy} from './password-policy.mjs';
import {customerCompareRoutes} from './customer-compare.mjs';
import {bankTransferCustomerRoutes} from './bank-transfers.mjs';
import {paidBackend,customerCreditRoutes,paidEnabled} from './customer-credit.mjs';
import {aliyunRoutes} from './aliyun-readonly.mjs';
import {serverObservationRoutes} from './server-observation.mjs';
import {capacityRoutes} from './capacity.mjs';
import express from 'express';
import { workspaceRoutes } from './workspaces.mjs';
import { fromNodeHeaders,toNodeHandler } from 'better-auth/node';
import { HttpError,hash,vault } from './core.mjs';
import { customerAuth } from './auth.mjs';
import { mailService } from './mail.mjs';
import {staffCompanyRoutes} from './staff-company.mjs';
import { organizationRoutes } from './organizations.mjs';
import { staffRoutes } from './staff.mjs';
import { workbuddyOAuthRoutes } from './workbuddy-oauth.mjs';
import { employeeSalesRoutes } from './employee-sales.mjs';
import { supplierRoutes } from './suppliers.mjs';
import { promotionRoutes } from './promotions.mjs';
import { pricingRoutes } from './pricing.mjs';
import { validationRoutes } from './validations.mjs';
import { productReviewRoutes } from './product-reviews.mjs';
import { demoJourneyRoutes } from './demo-journey.mjs';
import { billingRoutes } from './billing.mjs';
import { paymentRoutes,staffPaymentRoutes } from './payments.mjs';
import { alipayClient } from './alipay.mjs';
import { wechatpayClient,wechatBillsConfigured } from './wechatpay.mjs';
import { supplierLabRoutes } from './supplier-lab.mjs';
import { gatewayConsoleRoutes } from './gateway-console.mjs';
import { pilotInferenceRoutes } from './pilot-inference.mjs';
import { customerBackofficeRoutes,staffBackofficeRoutes } from './backoffice.mjs';
import { employeeCreditRoutes,employeeInferenceRoutes } from './employee-credit.mjs';
import { createGate,createSeatGate,gatewayLimitRoutes,recordGatewayRejection,rejectionLayer } from './gateway-limits.mjs';
import { acceptanceRoutes } from './acceptance.mjs';
import { compareRoutes } from './compare.mjs';
import { stressRoutes } from './stress.mjs';
import { upstreamRoutes } from './upstream.mjs';
import { evalKeyRoutes } from './eval-keys.mjs';
import { featureCompareRoutes } from './feature-compare.mjs';
import { modelIdentityRoutes } from './model-identity.mjs';
import { modelCatalogRoutes } from './model-catalog.mjs';
import { agentRoutes } from './agents.mjs';
import { agentCompareGateway, agentCompareRoutes } from './agent-compare.mjs';
import { keyWatchRoutes } from './key-watch.mjs';
import { officialPriceWatchRoutes } from './official-price-watch.mjs';
import { businessConsoleRoutes,customerBusinessRoutes,requireFinance } from './business-console.mjs';
export function createApp(pool,cfg,transport){
 const app=express(),mail=mailService(pool,cfg,transport),auth=customerAuth(pool,cfg,mail),alipay=cfg.alipay?.enabled?alipayClient(cfg.alipay,cfg.alipayFetch||fetch):null,wechat=(cfg.wechat?.enabled||cfg.wechat?.pilotEnabled)?wechatpayClient(cfg.wechat,cfg.wechatFetch||fetch):null,payClients={alipay,wechat,wechatBills:wechat|| (wechatBillsConfigured(cfg.wechat)?wechatpayClient(cfg.wechat,cfg.wechatFetch||fetch):null)};
 app.disable('x-powered-by');app.set('trust proxy',1);
 app.use('/api',(req,res,next)=>{res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin!==cfg.origin&&!['/payments/alipay/notify','/payments/wechat/notify'].includes(req.path))return res.status(403).json({error:'请求来源不匹配，请从本站重新操作。'});if(Number(req.headers['content-length']||0)>(/^\/(?:staff\/self-api\/)?compare\/(run|attachment)$/.test(req.path)?8*1024*1024:16384))return res.status(413).json({error:'请求内容过大'});next();});
 app.use('/api',async(req,res,next)=>{
  const key=hash((req.headers['x-real-ip']||req.ip)+'|'+req.path.split('/').slice(0,3).join('/'));
  const r=(await pool.query("INSERT INTO request_limits(key,count,expires_at) VALUES($1,1,now()+interval '1 minute') ON CONFLICT(key) DO UPDATE SET count=CASE WHEN request_limits.expires_at<now() THEN 1 ELSE request_limits.count+1 END,expires_at=CASE WHEN request_limits.expires_at<now() THEN now()+interval '1 minute' ELSE request_limits.expires_at END RETURNING count",[key])).rows[0];
  if(r.count>120){res.set('Retry-After','60');return res.status(429).json({error:'操作频繁，请稍后再试。'});}next();
 });
 // Caddy replaces X-Real-IP and the API container is reachable only on the private Compose network.
 const smsAvailable=req=>Boolean(cfg.sms&&(!cfg.sms.pilotIp||req.get('x-real-ip')===cfg.sms.pilotIp));
 app.get('/api/public/auth-methods',(req,res)=>res.json({password:passwordPolicy,methods:{emailPassword:true,emailRegistration:mail.ready,emailRecovery:mail.ready,phoneCode:smsAvailable(req),phoneRegistration:smsAvailable(req),phonePassword:smsAvailable(req),wechat:false,alipay:false}}));
 const allowed=new Set(['sign-up/email','sign-in/email','sign-out','get-session','verify-email','send-verification-email','request-password-reset','reset-password','change-password','list-sessions','revoke-session','revoke-other-sessions']);
 const smsPaths=new Set(['sms/binding','sms/send','sms/verify','sms/sign-in-password']);
 app.all('/api/auth/*path',(req,res,next)=>{const path=req.path.slice('/api/auth/'.length);if(!allowed.has(path)&&!(smsPaths.has(path)&&smsAvailable(req)))return res.status(404).json({error:'接口不存在'});if(!mail.ready&&['sign-up/email','request-password-reset','send-verification-email'].includes(path))return res.status(503).json({error:'邮件服务暂时不可用，请稍后再试。'});next();},toNodeHandler(auth));
 const gate=createGate(),seat=createSeatGate();
 employeeInferenceRoutes(app,pool,cfg,cfg.pilotFetch||fetch,gate,seat);
 employeeInferenceRoutes(app,pool,cfg,cfg.pilotFetch||fetch,gate,seat,paidBackend(pool,cfg));
 const requireCustomer=async(req,res,next)=>{const session=await auth.api.getSession({headers:fromNodeHeaders(req.headers)});if(!session?.user)throw new HttpError(401,'请先登录');const {id,name,email,emailVerified,phoneOnly,disabled}=session.user;
  if(disabled)throw new HttpError(403,'账户已停用');
  if(!emailVerified&&!phoneOnly)throw new HttpError(403,'请先验证邮箱');
  req.customer={id,name,email:phoneOnly?'':email,emailVerified,...(phoneOnly?{phoneOnly:true}:{})};req.actor={kind:'customer',id:session.user.id};next();};
 customerCompareRoutes(app,pool,cfg,requireCustomer);
 const parseApiBody=express.json({limit:'16kb',verify:(req,_res,buf)=>{if(req.originalUrl==='/api/payments/wechat/notify')req.rawBody=buf;}});
 app.use((req,res,next)=>req.path.startsWith('/api/staff/self-api/compare/')?next():parseApiBody(req,res,next));
 bankTransferCustomerRoutes(app,pool,requireCustomer,cfg);customerCreditRoutes(app,pool,cfg,requireCustomer);personalUsageRoutes(app,pool,requireCustomer);agentCompareGateway(app,pool,cfg,cfg.pilotFetch||fetch);employeeCreditRoutes(app,pool,cfg,requireCustomer,cfg.pilotFetch||fetch);pilotInferenceRoutes(app,pool,cfg,requireCustomer);organizationRoutes(app,pool,cfg,requireCustomer);demoJourneyRoutes(app,pool,requireCustomer);billingRoutes(app,pool,requireCustomer,cfg,paymentRoutes(app,pool,requireCustomer,cfg,{...payClients,mail}));const staff=staffRoutes(app,pool,cfg);staffApiRoutes(app,pool,cfg,staff.requireStaff);staffCompanyRoutes(app,pool,cfg,staff.requireStaff);workspaceRoutes(app,pool,staff.requireStaff,cfg);serverObservationRoutes(app,pool,staff.requireStaff,cfg);aliyunRoutes(app,pool,staff.requireStaff);capacityRoutes(app,pool,staff.requireStaff);gatewayLimitRoutes(app,pool,staff.requireStaff,gate);supplierRoutes(app,pool,staff.requireStaff);validationRoutes(app,pool,staff.requireStaff);supplierLabRoutes(app,pool,staff.requireStaff);gatewayConsoleRoutes(app,pool,staff.requireStaff,cfg,gate);pricingRoutes(app,pool,staff.requireStaff);productReviewRoutes(app,pool,staff.requireStaff);promotionRoutes(app,pool,staff.requireStaff);
 workbuddyOAuthRoutes(app,cfg,staff.requireStaff);
 codeActivityRoutes(app,pool,requireCustomer,staff.requireStaff);
 cwRoutes(app,pool,requireCustomer,staff.requireStaff,cfg,mail);
 customerBackofficeRoutes(app,pool,requireCustomer,cfg,mail);customerBusinessRoutes(app,pool,requireCustomer);businessConsoleRoutes(app,pool,staff.requireStaff,cfg);employeeSalesRoutes(app,pool,staff.requireStaff);staffPaymentRoutes(app,pool,staff.requireStaff,requireFinance,cfg,payClients);staffBackofficeRoutes(app,pool,cfg,staff.requireStaff);acceptanceRoutes(app,pool,cfg,staff.requireStaff,cfg.pilotFetch||fetch);compareRoutes(app,pool,cfg,staff.requireStaff,cfg.pilotFetch||fetch);stressRoutes(app,pool,cfg,staff.requireStaff,cfg.pilotFetch||fetch);upstreamRoutes(app,pool,cfg,staff.requireStaff,cfg.pilotFetch||fetch);evalKeyRoutes(app,pool,cfg,staff.requireStaff,cfg.pilotFetch||fetch);featureCompareRoutes(app,pool,cfg,staff.requireStaff,cfg.pilotFetch||fetch);modelIdentityRoutes(app,pool,cfg,staff.requireStaff,cfg.pilotFetch||fetch);modelCatalogRoutes(app,pool,cfg,staff.requireStaff,cfg.pilotFetch||fetch);agentRoutes(app,pool,cfg,staff.requireStaff,cfg.pilotFetch||fetch);agentCompareRoutes(app,pool,cfg,staff.requireStaff,cfg.pilotFetch||fetch);keyWatchRoutes(app,pool,cfg,staff.requireStaff,{box:process.env.SUPPLIER_LAB_SECRET?.length>=32?vault(process.env.SUPPLIER_LAB_SECRET):null,fetchImpl:cfg.pilotFetch||fetch,mail});officialPriceWatchRoutes(app,pool,staff.requireStaff,{fetchImpl:cfg.pilotFetch||fetch});
 app.get('/api/status',async(req,res)=>{await pool.query('SELECT 1');res.json({app:'oneapi',status:'ok',source_sha:cfg.source,stage:'identity-live',customer_registration_enabled:mail.ready,staff_login_enabled:staff.configured,payments_enabled:Boolean(alipay||wechat),inference_enabled:paidEnabled(cfg),pilot_inference_enabled:false});});
 app.use('/api',(_req,res)=>res.status(404).json({error:'接口不存在'}));
 app.use(express.static(new URL('../../web',import.meta.url).pathname,{index:'index.html',setHeaders(res){res.set('Cache-Control','no-store');}}));
 app.use(async(err,req,res,next)=>{if(res.headersSent)return next(err);if(res.destroyed)return;const status=err instanceof HttpError?err.status:Number.isInteger(err.status)&&err.status>=400&&err.status<500?err.status:500;if(status===401&&req.method==='GET'&&['/api/staff/workspace/console','/api/staff/console'].includes(req.path))return res.redirect(302,'/api/staff/login?next=business');if(status===401&&req.method==='GET'&&req.path==='/api/staff/lab/console')return res.redirect(302,'/api/staff/login?next=lab');
 if(status===401&&req.method==='GET'&&req.path==='/api/staff/gateway/console')return res.redirect(302,'/api/staff/login?next=gateway');if(status===500)console.error(JSON.stringify({event:'request_failed',code:err.code||err.name||'ERROR',path:req.path.split('/').slice(0,4).join('/')}));const message=status===500?'服务暂时不可用，请稍后再试。':err.message;
 // OpenAI-compatible clients only show error.message from an object.
 if(req.path.startsWith('/v1/')){
  const codes={400:'invalid_request',401:'invalid_api_key',402:'insufficient_quota',403:'model_not_allowed',404:'not_found',413:'request_too_large',429:'rate_limit_exceeded',502:'upstream_error',503:'service_unavailable',504:'upstream_timeout',499:'client_closed'};
  const code=(err instanceof HttpError&&err.code)||codes[status]||'server_error';
  if(status===429){
   const auth=req.employeeAuth;
   await recordGatewayRejection(pool,{code,layer:err.layer||rejectionLayer(code),organizationId:auth?.organization_id,ownerId:auth?.owner_id,keyId:auth?.key_id});
  }
  return res.status(status).json({error:{message,type:status===429?'rate_limit_error':status>=500?'server_error':'invalid_request_error',code,status,request_id:req.requestId||null,doc_url:`${cfg.origin}/#docs/errors/${code}`}});
 }
 res.status(status).json({error:message});});
 return {app,auth,mail};
}
