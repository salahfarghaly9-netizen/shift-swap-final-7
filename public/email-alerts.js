/* Email alerts page: per-user email toggle for everyone, SMTP settings for the manager. */
(()=>{
const page=document.createElement('div');page.className='pg';page.id='pg-email';page.innerHTML=`
 <div class="ph"><h2>Email alerts</h2><p>Swap offers, matches and schedule changes can also arrive by email - including to a work Outlook inbox.</p></div>
 <section class="card preview-card" style="max-width:640px">
  <h3>My email notifications</h3>
  <p>Sent to your sign-in email address. In-app notifications and device notifications keep working either way.</p>
  <label style="display:flex;align-items:center;gap:10px;margin:10px 0"><input type="checkbox" id="email-notif-toggle" style="width:18px;height:18px"> Email me swap and schedule notifications</label>
  <button class="btn bp" onclick="saveEmailPref()">Save</button> <span id="email-pref-status" role="status"></span>
 </section>
 <section class="card preview-card" id="email-admin" style="max-width:640px;display:none">
  <h3>Email sending setup (manager)</h3>
  <p>The system sends email through an SMTP account you provide. Gmail works with an <b>app password</b> (Google account → Security → 2-Step Verification → App passwords). Employees' Outlook work inboxes receive these emails automatically - no Outlook connection needed.</p>
  <div class="fg"><label class="fl">Enable email sending</label><label style="display:flex;align-items:center;gap:10px"><input type="checkbox" id="smtp-enabled" style="width:18px;height:18px"> Send notifications by email</label></div>
  <div class="fg"><label class="fl">SMTP host</label><input class="fin" id="smtp-host" placeholder="smtp.gmail.com"></div>
  <div class="fg"><label class="fl">Port</label><input class="fin" id="smtp-port" type="number" value="465" placeholder="465 (SSL) or 587 (STARTTLS)"></div>
  <div class="fg"><label class="fl">Username (email address)</label><input class="fin" id="smtp-user" placeholder="you@gmail.com"></div>
  <div class="fg"><label class="fl">Password / app password ★</label><input class="fin" id="smtp-pass" type="password" placeholder="Leave empty to keep the saved password" autocomplete="new-password"></div>
  <div class="fg"><label class="fl">Sender address (optional)</label><input class="fin" id="smtp-from" placeholder="Defaults to the username"></div>
  <button class="btn bp" onclick="saveSmtp()">Save email setup</button>
  <button class="btn" onclick="testSmtp()">Send test email to me</button>
  <p id="smtp-status" role="status"></p>
  <small>The password is stored encrypted and is never shown again. WhatsApp messages are not supported - WhatsApp charges businesses per message and requires Meta approval.</small>
 </section>`;
document.getElementById('pg-team').parentElement.appendChild(page);

const button=document.createElement('button');button.className='ni';button.innerHTML='<span class="nic">✉</span> Email alerts';
button.onclick=()=>{document.getElementById('sb').classList.remove('open');document.querySelectorAll('.ni').forEach(x=>x.classList.remove('on'));button.classList.add('on');document.querySelectorAll('.pg').forEach(x=>x.classList.remove('on'));page.classList.add('on');document.getElementById('pgt').textContent='Email alerts';loadEmailPage();};
function attach(){for(const id of ['ne','nm']){const nav=document.getElementById(id);if(!nav)continue;const host=(id==='ne'&&nav.querySelector('.wf-more'))||nav;const found=[...nav.querySelectorAll('.email-alerts-btn')];if(found.some(b=>b.parentElement===host)){found.filter(b=>b.parentElement!==host).forEach(b=>b.remove());continue;}const b=found[0]||button.cloneNode(true);b.classList.add('email-alerts-btn');b.onclick=button.onclick;host.appendChild(b);found.slice(1).forEach(x=>x.remove());}}
attach();
/* workflow.js and team-roster.js load asynchronously and rearrange the sidebar;
   re-attach whenever the nav changes, regardless of load order. */
for(const id of ['ne','nm']){const nav=document.getElementById(id);if(nav)new MutationObserver(()=>attach()).observe(nav,{childList:true,subtree:true});}

window.loadEmailPage=async()=>{
 if(typeof REAL==='undefined'||!REAL){document.getElementById('email-notif-toggle').disabled=true;document.getElementById('email-pref-status').textContent='Sign in to manage email alerts.';return;}
 try{const d=await api('/notifications/settings');document.getElementById('email-notif-toggle').checked=!!d.emailNotifications;}catch(e){}
 const admin=document.getElementById('email-admin');
 if(ME.role==='manager'){admin.style.display='block';
  try{const d=await api('/notifications/email-settings');const s=d.settings||{};document.getElementById('smtp-enabled').checked=!!s.enabled;document.getElementById('smtp-host').value=s.host||'smtp.gmail.com';document.getElementById('smtp-port').value=s.port||465;document.getElementById('smtp-user').value=s.user||'nc.shiftswap@gmail.com';document.getElementById('smtp-from').value=s.from||'nc.shiftswap@gmail.com';document.getElementById('smtp-pass').value='';document.getElementById('smtp-status').textContent=s.hasPassword?'A password is saved.':'No password saved yet.';}catch(e){document.getElementById('smtp-status').textContent=e.message;}
 }else admin.style.display='none';
};
window.saveEmailPref=async()=>{try{await api('/notifications/settings',{method:'PUT',body:JSON.stringify({emailNotifications:document.getElementById('email-notif-toggle').checked})});document.getElementById('email-pref-status').textContent='Saved.';toast('success','Email preference saved');}catch(e){toast('error',e.message);}};
window.saveSmtp=async()=>{try{const body={enabled:document.getElementById('smtp-enabled').checked,host:document.getElementById('smtp-host').value.trim(),port:+document.getElementById('smtp-port').value||465,user:document.getElementById('smtp-user').value.trim(),from:document.getElementById('smtp-from').value.trim()};const pw=document.getElementById('smtp-pass').value;if(pw)body.password=pw;await api('/notifications/email-settings',{method:'PUT',body:JSON.stringify(body)});document.getElementById('smtp-pass').value='';toast('success','Email setup saved');loadEmailPage();}catch(e){toast('error',e.message);}};
window.testSmtp=async()=>{const st=document.getElementById('smtp-status');st.textContent='Sending test email...';try{const d=await api('/notifications/email-settings/test',{method:'POST'});st.textContent=d.message||(d.success?'Test email sent.':'Email is disabled or incomplete.');}catch(e){st.textContent=e.message;}};
})();


/* Systo extras: who is on shift now, week and data export, per-person summary,
   the first-run tour and the add-to-home-screen prompt. Loaded from here so the
   page shell itself does not have to change. */
(function () {
  if (document.getElementById('systo-extras')) return;
  var s = document.createElement('script');
  s.id = 'systo-extras'; s.src = '/extras.js?v=1'; s.defer = true;
  document.body.appendChild(s);
})();
