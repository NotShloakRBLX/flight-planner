const API='https://us-central1-msfs-flight-tracker.cloudfunctions.net/flightPushNotifications';
export function pushSupport(win=window) {
  const ios=/iPad|iPhone|iPod/.test(win.navigator.userAgent) || (win.navigator.platform==='MacIntel' && win.navigator.maxTouchPoints>1);
  const installed=win.matchMedia('(display-mode: standalone)').matches || win.navigator.standalone===true;
  if(ios && !installed) return 'install';
  return win.isSecureContext && 'serviceWorker' in win.navigator && 'PushManager' in win && 'Notification' in win ? 'supported' : 'unsupported';
}
export function publicKeyBytes(value) {
  const binary=atob(value.replace(/-/g,'+').replace(/_/g,'/'));
  return Uint8Array.from(binary,char=>char.charCodeAt(0));
}
export async function deviceId(subscription) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(subscription.endpoint));
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export function setupPushNotifications({getUser}) {
  const dialog=document.getElementById('pushDialog'),open=document.getElementById('pushSettingsButton');
  const status=document.getElementById('pushStatus'),message=document.getElementById('pushMessage');
  const enable=document.getElementById('pushEnable'),test=document.getElementById('pushTest'),disable=document.getElementById('pushDisable');
  let registration,subscription,key,registered=false,busy=false,previousOverflow='';
  async function call(data) {
    const user=await getUser();
    const token=await user.getIdToken();
    const response=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},
      body:JSON.stringify({data}),signal:AbortSignal.timeout(25000)});
    const json=await response.json();
    if(!response.ok || json.error) throw new Error(json.error?.message || 'Notification settings could not be updated. Please try again.');
    return json.result;
  }
  function controls() {
    const supported=pushSupport()==='supported';
    enable.hidden=!supported || registered;test.hidden=!registered;disable.hidden=!subscription;
    enable.disabled=busy || !key || Notification.permission==='denied';
    test.disabled=busy;disable.disabled=busy;
    dialog.setAttribute('aria-busy',String(busy));
    for(const button of [enable,test,disable])button.classList.toggle('loading',busy && button===document.activeElement);
    if(supported)status.textContent=registered ? 'Enabled on this device' : Notification.permission==='denied' ? 'Blocked in device settings' : 'Not enabled on this device';
  }
  async function refresh() {
    const support=pushSupport();
    if(support!=='supported') {
      status.textContent=support==='install' ? 'Add to Home Screen' : 'Notifications unavailable';
      message.textContent=support==='install' ? 'In Safari, open Share and choose Add to Home Screen. Turn on Open as Web App if shown, then open the new Home Screen icon.' : 'This browser does not support Web Push. Try a supported browser on HTTPS.';
      enable.hidden=true;test.hidden=true;disable.hidden=true;return;
    }
    busy=true;message.textContent='Checking this device...';controls();
    try {
      registration=await navigator.serviceWorker.register(new URL('./sw.js',import.meta.url),{scope:new URL('./',import.meta.url).pathname,updateViaCache:'none'});
      let workerTimer;
      try {
        await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>{
          workerTimer=window.setTimeout(()=>reject(new Error('Service worker did not activate.')),15000);
        })]);
      } finally {window.clearTimeout(workerTimer);}
      subscription=await registration.pushManager.getSubscription();
      const settings=await call({action:'settings',...(subscription ? {id:await deviceId(subscription)} : {})});
      key=settings.publicKey;registered=!!subscription && settings.registered && Notification.permission==='granted';
      message.textContent=Notification.permission==='denied' ? 'Allow notifications for MSFS Flights in your device notification settings, then reopen this panel.'
        : registered ? 'Flight reminders and status updates are enabled for this device. Send a test to check delivery.' : 'Enable notifications for flight reminders and status updates on this device.';
    } catch {message.textContent='Could not load notification settings. Close this panel and try again. Check that the push files have been uploaded.';}
    finally {busy=false;controls();}
  }
  open.addEventListener('click',()=>{previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden';dialog.showModal();refresh();});
  function close() {
    if(busy)return;
    dialog.classList.add('closing');
    window.setTimeout(()=>{dialog.close();dialog.classList.remove('closing');document.body.style.overflow=previousOverflow;open.focus();},180);
  }
  document.getElementById('pushClose').addEventListener('click',close);
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  dialog.addEventListener('click',event=>{if(event.target===dialog){const box=dialog.getBoundingClientRect();if(event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom)close();}});
  enable.addEventListener('click',async()=>{
    if(busy || !key)return;
    // iOS requires this request directly in the tap handler, before any await.
    const permission=Notification.requestPermission();
    busy=true;message.textContent='Enabling notifications...';controls();
    try {
      if(await permission!=='granted') {message.textContent='Notifications were not allowed. You can change this in device settings.';return;}
      subscription=await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKeyBytes(key)});
      await call({action:'enable',subscription:subscription.toJSON()});
      registered=true;message.textContent='Ready. Send a test notification to this device.';
    } catch(error) {registered=false;message.textContent=error.message || 'Notifications could not be enabled. Please try again.';}
    finally {busy=false;controls();}
  });
  test.addEventListener('click',async()=>{
    if(busy || !registered)return;
    busy=true;message.textContent='Sending test notification...';controls();
    try {await call({action:'test',id:await deviceId(subscription)});message.textContent='Test sent. Check Notification Center. Focus settings may silence or delay it.';}
    catch(error){message.textContent=error.message;}
    finally{busy=false;controls();}
  });
  disable.addEventListener('click',async()=>{
    if(busy || !subscription)return;
    busy=true;message.textContent='Disabling notifications...';controls();
    try {
      await call({action:'disable',id:await deviceId(subscription)});registered=false;
      if(!await subscription.unsubscribe())throw new Error('The server subscription was removed. Reopen this panel to finish disabling this device.');
      subscription=null;message.textContent='Notifications are disabled on this device.';
    } catch(error){message.textContent=error.message;}
    finally{busy=false;controls();}
  });
}
