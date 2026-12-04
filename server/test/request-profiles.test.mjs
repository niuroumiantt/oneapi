import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES, featuresOf, shapeOf, profileSignature, recordProfile } from '../src/request-profiles.mjs';
import { syntheticBody, replayBody } from '../src/acceptance.mjs';

const tool = { type: 'function', function: { name: 'get_time', parameters: { type: 'object' } } };

test('request features retain their order and match every synthetic acceptance column', () => {
  for (const [feature] of FEATURES) assert.ok(featuresOf(syntheticBody(feature)).includes(feature), feature);
  assert.deepEqual(featuresOf({ stream: true, functions: [tool.function], function_call: 'required',
    reasoning: { effort: 'maximum' }, chat_template_kwargs: { enable_thinking: false },
    max_completion_tokens: 32768, response_format: { type: 'json_schema' },
    messages: [{ content: [{ type: 'input_image' }] }] }),
  ['basic', 'stream', 'tools', 'tool_choice', 'image', 'json', 'effort_max', 'thinking_off', 'out_8k', 'out_32k']);
});

test('profile shapes retain schemas and structure without conversation or identity fields', () => {
  const body = { model: 'secret-model', user: 'secret-user', metadata: { secret: true },
    prompt_cache_key: 'secret-cache', safety_identifier: 'secret-id', stream: true, tools: [tool],
    messages: [{ role: 'system', content: 'private-system' },
      { role: 'user', content: [{ type: 'text', text: 'private-user' }, { type: 'image_url', image_url: { url: 'private-image' } }] }] };
  const shape = shapeOf(body);
  assert.deepEqual(shape.params, { stream: true });
  assert.deepEqual(shape.tools, [tool]);
  assert.equal(shape.system_chars, 14);
  assert.deepEqual(shape.messages[1], { role: 'user', chars: 12, parts: ['text', 'image_url'], tool_calls: 0 });
  assert.doesNotMatch(JSON.stringify(shape), /private-|secret-/);
  const replay = replayBody({ shape, features: featuresOf(body) }, 'target-model');
  assert.equal(replay.model, 'target-model');
  assert.deepEqual(replay.tools, [tool]);
  assert.doesNotMatch(JSON.stringify(replay), /private-|secret-/);
  const oversized = shapeOf({ functions: [{ name: 'large', description: 'x'.repeat(256 * 1024) }] });
  assert.equal(oversized.tool_key, 'functions');
  assert.equal(oversized.tools, null);
  assert.deepEqual(oversized.tool_names, ['large']);
});

test('profile signatures ignore conversation and model but distinguish client and feature sets', () => {
  const body = { model: 'a', messages: [{ role: 'user', content: 'one' }], stream: true };
  const signature = profileSignature('client', body);
  assert.match(signature, /^[0-9a-f]{32}$/);
  assert.equal(profileSignature('client', { stream: true, messages: [{ role: 'user', content: 'two' }], model: 'b' }), signature);
  assert.notEqual(profileSignature('other', body), signature);
  assert.notEqual(profileSignature('client', { ...body, stream: false }), signature);
});

test('profile recording returns synchronously, bounds rejections and absorbs background write errors', async () => {
  let params;
  const pool = { query(sql, values) {
    assert.match(sql, /ON CONFLICT\(signature\) DO UPDATE/);
    params = values;
    return Promise.reject(new Error('unavailable'));
  } };
  const body = { messages: [{ role: 'user', content: 'private-text' }] };
  const signature = recordProfile(pool, { client: 'client', detail: 'version' }, body, 'x'.repeat(400));
  assert.equal(signature, profileSignature('client', body));
  assert.equal(params[0], signature);
  assert.equal(params[2], 'version');
  assert.equal(params[5], 1);
  assert.equal(params[6].length, 300);
  assert.doesNotMatch(JSON.stringify(params), /private-text/);
  assert.equal(recordProfile(pool, {}, body), profileSignature(undefined, body));
  assert.equal(params[1], '未识别的工具');
  assert.equal(params[5], 0);
  assert.equal(params[6], null);
  const circular = {}; circular.tools = [circular];
  assert.equal(recordProfile({ query() { assert.fail('must not write an invalid profile'); } }, {}, circular), null);
  await Promise.resolve();
});
