 // ===== 商务管理：销售人员的客户、VIP、收入与反馈。与个人控制台同一套外壳，只是并列的一个标签。 =====
 const bizSubs=[['overview','总览'],['customers','客户管理'],['vip','VIP 管理'],['feedback','反馈与工单']];
 const bizPeriods=[['today','今日'],['month','本月'],['all','累计']];
 const bizNeeds={overview:['sales','funnel','trials'],customers:['acq','crm','funnel','trials'],vip:['acq','cw','funnel'],feedback:['support']};
 const bizNeedsFor=sub=>bizBoss()&&sub==='overview'?[...bizNeeds[sub],'team','acq','cw']:bizNeeds[sub];
 const bizPaths={sales:'/api/staff/business/sales',acq:'/api/staff/business/acquisition',crm:'/api/staff/business/customers',cw:'/api/staff/cw',support:'/api/staff/business/support',trials:'/api/staff/business/trials',team:'/api/staff/business/team'};
 const bizTitles={overview:'我负责的客户与 VIP，带来了多少收入，还有什么要处理。',customers:'生成推广码，跟踪每个码的打开、注册、付款与消耗，跟进名下客户。',vip:'生成 VIP 邀请码，邀请 VIP 注册，并观察他们的开通进度、客户与返佣。',feedback:'客户和 VIP 提出的问题、投诉与意见，在这里回复。'};
 const bizGrantState={active:'生效中',pending:'待老板审批',scheduled:'未开始',expired:'已过期',revoked:'已撤销',rejected:'已驳回'};
 const bizPartnerStatus={pending:'申请中',confirmed:'已面试，待转正',active:'已开通',suspended:'已暂停',rejected:'未通过'};
 const bizStages={new:'新客户',following:'跟进中',key:'重点客户',risk:'有风险',lost:'已流失'};
 const bizTicketStatus={open:'待处理',in_progress:'处理中',closed:'已关闭'};
 const bizCategories={question:'咨询',billing:'账单',invoice:'发票',bug:'故障',feedback:'意见反馈',complaint:'投诉'};
 const biz={owner:'all',codeId:'',period:'month',data:{},gate:false,loading:false,error:'',notice:'',qr:'',codeForm:false,inviteForm:false,query:'',clientId:'',client:null,partner:'',ticketId:'',ticketFilter:'open',trialForm:null,grantForm:null,busy:false};
 const bizYuan=value=>'¥'+Number(value||0).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
 const bizFen=value=>bizYuan(Number(value||0)/100);
 const bizCount=value=>Number(value||0).toLocaleString('zh-CN');
 const bizDay=value=>value?String(value).slice(0,10):'—';
 const bizTime=value=>value?new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';
 const bizSub=()=>{const part=current.split('/')[2]||'overview';return bizSubs.some(([key])=>key===part)?part:'overview';};
 // The boss opens the same pages as an employee, and can choose whose numbers to see: the whole company, himself or one employee.
 const bizBoss=()=>Boolean(me?.backoffice?.technical);
 const bizOwner=()=>bizBoss()?biz.owner:'self';
 const bizScoped=key=>key==='sales'||key==='funnel';
 const bizCacheKey=key=>key==='funnel'?'funnel:'+biz.period+':'+bizOwner():key==='sales'?'sales:'+bizOwner():key;
 const bizOwnerParam=()=>bizBoss()?encodeURIComponent(biz.owner):'';
 const bizMe=()=>bizData('acq')?.me||'';
 // Lists the server returns for the whole company are narrowed here to the person being viewed.
 const bizOwns=subject=>{if(!bizBoss()||biz.owner==='all')return true;return subject===(biz.owner==='self'?bizMe():biz.owner);};
 const bizMine=()=>!bizBoss()||biz.owner==='self';
 const bizOwnerName=()=>{if(!bizBoss()||biz.owner==='all')return '';if(biz.owner==='self')return '我自己';const row=(bizData('team')?.employees||[]).find(e=>e.subject===biz.owner)||(bizData('acq')?.owners||[]).find(o=>o.subject===biz.owner);return row?.name||'这位员工';};
 const bizData=key=>biz.data[bizCacheKey(key)]?.value;
 const bizAdmin=()=>Boolean(bizBoss()||bizData('acq')?.administrator||bizData('cw')?.administrator);
 const bizLink=code=>location.origin+'/?cw='+encodeURIComponent(code)+'#billing/personal';
 const bizInviteLink=code=>location.origin+'/promotion/vip.html?invite_code='+encodeURIComponent(code);
 async function bizRead(key,force){
  const cache=bizCacheKey(key),hit=biz.data[cache];
  if(!force&&hit&&Date.now()-hit.at<30000)return hit.value;
  const ownerQuery=bizOwnerParam()?'owner='+bizOwnerParam():'';
  const value=await api(key==='funnel'?'/api/staff/business/funnel?period='+biz.period+(ownerQuery?'&'+ownerQuery:''):key==='sales'&&ownerQuery?bizPaths.sales+'?'+ownerQuery:bizPaths[key]);
  biz.data[cache]={at:Date.now(),value};return value;
 }
 function bizPaint(){
  if(!host||!(current==='personal/business'||current.startsWith('personal/business/')))return;
  personalTab='business';panelOrg=null;panelRedraw=bizPaint;
  mount(panelPage(null,'business',bizStage()));
 }
 async function businessPage(ticket,force=false){
  const sub=bizSub();
  personalTab='business';panelOrg=null;biz.error='';
  biz.loading=!bizNeedsFor(sub).every(key=>bizData(key));
  bizPaint();
  const keys=bizNeedsFor(sub),results=await Promise.allSettled(keys.map(key=>bizRead(key,force)));
  if(ticket!==generation)return;
  biz.loading=false;
  const denied=results.find(result=>result.status==='rejected'&&result.reason?.status===401);
  const failed=results.find((result,index)=>result.status==='rejected'&&keys[index]!=='funnel'&&keys[index]!=='trials'&&keys[index]!=='team'&&result.reason?.status!==401);
  if(denied){
   biz.gate=true;
   // One automatic trip to the company sign-in; if it comes straight back, show the button instead of looping.
   let tried=null;try{tried=sessionStorage.getItem('semifly.biz-login');}catch{}
   if(!tried||Date.now()-Number(tried)>90000){try{sessionStorage.setItem('semifly.biz-login',String(Date.now()));}catch{}location.assign('/api/staff/login?next=sales');return;}
  }else{
   biz.gate=false;try{sessionStorage.removeItem('semifly.biz-login');}catch{}
   biz.error=failed?(failed.reason?.status===403?'公司身份已通过认证，等老板在「员工管理」里批准后开通商务管理。':failed.reason.message):'';
  }
  bizPaint();
 }
 const bizReload=(force=true)=>businessPage(generation,force);
 const bizStat=(label,value,hint='')=>`<div class="biz-stat"><span>${label}</span><strong>${value}</strong>${hint?`<small>${hint}</small>`:''}</div>`;
 const bizTable=(head,rows,empty)=>rows.length?`<div class="personal-table-wrap biz-table"><table data-nosort><thead><tr>${head.map(label=>`<th>${label}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`:`<p class="biz-muted">${empty}</p>`;
 const bizSection=(title,body,tools='')=>`<section class="biz-section"><div class="biz-section-head"><h2>${title}</h2>${tools}</div>${body}</section>`;
 function bizFunnel(title,steps){
  const top=Math.max(1,...steps.map(([,value])=>Number(value)||0));
  return `<div class="biz-funnel"><h3>${title}</h3><ol>${steps.map(([label,value])=>`<li><span>${label}</span><strong>${bizCount(value)}</strong><i style="width:${Math.max(2,Math.round((Number(value)||0)/top*100))}%"></i></li>`).join('')}</ol></div>`;
 }
 const bizFunnelNote='<p class="biz-muted biz-note">转化漏斗自功能上线起统计，此前的访问没有记录。同一个人多次打开只算一次。</p>';
 function bizGate(){
  return '<div class="biz-gate"><h2>需要验证员工身份</h2><p>商务数据来自员工系统。用公司账号验证一次，即可回到这里。</p><a class="live-button primary" href="/api/staff/login?next=sales">验证员工身份</a></div>';
 }
 function bizSummary(rows){
  return rows.reduce((total,row)=>{for(const key of Object.keys(total))total[key]+=Number(row[key]||0);return total;},{customerRevenue:0,vipRevenue:0,customerSpend:0,vipSpend:0,customers:0,vips:0,customerCodes:0,vipCodes:0});
 }
 function bizOverview(){
  const sales=bizData('sales'),funnel=bizData('funnel');
  if(!sales)return '';
  const rows=sales.periods?.[biz.period]||[],sum=bizSummary(rows),total=sum.customerRevenue+sum.vipRevenue;
  const high=Math.max(0,...rows.map(row=>Math.max(0,Number(row.customerRevenue||0))+Math.max(0,Number(row.vipRevenue||0))));
  const bars=rows.length&&high>0?`<div class="biz-bars" role="img" aria-label="分时段销售收入">${rows.map(row=>{const c=Math.max(0,Number(row.customerRevenue||0)),v=Math.max(0,Number(row.vipRevenue||0));return `<div class="biz-bar" title="${esc(row.label)}：客户 ${bizYuan(row.customerRevenue)}，VIP ${bizYuan(row.vipRevenue)}"><span class="biz-bar-stack"><i class="is-customer" style="height:${c/high*100}%"></i><i class="is-vip" style="height:${v/high*100}%"></i></span><small>${esc(row.label)}</small></div>`;}).join('')}</div><p class="biz-legend"><span class="is-customer">客户</span><span class="is-vip">VIP</span></p>`:'<p class="biz-muted">这个时间段还没有实收或退款。</p>';
  const tasks=(sales.tasks||[]).filter(task=>task.status==='action').slice(0,6);
  const taskKind={complaint:'投诉',feedback:'意见',request:'请求',vip:'VIP',discount:'折扣'};
  const todo=tasks.length?`<ul class="biz-todo">${tasks.map(task=>`<li><b>${esc(taskKind[task.kind]||'事项')}</b><span>${esc(task.subject)}<small>${esc(task.customer||'')} · ${esc(task.next||'')}</small></span><a href="#personal/business/${task.destination==='ticket'?'feedback':task.destination==='discount'?'customers':'vip'}">去处理</a></li>`).join('')}</ul>`:'<p class="biz-muted">没有待你处理的事项。</p>';
  const card=(title,href,revenue,spend,won,codes,unit,flow)=>`<a class="biz-channel" href="${href}"><h3>${title}</h3><strong>${bizYuan(revenue)}</strong><span>净实收</span><dl><div><dt>客户消费</dt><dd>${bizYuan(spend)}</dd></div><div><dt>推广成功</dt><dd>${bizCount(won)} ${unit}</dd></div><div><dt>发出推广码</dt><dd>${bizCount(codes)} 个</dd></div></dl>${flow}</a>`;
  const flowOf=(f,labels)=>f?`<p class="biz-flow">${labels.map(([label,key])=>`${label} <b>${bizCount(f[key])}</b>`).join(' → ')}</p>`:'';
  return `<div class="biz-hero"><span>${bizPeriods.find(([key])=>key===biz.period)[1]}销售收入</span><strong>${bizYuan(total)}</strong><p>客户与 VIP 的净实收：到账减去已完成的退款。</p></div>
   <div class="biz-channels">${card('客户管理','#personal/business/customers',sum.customerRevenue,sum.customerSpend,sum.customers,sum.customerCodes,'位',flowOf(funnel?.customer,[['打开','visitors'],['注册','registered'],['付款','paid']]))}${card('VIP 管理','#personal/business/vip',sum.vipRevenue,sum.vipSpend,sum.vips,sum.vipCodes,'位',flowOf(funnel?.vip_invite,[['打开','visitors'],['申请','registered'],['开通','activated']]))}</div>
   ${bizQueue()}
   ${bizTeam()}${bizSection('收入趋势',bars)}${bizSection(`待我处理 · ${bizCount(sales.actionCount)} 项`,todo)}`;
 }
 // Boss only: each employee's own overview numbers in one table. A row opens that employee's pages.
 function bizTeam(){
  const team=bizData('team');
  if(!bizBoss()||!team)return '';
  const key=biz.period,rows=(team.employees||[]).map(e=>({...e,n:e.periods?.[key]||{}}));
  const money=value=>bizYuan(value);
  const line=e=>`<tr><td><button type="button" class="biz-link-button" data-biz="owner" data-owner="${esc(e.subject)}"><b>${esc(e.name||e.subject)}</b></button></td><td>${money(Number(e.n.customerRevenue||0)+Number(e.n.vipRevenue||0))}</td><td>${bizCount(e.n.customerCodes)}</td><td>${bizCount(e.n.customers)}</td><td>${money(e.n.customerRevenue)}</td><td>${money(e.n.customerSpend)}</td><td>${bizCount(e.n.vipCodes)}</td><td>${bizCount(e.n.vips)}</td><td>${money(e.n.vipRevenue)}</td></tr>`;
  const sum=bizSummary(rows.map(e=>e.n));
  const total=`<tr class="biz-total"><td><b>全公司</b></td><td>${money(sum.customerRevenue+sum.vipRevenue)}</td><td>${bizCount(sum.customerCodes)}</td><td>${bizCount(sum.customers)}</td><td>${money(sum.customerRevenue)}</td><td>${money(sum.customerSpend)}</td><td>${bizCount(sum.vipCodes)}</td><td>${bizCount(sum.vips)}</td><td>${money(sum.vipRevenue)}</td></tr>`;
  return bizSection('员工业绩',bizTable(['员工','销售收入','发出推广码','推广客户','客户净实收','客户消耗','VIP 邀请码','开通 VIP','VIP 净实收'],[...rows.map(line),total],'还没有员工数据。')+'<p class="biz-muted biz-note">与员工自己总览页上的数字相同。点员工姓名，就用同一套页面查看他的客户管理和 VIP 管理。</p>');
 }
 function bizOwnerBar(){
  if(!bizBoss())return '';
  const staff=(bizData('team')?.employees||bizData('acq')?.owners||[]).filter(e=>e.subject!==bizMe());
  const options=[['all','全公司'],['self','我自己'],...staff.map(e=>[e.subject,e.name||e.subject])];
  if(!options.some(([value])=>value===biz.owner))options.push([biz.owner,bizOwnerName()||'这位员工']);
  return `<div class="biz-owner"><label>查看对象<select data-biz-owner aria-label="查看谁的商务数据">${options.map(([value,label])=>`<option value="${esc(value)}" ${biz.owner===value?'selected':''}>${esc(label)}</option>`).join('')}</select></label>${biz.owner==='all'||biz.owner==='self'?'':`<span class="biz-muted">正在查看 ${esc(bizOwnerName())} 的页面，与他自己看到的一致。</span>`}</div>`;
 }
 function bizGrantRows(grants,funnel){
  const codes=funnel?.by_code||{};
  return grants.map(g=>{
   const ready=g.status==='active'&&g.promo_code,t=codes[String(g.promo_code||'').toUpperCase()]||{};
   return `<tr><td><b>${g.promo_code?esc(g.promo_code):'批复后生成'}</b><small>${esc(g.name)}${g.customer_price_percent?` · 客户实付 ${g.customer_price_percent}%`:''}</small></td><td>${bizGrantState[g.state]||esc(g.state)}</td><td>${bizDay(g.starts_at)} 至 ${bizDay(g.ends_at)}</td><td>${bizCount(t.visitors)}</td><td>${bizCount(t.registered)}</td><td>${bizCount(g.customers)}</td><td>${bizFen(Number(g.paid_fen||0)-Number(g.refunded_fen||0))}</td><td>${bizFen(g.used_fen)}</td>${bizAdmin()?`<td>${esc(g.created_by_name||'')}</td>`:''}<td class="biz-actions"><button type="button" class="live-button quiet" data-biz="code" data-id="${esc(g.id)}">明细</button>${ready?`<button type="button" class="live-button quiet" data-biz="copy" data-text="${esc(bizLink(g.promo_code))}">复制链接</button><button type="button" class="live-button quiet" data-biz="qr" data-id="${esc(g.id)}">二维码</button>`:''}${g.state==='active'?`<button type="button" class="live-button quiet" data-biz="grant-revoke" data-id="${esc(g.id)}">停用</button>`:''}</td></tr>`;
  });
 }
// Boss only: everything that waits for a decision or a first call, in one list. Each row opens the place where it is handled.
 function bizQueue(){
  if(!bizBoss())return '';
  const acq=bizData('acq'),cw=bizData('cw'),trials=bizData('trials'),rows=[];
  for(const g of acq?.grants||[])if(g.status==='pending'&&g.state!=='expired'&&bizOwns(g.created_by))rows.push({kind:'特殊折扣',title:`${esc(g.name||'客户特殊推广码')} · 客户实付 ${esc(g.customer_price_percent)}%`,who:g.created_by_name,note:g.reason,action:'<a class="live-button quiet" href="#personal/business/customers">去审批</a>'});
  for(const t of trials?.administrator?trials.trials||[]:[])if(t.status==='pending'&&bizOwns(t.requested_by))rows.push({kind:'试用额度',title:esc(t.name||t.email||'新客户'),who:t.requested_by_name,note:t.reason,action:'<a class="live-button quiet" href="#personal/business/customers">去审批</a>'});
  for(const p of cw?.partners||[]){
   if(!bizOwns(p.owner_subject))continue;
   const open=`<button type="button" class="live-button quiet" data-biz="partner" data-id="${esc(p.id)}">去处理</button>`;
   if(p.discount_pending)rows.push({kind:'VIP 付款折扣',title:esc(p.legal_name),who:p.owner_name,note:'本人付款码特殊折扣',action:open});
   if(p.activation_exception_pending)rows.push({kind:'VIP 开通特批',title:esc(p.legal_name),who:p.owner_name,note:'按原单特批开通',action:open});
   if(p.status==='pending')rows.push({kind:'VIP 申请',title:esc(p.legal_name),who:p.owner_name,note:'待电话面试',action:open});
   if(p.status==='confirmed')rows.push({kind:'VIP 开通',title:esc(p.legal_name),who:p.owner_name,note:'已面试，待核验并开通',action:open});
  }
  if(!rows.length)return '';
  return bizSection(`待审批与跟进 · ${bizCount(rows.length)} 项`,bizTable(['类型','对象','员工','说明',''],rows.slice(0,12).map(r=>`<tr><td><b>${r.kind}</b></td><td>${r.title}</td><td>${esc(r.who||'未分配')}</td><td>${esc(r.note||'')}</td><td class="biz-actions">${r.action}</td></tr>`),'')+(rows.length>12?`<p class="biz-muted">仅显示前 12 项，其余在客户管理和 VIP 管理里处理。</p>`:''));
 }
 // Special customer discounts: the employee asks, the boss approves or declines, and the answer stays visible to both.
 function bizApplications(grants){
  const me=bizMe(),boss=bizBoss();
  const list=grants.filter(g=>g.status==='pending'||g.status==='rejected').sort((a,b)=>(b.status==='pending')-(a.status==='pending'));
  if(!list.length)return '';
  const waiting=list.filter(g=>g.status==='pending'&&g.state!=='expired').length;
  const rows=list.map(g=>{
   const pending=g.status==='pending'&&g.state!=='expired';
   const actions=pending?(boss?(g.created_by===me?'<span class="biz-muted">不能审批自己的申请</span>':`<button type="button" class="live-button primary" data-biz="grant-approve" data-id="${esc(g.id)}" ${biz.busy?'disabled':''}>批准</button><button type="button" class="live-button quiet" data-biz="grant-form" data-id="${esc(g.id)}">驳回</button>`):'<span class="biz-muted">等老板审批</span>'):'';
   const state=g.status==='rejected'?'已驳回':g.state==='expired'?'已过期':'待老板审批';
   return `<tr><td><b>${esc(g.name||'客户特殊推广码')}</b><small>客户实付 ${esc(g.customer_price_percent)}% · ${bizDay(g.starts_at)} 至 ${bizDay(g.ends_at)}</small></td><td>单笔最低 ${bizFen(g.min_cash_fen)}<small>${g.non_refundable?'不可自助退款':'正常退款规则'}</small></td>${boss?`<td>${esc(g.created_by_name||'')}</td>`:''}<td>${esc(g.reason||'')}</td><td>${state}<small>${esc(g.decision_note||'')}</small></td><td class="biz-actions">${actions}</td></tr>`;
  });
  const form=biz.grantForm?`<form class="biz-form" data-biz-form="grant-reject"><p class="biz-muted">请写明驳回原因，申请人会看到。</p><label>驳回原因<textarea name="note" rows="3" maxlength="500" required></textarea></label><div><button class="live-button primary" type="submit">确认驳回</button> <button type="button" class="live-button quiet" data-biz="grant-form" data-id="">取消</button></div></form>`:'';
  return bizSection(`特殊折扣申请${waiting?` · ${bizCount(waiting)} 条待批`:''}`,`${bizTable(['申请','条件',...(boss?['申请人']:[]),'理由','状态',''],rows,'')}${form}`);
 }
const bizTrialState={pending:'待老板批准',approved:'已发放',rejected:'已驳回'};
 function bizTrials(){
  const data=bizData('trials');
  if(!data)return '';
  const money=bizFen(data.offer.face_fen),form=biz.trialForm,admin=Boolean(data.administrator);
  const prospect=form?.mode==='request'?data.prospects.find(p=>p.user_id===form.id):null;
  const formHtml=form?`<form class="biz-form" data-biz-form="trial"><p class="biz-muted">${form.mode==='request'?`为 ${esc(prospect?.name||prospect?.email||'这位客户')} 申请 ${money} 试用额度，${data.offer.days} 天内有效，用不完到期作废。批准后额度直接进入对方账户，对方用自己的 Key 调用。`:'请写明驳回原因，申请人会看到。'}</p><label>${form.mode==='request'?'申请理由':'驳回原因'}<textarea name="reason" rows="3" maxlength="500" required placeholder="${form.mode==='request'?'客户做什么业务、想试哪些模型':'例如：先看看他的使用情况'}"></textarea></label><div><button class="live-button primary" type="submit">${form.mode==='request'?'提交申请':'确认驳回'}</button> <button type="button" class="live-button quiet" data-biz="trial-form" data-mode="">取消</button></div></form>`:'';
  const ask=p=>p.trial_status?`<span class="biz-muted">${p.trial_status==='pending'?'已申请，等老板批准':'已领取'}</span>`:`<button type="button" class="live-button quiet" data-biz="trial-form" data-mode="request" data-id="${esc(p.user_id)}">申请试用额度</button>`;
  const prospects=data.prospects.map(p=>`<tr><td><b>${esc(p.name||'未命名')}</b><small>${esc(p.email||'')}</small></td><td>${bizDay(p.registered_at)}</td><td>${esc(p.code)}</td><td class="biz-actions">${ask(p)}</td></tr>`);
  const requests=data.trials.map(t=>{
   const detail=t.status==='approved'?`剩余 ${bizFen(t.remaining_fen)}，${bizDay(t.expires_at)} 到期`:t.status==='rejected'?esc(t.decision_note||''):'';
   const actions=admin&&t.status==='pending'?`<button type="button" class="live-button primary" data-biz="trial-approve" data-id="${esc(t.id)}" ${biz.busy?'disabled':''}>批准</button><button type="button" class="live-button quiet" data-biz="trial-form" data-mode="reject" data-id="${esc(t.id)}">驳回</button>`:'';
   return `<tr><td><b>${esc(t.name||'未命名')}</b><small>${esc(t.email||'')}</small></td><td>${bizTrialState[t.status]||esc(t.status)}<small>${detail}</small></td><td>${bizFen(t.face_fen)} · ${bizCount(t.days)} 天</td><td>${esc(t.requested_by_name||'')}<small>${esc(t.reason)}</small></td><td>${bizTime(t.created_at)}</td><td class="biz-actions">${actions}</td></tr>`;
  });
  const waiting=admin?data.trials.filter(t=>t.status==='pending').length:0;
  return bizSection(`试用额度${waiting?` · ${bizCount(waiting)} 条待批准`:''}`,`<p class="biz-muted">还没付过款的新客户，可以送 ${money} 试用额度（${data.offer.days} 天有效）。客户需先通过你的推广链接注册，由老板批准后到账。</p>${formHtml}${bizTable(['通过我的链接注册、未付款','注册日期','推广码','试用额度'],prospects,'暂时没有等待跟进的新注册客户。')}${requests.length?`<h4>试用申请</h4>${bizTable(['客户','状态','额度','申请人 / 理由','申请时间',''],requests,'')}`:''}`);
 }
 function bizCustomers(){
  const acq=bizData('acq'),crm=bizData('crm'),funnel=bizData('funnel');
  if(!acq||!crm)return '';
  const grants=(acq.grants||[]).filter(g=>bizOwns(g.created_by)),orders=(acq.orders||[]).filter(order=>order.status==='paid'&&bizOwns(order.created_by));
  const paid=grants.reduce((n,g)=>n+Number(g.paid_fen||0),0),refunded=grants.reduce((n,g)=>n+Number(g.refunded_fen||0),0),used=grants.reduce((n,g)=>n+Number(g.used_fen||0),0);
  const clients=(crm.customers||[]).filter(c=>!c.is_vip&&bizOwns(c.owner_subject)),query=biz.query.trim().toLowerCase();
  const shown=clients.filter(c=>!query||[c.name,c.code,c.email].some(v=>String(v||'').toLowerCase().includes(query))).slice(0,100);
  const qrGrant=grants.find(g=>g.id===biz.qr&&g.promo_code);
  const qr=qrGrant?`<div class="biz-qr"><img src="/api/staff/business/direct-codes/${esc(qrGrant.id)}/qr" alt="推广码 ${esc(qrGrant.promo_code)} 的二维码" width="168" height="168"><div><b>${esc(qrGrant.promo_code)}</b><p>客户扫码或打开链接，登录后进入充值页，码会自动带入。</p><p class="biz-link">${esc(bizLink(qrGrant.promo_code))}</p><button type="button" class="live-button quiet" data-biz="copy" data-text="${esc(bizLink(qrGrant.promo_code))}">复制链接</button> <button type="button" class="live-button quiet" data-biz="qr" data-id="">收起</button></div></div>`:'';
  const form=biz.codeForm?`<form class="biz-form" data-biz-form="special"><p class="biz-muted">特殊折扣需要老板审批，批复后系统才生成推广码。</p><label>客户实付比例（%）<input name="percent" inputmode="numeric" value="40" required></label><label>有效天数<input name="days" inputmode="numeric" value="30" required></label><label>用途<input name="name" maxlength="100" placeholder="例如：某某公司首批采购"></label><label>申请理由<textarea name="reason" rows="3" maxlength="500" required placeholder="写清楚客户、金额和为什么需要特殊折扣"></textarea></label><div><button class="live-button primary" type="submit">提交申请</button> <button type="button" class="live-button quiet" data-biz="code-form">取消</button></div></form>`:'';
  const head=['推广码','状态','有效期','打开','注册','付款客户','客户实付','已消耗',...(bizAdmin()?['发码员工']:[]),'操作'];
  const clientRows=shown.map(c=>`<tr class="${biz.clientId===c.id?'is-selected':''}"><td><button type="button" class="biz-link-button" data-biz="client" data-id="${esc(c.id)}"><b>${esc(c.name||'未命名')}</b></button><small>${esc(c.code)}${c.email?' · '+esc(c.email):''}</small></td><td>${bizStages[c.stage]||esc(c.stage)}</td><td>${bizFen(c.recharged_fen)}</td><td>${bizFen(c.list_credit_fen||c.balance_fen)}</td><td>${bizCount(c.calls_30d)}</td><td>${bizTime(c.last_call_at)}</td><td>${c.open_tickets?`<a href="#personal/business/feedback">${c.open_tickets} 个</a>`:'0'}</td>${bizAdmin()?`<td>${esc(c.owner_name||'未分配')}</td>`:''}</tr>`);
  return `${funnel?bizSection('获客转化',`<div class="biz-funnels">${bizFunnel('扫码或打开推广链接 → 注册 → 付款',[['打开推广链接',funnel.customer.visitors],['注册账号',funnel.customer.registered],['完成付款',funnel.customer.paid]])}</div>${bizFunnelNote}`):''}
   <div class="biz-stats">${bizStat('有效推广码',bizCount(grants.filter(g=>g.state==='active').length))}${bizStat('付款客户',bizCount(new Set(orders.map(o=>o.account_id)).size),'推广码带来')}${bizStat('累计实付',bizFen(paid-refunded),'已减退款')}${bizStat('客户已消耗',bizFen(used),'实付部分')}${bizStat('退款',bizFen(refunded))}</div>
   ${bizSection(bizMine()?'我的推广码':'推广码',`${qr}${form}${bizTable(head,bizGrantRows(grants,funnel),'还没有推广码。点「一键生成五折码」，几秒就能拿到链接和二维码。')}${bizCodeDetail(grants,orders,funnel)}`,`<div><button type="button" class="live-button primary" data-biz="quick-code" ${biz.busy?'disabled':''}>一键生成五折码</button> <button type="button" class="live-button quiet" data-biz="code-form">申请特殊折扣</button></div>`)}
   ${bizApplications(grants)}
   ${bizTrials()}
   ${bizSection(`${bizMine()?'我的客户':'客户'} · ${bizCount(clients.length)}`,`<div class="biz-search"><input type="search" data-biz-query placeholder="按名称、编号或邮箱查找" value="${esc(biz.query)}" aria-label="查找客户"></div>${bizTable(['客户','阶段','累计充值','可用额度','近 30 天调用','最近调用','待处理工单',...(bizAdmin()?['负责员工']:[])],clientRows,query?'没有符合的客户。':'你名下还没有客户。客户通过你的推广码付款后会出现在这里。')}${clients.length>100&&!query?'<p class="biz-muted">仅显示前 100 位，请用搜索缩小范围。</p>':''}${bizClientDetail()}`)}`;
 }
 // One code followed from the first open to the money: the three funnel steps, then every payment made with it.
 function bizCodeDetail(grants,orders,funnel){
  const grant=grants.find(g=>g.id===biz.codeId);
  if(!grant)return '';
  const step=(funnel?.by_code||{})[String(grant.promo_code||'').toUpperCase()]||{visitors:0,registered:0,paid:0};
  const mine=orders.filter(order=>order.promo_code&&order.promo_code===grant.promo_code);
  const rows=mine.map(order=>`<tr><td>${esc(order.customer_name||'')}<small>${esc(order.out_trade_no)}</small></td><td>${bizFen(order.amount_fen)}</td><td>${bizFen(order.refunded_fen)}</td><td>${bizFen(order.used_fen)}</td><td>${bizTime(order.paid_at||order.created_at)}</td></tr>`);
  return `<div class="biz-detail"><div class="biz-section-head"><h3>${esc(grant.promo_code||'推广码')} 的跟踪</h3><button type="button" class="live-button quiet" data-biz="code" data-id="">收起</button></div>${bizFunnel('打开链接 → 注册 → 付款',[['打开推广链接',step.visitors],['注册账号',step.registered],['完成付款',step.paid]])}${bizTable(['付款客户 / 订单号','实付','退款','已消耗','付款时间'],rows,'这个码还没有付款订单。')}</div>`;
 }
 function bizClientDetail(){
  if(!biz.clientId)return '';
  const state=biz.client;
  if(!state||state.id!==biz.clientId||state.loading)return '<div class="biz-detail"><p class="biz-muted" role="status">正在读取客户资料…</p></div>';
  if(state.error)return `<div class="biz-detail"><p class="biz-muted" role="alert">${esc(state.error)}</p></div>`;
  const {customer,notes,tickets}=state.data;
  const stage=`<form class="biz-inline" data-biz-form="stage"><label>阶段<select name="stage">${Object.entries(bizStages).map(([key,label])=>`<option value="${key}" ${customer.stage===key?'selected':''}>${label}</option>`).join('')}</select></label><button class="live-button quiet" type="submit">保存</button></form>`;
  const noteList=notes.length?`<ul class="biz-notes">${notes.map(n=>`<li><p>${esc(n.body)}</p><small>${esc(n.created_by_name||'')} · ${bizTime(n.created_at)}</small></li>`).join('')}</ul>`:'<p class="biz-muted">还没有跟进记录。</p>';
  const ticketList=tickets.length?`<ul class="biz-notes">${tickets.map(t=>`<li><p>${esc(t.subject)}</p><small>${bizCategories[t.category]||esc(t.category)} · ${bizTicketStatus[t.status]||esc(t.status)} · ${bizTime(t.created_at)}</small></li>`).join('')}</ul>`:'<p class="biz-muted">没有工单。</p>';
  return `<div class="biz-detail"><div class="biz-section-head"><h3>${esc(customer.name||'客户')} · ${esc(customer.code)}</h3><button type="button" class="live-button quiet" data-biz="client" data-id="">关闭</button></div>
   <div class="biz-stats">${bizStat('累计充值',bizFen(customer.recharged_fen))}${bizStat('可用额度',bizFen(customer.list_credit_fen||customer.balance_fen))}${bizStat('近 30 天调用',bizCount(customer.calls_30d))}${bizStat('最近调用',bizTime(customer.last_call_at))}</div>
   ${stage}<h4>跟进记录</h4>${noteList}<form class="biz-form" data-biz-form="note"><label>新增跟进<textarea name="body" rows="2" maxlength="2000" required placeholder="今天和客户聊了什么，下一步做什么"></textarea></label><button class="live-button primary" type="submit">保存记录</button></form><h4>最近工单</h4>${ticketList}</div>`;
 }
 function bizVip(){
  const acq=bizData('acq'),cw=bizData('cw'),funnel=bizData('funnel');
  if(!acq||!cw)return '';
  if(biz.partner)return `<div class="biz-back"><button type="button" class="live-button quiet" data-biz="partner" data-id="">← 返回 VIP 列表</button></div><iframe class="workspace-compare-frame biz-frame" title="VIP 档案" src="/promotion/vip.html?staff=1&amp;embedded=1&amp;partner=${encodeURIComponent(biz.partner)}"></iframe>`;
  const metrics=new Map((acq.partners||[]).map(p=>[p.id,p])),partners=(cw.partners||[]).filter(p=>bizOwns(p.owner_subject)),codes=(acq.codes||[]).filter(c=>bizOwns(c.owner_subject)),vipOrders=(acq.vip_orders||[]).filter(o=>bizOwns(o.owner_subject));
  const count=status=>partners.filter(p=>p.status===status).length;
  const orderNet=vipOrders.reduce((n,o)=>n+Number(o.amount_fen||0)-Number(o.refunded_fen||0),0);
  const expected=codes.reduce((n,c)=>n+Number(c.expected_fen||0),0),unlocked=codes.reduce((n,c)=>n+Number(c.unlocked_fen||0),0);
  const invites=(cw.invite_codes||[]).filter(i=>bizOwns(i.created_by)),byCode=funnel?.by_code||{};
  const activeVia=new Map();for(const p of partners)if(p.invite_code&&p.status==='active')activeVia.set(p.invite_code,(activeVia.get(p.invite_code)||0)+1);
  const perPartner=new Map();for(const c of codes){const m=perPartner.get(c.partner_id)||{codes:0,paid:0,expected:0};m.codes+=1;m.paid+=Number(c.paid_fen||0);m.expected+=Number(c.expected_fen||0);perPartner.set(c.partner_id,m);}
  const work=partners.map(p=>{const items=[p.status==='pending'?'申请中，待电话面试':'',p.status==='confirmed'?'已面试，待核验并开通':'',p.discount_pending?'本人付款码特殊折扣，待老板审批':'',p.activation_exception_pending?'按原单特批开通，待老板审批':''].filter(Boolean);return items.length?`<tr><td><button type="button" class="biz-link-button" data-biz="partner" data-id="${esc(p.id)}"><b>${esc(p.legal_name)}</b></button><small>${esc(p.public_code)}</small></td><td>${items.map(esc).join('<br>')}</td>${bizAdmin()?`<td>${esc(p.owner_name||'未分配')}</td>`:''}<td>${p.next_contact_on||'—'}</td><td class="biz-actions"><button type="button" class="live-button quiet" data-biz="partner" data-id="${esc(p.id)}">去处理</button></td></tr>`:'';}).filter(Boolean);
  const inviteRows=invites.map(i=>`<tr><td><b>${esc(i.code)}</b></td><td>${i.status==='active'?'生效中':'已停用'}</td><td>${bizCount((byCode[i.code]||{}).visitors)}</td><td>${bizCount(i.used_count)}${i.max_uses===null?'':' / '+bizCount(i.max_uses)}</td><td>${bizCount(activeVia.get(i.code)||0)}</td>${bizAdmin()?`<td>${esc(i.creator_name||'')}</td>`:''}<td>${bizDay(i.created_at)}</td><td class="biz-actions"><button type="button" class="live-button quiet" data-biz="copy" data-text="${esc(bizInviteLink(i.code))}">复制链接</button><button type="button" class="live-button quiet" data-biz="invite-toggle" data-code="${esc(i.code)}" data-status="${i.status==='active'?'disabled':'active'}">${i.status==='active'?'停用':'启用'}</button></td></tr>`);
  const partnerRows=partners.map(p=>{const m=metrics.get(p.id)||{};return `<tr><td><button type="button" class="biz-link-button" data-biz="partner" data-id="${esc(p.id)}"><b>${esc(p.legal_name)}</b></button><small>${esc(p.public_code)}${p.email?' · '+esc(p.email):''}</small></td><td>${bizPartnerStatus[p.status]||esc(p.status)}${p.discount_pending||p.activation_exception_pending?'<small>有待老板审批的申请</small>':''}</td><td>${esc(p.invite_code||'—')}</td><td>${p.next_contact_on||'—'}</td><td>${bizCount((perPartner.get(p.id)||{}).codes||0)}</td><td>${bizFen(Number(m.paid_fen||0)-Number(m.refunded_fen||0))}</td><td>${bizFen((perPartner.get(p.id)||{}).paid||0)}</td><td>${bizFen((perPartner.get(p.id)||{}).expected||0)}</td>${bizAdmin()?`<td>${esc(p.owner_name||'未分配')}</td>`:''}</tr>`;});
  const orderRows=vipOrders.slice(0,50).map(o=>`<tr><td>${esc(o.legal_name)}<small>${esc(o.code)}</small></td><td>${esc(o.customer_name||'')}<small>${esc(o.out_trade_no)}</small></td><td>${bizFen(o.amount_fen)}</td><td>${bizFen(o.refunded_fen)}</td><td>${bizFen(o.expected_fen)}</td><td>${bizFen(o.unlocked_fen)}</td><td>${bizTime(o.paid_at)}</td></tr>`);
  return `${funnel?bizSection('招募转化',`<div class="biz-funnels">${bizFunnel('邀请链接 → 申请 → 开通',[['打开邀请链接',funnel.vip_invite.visitors],['提交申请',funnel.vip_invite.registered],['正式开通',funnel.vip_invite.activated]])}${bizFunnel('VIP 的客户：打开 → 注册 → 付款',[['打开推广链接',funnel.vip_customer.visitors],['注册账号',funnel.vip_customer.registered],['完成付款',funnel.vip_customer.paid]])}</div>${bizFunnelNote}`):''}
   <div class="biz-stats">${bizStat('VIP 总数',bizCount(partners.length))}${bizStat('已开通',bizCount(count('active')))}${bizStat('申请中',bizCount(count('pending')+count('confirmed')),'待面试或转正')}${bizStat('VIP 客户净实付',bizFen(orderNet))}${bizStat('返佣',bizFen(unlocked),'已解锁；预计 '+bizFen(expected))}</div>
   ${work.length?bizSection(`待处理 · ${bizCount(work.length)} 位`,bizTable(['VIP','事项',...(bizAdmin()?['负责员工']:[]),'下次联系',''],work,'')+'<p class="biz-muted biz-note">点「去处理」打开 VIP 档案：电话面试、核验开通、审批付款折扣与原单特批都在里面完成。</p>'):''}
   ${bizSection(bizMine()?'我的邀请码':'VIP 邀请码',`${bizTable(['邀请码','状态','打开','已申请','已开通',...(bizAdmin()?['发码员工']:[]),'创建日期','操作'],inviteRows,'还没有邀请码。VIP 需要邀请码才能申请，点右上角「生成邀请码」。')}`,'<button type="button" class="live-button primary" data-biz="invite-create" '+(biz.busy?'disabled':'')+'>生成邀请码</button>')}
   ${bizSection(`${bizMine()?'我的 VIP':'VIP'} · ${bizCount(partners.length)}`,bizTable(['VIP','状态','邀请码','下次联系','推广码','自己充值','VIP 客户实付','预计返佣',...(bizAdmin()?['负责员工']:[])],partnerRows,'你名下还没有 VIP。把邀请码发给对方，对方申请后会出现在这里。'))}
   ${bizSection('VIP 客户的订单与返佣',bizTable(['VIP','客户 / 订单号','实付','退款','预计返佣','已解锁','时间'],orderRows,'VIP 的客户还没有付款订单。'))}`;
 }
 function bizFeedback(){
  const support=bizData('support');
  if(!support)return '';
  const all=support.tickets||[],filters=[['open','待处理'],['all','全部'],['closed','已关闭']];
  const list=all.filter(t=>biz.ticketFilter==='all'||(biz.ticketFilter==='closed'?t.status==='closed':t.status!=='closed'));
  const picked=all.find(t=>t.id===biz.ticketId)||null;
  const items=list.length?`<ul class="biz-tickets">${list.map(t=>`<li><button type="button" data-biz="ticket" data-id="${esc(t.id)}" aria-pressed="${t.id===biz.ticketId}"><b>${esc(t.subject)}</b><small>${esc(t.name||'')} · ${bizCategories[t.category]||esc(t.category)} · ${bizTicketStatus[t.status]||esc(t.status)}</small><time>${bizTime(t.updated_at||t.created_at)}</time></button></li>`).join('')}</ul>`:'<p class="biz-muted">没有符合的工单。</p>';
  const detail=picked?`<article class="biz-ticket"><header><h3>${esc(picked.subject)}</h3><p>${esc(picked.name||'')} · ${esc(picked.email||'')} · ${bizCategories[picked.category]||esc(picked.category)} · ${bizTicketStatus[picked.status]||esc(picked.status)}</p></header><div class="biz-message is-customer"><p>${esc(picked.body)}</p><small>${bizTime(picked.created_at)}</small></div>${(picked.replies||[]).map(r=>`<div class="biz-message is-staff"><p>${esc(r.body)}</p><small>${esc(r.created_by_name||'员工')} · ${bizTime(r.created_at)}</small></div>`).join('')}${picked.status==='closed'?'<p class="biz-muted">工单已关闭。</p>':`<form class="biz-form" data-biz-form="reply"><label>回复客户<textarea name="body" rows="3" maxlength="2000" required></textarea></label><label class="biz-check"><input type="checkbox" name="close"> 回复后关闭工单</label><button class="live-button primary" type="submit">发送回复</button></form>`}</article>`:'<div class="biz-ticket biz-empty"><p class="biz-muted">选择左侧的工单，查看对话并回复。</p></div>';
  return `<div class="biz-feedback"><div><div class="biz-filters" role="group" aria-label="工单筛选">${filters.map(([key,label])=>`<button type="button" data-biz="ticket-filter" data-filter="${key}" aria-pressed="${biz.ticketFilter===key}">${label}</button>`).join('')}</div>${items}</div>${detail}</div>`;
 }
 function bizStage(){
  const sub=bizSub();
  const tabs=`<nav class="biz-tabs" aria-label="商务管理">${bizSubs.map(([key,label])=>`<a href="#personal/business${key==='overview'?'':'/'+key}" ${key===sub?'aria-current="page"':''}>${label}</a>`).join('')}</nav>${sub==='feedback'?'':bizOwnerBar()}`;
  const period=sub!=='feedback'?`<div class="biz-periods" role="group" aria-label="统计时间">${bizPeriods.map(([key,label])=>`<button type="button" data-biz="period" data-period="${key}" aria-pressed="${biz.period===key}">${label}</button>`).join('')}</div>`:'';
  let body;
  if(biz.gate)body=bizGate();
  else if(biz.loading&&!bizNeedsFor(sub).every(key=>bizData(key)))body='<p class="biz-muted" role="status">正在读取…</p>';
  else body=({overview:bizOverview,customers:bizCustomers,vip:bizVip,feedback:bizFeedback})[sub]()||'<p class="biz-muted" role="status">暂时没有数据。</p>';
  const title=bizMine()||sub==='feedback'?bizTitles[sub]:bizOwnerName()?`${bizOwnerName()}负责的客户与 VIP，与他自己的页面一致。`:'全公司员工的客户、VIP 与收入；点员工姓名可切换成他的页面。';
  return `<div data-personal-content><section class="biz" data-biz-sub="${sub}"><header class="biz-head"><div><h1>商务管理</h1><p>${title}</p></div>${period}</header>${tabs}${biz.notice?`<div class="live-notice" role="status">${esc(biz.notice)}</div>`:''}${biz.error?note(biz.error,true):''}${body}</section></div>`;
 }
 async function bizDo(work,done){
  if(biz.busy)return;biz.busy=true;biz.notice='';biz.error='';bizPaint();
  try{await work();if(done)biz.notice=done;}catch(error){if(error.status===401){biz.gate=true;}else biz.error=error.message;}
  biz.busy=false;
 }
 async function bizAction(kind,data,element){
  if(kind==='copy'){try{await navigator.clipboard.writeText(data.text);biz.notice='已复制。';}catch{biz.error='复制失败，请手动选择链接。';}bizPaint();return;}
  if(kind==='qr'){biz.qr=data.id||'';bizPaint();return;}
  if(kind==='period'){biz.period=data.period;bizReload(false);return;}
  if(kind==='code-form'){biz.codeForm=!biz.codeForm;bizPaint();return;}
  if(kind==='code'){biz.codeId=data.id&&data.id!==biz.codeId?data.id:'';bizPaint();return;}
  if(kind==='owner'){biz.owner=data.owner||'all';biz.codeId='';biz.clientId='';biz.client=null;biz.partner='';bizReload(false);return;}
  if(kind==='invite-create'){
   await bizDo(async()=>{await api('/api/staff/cw/invite-codes',{});await bizRead('cw',true);},'邀请码已生成，点「复制链接」发给对方。');
   bizPaint();return;
  }
  if(kind==='ticket-filter'){biz.ticketFilter=data.filter;biz.ticketId='';bizPaint();return;}
  if(kind==='ticket'){biz.ticketId=data.id;bizPaint();return;}
  if(kind==='partner'){biz.partner=data.id||'';if(data.id&&bizSub()!=='vip'){location.hash='#personal/business/vip';return;}bizPaint();return;}
  if(kind==='grant-form'){biz.grantForm=data.id?{id:data.id}:null;bizPaint();return;}
  if(kind==='grant-approve'){
   await bizDo(async()=>{await api('/api/staff/business/discounts/'+encodeURIComponent(data.id)+'/approve',{});await bizRead('acq',true);},'已批准，推广码已生成。');
   bizPaint();return;
  }
  if(kind==='grant-revoke'){
   if(!window.confirm('停用后客户不能再用这个码，已经付款的订单不受影响。确定停用吗？'))return;
   await bizDo(async()=>{await api('/api/staff/business/discounts/'+encodeURIComponent(data.id)+'/revoke',{});await bizRead('acq',true);},'推广码已停用。');
   bizPaint();return;
  }
  if(kind==='client'){
   biz.clientId=data.id||'';biz.client=null;bizPaint();
   if(!biz.clientId)return;
   const id=biz.clientId;biz.client={id,loading:true};bizPaint();
   try{biz.client={id,data:await api('/api/staff/business/customers/'+encodeURIComponent(id))};}catch(error){biz.client={id,error:error.message};}
   if(biz.clientId===id)bizPaint();
   return;
  }
  if(kind==='trial-form'){biz.trialForm=data.mode?{mode:data.mode,id:data.id}:null;bizPaint();return;}
  if(kind==='trial-approve'){
   await bizDo(async()=>{await api('/api/staff/business/trials/'+encodeURIComponent(data.id)+'/decision',{action:'approve'});await bizRead('trials',true);},'已批准，试用额度已进入客户账户。');
   bizPaint();return;
  }
  if(kind==='quick-code'){
   const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
   await bizDo(async()=>{await api('/api/staff/business/discounts',{grant_mode:'quick',business_line:'direct',starts_at:day+'T00:00:00+08:00',ends_at:new Date(Date.parse(day+'T00:00:00+08:00')+91*86400000).toISOString()});await bizRead('acq',true);},'已生成五折推广码，有效期 90 天。');
   bizPaint();return;
  }
  if(kind==='invite-toggle'){
   await bizDo(async()=>{await api('/api/staff/cw/invite-codes/'+encodeURIComponent(data.code)+'/status',{status:data.status});await bizRead('cw',true);},data.status==='active'?'邀请码已启用。':'邀请码已停用。');
   bizPaint();
  }
 }
 async function bizSubmit(kind,form){
  const values=Object.fromEntries(new FormData(form));
  if(kind==='special'){
   const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10),days=Number(values.days);
   await bizDo(async()=>{
    await api('/api/staff/business/discounts',{grant_mode:'special',business_line:'direct',name:values.name,reason:values.reason,customer_price_percent:Number(values.percent),non_refundable:false,starts_at:day+'T00:00:00+08:00',ends_at:new Date(Date.parse(day+'T00:00:00+08:00')+(days+1)*86400000).toISOString()});
    biz.codeForm=false;await bizRead('acq',true);
   },'申请已提交，等老板审批。批复后推广码会出现在列表里。');
  }else if(kind==='trial'){
   const pick=biz.trialForm;if(!pick)return;
   await bizDo(async()=>{
    if(pick.mode==='request')await api('/api/staff/business/trials',{user_id:pick.id,reason:values.reason});
    else await api('/api/staff/business/trials/'+encodeURIComponent(pick.id)+'/decision',{action:'reject',note:values.reason});
    biz.trialForm=null;await bizRead('trials',true);
   },pick.mode==='request'?'申请已提交，等老板批准。':'已驳回。');
  }else if(kind==='grant-reject'){
   const pick=biz.grantForm;if(!pick)return;
   await bizDo(async()=>{await api('/api/staff/business/discounts/'+encodeURIComponent(pick.id)+'/reject',{note:values.note});biz.grantForm=null;await bizRead('acq',true);},'已驳回，申请人会看到原因。');
  }else if(kind==='note'){
   const id=biz.clientId;
   await bizDo(async()=>{await api('/api/staff/business/customers/'+encodeURIComponent(id)+'/notes',{body:values.body});biz.client={id,data:await api('/api/staff/business/customers/'+encodeURIComponent(id))};},'跟进记录已保存。');
  }else if(kind==='stage'){
   const id=biz.clientId,customer=biz.client?.data?.customer;if(!customer)return;
   await bizDo(async()=>{await api('/api/staff/business/customers/'+encodeURIComponent(id),{stage:values.stage,tags:customer.tags||[],owner_subject:customer.owner_subject||null});biz.client={id,data:await api('/api/staff/business/customers/'+encodeURIComponent(id))};await bizRead('crm',true);},'客户阶段已更新。');
  }else if(kind==='reply'){
   const id=biz.ticketId;
   await bizDo(async()=>{await api('/api/staff/business/tickets/'+encodeURIComponent(id)+'/reply',{body:values.body,close:values.close==='on'});await bizRead('support',true);},'回复已发送。');
  }
  bizPaint();
 }
 document.addEventListener('click',event=>{
  const element=event.target.closest?.('[data-biz]');
  if(!element||!host?.contains(element))return;
  event.preventDefault();bizAction(element.dataset.biz,element.dataset,element);
 });
 document.addEventListener('submit',event=>{
  const form=event.target.closest?.('[data-biz-form]');
  if(!form||!host?.contains(form))return;
  event.preventDefault();bizSubmit(form.dataset.bizForm,form);
 });
 document.addEventListener('change',event=>{
  const select=event.target.closest?.('[data-biz-owner]');
  if(!select||!host?.contains(select))return;
  bizAction('owner',{owner:select.value});
 });
 document.addEventListener('input',event=>{
  if(!event.target.matches?.('[data-biz-query]'))return;
  biz.query=event.target.value;const position=event.target.selectionStart;bizPaint();
  const field=host.querySelector('[data-biz-query]');if(field){field.focus();field.setSelectionRange(position,position);}
 });
