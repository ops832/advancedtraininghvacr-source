(function(){
  window.athv = window.athv || {};
  window.athv.track = function(name, params){ try { if (window.gtag) window.gtag('event', name, params || {}); else console.log('[analytics]', name, params); } catch(e) {} };
  fetch('/api/analytics/config',{credentials:'same-origin'}).then(function(r){return r.ok?r.json():{};}).then(function(cfg){
    var id = cfg && cfg.gaId; if (!id) return;
    var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(id);document.head.appendChild(s);
    window.dataLayer=window.dataLayer||[];function gtag(){window.dataLayer.push(arguments);}window.gtag=gtag;
    gtag('js', new Date()); gtag('config', id, { send_page_view: true });
  }).catch(function(){});
})();
