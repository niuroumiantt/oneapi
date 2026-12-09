-- Seed Key-mounted models that were missing from model_catalog.
-- listed starts false; syncMarketListingFromMounts / key-watch flips it when mounts are live.
INSERT INTO model_catalog(
  id,name,family,subtitle,description,version,upstream,upstream_model,aliases,
  rates,peak_pricing,tags,uses,caps,price_source,verified,listed,credit_multiplier
) VALUES
(
  'glm-5.4','GLM-5.4','glm',
  '智谱 GLM · 新旗舰、能看图',
  '智谱最新旗舰型号，支持文本与图像输入。始终先思考再回答；能力按官方文档列出，功能对比待补。',
  '以官方实际返回为准','kerapi','GLM-5.4',ARRAY['GLM-5.4','glm-5.4'],
  '{"input":"8","cached":"2","output":"28"}'::jsonb,false,
  ARRAY['文本任务','复杂推理','看图'],ARRAY['writing','reasoning','coding','vision'],
  '{"thinking":"always","efforts":["low","high","max"],"input":["text","image"],"output":["text"],"tools":true,"parallelTools":true,"json":true,"jsonSchema":true,"cache":true,"context":"1M","officialMaxOutput":"128K","defaultMaxOutput":8192}'::jsonb,
  'https://docs.bigmodel.cn/cn/guide/start/pricing',false,false,1.0000
),
(
  'kimi-k3.1-pro','Kimi K3.1 Pro','moonshot',
  '月之暗面 Kimi · 长上下文旗舰',
  'Kimi K3 系列旗舰，1M 上下文。始终思考，可调思考强度；能力按官方文档列出，功能对比待补。',
  '以官方实际返回为准','kerapi','kimi-k3.1-pro',ARRAY['kimi-k3.1-pro','Kimi-K3.1-Pro'],
  '{"input":"13","cached":"1.3","output":"68"}'::jsonb,false,
  ARRAY['复杂推理','代码任务'],ARRAY['writing','reasoning','coding'],
  '{"thinking":"always","efforts":["low","high","max"],"input":["text"],"output":["text"],"tools":true,"parallelTools":true,"json":true,"jsonSchema":true,"cache":true,"context":"1M","officialMaxOutput":"128K","defaultMaxOutput":8192}'::jsonb,
  'https://platform.kimi.com/docs/pricing/chat',false,false,1.0000
)
ON CONFLICT (id) DO NOTHING;
