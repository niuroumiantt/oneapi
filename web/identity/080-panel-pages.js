 let panelData={tickets:null,sessions:null},panelRedraw=null;
 function loadPanelData(kind,path,redraw){const box=panelData;if(box[kind]||box['loading:'+kind])return;box['loading:'+kind]=true;api(path).catch(error=>{if(['sessions','smsBinding','tickets','answers','cwMe','cwStatements'].includes(kind)){box['error:'+kind]=error.message;return null;}return [];}).then(value=>{box[kind]=value;if(box===panelData)redraw();});}
 function panelNav(org,active){
  const bossLink=(key,href,icon,label,on)=>`<a href="${href}" data-nav="${key}" class="${on?'active':''}" aria-current="${on?'page':'false'}">${ico(icon)}<span>${label}</span></a>`;
  const bossLinks=on=>bossLink('team','#staff-team','users-round','员工管理',on==='people')+bossLink('team-usage','#staff-team/usage','chart-no-axes-combined','公司 API 用量',on==='usage')+bossLink('commerce','#console/commerce/home','briefcase-business','商务工作台')+bossLink('finance','#console/finance/home','receipt-text','财务工作台');
  if(staffCompany())return bossLink('business','#personal/business','briefcase-business','商务管理')+bossLinks(active)+(me?.backoffice?.technical?bossLink('technical','#console/technical/suppliers','server','技术后台'):'')+bossLink('personal','#personal','layout-dashboard','返回个人控制台');
  const companyOwner=Boolean(me?.organizations?.some(o=>o.company_workspace==='owner')&&me?.backoffice?.technical);
  const manager=Boolean(org&&lastOrg?.permissions?.manager),id=org?esc(org.id):'',employee=companyEmployeeUi();
  const state=key=>`class="${(active===key||(active==='connect'&&key===(current==='personal/connect/all'?'keys':'models')))?'active':''}" aria-current="${(active===key||(active==='connect'&&key===(current==='personal/connect/all'?'keys':'models')))?'page':'false'}"`,inner=(icon,label)=>`${ico(icon)}<span>${label}</span>`;
  const tab=(key,icon,label)=>org?`<button type="button" data-live="org-tab" data-tab="${key}" data-nav="${key}" ${state(key)}>${inner(icon,label)}</button>`:`<button type="button" data-personal-tab data-live="personal-tab" data-tab="${key}" data-nav="${key}" ${state(key)}>${inner(icon,label)}</button>`;
  const link=(key,href,icon,label)=>`<a href="${href}" data-nav="${key}" ${state(key)}>${inner(icon,label)}</a>`;
  return tab('overview','layout-dashboard','概览')+tab('models','layers',org?'模型':'我的模型')+tab('keys','command',org?'密钥':'管理 Key')+tab('usage','chart-no-axes-combined',org?'用量':'API 密钥用量')+
   (org?tab('settings','settings','设置'):'')+
   (manager?tab('people','users-round','员工'):'')+
   (employee?'':(!org?link('billing','#billing/personal','receipt-text','充值与账单'):manager?link('billing','#billing/organization/'+id,'receipt-text','账单'):''))+
   (employee?'':(org?tab('support','circle-alert','支持'):link('support','#support','circle-alert','支持')))+
   (employee?'':tab('compare','layers','API 对比'))+
   (!org&&(me?.backoffice?.business||me?.user?.company_employee)?link('business','#personal/business','briefcase-business','商务管理'):'')+
   (!org&&companyOwner?bossLinks(''):'')+
   (!org&&me?.backoffice?.technical?link('technical','#console/technical/suppliers','server','技术后台'):'');
 }
 let personalVipState=null;
 function personalVipLabel(){
  const status=personalVipState&&personalVipState.userId===me?.user?.id?personalVipState.status:null;
  return status==='active'||(!status&&me?.user?.vip)?'VIP 工作台':status&&status!=='none'?'VIP 申请进度':'去申请 VIP';
 }
 window.addEventListener('message',event=>{
  const frame=host?.querySelector('iframe[title="VIP 合作计划"]');
  if(event.origin!==location.origin||!frame||event.source!==frame.contentWindow||event.data?.type!=='personal-vip-status')return;
  if(!['none','pending','confirmed','active','suspended','rejected'].includes(event.data.status))return;
  personalVipState={userId:me?.user?.id,status:event.data.status};
  const label=host.querySelector('[data-vip-label]');if(label)label.textContent=personalVipLabel();
 });
 const panelPage=(org,active,stage)=>{
  const vipEntry=!org&&!me?.user?.company_employee?`<a href="#personal/vip" class="pc-vip-link ${active==='vip'?'active':''}" aria-current="${active==='vip'?'page':'false'}"><span class="pc-vip-label"><span data-vip-label>${personalVipLabel()}</span><svg class="pc-vip-circle" viewBox="0 0 150 48" fill="none" aria-hidden="true"><path d="M135 9C113 0 39 0 14 12C-7 24 6 43 62 44C112 48 150 34 145 20C142 10 127 7 114 6M19 8C-3 20 7 36 29 40"/></svg></span>${ico('arrow-up-right')}</a>`:'';
  // Personal settings live in the top-right account menu, not the left sidebar.
  return `<div class="personal-console" data-workspace-scope="${org?esc(org.id):'personal'}">${customerHeader(org)}<aside class="pc-sidebar"><nav aria-label="工作台导航">${panelNav(org,active)}${!org?vipEntry:''}</nav></aside><div class="pc-stage ${active==='billing'?'billing-stage':''}">${stage}</div>${window.SiteHeader.footer()}</div>`;
 };
 const comparePanel=()=>`<iframe class="workspace-compare-frame${panelOrg?'':' personal-api'}" title="API 对比台" src="/compare.html?embedded=1${panelOrg?'':'&personal=1'}${employeeApi?'&employee=1':''}"></iframe>`;
 const panelBody=content=>`<div data-personal-content>${content}</div>`;
 const panelLoading='<p class="personal-model-empty">正在读取…</p>';
 const settingRow=(label,value)=>`<div class="org-setting-row"><span>${label}</span><b>${value}</b></div>`;
 let supportDraft={category:'question',subject:'',body:''},supportOwner=null,supportDetail=null,supportPageNumber=0,supportTextPage=0;
 // Bound both characters and line breaks, preserving all text across pages.
 function supportTextPages(value,width=30,rows=6){
  const pages=[];let page='',lines=0;
  for(const line of String(value||'').split(/(?<=\n)/u)){
   const chars=Array.from(line);for(let i=0;i<chars.length;i+=width){const part=chars.slice(i,i+width).join('');if(lines===rows){pages.push(page);page='';lines=0;}page+=part;lines++;}
  }
  if(page||!pages.length)pages.push(page);return pages;
 }
 function personalSupportContent(){
  if(supportOwner!==me.user.id){supportOwner=me.user.id;supportDraft={category:'question',subject:'',body:''};supportDetail=null;supportPageNumber=0;}
  const tickets=Array.isArray(panelData.tickets)?panelData.tickets:null,answers=Array.isArray(panelData.answers)?panelData.answers:null;
  const view=pageView('support',[['new'],['list'],['faq']]),labels={open:'待处理',in_progress:'处理中',closed:'已关闭'};
  const categories={question:'使用咨询',billing:'充值与扣费',invoice:'发票',bug:'故障',feedback:'意见反馈',complaint:'投诉'};
  const tabs=[['new','提交问题'],['list','我的工单'],['faq','常见问题']];
  const pager=(page,pages,action)=>pages>1?`<nav class="pu-pages" aria-label="支持分页"><button type="button" data-live="${action}" data-page="${page-1}" aria-label="上一页" ${page===0?'disabled':''}>${ico('chevron-left')}</button><span>${page+1} / ${pages}</span><button type="button" data-live="${action}" data-page="${page+1}" aria-label="下一页" ${page===pages-1?'disabled':''}>${ico('chevron-right')}</button></nav>`:'';
  const cw=panelData.cwMe,vip=Boolean(me.user.vip&&!me.user.company_employee);
  const ownerName=cw?.owner_name||cw?.partner?.owner_name||'';
  const managerNote=vip?`<p class="support-manager" role="note">${ownerName?`你的 VIP 客户经理：<b>${esc(ownerName)}</b>。商务合作可优先联系客户经理；使用与扣费问题也可直接提交工单，回复会出现在「我的工单」。`:`你的 VIP 客户经理待分配。使用与扣费问题可先提交工单；也可在 <a href="#personal/vip">VIP 工作台</a> 查看合作资料。`}</p>`:'';
  let content;
  const rows=view==='list'?tickets:answers,selected=supportDetail&&rows?.find(x=>String(x.id)===supportDetail);
  if(selected){
   const replyRows=Array.isArray(selected.replies)?selected.replies:[];
   const replyParts=replyRows.length
    ?replyRows.map((reply,index)=>({title:replyRows.length>1?`客服回复 · ${index+1}`:'客服回复',text:reply.body}))
    :(selected.staff_note?[{title:'客服回复',text:selected.staff_note}]:[{title:'客服回复',text:'暂无回复，处理中会更新到这里。'}]);
   const parts=view==='list'?[{title:'问题描述',text:selected.body},...replyParts]:[{title:'解答',text:selected.answer}];
   const pages=parts.flatMap(part=>supportTextPages(part.text,window.innerWidth<=700?22:60,window.innerHeight<700?4:6).map(text=>({title:part.title,text}))),page=Math.min(supportTextPage,pages.length-1);
   content=`<button class="ps-back" type="button" data-live="support-back">${ico('arrow-left')}返回${view==='list'?'我的工单':'常见问题'}</button><h2 class="support-subject">${esc(selected.subject||selected.question)}</h2>${view==='list'?`<p class="ps-muted">${esc(labels[selected.status]||selected.status)} · ${msTime(selected.created_at)}${replyRows.length?` · ${replyRows.length} 条回复`:''}</p>`:''}<article class="support-answer"><h3>${pages[page].title}</h3><p>${esc(pages[page].text)}</p></article>${pager(page,pages.length,'support-text-page')}`;
  }else if(view==='new'){
   content=`${managerNote}<form id="live-ticket" class="live-form support-form"><div class="support-fields"><label>问题类型<select name="category">${Object.entries(categories).map(([key,label])=>`<option value="${key}" ${supportDraft.category===key?'selected':''}>${label}</option>`).join('')}</select></label><label>标题<input name="subject" required maxlength="120" value="${esc(supportDraft.subject)}" placeholder="简要说明遇到的问题"></label></div><label>问题描述<textarea name="body" required maxlength="4000" rows="4" placeholder="请说明现象、模型和发生时间。不要填写 API Key。">${esc(supportDraft.body)}</textarea></label><div id="live-form-message" role="status"></div><div class="support-submit"><button type="submit" class="live-button primary">提交问题</button><span>回复会显示在「我的工单」。</span></div></form>`;
  }else{
   const kind=view==='list'?'tickets':'answers',error=panelData['error:'+kind],pages=Math.max(1,Math.ceil((rows?.length||0)/3)),page=Math.min(supportPageNumber,pages-1);
   content=(view==='new'?'':managerNote)+(error?`<div class="pu-empty" role="alert"><p>暂时无法加载，请重试。</p><button type="button" data-live="support-retry" data-kind="${kind}">重新加载</button></div>`:!rows?panelLoading:!rows.length?`<div class="pu-empty"><h2>${view==='list'?'还没有工单':'暂无常见问题'}</h2><p>${view==='list'?'提交问题后，在这里查看回复。':'可先看使用文档，或直接提交问题。'}</p>${view==='faq'?'<a href="#docs">打开使用文档 '+ico('arrow-up-right')+'</a>':''}</div>`:`<div class="support-list">${rows.slice(page*3,page*3+3).map(row=>`<button type="button" data-live="support-detail" data-id="${esc(row.id)}"><span><strong>${esc(row.subject||row.question)}</strong><small>${view==='list'?msTime(row.created_at):esc(categories[row.category]||'使用帮助')}</small></span>${view==='list'?`<span class="support-status">${esc(labels[row.status]||row.status)}</span>`:''}${ico('chevron-right')}</button>`).join('')}</div>${pager(page,pages,'support-page')}${view==='list'&&rows.length>=50?'<p class="ps-muted">显示最近 50 条工单。</p>':''}`);
  }
  return `<section class="personal-api personal-settings personal-support"><header class="pu-heading"><h1>支持</h1><a href="#docs">使用文档 ${ico('arrow-up-right')}</a></header><nav class="pu-tabs" aria-label="支持栏目">${tabs.map(([key,label])=>`<button type="button" data-live="support-view" data-support-view="${key}" aria-pressed="${view===key}">${label}</button>`).join('')}</nav>${content}</section>`;
 }
 function supportContent(){
  if(!panelOrg)return personalSupportContent();
  const tickets=panelData.tickets,label={open:'待处理',in_progress:'处理中',closed:'已关闭'},answers=panelData.answers,categories={question:'使用咨询',billing:'充值与扣费',invoice:'发票',bug:'故障',feedback:'意见反馈',complaint:'投诉'},views=[['new','提交工单'],['list',`我的工单${tickets?' · '+tickets.length:''}`],...(answers?.length?[['faq','常见问题']]:[])],view=pageView('support',views);
  const faq=answers?.length?`<div class="live-session-list">${answers.map(a=>`<article><b>${esc(a.question)}</b><small>${categories[a.category]||''}</small><p style="white-space:pre-wrap">${esc(a.answer)}</p></article>`).join('')}</div>`:'';
  const list=!tickets?panelLoading:tickets.length?`<div class="live-session-list">${tickets.map(t=>{
   const replies=Array.isArray(t.replies)?t.replies:(t.staff_note?[{body:t.staff_note}]:[]);
   return `<article><b>${esc(t.subject)} · ${label[t.status]||esc(t.status)}</b><small>${new Date(t.created_at).toLocaleString('zh-CN')}</small><p>${esc(t.body)}</p>${replies.map((reply,index)=>`<p><b>回复${replies.length>1?` ${index+1}`:''}：</b>${esc(reply.body)}</p>`).join('')}</article>`;
  }).join('')}</div>`:'<p class="personal-model-empty">还没有工单。</p>';
  const create=`<form id="live-ticket" class="live-form panel-form"><p class="live-small">描述现象、模型和时间，我们会在这里回复。请不要填写 API Key。</p><label>问题类型<select name="category">${Object.entries(categories).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select></label><label>标题<input name="subject" required maxlength="120"></label><label>问题描述<textarea name="body" required maxlength="4000" rows="5"></textarea></label><div id="live-form-message" role="status"></div><button class="live-button primary" type="submit">提交工单</button></form>`;
  return tabbedPage('support',views,view==='list'?list:view==='faq'?faq:create);
 }
 let phonePasswordReset=false;
 function passwordSettings(binding){
  const byPhone=me.user.phoneOnly;
  if(byPhone&&!phonePasswordAvailable)return '<p class="live-small">手机号密码暂时不可用。你可以继续使用短信验证码登录。</p>';
  if(byPhone&&typeof binding?.hasPassword!=='boolean'){
   const error=panelData['error:smsBinding'];
   return error?note(error,true):panelLoading;
  }
  const sms=byPhone&&(!binding.hasPassword||phonePasswordReset);
  const title=sms?(binding.hasPassword?'用短信重设密码':'设置密码'):'修改密码';
  return `<form id="live-${sms?'phone-password-settings':'password-form'}" class="live-form panel-form" ${sms?'data-sms-purpose="password"':''}>
   <h2 class="panel-title">${title}</h2>
   ${sms?`<p class="live-small">用绑定的手机号验证身份。保存后可用手机号和密码登录。</p>${smsFields()}`:passwordField('currentPassword','当前密码')}
   ${passwordField('newPassword','新密码',true)}
   <div id="live-form-message" role="status"></div>
   <button class="live-button primary" type="submit">保存并退出其他设备</button>
   ${byPhone&&binding.hasPassword?btn(sms?'用当前密码修改':'忘记密码？用短信重设','password-method','type="button"','quiet'):''}
  </form>`;
 }
 function redrawPasswordSettings(){
  if(panelOrg&&lastOrg)organizationV2(lastOrg);else securityPage();
 }
 let personalSettingsView='overview';
 function personalDeviceName(agent=''){
  const browser=/Edg\//.test(agent)?'Edge':/Firefox\//.test(agent)?'Firefox':/Chrome\//.test(agent)?'Chrome':/Safari\//.test(agent)?'Safari':'浏览器';
  const system=/Android/.test(agent)?'Android':/iPhone|iPad/.test(agent)?'iOS':/Macintosh|Mac OS/.test(agent)?'macOS':/Windows/.test(agent)?'Windows':/Linux/.test(agent)?'Linux':'';
  return agent?browser+(system?' · '+system:''):'未知设备';
 }
 function personalSettingsContent(){
  const binding=panelData.smsBinding,sessions=Array.isArray(panelData.sessions)?panelData.sessions:null,byPhone=me.user.phoneOnly;
  const action=(label,view,disabled=false)=>`<button type="button" data-live="settings-view" data-settings-view="${view}" ${disabled?'disabled':''}>${label}</button>`;
  const row=window.SiteHeader.profileRow;
  const back=`<button type="button" class="ps-back" data-live="settings-view" data-settings-view="overview">${ico('arrow-left')}账户设置</button>`;
  const errorRetry=kind=>`<button type="button" data-live="settings-retry" data-kind="${kind}">重新加载</button>`;
  const vip=!!me.user.vip&&!me.user.company_employee;
  if(personalSettingsView==='password')return `<section class="personal-api personal-settings ps-detail">${back}${passwordSettings(binding).replace(/<h2 class="panel-title">([^<]+)<\/h2>/,'<h1 class="panel-title">$1</h1>')}</section>`;
  if(personalSettingsView==='phone')return `<section class="personal-api personal-settings ps-detail">${back}<h1>${binding?.lastFour?'更换手机号':'绑定手机号'}</h1><form id="live-sms-bind" class="live-form panel-form">${smsFields(true)}<div id="live-form-message" role="status"></div><button class="live-button primary" type="submit">验证并绑定</button></form></section>`;
  if(personalSettingsView==='devices'){
   const list=panelData['error:sessions']?`<p role="status">${esc(panelData['error:sessions'])}</p>${/重新登录/.test(panelData['error:sessions'])?'':errorRetry('sessions')}`:!sessions?panelLoading:!sessions.length?'<p class="ps-muted">暂无登录记录。</p>':`<ul class="ps-devices">${sessions.map(s=>`<li><strong>${esc(personalDeviceName(s.userAgent))}</strong><time>登录于 ${esc(new Date(s.createdAt).toLocaleString('zh-CN'))}</time></li>`).join('')}</ul>`;
   return `<section class="personal-api personal-settings ps-detail">${back}<div class="ps-device-head"><h1>登录设备</h1><button type="button" data-live="revoke-others" ${!sessions||sessions.length<2?'disabled':''}>退出其他设备</button></div><p class="ps-muted">${sessions?`${sessions.length} 个有效会话。`:''}退出其他设备不会影响当前登录。</p>${list}</section>`;
  }
  if(vip&&personalSettingsView==='vip-inbox'){
   const statements=panelData.cwStatements,error=panelData['error:cwStatements'];
   const money=v=>'¥'+(Number(v||0)/100).toFixed(2);
   const list=error?`<p role="status">${esc(error)}</p>${errorRetry('cwStatements')}`:!statements?panelLoading:!statements.items?.length?'<p class="ps-muted">还没有月账单。下月 1 日会自动出现在这里。</p>':`<ul class="ps-devices">${statements.items.map(item=>`<li><strong>${esc(item.month)}</strong><small>实付 ${money(item.totals?.paid_fen)} · 消费 ${money(item.totals?.used_fen)} · 提成 ${money(item.totals?.commission_fen)}</small><a target="_blank" rel="noopener" href="/api/cw/statements/${encodeURIComponent(item.id)}/pdf?revision=${item.revision}">查看 PDF ↗</a></li>`).join('')}</ul>`;
   return `<section class="personal-api personal-settings ps-detail">${back}<h1>月账单</h1><p class="ps-muted">每月 1 日自动收到上月脱敏账单。</p>${list}</section>`;
  }
  if(vip&&personalSettingsView==='vip-profile'){
   const cw=panelData.cwMe,error=panelData['error:cwMe'];
   if(error)return `<section class="personal-api personal-settings ps-detail">${back}<h1>VIP 资料与合同</h1><p role="status">${esc(error)}</p>${errorRetry('cwMe')}</section>`;
   if(!cw)return `<section class="personal-api personal-settings ps-detail">${back}<h1>VIP 资料与合同</h1>${panelLoading}</section>`;
   const p=cw.partner;
   if(!p)return `<section class="personal-api personal-settings ps-detail">${back}<h1>VIP 资料与合同</h1><p class="ps-muted">当前账号还不是 VIP。<a href="#personal/vip">去 VIP 工作台</a></p></section>`;
   const contracts=cw.contracts||[];
   const contractText=contracts.length?`${contracts.length} 份 · 最近核验 ${contracts[0].verified_at?new Date(contracts[0].verified_at).toLocaleDateString('zh-CN'):'—'}`:'暂无已核验合同';
   return `<section class="personal-api personal-settings ps-detail">${back}<h1>VIP 资料与合同</h1><div class="ps-columns"><section><h2>合作资料</h2>${row('真实姓名',esc(p.legal_name||'—'))}${row('VIP 编号',esc(p.public_code||'—'))}${row('负责员工',esc(cw.owner_name||'待分配'))}${row('收款账户',p.bank_last4?'尾号 '+esc(p.bank_last4)+(p.bank_verified?' · 已核验':' · 待核验'):'未填写')}</section><section><h2>合同</h2>${row('合同记录',esc(contractText))}<p class="ps-muted"><a href="#personal/vip">在 VIP 工作台继续签约与核验</a></p></section></div></section>`;
  }
  const phone=phoneLoginAvailable||byPhone;
  const phoneValue=binding?.lastFour?'尾号 '+esc(binding.lastFour):panelData['error:smsBinding']?'暂时无法读取':binding?'未绑定':'正在读取…';
  const phoneAction=panelData['error:smsBinding']?errorRetry('smsBinding'):phoneLoginAvailable&&!byPhone?action(binding?.lastFour?'更换':'绑定','phone',!binding):'';
  const passwordLabel=byPhone&&binding?.hasPassword===false?'设置密码':'修改密码';
  const passwordAvailable=!byPhone||phonePasswordAvailable&&typeof binding?.hasPassword==='boolean';
  const needsFreshSession=/重新登录/.test(panelData['error:sessions']||'');
  const deviceValue=needsFreshSession?'需重新登录验证':panelData['error:sessions']?'暂时无法读取':sessions?`${sessions.length} 个有效会话`:'正在读取…';
  const upgrade=!(me.organizations||[]).length?`<a class="ps-upgrade" href="#upgrade">${me.upgrade?.status==='pending'?'企业升级审核中':'升级为企业账号'}${ico('arrow-up-right')}</a>`:'';
  const vipBlock=vip?`<section><h2>VIP</h2>${row('月账单','每月 1 日送达',action('查看','vip-inbox'))}${row('资料与合同','编号、合同与收款账户',action('查看','vip-profile'))}<p class="ps-muted"><a href="#personal/vip">打开 VIP 工作台</a></p></section>`:'';
  return `<section class="personal-api personal-settings"><h1>账户设置</h1><div class="ps-columns"><section><h2>账户资料</h2>${row('姓名',esc(me.user.name||'—'))}${!byPhone&&me.user.email?row('登录邮箱',esc(me.user.email)):''}${phone?row('手机号',phoneValue,phoneAction):''}</section><section><h2>账户安全</h2>${row('登录密码',byPhone?(binding?.hasPassword?'已设置':'短信验证码登录'):'密码登录',passwordAvailable?action(passwordLabel,'password'):'')}${row('登录设备',deviceValue,needsFreshSession?action('查看说明','devices'):panelData['error:sessions']?errorRetry('sessions'):action('查看','devices',!sessions))}</section>${vipBlock}</div>${upgrade}</section>`;
 }
 function settingsContent(org=null){
  if(!org)return personalSettingsContent();
  const manager=Boolean(org&&lastOrg?.permissions?.manager),role=lastOrg?.membership?.role,list=panelData.sessions,u=me.upgrade;
  const depts=org?lastOrg?.departments||[]:[];
  const smsBinding=panelData.smsBinding;
  const phone=phoneLoginAvailable||me.user.phoneOnly;
  const passwordLabel=me.user.phoneOnly&&!smsBinding?.hasPassword?'设置密码':'修改密码';
  const name=me.user.name||'—',initial=(name||'?').trim().charAt(0).toUpperCase();
  const company=!!me.user.company_employee,vip=!company&&!!me.user.vip;
  // 账户头部：公司员工与 VIP 互斥；员工永不显示 VIP 角标
  const nameBlock=company?`<span class="account-name-staff"><b>${esc(name)}</b><i class="staff-badge" aria-hidden="true">员工</i></span>`:vip?`<span class="account-name-vip"><b>${esc(name)}</b><i class="vip-badge" aria-hidden="true">VIP</i></span>`:`<b>${esc(name)}</b>`;
  const accountKind=org?esc(org.name):company?'个人账号 · 公司员工':vip?'个人账号 · 正式 VIP':'个人账号';
  const accountHead=`<div class="settings-profile${company?' is-staff':vip?' is-vip':''}"><div class="settings-avatar">${esc(initial)}</div><div class="settings-profile-id">${nameBlock}<small>${accountKind}</small></div></div>`;
  // 账户资料：分组信息卡片
  const infoGroup=(title,rows)=>`<div class="settings-info-group"><h3>${esc(title)}</h3>${rows.join('')}</div>`;
  const infoRow=window.SiteHeader.profileRow;
  const phoneRow=phone?infoRow('短信登录',smsBinding?.lastFour?'手机号尾号 '+esc(smsBinding.lastFour):smsBinding?'未绑定手机号':panelData['error:smsBinding']?'暂时无法读取':'正在读取…',!me.user.phoneOnly?`<div class="settings-info-action">${btn(smsBinding?.lastFour?'更换手机号':'绑定手机号','sms-bind','','quiet')}</div>`:'')+'':infoRow('短信登录','未开放');
  const account=`<div class="panel-settings">${accountHead}${infoGroup('账户资料',[infoRow('姓名',esc(name)),...(!me.user.phoneOnly&&me.user.email?[infoRow('登录邮箱',esc(me.user.email))]:[]),...(phone?[phoneRow]:[])])}${infoGroup('企业资料',org?[infoRow('企业',esc(org.name)),infoRow('我的身份',customerRoles[role]||'企业成员'),infoRow('权限范围',manager?'管理全公司的员工、额度和用量':'使用自己的额度和 Key'),infoRow('服务区域',org.region==='CN'?'中国区':esc(org.region||'中国区'))]:[infoRow('姓名',esc(name)),infoRow('登录邮箱',esc(me.user.email||'未绑定邮箱')),infoRow('账户类型','个人账号')])}${u?.status==='pending'?infoGroup('企业升级',[infoRow('状态','审核中')]):''}${manager&&teamUsage?infoGroup('企业设置',[infoRow('调用摘要记录',teamUsage.summaries_enabled?'已开启 · 保存最后一条提问的前 60 个字，30 天后删除':'未开启 · 只记录时间、模型、来源和费用',`<div class="settings-info-action">${btn(teamUsage.summaries_enabled?'关闭调用摘要':'开启调用摘要','toggle-summaries','','quiet')}${btn('查看操作记录','org-audit','','quiet')}</div>`)]):''}</div>`;
  const password=passwordSettings(smsBinding);
  const devices=panelData['error:sessions']?`<p class="live-small" role="status">${esc(panelData['error:sessions'])}</p>`:!list?panelLoading:`<p class="live-small">${list.length} 个有效会话。需要时可一次退出其他设备。</p>${btn('退出其他设备','revoke-others','','quiet')}<div class="live-session-list">${list.map(s=>`<article><b>${esc((s.userAgent||'未知设备').slice(0,100))}</b><small>创建于 ${new Date(s.createdAt).toLocaleString('zh-CN')}</small></article>`).join('')}</div>`;
  const departments=`<div class="dept-panel"><p class="live-small">员工申请加入、管理者编辑成员时，只能从这里选部门。改名会同步到所有成员；改成已有部门的名字会把两个部门合并；删除后，成员回到“未分组”。</p><form id="live-dept-create" class="dept-add"><input name="name" maxlength="40" required placeholder="新部门名称，例如：销售部" aria-label="新部门名称"><button class="live-button primary" type="submit">添加部门</button><div role="status"></div></form><div class="dept-list">${depts.map(d=>`<div class="dept-row"><span><b>${esc(d.name)}</b><small>${d.members} 位成员</small></span>${btn('改名','dept-rename',`data-id="${esc(d.id)}" data-name="${esc(d.name)}"`,'quiet')}${btn('删除','dept-delete',`data-id="${esc(d.id)}" data-name="${esc(d.name)}" data-members="${d.members}"`,'quiet')}</div>`).join('')||'<p class="personal-model-empty">还没有部门。添加后，员工和管理者就能从列表中选择。</p>'}</div></div>`;
  // 合并为单页：账户资料、修改密码、登录会话（企业再附部门），去掉多余 tab。
  return `<div class="settings-single"><section class="settings-block"><div class="settings-block-head">${ico('user-round')}<h2>${org?'企业与账户':'账户资料'}</h2></div>${account}</section><section class="settings-block"><div class="settings-block-head">${ico('shield-check')}<h2>${passwordLabel}</h2></div>${password}</section>${manager?`<section class="settings-block"><div class="settings-block-head">${ico('users-round')}<h2>部门管理</h2></div>${departments}</section>`:''}<section class="settings-block"><div class="settings-block-head">${ico('clock')}<h2>登录会话</h2></div>${devices}</section></div>`;
 }
 function upgradePage(){
  const u=me.upgrade,pending=u?.status==='pending',rejected=u?.status==='rejected';
  if(u?.status==='approved'){location.hash='organization/'+u.organization_id;return;}
  panelOrg=null;panelRedraw=null;mount(panelPage(null,'settings',panelBody(`<section class="pc-tab-page"><div class="pc-tab-body"><div class="panel-form"><h2 class="panel-title">升级为企业账号</h2><p class="live-small">企业账号在个人账号全部功能上，增加员工管理、全公司用量和额度分配。</p>${pending?`<h3>申请审核中</h3><p class="live-small">${esc(u.legal_name)} 的升级申请已提交，审核通过后个人工作区会转为企业空间。审核期间可以照常使用。</p>`:`${rejected?note('上次申请未通过：'+u.reject_reason,true):''}<form id="live-upgrade" class="live-form"><label>企业全称<input name="legal_name" required maxlength="160"></label><label>统一社会信用代码<input name="credit_code" required minlength="18" maxlength="18"></label><label>联系人<input name="contact_name" required maxlength="80"></label><label>联系电话<input name="contact_phone" required maxlength="40"></label><label class="demo-check"><input type="checkbox" name="confirm_irreversible" value="yes" required> 我确认升级后不能降级，现有余额和 Key 归入企业。</label><div id="live-form-message" role="status"></div><button class="live-button primary" type="submit">提交升级申请</button></form>`}</div></div></section>`)));
 }
 function supportPage(){if(supportOwner&&supportOwner!==me.user.id)panelData={tickets:null,sessions:null};panelOrg=null;panelRedraw=supportPage;const redraw=()=>{if(current==='support')supportPage();};loadPanelData('tickets','/api/support/tickets',redraw);loadPanelData('answers','/api/support/answers',redraw);if(me.user.vip&&!me.user.company_employee)loadPanelData('cwMe','/api/cw/me',redraw);mount(panelPage(null,'support',panelBody(supportContent())));}
 function securityPage(){
  panelOrg=null;panelRedraw=securityPage;
  const redraw=()=>{if(current==='security'&&['overview','devices','vip-inbox','vip-profile'].includes(personalSettingsView))securityPage();};
  loadPanelData('sessions','/api/auth/list-sessions',redraw);
  if(phoneLoginAvailable||me.user.phoneOnly)loadPanelData('smsBinding','/api/auth/sms/binding',redraw);
  if(me.user.vip&&!me.user.company_employee){
   if(personalSettingsView==='vip-inbox')loadPanelData('cwStatements','/api/cw/statements',redraw);
   if(personalSettingsView==='vip-profile'||personalSettingsView==='overview')loadPanelData('cwMe','/api/cw/me',redraw);
  }
  mount(panelPage(null,'settings',panelBody(settingsContent())));
 }
