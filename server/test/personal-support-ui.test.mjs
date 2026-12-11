import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../../web/identity.js',import.meta.url),'utf8');
test('support replies and lists scroll instead of turning into pages',()=>{
 const code=source.slice(source.indexOf(' function personalSupportContent('),source.indexOf(' function personalSupportContent(')+4000);
 assert.ok(!/supportTextPage|support-page|support-text-page|pu-pages/.test(code));
});
test('support draft survives list switching and async data loads do not replace active typing',()=>{
 assert.match(source,/supportDraft\[event.target.name\]=event.target.value/);
 assert.match(source,/pageViews.support!=='new'/);
 assert.match(source,/delete panelData\['loading:tickets'\]/);
});

test('one company amount reads the same everywhere: cut to whole fen, never rounded',()=>{
 const end=source.indexOf('\n',source.indexOf(' const employeeYuan=v=>'));
 const code=source.slice(source.indexOf(' const truncYuan=v=>'),end);
 const {truncYuan,employeeYuan}=vm.runInNewContext(code+';({truncYuan,employeeYuan})');
 // 50.195 yuan is ¥50.19 on the banner, the overview card and the key meter alike (the card reads whole fen).
 for(const [yuan,text] of [['50.195','50.19'],['50.199999','50.19'],['50.20','50.20'],['0.29','0.29'],['0','0.00']]){
  assert.equal(employeeYuan(yuan),'¥'+text);
  assert.equal(truncYuan(yuan),text);
 }
});
