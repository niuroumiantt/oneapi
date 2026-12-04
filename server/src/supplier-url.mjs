import { HttpError } from './core.mjs';

// Shared by reference-key setup and URL validation; no dependency on console routes.
export const OFFICIAL_BASE_URLS = Object.freeze({
  deepseek: 'https://api.deepseek.com',
  zhipu: 'https://open.bigmodel.cn/api/paas/v4',
  zai: 'https://api.z.ai/api/paas/v4'
});
// Official reference hosts are always allowed in addition to the ops-configured hosts.
const OFFICIAL_HOSTS = Object.values(OFFICIAL_BASE_URLS).map(base => new URL(base).hostname);

export function validateLabBaseUrl(raw) {
  let url; try { url = new URL(raw); } catch { throw new HttpError(400, 'API 地址不正确'); }
  const hosts = new Set([...OFFICIAL_HOSTS, ...(process.env.SUPPLIER_LAB_ALLOWED_HOSTS || 'api.deepseek.com').split(',').map(x => x.trim().toLowerCase()).filter(Boolean)]);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.port || !hosts.has(url.hostname.toLowerCase())) throw new HttpError(400, 'API 地址必须是已授权的 HTTPS 主机；由运维配置允许的主机名单');
  if (!/^\/(?:[a-zA-Z0-9._~/-]*)$/.test(url.pathname) || url.pathname.includes('..')) throw new HttpError(400, 'API 路径不正确');
  // Upstream consoles (new-api/one-api "channel" strings) give the bare origin; the OpenAI-compatible API lives under /v1.
  if (url.pathname === '/') url.pathname = '/v1';
  return url.toString().replace(/\/$/, '');
}
