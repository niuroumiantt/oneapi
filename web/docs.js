/* Public documentation and FAQ at #docs. Content mirrors the live API: keep limits and error codes in step with server/src/employee-credit.mjs. */
(() => {
 'use strict';
 const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
 const BASE = () => location.origin + '/v1';
 const code = (text, lang = '') => `<div class="doc-code"><div class="doc-code-head"><span>${esc(lang)}</span><button type="button" data-doc-copy>复制</button></div><pre><code>${esc(text)}</code></pre></div>`;
 const note = (text, kind = 'info') => `<div class="doc-note ${kind}">${text}</div>`;
 const table = (heads, rows) => `<div class="doc-table"><table><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 const link = (page, text) => `<a href="#docs/${page}">${text}</a>`;
 // Same catalog as the 模型广场 and the gateway (model-catalog.js); models without a route are left out.
 const MODELS = (window.SemiflyModels || []).filter(m => m.verified);
 const curl = () => `curl ${BASE()}/chat/completions \\
  -H "Authorization: Bearer $SEMIFLY_API_KEY" \\
  -H "Content-Type: application/json" \\
  -H "X-Semifly-Client: my-script" \\
  -d '{
    "model": "deepseek-flash",
    "messages": [{"role": "user", "content": "用一句话介绍你自己"}],
    "max_tokens": 512
  }'`;
 const python = () => `from openai import OpenAI
import os

client = OpenAI(
    base_url="${BASE()}",
    api_key=os.environ["SEMIFLY_API_KEY"],
    default_headers={"X-Semifly-Client": "my-script"},
)
reply = client.chat.completions.create(
    model="deepseek-flash",
    messages=[{"role": "user", "content": "用一句话介绍你自己"}],
    max_tokens=512,
)
print(reply.choices[0].message.content)
print(reply.usage)`;
 const node = () => `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${BASE()}",
  apiKey: process.env.SEMIFLY_API_KEY,
  defaultHeaders: { "X-Semifly-Client": "my-script" },
});
const reply = await client.chat.completions.create({
  model: "deepseek-flash",
  messages: [{ role: "user", content: "用一句话介绍你自己" }],
  max_tokens: 512,
});
console.log(reply.choices[0].message.content, reply.usage);`;

 // Error codes the API returns today. Anchors are linked from error.doc_url.
 const ERRORS = [
  ['400', 'invalid_request', '请求格式不对：不是 JSON 对象；messages 为空或超过 500 条；n 不等于 1；max_tokens 不在 1–32768；同时传了 max_tokens 和 max_completion_tokens。', '否', '不要重试。按 message 里的提示修改参数。'],
  ['401', 'invalid_api_key', 'Key 写错、已停用，或者 Key 的主人已离开企业、账号被停用。', '否', '检查 Authorization 是否为 “Bearer ” 加完整 Key；到“密钥”页确认 Key 仍可用，必要时停用后重新生成。'],
  ['402', 'insufficient_quota', '可用额度或 Key 上限不足以覆盖这次调用的预留上限（输入长度 + max_tokens）。', '否', '调小 max_tokens 或缩短上下文；付费账户可购买额度包或调整 Key 上限；内部账户请管理者追加额度。'],
  ['403', 'model_not_allowed', '模型名不在开放列表里。', '否', '用 GET /v1/models 查看可用模型，确认 model 字段拼写。'],
  ['413', 'request_too_large', '单次请求超过 8MB。通常是 Agent 的对话太长、读入了大文件。', '否', '在 Agent 里新开对话，或让它压缩上下文；不要把整个仓库或大文件塞进一次请求。'],
  ['429', 'rate_limit_exceeded', '同一把 Key 一分钟内超过上限（默认 60 次）。响应头带 Retry-After: 60。', '否', '按 Retry-After 等待后重试；批量任务请加间隔，或请企业管理者在“员工”页调高这把 Key 的每分钟上限。'],
  ['429', 'concurrency_limit_exceeded', '同一个人同时进行的请求超过这把 Key 的上限（默认 10 个，名下所有 Key 合计）。响应头带 Retry-After: 5。', '否', '降低并发，等前面的请求结束再发；自动化任务可请企业管理者调高这把 Key 的同时请求数。'],
  ['429', 'person_tpm_exceeded', '同一个人最近一分钟用掉的 Token 超过席位上限（默认 300 万，输入加输出，含缓存命中；名下所有 Key 共用）。响应头带 Retry-After。', '否', '按 Retry-After 等待后重试；批量任务请降低并发或分批。'],
  ['429', 'organization_limit_exceeded', '贵公司所有人加起来同时进行的请求超过上限（默认 10 个），或最近一分钟用掉的 Token 超过上限（默认 200 万，输入加输出，含缓存命中）。响应头带 Retry-After。', '否', '按 Retry-After 等待后重试；批量任务请降低并发或分批。需要更高的公司上限请联系我们。'],
  ['429', 'upstream_rate_limited', '上游供应商限流（全平台共用的上游额度满了），网关已经换过所有可用线路。不是你的额度问题，本次不扣费。响应头带 Retry-After。', '否', '按 Retry-After 等待后重试。'],
  ['429', 'gateway_busy', '平台总通道繁忙：所有企业加起来同时进行的请求或每分钟 Token 到了平台上限。不是你的额度问题。响应头带 Retry-After。', '否', '按 Retry-After 等几秒后重试。'],
  ['502', 'upstream_error', '上游模型服务调用失败。', '否', '可以重试，建议指数退避（1s、2s、4s…，最多 3 次）。持续出现请换模型或提交工单。'],
  ['504', 'upstream_timeout', '请求超时：流式请求里上游连续 60 秒没有输出，或单次请求超过 15 分钟。流式输出中途超时的，会先收到已生成的内容，再收到一条带 error 的数据，之后没有 [DONE]。', '开始输出前超时不扣；输出中途超时按已生成的部分结算', '可以重试一次。长回答请用流式（stream: true）；回答很长时调小 max_tokens 或拆成几次请求。'],
  ['502', 'upstream_bad_response', '上游返回了无法解析的内容。', '可能', '可以重试一次；仍失败请把 request_id 发给我们。'],
  ['503', 'model_unavailable', '模型暂时不可用：上游未接通、已暂停或正在维护。', '否', '看工作台“模型状态”的红绿灯，换一个绿灯模型；稍后再试。'],
  ['503', 'service_unavailable', '服务暂不可用，例如企业的公司额度尚未开通。', '否', '联系企业管理者，或稍后再试。'],
  ['500', 'server_error', '我们这边出现了意外错误。', '否', '可以重试；持续出现请带上 request_id 提交工单。']
 ];

 const PAGES = [
  { id: 'quickstart', group: '开始', title: '快速开始', body: () => `
<p class="doc-lead">三步发出第一个请求。semifly 的接口与 OpenAI Chat Completions 兼容，现有的 OpenAI SDK 和大多数 Agent 工具改一下地址和 Key 就能用。</p>
<h2 id="step-1">1. 拿到 API Key</h2>
<p>登录工作台，在“账单”页购买额度包并完成付款后，进入“密钥”页选择已开放模型和消费上限，生成 API Key。若页面提示付费调用尚未开放，请先提交工单登记需求；开放后按此流程操作。企业内部额度用户仍使用企业空间的原有密钥入口。完整 Key 只显示这一次，请立即保存到密码管理器或环境变量。</p>
${note('客户付费通道按账户开放状态提供服务：充值默认 1:1，输入折扣码才打折；调用按官方 Token 单价、高峰倍率和模型算力倍率计算。内部公司额度与客户实付余额分别记账。')}
<h2 id="step-2">2. 发出第一个请求</h2>
${table(['项目', '值'], [['接口地址（Base URL）', `<code>${esc(BASE())}</code>`], ['鉴权', '<code>Authorization: Bearer 你的 Key</code>'], ['模型', `<code>deepseek-flash</code> 等，见 ${link('models', '可用模型')}`]])}
<p>先把 Key 放进环境变量：</p>${code('export SEMIFLY_API_KEY="你的平台Key"', 'Shell')}
${code(curl(), 'curl')}${code(python(), 'Python')}${code(node(), 'Node.js')}
<h2 id="step-3">3. 接入你常用的工具</h2>
<p>WorkBuddy、Cursor、Cline、Roo Code 等工具的填写位置见 ${link('tools', '接入指南')}。遇到报错先看 ${link('errors', '错误码')}，每个错误都写了能不能重试、怎么处理。</p>` },

  { id: 'workspaces', group: '开始', title: '工作台与不同身份', body: () => `
<p class="doc-lead">登录后进入工作台。个人用户、VIP 会员、使用公司额度的企业员工，看到的主体板块是一样的；只有企业空间和员工推广工作台是另外两套菜单。</p>
<h2 id="same">个人、VIP、企业员工：同一套板块</h2>
<p>这三类身份在工作台里都看到：<b>概览 · 我的模型 · 生成 API 密钥 · API 密钥用量 · API 对比 · 充值与账单 · 支持</b>。在“我的模型”选模型并接入，在“生成 API 密钥”创建与管理 Key，在“API 密钥用量”按模型或按 Key 查看用量与费用，在“API 对比”比较模型。用法一致，不必按身份另学一套。</p>
<h2 id="billing-same">充值与账单：个人与 VIP 相同</h2>
<p>个人用户和 VIP 会员进入的是同一个“充值与账单”页，充值、资金流水、退款、发票的入口和内容完全相同。VIP 身份只多出合作计划相关入口，不改变额度、退款或发票规则。</p>
<h2 id="vip">VIP 会员多出来的入口</h2>
<ul><li>侧边栏底部显示“VIP 工作台”（普通个人为“去申请 VIP”），身份标签显示“VIP 会员”。</li><li>另有独立的 VIP 合作计划页面，承载合作与推广内容。</li></ul>
<h2 id="employee">企业员工的差异</h2>
<p>企业员工用公司分配的额度，工作台里显示“公司可用额度”，<b>不能自己充值</b>。“充值与账单”页可以看到额度和流水，但没有自助充值入口；额度不够时联系企业管理者调整。板块名称和入口与个人一致。</p>
<h2 id="org">另外两套菜单</h2>
<ul><li><b>企业空间</b>：进入某个企业后是另一套菜单——概览 · 模型 · 密钥 · 用量 · 设置 · 员工 · 账单 · 支持 · API 对比。其中“员工、账单、设置”只有企业管理者可见，文案也从“我的模型 / 生成 API 密钥 / API 密钥用量 / 充值与账单”相应改为“模型 / 密钥 / 用量 / 账单”。</li><li><b>员工推广工作台</b>：老板或推广场景下只有“员工管理”和“公司 API 用量”两个板块，以及“返回老板账号”。</li></ul>
<p>简单说：在个人 API 工作台范围内，三类身份看到的一样；个人和 VIP 的充值账单也一样。跨到企业空间或推广工作台，才是另一套菜单。</p>` },

  { id: 'keys', group: '基础概念', title: 'API Key 与安全', body: () => `
<p class="doc-lead">API Key 就是调用接口的密码。谁拿到它，谁就能用你的额度调用模型。</p>
<h2 id="create">生成与查看</h2>
<ul><li>付费账户最多保留 <b>10 把</b>有效 Key；到达上限后可停用一把再创建，停用的 Key 仍保留历史记录。内部额度按员工限制，建议按用途分开，例如“WorkBuddy”“周报脚本”。</li><li>每把 Key 的消费上限是它自己的封顶，不占用或切分账户额度；各 Key 上限加起来可以超过账户余额，但<b>共用同一个额度池</b>，账户余额用完时所有 Key 一起停止。</li><li>完整 Key 只在生成时显示一次；之后只显示尾号等摘要。付费用量在“用量”页查看。</li><li>付费 Key 绑定账户和已选择模型；停用不影响历史账单。</li></ul>
<h2 id="safe">保管建议</h2>
<ul><li>放在环境变量或密码管理器里，不要写进代码仓库、截图、聊天记录或工单。</li><li>不同工具用不同 Key，出问题时只停用一把。</li><li>怀疑泄露：立即在“密钥”页停用，再生成新的。停用即时生效。</li></ul>
<h2 id="leave">员工离开企业时</h2>
<p>员工被停用或移出企业后，名下所有 Key 立即失效，已发生的调用记录保留。</p>` },

  { id: 'tokens', group: '基础概念', title: 'Token 是什么', body: () => `
<p class="doc-lead">Token 是模型处理文字的基本单位，计费按 Token 数计算，不按字数或次数。</p>
<h2 id="estimate">大致换算</h2>
${table(['内容', '大约'], [['1 个汉字', '0.6 – 1 个 Token'], ['1 个英文单词', '1 – 1.5 个 Token'], ['1000 个汉字的文章', '约 600 – 1000 个 Token']])}
${note('以上只是估算，不同模型的分词方式不同。实际用量以接口返回的 <code>usage</code> 为准。')}
<h2 id="kinds">三种 Token</h2>
${table(['类型', '含义', '计价'], [['输入（未命中缓存）', '你这次发给模型的全部内容：系统提示、历史对话、工具说明、文件内容', '输入价'], ['输入（命中缓存）', '和最近请求开头相同、模型复用了缓存的部分', '缓存价，通常远低于输入价'], ['输出', '模型生成的内容，包括思考过程', '输出价']])}
<h2 id="agent">为什么用 Agent 时 Token 特别多</h2>
<p>Agent 每发一句话，都会把系统提示、几十个工具说明和之前的整段对话一起发过去。对话越长，每一轮的输入就越大。一段长任务里单次输入几十万 Token 很常见。</p>
<ul><li>一件事做完就新开对话，比在同一个对话里一直聊省得多。</li><li>前缀稳定的长对话能命中缓存，缓存部分按低价计。</li></ul>` },

  { id: 'billing', group: '基础概念', title: '计费与额度', body: () => `
<h2 id="price">价格与充值</h2>
<p><b>充多少到账多少</b>：不输入折扣码时，实付 ¥100 就到账 ¥100 额度，全部记为红色实付。只有在你输入了有效的折扣码时才打折——例如 9 折码，实付 ¥90 到账 ¥100，其中 ¥90 是红色实付、¥10 是绿色赠送。折扣按实付比例换算，订单固定到账额度与实付金额。VIP 身份不自动打折。新充值使用通用额度，已购的历史专属额度仍按原批次使用。</p>
<h2 id="credit-mult">模型算力倍率</h2>
<p>所有模型按<b>算力倍率</b>消耗同一额度池。我们定义的倍率直接乘在官方 Token 单价上：<b>1x</b> 按官价计费，<b>0.5x</b> 半价、<b>0.75x</b> 七五折、<b>1.75x</b> 为官价的 175%。实际扣费 = 官方 Token 价格 × 高峰倍率 × 模型倍率。这个口径与其他产品中表示积分系数或套餐额度的倍率不同，请以本页公式为准。</p>
<h2 id="validity">有效期与适用范围</h2>
<p>新充值的<b>通用额度</b>可用于已开放模型。历史专属额度仍限对应模型。用量先扣红色实付、扣完再扣绿色赠送。实付长期有效；赠送额度自充值日起 <b>180 天</b>有效，过期自动作废，不影响实付。</p>
<h2 id="refund">额度包退款</h2>
<p>进度条按官价面额铺满：左段绿色是赠送（面额 − 实付），右段红色是实付。用量先扣红色、再扣绿色。符合自助条件的额度包可随时申请退款、不收手续费，只退<strong>红色实付剩余</strong>；绿色赠送因付款而赠，退款时整条收回并关闭该额度包。例如三折买 ¥100（实付 ¥30、赠送 ¥70），用掉 ¥10 后红剩 ¥20、绿 ¥70，此时退款退 ¥20，¥70 赠送收回。红已用完则无可退金额，剩余赠送继续可用。已申请或已开具发票所覆盖的实付须先作废或红冲才能退，在途调用先结算。在线支付在“账单 → 资金记录”自助原路退；对公退款请联系财务人工处理。</p>
<p>以下实付按约定<b>不参与自助退款</b>：首次 VIP 激活款（按个人账户累计有效实付满 ¥100 核验，历史特批不足 ¥100 的只限制实际金额）、购买时已明确确认的特殊优惠不可退款项。这些款项仍可消费；确有需要请提交工单由管理员核验，重复限制不会重复扣除。已申请或已开具发票覆盖的实付需先作废或红冲；若账户还有未关联原单的发票，请先提交工单核对。</p>
<h2 id="invoice">发票</h2>
<p>发票和退款是同一笔实付的两端，<strong>互斥不重叠</strong>：</p>
<ol><li><b>充值即可开票</b>，发票按实际付款金额开具，与折扣、官价面额无关；发票关联到原付款，已关联金额不可自助退款，须先作废或红冲。其他未开票金额按对应退款规则处理。付款后 30 天内均可申请开票。</li><li><b>未开票时可退款</b>，在红条实付剩余范围内退，无手续费；退款后，已消耗的那部分实付依然可以开票。</li><li>没有退款、即使用完额度，付款后 30 天内都可以开票。</li></ol>
<p>可开票金额 = 累计实付 − 已退款 − 已申请/已开具发票（红冲、作废后额度恢复）。在“账单 → 发票”页申请。个人账户只能申请普通发票；企业抬头或增值税专用发票需填写 15–20 位纳税人识别号。待处理的开票申请最多 5 笔，作废或红冲后对应开票额度恢复。</p>
<ul><li>企业员工按官方 Token 单价、高峰倍率和模型算力倍率从公司额度中扣除，价格见工作台“模型”页或 ${link('models', '可用模型')}。</li><li>DeepSeek 系列在工作日高峰时段（北京时间周一至周五 9–12、14–18）价格为空闲时段的 2 倍；周末及中国法定节假日全天空闲。模型页可以切换查看两个时段的价格。智谱 GLM 无峰谷价。</li></ul>
<h2 id="hold">预扣与结算</h2>
<ol><li>请求发出前，按“输入长度 + max_tokens”的上限先预扣一笔额度，保证并发请求不会超支。</li><li>模型返回后，按实际 <code>usage</code> 和请求时冻结的价格及倍率结算，多扣的部分立即退回。</li><li>没有返回用量时（例如流式中途断开），先等上游账单，按实际 Token 和调用时冻结的价格及倍率结算；客户付费调用 24 小时仍无可靠用量则释放预留，不按预估额扣费。内部公司额度沿用内部规则：上游未收费时按输入 Token 收通道费（¥0.005 / 百万 Token），24 小时未对上账单按预扣上限结算。</li></ol>
${note('调用失败（4xx、上游失败）不扣费。逐笔扣费明细在“用量”和“密钥 → 调用历史”里可以看到。', 'ok')}
<h2 id="quota">公司额度</h2>
<p>员工加入企业后自动获得公司额度，管理者可以在“员工”页调整。额度用完时接口返回 ${link('errors/insufficient_quota', '402 insufficient_quota')}。</p>` },

  { id: 'limits', group: '基础概念', title: '速率与用量限制', body: () => `
${table(['限制', '数值', '超出时'], [['每把 Key 每分钟请求数', '默认 60 次，管理者可按 Key 调到最多 1200 次', `${link('errors/rate_limit_exceeded', '429 rate_limit_exceeded')}，Retry-After: 60`], ['每人同时进行的请求', '默认 10 个（名下所有 Key 合计），管理者可按 Key 调到最多 64 个', `${link('errors/concurrency_limit_exceeded', '429 concurrency_limit_exceeded')}，Retry-After: 5`], ['每人每分钟 Token', '默认 300 万（输入加输出，含缓存命中；名下所有 Key 共用；按最近 60 秒滚动）', `${link('errors/person_tpm_exceeded', '429 person_tpm_exceeded')}，带 Retry-After`], ['贵公司同时进行的请求', '默认 10 个（公司所有人、所有 Key 加起来），可按公司单独调整', `${link('errors/organization_limit_exceeded', '429 organization_limit_exceeded')}，Retry-After: 5`], ['贵公司每分钟 Token', '默认 200 万（输入加输出，含缓存命中；按最近 60 秒滚动计算，请求进行中按请求大小预估，结束后换成实际用量），可按公司单独调整', `${link('errors/organization_limit_exceeded', '429 organization_limit_exceeded')}，带 Retry-After`], ['平台总通道', '所有企业合计的上限，保护上游', `${link('errors/gateway_busy', '429 gateway_busy')}，带 Retry-After`], ['单次请求时长', '最长 15 分钟；流式请求里上游连续 60 秒没有输出也会中断', `${link('errors/upstream_timeout', '504 upstream_timeout')}`], ['单次请求大小', '8MB', `${link('errors/request_too_large', '413 request_too_large')}`], ['单次输出 max_tokens', '1 – 32768；不传时 GLM（始终思考）默认 8192，其余默认 4096', '400 invalid_request'], ['messages 条数', '最多 500 条', '400 invalid_request'], ['每人有效 Key', '10 把（各 Key 上限共用同一额度池）', '到达上限后停用一把再创建']])}
<h2 id="rpm">RPM 与 TPM</h2>
<p><b>RPM</b> 是每分钟请求数，<b>TPM</b> 是每分钟 Token 数。工作台显示的是最近 24 小时的平均值：24 小时总量除以 1440 分钟。平均值很平滑，所以我们同时显示<b>峰值 RPM</b>，也就是最忙的那一分钟有多少次请求。峰值接近 60 时就会被限流。</p>
<p>人和公司的 TPM 上限都按<b>最近 60 秒</b>实际用掉的 Token 算，不是 24 小时平均值。智能体工具每次都会把整段对话重新发一遍，一次调用就可能有二三十万 Token（大部分是缓存命中，也计入），一个人打满智能体就会接近自己的 300 万席位，几个人同时用就会接近公司的 200 万。</p>
<h2 id="retry">重试建议</h2>
<ul><li>429：按响应头 Retry-After 等待后重试。</li><li>502、503、500：指数退避重试，1 秒、2 秒、4 秒，最多 3 次。</li><li>网关在上游限流或出故障、还没开始回答时，会自动换一条线路重发，你不需要为此重试。</li><li>400、401、402、403、413：不要重试，先修改请求。</li></ul>` },

  { id: 'privacy', group: '基础概念', title: '数据与隐私', body: () => `
<h2 id="store">我们记录什么</h2>
${table(['记录', '内容'], [['调用元数据', '时间、模型、Key、输入/输出 Token、金额、延迟、状态'], ['调用来源', '请求自带的客户端标识，例如 WorkBuddy、Python SDK，用来判断来自哪个工具'], ['提问摘要（可选）', '企业管理者开启后才记录：最后一条提问的前 60 个字']])}
<h2 id="not-store">我们不记录什么</h2>
<ul><li>不保存完整对话，不保存模型的回答。</li><li>提问摘要会自动隐去密钥、密码、邮箱、手机号、证件号和长数字，保存 30 天后删除；管理者关闭这项功能时立即删除。</li><li>员工只能看到自己的记录，管理者能看到本企业员工的记录。</li></ul>
${note('开启提问摘要的企业，员工在“密钥”页会看到黄色提示。按《个人信息保护法》，企业还应在内部制度中告知员工。')}` },

  { id: 'chat', group: 'API 参考', title: '对话补全', body: () => `
<p class="doc-lead"><span class="doc-method">POST</span> <code>${esc(BASE())}/chat/completions</code></p>
<p>与 OpenAI Chat Completions 兼容。下面列出常用参数；其他 OpenAI 标准参数（如 temperature、top_p、stop、response_format）会原样转发给模型。</p>
<h2 id="request">请求参数</h2>
${table(['参数', '类型', '必填', '说明'], [['model', 'string', '是', `模型 ID，见 ${link('models', '可用模型')}`], ['messages', 'array', '是', '1 – 500 条消息，每条包含 role（system / user / assistant / tool）和 content'], ['max_tokens', 'integer', '否', '最多生成多少 Token，1 – 32768。不传时按型号默认：始终思考的 GLM 为 8192，其余为 4096（见 capabilities.default_max_tokens）。也可写作 max_completion_tokens，二选一'], ['stream', 'boolean', '否', 'true 时以 SSE 流式返回，上游正常返回用量时，结束前收到 usage'], ['tools / tool_choice', 'array / object', '否', '工具调用（function calling），格式同 OpenAI'], ['temperature', 'number', '否', '采样温度，0 – 2'], ['n', 'integer', '否', '只支持 1']])}
<h2 id="response">响应字段</h2>
${table(['字段', '说明'], [['id', '本次补全的编号'], ['model', '实际处理的模型'], ['choices[].message', '模型回答；工具调用时含 tool_calls'], ['choices[].finish_reason', 'stop（正常结束）、length（达到 max_tokens）、tool_calls'], ['usage.prompt_tokens', '输入 Token'], ['usage.prompt_tokens_details.cached_tokens', '其中命中缓存的部分'], ['usage.completion_tokens', '输出 Token']])}
<h2 id="stream">流式输出</h2>
<p>设置 <code>"stream": true</code> 后返回 <code>text/event-stream</code>，每行 <code>data: {...}</code>，以 <code>data: [DONE]</code> 结束。我们会自动打开 <code>include_usage</code>，上游正常返回用量时，结束标记前会收到用量块。连接中断或上游没有返回用量时，客户端可能收不到该块。</p>
<h2 id="examples">示例</h2>${code(curl(), 'curl')}${code(python(), 'Python')}${code(node(), 'Node.js')}` },

  { id: 'models', group: 'API 参考', title: '可用模型', body: () => `
<p class="doc-lead"><span class="doc-method get">GET</span> <code>${esc(BASE())}/models</code> 返回当前这把 Key 可用的模型列表。</p>
${table(['模型 ID', '名称', '思考', '其他能力'], MODELS.map(m => [`<code>${esc(m.id)}</code>`, esc(m.name), esc(m.tags[0]), esc(m.tags.slice(1).join('、'))]))}
${note('“默认思考 · 可关”和“始终思考”的模型先思考再回答，思考内容也占用 max_tokens。max_tokens 设得太小时，content 会是空的、finish_reason 为 length。DeepSeek 可传 <code>thinking: {"type": "disabled"}</code> 关闭思考；GLM-5.3 系列不能关闭，最低可把 <code>reasoning_effort</code> 设为 <code>low</code>。')}
<p>列表里每个模型除了标准的 <code>id</code>、<code>object</code>、<code>owned_by</code>，还带三个字段，方便程序判断模型能做什么：</p>
${table(['字段', '含义'], [['name', '显示名称'], ['tags', '中文能力标签，与模型广场一致'], ['capabilities', '<code>thinking</code>（switchable 可关 / always 不能关 / none 不思考）、<code>reasoning_efforts</code>、<code>input</code> 和 <code>output</code>（text、image 等）、<code>tool_calling</code>、<code>parallel_tool_calls</code>、<code>json_output</code>、<code>json_schema</code>、<code>prompt_cache</code>、<code>context_window</code>、<code>max_output_tokens</code>']])}
${note('价格和实时状态以工作台“模型”页为准：红绿灯表示平台每 10 分钟实测一次的结果，绿灯可用，红灯失败或未接通，黄灯尚未实测。')}
${code(`curl ${BASE()}/models -H "Authorization: Bearer $SEMIFLY_API_KEY"`, 'curl')}` },

  { id: 'headers', group: 'API 参考', title: '请求头与响应头', body: () => `
<h2 id="request-headers">请求头</h2>
${table(['请求头', '必填', '说明'], [['Authorization', '是', '<code>Bearer 你的 Key</code>'], ['Content-Type', '是', '<code>application/json</code>'], ['X-Semifly-Client', '否', '自报调用来源，例如 <code>weekly-report</code>。管理者能在用量里看到。中文名请先做 URL 编码']])}
<h2 id="response-headers">响应头</h2>
${table(['响应头', '说明'], [['X-Semifly-Request-Id', '每个请求的编号，以 req_ 开头。排查问题或提交工单时请提供'], ['X-Semifly-Call-Id', '成功计费的调用编号，对应“调用历史”里的记录'], ['Retry-After', '429 时返回，单位秒']])}` },

  { id: 'errors', group: '错误码', title: '错误码', body: () => `
<p class="doc-lead">出错时返回 OpenAI 兼容的错误对象。程序请按 <code>error.code</code> 判断，不要匹配 message 文案。</p>
${code(JSON.stringify({ error: { message: '公司额度不足以覆盖这次调用的上限，可调小 max_tokens', type: 'invalid_request_error', code: 'insufficient_quota', status: 402, request_id: 'req_7b2f…', doc_url: location.origin + '/#docs/errors/insufficient_quota' } }, null, 2), 'JSON')}
${table(['状态', '错误代码', '含义', '扣费', '处理办法'], ERRORS.map(([s, c, m, f, h]) => [`<b>${s}</b>`, `<code id="err-${c}">${c}</code>`, m, f, h]))}
${note('所有 4xx 错误都不扣费。提交工单时请附上 request_id，我们能直接定位到那一次请求。')}` },

  { id: 'tools', group: '接入指南', title: '接入常用工具', body: () => `
<p class="doc-lead">在支持自定义 OpenAI Chat Completions 接口的工具里，填写这三项：接口地址 <code>${esc(BASE())}</code>、API Key、模型 ID。地址已经包含 /v1，不要再追加。</p>
${table(['工具', '在哪里填', '注意'], [
 ['WorkBuddy', '头像 → 系统设置 → 模型 → 添加模型，供应商选“自定义 / Custom”', '让 Agent 操作文件时打开“工具调用”；最大输出不超过 32768'],
 ['Qoder', '设置 → 模型 → 添加模型，选 OpenAI Compatible / Chat Completions API', 'Model ID 添加后不能修改'],
 ['Trae', '设置 → 模型 → 添加模型 → 自定义模型，API 格式选 OpenAI Chat Completions', '关闭“完整 URL”开关'],
 ['Cursor', 'Settings → Models → API Keys，打开 OpenAI API Key 和 Override OpenAI Base URL', '需付费方案；开启后其他 OpenAI 模型的请求也会发到这里'],
 ['Cline / Roo Code', 'VS Code 插件设置，API Provider 选 OpenAI Compatible', 'Max Output Tokens 设为不超过 32768'],
 ['OpenCode', '写入 ~/.config/opencode/opencode.json 的 provider 配置', '不要把配置文件提交到代码仓库'],
 ['直接调用 API', `curl、Python、Node 示例见 ${link('quickstart', '快速开始')}`, '建议加 X-Semifly-Client 请求头'],
 ['自建 Agent', '选 OpenAI 兼容接口，填三项', '工具调用用 tools 参数；在请求头自报 X-Semifly-Client']])}
<h2 id="unsupported">暂不支持</h2>
<p>平台模型网关目前开放 <code>/v1/models</code> 和 <code>/v1/chat/completions</code>。Claude Code、Codex 等需要 Anthropic Messages 或 OpenAI Responses 的客户端暂时不能直接接入；embeddings、画图等专用接口也未开放，有明确需求后再加。</p>
${note('工作台“模型 → 接入配置”里选择工具，会显示带截图位置的分步说明，并可一键复制三项配置。')}` },

  { id: 'faq', group: '常见问题', title: '常见问题', body: () => FAQ.map(([group, items]) => `<h2 id="faq-${esc(group)}">${esc(group)}</h2>${items.map(([q, a]) => `<details class="doc-faq"><summary>${esc(q)}</summary><div>${a}</div></details>`).join('')}`).join('') }
 ];

 const FAQ = [
  ['所有人', [
   ['“测试连接”成功，真正用起来却报错？', `测试连接只发一句很短的话。真正使用时 Agent 会带上整段对话和工具说明，可能超过大小或额度限制。按报错里的 code 查 ${link('errors', '错误码')}。`],
   ['为什么会报 413？', `单次请求超过 8MB，通常是同一个对话聊得太久或读入了大文件。新开对话即可。详见 ${link('errors', '413 request_too_large')}。`],
   ['Token 和字数怎么换算？', `大约 1 个汉字 0.6 – 1 个 Token，实际以返回的 usage 为准。详见 ${link('tokens', 'Token 是什么')}。`],
   ['模型旁边的红绿灯是什么意思？', '平台每 10 分钟对每个模型发一次极小的测试请求：绿灯正常并显示延迟，红灯失败或未接通，黄灯尚未实测或已暂停。可以点“立即实测”手动刷新，1 分钟内最多一次。'],
   ['延迟为什么有时很高？', '显示的是平台到上游返回首个结果的时间。上游繁忙、模型在思考、或输入很长时都会变慢。'],
   ['怎么看自己用了多少？', '工作台“用量”和“密钥 → 调用历史”可以看到每一次调用的 Token 和金额。'],
   ['报错了怎么找你们？', '在工作台“支持”页提交工单，附上错误里的 request_id 和发生时间，不要粘贴 API Key。']]],
  ['企业员工', [
   ['公司额度用完了怎么办？', '请企业管理者在“员工”页给你调整额度。额度不足时接口返回 402。'],
   ['Key 能不能给别人用？', '不建议。Key 的所有调用都记在你名下、扣你的额度。需要给工具单独用，就多生成一把 Key。'],
   ['公司能看到我的哪些信息？', `调用时间、模型、Token、金额、延迟和调用来源。企业开启提问摘要后，还能看到每次提问的前 60 个字（已隐去敏感信息）。不会看到完整对话。详见 ${link('privacy', '数据与隐私')}。`],
   ['离开公司后 Key 会怎样？', '账号被停用或移出企业后，名下所有 Key 立即失效。']]],
  ['企业管理者', [
   ['怎么邀请员工？', '“员工”页生成邀请链接发给同事。同事验证邮箱、提交申请后，由管理者批准。'],
   ['怎么调整额度和部门？', '“员工”页点“调整额度”可以拖动滑条；部门在“设置 → 部门”统一维护，再在员工的“管理”里选择。'],
   ['RPM、TPM 和峰值怎么看？', `“用量 → 消费趋势”顶部显示所选时段的平均 RPM、TPM 和峰值；Key 和模型表格里显示最近 24 小时的数值。详见 ${link('limits', '速率与用量限制')}。`],
   ['调用摘要怎么开？员工会看到什么？', '“设置 → 企业与账户”里开启。开启后员工在密钥页会看到提示；关闭时已保存的摘要立即删除。'],
   ['账单和对公转账在哪里？', '左侧“账单”页。面板展示可用额度；实付与开票在账单/发票里。对公转账到账并经财务双人核对后计入账户额度。'],
   ['如何退款？', '未开票时可随时退红色实付剩余、不收手续费，绿色赠送整条收回并关闭额度包；用量先扣红再扣绿，红用完则无可退金额。首次 VIP 激活款、购买时已确认的特殊优惠不可退款项按约定处理；已开票的部分需先作废或红冲。在线支付在“账单 → 资金记录”自助原路退；对公转账请联系财务人工处理。'],
   ['如何开票？', '充值即可在“账单 → 发票”按实付金额申请开票，付款后 30 天内均可申请。开票后该账户不可退款；若先退款，退掉的部分不能再开票，已消耗的那部分实付仍可开票。']]],
  ['个人用户', [
   ['什么时候能自己调用？', '个人付费调用按平台开放状态提供：页面显示已开放时，在“账单”充值后即可到“密钥”页生成 Key；页面提示尚未开放时可提交工单登记需求。企业员工使用公司额度，不受此状态限制。'],
   ['赠送额度多久有效？', '赠送额度自充值日起 180 天有效，过期自动作废；实付长期有效。退款时该订单未消费的赠送额度整条收回。'],
   ['模型倍率怎么算钱？', '所有模型共用同一额度池。实际扣费 = 官方 Token 价格 × 模型算力倍率，1x 按官价、0.5x 半价、0.75x 七五折。倍率越低越省，模型广场可看到每个模型的倍率和折算价。'],
   ['怎么升级为企业账号？', '“设置 → 账户资料”里提交企业资料，审核通过后个人空间转为企业空间，余额和 Key 一并保留。']]]
 ];

 let host;
 const handles = view => view === 'docs' || view.startsWith('docs/');
 function render(view) {
  const [, pageId = 'quickstart', anchor] = view.split('/');
  const page = PAGES.find(p => p.id === pageId) || PAGES[0];
  if (!host) { host = document.createElement('div');host.id = 'docs-view';document.body.append(host); }
  document.querySelectorAll('#market-view,#login-view,#identity-view,#landing-view').forEach(el => { el.hidden = true; });
  document.body.classList.remove('market-active', 'identity-active', 'welcome-active', 'universe-active', 'ops-active', 'catalog-active', 'landing-active');
  document.body.classList.add('docs-active');host.hidden = false;
  window.IdentityUI?.cancel?.();window.UniverseScene?.setActive?.(false);
  const groups = [...new Set(PAGES.map(p => p.group))];
  const nav = groups.map(g => `<div class="doc-nav-group"><b>${esc(g)}</b>${PAGES.filter(p => p.group === g).map(p => `<a href="#docs/${p.id}" class="${p.id === page.id ? 'active' : ''}">${esc(p.title)}</a>`).join('')}</div>`).join('');
  const i = PAGES.indexOf(page), prev = PAGES[i - 1], next = PAGES[i + 1];
  host.innerHTML = `${window.SiteHeader.render('docs',{tools:'<strong>文档中心</strong><input class="doc-search" type="search" placeholder="搜索文档，例如 413、Token、Cursor" aria-label="搜索文档" data-doc-search>'})}
<div class="doc-layout"><aside class="doc-nav" aria-label="文档目录">${nav}</aside><main class="doc-main"><p class="doc-crumb">${esc(page.group)}</p><h1>${esc(page.title)}</h1><div class="doc-body">${page.body()}</div><div class="doc-pager">${prev ? `<a href="#docs/${prev.id}">← ${esc(prev.title)}</a>` : '<span></span>'}${next ? `<a href="#docs/${next.id}">${esc(next.title)} →</a>` : ''}</div></main></div>${window.SiteHeader.footer()}`;
  sectionize(page);
  window.IdentityUI?.refreshPublic();
  document.title = `${page.title} · semifly.ai 文档`;
  const target = anchor ? host.querySelector(`#err-${CSS.escape(anchor)}`) || host.querySelector(`#${CSS.escape(anchor)}`) : null;
  if (target) { target.closest('tr')?.classList.add('doc-hit');target.scrollIntoView({ block: 'center' }); } else host.querySelector('.doc-main')?.scrollTo({top:0});
 }
 function sectionize(page) {
  const body=host.querySelector('.doc-body'), nodes=[...body.childNodes], sections=[]; let group=null;
  for(const node of nodes){if(node.nodeType===1&&node.tagName==='H2'||!group){group=document.createElement('section');group.className='doc-chapter';group.dataset.title=node.nodeType===1&&node.tagName==='H2'?node.textContent:'概览';sections.push(group);}group.append(node);}
  if(sections.length>1&&sections[0].dataset.title==='概览'){const intro=sections.shift();sections[0].prepend(...intro.childNodes);}
  body.replaceChildren(...sections);
  const nav=document.createElement('nav');nav.className='doc-chapters';nav.setAttribute('aria-label','文章章节');
  nav.innerHTML='<label>本页内容 <select aria-label="选择文章章节">'+sections.map((el,i)=>`<option value="${i}">${esc(el.dataset.title)}</option>`).join('')+'</select></label><button type="button" data-chapter-step="-1">上一节</button><output></output><button type="button" data-chapter-step="1">下一节</button>';
  body.before(nav);let current=0;
  const show=i=>{current=Math.max(0,Math.min(sections.length-1,i));sections.forEach((el,n)=>el.hidden=n!==current);nav.querySelector('select').value=String(current);nav.querySelector('output').textContent=`${current+1} / ${sections.length}`;nav.querySelector('[data-chapter-step="-1"]').disabled=current===0;nav.querySelector('[data-chapter-step="1"]').disabled=current===sections.length-1;body.scrollTop=0;window.ScreenPages?.refresh();};
  nav.addEventListener('click',e=>{const b=e.target.closest('[data-chapter-step]');if(b)show(current+Number(b.dataset.chapterStep));});nav.querySelector('select').addEventListener('change',e=>show(Number(e.target.value)));
  for(const chapter of sections){const codes=[...chapter.querySelectorAll('.doc-code')];if(codes.length<2)continue;const tabs=document.createElement('nav');tabs.className='doc-code-tabs';tabs.setAttribute('aria-label','代码示例');tabs.innerHTML=codes.map((c,i)=>`<button type="button" data-code-tab="${i}" aria-pressed="${i===0}">${esc(c.querySelector('.doc-code-head span')?.textContent||'示例 '+(i+1))}</button>`).join('');codes[0].before(tabs);codes.forEach((c,i)=>c.hidden=i!==0);tabs.addEventListener('click',e=>{const b=e.target.closest('[data-code-tab]');if(!b)return;codes.forEach((c,i)=>c.hidden=i!==Number(b.dataset.codeTab));tabs.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));window.ScreenPages?.refresh();});}
  const anchor=location.hash.split('/')[2];const match=anchor&&sections.findIndex(el=>el.querySelector('#err-'+CSS.escape(anchor))||el.querySelector('#'+CSS.escape(anchor)));show(match>=0?match:0);
 }
 function hide() { if (host) host.hidden = true;document.body.classList.remove('docs-active'); }
 document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-doc-copy]');if (!b) return;
  const text = b.closest('.doc-code')?.querySelector('code')?.textContent || '';
  navigator.clipboard?.writeText(text).then(() => { b.textContent = '已复制';setTimeout(() => { b.textContent = '复制'; }, 1500); }).catch(() => {});
 });
 document.addEventListener('input', e => {
  if (!e.target.matches?.('[data-doc-search]')) return;
  const q = e.target.value.trim().toLowerCase();
  host.querySelectorAll('.doc-nav a').forEach(a => {
   const p = PAGES.find(x => '#docs/' + x.id === a.getAttribute('href'));
   const hit = !q || (p.title + ' ' + p.body().replace(/<[^>]+>/g, ' ')).toLowerCase().includes(q);
   a.hidden = !hit;
  });
 });
 window.DocsUI = { handles, render, hide };
})();
