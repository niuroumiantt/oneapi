// Collect request structure only, never the employee's conversation text.
import { createHash } from 'node:crypto';

export const FEATURES = [
 ['basic', '基础对话'], ['stream', '流式输出'], ['tools', '工具调用'], ['tool_choice', '指定工具'], ['image', '图片输入'], ['json', 'JSON 输出'],
 ['effort_low', '思考·低'], ['effort_medium', '思考·中'], ['effort_high', '思考·高'], ['effort_max', '思考·超高'],
 ['thinking_on', '开启思考'], ['thinking_off', '关闭思考'], ['out_8k', '输出 ≥8K'], ['out_32k', '输出 ≥32K'], ['ctx_32k', '上下文 ≥32K'], ['ctx_128k', '上下文 ≥128K']
];
const MAX_TOOLS_JSON = 256 * 1024;
const textChars = content => typeof content === 'string' ? content.length : Array.isArray(content) ? content.reduce((n, p) => n + (typeof p?.text === 'string' ? p.text.length : 0), 0) : 0;
const partTypes = content => Array.isArray(content) ? [...new Set(content.map(p => String(p?.type || 'unknown')))] : ['text'];
const hasImage = messages => messages.some(m => Array.isArray(m?.content) && m.content.some(p => ['image_url', 'input_image', 'image'].includes(p?.type)));

/** Which matrix columns a request exercises. */
export function featuresOf(body) {
 const f = new Set(['basic']), messages = Array.isArray(body?.messages) ? body.messages : [];
 const tools = Array.isArray(body?.tools) ? body.tools : Array.isArray(body?.functions) ? body.functions : [];
 if (body?.stream === true) f.add('stream');
 if (tools.length) f.add('tools');
 const choice = body?.tool_choice ?? body?.function_call;
 if (choice && typeof choice === 'object' || choice === 'required') f.add('tool_choice');
 if (hasImage(messages)) f.add('image');
 if (['json_object', 'json_schema'].includes(body?.response_format?.type)) f.add('json');
 const effort = String(body?.reasoning_effort ?? body?.reasoning?.effort ?? '').toLowerCase();
 if (['minimal', 'low'].includes(effort)) f.add('effort_low');
 else if (effort === 'medium') f.add('effort_medium');
 else if (effort === 'high') f.add('effort_high');
 else if (['xhigh', 'max', 'maximum'].includes(effort)) f.add('effort_max');
 const kw = body?.chat_template_kwargs || {};
 const thinking = body?.thinking?.type ?? (typeof body?.thinking === 'boolean' ? (body.thinking ? 'enabled' : 'disabled') : null)
  ?? (typeof body?.enable_thinking === 'boolean' ? (body.enable_thinking ? 'enabled' : 'disabled') : null)
  ?? (typeof kw.enable_thinking === 'boolean' ? (kw.enable_thinking ? 'enabled' : 'disabled') : typeof kw.thinking === 'boolean' ? (kw.thinking ? 'enabled' : 'disabled') : null);
 if (thinking === 'enabled') f.add('thinking_on');
 if (thinking === 'disabled') f.add('thinking_off');
 const out = Number(body?.max_tokens ?? body?.max_completion_tokens ?? 0);
 if (out >= 8192) f.add('out_8k');
 if (out >= 32768) f.add('out_32k');
 // About 3.5 bytes of serialized prompt per token across Chinese, English and JSON.
 const tokens = Buffer.byteLength(JSON.stringify({ messages, tools })) / 3.5;
 if (tokens >= 32000) f.add('ctx_32k');
 if (tokens >= 128000) f.add('ctx_128k');
 return FEATURES.map(([k]) => k).filter(k => f.has(k));
}

/** The request's structure without any conversation text; tool schemas are the agent's, not the employee's. */
export function shapeOf(body) {
 const messages = Array.isArray(body?.messages) ? body.messages : [];
 const params = {};
 for (const [k, v] of Object.entries(body || {})) {
  if (['messages', 'tools', 'functions', 'model', 'user', 'metadata', 'prompt_cache_key', 'safety_identifier'].includes(k)) continue;
  if (v === null || ['number', 'boolean'].includes(typeof v)) params[k] = v;
  else if (typeof v === 'string') params[k] = v.slice(0, 80);
  else { const json = JSON.stringify(v); params[k] = json.length <= 2000 ? v : '[太大，未保存]'; }
 }
 const tools = Array.isArray(body?.tools) ? body.tools : Array.isArray(body?.functions) ? body.functions : [];
 const toolsJson = JSON.stringify(tools);
 return {
  params,
  tool_key: Array.isArray(body?.functions) && !Array.isArray(body?.tools) ? 'functions' : 'tools',
  tool_count: tools.length,
  tool_names: tools.slice(0, 60).map(t => String(t?.function?.name ?? t?.name ?? '').slice(0, 60)),
  tools: tools.length && toolsJson.length <= MAX_TOOLS_JSON ? tools : null,
  system_chars: messages.filter(m => ['system', 'developer'].includes(m?.role)).reduce((n, m) => n + textChars(m.content), 0),
  total_chars: messages.reduce((n, m) => n + textChars(m?.content), 0) + (tools.length ? toolsJson.length : 0),
  messages: messages.slice(-40).map(m => ({ role: String(m?.role || '').slice(0, 20), chars: textChars(m?.content), parts: partTypes(m?.content), tool_calls: Array.isArray(m?.tool_calls) ? m.tool_calls.length : 0 })),
  message_count: messages.length
 };
}

export function profileSignature(client, body) {
 const keys = Object.keys(body || {}).filter(k => !['messages', 'model', 'user', 'metadata'].includes(k)).sort();
 return createHash('sha256').update(JSON.stringify([client || '', featuresOf(body), keys])).digest('hex').slice(0, 32);
}

/** Learns a format from a real call. Returns the signature at once; the write happens in the background. */
export function recordProfile(pool, origin, body, rejection = null) {
 let signature;
 try { signature = profileSignature(origin.client, body); } catch { return null; }
 const client = origin.client || '未识别的工具';
 pool.query(`INSERT INTO acceptance_profiles(signature,client,client_detail,features,shape,seen_count,rejected_count,last_error) VALUES($1,$2,$3,$4,$5,1,$6,$7)
  ON CONFLICT(signature) DO UPDATE SET seen_count=acceptance_profiles.seen_count+1,rejected_count=acceptance_profiles.rejected_count+EXCLUDED.rejected_count,
   last_error=COALESCE(EXCLUDED.last_error,acceptance_profiles.last_error),client_detail=EXCLUDED.client_detail,last_seen=now(),
   shape=CASE WHEN acceptance_profiles.last_seen<now()-interval '1 hour' THEN EXCLUDED.shape ELSE acceptance_profiles.shape END`,
 [signature, client, origin.detail || null, featuresOf(body), shapeOf(body), rejection ? 1 : 0, rejection ? String(rejection).slice(0, 300) : null]).catch(() => {});
 return signature;
}
