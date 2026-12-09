# 全站视觉 · 奶油橙（已定稿）

> 范围：**semifly.cn 全部已上线面**（营销 / 个人与企业工作台 / 员工 API / 商务·财务·业务台 / 技术后台 / 促销落地页）。  
> 实现：`web/semifly-tokens.css` 为唯一 token 源；`data-site-theme="semifly"` 锁定，无换肤。  
> 参考：原技术台定稿 + awesome-design-md `zapier.md`。

## 原则

- Operate / 产品壳：扫描优先，气质干净、暖、有力气。
- **不要**卡片左边粗色条；分类用 **整圈 1px 细线分色**。
- 主强调色只用 Zapier 橙；辅色用于 KPI 细边与状态。
- Logo 位图不重绘；业务逻辑与计费不变。

## Tokens

| Token | Hex | 用途 |
| --- | --- | --- |
| `--bg` | `#fffefb` | 页底奶油 |
| `--panel` / `--surface` | `#fffdf9` | 顶栏、侧栏 |
| `--card` | `#ffffff` | 面板、卡片 |
| `--chip` | `#eceae3` | 轻底、chips |
| `--ink` | `#201515` | 主字（暖近黑） |
| `--muted` | `#939084` | 次级字 |
| `--dim` | `#b5b2aa` | 更弱字 |
| `--line` | `#c5c0b1` | 默认细边 |
| `--accent` / CTA | `#ff4f00` | 主操作、选中 |
| `--accent-soft` | `#ffe8de` | 选中浅底 |
| `--ok` | `#2f6b3a` | 有效 / 成功 |
| `--warn` | `#9b6829` | 警告 |
| `--bad` | `#b42318` | 危险 |

KPI 细边辅色（可与 `--line` 混合）：橙 / 蓝 `#0b6bcb` / 绿 / 琥珀 / 紫 / 红 / 青 / 棕。

## 字体

- UI：`Inter` → system-ui / PingFang / YaHei  
- 数据：`ui-monospace` / Menlo / Consolas  

## 组件约定

- 主按钮：实心 `#ff4f00`，白字。
- 侧栏选中：浅橙底 + 细橙描边，**无** `inset` 左边粗条。
- KPI / Key 卡：白底 + 整圈细线；Key 可用淡橙描边区分。
- 圆角：8px 面板，6–8px 控件。
