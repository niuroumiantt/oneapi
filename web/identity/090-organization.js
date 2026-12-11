 let orgTab='overview',orgShown=null;
 const organizationMoney=value=>{if(value===null||value===undefined)return '读取中';const cents=BigInt(value),absolute=cents<0n?-cents:cents;return `${cents<0n?'-':''}¥${absolute/100n}.${String(absolute%100n).padStart(2,'0')}`;};
 async function refreshOrganizationBilling(orgId,ticket){
  if(lastOrg?.organization?.id!==orgId)return;
  const {status,team}=await fetchOrgCredit(orgId,Boolean(lastOrg.permissions.manager));
  if(ticket!==generation||lastOrg?.organization?.id!==orgId||(!current.startsWith('organization/'+orgId)&&!staffCompany()))return;
  employeeCredit=status;teamUsage=team;orgLoadedAt=Date.now();organizationV2(lastOrg);
 }
 const orgSections=['overview','budget','models','keys','compare','usage','people','support','settings'];
 const orgSection=section=>({budget:'usage'}[section]||(orgSections.includes(section)?section:'overview'));
 const orgFreshMs=30000;
 async function fetchOrgCredit(orgId,manager){
  const [status,team,paid]=await Promise.all([api('/api/employee-credit/status').catch(()=>({enabled:false})),manager?api('/api/employee-credit/team').catch(()=>null):null,manager?api('/api/customer-credit/status?org='+encodeURIComponent(orgId)).catch(()=>null):null]);
  paidCredit=paid;
  return {status,team:status.enabled&&status.organization_id===orgId?team:null};
 }
 const customerOrganizations=()=> (me.organizations||[]).filter(org=>!org.company_workspace);
 function personalVisible(){return !customerOrganizations().length||(me.upgrade?.status!=='approved'&&Boolean(me.personal_assets));}
 function customerHeader(org=null){
  if(staffCompany())return window.SiteHeader.render('workspace',{className:'pc-topbar',account:accountMenu({...me.user,role:'platform_admin'},'staff'),tools:'<strong class="pc-product-title">工作台</strong><div class="pc-topbar-actions"><span class="pc-identity">老板</span></div>'});
  const orgs=customerOrganizations(),role=org?(customerRoles[lastOrg?.membership?.role]||'企业成员'):me.user.company_employee?'公司员工':me.user.vip?'VIP 会员':'个人账号',settings=org?`#organization/${esc(org.id)}/settings`:'#security';
  const spaces=[...(!org||personalVisible()?[{value:'personal',name:'个人工作区',current:!org}]:[]),...orgs.map(o=>({value:'organization/'+o.id,name:o.name,current:org?.id===o.id}))];
  const workspace=spaces.length>1?`<label class="pc-workspace">${ico('building-2')}<select data-workspace-select aria-label="当前工作空间">${spaces.map(s=>`<option value="${esc(s.value)}" ${s.current?'selected':''}>${esc(s.name)}</option>`).join('')}</select></label>`:org?`<span class="pc-workspace">${ico('building-2')}<span class="pc-workspace-name" title="${esc(org.name)}">${esc(org.name)}</span></span>`:'';
  return window.SiteHeader.render('workspace',{className:'pc-topbar',account:accountMenu(me.user,'customer',settings),tools:`<strong class="pc-product-title">工作台</strong><div class="pc-topbar-actions"><span class="pc-identity">${role}</span>${workspace}${purchaseEntry('header',true)}</div>`});
 }
 const analytics={range:'24h',request:null,cost:'bar',calls:'trend',done:{},shown:null};
 const analyticsCooldown=60000;
 function analyticsKey(){
  const org=panelOrg?.organization?.id,owner=me?.user?.id;
  if(!org||!owner||(!staffCompany()&&current.split('/').slice(0,2).join('/')!=='organization/'+org))return '';
  // Include the navigation epoch: leaving and returning must not revive an old
  // response, even if the account, organization and range happen to match again.
  return JSON.stringify([staffCompany()?'staff':'customer',owner,org,generation,analytics.range]);
 }
 const analyticsNs=key=>key?JSON.stringify(JSON.parse(key).slice(0,4)):'';
 function analyticsRequest(){
  const key=analyticsKey();
  if(analytics.request?.key!==key)analytics.request={key,data:null,error:null,loading:false,retryAfter:0};
  return analytics.request;
 }
 async function loadAnalytics(force=false){
  const request=analyticsRequest(),range=analytics.range;
  if(!request.key||request.loading||(!force&&(request.error||Date.now()<request.retryAfter)))return;
  request.loading=true;request.error=null;
  const active=()=>analytics.request===request&&analyticsKey()===request.key;
  try{
   const data=await api('/api/employee-credit/team/analytics?range='+range);
   if(!active())return;
   if(data.range!==range)throw Error('统计时间范围不匹配，请重试。');
   request.data=data;
   // Remember what was last drawn so a range switch keeps showing the previous chart (dimmed) until the new one arrives.
   analytics.done[request.key]=data;analytics.shown={ns:analyticsNs(request.key),data};
  }catch(error){
   if(!active())return;
   request.data=null;request.error=error.message||'暂时无法读取统计。';
  }finally{
   if(active()){
    request.loading=false;request.retryAfter=Date.now()+analyticsCooldown;
    // A failed request stays in an explicit error state until a manual retry;
    // rendering the error must never start another network request.
    if(lastOrg?.organization?.id===panelOrg?.organization?.id&&orgTab==='usage'&&(pageViews['team-usage']||'trend')==='trend')organizationV2(lastOrg);
   }
  }
 }
 const niceMax=v=>{if(!(v>0))return 1;const p=10**Math.floor(Math.log10(v)),m=v/p;return (m<=1?1:m<=2?2:m<=2.5?2.5:m<=5?5:10)*p;};
 const axisLabel=v=>v===0?'0':v<0.01?v.toFixed(4):v<1?v.toFixed(2):v<1000?String(+v.toFixed(1)):v>=1e6?(v/1e6).toFixed(1)+'M':v>=1e3?(v/1e3).toFixed(1)+'K':String(v);
 function svgChart({labels,series,mode,unit=''}){
  const W=640,H=230,pl=48,pr=10,pt=12,pb=30,iw=W-pl-pr,ih=H-pt-pb,n=labels.length;
  const totals=labels.map((_,i)=>series.reduce((s,x)=>s+x.values[i],0)),peak=mode==='line'?Math.max(0,...series.flatMap(s=>s.values)):Math.max(0,...totals),max=niceMax(peak);
  const x=i=>pl+(i+0.5)*iw/n,y=v=>pt+ih-v/max*ih,step=Math.max(1,Math.ceil(n/8));
  let g='';for(let k=0;k<=4;k++){const v=max*k/4,yy=y(v);g+=`<line x1="${pl}" x2="${W-pr}" y1="${yy}" y2="${yy}" class="an-grid"/><text x="${pl-6}" y="${yy+3}" class="an-axis" text-anchor="end">${axisLabel(v)}</text>`;}
  labels.forEach((l,i)=>{if(i%step===0||i===n-1)g+=`<text x="${x(i)}" y="${H-10}" class="an-axis" text-anchor="middle">${esc(l)}</text>`;});
  let body='';
  if(mode==='bar'){const bw=Math.max(3,Math.min(26,iw/n*0.62));labels.forEach((l,i)=>{let acc=0;series.forEach(s=>{const v=s.values[i];if(!v)return;const top=y(acc+v),h=y(acc)-top;acc+=v;body+=`<rect x="${x(i)-bw/2}" y="${top}" width="${bw}" height="${Math.max(h,1)}" fill="${s.color}" rx="2"><title>${esc(l)} · ${esc(s.name)} · ${unit}${axisLabel(v)}</title></rect>`;});});}
  else if(mode==='area'){const base=labels.map(()=>0);series.forEach(s=>{const lo=[...base];s.values.forEach((v,i)=>base[i]+=v);const up=base.map((v,i)=>`${x(i)},${y(v)}`),down=lo.map((v,i)=>`${x(i)},${y(v)}`).reverse();body+=`<polygon points="${[...up,...down].join(' ')}" fill="${s.color}" fill-opacity=".35" stroke="${s.color}" stroke-width="1.5"><title>${esc(s.name)}</title></polygon>`;});}
  else{series.forEach(s=>{body+=`<polyline points="${s.values.map((v,i)=>`${x(i)},${y(v)}`).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>`+s.values.map((v,i)=>v?`<circle cx="${x(i)}" cy="${y(v)}" r="2.6" fill="${s.color}"><title>${esc(labels[i])} · ${esc(s.name)} · ${v} 次</title></circle>`:'').join('');});}
  return `<svg class="an-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="图表">${g}${body}</svg>`;
 }
 function analyticsPanel(){
  const request=analyticsRequest(),live=request.data,palette=['#8e2deb','#17a673','#f58d09','#2f7de1','#e0457b','#5b6478','#0fb5ba','#c2410c'];
  const ranges=`<div class="an-ranges">${[['24h','24 小时'],['7d','7 天'],['30d','30 天']].map(([k,l])=>`<button type="button" data-live="analytics-range" data-range="${k}" class="${analytics.range===k?'active':''}">${l}</button>`).join('')}</div>`;
  if(request.error)return `<div class="an-head"><h3>调用统计</h3>${ranges}</div><div class="personal-model-empty" role="alert"><p>统计读取失败：${esc(request.error)}</p><button type="button" class="live-button quiet" data-live="analytics-retry">重新读取统计</button></div>`;
  const fresh=Boolean(live&&live.range===analytics.range),stale=fresh?null:(analytics.done[request.key]||(analytics.shown?.ns===analyticsNs(request.key)?analytics.shown.data:null));
  if(!fresh&&!stale)return `<div class="an-head"><h3>调用统计</h3>${ranges}</div><p class="personal-model-empty" role="status" aria-busy="true">正在读取统计…</p>`;
  const d=fresh?live:stale;
  const hourly=d.unit==='hour',count=hourly?24:d.range==='7d'?7:30,now=new Date(Date.now()+8*3600000);
  const keys=Array.from({length:count},(_,i)=>{const t=new Date(now.getTime()-(count-1-i)*(hourly?3600000:86400000));const iso=t.toISOString();return hourly?`${iso.slice(0,10)} ${iso.slice(11,13)}:00`:`${iso.slice(0,10)} 00:00`;});
  const labels=keys.map(k=>hourly?k.slice(11,16):k.slice(5,10)),ids=d.models.map(m=>m.model_id),color=id=>palette[ids.indexOf(id)%palette.length];
  const series=field=>ids.map(id=>({name:id,color:color(id),values:keys.map(k=>Number(d.buckets.find(b=>b.bucket===k&&b.model_id===id)?.[field]||0))}));
  const calls=d.models.reduce((n,m)=>n+m.calls,0),tokens=d.models.reduce((n,m)=>n+Number(m.tokens),0),yuan=d.models.reduce((n,m)=>n+Number(m.yuan),0),failed=d.models.reduce((n,m)=>n+m.failed,0);
  const card=(label,value,note)=>`<div class="an-kpi"><span>${label}</span><b>${value}</b><small>${note}</small></div>`;
  const kpis=`<div class="an-kpis">${card('总调用',calls.toLocaleString('zh-CN'),failed?`失败 ${failed} 次`:'全部成功')}${card('总消费',yuan2(yuan),'按官网价扣除')}${card('Token 数',axisLabel(tokens),'输入 + 输出')}${card('平均 RPM',perMinute(calls,d.minutes),'每分钟请求数')}${card('平均 TPM',perMinute(tokens,d.minutes),'每分钟 Token 数')}${card('峰值 RPM',String(d.peak.peak_rpm),`峰值 TPM ${axisLabel(Number(d.peak.peak_tpm))}`)}</div>`;
  const legend=`<div class="trend-legend">${ids.map(id=>`<span><i class="team-dot" style="background:${color(id)}"></i>${esc(id)}</span>`).join('')}</div>`;
  const toggle=(group,items)=>`<div class="an-toggle">${items.map(([k,l])=>`<button type="button" data-live="analytics-view" data-an-group="${group}" data-an-view="${k}" class="${analytics[group]===k?'active':''}">${l}</button>`).join('')}</div>`;
  const empty='<p class="personal-model-empty">这个时间段没有调用。</p>';
  const cost=`<section class="an-card"><div class="an-card-head"><h3>消耗分布 <small>总计 ${yuan2(yuan)}</small></h3>${toggle('cost',[['bar','柱状图'],['area','面积图']])}</div>${calls?svgChart({labels,series:series('yuan'),mode:analytics.cost,unit:'¥'})+legend:empty}</section>`;
  const total=calls||1;let angle=0;const donut=`conic-gradient(${d.models.map(m=>{const from=angle;angle+=m.calls/total*360;return `${color(m.model_id)} ${from}deg ${angle}deg`;}).join(',')||'#eceff5 0deg 360deg'})`;
  const top=Math.max(1,...d.models.map(m=>m.calls));
  const callsBody=!calls?empty:analytics.calls==='share'?`<div class="an-donut-wrap"><div class="an-donut" style="background:${donut}"><span><b>${calls}</b><small>次调用</small></span></div><div class="an-donut-legend">${d.models.map(m=>`<div><i class="team-dot" style="background:${color(m.model_id)}"></i><span>${esc(m.model_id)}</span><b>${(m.calls/total*100).toFixed(1)}%</b><small>${m.calls} 次</small></div>`).join('')}</div></div>`:analytics.calls==='rank'?`<div class="an-rank">${d.models.map((m,i)=>`<div><span class="an-rank-no">${i+1}</span><span class="an-rank-name">${esc(m.model_id)}</span><span class="an-rank-bar"><i style="width:${(m.calls/top*100).toFixed(1)}%;background:${color(m.model_id)}"></i></span><b>${m.calls} 次</b><small>${perMinute(m.calls,d.minutes)} RPM</small></div>`).join('')}</div>`:svgChart({labels,series:series('calls'),mode:'line'})+legend;
  const callsCard=`<section class="an-card"><div class="an-card-head"><h3>模型调用分析 <small>总计 ${calls} 次</small></h3>${toggle('calls',[['trend','调用趋势'],['share','调用次数分布'],['rank','调用次数排行']])}</div>${callsBody}</section>`;
  return `<div class="an-head"><h3>调用统计 <small>${hourly?'按小时':'按天'} · RPM / TPM 为所选时段的平均值</small></h3>${ranges}</div><div class="an-body${fresh?'':' an-stale'}"${fresh?'':' aria-busy="true"'}>${kpis}<div class="an-grid">${cost}${callsCard}</div></div>`;
 }
 function teamUsageContent(team){
  const t=team.totals,palette=['#8e2deb','#17a673','#f58d09','#2f7de1','#e0457b','#5b6478'],modelIds=[...new Set(team.daily.map(d=>d.model_id))],color=id=>palette[modelIds.indexOf(id)%palette.length];
  const days=Array.from({length:14},(_,i)=>new Date(Date.now()+8*3600000-(13-i)*86400000).toISOString().slice(0,10));
  const dayRows=day=>team.daily.filter(d=>d.day===day),dayTotal=day=>dayRows(day).reduce((n,d)=>n+Number(d.yuan),0),max=Math.max(...days.map(dayTotal),0.000001);
  const bars=days.map(day=>`<div class="team-bar" title="${day} · ${employeeYuan(dayTotal(day))}">${dayRows(day).map(d=>`<i style="height:${Math.max(Number(d.yuan)/max*100,Number(d.yuan)>0?2:0)}%;background:${color(d.model_id)}" title="${esc(d.model_id)} · ${employeeYuan(d.yuan)} · ${d.calls} 次"></i>`).join('')}<small>${day.slice(5)}</small></div>`).join('');
  const hasCalls=t.calls_30d>0||team.recent_calls.length>0;
  const memberPage=pagedRows('team-members',team.members.filter(m=>m.status==='active')),recentPage=pagedRows('team-recent',team.recent_calls);
  const memberRows=memberPage.items.map(m=>{const left=Math.max(0,Number(m.granted_yuan)-Number(m.spent_yuan)-Number(m.held_yuan));return `<tr><td><span class="mgr-quota-title"><button type="button" class="member-link" data-live="member-detail" data-user="${esc(m.user_id)}">${esc(m.name)}</button>${rolePill(m.role)}</span><small>${esc(m.email)}</small></td><td class="usage-cell" data-sort="${usageShare(m.spent_yuan,m.granted_yuan).pct}"><span>${employeeYuan(m.spent_yuan)} / ${employeeYuan(m.granted_yuan)}</span>${usageBar(m.spent_yuan,m.granted_yuan)}</td><td>${employeeYuan(left)}</td><td>${m.calls_30d}</td><td>${Number(m.tokens_30d).toLocaleString('zh-CN')}</td><td>${m.last_call_at?new Date(m.last_call_at).toLocaleString('zh-CN'):'尚未使用'}</td><td>${m.active_keys}</td><td>${btn('调整额度','team-quota',`data-user="${esc(m.user_id)}" data-name="${esc(m.name)}"`,'quiet')}</td></tr>`;}).join('');
  const attention=team.members.filter(m=>m.status==='active'&&Number(m.granted_yuan)>0&&(Number(m.granted_yuan)-Number(m.spent_yuan)-Number(m.held_yuan))/Number(m.granted_yuan)<0.1).map(m=>`<li><b>${esc(m.name)}</b> 额度即将用完</li>`).join('');
  const models=team.models.map(m=>`<tr><td><i class="team-dot" style="background:${color(m.model_id)}"></i>${esc(m.model_id)}</td><td>${m.calls}${m.failed?` · 失败 ${m.failed}`:''}</td><td>${(Number(m.input_tokens)+Number(m.output_tokens)).toLocaleString('zh-CN')}</td><td>${employeeYuan(m.yuan)}</td>${loadCell(m)}</tr>`).join('');
  const state={pending:'进行中',awaiting_bill:'结算中',settled:'已结算',failed:'失败 · 未扣'};
  const recent=recentPage.items.map(c=>`<tr><td>${new Date(c.created_at).toLocaleString('zh-CN')}</td><td>${esc(c.name)}<small>${esc(c.key_label)}</small></td><td>${esc(c.client||'未记录')}</td><td>${esc(c.model_id)}</td><td>${c.input_tokens??'—'} / ${c.cached_input_tokens??'—'} / ${c.output_tokens??'—'}</td><td>${c.status==='settled'?employeeYuan(c.charged_yuan):c.status==='failed'?'¥0':'预留 '+employeeYuan(c.hold_yuan)}</td><td>${esc(state[c.status]||c.status)}</td></tr>`).join('');
  const keys=team.keys.length?keyTable(team.keys,{owner:true,action:'team-key-revoke'}):'';
  // 我的用量: the signed-in manager's own calls, tokens, keys and spending (their own company-credit account).
  const mine=!staffCompany()&&employeeCredit?.enabled?employeeCredit:null;
  const views=[['trend','消费趋势'],['members','员工用量'],...(mine?[['mine','我的用量']]:[]),...(models?[['models','模型用量']]:[]),...(keys?[['keys','员工 Key']]:[]),...(recent?[['recent','调用历史']]:[])],view=pageView('team-usage',views);
  const mineView=mine?(()=>{const ks=mine.keys||[],live=ks.filter(k=>!k.revoked_at),tokens=ks.reduce((n,k)=>n+Number(k.tokens||0),0),granted=Number(mine.granted_yuan||0),spent=Number(mine.spent_yuan||0),pct=granted>0?Math.min(100,spent/granted*100):0;
   const byModel=Object.values((mine.daily||[]).reduce((m,d)=>{(m[d.model_id]||={model_id:d.model_id,calls:0,yuan:0});m[d.model_id].calls+=d.calls;m[d.model_id].yuan+=Number(d.yuan);return m;},{})).sort((a,b)=>b.yuan-a.yuan);
   const stat=(label,value,sub)=>`<div class="mine-stat"><small>${label}</small><b>${value}</b><span>${sub}</span></div>`;
   const stats=`<div class="mine-stats">${stat('我的额度已用',`${employeeYuan(spent)} / ${employeeYuan(granted)}`,`<span class="usage-meter low"><i style="width:${pct.toFixed(2)}%"></i></span> 剩余 ${employeeYuan(mine.available_yuan)}`)}${stat('本月消费',employeeYuan(mine.month_yuan),'按官方价结算')}${stat('近 30 天调用',`${Number(mine.calls_30d||0).toLocaleString('zh-CN')} 次`,mine.failed_30d?`失败 ${mine.failed_30d} 次（不扣费）`:'没有失败')}${stat('累计 Token',tokens.toLocaleString('zh-CN'),'所有 Key 的输入 + 输出')}${stat('有效 Key',`${live.length} 把`,`共 ${ks.length} 把，最多 ${mine.key_limit||5} 把`)}</div>`;
   const models=byModel.length?`<div class="personal-table-wrap"><table><thead><tr><th>模型</th><th>调用 <small>近 14 天</small></th><th>消费</th></tr></thead><tbody>${byModel.map(m=>`<tr><td><i class="team-dot" style="background:${color(m.model_id)}"></i>${esc(m.model_id)}</td><td>${m.calls} 次</td><td>${employeeYuan(m.yuan)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="personal-model-empty">近 14 天还没有调用。</p>';
   const calls=(mine.recent_calls||[]).map(c=>`<tr><td>${new Date(c.created_at).toLocaleString('zh-CN')}</td><td>${esc(c.key_label)}</td><td>${esc(c.client||'未记录')}</td><td>${esc(c.model_id)}</td><td>${c.input_tokens??'—'} / ${c.cached_input_tokens??'—'} / ${c.output_tokens??'—'}</td><td>${c.status==='settled'?employeeYuan(c.charged_yuan):c.status==='failed'?'¥0':'预留 '+employeeYuan(c.hold_yuan)}</td><td>${esc(state[c.status]||c.status)}</td></tr>`).join('');
   return `${stats}<h3 class="mine-h">按模型</h3>${models}<h3 class="mine-h">我的 Key</h3>${keyTable(ks,{action:'employee-revoke'})}<h3 class="mine-h">我最近的调用 <small>最近 30 次 · 只含你自己的 Key</small></h3>${calls?`<div class="personal-table-wrap"><table><thead><tr><th>时间</th><th>Key</th><th>来源</th><th>模型</th><th>输入 / 缓存 / 输出</th><th>金额</th><th>状态</th></tr></thead><tbody>${calls}</tbody></table></div>`:'<p class="personal-model-empty">还没有调用。</p>'}`;})():'';
  const modelYuan=team.models.reduce((n,m)=>n+Number(m.yuan),0),shareRow=(dot,label,yuan,total,extra)=>{const pct=total>0?Number(yuan)/total*100:0;return `<div class="trend-row"><span class="trend-name">${dot}${label}</span><span class="usage-meter low"><i style="width:${pct.toFixed(2)}%"></i></span><b>${pct.toFixed(pct<10?1:0)}%</b><span class="trend-amount">${yuan2(yuan)}</span><small>${extra}</small></div>`;};
  const spenders=team.members.filter(m=>m.status==='active'&&(Number(m.spent_yuan)>0||m.calls_30d>0)).sort((a,b)=>Number(b.spent_yuan)-Number(a.spent_yuan)).slice(0,6),spentTotal=spenders.reduce((n,m)=>n+Number(m.spent_yuan),0);
  const summaries=`<div class="trend-cards"><section class="trend-card"><h3>模型消费占比 <small>近 30 天</small></h3>${team.models.map(m=>shareRow(`<i class="team-dot" style="background:${color(m.model_id)}"></i>`,esc(m.model_id),m.yuan,modelYuan,`${m.calls} 次`)).join('')||'<p class="personal-model-empty">暂无数据。</p>'}</section><section class="trend-card"><h3>员工消费排行 <small>累计已用</small></h3>${spenders.map(m=>shareRow('',`<button type="button" class="member-link" data-live="member-detail" data-user="${esc(m.user_id)}">${esc(m.name)}</button>`,m.spent_yuan,spentTotal,`${m.calls_30d} 次`)).join('')||'<p class="personal-model-empty">暂无数据。</p>'}</section></div>`;
  if((pageViews['team-usage']||'trend')==='trend')loadAnalytics();
  const trend=`<div class="an-panel">${analyticsPanel()}</div>${hasCalls?summaries:'<p class="personal-model-empty">还没有员工调用。员工生成 Key 并开始调用后，这里会显示真实消费。</p>'}${attention?`<div class="team-attention"><b>需要关注</b><ul>${attention}</ul></div>`:''}`;
  const memberTable=`<div class="personal-table-wrap"><table><thead><tr><th>员工</th><th>已用 / 额度</th><th>剩余</th><th>调用</th><th>Token</th><th>最近使用</th><th>有效 Key</th><th>操作</th></tr></thead><tbody>${memberRows||'<tr><td colspan="8" class="personal-model-empty">暂无员工。</td></tr>'}</tbody></table></div>${memberPage.pager}`;
  const modelTable=`<div class="personal-table-wrap"><table><thead><tr><th>模型</th><th>调用 <small>30 天</small></th><th>Token</th><th>消费</th><th>RPM / TPM<br><small>24 小时平均</small></th></tr></thead><tbody>${models}</tbody></table></div>`;
  const recentTable=`<div class="personal-table-wrap"><table><thead><tr><th>时间</th><th>员工 / Key</th><th>来源</th><th>模型</th><th>输入 / 缓存 / 输出</th><th>金额</th><th>状态</th></tr></thead><tbody>${recent}</tbody></table></div>${recentPage.pager}`;
  return tabbedPage('team-usage',views,view==='mine'?mineView:view==='members'?memberTable:view==='models'?modelTable:view==='keys'?keys:view==='recent'?recentTable:trend);
 }
 function memberUsageContent(){
  const state={pending:'进行中',awaiting_bill:'结算中',settled:'已结算',failed:'失败 · 未扣'},rows=(employeeCredit.recent_calls||[]).map(x=>`<tr><td>${new Date(x.created_at).toLocaleString('zh-CN')}</td><td>${esc(x.model_id)}<small>${esc(x.key_label)}</small></td><td>${x.input_tokens??'—'} / ${x.cached_input_tokens??'—'} / ${x.output_tokens??'—'}</td><td>${x.status==='settled'?employeeYuan(x.charged_yuan):x.status==='failed'?'¥0':'预留 '+employeeYuan(x.hold_yuan)}</td><td>${esc(state[x.status]||x.status)}</td></tr>`).join('');
  return `<section class="personal-pilot-log"><div class="personal-section-title"><h2>我的调用</h2><span>最近 30 笔</span></div><div class="personal-table-wrap"><table><thead><tr><th>时间</th><th>模型 / Key</th><th>输入 / 缓存 / 输出</th><th>金额</th><th>状态</th></tr></thead><tbody>${rows||'<tr><td colspan="5" class="personal-model-empty">尚无调用记录。</td></tr>'}</tbody></table></div></section>`;
 }
 function organizationV2(data){
  const {organization:o,membership:m,members,permissions:p}=data;
  if(orgShown!==o.id)orgShown=o.id;
  lastOrg=data;panelOrg=data;
  if(['overview','models'].includes(orgTab))loadModelHealth(()=>{if(panelOrg&&lastOrg?.organization?.id===o.id&&['overview','models'].includes(orgTab))organizationV2(lastOrg);});
  const manager=Boolean(p.manager),credit=creditActive(),team=credit&&manager?teamUsage:null;
  const pending=data.joinRequests||[],links=data.joinLinks||[],joinLink=links.find(link=>!link.recipient_email),active=members.filter(person=>person.status==='active').length;
  panelRedraw=null;if(orgTab==='support'){loadPanelData('tickets','/api/support/tickets',()=>organizationV2(lastOrg));loadPanelData('answers','/api/support/answers',()=>organizationV2(lastOrg));}if(orgTab==='settings'){
   const redraw=()=>{if(orgTab==='settings'&&lastOrg?.organization.id===o.id)organizationV2(lastOrg);};
   loadPanelData('sessions','/api/auth/list-sessions',redraw);
   if(phoneLoginAvailable||me.user.phoneOnly)loadPanelData('smsBinding','/api/auth/sms/binding',redraw);
  }
  if(![...'overview models keys compare usage support settings'.split(' '),...(manager?['people']:[])].includes(orgTab))orgTab='overview';
  const usageOf=person=>{const row=team?.members.find(x=>x.user_id===person.user_id);return row?`<span class="usage-cell"><span>${employeeYuan(row.spent_yuan)} / ${employeeYuan(row.granted_yuan)}</span>${usageBar(row.spent_yuan,row.granted_yuan)}</span>`:'—';};
  const memberRow=(person,index)=>{const self=person.user_id===me.user.id,on=person.status==='active';return `<tr><td><button type="button" class="member-link" data-live="member-detail" data-user="${esc(person.user_id)}">${esc(person.name)}</button>${self?' <span class="live-pill muted">当前账号</span>':''}<small>${esc(person.email)}</small></td><td>${customerRoles[person.role]||'企业成员'}</td><td>${esc(person.department)||'未分组'}</td><td><span class="live-pill ${on?'':'muted'}">${on?'已启用':'已停用'}</span></td><td class="org-usage-cell" data-sort="${(r=>r?usageShare(r.spent_yuan,r.granted_yuan).pct:'')(team?.members.find(x=>x.user_id===person.user_id))}">${usageOf(person)}</td><td class="org-actions">${credit&&on?btn('调整额度','team-quota',`data-user="${esc(person.user_id)}" data-name="${esc(person.name)}"`,'quiet'):''}${btn('管理','edit-member',`data-index="${index}"`,'quiet')}${self?'':btn(on?'停用':'启用','member-toggle',`data-index="${index}"`,'quiet')}</td></tr>`;};
  const pendingRow=i=>`<tr><td><b>${esc(i.display_name)}</b><small>${esc(i.email)}</small></td><td>申请加入</td><td>${esc(i.department)||'未分组'}</td><td><span class="live-pill muted">待审批</span></td><td class="org-usage-cell">—</td><td class="org-actions">${btn('批准','approve-request',`data-id="${i.id}"`,'primary')} ${btn('拒绝','reject-request',`data-id="${i.id}"`,'quiet')}</td></tr>`;
  const grantNote=credit?'批准后加入公司，API 额度由老板分配':'批准后加入企业空间';
  const poolBand=team?`<section class="org-card"><div class="org-card-head"><div><h3>公司额度池 · ${employeeYuan(team.company_pool?.available_yuan||0)}</h3><p>移除员工或调低额度时，未使用的部分回到公司池；结算中的额度会在结算后释放。${staffCompany()?'':''}</p></div>${btn('增加公司预算','company-pool-add','','quiet')}</div></section>`:'';
  // One list for the company's people: membership, API allowance and back-office access (the staff role) together.
  const staffRow=email=>staffList.findIndex(s=>String(s.email).toLowerCase()===String(email).toLowerCase());
  const accessCell=(person,on,self)=>{
   const index=staffRow(person.email),row=staffList[index];
   const text=row?(row.status==='suspended'?'已停用':row.role==='pending'?'待授权':'已开通'):{active:'已开通',pending:'待授权',suspended:'已停用',unconfigured:'待身份中心登录'}[person.workspace_status]||'待身份中心登录';
   const shown=on?text:'已停用';
   return `<span class="org-state ${shown==='已开通'?'ok':shown==='已停用'?'off':'wait'}">${shown}</span>`;
  };
  const ownerRows=members.map((person,index)=>{
   const self=person.user_id===me.user.id,on=person.status==='active';
   return `<tr><td><strong>${esc(person.name)}</strong><small>${esc(person.email)}</small></td>
    <td>${self?'老板':'普通员工'}</td><td>${accessCell(person,on,self)}</td><td>${usageOf(person)}</td>
    <td class="org-actions">${credit&&on?btn('调整额度','team-quota',`data-user="${esc(person.user_id)}" data-name="${esc(person.name)}"`,'quiet'):''}
    ${self?'':btn('设置','edit-member',`data-index="${index}"`,'quiet')+' '+btn('移除员工','remove-member',`data-id="${esc(person.id)}"`,'quiet')}</td></tr>`;
  }).join('');
  // People who signed in to the back office but never joined the company still need a decision.
  const memberEmails=new Set(members.map(person=>String(person.email).toLowerCase()));
  const staffOnlyRows=staffList.map((row,index)=>({row,index})).filter(({row})=>!memberEmails.has(String(row.email).toLowerCase())&&row.role!=='platform_admin').map(({row,index})=>`<tr><td><strong>${esc(row.name)}</strong><small>${esc(row.email)}</small></td><td>仅后台账号</td><td><span class="org-state ${row.status==='suspended'?'off':row.role==='pending'?'wait':'ok'}">${row.status==='suspended'?'已停用':row.role==='pending'?'待授权':'已开通'}</span></td><td>—</td><td class="org-actions">${btn('设置','edit-staff',`data-index="${index}"`,'quiet')}</td></tr>`).join('');
  const ownerLinks=links.map(link=>`<li><span class="org-invite-kind">${link.recipient_email?esc(link.recipient_email):'通用链接'}</span><span class="org-invite-url">${esc(link.url)}</span><small>${new Date(link.expires_at).toLocaleDateString('zh-CN')} 到期</small>${btn('复制','copy-join-link',`data-url="${esc(link.url)}"`,'quiet')}${btn('撤销','revoke-join-link',`data-id="${esc(link.id)}"`,'quiet')}</li>`).join('');
  const poolYuan=employeeYuan(team?.company_pool?.available_yuan||0);
  const ownerPeople=`<div class="org-people-page">
   <header class="org-people-head"><div><h2>员工管理</h2><p class="live-small">员工 ${active} 人 · 待审批 ${pending.length} · 公司额度池 ${poolYuan}</p></div><div>${btn('查看审计','staff-audit','','quiet')} ${team?btn('增加公司预算','company-pool-add','','quiet'):''}</div></header>
   <section class="org-card org-invite">
    <div class="org-invite-make">${btn(ico('link')+' 生成邀请链接','create-join-link','','primary')}<span>生成后自动复制，贴到微信即可</span><form class="live-form org-invite-form" id="live-addressed-invite"><input name="email" type="email" autocomplete="off" maxlength="254" placeholder="输入员工邮箱，系统自动发邀请邮件：name@company.com" aria-label="员工邮箱" required><button class="live-button quiet" type="submit">发送邀请邮件</button></form></div>
    <span class="live-small" data-invite-feedback role="status"></span>
    ${links.length?`<ul class="org-invites">${ownerLinks}</ul>`:''}
    <p class="org-flow">员工打开链接，注册并验证邮箱，提交申请 <i>→</i> 你批准 <i>→</i> 他在「商务管理」用公司账号登录一次，销售权限自动开通</p>
   </section>
   ${pending.length?`<section class="org-card org-people-card"><div class="org-card-head"><h3>待审批 <span class="live-pill muted">${pending.length}</span></h3>${btn('刷新','refresh-join-requests','','quiet')}</div><div class="live-table-wrap org-table-wrap"><table data-nosort><thead><tr><th>申请人</th><th>部门</th><th>操作</th></tr></thead><tbody>${pending.map(i=>`<tr><td><b>${esc(i.display_name)}</b><small>${esc(i.email)}</small></td><td>${esc(i.department)||'未分组'}</td><td class="org-actions">${btn('批准','approve-request',`data-id="${i.id}"`,'primary')} ${btn('拒绝','reject-request',`data-id="${i.id}"`,'quiet')}</td></tr>`).join('')}</tbody></table></div></section>`:''}
   <section class="org-card org-people-card"><div class="org-card-head"><h3>员工名单</h3><span class="live-small">商务管理的开通与停用在每位员工的「设置」里 · 待身份中心登录 = 还没用公司账号登录过</span></div>
   <div class="live-table-wrap org-table-wrap"><table data-nosort><thead><tr><th>姓名与邮箱</th><th>身份</th><th>工作台权限</th><th>已用 / 额度</th><th>操作</th></tr></thead><tbody>${ownerRows+staffOnlyRows}</tbody></table></div></section>
  </div>`;
  const people=staffCompany()?ownerPeople:poolBand+`<section class="org-card org-people-card"><div class="org-card-head"><div><h3>员工</h3><p>把邀请链接发给同事；他们验证邮箱并提交申请后，由管理者批准。</p></div><div>${!joinLink?btn(ico('plus')+' 生成邀请链接','create-join-link','','primary'):''} ${btn('刷新申请','refresh-join-requests','','quiet')}</div></div>${joinLink?`<div class="org-join-link"><label>当前邀请链接 · ${new Date(joinLink.expires_at).toLocaleDateString('zh-CN')} 到期<input type="text" readonly value="${esc(joinLink.url)}" aria-label="企业邀请链接"></label>${btn('复制链接','copy-join-link',`data-url="${esc(joinLink.url)}"`,'quiet')}${btn('撤销链接','revoke-join-link',`data-id="${joinLink.id}"`,'quiet')}</div>`:`<p class="live-small">尚未生成邀请链接。${grantNote}。</p>`}<div class="live-table-wrap org-table-wrap"><table><thead><tr><th>姓名与邮箱</th><th>身份</th><th>部门</th><th>账户状态</th><th>已用 / 额度</th><th>操作</th></tr></thead><tbody>${members.map(memberRow).join('')+pending.map(pendingRow).join('')}</tbody></table></div><div class="org-table-foot"><span>已启用 ${active} · 待审批 ${pending.length}</span><span>${grantNote}</span></div></section>`;
  const stat=(cls,icon,label,value)=>`<div class="${cls}">${ico(icon)}<span>${label}</span><strong>${value}</strong></div>`;
  const stats=team?stat('pc-stat-balance','server','员工额度余额',employeeYuan(team.totals.available_yuan))+stat('pc-stat-spent','receipt-text','本月消费',employeeYuan(team.totals.month_yuan))+stat('pc-stat-calls','chart-no-axes-combined','30 天调用',team.totals.calls_30d.toLocaleString('zh-CN'))+stat('pc-stat-budget','users-round','活跃员工',`${team.totals.active_members} / ${team.totals.members}`):credit?stat('pc-stat-balance','server','我的额度',employeeYuan(employeeCredit.available_yuan))+stat('pc-stat-spent','receipt-text','已结算',employeeYuan(employeeCredit.spent_yuan))+stat('pc-stat-calls','chart-no-axes-combined','结算中',employeeYuan(employeeCredit.held_yuan))+stat('pc-stat-budget','clock','发放',employeeYuan(employeeCredit.granted_yuan)):(manager?stat('pc-stat-balance','users-round','团队成员',String(active))+stat('pc-stat-spent','receipt-text','待审批',String(pending.length))+stat('pc-stat-calls','chart-no-axes-combined','模型调用','—')+stat('pc-stat-budget','clock','公司额度','未开通'):stat('pc-stat-balance','server','我的额度','未开通')+stat('pc-stat-spent','receipt-text','已结算','—')+stat('pc-stat-calls','chart-no-axes-combined','结算中','—')+stat('pc-stat-budget','clock','发放','—'));
  if(['overview','models','keys'].includes(orgTab))personalTab=orgTab;
  const content=(orgTab==='usage'&&!staffCompany()&&(team||credit)?purchaseEntry('usage'):'')+(orgTab==='compare'?comparePanel():orgTab==='people'?people:orgTab==='settings'?settingsContent(o):orgTab==='support'?supportContent():orgTab==='usage'?(team?teamUsageContent(team):credit?memberUsageContent():manager&&paidCredit?paidUsagePanel():'<section class="personal-state-panel"><h2>用量</h2><p>这个企业尚未开通公司额度，暂无用量数据。</p></section>'):personalDashboardContent());
  mount(panelPage(o,orgTab,`${['overview','compare','support','settings'].includes(orgTab)||staffCompany()&&orgTab==='people'?'':`<div class="personal-console-stats">${stats}</div>`}<div data-personal-content>${content}</div>`));
 }
