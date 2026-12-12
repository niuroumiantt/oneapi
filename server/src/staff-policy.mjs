import {HttpError,hasBusiness,hasStaffPermission} from './core.mjs';

export const isBusinessOwner = staff => staff?.status === 'active' && staff.role === 'platform_admin';
// Business staff work on their own customers. Company-wide business operations stay owner-only.
const employeeReads = new Set([
 '/api/staff/self-api/usage/chart','/api/code-activity/staff/:kind/:code',
 '/api/staff/self-api/usage','/api/staff/self-api/usage/calls','/api/staff/self-api/status','/api/staff/self-api/compare/config',
 '/api/staff/me','/api/staff/customers','/api/staff/console','/api/staff/console.js',
 '/api/staff/select-menu.js','/api/staff/table-sort.js',
 '/api/staff/workspace/console','/api/staff/workspace/console.js','/api/staff/workspace/view','/api/staff/workspace/bridge.js','/api/staff/workspace/access',
 '/api/staff/workspace/sales.js','/api/staff/workspace/sales.css',
 '/api/staff/business/dashboard','/api/staff/business/sales','/api/staff/business/funnel','/api/staff/business/trials','/api/staff/business/acquisition','/api/staff/business/direct-codes/:grant/qr',
 '/api/staff/business/customers','/api/staff/business/customers/:customer','/api/staff/business/support',
 '/api/staff/cw','/api/staff/cw/order-lookup','/api/staff/cw/:partner'
]);
const employeeWrites = new Set([
 '/api/staff/self-api/keys','/api/staff/self-api/keys/:key/label','/api/staff/self-api/keys/:key/manage','/api/staff/self-api/keys/:key/revoke',
 '/api/staff/self-api/compare/models','/api/staff/self-api/compare/attachment','/api/staff/self-api/compare/run',
 '/api/staff/business/customers/:customer','/api/staff/business/customers/:customer/notes',
 '/api/staff/business/trials','/api/staff/business/tickets/:ticket/reply','/api/staff/business/tickets/:ticket/triage',
 '/api/staff/cw/invite-codes','/api/staff/cw/invite-codes/:code/status',
 '/api/staff/cw/:partner/followups','/api/staff/cw/:partner/confirm','/api/staff/cw/:partner/activate',
 '/api/staff/cw/:partner/activation-exceptions','/api/staff/cw/:partner/task-code','/api/staff/cw/:partner/discount-requests',
 '/api/staff/cw/:partner/code-requests/:request/decision'
]);
const selfReads=new Set(['/api/staff/me','/api/staff/workspace/access','/api/staff/select-menu.js','/api/staff/table-sort.js']);
const sharedWorkspaceAssets=new Set(['/api/staff/workspace/console.js','/api/staff/workspace/bridge.js']);
const financeRoutes=/^\/api\/staff\/(?:payments\/|business\/(?:finance|invoices|supplier-payments|bank-transfers|bank-transfer-notices)(?:\/|$))/;
const technicalRoutes=/^\/api\/staff\/(?:lab|gateway|capacity|catalog|observability)(?:\/|$)/;
export function enforceStaffSurface(req) {
 if(isBusinessOwner(req.staff))return;
 const route=req.route?.path||(req.baseUrl+req.path),method=req.method==='HEAD'?'GET':req.method;
 if(req.staff?.status!=='active'||req.staff.role==='pending')throw new HttpError(403,'员工工作台尚未授权');
 if(req.query?.surface==='owner'||req.query?.surface==='commerce')throw new HttpError(403,'仅老板可查看公司商务工作台');
 if(route==='/api/staff/workspace/view'&&req.query?.surface==='finance'){
  if(method==='GET'&&hasStaffPermission(req.staff,'finance'))return;
  throw new HttpError(403,'需要财务权限');
 }
 if(method==='GET'&&selfReads.has(route))return;
 if(route.startsWith('/api/staff/self-api/')&&
   ((method==='GET'&&employeeReads.has(route))||(method==='POST'&&employeeWrites.has(route))))return;
 if(hasStaffPermission(req.staff,'finance')&&(financeRoutes.test(route)||
    (method==='GET'&&(sharedWorkspaceAssets.has(route)||route==='/api/staff/business/dashboard'))))return;
 if(hasStaffPermission(req.staff,'technical')&&technicalRoutes.test(route))return;
 if(hasBusiness(req.staff)){
  if(method==='GET'&&employeeReads.has(route))return;
  if(method==='POST'&&employeeWrites.has(route))return;
  if(method==='POST'&&route==='/api/staff/business/discounts'&&req.body?.business_line==='direct')return;
  if(method==='POST'&&route==='/api/staff/business/discounts/:grant/:action'&&req.params?.action==='revoke')return;
  if(method==='POST'&&route==='/api/staff/cw/:partner/private'&&req.body?.scope==='contact')return;
 }
 throw new HttpError(403,'当前员工岗位没有此操作权限');
}
export const customerScope = (alias='c',owner='$1',subject='$2') => `(${owner}::boolean OR ${alias}.owner_subject=${subject})`;
// Tickets are personal-account scoped. Visibility is the union of CRM owner and VIP
// partner owner; owning an enterprise does not expose its members' personal tickets.
export const ticketScope = (alias='t',owner='$1',subject='$2') => `(${owner}::boolean OR EXISTS (SELECT 1 FROM customers scope_customer WHERE scope_customer.user_id=${alias}.user_id AND scope_customer.owner_subject=${subject}) OR EXISTS (SELECT 1 FROM cw_partners scope_vip WHERE scope_vip.user_id=${alias}.user_id AND scope_vip.owner_subject=${subject} AND scope_vip.status<>'suspended'))`;
/** Prefer VIP manager (cw_partners.owner_subject); else CRM customers.owner_subject. */
export async function preferredTicketOwner(db,userId){
 const vip=(await db.query(`SELECT owner_subject FROM cw_partners WHERE user_id=$1 AND owner_subject IS NOT NULL AND status<>'suspended'
  ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'confirmed' THEN 1 WHEN 'pending' THEN 2 ELSE 3 END, created_at DESC LIMIT 1`,[userId])).rows[0];
 if(vip?.owner_subject)return vip.owner_subject;
 const crm=(await db.query(`SELECT owner_subject FROM customers WHERE user_id=$1 AND owner_subject IS NOT NULL
  ORDER BY CASE WHEN organization_id IS NULL THEN 0 ELSE 1 END, updated_at DESC NULLS LAST LIMIT 1`,[userId])).rows[0];
 return crm?.owner_subject||null;
}
export async function lockOwnedCustomer(db,staff,customerId) {
 const row=(await db.query(`SELECT id,owner_subject FROM customers c WHERE c.id=$1 AND ${customerScope('c','$2','$3')} FOR SHARE`,[customerId,isBusinessOwner(staff),staff.subject])).rows[0];
 if(!row)throw new HttpError(404,'客户不存在或不在你的负责范围内');
 return row;
}
