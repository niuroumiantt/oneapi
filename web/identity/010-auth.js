 let phoneLoginAvailable=false,phoneRegistrationAvailable=false,phonePasswordAvailable=false,authMethodsRequest;
// SMS codes and forgot-password links can only be re-sent once per minute.
const smsRetryByPhone=new Map();
const smsPhoneKey=value=>String(value||'').replace(/[\s-]/g,'').replace(/^\+?86/,'');
let smsCountdownTimer=null;
function refreshSmsCountdown(){
 let active=false;
 for(const form of document.querySelectorAll('form[data-sms-sent-phone]')){
  const button=form.querySelector('[data-live="sms-send"]');if(!button)continue;
  const until=Math.max(Number(form.dataset.smsRetryAt)||0,smsRetryByPhone.get(smsPhoneKey(form.dataset.smsSentPhone))||0);
  const left=Math.max(0,Math.ceil((until-Date.now())/1000));
  if(left){button.disabled=true;button.textContent=`${left} 秒后重发`;active=true;}
  else{button.disabled=false;button.textContent='重新发送';}
 }
 clearTimeout(smsCountdownTimer);smsCountdownTimer=null;
 if(active)smsCountdownTimer=setTimeout(refreshSmsCountdown,1000);
}
let resetLinkCooldownUntil=0,resetLinkTimer=null;
function refreshResetLinkCooldown(){
 const button=host?.querySelector('#live-auth-form button[type=submit]');
 const left=Math.max(0,Math.ceil((resetLinkCooldownUntil-Date.now())/1000));
 clearTimeout(resetLinkTimer);resetLinkTimer=null;
 if(!button||authMode!=='recover'||!left){if(button&&authMode==='recover'){button.disabled=false;button.textContent='发送重设链接';}return;}
 button.disabled=true;button.textContent=`请 ${left} 秒后重试`;
 resetLinkTimer=setTimeout(refreshResetLinkCooldown,1000);
}
 function loadAuthMethods(){
  return authMethodsRequest??=api('/api/public/auth-methods').then(result=>{
   phoneLoginAvailable=Boolean(result.methods.phoneCode);
   phoneRegistrationAvailable=Boolean(result.methods.phoneRegistration);
   phonePasswordAvailable=Boolean(result.methods.phonePassword);
  }).catch(()=>{authMethodsRequest=undefined;});
 }
 function registrationActions(){
  return `<div class="live-auth-help">${btn('直接登录','auth-mode','type="button" data-mode="login"','quiet')}${btn('找回密码','auth-mode','type="button" data-mode="recover"','quiet')}${btn('换个邮箱注册','registration-email','type="button"','quiet')}</div>`;
 }
 function verificationHelp(registration){
  const message=registration?'你的资料已提交，请到邮箱里继续验证。已有账号？请登录或找回密码。':'只有尚未验证的账号会收到验证链接。请检查收件箱和垃圾邮件。';
  return note(message)+registrationActions();
 }


 const hero=(kicker,title,description)=>`<section class="live-hero"><div><span>${kicker}</span><h1>${title}</h1><p>${description}</p></div><img src="pinapi-mark.svg" alt="" aria-hidden="true"></section>`;
 function modelUsagePanel(scope,items=[]){
  const rows=items.map(item=>`<tr><td><b>${esc(item.model_name)}</b></td><td>${Number(item.calls||0).toLocaleString('zh-CN')}</td><td>${Number(item.input_tokens||0).toLocaleString('zh-CN')} / ${Number(item.output_tokens||0).toLocaleString('zh-CN')}</td><td>${esc(item.cost_display||'—')}</td></tr>`).join('');
  return `<section class="usage-panel" aria-label="${scope==='organization'?'企业':'个人'}模型使用情况"><div class="usage-panel-head"><div><span class="live-eyebrow">MODEL USAGE / 本月</span><h2>每个模型，用了多少</h2></div><a href="#market">查看模型与价格 ${ico('arrow-right')}</a></div>${rows?`<div class="live-table-wrap"><table><thead><tr><th>模型</th><th>调用次数</th><th>输入 / 输出 Token</th><th>费用</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="usage-empty"><b>尚无真实模型调用</b><span>真实调用开放后，这里按模型显示次数、输入与输出 Token、费用和预算进度。</span></div>'}</section>`;
 }
 const passwordRules='8–128 位，包含大写字母、小写字母和符号，空格不算符号。';
 function passwordField(name,label,fresh=false){return `<label>${label}<span class="password-control"><input name="${name}" type="password" autocomplete="${fresh?'new-password':'current-password'}" required ${fresh?'minlength="8" data-password-new aria-describedby="password-rules-'+name+'"':''} maxlength="128"><button type="button" data-password-toggle aria-label="显示${label}" aria-pressed="false">显示</button></span>${fresh?`<small id="password-rules-${name}">${passwordRules}</small><span class="password-checks" data-password-checks aria-live="polite"></span>`:''}</label>`;}
 function passwordValid(value){return value.length>=8&&value.length<=128&&/[A-Z]/.test(value)&&/[a-z]/.test(value)&&/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(value);}
 document.addEventListener('click',e=>{const b=e.target.closest('[data-password-toggle]');if(!b)return;const input=b.parentElement.querySelector('input'),show=input.type==='password';input.type=show?'text':'password';b.textContent=show?'隐藏':'显示';b.setAttribute('aria-pressed',String(show));b.setAttribute('aria-label',show?'隐藏密码':'显示密码');});
 document.addEventListener('input',e=>{if(e.target.matches('input[name="phone"]'))refreshSmsCountdown();});
 document.addEventListener('input',e=>{if(e.target.id!=='alipay-yuan')return;if(host?.querySelector('.personal-billing'))billingAmountDraft=e.target.value;const value=e.target.value.trim(),fen=/^\d+(?:\.\d{1,2})?$/.test(value)?Math.round(Number(value)*100):NaN;host?.querySelectorAll('[data-live="alipay-amount"]').forEach(b=>{const selected=Number(b.dataset.fen)===fen;b.classList.toggle('active',selected);b.setAttribute('aria-pressed',String(selected));});const message=host?.querySelector('#live-form-message');if(message)message.innerHTML='';refreshRechargeEstimate();});
 document.addEventListener('input',e=>{const input=e.target;if(!input.matches('[data-password-new]'))return;input.setCustomValidity(input.value&&!passwordValid(input.value)?passwordRules:'');const checks=input.closest('label').querySelector('[data-password-checks]');if(checks)checks.textContent=input.value?(passwordValid(input.value)?'已满足密码要求':'尚未满足全部要求'):'';});
 const phoneField=()=>'<label>中国大陆手机号<input name="phone" type="tel" autocomplete="tel" placeholder="11 位手机号，+86 可省略" maxlength="32" required></label>';
 function smsFields(binding=false){
  return `${binding?passwordField('password','当前密码'):''}${phoneField()}
   <div class="live-sms-code-row">
    <label>短信验证码<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
    ${btn('发送验证码','sms-send','type="button"','quiet')}
   </div>`;
 }
 function authForm(){
  const phoneSignup=phoneRegistrationAvailable&&['register','phone-register'].includes(authMode);
  const emailSignup=authMode==='email-register'||(authMode==='register'&&!phoneSignup);
  const registration=phoneSignup||emailSignup;
  const recovery=authMode==='recover';
  const phonePassword=authMode==='phone-password'&&phonePasswordAvailable;
  const smsLogin=authMode==='sms'&&phoneLoginAvailable;
  const phoneLogin=phonePassword||smsLogin;
  const modeButton=(label,mode,selected)=>btn(label,'auth-mode',`type="button" data-mode="${mode}" aria-pressed="${selected}"`,selected?'selected':'');
  const textButton=(label,mode)=>btn(label,'auth-mode',`type="button" data-mode="${mode}"`,'quiet');
  const showTabs=!recovery&&(registration?phoneRegistrationAvailable:phoneLoginAvailable);
  const tabs=showTabs?`<div class="live-tabs" role="group" aria-label="${registration?'注册方式':'登录方式'}">
   ${modeButton('手机号',registration?'phone-register':phonePassword?'phone-password':'sms',phoneSignup||phoneLogin)}
   ${modeButton('邮箱',registration?'email-register':'login',emailSignup||!phoneLogin&&!registration)}</div>`:'';

  const form=phoneSignup||phoneLogin?`<form class="live-form" id="live-${phoneSignup?'sms-register':phonePassword?'phone-password-login':'sms-login'}"
    ${phonePassword?'':`data-sms-purpose="${phoneSignup?'register':'login'}"`}>
    ${phonePassword?phoneField()+passwordField('password','密码'):smsFields()}
    <div id="live-form-message" role="status"></div>
    <button class="live-button primary" type="submit">${phoneSignup?'注册并登录':'登录'}</button>
   </form>`:`<form class="live-form" id="live-auth-form">
    ${emailSignup?'<label>姓名或昵称<input name="name" autocomplete="name" required maxlength="80"></label>':''}
    <label>邮箱<input name="email" type="email" autocomplete="email" required maxlength="254" placeholder="you@example.com"></label>
    ${recovery?'':passwordField('password','密码',emailSignup)}
    ${emailSignup?'<p class="live-small">提交后，请到邮箱里继续验证。这个邮箱如果以前注册过，不会再收到验证邮件，请改用「已有账号登录」。</p>':''}
    <div id="live-form-message" role="status"></div>
    <button class="live-button primary" type="submit">${recovery?'发送重设链接':emailSignup?'注册并验证邮箱':'登录'}</button>
   </form>`;

  const help=phoneLogin&&phonePasswordAvailable
   ?textButton(phonePassword?'用短信验证码登录':'用密码登录',phonePassword?'sms':'phone-password')
   :!registration&&!recovery&&!phoneLogin
    ?textButton('忘记密码','recover')+btn('重发验证邮件','resend','type="button"','quiet')
    :'';
  const switchMode=recovery?textButton('返回登录','login')
   :registration?`已有账号？${textButton('去登录',phoneSignup&&phoneLoginAvailable?'sms':'login')}`
    :`新用户？${textButton('去注册','register')}`;
  mount(`<div class="live-auth-layout"><section class="live-auth-story"><h1>让灵感，<br>有个落脚的地方。</h1><p>选一个喜欢的模型，<br>把“如果可以”变成“已经做到”。</p><img src="pinapi-mark.svg" alt="" aria-hidden="true"><small>semifly.cn, It's your API.</small></section><section class="live-auth-card">
   <h2>${recovery?'找回密码':registration?'创建账号':'登录'}</h2>
   ${recovery?'<p>重设链接会发送到你的注册邮箱。</p>':''}
   ${tabs}${form}
   ${help?`<div class="live-auth-help">${help}</div>`:''}
   <div class="live-auth-switch">${switchMode}</div>
   </section></div>`);
  refreshResetLinkCooldown();
 }
