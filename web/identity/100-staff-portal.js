 let demoState=null;
 const yuan=fen=>'¥'+(Number(fen||0)/100).toFixed(2);
 function demoOrg(){return current.startsWith('demo/organization/')?current.slice('demo/organization/'.length):null;}
 async function demoPage(ticket=generation){const org=demoOrg(),data=await api(org?'/api/demo/organizations/'+encodeURIComponent(org):'/api/demo/personal');if(ticket!==generation)return;demoState=data;
  const name=code=>data.models.find(m=>m.code===code)?.name||code;
  const paid=Number(data.wallet.balance_fen)>0,ownKeys=data.keys.filter(k=>k.user_id===me.user.id);
  const ownAllocation=data.allocations.find(a=>a.user_id===me.user.id);
  const orgName=org?me.organizations.find(o=>o.id===org)?.name||'企业空间':'个人空间';
  const canBuy=!org||data.representative;
  const orders=data.orders.map(o=>`<article class="demo-line"><div><b>余额充值</b><small>${new Date(o.created_at).toLocaleString('zh-CN')} · ${esc(o.id.slice(0,8))}</small></div><strong>${yuan(o.amount_fen)}</strong><span class="demo-status ${o.status==='paid'?'done':''}">${o.status==='paid'?'模拟已付款':'待模拟付款'}</span>${o.status==='pending'&&canBuy?btn('模拟付款','demo-pay',`data-id="${o.id}"`,'primary'):''}</article>`).join('')||(org&&!data.representative?'<p class="demo-empty">采购由企业管理者管理。已购买的演示模型和你的额度在下方显示。</p>':'<p class="demo-empty">还没有充值单。先选择模型，再创建模拟充值单。</p>');
  const keys=data.keys.map(k=>`<article class="demo-line"><div><b>${esc(k.label)}</b><small>${esc((k.model_codes||[k.model_code]).map(name).join('、'))} · ${esc(k.id.slice(0,8))} · ${k.user_id===me.user.id?'我创建的':'团队成员创建的'}</small></div><span class="demo-status ${k.status==='active'?'done':''}">${k.status==='active'?'模拟接入中':'已停用'}</span>${k.user_id===me.user.id&&k.status==='active'?btn('模拟一次调用','demo-use',`data-id="${k.id}"`,'primary')+btn('停用','demo-revoke',`data-id="${k.id}"`,'quiet'):''}</article>`).join('')||'<p class="demo-empty">完成模拟付款后，创建一个演示接入。</p>';
  const usage=data.usage.map(u=>`<tr><td>${new Date(u.created_at).toLocaleString('zh-CN')}</td><td>${esc(name(u.model_code))}</td><td>${u.input_tokens.toLocaleString()} / ${u.output_tokens.toLocaleString()}</td><td>${yuan(u.cost_fen)}</td><td>${esc(u.user_id===me.user.id?'我':data.members.find(m=>m.user_id===u.user_id)?.name||'团队成员')}</td></tr>`).join('')||'<tr><td colspan="5" class="demo-empty">尚无模拟用量。完成一次模拟调用后，这里会留下记录。</td></tr>';
  const allocations=org&&data.representative?`<section class="demo-panel"><div class="demo-panel-head"><div><small>TEAM BUDGET</small><h2>员工额度</h2></div>${btn('分配额度','demo-allocate','','primary')}</div><div class="demo-allocations">${data.members.map(m=>{const a=data.allocations.find(a=>a.user_id===m.user_id);return `<article><b>${esc(m.name)}</b><small>${esc(m.email)}</small><span>额度 ${yuan(a?.limit_fen)} · 已用 ${yuan(a?.spent_fen)}</span></article>`;}).join('')}</div></section>`:org?`<section class="demo-panel"><div class="demo-panel-head"><div><small>MY BUDGET</small><h2>我的企业额度</h2></div></div><p>已分配 ${yuan(ownAllocation?.limit_fen)} · 已使用 ${yuan(ownAllocation?.spent_fen)} · 剩余 ${yuan(Number(ownAllocation?.limit_fen||0)-Number(ownAllocation?.spent_fen||0))}</p></section>`:'';
  mount(`<div class="demo-shell"><div class="demo-head"><div><a href="#${org?'organization/'+org+'/overview':'personal'}">← 返回${esc(orgName)}</a><span class="demo-tag">独立模拟环境</span><h1>${esc(orgName)} · 模拟体验台</h1><p>选模型、下订单、模拟付款、分配额度、创建演示接入、查看用量。这里不会收取真实费用，也不会调用供应商模型。</p></div><span class="demo-watermark">DEMO<br>ONLY</span></div><ol class="demo-steps"><li class="${data.orders.length||paid?'done':''}">01 选模型下单</li><li class="${paid?'done':''}">02 模拟付款</li><li class="${ownKeys.length?'done':''}">03 创建演示接入</li><li class="${data.usage.length?'done':''}">04 查看使用记录</li></ol><div class="demo-kpis"><article><span>模拟可用余额</span><strong>${yuan(data.wallet.balance_fen)}</strong></article><article><span>模拟累计使用</span><strong>${yuan(data.wallet.spent_fen)}</strong></article><article><span>演示接入</span><strong>${data.keys.filter(k=>k.status==='active').length}</strong></article><article><span>模拟调用</span><strong>${data.usage.length}</strong></article></div><div class="demo-grid"><section class="demo-panel"><div class="demo-panel-head"><div><small>01 / MODEL & ORDER</small><h2>计费流程演示</h2></div>${canBuy?btn('创建模拟订单','demo-order','','primary'):''}</div><p class="demo-muted">以下三个匿名模型仅用于测试订单、余额与扣费，不代表正式销售商品。正式选型将从品牌进入具体型号，依据供应验收与价格审核上架。<a href="#catalog">查看品牌目录 →</a></p><div class="demo-models">${data.models.map(m=>`<div><b>${esc(m.name)}</b><small>${esc(m.kind)} · ${data.purchased_models.includes(m.code)?'已模拟购买':'模拟可选'}</small></div>`).join('')}</div></section><section class="demo-panel"><div class="demo-panel-head"><div><small>02 / PAYMENT</small><h2>订单与模拟付款</h2></div></div><div class="demo-list">${orders}</div></section>${allocations}<section class="demo-panel"><div class="demo-panel-head"><div><small>03 / ACCESS</small><h2>接入状态</h2></div>${paid&&(!org||Number(ownAllocation?.limit_fen||0)>Number(ownAllocation?.spent_fen||0))?btn('创建演示接入','demo-key','','primary'):''}</div><p class="demo-muted">仅生成演示记录 ID，不生成可用于 API 的密钥。</p><div class="demo-list">${keys}</div></section><section class="demo-panel demo-usage"><div class="demo-panel-head"><div><small>04 / USAGE</small><h2>使用记录</h2></div></div><div class="live-table-wrap"><table><thead><tr><th>时间</th><th>模型</th><th>输入 / 输出 Token</th><th>模拟费用</th><th>使用者</th></tr></thead><tbody>${usage}</tbody></table></div></section></div><p class="demo-disclaimer">所有金额、余额、订单、接入状态和用量均为模拟数据；真实支付、API Key 和模型调用尚未开放。</p></div>`);
  const steps=host.querySelectorAll('.demo-steps li');
  if(!data.selected_models.length)host.querySelector('[data-live="demo-key"]')?.remove();
  if(steps[0]){steps[0].textContent='01 选择模型';steps[0].classList.toggle('done',data.selected_models.length>0);}
  if(steps[1])steps[1].textContent='02 余额充值';
  const panels=host.querySelectorAll('.demo-grid > .demo-panel');
  const choose=panels[0],payment=panels[1];
  if(choose){choose.querySelector('h2').textContent='选择可用模型';choose.querySelector('.demo-panel-head [data-live]')?.remove();if(canBuy)choose.querySelector('.demo-panel-head').insertAdjacentHTML('beforeend',btn('选择模型','demo-select','','primary'));choose.querySelectorAll('.demo-models > div').forEach((card,index)=>{const m=data.models[index];if(card&&m)card.querySelector('small').textContent=m.kind+' · '+(data.selected_models.includes(m.code)?'已选择':'未选择');});}
  if(payment){payment.querySelector('h2').textContent='充值与模拟付款';if(canBuy)payment.querySelector('.demo-panel-head').insertAdjacentHTML('beforeend',btn('创建充值单','demo-order','','primary')+(Number(data.wallet.balance_fen)>0?btn('模拟退款','demo-refund','','quiet'):''));for(const r of data.refunds||[])payment.querySelector('.demo-list').insertAdjacentHTML('beforeend',`<article class="demo-line"><div><b>模拟退款</b><small>${new Date(r.created_at).toLocaleString('zh-CN')} · 手续费 ¥0.00</small></div><strong>-${yuan(r.amount_fen)}</strong><span class="demo-status done">仅演示</span></article>`);}
  if(org&&data.representative){host.querySelector('.demo-panel-head [data-live="demo-allocate"]')?.remove();host.querySelectorAll('.demo-allocations article').forEach((row,index)=>{const member=data.members[index],a=data.allocations.find(a=>a.user_id===member.user_id);row.querySelector('span').textContent=`额度 ${yuan(a?.limit_fen)} · 已用 ${yuan(a?.spent_fen)} · 授权 ${a?.model_codes?.length||0} 款型号`;row.insertAdjacentHTML('beforeend',btn('设置额度与型号','demo-allocate',`data-id="${member.user_id}"`,'quiet'));});}
  host.querySelector('.demo-head p').textContent='选一个或多个模型，给个人或企业钱包充值，再创建限定型号的演示接入，查看扣费与用量。所有资金和调用均为模拟。';
  host.querySelector('.demo-disclaimer').textContent='所有金额、余额、订单、接入和用量仅为模拟数据。退款不会连接支付渠道；真实支付按红绿模型：只退红色实付剩余、无手续费，绿色赠送整条收回。真实支付、平台 Key 和模型调用尚未开放。';
  if(data.ledger?.length){const usagePanel=host.querySelector('.demo-usage');usagePanel?.insertAdjacentHTML('afterend',`<section class="demo-panel demo-usage"><div class="demo-panel-head"><div><small>ACCOUNT LEDGER</small><h2>模拟资金流水</h2></div></div><div class="live-table-wrap"><table><thead><tr><th>时间</th><th>事项</th><th>金额</th></tr></thead><tbody>${data.ledger.map(x=>`<tr><td>${new Date(x.created_at).toLocaleString('zh-CN')}</td><td>${{payment:'模拟充值',usage:'模拟使用',refund:'模拟退款'}[x.kind]}</td><td>${x.amount_fen>0?'+':''}${yuan(x.amount_fen)}</td></tr>`).join('')}</tbody></table></div></section>`);}
 }
 function joinPage(){
  const invitation=joinPreview;if(!invitation)return;
  const body=me?`<div class="invite-confirm"><span class="live-eyebrow">企业加入申请</span><h2>申请加入 ${esc(invitation.organizationName)}</h2><p>以 <b>${esc(me.user.email)}</b> 提交申请。企业管理者批准前，你没有企业预算、模型权限或 API Key。</p>${(invitation.departments||[]).length?`<label class="invite-dept">所在部门（可选）<select data-join-department><option value="">暂不选择，由管理者分配</option>${invitation.departments.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select></label>`:''}<div id="live-form-message" role="status"></div>${btn('提交加入申请','request-join','','primary')}</div>`:
  `<div class="invite-confirm"><span class="live-eyebrow">${authMode==='register'?'首次加入':'已有账号'}</span><h2>${authMode==='register'?'注册并申请加入':'登录并申请加入'}</h2><p>${invitation.addressed?(invitation.hasAccount?'这个邮箱已有账号，请直接登录。':'请使用老板指定的邮箱。'):'任意邮箱均可。'}${authMode==='register'?'注册后打开验证邮件，验证成功即提交入企申请。':'登录成功即提交入企申请。'}企业管理者随后逐一审批。</p><div class="live-tabs">${btn('已有账号登录','auth-mode','data-mode="login"',authMode==='login'?'selected':'')}${btn('注册新账号','auth-mode','data-mode="register"',authMode==='register'?'selected':'')}</div><form class="live-form invite-form" id="live-auth-form">${authMode==='register'?'<label>怎么称呼你<input name="name" autocomplete="name" required maxlength="80" placeholder="你的名字"></label>':''}<label>邮箱<input name="email" type="email" required placeholder="you@example.com"></label>${passwordField('password',authMode==='register'?'设置密码':'密码',authMode==='register')}${authMode==='register'?'<p class="live-small">提交后，请到邮箱里继续验证。</p>':''}<div id="live-form-message" role="status"></div><button class="live-button primary" type="submit">${authMode==='register'?'注册并验证邮箱':'登录并继续'} ${ico('arrow-right')}</button></form></div>`;
  mount(`<section class="invite-layout"><div class="invite-intro"><span class="live-eyebrow">JOIN A TEAM</span><h1>一起，把想法<br>变成下一步。</h1><p><b>${esc(invitation.organizationName)}</b> 邀请你申请加入企业空间。</p><div class="invite-target">申请方式 <strong>${invitation.addressed?'指定邮箱 · 老板审批':'任意邮箱 · 逐人审批'}</strong></div><small>${invitation.addressed?'链接仅供指定邮箱使用，批准后才开通员工权限。':'这条链接可分享给多人；提交申请不会自动获得预算或模型权限。'}</small></div><div class="invite-panel">${body}</div></section>`);
 }
 function dialog(title,content){document.querySelector('#config-dialog')?.classList.remove('wide-dialog');showDialog(`<div class="dialog-kicker">semifly.ai · WORKSPACE</div><h2 class="dialog-title">${title}</h2>${content}`);}
 function form(title,content,id,submit='保存'){dialog(title,`<form class="live-form" id="${id}">${content}<div id="live-dialog-message" role="status"></div><button class="live-button primary" type="submit">${submit}</button></form>`);}
 const staffPermissionLabels={business:'商务管理',finance:'财务工作台',technical:'技术后台'};
 function staffPermissionFields(selected=[]){
  return `<fieldset><legend>工作台权限</legend><p class="live-small">基本员工权限包含本人的额度、用量和 Key。</p>${Object.entries(staffPermissionLabels).map(([key,label])=>`<label class="demo-check"><input type="checkbox" name="permissions" value="${key}" ${selected.includes(key)?'checked':''}> ${label}</label>`).join('')}</fieldset>`;
 }
 function staffSignIn(next='account',section){
  const parameters=new URLSearchParams({next,relogin:'1'});
  if(section)parameters.set('section',section);
  location.replace('/api/staff/login?'+parameters);
  return true;
 }
 function staffSignInForRoute(view){
  const [route,space,section]=view.split('/');
  return route==='boss'?staffSignIn(space||'commerce',section):staffSignIn('team',space);
 }
 function staffLogin(){
  staff=null;bossStaff=null;bossAccessInfo=null;opsPageCache.clear();
  const intent=new URLSearchParams(location.hash.split('?')[1]);
  const login=new URLSearchParams({next:intent.get('next')||'auto'});
  const section=intent.get('section'),partner=intent.get('partner');
  if(section)login.set('section',section);
  if(partner)login.set('partner',partner);
  mount(`<section class="live-panel live-staff-entry live-padding"><h1>公司账号登录</h1><p>使用受邀且已验证的邮箱和 Semifly 密码登录。</p>
    <form id="live-company-login" class="live-form" data-next="${esc(login.toString())}">
      <label>账号邮箱<input name="email" type="email" autocomplete="username" required></label>
      ${passwordField('password','密码')}
      <div id="live-form-message" role="status"></div>
      <button class="live-button primary" type="submit">登录</button>
    </form>
    <a class="live-button quiet" href="#workspace">找回密码</a>
    <p class="live-small">首次加入请使用老板发送的专属邀请。</p>
  </section>`);
 }
 // 老板的「客户管理」页（#boss/customers）：客户账户的停用与恢复。
 const customerAccountsHtml=()=>`<section class="live-panel"><div class="live-panel-title"><div><h2>客户管理</h2><p>最近 100 个真实注册账户；不会展示密码、会话凭据或客户 Key。</p></div></div><div class="live-table-wrap"><table><thead><tr><th>客户</th><th>邮箱验证</th><th>账户状态</th><th>操作</th></tr></thead><tbody>${customers.length?customers.map((u,i)=>`<tr><td><b>${esc(u.name)}</b><small>${esc(u.email)}</small></td><td>${u.emailVerified?'已验证':'未验证'}</td><td>${u.disabled?'已停用':'正常'}</td><td>${btn(u.disabled?'恢复账户':'停用账户','customer-status',`data-index="${i}"`,'quiet')}</td></tr>`).join(''):'<tr><td colspan="4" class="live-empty">暂无客户账户</td></tr>'}</tbody></table></div></section>`;
 async function staffAccount(ticket){
  const info=await api('/api/staff/me');if(ticket!==generation)return;staff=info.staff;me=null;
  if(staff.status!=='active'){mount(hero('YOUR CREW','身份已确认，等待岗位授权。',`${esc(staff.name)} · ${esc(staff.email)}`)+note('你的公司身份已通过认证。请老板在「员工管理」中为你开通岗位，授权后重新登录。'));return;}
  location.replace(staff.role==='platform_admin'?'#boss/commerce/home':staff.permissions?.includes('business')?'#personal/business':'#personal');
 }
