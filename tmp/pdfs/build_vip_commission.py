from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor,white
from reportlab.platypus import Paragraph
from reportlab.lib.styles import ParagraphStyle
from math import atan2,cos,sin,pi
pdfmetrics.registerFont(TTFont('CN','/System/Library/Fonts/STHeiti Light.ttc',subfontIndex=0))
W,H=1191,842
out='output/pdf/semifly-vip-commission-guide.pdf'
c=canvas.Canvas(out,pagesize=(W,H)); c.setTitle('VIP 模型推广 · 三方收益图解（内部模拟）');c.setAuthor('semifly.ai')
ink='#172A37';muted='#637782';bg='#F6F8F6';navy='#183F43';cost='#94A7B3';vip='#7257D9';profit='#1E9482';saving='#E8EDEB';cash='#DB6254';gift='#3988D5'
def rect(x,y,w,h,col,r=0):
 c.setFillColor(HexColor(col));c.roundRect(x,H-y-h,w,h,r,stroke=0,fill=1)
def text(s,x,y,size=11,col=ink):
 c.setFont('CN',size);c.setFillColor(HexColor(col));c.drawString(x,H-y-size,s)
def para(s,x,y,w,size=10,col=muted):
 p=Paragraph(s,ParagraphStyle('p',fontName='CN',fontSize=size,leading=size*1.5,textColor=HexColor(col),wordWrap='CJK'));_,h=p.wrap(w,1000);p.drawOn(c,x,H-y-h);return h

def line(x1,y1,x2,y2,col='#CBD6D7',width=1):
 c.setStrokeColor(HexColor(col));c.setLineWidth(width);c.line(x1,H-y1,x2,H-y2)
def arrow(x1,y1,x2,y2,col=navy,width=1.5):
 line(x1,y1,x2,y2,col,width);a=atan2(y2-y1,x2-x1)
 p=c.beginPath();p.moveTo(x2,H-y2)
 for ang in (a+2.65,a-2.65):p.lineTo(x2+6*cos(ang),H-(y2+6*sin(ang)))
 p.close();c.setFillColor(HexColor(col));c.drawPath(p,fill=1,stroke=0)
def dot(x,y,label,fill=navy):
 c.setFillColor(HexColor(fill));c.circle(x,H-y,11,stroke=0,fill=1);text(label,x-3.8,y-7,10,'#FFFFFF')
def node(x,y,w,label,value,color):
 rect(x,y,w,51,'#FFFFFF',7);rect(x,y,4,51,color,1);text(label,x+13,y+8,10,muted);text(value,x+13,y+24,16,color)
rect(0,0,W,H,bg)
rect(0,0,W,148,navy)
text('semifly.ai  /  VIP PARTNER PROGRAM',34,23,11,'#D0E2DE')
text('客户省多少，VIP 赚多少，公司留多少？',34,49,29,'#FFFFFF')
text('统一口径：VIP 提成 = 客户已消费的实付金额 × 对应订单的提成比例。',35,99,13,'#D0E2DE')
rect(988,22,168,28,'#E5EFE9',14);text('内部模拟 · 不对外报价',1004,28,10,navy)
text('虚拟采购 / 结算 / 售价',1001,75,10,'#D0E2DE');text('2026.11.27',1080,100,9,'#D0E2DE')
# left user journey
text('01',34,170,12,profit);text('从邀请到结算',61,165,19)
steps=[('VIP 生成码','选择模型、设置获准折扣。\n把码或链接发给客户。'),('客户注册与充值','注册、验证、登录；输入码及实付金额。\n付款前核对模型、折扣、实付和赠送。'),('只消费指定模型','创建 API Key，调用对应模型。\n每次按原购买比例扣实付与赠送。'),('消费后产生提成','充值时不计提；消费时按价差计提。\nVIP 自己充值与推广客户分开统计。'),('每月对账与提现','每月 1 日，上月脱敏 PDF 进入收件箱。\n按合同与财务流程确认后提现。')]
for i,(h,b) in enumerate(steps):
 y=211+i*59
 if i<4:line(46,y+12,46,y+48,'#CBD8D6',2)
 dot(46,y,str(i+1));text(h,65,y-10,12);para(b.replace('\n','<br/>'),65,y+9,264,9.4)
