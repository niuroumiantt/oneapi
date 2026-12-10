import assert from 'node:assert/strict';
import test from 'node:test';
import { callbackPath, workbuddyOAuthRoutes } from '../src/workbuddy-oauth.mjs';

const integration = '/api/integrations/workbuddy';
const scopes = 'user.localassistant.readable user.localassistant.invokable';

function fixture(options = {}) {
  const routes = new Map();
  const calls = [];
  const record = method => (path, ...handlers) => routes.set(method + ' ' + path, handlers);
  const app = {get: record('GET'), post: record('POST')};
  const auth = (req, _res, next) => {
    if (!req.staff) throw Error('Missing Semifly session');
    next();
  };
  const fetchImpl = async (url, init) => {
    calls.push({url, init});
    return Response.json(url.endsWith('/token') ? {
      access_token: 'test-token', expires_in: 3600, token_type: 'Bearer',
      scope: options.granted ?? scopes,
    } : {code: 0, data: {online: true}});
  };
  workbuddyOAuthRoutes(app, {origin: 'https://semifly.cn', production: true}, auth, {
    clientId: 'test-client', clientSecret: options.secret ?? 'test-secret', fetchImpl,
  });
  async function run(method, path, request = {}) {
    const req = {
      method, query: {}, staff: {subject: 'test-admin'},
      headers: {cookie: '__Host-oneapi_staff=test-session'}, ...request,
    };
    const output = {};
    const res = {
      redirect(status, location) { Object.assign(output, {status, location}); },
      json(data) { output.data = data; },
    };
    for (const handler of routes.get(method + ' ' + path)) {
      await handler(req, res, () => {});
    }
    return output;
  }
  return {run, calls};
}

test('WorkBuddy OAuth requests only local assistant permissions and keeps credentials server-side', async () => {
  const {run, calls} = fixture();
  const start = await run('GET', integration + '/oauth/start');
  const params = new URL(start.location).searchParams;
  assert.equal(params.get('scope'), scopes);
  assert.equal(params.get('redirect_uri'), 'https://semifly.cn' + callbackPath);
  assert.equal(params.has('client_secret'), false);
  const query = {state: params.get('state'), code: 'test-code'};
  await assert.rejects(run('GET', callbackPath, {
    query, headers: {cookie: '__Host-oneapi_staff=other-session'},
  }), {status: 400});
  assert.equal(calls.length, 0);
  const done = await run('GET', callbackPath, {query});
  assert.equal(done.location, integration + '/assistant');
  assert.equal(calls[0].init.body.get('client_secret'), 'test-secret');
  assert.equal(calls[0].init.body.get('redirect_uri'), params.get('redirect_uri'));
  await assert.rejects(run('GET', callbackPath, {query}), {status: 400});
  const status = await run('GET', done.location);
  assert.deepEqual(status.data, {online: true});
  await run('GET', done.location + '/messages', {query: {message_id: 'msg-next'}});
  assert.match(calls.at(-1).url, /message\?message_id=msg-next$/);
  await run('POST', done.location + '/messages', {body: {content: '测试消息'}});
  assert.deepEqual(JSON.parse(calls.at(-1).init.body), {content: '测试消息', msg_type: 'text'});
  assert.equal(calls.at(-1).init.headers.Authorization, 'Bearer test-token');
  assert.equal(calls.filter(call => call.url.endsWith('/token')).length, 1);
});

test('WorkBuddy OAuth refuses a partial grant and rejects an unconfigured start', async () => {
  const {run} = fixture({granted: 'user.localassistant.readable'});
  const {location} = await run('GET', integration + '/oauth/start');
  const state = new URL(location).searchParams.get('state');
  await assert.rejects(run('GET', callbackPath, {query: {state, code: 'test-code'}}), {status: 403});
  await assert.rejects(run('GET', integration + '/assistant'), {status: 401});
  const disabled = fixture({secret: ''});
  await assert.rejects(disabled.run('GET', integration + '/oauth/start'), {status: 503});
  await assert.rejects(disabled.run('GET', callbackPath), {status: 400});
});
