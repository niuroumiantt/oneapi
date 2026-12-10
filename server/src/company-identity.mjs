import {HttpError} from './core.mjs';

// A company account is only a company account: it has no personal wallet, no personal payments and no
// personal purchased credit. Existing records are kept untouched; they are simply not reachable.
const COMPANY_EMAIL_SUFFIXES=['@glocalstorage.com','@glocalstorage.semifly.ai'];
let employeeOrgId=null;

export function configureCompanyIdentity(cfg){employeeOrgId=cfg?.employeeCredit?.organizationId||null;}
export function isCompanyEmployeeEmail(email){
 const value=String(email||'').trim().toLowerCase();
 return COMPANY_EMAIL_SUFFIXES.some(suffix=>value.endsWith(suffix));
}

export async function isCompanyEmployeeUser(db,userId){
 const row=(await db.query(`SELECT u.email,
   EXISTS(SELECT 1 FROM staff_members s WHERE lower(s.email)=lower(u.email) AND s.status='active') AS staff,
   CASE WHEN $2::text IS NULL THEN false
    ELSE EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=u.id AND m.status='active' AND m.organization_id::text=$2::text) END AS member
  FROM "user" u WHERE u.id=$1`,[userId,employeeOrgId])).rows[0];
 return Boolean(row&&(row.staff||row.member||isCompanyEmployeeEmail(row.email)));
}

export async function assertNoCompanyWallet(db,userId){
 if(await isCompanyEmployeeUser(db,userId))throw new HttpError(403,'公司账号没有个人钱包，请使用公司额度。','company_account_no_wallet');
}