line(342,174,342,510)
# right model bars
text('02',365,170,12,profit);text('不同模型，同一把尺',392,165,19)
text('每行都用完 ¥100 官价额度；模型名称取自本站目录，全部价格为虚拟设定。',365,196,9.8,muted)
legend=[('上游成本',cost),('VIP 提成',vip),('公司毛利',profit),('客户节省',saving)]
for i,(lab,col) in enumerate(legend):
 x=701+i*113;rect(x,172,9,9,col,2);text(lab,x+15,168,9.5)
models=[('GLM-5.3-Flash',25,35,50),('DeepSeek Flash',35,45,65),('GLM-5.3-FlashX',45,55,70),('DeepSeek Flash 0910',67,77,85),('GLM-5.3',85,90,95)]
for i,(name,a,b,d) in enumerate(models):
 y=229+i*55
 text(name,365,y,12)
 text(f'采购 {a/10:g} 折 / 结算 {b/10:g} 折',365,y+20,9,muted)
 x=557;scale=3.48
 vals=[(a,cost),(d-b,vip),(b-a,profit),(100-d,saving)]
 for val,col in vals:rect(x,y+23,val*scale,13,col);x+=val*scale
 text(f'上游 {a}  +  VIP {d-b}  +  公司 {b-a}  =  客户实付 {d}',557,y+3,10)
 text(f'{d/10:g} 折',930,y-2,18,navy)
 text(f'充 {d} 送 {100-d}',1010,y+2,12,navy)
 text(f'VIP 提成率 {(d-b)/d*100:.2f}%',930,y+25,12,vip)
 assert sum(v[0] for v in vals)==100
text('VIP 提成率 =（客户售价 − VIP 结算价）÷ 客户售价；以客户消费实付为分母。',365,504,10,vip)
text('灰色为客户节省；条内金额单位：元。百分比展示保留两位，结算仍按原始价差与账本精度计算。',365,522,8.7,muted)
# main example area
rect(34,545,1122,173,'#EAF0EC',10)
text('03',49,559,12,profit);text('一笔 DeepSeek Flash 的钱，最后去了哪里？',78,554,19)
text('客户 6.5 折 · VIP 结算 4.5 折 · 公司采购 3.5 折  →  VIP 提成率 = (6.5 − 4.5) ÷ 6.5 ≈ 30.77%',78,583,10,vip)
# balance block
text('客户充值 ¥65',51,611,15)
rect(51,638,73.5,12,gift);rect(124.5,638,136.5,12,cash)
text('赠送 35',51,657,10,gift);text('实付 65',198,657,10,cash)
text('到账 ¥100 模型额度',51,682,11)
arrow(274,645,306,645)
# branches
node(317,610,167,'已消费额度 ¥40','实付 26 + 赠送 14',navy)
node(317,666,167,'剩余额度 ¥60','实付 39 + 赠送 21',navy)
arrow(493,635,526,635)
# consumption money out 3 mini recipients
for x,label,value,col in [(537,'上游采购','¥14',cost),(675,'VIP 提成','¥8',vip),(813,'公司毛利','¥4',profit)]:node(x,610,124,label,value,col)
text('消费实付 ¥26 = 采购 14 + VIP 8 + 公司 4',550,668,10.5)
text('VIP 提成占消费实付：8 ÷ 26 ≈ 30.77%',550,688,11,vip)
line(957,608,957,700,'#CDDAD1')
text('剩余部分申请退款',975,613,11)
text('退实付 ¥39',975,636,17,cash)
text('注销赠送 ¥21',975,662,12,gift)
text('已消费提成 ¥8 保留',975,686,10,vip)
# footer 3 columns concise rule summaries
text('统一介绍：按消费实付提成',34,739,12)
para('客户通过您的码购买指定模型，实际使用后，按已消费<br/>实付金额的约定比例计提。赠送和未用充值不计提。',34,760,354,9.6)
text('叫“提成率”，不叫“净利润率”',421,739,12)
para('VIP 提成为税前金额，尚未扣税费及自身推广支出。<br/>公司毛利也尚未扣支付、运维、售后与税费。',421,760,354,9.6)
text('统一口径，不强行统一比例',808,739,12)
para('不同模型、不同客户折扣对应不同提成率，生成码时明示。<br/>订单锁定原价差；合计提成率按消费实付加权计算。',808,760,354,9.6)
text('定价底线：VIP 结算价须覆盖采购、费用和目标利润；采购涨价仍有风险。退款限原单合资格未用实付，赠送不折现。',34,812,8.8,muted)
text('公司内部 / 01',1074,812,8.8,muted)
c.showPage();c.save();print(out)
