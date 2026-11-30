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
test('VIP identity applies a default discount and the cash progress bar hides gifts until a gift code is used',()=>{
 const pack=readFileSync(new URL('../../server/src/pack-ledger.mjs',import.meta.url),'utf8');
 assert.match(pack,/vip_default:true/);
 assert.match(pack,/status IN \('confirmed','active'\)/);
 assert.match(source,/VIP 身份已自动享受专属折扣/);
 const estimate=source.slice(source.indexOf(' function refreshRechargeEstimate('),source.indexOf(' function personalRechargeCompact('));
 assert.match(estimate,/Math\.floor\(cash\*100\/percent\)/);
 assert.doesNotMatch(estimate,/face_fen:cash,appliedPromo:null/);
 assert.match(source,/const isGiftRecharge=/);
 const breakdown=source.slice(source.indexOf('const rechargeAmounts='),source.indexOf('const rechargeBreakdown='));
 assert.match(breakdown,/if\(!isGiftRecharge\(data\)\)return \[\['实付'/);
 assert.doesNotMatch(breakdown,/到账额度/);
});
test('timed model period selector spans the full card so the model name never wraps vertically',()=>{
 const css=readFileSync(new URL('../../web/identity.css',import.meta.url),'utf8');
 assert.match(css,/\.personal-billing \.pb-estimate-model \.pb-estimate-period \{ grid-column:1\/-1;min-width:0; \}/);
 assert.match(css,/\.personal-billing \.pb-estimate-model h3 \{ margin:0;text-align:left;font-size:14px;min-width:0; \}/);
});
test('paid recharge resumes the selected model or universal Key instead of losing the model journey',()=>{
 const code=source.slice(source.indexOf(' function personalRechargeCompact('),source.indexOf(' async function personalBillingPage('));
 for(const [intent,target] of [[{scope:'personal',id:'deepseek-flash'},'#personal/connect/deepseek-flash'],[{scope:'personal',id:'all'},'#personal/connect/all'],[null,'#personal/keys']]){
  const context=vm.createContext({PAY_CHANNELS:{alipay_f2f:{}},payChannel:'alipay_f2f',alipayPay:{scope:'personal',order:{status:'paid'}},readModelIntent:()=>intent,esc:x=>x,ico:()=>'',btn:()=>'',rechargeBreakdown:()=>''});
  const html=vm.runInContext(code+";personalRechargeCompact({recharge:{channels:['alipay_f2f']}})",context);
  assert.ok(html.includes(`href="${target}"`));assert.match(html,/充值成功/);
 }
});
