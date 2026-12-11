import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('personal compare assets ship together and scoped mode retains enterprise renderer',()=>{
 const html=readFileSync(new URL('../../web/compare.html',import.meta.url),'utf8');
 const build=readFileSync(new URL('../../scripts/build_static.py',import.meta.url),'utf8');
 for(const asset of ['personal-compare.js','personal-compare.css']){assert.ok(html.includes(asset));assert.ok(build.includes(asset));}
 const source=readFileSync(new URL('../../web/identity.js',import.meta.url),'utf8');assert.ok(source.includes("${panelOrg?'':'&personal=1'}"));
});
test('balance bar uses server refund eligibility rather than treating all paid balance as refundable',()=>{
 const source=readFileSync(new URL('../../web/identity.js',import.meta.url),'utf8');
 const fn=source.slice(source.indexOf(' function personalBalanceBar('),source.indexOf(' function personalRechargeCompact('));
 assert.match(fn,/const refund=split\?\.refundable_fen/);assert.match(fn,/refund==null\?'查看可退金额'/);
});

test('third party endpoint and manual model stay in the reference connection',()=>{
 const source=readFileSync(new URL('../../web/personal-compare.js',import.meta.url),'utf8');
 assert.ok(source.includes('sourceRow.append(sourceLabel,refSettings)'));
 assert.ok(source.includes("modelRow.append(modelLabel,$('manual-model-wrap'))"));
 assert.ok(!source.includes("showAdvanced('reference')"));
});
test('long compare answers scroll inside their box instead of turning into pages',()=>{
 const source=readFileSync(new URL('../../web/personal-compare.js',import.meta.url),'utf8');
 assert.ok(!/上一页|下一页|paging\(|cp-pager/.test(source));
 assert.match(readFileSync(new URL('../../web/personal-compare.css',import.meta.url),'utf8'),/\.cp-result-body\{[^}]*overflow:auto/);
});
