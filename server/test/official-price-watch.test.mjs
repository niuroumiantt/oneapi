import test from 'node:test';
import assert from 'node:assert/strict';
import { CHINA_HOLIDAYS, mergeHolidays, holidayYearsMeta } from '../src/china-holidays.mjs';
import { officialPeak } from '../src/official-models.mjs';
import { parseDeepSeekPricing, parseGlmPricing, compareCatalog, htmlToText } from '../src/official-price-watch.mjs';

const DEEPSEEK_FIXTURE = `
模型 & 价格
| 模型 | deepseek-flash (1) | deepseek-v4-pro |
| 价格 (2) | 百万tokens输入 （缓存命中） | 空闲时段 | 0.02元 | 0.15元 |
| | | 高峰时段 | 0.04元 | 0.30元 |
| | 百万tokens输入 （缓存未命中） | 空闲时段 | 1元 | 4.5元 |
| | | 高峰时段 | 2元 | 9.0元 |
| | 百万tokens输出 | 空闲时段 | 4元 | 13.5元 |
| | | 高峰时段 | 8元 | 27.0元 |
(2) 空闲时段价格为高峰时段价格的一半。北京时间周一至周五（不含中国法定节假日）9:00 - 12:00、14:00 - 18:00 为高峰时段；其余时段，包括周末及中国法定节假日全天均为空闲时段。
`;

const GLM_FIXTURE = `
| 模型名称 | 上下文 | 输入单价（元/百万 Tokens） | 输出单价（元/百万 Tokens） | 缓存存储（元/百万 Tokens/小时） | 缓存命中（元/百万 Tokens） |
| GLM-5.3 | 1M | 8 | 28 | 限时免费 | 2 |
| GLM-5.3-Flash | 1M | 0.8 | 2.8 | 限时免费 | 0.23 |
| GLM-5.3-FlashX | 1M | 2 | 7 | 限时免费 | 0.57 |
`;

test('china holidays cover 2026–2027 weekday holidays and leave makeup weekends off-peak', () => {
  assert.ok(CHINA_HOLIDAYS.has('2026-01-01') && CHINA_HOLIDAYS.has('2026-10-05'));
  assert.ok(CHINA_HOLIDAYS.has('2027-02-05') && CHINA_HOLIDAYS.has('2027-09-15'));
  assert.equal(officialPeak(new Date('2026-05-01T02:00:00Z'), CHINA_HOLIDAYS), false);
  assert.equal(officialPeak(new Date('2027-06-09T06:00:00Z'), CHINA_HOLIDAYS), false);
  assert.equal(officialPeak(new Date('2026-05-09T02:00:00Z'), CHINA_HOLIDAYS), false, 'makeup Saturday');
  assert.equal(officialPeak(new Date('2026-11-11T02:00:00Z'), CHINA_HOLIDAYS), true);
  const merged = mergeHolidays(['2099-01-01']);
  assert.ok(merged.has('2026-10-01') && merged.has('2099-01-01'));
  assert.deepEqual(holidayYearsMeta().map(y => y.year), [2026, 2027]);
});

test('DeepSeek fixture parses off-peak and peak rates and the holiday note', () => {
  const p = parseDeepSeekPricing(DEEPSEEK_FIXTURE);
  assert.equal(p.hasHolidayRule, true);
  assert.match(p.peakNote, /法定节假日/);
  assert.deepEqual(p.models['deepseek-flash'], { input: '1', cached: '0.02', output: '4', peak: { input: '2', cached: '0.04', output: '8' } });
  assert.deepEqual(p.models['deepseek-v4-pro'], { input: '4.5', cached: '0.15', output: '13.5', peak: { input: '9', cached: '0.3', output: '27' } });
  const rows = compareCatalog('deepseek', p);
  assert.ok(rows.every(r => r.status === 'match'), JSON.stringify(rows));
});

test('DeepSeek peak prices are compared on their own when only the peak line changes', () => {
  const p = parseDeepSeekPricing(DEEPSEEK_FIXTURE.replace('高峰时段 | 2元', '高峰时段 | 3元'));
  assert.deepEqual(p.models['deepseek-flash'].peak, { input: '3', cached: '0.04', output: '8' });
  const rows = compareCatalog('deepseek', p);
  const flash = rows.find(r => r.catalog_id === 'deepseek-flash');
  assert.equal(flash.status, 'price_diff');
  assert.equal(flash.ours.input, '1', 'off-peak price is still reported as observed');
  assert.match(flash.detail, /官网高峰 3\/0\.04\/8 ≠ 目录 2\/0\.04\/8/);
  assert.equal(rows.find(r => r.catalog_id === 'deepseek-v4-pro').status, 'match');
});

test('DeepSeek peak lines that cannot be read are flagged instead of assumed to be double', () => {
  const withoutPeak = DEEPSEEK_FIXTURE.split('\n').filter(line => !line.includes('高峰时段')).join('\n');
  const p = parseDeepSeekPricing(withoutPeak);
  assert.equal(p.models['deepseek-flash'].peak, undefined);
  assert.deepEqual([p.models['deepseek-flash'].input, p.models['deepseek-flash'].output], ['1', '4']);
  const rows = compareCatalog('deepseek', p);
  assert.ok(rows.every(r => r.status === 'fetch_failed' && r.detail === '官网高峰价未能解析，请人工核对'), JSON.stringify(rows));
});

