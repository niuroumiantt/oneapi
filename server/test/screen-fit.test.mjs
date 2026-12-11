import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const script=read('web/screen-fit.js'),css=read('web/screen-fit.css');

test('screen fit only sizes regions and never injects page-turning controls',()=>{
 assert.ok(!/上一页|下一页|sp-controls|sp-surface|data-sp\b|scrollTo\(/.test(script));
 assert.ok(!/\.sp-controls|\.sp-surface|\.sp-chapter|\.doc-chapters/.test(css));
 assert.match(script,/overflow/);
});

test('no shipped page uses the removed screen paging assets or chapter pager',()=>{
 for(const file of [...readdirSync(new URL('../../web',import.meta.url)).filter(name=>/\.(js|css|html)$/.test(name)).map(name=>'web/'+name),'scripts/build_static.py','server/private/workspace-bridge.js']){
  const text=read(file);
  assert.ok(!/screen-pages|ScreenPages|sp-controls|data-screen-local/.test(text),file);
 }
 assert.ok(!/doc-chapters|data-chapter-step|mx-reader-pager|data-mx-page/.test(read('web/docs.js')+read('web/model-explorer.js')));
});

test('compact docs layout sets both columns and rows at the same breakpoint',()=>{
 assert.match(css,/@media\(max-width:860px\)\{#docs-view \.doc-layout\{grid-template-columns:minmax\(0,1fr\);grid-template-rows:76px minmax\(0,1fr\)\}/);
});
