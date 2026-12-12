import pg from 'pg';
import { getMigrations } from 'better-auth/db/migration';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { config } from './core.mjs';
import { customerAuth } from './auth.mjs';
import { migrateStaffIdentity } from './staff-migration.mjs';
export async function migrate(pool,auth){
 const lock=await pool.connect();
 try{await lock.query('SELECT pg_advisory_lock(148921,1)');const plan=await getMigrations(auth.options);if(plan.schemaProblems.length||plan.unsafeChanges.length)throw Error('Unsafe authentication migration');await plan.runMigrations();for(const name of ['001_platform.sql','002_supply.sql','003_model_products.sql','004_promotion_drafts.sql','005_supplier_intake.sql','006_supplier_test_records.sql','007_price_proposals.sql','008_promotion_price_reference.sql','009_supplier_validation_runs.sql','010_model_product_reviews.sql','011_demo_journey.sql','012_demo_product_flow.sql','013_product_profiles.sql','014_demo_member_models.sql','015_price_decisions.sql','016_billing_foundation.sql','017_join_requests.sql','018_supplier_lab.sql','019_supplier_lab_accounts.sql','020_pilot_inference.sql','021_pilot_v4_pro.sql','022_shared_workspaces.sql','023_credential_rotation.sql','024_supplier_usage.sql','025_employee_credit.sql','026_employee_official_pricing.sql','027_backoffice_and_upgrades.sql','028_organization_departments.sql','029_employee_call_context.sql','030_key_scope.sql','031_credential_priority.sql','032_acceptance_profiles.sql','033_credential_priority_time.sql','034_compare_eval.sql','035_payment_orders.sql','036_load_tests.sql','037_payment_refunds.sql','038_key_covers_supplier.sql','039_call_error_detail.sql','040_key_check_models.sql','041_feature_compare.sql','042_agent_check.sql','043_agent_compare.sql','044_key_watch.sql','045_agent_recording_source.sql','046_upstream_model_flags.sql','047_published_reports.sql','048_business_console.sql','049_identity_check.sql','050_key_rate_limits.sql','051_wechat_pay.sql','052_client_closed.sql','053_gateway_limits.sql','054_gateway_instances.sql','055_official_standby.sql','056_gateway_rejections.sql','057_official_price_watch.sql','058_retire_pilot_keys.sql','059_estimated_input_tokens.sql','060_list_credit_bank_transfer.sql','061_customer_credit.sql','062_payment_costs_refund_waivers.sql','063_alipay_bill_reconciliation.sql','064_wechat_bill_reconciliation.sql','065_bank_transfer_notices.sql','066_bank_transfer_admin_review.sql','067_business_lookup_indexes.sql','068_finance_usage_amount.sql','069_compare_session_keys.sql','070_employee_compare_keys.sql','071_cloud_cost_allocations.sql','072_cw_partners.sql','073_customer_sms_login.sql','074_customer_phone_registration.sql','075_phone_account_password.sql',/* 100 replaces face-derived cash accounting; never replay 076 over durable holds. */ ...((await lock.query("SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='credit_packs' AND column_name='consumed_paid_fen') AS upgraded")).rows[0].upgraded?[]:['076_red_green_refund.sql']),'077_model_catalog.sql','078_gift_expiry.sql','079_vip_commission.sql','080_vip_task_codes.sql','081_vip_pay_to_activate.sql','082_refund_progress.sql','083_vip_sales_followup.sql','084_vip_payment_discount_approvals.sql','085_vip_activation_exceptions.sql','086_vip_promotion_eligibility.sql','087_direct_customer_discounts.sql','088_vip_cumulative_refund_policy.sql','089_vip_notifications.sql','090_vip_monthly_statements.sql','091_company_credit_pool.sql','092_model_credit_packs.sql','093_addressed_employee_invites.sql','094_model_cash_commission.sql','095_support_complaint_category.sql','096_customer_code_request_modes.sql','097_vip_code_requests.sql','098_model_credit_multiplier.sql','099_refund_recovery.sql','100_credit_pack_reservations.sql','101_credential_token_usage.sql','102_sell_pools.sql','103_endpoint_catalog_stale.sql','104_credential_confirmations.sql','105_catalog_glm54_kimi.sql','106_customer_default_glm54_kimi.sql','107_vip_active_promo_eligibility.sql','108_vip_promo_ends_at_future_only.sql','109_support_faq_seed.sql','110_promo_funnel.sql','111_trial_credit.sql','112_invite_unlimited.sql','113_native_staff_identity.sql'])await lock.query(await readFile(new URL('../migrations/'+name,import.meta.url),'utf8'));}
 finally{await lock.query('SELECT pg_advisory_unlock(148921,1)');lock.release();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const cfg=config(),pool=new pg.Pool({connectionString:cfg.databaseURL});
 try{
  const check=process.argv.includes('--check-staff');
  if(!check){
   if(cfg.production)await migrateStaffIdentity(pool,cfg.employeeCredit.organizationId,{requireOwner:true,check:true});
   await migrate(pool,customerAuth(pool,cfg,{queue:async()=>{throw Error('Migrations never send mail');}}));
  }
  const result=await migrateStaffIdentity(pool,cfg.employeeCredit.organizationId,{requireOwner:cfg.production&&!check,check});

  console.log(JSON.stringify(result));
  if(check&&(!result.ownerReady||result.unbound.length))process.exitCode=1;
 }finally{await pool.end();}
}
