import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../../web/identity.js',import.meta.url),'utf8');
const moneyCode=source.slice(source.indexOf(' const billingQuotaMoney='),source.indexOf(' const billingPager='));
const money=vm.runInNewContext(moneyCode+';billingQuotaMoney');
test('billing keeps sub-cent consumption visible without rounding it into cash or losing large integer precision',()=>{
 assert.equal(money('0.1250000000'),'¥0.00125');assert.equal(money('250.0000000000'),'¥2.50');assert.equal(money('0'),'¥0.00');
 assert.equal(money('0.0000000001'),'< ¥0.000001');assert.equal(money('9007199254740993123'),'¥90071992547409931.23');
});
test('refund summary uses account totals rather than the visible pack page',()=>{
 const code=source.slice(source.indexOf('function creditBarBlock(){'),source.indexOf('const OVERVIEW_MAX_KEYS='));
 const context={personalBilling:{credit_split:{paid_fen:'20500',red_fen:'20500',refundable_fen:'20500'},packs:[{refundable_fen:'100'}]},panelOrg:null,personalMoney:money,refundRoute:'billing/personal/refunds'};
 const html=vm.runInNewContext(code+';creditBarBlock()',context);
 assert.match(html,/当前可自助退 ¥205\.00/);assert.match(html,/去退款/);
 context.personalBilling.credit_split.refundable_fen='0';
 const blocked=vm.runInNewContext(code+';creditBarBlock()',context);
 assert.match(blocked,/当前可自助退 ¥0\.00/);assert.doesNotMatch(blocked,/去退款/);
});
test('personal billing detail navigation never reuses global data-view routing',()=>{
 const section=source.slice(source.indexOf(' async function personalBillingPage('),source.indexOf(' async function billingPage('));
 assert.doesNotMatch(section,/data-view=/);assert.match(section,/data-billing-view="invoice-history"/);assert.match(section,/const billingRecordCache=\{\}/);
});
test('personal key quota edits use increase/decrease amounts and call details offer 20/50/100 rows',()=>{
 assert.match(source,/name="delta_yuan"/);
 assert.match(source,/最多可增加/);
 assert.match(source,/最多可减少/);
 assert.match(source,/\{delta_yuan:values\.delta_yuan\}/);
 assert.match(source,/\[20,50,100\]\.map\(size=>`<option value="\$\{size\}"/);
 const credit=readFileSync(new URL('../../server/src/customer-credit.mjs',import.meta.url),'utf8');
 assert.match(credit,/b\.delta_yuan/);
 assert.match(credit,/最多可增加 ¥\$\{remaining\.toFixed\(2\)\}/);
 assert.match(credit,/最多可减少 ¥\$\{Math\.max\(0,current-used\)\.toFixed\(2\)\}/);
});
test('Recharge is 1:1 without a code and only a discount code creates gift credit',()=>{
 const pack=readFileSync(new URL('../../server/src/pack-ledger.mjs',import.meta.url),'utf8');
 // VIP auto-50% and model-specific packs were retired 2026-12-01; no-code recharge is 1:1.
 assert.doesNotMatch(pack,/vip_default:true/);
 assert.match(pack,/Recharge is 1:1 by default/);
 assert.match(pack,/charge N yuan, receive N yuan/);
 assert.match(source,/充多少到账多少/);
 assert.match(source,/充 N 送 N/);
 assert.doesNotMatch(source,/VIP 身份已自动享受专属折扣/);
 assert.doesNotMatch(source,/VIP 已自动折扣/);
 assert.match(source,/选填 · 有码才有赠送/);
 assert.match(source,/到账 <b>\$\{esc\(personalMoney\(received\)\)\}<\/b>（1:1）/);
 assert.match(source,/if\(gift>0\)totals\.innerHTML=/);
 const estimate=source.slice(source.indexOf(' function refreshRechargeEstimate('),source.indexOf(' function personalRechargeCompact('));
 assert.match(estimate,/Math\.floor\(cash\*100\/percent\)/);
 assert.doesNotMatch(estimate,/face_fen:cash,appliedPromo:null/);
 assert.match(source,/const isGiftRecharge=/);
 const breakdown=source.slice(source.indexOf('const rechargeAmounts='),source.indexOf('const rechargeBreakdown='));
 assert.match(breakdown,/if\(!isGiftRecharge\(data\)\)return \[\['充值金额'/);
 assert.match(breakdown,/\['到账额度'/);
 assert.match(breakdown,/\['送'/);
});
test('recharge estimate models use a two-column readable list, not five cramped chips',()=>{
 const css=readFileSync(new URL('../../web/identity.css',import.meta.url),'utf8');
 assert.match(css,/\.pb-estimate-models\{[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/\.personal-billing \.pb-estimate-model \{[\s\S]*?grid-template-columns:auto minmax\(0,1fr\)/);
 assert.match(css,/\.pb-model-copy \{ min-width:0; \}/);
 assert.match(css,/\.pb-allocation-labels \{ display:none; \}/);
 assert.doesNotMatch(css,/max-height:calc\(100dvh - 120px\)/);
 assert.match(css,/min-height:min\(100%,calc\(100dvh - 140px\)\)/);
 assert.doesNotMatch(css,/\.pb-estimate-models\{[\s\S]*?minmax\(160px,1fr\)/);
 assert.match(source,/pb-model-copy/);
 assert.match(source,/本次到账/);
 assert.match(source,/算力倍率 \$\{mult\}x/);
 assert.match(source,/高峰：工作日/);
});
test('paid recharge resumes the selected model or universal Key instead of losing the model journey',()=>{
 const code=source.slice(source.indexOf(' function personalRechargeCompact('),source.indexOf(' async function personalBillingPage('));
 for(const [intent,target] of [[{scope:'personal',id:'deepseek-flash'},'#personal/connect/deepseek-flash'],[{scope:'personal',id:'all'},'#personal/connect/all'],[null,'#personal/keys']]){
  const context=vm.createContext({PAY_CHANNELS:{alipay_f2f:{}},payChannel:'alipay_f2f',alipayPay:{scope:'personal',order:{status:'paid'}},readModelIntent:()=>intent,esc:x=>x,ico:()=>'',btn:()=>'',rechargeBreakdown:()=>''});
  const html=vm.runInContext(code+";personalRechargeCompact({recharge:{channels:['alipay_f2f']}})",context);
  assert.ok(html.includes(`href="${target}"`));assert.match(html,/充值成功/);
 }
});
test('effective charge multiplier combines peak pricing with the fractional credit multiplier',async()=>{
 const {effectiveMultiplier,holdYuan}=await import('../src/employee-credit.mjs');
 const peak={peakPricing:true,creditMultiplier:0.5};
 const peakTime=new Date('2026-12-01T01:00:00Z'); // Beijing 09:00, a weekday peak window
 const weekend=new Date('2026-12-05T01:00:00Z');   // Beijing 09:00 Saturday
 assert.equal(effectiveMultiplier(peak,peakTime),1);       // 2x peak x 0.5x credit = official price
 assert.equal(effectiveMultiplier(peak,weekend),0.5);      // off-peak 1x x 0.5x credit
 assert.equal(effectiveMultiplier({creditMultiplier:0.75},peakTime),0.75);
 assert.equal(effectiveMultiplier({},peakTime),1);
 // Fractional multipliers must stay in fixed-point arithmetic, not BigInt(0.5).
 assert.equal(holdYuan({input:'2',output:'4'},{input:1000000,output:0},0.5),'1.000000000000');
 assert.equal(holdYuan({input:'2',output:'4'},{input:1000000,output:0},0.75),'1.500000000000');
});
test('staff catalog can configure credit multipliers and the public feed exposes them',()=>{
 const catalog=readFileSync(new URL('../../server/src/model-catalog.mjs',import.meta.url),'utf8');
 assert.match(catalog,/credit-multiplier/);
 assert.match(catalog,/UPDATE model_catalog SET credit_multiplier=\$2/);
 assert.match(catalog,/catalog\.credit_multiplier_updated/);
 assert.match(catalog,/verified,listed,credit_multiplier,/);
 const feed=readFileSync(new URL('../../server/src/official-price-watch.mjs',import.meta.url),'utf8');
 assert.match(feed,/credit_multiplier:/);
 assert.match(feed,/SELECT id,credit_multiplier FROM model_catalog/);
 const explorer=readFileSync(new URL('../../web/model-explorer.js',import.meta.url),'utf8');
 assert.match(explorer,/credit_multiplier/);
 assert.match(explorer,/Number\(m\.creditMultiplier\)>0/);
});
test('model-specific promotion codes and packs are retired from the active VIP paths',()=>{
 const cw=readFileSync(new URL('../../server/src/cw-partners.mjs',import.meta.url),'utf8');
 assert.match(cw,/模型专属优惠已停用/);
 assert.doesNotMatch(cw,/modelPackOffer\(db,modelId/);
 assert.doesNotMatch(cw,/model_pack_required/);
 const ledger=readFileSync(new URL('../../server/src/cw-ledger.mjs',import.meta.url),'utf8');
 assert.match(ledger,/该模型专属优惠已停用/);
 const vipUi=readFileSync(new URL('../../web/cw.js',import.meta.url),'utf8');
 assert.doesNotMatch(vipUi,/data\.model_pack_required/);
 assert.doesNotMatch(vipUi,/model_code_form|modelCodeForm/);
});
