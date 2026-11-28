from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor, white
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, Table, TableStyle
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT
from decimal import Decimal as D
pdfmetrics.registerFont(TTFont('CN','/System/Library/Fonts/STHeiti Light.ttc',subfontIndex=0))
W,H=842,1191
out='output/pdf/semifly-vip-internal-model-pricing.pdf'
c=canvas.Canvas(out,pagesize=(W,H)); c.setTitle('semifly.ai | VIP 模型折扣与收益机制 · 内部讨论稿'); c.setAuthor('semifly.ai')
navy='#202940'; muted='#5D6D83'; blue='#3276CD'; red='#DF584F'; green='#198474'
def box(x,y,w,h,color):
 c.setFillColor(HexColor(color)); c.roundRect(x,H-y-h,w,h,8,stroke=0,fill=1)
def text(s,x,y,size=11,color=navy):
 c.setFillColor(HexColor(color)); c.setFont('CN',size); c.drawString(x,H-y-size,s)
def para(s,x,y,w,size=10.5,color=navy,lead=None):
 p=Paragraph(s,ParagraphStyle('p',fontName='CN',fontSize=size,leading=lead or size*1.52,textColor=HexColor(color),wordWrap='CJK'))
 _,h=p.wrap(w,999); p.drawOn(c,x,H-y-h); return y+h

def title(s,x,y): text(s,x,y,15)
def section(label,body,x,y,w):
 title(label,x,y); return para(body,x,y+27,w)
text('semifly.ai  /  商业机制说明',34,26,12)
text('内部讨论稿 · 不对外分发 · 2026.11.27',563,28,10,muted)
text('一个模型，一套折扣，一本可核对的账',34,57,27)
para('VIP 邀请客户购买指定模型额度；客户获得专属折扣，VIP 在客户实际消费后赚取价差，公司保留采购与结算之间的毛利。',34,99,774,11.5)
box(34,143,774,124,'#F1F5FA')
text('01  三个价格，决定三方收益',49,155,15)
para('统一以同一模型、同一计费口径的官价额度 Q 为基数。c = 采购成本比例；s = VIP 结算比例；d = 客户实付比例。5 折 = 0.50。',49,182,744,10.5)
text('客户消费实付 = Q × d',49,219,12,blue)
text('VIP 提成 = Q × (d − s)',300,219,12,green)
text('公司毛利 = Q × (s − c)',551,219,12,red)
text('客户消费实付 = 上游采购成本 + VIP 提成 + 公司毛利；充值收款尚未全部转化为消费收入。',49,244,9.5,muted)
text('02  成本 2.5–8.5 折：模型定价测算表',34,287,16)
para('下列每行是一个假设模型，均购买并用完 100 元官价额度；售价与结算价为建议测算值，非实际报价。金额单位：元。',34,314,774,10.5,muted)
rows=[['采购底价 c','VIP 结算 s','客户折扣 d','客户实付 / 赠送','上游成本','VIP 提成','公司毛利']]
cases=[(25,35,50),(35,45,60),(38,48,65),(45,55,70),(60,70,80),(67,77,85),(85,90,95)]
for cost,settle,sale in cases:
 assert sale == cost+(sale-settle)+(settle-cost)
 def disc(v): return f'{v/10:g} 折'
 rows.append([disc(cost),disc(settle),disc(sale),f'{sale} / {100-sale}',str(cost),str(sale-settle),str(settle-cost)])
