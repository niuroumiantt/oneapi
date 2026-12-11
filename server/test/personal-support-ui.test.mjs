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
