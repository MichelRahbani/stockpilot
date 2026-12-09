/* StockPilot content filter. Blocks slurs and hateful language before anything is saved.
   Loaded on every page. It wraps fetch, so every write to the database (league names, player names,
   posts, comments, DMs, bios, sign-up names) is checked in one place. The database has a second check. */
(function(){
  if (window.SPMod) return;
  // Whole-word matches (after normalizing look-alike characters). Plurals are allowed.
  var WORDS = ['nigger','nigga','niggers','niggas','nigg','niglet','negro','darkie','darky','jigaboo','porch monkey','sambo','pickaninny','spic','spick','wetback','beaner','chink','chinky','gook','zipperhead','slanteye','slant eye','chinaman','jap','paki','towelhead','raghead','sandnigger','camel jockey','redskin','kike','kyke','heeb','faggot','fag','fagot','dyke','tranny','shemale','retard','retarded','tard','mongoloid','spastic','heil hitler','sieg heil','white power','race traitor','race mixer','gas the','14 words','kill all'];
  // Longer, unmistakable ones are also caught when spaced out or dotted, like "n.i.g.g.e.r".
  // The worst ones are also caught when spaced or dotted out, like "n.i.g.g.e.r" (must start a word, so "snigger" is fine).
  var SP = '[\\s._-]*';
  var STRONG = new RegExp('(^|[^a-z])(n+'+SP+'i+'+SP+'g+'+SP+'g+'+SP+'(e+'+SP+'r|a)|f+'+SP+'a+'+SP+'g+'+SP+'g+'+SP+'o+'+SP+'t)');
  var LEET = {'0':'o','1':'i','3':'e','4':'a','5':'s','7':'t','8':'b','@':'a','$':'s','!':'i','|':'i','+':'t','(':'c','*':'','€':'e','£':'l'};
  function norm(s){
    s = String(s).toLowerCase();
    try { s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); } catch(e){}
    s = s.replace(/[\u200b-\u200f\u2060\ufeff]/g, '');
    return s.replace(/[0134578@$!|+(*€£]/g, function(c){ return LEET[c]; });
  }
  var esc = function(w){ return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s._-]*'); };
  var RE = new RegExp('(^|[^a-z])(' + WORDS.map(esc).join('|') + ')(s|es)?(?![a-z])');
  function collapse(s){ return s.replace(/([a-z])\1{2,}/g, '$1$1'); }
  function check(text){
    if (text == null) return false;
    var n = norm(text), c = collapse(n);
    if (RE.test(n) || RE.test(c)) return true;
    return STRONG.test(n) || STRONG.test(c);
  }
  var SKIP = {avatar:1, access_token:1, refresh_token:1, password:1, token:1};
  function scan(v, key){
    if (v == null || SKIP[key]) return false;
    if (typeof v === 'string') return v.length < 20000 && check(v);
    if (Array.isArray(v)) return v.some(function(x){ return scan(x, key); });
    if (typeof v === 'object') return Object.keys(v).some(function(k){ return scan(v[k], k); });
    return false;
  }
  var MSG = 'That includes language that is not allowed on StockPilot. Please change it and try again.';
  function toast(msg){
    try {
      var d = document.getElementById('spmod-toast');
      if (!d) { d = document.createElement('div'); d.id = 'spmod-toast'; d.setAttribute('role','alert');
        d.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:2147483000;background:#c62828;color:#fff;padding:12px 16px;border-radius:10px;font:600 14px system-ui,sans-serif;max-width:88vw;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.45)';
        document.body.appendChild(d); }
      d.textContent = msg; d.style.display = 'block'; clearTimeout(d._t); d._t = setTimeout(function(){ d.style.display = 'none'; }, 4500);
    } catch(e){}
  }
  var origFetch = window.fetch;
  if (origFetch) window.fetch = function(input, init){
    try {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      if (method !== 'GET' && method !== 'HEAD' && /supabase\.co\/(rest|auth)\/v1\//.test(url) && !/grant_type=/.test(url) && init && typeof init.body === 'string') {
        var body; try { body = JSON.parse(init.body); } catch(e){ body = null; }
        if (body && scan(body)) {
          toast(MSG);
          return Promise.resolve(new Response(JSON.stringify({ message: MSG, code: 'content_blocked' }), { status: 400, headers: { 'Content-Type': 'application/json' } }));
        }
      }
    } catch(e){}
    return origFetch.apply(this, arguments);
  };
  window.SPMod = { check: check, toast: toast, message: MSG };
})();
