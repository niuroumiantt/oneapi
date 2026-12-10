import { hash, HttpError, text, token } from './core.mjs';

const integrationPath = '/api/integrations/workbuddy';
export const callbackPath = integrationPath + '/oauth/callback';
const assistantPath = integrationPath + '/assistant';
const api = 'https://www.workbuddy.cn/openapi/v2';
const scopes = ['user.localassistant.readable', 'user.localassistant.invokable'];
const pendingLifetime = 10 * 60 * 1000;
const maxGrantLifetime = 60 * 60 * 1000;

function sessionBinding(req, production) {
  const name = production ? '__Host-oneapi_staff' : 'oneapi_staff';
  const prefix = name + '=';
  const cookie = (req.headers.cookie || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(prefix));
  if (!cookie) throw new HttpError(401, '请先登录 Semifly 管理员账号');
  return hash(req.staff.subject + '\n' + cookie.slice(prefix.length));
}

export function workbuddyOAuthRoutes(app, cfg, requireStaff, {
  clientId = process.env.WORKBUDDY_CLIENT_ID,
  clientSecret = process.env.WORKBUDDY_CLIENT_SECRET,
  fetchImpl = fetch,
  now = Date.now,
} = {}) {
  const pending = new Map();
  const grants = new Map();
  const redirectUri = new URL(callbackPath, cfg.origin).href;

  function configured(req, res, next) {
    if (!clientId || !clientSecret) throw new HttpError(503, 'WorkBuddy 应用凭据尚未配置');
    next();
  }

  function cleanup() {
    const time = now();
    for (const records of [pending, grants]) {
      for (const [key, record] of records) {
        if (record.expiresAt <= time) records.delete(key);
      }
    }
  }

  async function request(path, init) {
    let response;
    let payload;
    try {
      response = await fetchImpl(api + path, {
        ...init, redirect: 'error', signal: AbortSignal.timeout(15000),
      });
      payload = await response.json();
    } catch {
      throw new HttpError(502, 'WorkBuddy API 暂时不可用');
    }
    if (!response.ok || payload?.error) {
      if (response.status === 401 || response.status === 403) {
        throw new HttpError(response.status, 'WorkBuddy 拒绝当前应用授权');
      }
      throw new HttpError(502, 'WorkBuddy API 拒绝请求');
    }
    return payload;
  }

  app.get(integrationPath + '/oauth/start', configured, requireStaff, (req, res) => {
    if (req.method !== 'GET') return res.sendStatus(405);
    cleanup();
    const binding = sessionBinding(req, cfg.production);
    if (!pending.has(binding) && pending.size >= 64) {
      throw new HttpError(429, 'WorkBuddy 授权请求过多，请稍后重试');
    }
    const state = token();
    pending.set(binding, {state, expiresAt: now() + pendingLifetime});
    const url = new URL(api + '/authorize');
    url.search = new URLSearchParams({
      response_type: 'code', client_id: clientId, redirect_uri: redirectUri,
      scope: scopes.join(' '), state,
    }).toString();
    res.redirect(303, url.href);
  });

  app.get(callbackPath, (req, res, next) => {
    if (req.method !== 'GET') return res.sendStatus(405);
    if (typeof req.query.state !== 'string' || !req.query.state ||
        (!req.query.error && (typeof req.query.code !== 'string' || !req.query.code))) {
      throw new HttpError(400, '缺少 WorkBuddy 授权回调参数');
    }
    next();
  }, configured, requireStaff, async (req, res) => {
    cleanup();
    const binding = sessionBinding(req, cfg.production);
    const flow = pending.get(binding);
    if (!flow || flow.state !== req.query.state) {
      throw new HttpError(400, 'WorkBuddy 授权已过期或与当前登录会话不匹配');
    }
    pending.delete(binding);
    if (req.query.error) throw new HttpError(400, 'WorkBuddy 授权未完成');
    if (!grants.has(binding) && grants.size >= 64) {
      throw new HttpError(429, 'WorkBuddy 授权会话过多，请稍后重试');
    }
    const payload = await request('/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', code: req.query.code, redirect_uri: redirectUri,
        client_id: clientId, client_secret: clientSecret,
      }),
    });
    const expiresIn = Number(payload?.expires_in);
    if (typeof payload?.access_token !== 'string' || !payload.access_token ||
        String(payload.token_type).toLowerCase() !== 'bearer' ||
        !Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new HttpError(502, 'WorkBuddy 未返回有效的访问令牌');
    }
    const granted = new Set(String(payload.scope || '').split(/\s+/));
    if (!scopes.every(scope => granted.has(scope))) {
      throw new HttpError(403, 'WorkBuddy 尚未授予本地助理读取或执行权限');
    }
    grants.set(binding, {
      accessToken: payload.access_token, expiresAt: now() + Math.min(expiresIn * 1000, maxGrantLifetime),
    });
    res.redirect(303, assistantPath);
  });

  async function assistant(req, res, path, data) {
    cleanup();
    const binding = sessionBinding(req, cfg.production);
    const grant = grants.get(binding);
    if (!grant) throw new HttpError(401, '请先为当前会话连接 WorkBuddy');
    const headers = { Authorization: 'Bearer ' + grant.accessToken, Accept: 'application/json' };
    if (data) headers['Content-Type'] = 'application/json';
    const result = await request(path, {
      method: req.method === 'HEAD' ? 'GET' : req.method,
      headers, body: data && JSON.stringify(data),
    });
    if (result?.code !== 0 || !result.data) {
      throw new HttpError(502, 'WorkBuddy 本地助理返回了失败状态');
    }
    res.json(result.data);
  }

  app.get(assistantPath, configured, requireStaff,
    (req, res) => assistant(req, res, '/localassistant'));
  app.get(assistantPath + '/messages', configured, requireStaff, (req, res) => {
    const query = req.query.message_id === undefined
      ? {limit: '20'} : {message_id: text(req.query.message_id, 'WorkBuddy 消息标识', 256)};
    return assistant(req, res, '/localassistant/message?' + new URLSearchParams(query));
  });
  app.post(assistantPath + '/messages', configured, requireStaff, (req, res) => {
    const content = text(req.body?.content, '消息', 4000);
    return assistant(req, res, '/localassistant/message', {content, msg_type: 'text'});
  });
}