t=Table(rows,colWidths=[103,105,105,153,102,102,104],rowHeights=[29]+[28]*7)
t.setStyle(TableStyle([('FONTNAME',(0,0),(-1,-1),'CN'),('FONTSIZE',(0,0),(-1,-1),10.5),('BACKGROUND',(0,0),(-1,0),HexColor(navy)),('TEXTCOLOR',(0,0),(-1,0),white),('TEXTCOLOR',(0,1),(-1,-1),HexColor(navy)),('TEXTCOLOR',(5,1),(5,-1),HexColor(green)),('TEXTCOLOR',(6,1),(6,-1),HexColor(red)),('ROWBACKGROUNDS',(0,1),(-1,-1),[HexColor('#F3F6FA'),white]),('VALIGN',(0,0),(-1,-1),'MIDDLE'),('ALIGN',(0,0),(-1,-1),'CENTER'),('LINEBELOW',(0,-1),(-1,-1),.5,HexColor('#D7DFE9'))]))
t.wrap(774,300); t.drawOn(c,34,H-344-225)
para('客户优惠由实付与赠送共同实现：实付 P → 到账额度 P ÷ d → 赠送 P × (1 ÷ d − 1)。例如 7 折包充 70 送 30；充 50 送约 21.43，尾差按账本精度处理。',34,580,774,10.5)
# two columns
left,right,cw=34,438,370
section('03  客户如何注册、购买、使用、退款','① <b>邀请与注册</b>：VIP 分享模型促销码或链接；客户注册、验证并登录自己的账户。结算页核对模型、折扣、实付与赠送，付款前确认促销码已应用。<br/>② <b>充值</b>：客户自行输入实付金额。同一码绑定唯一模型与折扣；不同模型分别购买，实付和赠送均不能挪给其他模型。每笔订单保存当时价格和推广来源。<br/>③ <b>消费</b>：创建 API Key、选择对应模型调用。每笔消费按购买比例分摊实付与赠送；同模型不同批次分账，按既定扣款顺序使用。<br/>④ <b>退款</b>：符合原单退款条件时，只退剩余实付，注销该订单剩余赠送；已消费不退。成功退款不撤销已消费形成的提成；退款失败则恢复冻结余额。',left,632,cw)
section('04  一笔账算到底：6.5 折模型包','假设采购 3.5 折、VIP 结算 4.5 折，客户实付 65 元，获赠 35 元，共到账 100 元模型额度。<br/><br/><b>消费 40 元额度：</b><br/>客户实付扣 26 元，赠送扣 14 元；<br/>上游成本 14 元；VIP 提成 8 元；<br/>公司毛利 4 元。核对：26 = 14 + 8 + 4。<br/><br/><b>随后全退未用部分：</b><br/>原路退实付 39 元，注销赠送 21 元；<br/>本单余额归零，已消费提成保留 8 元。<br/>客户净付 26 元，正好对应已消费的实付。',right,632,cw)
section('05  VIP 收益与月账单怎么展示','VIP 自用充值与推广客户分开统计，自用不产生推广提成。推广区按模型、促销码及订单展示：客户累计实付、实际消费额度、消费实付、退款、VIP 已计提收益。<br/>每月 1 日生成上月脱敏 PDF，放入 VIP 收件箱，列明订单、模型、折扣、消费、退款、价差提成及调整。结算确认与提现沿用合同和财务流程；已计提不等于立即可提现。VIP 展示金额为税前提成，个人最终净收益需再扣适用税费及自身推广支出。',left,886,cw)
section('06  公司定价底线与变价管理','必须同时满足 d ≥ s、s ≥ c + 费用预留 + 目标利润（均按官价额度折算）。表内是毛利，尚未扣支付手续费、算力服务外费用、运维、售后与税费；不能作为净利润或不亏损保证。<br/>按模型和输入／输出／缓存结构核验采购成本。8.5 折采购、9 折结算仅留 5 元／百元额度毛利；费用与风险超过此空间时，提高结算与售价，或停止促销。<br/>新报价只影响新订单；旧订单价差按快照核算。采购涨价仍会侵蚀旧包利润，需控制销售规模、预留涨价缓冲，并明确官价调整后的额度扣费规则。',right,886,cw)
box(34,1086,774,66,'#F1F5FA')
para('<b>展示与发布：</b>个人概览保留一个“模型额度合计”，注明“分模型限用，非通用现金”；展开后每模型一条余额：蓝色赠送在左、红色实付在右，订单明细分页。<br/><b>上线前待定：</b>各模型正式 c / s / 最低 d、计费价版本、额度有效期、原单退款条件及月结提现条款。本页是内部方案与算例，不自动修改线上价格或承诺合同权益。',48,1097,746,9.5)
text('内部测算依据：模型额度包账本规则与本地验收；成本范围由业务提供。实际成本、正式售价和费用仍需逐模型确认。',34,1165,8.5,muted)
c.showPage(); c.save(); print(out)
