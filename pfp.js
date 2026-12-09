/* StockPilot profile photos. Any element with data-pfp="<user id>" gets that person's photo.
   Photos are cropped square and shrunk to 192px in the browser before saving. */
(function(){
  if (window.SPPfp) return;
  var URL_ = 'https://xkfxofcmrmpazfjviatq.supabase.co';
  var KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhrZnhvZmNtcm1wYXpmanZpYXRxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgzNzE5MDcsImV4cCI6MjA5Mzk0NzkwN30.DiO5Xo-gh-t_gq_IuSiqXlwX6_LIw3YvZgugknz1o_Q';
  var cache = {}, pending = {}, timer = null;
  var css = document.createElement('style');
  css.textContent = '.has-pfp{background-size:cover!important;background-position:center!important;background-repeat:no-repeat!important;color:transparent!important;text-shadow:none!important}';
  (document.head || document.documentElement).appendChild(css);

  function anonKey(){ return KEY; }
  function sub(t){ try{ return JSON.parse(atob(t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).sub; }catch(e){ return null; } }
  async function token(){
    if (window.BPA && BPA.fresh) { var t = await BPA.fresh(); if (t) return t; }
    try { return localStorage.getItem('supabase_token') || ''; } catch(e){ return ''; }
  }
  function apply(){
    var els = document.querySelectorAll('[data-pfp]:not(.has-pfp)');
    var need = {};
    Array.prototype.forEach.call(els, function(el){
      var u = el.getAttribute('data-pfp'); if(!u) return;
      if (cache[u]) { el.style.backgroundImage = 'url(' + cache[u] + ')'; el.classList.add('has-pfp'); }
      else if (cache[u] === undefined && !pending[u]) need[u] = 1;
    });
    var ids = Object.keys(need); if (!ids.length) return;
    ids.forEach(function(u){ pending[u] = 1; });
    for (var i = 0; i < ids.length; i += 40) fetchChunk(ids.slice(i, i + 40));
  }
  function fetchChunk(ids){
    var k = anonKey();
    fetch(URL_ + '/rest/v1/user_avatars?select=user_id,avatar&user_id=in.(' + ids.join(',') + ')', { headers: { apikey: k, Authorization: 'Bearer ' + k } })
      .then(function(r){ return r.ok ? r.json() : []; }).catch(function(){ return []; })
      .then(function(rows){
        ids.forEach(function(u){ delete pending[u]; cache[u] = null; });
        (Array.isArray(rows) ? rows : []).forEach(function(r){ cache[r.user_id] = r.avatar; });
        apply();
      });
  }
  function schedule(){ clearTimeout(timer); timer = setTimeout(apply, 120); }
  function start(){
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
    schedule();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  function process(file){
    return new Promise(function(resolve, reject){
      if (!file || !/^image\//.test(file.type)) return reject(new Error('Pick an image file'));
      if (file.size > 12 * 1024 * 1024) return reject(new Error('That image is too big. Try one under 12 MB'));
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function(){
        try {
          var s = Math.min(img.naturalWidth, img.naturalHeight), c = document.createElement('canvas');
          c.width = c.height = 192;
          var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 192, 192);
          x.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 192, 192);
          var q = 0.85, out = c.toDataURL('image/jpeg', q);
          while (out.length > 60000 && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
          URL.revokeObjectURL(u); resolve(out);
        } catch(e){ reject(e); }
      };
      img.onerror = function(){ URL.revokeObjectURL(u); reject(new Error('Could not read that image')); };
      img.src = u;
    });
  }
  async function save(dataUrl){
    var t = await token(), uid = sub(t);
    if (!t || !uid) throw new Error('Sign in first');
    var r = await fetch(URL_ + '/rest/v1/user_avatars?on_conflict=user_id', { method: 'POST',
      headers: { apikey: anonKey(), Authorization: 'Bearer ' + t, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: uid, avatar: dataUrl }) });
    if (!r.ok) throw new Error(r.status === 404 ? 'Photos are not switched on yet' : 'Could not save your photo');
    cache[uid] = dataUrl;
    Array.prototype.forEach.call(document.querySelectorAll('[data-pfp="' + uid + '"]'), function(el){ el.style.backgroundImage = 'url(' + dataUrl + ')'; el.classList.add('has-pfp'); });
    return dataUrl;
  }
  window.SPPfp = {
    // Opens the photo picker. Resolves with the saved image, or null if cancelled.
    pick: function(){
      return new Promise(function(resolve, reject){
        var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
        inp.style.cssText = 'position:fixed;left:-999px;opacity:0';
        inp.onchange = function(){ var f = inp.files && inp.files[0]; inp.remove(); if (!f) return resolve(null); process(f).then(save).then(resolve, reject); };
        document.body.appendChild(inp); inp.click();
      });
    },
    remove: async function(){
      var t = await token(), uid = sub(t); if (!t || !uid) throw new Error('Sign in first');
      var r = await fetch(URL_ + '/rest/v1/user_avatars?user_id=eq.' + uid, { method: 'DELETE', headers: { apikey: anonKey(), Authorization: 'Bearer ' + t } });
      if (!r.ok) throw new Error('Could not remove your photo');
      delete cache[uid];
      Array.prototype.forEach.call(document.querySelectorAll('[data-pfp="' + uid + '"]'), function(el){ el.style.backgroundImage = ''; el.classList.remove('has-pfp'); });
    },
    refresh: apply
  };
})();