test('DeepSeek does not borrow a neighboring price when a labeled rate is missing', () => {
  const p = parseDeepSeekPricing(DEEPSEEK_FIXTURE.replace('空闲时段 | 0.02元 | 0.15元', '空闲时段 | 暂不可用'));
  assert.equal(p.models['deepseek-flash'], undefined);
  assert.ok(compareCatalog('deepseek', p).every(r => r.status === 'fetch_failed'));
});

test('DeepSeek HTML table rows expose peak lines placed under each off-peak line', () => {
  const cell = (label, period, flash, pro) => `<tr><td>${label}</td><td>${period}</td><td>${flash}元</td><td>${pro}元</td></tr>`;
  const text = htmlToText('<table>'
    + cell('百万tokens输入 （缓存命中）', '空闲时段', '0.02', '0.15') + cell('', '高峰时段', '0.04', '0.30')
    + cell('百万tokens输入 （缓存未命中）', '空闲时段', '1', '4.5') + cell('', '高峰时段', '2', '9.0')
    + cell('百万tokens输出', '空闲时段', '4', '13.5') + cell('', '高峰时段', '8', '27.0') + '</table>');
  const p = parseDeepSeekPricing(text);
  assert.deepEqual(p.models['deepseek-flash'], { input: '1', cached: '0.02', output: '4', peak: { input: '2', cached: '0.04', output: '8' } });
  assert.deepEqual(p.models['deepseek-v4-pro'].peak, { input: '9', cached: '0.3', output: '27' });
  assert.ok(compareCatalog('deepseek', p).every(r => r.status === 'match'));
});

test('GLM fixture parses catalog rates; price_diff when input changes', () => {
  const p = parseGlmPricing(GLM_FIXTURE);
  assert.deepEqual(p.models['GLM-5.3'], { input: '8', output: '28', cached: '2' });
  assert.deepEqual(p.models['GLM-5.3-Flash'], { input: '0.8', output: '2.8', cached: '0.23' });
  assert.deepEqual(p.models['GLM-5.3-FlashX'], { input: '2', output: '7', cached: '0.57' });
  assert.ok(compareCatalog('glm', p).every(r => r.status === 'match'));
  const bumped = { models: { ...p.models, 'GLM-5.3': { input: '9', output: '28', cached: '2' } } };
  const diff = compareCatalog('glm', bumped).find(r => r.catalog_id === 'glm-5.3');
  assert.equal(diff.status, 'price_diff');
});

test('htmlToText keeps table numbers for DeepSeek-like markup', () => {
  const html = '<table><tr><td>百万tokens输入 （缓存命中）</td><td>空闲时段</td><td>0.02元</td><td>0.15元</td></tr></table>';
  assert.match(htmlToText(html), /0\.02元/);
});

test('GLM HTML table cells parse without merging adjacent model names', () => {
 const text=htmlToText('<table><tr><td>GLM-5.3-Flash</td><td>1M</td><td>0.8</td><td>2.8</td><td>限时免费</td><td>0.23</td></tr></table>');
 assert.deepEqual(parseGlmPricing(text).models['GLM-5.3-Flash'],{input:'0.8',output:'2.8',cached:'0.23'});
 assert.equal(parseGlmPricing(text).models['GLM-5.3'],undefined);
});

test('public feed exposes only featured models, observed prices, freshness and holiday-aware period', async () => {
 const {publicOfficialPrices}=await import('../src/official-price-watch.mjs');
 const now=new Date('2026-11-27T02:00:00Z');
 const sources=[
  {source_id:'deepseek',http_status:200,fetched_at:now,error:null,secret:'must not leak',parsed:{'deepseek-flash':{input:'1',cached:'0.02',output:'4',peak:{input:'2.5',cached:'0.04',output:'8'}}}},
  {source_id:'glm',http_status:200,fetched_at:now,parsed:{'GLM-5.3':{input:'9',cached:'2',output:'28'}},error:null,secret:'must not leak'}];
 const feed=publicOfficialPrices(sources,now);
 assert.deepEqual(feed.models.map(m=>m.id),['deepseek-flash','glm-5.3','glm-5.3-flash']);
 assert.deepEqual(feed.models[0].peak_rates,{miss:2.5,hit:0.04,output:8},'peak is the observed price, not twice the off-peak price');
 assert.equal(feed.models[1].peak_rates,null,'standard-priced models never report a peak');
 assert.equal(feed.models[1].rates.miss,9);
 assert.equal(feed.models[1].status,'fresh');
 assert.equal(feed.models[2].rates,null);
 assert.equal(feed.current_period,'peak');
 assert.ok(!JSON.stringify(feed).includes('secret'));
 assert.equal(publicOfficialPrices(sources,new Date('2026-11-28T02:00:00Z')).models[1].status,'stale');
 assert.equal(publicOfficialPrices([],new Date('2026-10-01T02:00:00Z')).current_period,'offpeak');
 assert.equal(publicOfficialPrices([],new Date('2030-10-01T02:00:00Z')).current_period,null);
 delete sources[0].parsed['deepseek-flash'].peak;
 assert.equal(publicOfficialPrices(sources,now).models[0].peak_rates,null,'unreadable peak is null while off-peak stays observed');
 assert.deepEqual(publicOfficialPrices(sources,now).models[0].rates,{miss:1,hit:0.02,output:4});
 sources[0].http_status=503;
 assert.equal(publicOfficialPrices(sources,now).models[0].rates,null);
});
