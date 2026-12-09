/* StockPilot Cockpit v2: notifications, track record, search, ticker pages, edit, mentions,
   moderation, onboarding and invite links. Loads after the main Cockpit script and uses its globals. */

/* ---------- small helpers ---------- */
function ckEnc(s){ return encodeURIComponent(s); }
function ckClean(q){ return String(q || '').replace(/[%*,()\\"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40); }
async function ckPatchRep(table, qs, body){
  const r = await fetch(SUPA_URL + '/rest/v1/' + table + '?' + qs, { method: 'PATCH', headers: { apikey: SUPA_KEY, Authorization: 'Bearer ' + authToken(), 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(body) });
  try{ const j = await r.json(); return r.ok && Array.isArray(j) && j.length ? j : null; }catch(e){ return null; }
}
function ckCopy(text){
  try{
    if(navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function(){ return true; }).catch(function(){ return ckCopyOld(text); });
  }catch(e){}
  return Promise.resolve(ckCopyOld(text));
}
function ckCopyOld(text){
  try{ const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; }catch(e){ return false; }
}
function ckBase(){ return location.origin + location.pathname; }

/* ---------- notifications ---------- */
let ckNotifs = [], ckUnread = 0;
function paintBell(){
  [['badgeBell','bell-dot'], ['badgeBellM','bell-dot'], ['badgeRailN','badge-dot']].forEach(function(x){
    const e = document.getElementById(x[0]); if(!e) return;
    e.textContent = ckUnread > 9 ? '9+' : ckUnread; e.className = x[1] + (ckUnread ? ' on' : '');
  });
}
async function refreshNotifs(){
  if(!signedIn()){ ckNotifs = []; ckUnread = 0; paintBell(); return; }
  const r = await authGet('cockpit_notifications', 'select=*&order=created_at.desc&limit=60').catch(function(){ return []; });
  ckNotifs = Array.isArray(r) ? r : [];
  ckUnread = ckNotifs.filter(function(n){ return !n.read_at; }).length;
  paintBell();
}
const NOTIF_ICON = { like:'&hearts;', reply:'&crarr;', mention:'@', follow:'+', dm:'&#9993;', invite:'&#9733;', call:'&#9650;' };
function notifText(n){
  const who = '<b>'+escapeHtml(n.actor_name || 'Someone')+'</b>';
  if(n.type === 'like') return who+' liked your post';
  if(n.type === 'reply') return who+' replied to your post';
  if(n.type === 'mention') return who+' mentioned you';
  if(n.type === 'follow') return who+' followed you';
  if(n.type === 'dm') return who+' sent you a message';
  if(n.type === 'invite') return who+' invited you to a group';
  if(n.type === 'call') return 'Your call was scored';
  return who;
}
function renderNotifs(){
  const el = document.getElementById('notifView'); if(view !== 'notifs') return;
  if(!ckNotifs.length){ el.innerHTML = '<div class="empty"><b>No alerts yet</b>You will see likes, replies, mentions, new followers and scored calls here.</div>'; return; }
  el.innerHTML = ckNotifs.map(function(n, i){
    const sn = n.type === 'call' ? n.snippet : (n.snippet ? escapeHtml(n.snippet) : '');
    return '<div class="nrow'+(n.read_at ? '' : ' unr')+'" onclick="notifClick('+i+')"><div class="nic">'+(NOTIF_ICON[n.type] || '&bull;')+'</div><div class="ni">'+notifText(n)+(sn ? '<small>'+sn+'</small>' : '')+'</div><div class="nt">'+ago(n.created_at)+'</div></div>';
  }).join('');
}
async function openNotifsView(){
  leaveGroup_(); setView('notifs');
  const el = document.getElementById('notifView');
  if(!signedIn()){ needSignin(el, 'Alerts are for members'); return; }
  el.innerHTML = '<div class="loading">Loading...</div>';
  await refreshNotifs(); renderNotifs();
  if(ckNotifs.some(function(n){ return !n.read_at; })){
    const ok = await sbPatch('cockpit_notifications', 'user_id=eq.'+myId()+'&read_at=is.null', { read_at: new Date().toISOString() });
    if(ok){ ckUnread = 0; paintBell(); }
  }
}
function notifClick(i){
  const n = ckNotifs[i]; if(!n) return;
  if(n.type === 'follow') openProfile(n.actor_id, n.actor_name);
  else if(n.type === 'dm') startDm(n.actor_id, n.actor_name);
  else if(n.type === 'invite') openFriendsView();
  else if(n.post_id) openPostById(n.post_id);
}

/* ---------- one post (share links) ---------- */
function openPostById(id){
  if(!/^[0-9a-f-]{36}$/i.test(id || '')) return;
  leaveGroup_(); singlePost = id; tickerFilter = null; sentFilter = null; tab = 'new';
  setView('feed'); loadFeed(); updateFeedHead();
  try{ history.replaceState(null, '', location.pathname + '#p=' + id); }catch(e){}
  window.scrollTo({ top: 0 });
}
async function sharePost(id){
  const url = ckBase() + '#p=' + id;
  try{ if(navigator.share){ await navigator.share({ title: 'StockPilot Cockpit', text: 'A take on the StockPilot Cockpit', url: url }); return; } }
  catch(e){ if(e && e.name === 'AbortError') return; }
  const ok = await ckCopy(url);
  toast(ok ? 'Link copied' : 'Could not copy the link', !ok);
}

/* ---------- ticker header, watchlist ---------- */
function updateFeedHead(){
  const el = document.getElementById('feedHead'); if(!el) return;
  if(singlePost){ el.innerHTML = '<div class="tkhead"><div class="tt"><b>Viewing one post</b><button class="btn2 sm" onclick="goHome()">See all posts</button></div></div>'; return; }
  if(tickerFilter && validTk(tickerFilter)){ renderTickerHead(tickerFilter); return; }
  el.innerHTML = '';
}
function spark(closes){
  if(!closes || closes.length < 2) return '';
  const w = 600, h = 60, min = Math.min.apply(null, closes), max = Math.max.apply(null, closes), span = (max - min) || 1;
  const pts = closes.map(function(c, i){ return (i/(closes.length-1)*w).toFixed(1)+','+(h-4-((c-min)/span)*(h-8)).toFixed(1); }).join(' ');
  const up = closes[closes.length-1] >= closes[0], col = up ? '#2ecc9a' : '#ff4d5e';
  return '<svg class="spark" viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none"><polyline fill="none" stroke="'+col+'" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="'+pts+'"/></svg>';
}
function tickerHeadHtml(t, q, closes){
  const watching = getWatch().indexOf(t) >= 0;
  let price = '';
  if(q && q.regularMarketPrice != null){
    const c = q.regularMarketChangePercent || 0;
    price = '<span class="px">'+Number(q.regularMarketPrice).toFixed(2)+'</span><span class="'+(c>=0?'up':'dn')+'" style="font:700 14px var(--sp-font-mono,monospace)">'+(c>=0?'+':'')+c.toFixed(2)+'% today</span>';
  }
  return '<div class="tkhead"><div class="tt"><span class="sym">$'+t+'</span>'+price+'</div>'
    + spark(closes)
    + (closes && closes.length > 1 ? '<div class="sub">Last month</div>' : '')
    + '<div id="tkSent"></div>'
    + '<div class="btns"><button class="btn2 sm g" onclick="composeWith(\'$'+t+' \', null)">Post a take on $'+t+'</button>'
    + '<button class="btn2 sm" onclick="toggleWatch(\''+t+'\')">'+(watching ? 'Watching' : 'Watch $'+t)+'</button></div></div>';
}
async function renderTickerHead(t){
  const el = document.getElementById('feedHead'); if(!el) return;
  el.innerHTML = tickerHeadHtml(t, quoteCache[t] && !quoteCache[t].none ? quoteCache[t] : null, null);
  paintTickerSent();
  const out = await Promise.all([
    fetch(BACKEND+'/api/quotes?symbols='+ckEnc(t)).then(function(r){ return r.json(); }).catch(function(){ return null; }),
    fetch(BACKEND+'/api/history?symbol='+ckEnc(t)+'&range=1mo&interval=1d').then(function(r){ return r.json(); }).catch(function(){ return null; })
  ]);
  if(tickerFilter !== t) return;
  const q = out[0] && out[0].quoteResponse && out[0].quoteResponse.result && out[0].quoteResponse.result[0];
  const r0 = out[1] && out[1].chart && out[1].chart.result && out[1].chart.result[0];
  const closes = ((r0 && r0.indicators && r0.indicators.quote && r0.indicators.quote[0] && r0.indicators.quote[0].close) || []).filter(function(x){ return x != null; });
  el.innerHTML = tickerHeadHtml(t, q, closes);
  paintTickerSent();
}
function paintTickerSent(){
  const el = document.getElementById('tkSent'); if(!el || !tickerFilter) return;
  let b = 0, r = 0;
  posts.forEach(function(p){ if((p.tickers||[]).indexOf(tickerFilter) >= 0){ if(p.sentiment === 'bull') b++; else if(p.sentiment === 'bear') r++; } });
  if(!b && !r){ el.innerHTML = ''; return; }
  const pct = Math.round(b/(b+r)*100);
  el.innerHTML = '<div class="bar"><i style="width:'+pct+'%;background:var(--green)"></i><i style="width:'+(100-pct)+'%;background:var(--red)"></i></div><div class="sub">'+b+' bull, '+r+' bear in recent posts</div>';
}
function toggleWatch(t){
  let w = getWatch(); const had = w.indexOf(t) >= 0;
  w = had ? w.filter(function(x){ return x !== t; }) : w.concat([t]).slice(0, 20);
  try{ localStorage.setItem('ck_watch', JSON.stringify(w)); }catch(e){}
  if(tab === 'watch' && !w.length) tab = 'new';
  renderRail(); updateFeedHead();
  toast(had ? 'Removed $'+t+' from My tickers' : 'Added $'+t+' to My tickers');
}

/* ---------- composer helpers ---------- */
let ckPendingCompose = null;
function composeWith(text, sent){
  if(!signedIn()){ ckPendingCompose = { text: text, s: sent }; openSignin(); return; }
  if(view !== 'feed' || groupId){ goHome(); }
  renderComposer();
  const ta = document.getElementById('cText'); if(!ta) return;
  ta.value = text; composeSent = (sent === 'bull' || sent === 'bear') ? sent : null; pickSentUI(); updateCount(); autosize();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(function(){ ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 250);
}
function applyPendingCompose(){
  if(ckPendingCompose && signedIn()){ const p = ckPendingCompose; ckPendingCompose = null; composeWith(p.text, p.s); }
}

/* @mention suggestions in the composer */
function ckKnownNames(){
  const m = {}, add = function(n, id){ if(n && id && id !== myId()){ const tok = String(n).replace(/\s+/g, ''); if(tok.length >= 2 && tok.length <= 30 && /^[A-Za-z0-9_]+$/.test(tok)) m[tok] = n; } };
  posts.forEach(function(p){ add(p.author_name, p.user_id); });
  Object.keys(repliesBy).forEach(function(k){ repliesBy[k].forEach(function(r){ add(r.author_name, r.user_id); }); });
  following.forEach(function(f){ add(f.followee_name, f.followee_id); });
  followers.forEach(function(f){ add(f.follower_name, f.follower_id); });
  return Object.keys(m);
}
document.addEventListener('input', function(e){
  const ta = e.target; if(!ta || ta.id !== 'cText') return;
  const upto = ta.value.slice(0, ta.selectionStart), mm = /(^|\s)@([A-Za-z0-9_]{0,30})$/.exec(upto);
  let list = document.getElementById('mnList');
  if(!mm){ if(list) list.className = 'mnlist'; return; }
  const q = mm[2].toLowerCase();
  const cands = ckKnownNames().filter(function(n){ return n.toLowerCase().indexOf(q) === 0; }).slice(0, 5);
  if(!list){ list = document.createElement('div'); list.id = 'mnList'; ta.parentNode.insertBefore(list, ta.nextSibling); }
  if(!cands.length){ list.className = 'mnlist'; return; }
  list.className = 'mnlist on';
  list.innerHTML = cands.map(function(n){ return '<button type="button" data-mnpick="'+escapeHtml(n)+'">@'+escapeHtml(n)+'</button>'; }).join('');
});
document.addEventListener('mousedown', function(e){
  const b = e.target.closest && e.target.closest('[data-mnpick]'); if(!b) return;
  e.preventDefault();
  const ta = document.getElementById('cText'), name = b.getAttribute('data-mnpick');
  const upto = ta.value.slice(0, ta.selectionStart), rest = ta.value.slice(ta.selectionStart);
  ta.value = upto.replace(/@([A-Za-z0-9_]{0,30})$/, '@'+name+' ') + rest;
  const l = document.getElementById('mnList'); if(l) l.className = 'mnlist';
  updateCount(); autosize(); ta.focus();
});

/* ---------- edit your own post ---------- */
function editPost(id){
  const p = posts.find(function(x){ return x.id === id; }), body = document.getElementById('pb_'+id); if(!p || !body) return;
  if(document.getElementById('ed_box')) cancelEdit();
  const again = document.getElementById('pb_'+id); if(!again) return;
  again.outerHTML = '<div class="edbox" id="ed_box"><textarea id="ed_'+id+'" maxlength="'+MAX_POST+'">'+escapeHtml(p.body)+'</textarea><div class="eb"><small>Stock tags and Bull/Bear cannot change after posting, so everyone\'s record stays honest.</small><button class="btn2 sm" data-act="canceledit">Cancel</button><button class="btn2 sm g" data-act="saveedit" data-id="'+id+'">Save</button></div></div>';
  const ta = document.getElementById('ed_'+id); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
}
function cancelEdit(){ const b = document.getElementById('ed_box'); if(b) b.remove(); draw(); }
async function saveEdit(id){
  const ta = document.getElementById('ed_'+id); if(!ta) return;
  const body = ta.value.trim(); if(!body){ toast('A post cannot be empty', true); return; }
  const now = new Date().toISOString();
  const rows = await ckPatchRep('cockpit_posts', 'id=eq.'+id+'&user_id=eq.'+myId(), { body: body.slice(0, MAX_POST), edited_at: now });
  if(!rows){ toast('Could not save the edit. Run the latest SQL if this keeps happening.', true); return; }
  const p = posts.find(function(x){ return x.id === id; }); if(p){ p.body = rows[0].body; p.edited_at = rows[0].edited_at; }
  const b = document.getElementById('ed_box'); if(b) b.remove();
  draw(); toast('Saved');
}

/* ---------- new posts pill ---------- */
function showNewPill(n){
  const w = document.getElementById('newPill'); if(!w) return;
  w.querySelector('button').textContent = n+' new post'+(n === 1 ? '' : 's');
  w.className = 'newpill on';
}
function hideNewPill(){ const w = document.getElementById('newPill'); if(w) w.className = 'newpill'; }
function showNewPosts(){ hideNewPill(); loadFeed(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
async function checkNewPosts(){
  if(view !== 'feed' || singlePost || document.visibilityState !== 'visible' || !posts.length) return;
  if(document.getElementById('ed_box')) return;
  const latest = posts[0].created_at;
  const r = await authGet('cockpit_posts', 'select=id,user_id&hidden=eq.false&'+feedScope()+'&created_at=gt.'+ckEnc(latest)+'&order=created_at.desc&limit=30').catch(function(){ return []; });
  const me = myId();
  const n = Array.isArray(r) ? r.filter(function(x){ return x.user_id !== me; }).length : 0;
  if(n) showNewPill(n);
}

/* ---------- search ---------- */
function searchPattern(q, fuzzy){
  const c = q.replace(/[^A-Za-z0-9 ._\-$@]/g, '').replace(/^[@$]/, '');
  if(!c) return '';
  return fuzzy ? '*'+c.replace(/\s+/g, '').split('').join('*')+'*' : '*'+c+'*';
}
function openSearchView(q){
  leaveGroup_(); setView('search');
  const el = document.getElementById('searchView');
  el.innerHTML = '<div class="srch"><input id="qInp" type="text" maxlength="40" placeholder="Search people, $tickers and posts" value="'+escapeHtml(q || '')+'" onkeydown="if(event.key===\'Enter\')runSearch()"><button class="btn2 g" onclick="runSearch()">Search</button></div><div id="qOut"><div class="lead">Find a person, jump to a stock like $NVDA, or search what people are saying.</div></div>';
  const i = document.getElementById('qInp');
  if(q){ runSearch(String(q).charAt(0) === '@' || /^[A-Za-z0-9_]+$/.test(q) ? { fuzzy: true } : null); } else if(i) i.focus();
}
async function runSearch(opts){
  const inp = document.getElementById('qInp'), out = document.getElementById('qOut'); if(!inp || !out) return;
  const raw = ckClean(inp.value); if(raw.length < 2){ out.innerHTML = '<div class="lead">Type at least 2 characters.</div>'; return; }
  out.innerHTML = '<div class="loading">Searching...</div>';
  const fuzzy = !!(opts && opts.fuzzy) && !/\s/.test(raw);
  const tk = raw.replace(/^\$/, '').toUpperCase();
  const pat = searchPattern(raw, false), patName = searchPattern(raw, fuzzy);
  const base = 'hidden=eq.false&group_id=is.null';
  const res = await Promise.all([
    authGet('cockpit_posts', 'select=user_id,author_name&'+base+'&author_name=ilike.'+ckEnc(patName)+'&order=created_at.desc&limit=80').catch(function(){ return []; }),
    authGet('cockpit_posts', 'select=id,author_name,body,created_at&'+base+'&body=ilike.'+ckEnc(pat)+'&order=created_at.desc&limit=20').catch(function(){ return []; })
  ]);
  let h = '';
  if(validTk(tk)) h += '<div class="sec">Stock</div><div class="srow" onclick="setTicker(\''+tk+'\')"><div class="sn" style="color:var(--green);font-family:var(--sp-font-mono,monospace)">$'+tk+'</div><div class="sb">Open the $'+tk+' page: price, chart and every take</div></div>';
  const seen = {}, people = [];
  (Array.isArray(res[0]) ? res[0] : []).forEach(function(r){ if(!seen[r.user_id] && r.user_id !== myId()){ seen[r.user_id] = 1; people.push(r); } });
  if(people.length) h += '<div class="sec">People</div>' + people.slice(0, 8).map(function(r){
    return '<div class="frow">'+avatar(r.author_name,'',r.user_id)+'<div class="fn" data-dm="'+r.user_id+'" data-n="'+escapeHtml(r.author_name)+'">'+escapeHtml(r.author_name)+'</div></div>';
  }).join('');
  const ps = Array.isArray(res[1]) ? res[1] : [];
  if(ps.length) h += '<div class="sec">Posts</div>' + ps.map(function(p){
    return '<div class="srow" onclick="openPostById(\''+p.id+'\')"><div class="sn">'+escapeHtml(p.author_name)+' <span class="pmeta">· '+ago(p.created_at)+'</span></div><div class="sb">'+escapeHtml(p.body)+'</div></div>';
  }).join('');
  out.innerHTML = h || '<div class="empty"><b>Nothing found</b>Try a different name or a stock symbol.</div>';
}

/* ---------- track record: leaderboard ---------- */
let ckCalls = null;
async function loadCalls(force){
  if(ckCalls && !force) return ckCalls;
  const r = await authGet('cockpit_calls', 'select=post_id,user_id,author_name,ticker,sentiment,ret_pct,correct,scored_at&order=scored_at.desc&limit=2000').catch(function(){ return []; });
  ckCalls = Array.isArray(r) ? r : [];
  return ckCalls;
}
function aggCalls(rows){
  const m = {};
  rows.forEach(function(c){
    const a = m[c.user_id] || (m[c.user_id] = { uid: c.user_id, name: c.author_name, n: 0, w: 0, sum: 0 });
    a.n++; if(c.correct) a.w++; a.sum += Number(c.ret_pct) || 0;
  });
  return Object.keys(m).map(function(k){ return m[k]; });
}
function rankedCallers(rows){
  return aggCalls(rows).filter(function(a){ return a.n >= 3; }).sort(function(a, b){ return (b.w/b.n - a.w/a.n) || (b.n - a.n) || (b.sum - a.sum); });
}
async function loadSideLeaders(){
  const el = document.getElementById('sideLeaders'); if(!el) return;
  const rows = await loadCalls(), top = rankedCallers(rows).slice(0, 3);
  if(!top.length) return;
  el.innerHTML = top.map(function(a, i){
    return '<div class="trend" style="cursor:pointer" data-dm="'+a.uid+'" data-n="'+escapeHtml(a.name)+'"><small>'+(i+1)+' · '+Math.round(a.w/a.n*100)+'% right</small><b style="color:var(--text);font-family:inherit">'+escapeHtml(a.name)+'</b><small>'+a.w+' of '+a.n+' calls</small></div>';
  }).join('');
}
async function openLeadersView(){
  leaveGroup_(); setView('leaders');
  const el = document.getElementById('leadersView');
  el.innerHTML = '<div class="loading">Loading...</div>';
  const rows = await loadCalls(true);
  const ranked = rankedCallers(rows), me = myId();
  let h = '<h2>Leaderboard</h2><div class="lead">A call is a public post with a Bull or Bear tag and a $TICKER. Seven days later we compare the real price move. Bull is right if the stock rose, Bear is right if it fell. You need 3 scored calls to appear.</div>';
  if(signedIn()){
    const mine = aggCalls(rows.filter(function(c){ return c.user_id === me; }))[0];
    h += mine
      ? '<div class="card2"><b>Your record</b><span>'+mine.w+' of '+mine.n+' calls right ('+Math.round(mine.w/mine.n*100)+'%), average move '+(mine.sum/mine.n>=0?'+':'')+(mine.sum/mine.n).toFixed(1)+'%.'+(mine.n < 3 ? ' '+(3-mine.n)+' more scored call'+(3-mine.n===1?'':'s')+' to make the leaderboard.' : '')+'</span></div>'
      : '<div class="card2"><b>Your record</b><span>No scored calls yet. Post a take with Bull or Bear and a $TICKER. It is scored 7 days later.</span></div>';
  }
  h += '<div class="sec">Top callers</div>';
  h += ranked.length ? ranked.slice(0, 25).map(function(a, i){
    return '<div class="lrow'+(a.uid === me ? ' me' : '')+'"><div class="rk">'+(i+1)+'</div>'+avatar(a.name, 'sm', a.uid)+'<div class="ln" data-dm="'+a.uid+'" data-n="'+escapeHtml(a.name)+'">'+escapeHtml(a.name)+'<small>'+a.w+' of '+a.n+' calls right</small></div><div class="lw">'+Math.round(a.w/a.n*100)+'%<small>avg '+(a.sum/a.n>=0?'+':'')+(a.sum/a.n).toFixed(1)+'%</small></div></div>';
  }).join('') : '<div class="empty"><b>No one on the board yet</b>The first calls are scored 7 days after they are posted. Post a Bull or Bear take now to get on it.</div>';
  const recent = rows.slice(0, 12);
  if(recent.length) h += '<div class="sec">Recently scored</div>' + recent.map(function(c){
    const r = Number(c.ret_pct) || 0;
    return '<div class="srow" onclick="openPostById(\''+c.post_id+'\')"><div class="sn">'+escapeHtml(c.author_name)+' <span class="senti-pill '+c.sentiment+'">'+(c.sentiment === 'bull' ? 'BULL' : 'BEAR')+'</span> <span class="tk">$'+escapeHtml(c.ticker)+'</span></div><div class="sb"><span class="'+(c.correct ? 'up' : 'dn')+'">'+(c.correct ? 'Right' : 'Wrong')+'</span> · stock moved '+(r>=0?'+':'')+r.toFixed(1)+'% in 7 days</div></div>';
  }).join('');
  el.innerHTML = h;
  loadSideLeaders();
}
/* record on profile cards */
const _renderProfileV1 = renderProfile;
renderProfile = function(){
  _renderProfileV1();
  const card = document.getElementById('profCard'); if(!card || !prof) return;
  const slot = document.createElement('div'); slot.id = 'profRec'; slot.className = 'st'; slot.style.margin = '-6px 0 14px';
  const acts = card.querySelector('.acts'); if(acts) card.insertBefore(slot, acts); else card.appendChild(slot);
  const uid = prof.id;
  loadCalls().then(function(rows){
    if(!prof || prof.id !== uid) return;
    const a = aggCalls(rows.filter(function(c){ return c.user_id === uid; }))[0], s = document.getElementById('profRec'); if(!s) return;
    s.textContent = a ? 'Track record: '+a.w+' of '+a.n+' calls right ('+Math.round(a.w/a.n*100)+'%)' : 'No scored calls yet';
  });
};

/* ---------- full profile page ---------- */
closeProfile = function(){ prof = null; };
openProfile = async function(uid, name){
  if(!uid) return;
  if(!signedIn()){ openSignin(); return; }
  leaveGroup_();
  const self = uid === myId();
  prof = { id: uid, name: self ? myName().slice(0,40) : (name || 'Member').slice(0,40), self: self, bio: '', tickers: [], stats: null, posts: [], editing: false };
  setView('profile');
  try{ history.replaceState(null, '', location.pathname + '#u=' + uid); }catch(e){}
  window.scrollTo({ top: 0 });
  const el = document.getElementById('profileView'); el.innerHTML = '<div class="loading">Loading...</div>';
  const me = prof;
  if(!following.length && !followers.length){ try{ await loadSocial(); }catch(e){} }
  if(!myGroups.length){ try{ await loadGroups(); }catch(e){} }
  const r = await Promise.all([
    authGet('cockpit_bios', 'select=bio,tickers&user_id=eq.' + uid).catch(function(){ return []; }),
    rpc('cockpit_profile_stats', { p_user: uid }).catch(function(){ return null; }),
    authGet('cockpit_posts', 'select=id,body,sentiment,author_name,created_at&user_id=eq.' + uid + '&group_id=is.null&order=created_at.desc&limit=10').catch(function(){ return []; }),
    loadCalls(true)
  ]);
  if(prof !== me) return;
  const b = Array.isArray(r[0]) && r[0][0] ? r[0][0] : null;
  if(b){ prof.bio = b.bio || ''; prof.tickers = b.tickers || []; }
  prof.stats = r[1] && typeof r[1] === 'object' && !r[1].message ? r[1] : null;
  prof.posts = Array.isArray(r[2]) ? r[2] : [];
  if(!prof.self && (!name || name === 'Member')){ const known = (prof.posts[0] && prof.posts[0].author_name) || ((ckCalls || []).filter(function(c){ return c.user_id === uid; })[0] || {}).author_name; if(known) prof.name = String(known).slice(0, 40); }
  renderProfile();
};
renderProfile = function(){
  if(!prof) return;
  const el = document.getElementById('profileView'); if(!el) return;
  const f = isFollowing(prof.id), m = followsMe(prof.id), fr = f && m, st = prof.stats;
  const rows = (ckCalls || []).filter(function(c){ return c.user_id === prof.id; });
  const a = aggCalls(rows)[0];
  let joined = ''; if(st && st.joined){ try{ joined = 'Joined ' + new Date(st.joined).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }); }catch(e){} }
  const rel = prof.self ? '' : fr ? 'Friends' : f ? 'You follow them' : m ? 'Follows you' : '';
  const sub = [joined, rel].filter(Boolean).join(' · ');
  let h = '<div class="ph"><div class="big">' + avatar(prof.name, '', prof.id) + (prof.self ? '<button class="pfpbtn" onclick="profPhoto()" aria-label="Change photo">Change photo</button>' : '') + '</div><h2>' + escapeHtml(prof.name) + '</h2>' + (sub ? '<div class="sub">' + escapeHtml(sub) + '</div>' : '');
  if(prof.bio) h += '<div class="bio">' + escapeHtml(prof.bio) + '</div>';
  else if(prof.self) h += '<div class="bio" style="color:var(--muted)">Add a short bio so people know what you trade.</div>';
  if(prof.tickers.length) h += '<div class="chips">' + prof.tickers.map(function(t){ return '<span data-tk="' + escapeHtml(t) + '">$' + escapeHtml(t) + '</span>'; }).join('') + '</div>';
  h += '</div>';
  h += '<div class="pstats"><div>' + (st ? st.followers : '-') + '<small>Followers</small></div><div>' + (st ? st.following : '-') + '<small>Following</small></div><div>' + (st ? st.posts : '-') + '<small>Posts</small></div></div>';
  h += '<div class="pacts">' + (prof.self
    ? '<button class="btn2 g" onclick="profEdit()">Edit profile</button><button class="btn2" onclick="profShare()">Share profile</button>'
    : (f ? '<button class="btn2" onclick="profUnfollow()">' + (fr ? 'Unfriend' : 'Unfollow') + '</button>' : '<button class="btn2 g" onclick="profFollow()">' + (m ? 'Follow back' : 'Follow') + '</button>') + '<button class="btn2" onclick="profMessage()">Message</button><button class="btn2" onclick="profShare()">Share</button>') + '</div>';
  if(prof.self && prof.editing){
    h += '<div class="card2 pedit"><b>Edit profile</b><label>Bio (up to 160 characters, no links)</label><textarea id="pfBio" maxlength="160">' + escapeHtml(prof.bio) + '</textarea>'
      + '<label>Favorite tickers (up to 5, separated by commas)</label><input id="pfTk" value="' + escapeHtml(prof.tickers.join(', ')) + '" placeholder="AAPL, NVDA, TSLA">'
      + '<div class="row"><button class="btn2 g" onclick="profSave()">Save</button><button class="btn2" onclick="profCancel()">Cancel</button></div></div>';
  }
  const mine = myGroups.filter(function(g){ return g._role; });
  if(!prof.self && fr && mine.length) h += '<div class="card2"><b>Invite to a group</b><div class="inv"><select id="profGroup">' + mine.map(function(g){ return '<option value="' + g.id + '">' + escapeHtml(g.name) + '</option>'; }).join('') + '</select><button class="btn2 sm g" onclick="profInvite()">Send invite</button></div></div>';
  h += '<div class="card2"><b>Track record</b><span>' + (a ? a.w + ' of ' + a.n + ' calls right (' + Math.round(a.w / a.n * 100) + '%), average move ' + (a.sum / a.n >= 0 ? '+' : '') + (a.sum / a.n).toFixed(1) + '% in 7 days.' : 'No scored calls yet. Calls are scored 7 days after a Bull or Bear post.') + '</span></div>';
  h += '<div class="sec">Recent posts</div>' + (prof.posts.length ? prof.posts.map(function(p){
    return '<div class="prow" onclick="openPostById(\'' + p.id + '\')"><small>' + (p.sentiment ? '<span class="senti-pill ' + p.sentiment + '">' + (p.sentiment === 'bull' ? 'BULL' : 'BEAR') + '</span> ' : '') + ago(p.created_at) + '</small><div>' + escapeHtml(p.body.slice(0, 200)) + '</div></div>';
  }).join('') : '<div class="empty"><b>No public posts yet</b></div>');
  el.innerHTML = h;
};
document.addEventListener('click', function(e){ const c = e.target.closest && e.target.closest('#profileView .chips span'); if(c) setTicker(c.getAttribute('data-tk')); });
function profEdit(){ if(prof){ prof.editing = true; renderProfile(); } }
function profCancel(){ if(prof){ prof.editing = false; renderProfile(); } }
async function profSave(){
  if(!prof || !prof.self) return;
  const bio = (document.getElementById('pfBio').value || '').trim().slice(0, 160);
  const tickers = [];
  (document.getElementById('pfTk').value || '').toUpperCase().split(/[\s,]+/).forEach(function(t){ t = t.replace(/^\$/, ''); if(t && tickers.indexOf(t) < 0) tickers.push(t); });
  if(tickers.length > 5){ toast('Pick up to 5 tickers', true); return; }
  if(tickers.some(function(t){ return !validTk(t); })){ toast('One of those tickers does not look right', true); return; }
  const r = await fetch(SUPA_URL + '/rest/v1/cockpit_bios?on_conflict=user_id', { method: 'POST', headers: { apikey: SUPA_KEY, Authorization: 'Bearer ' + authToken(), 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ user_id: myId(), bio: bio, tickers: tickers }) });
  if(r.ok || r.status === 201 || r.status === 204){ prof.bio = bio; prof.tickers = tickers; prof.editing = false; renderProfile(); toast('Profile saved'); return; }
  let msg = 'Could not save your profile'; try{ const j = await r.json(); if(j && j.message) msg = j.message; }catch(e){}
  toast(msg, true);
}
async function profPhoto(){
  try{ const r = await SPPfp.pick(); if(r) toast('Photo updated'); }
  catch(e){ toast(e && e.message ? e.message : 'Could not update your photo', true); }
}
function profShare(){ if(!prof) return; ckCopy(ckBase() + '#u=' + prof.id); toast('Profile link copied'); }

/* ---------- moderation ---------- */
let ckIsAdmin = false;
async function checkAdmin(){
  ckIsAdmin = false;
  if(signedIn()){ try{ ckIsAdmin = (await rpc('cockpit_is_admin', {})) === true; }catch(e){} }
  const b = document.getElementById('railAdmin'); if(b) b.style.display = ckIsAdmin ? '' : 'none';
}
async function openAdminView(){
  leaveGroup_(); setView('admin');
  const el = document.getElementById('adminView');
  if(!signedIn()){ needSignin(el, 'Moderation is for admins'); return; }
  el.innerHTML = '<div class="loading">Loading reports...</div>';
  if(!ckIsAdmin) await checkAdmin();
  if(!ckIsAdmin){ el.innerHTML = '<div class="empty"><b>Admins only</b>This account is not set up as a Cockpit admin.</div>'; return; }
  const rows = await rpc('cockpit_admin_reports', {});
  if(!Array.isArray(rows)){ el.innerHTML = '<div class="empty"><b>Could not load reports</b>Run cockpit_v2.sql in Supabase, then refresh.</div>'; return; }
  window._adminRows = rows;
  renderAdmin();
}
function renderAdmin(){
  const el = document.getElementById('adminView'), rows = window._adminRows || [];
  let h = '<h2>Reported posts</h2><div class="lead">Newest reports first. A post is hidden automatically after 3 different people report it.</div>';
  h += rows.length ? rows.map(function(p){
    return '<div class="arow" id="ar_'+p.id+'"><div><b>'+escapeHtml(p.author_name)+'</b> '+(p.hidden ? '<span class="tag2 priv">HIDDEN</span> ' : '')+(p.banned ? '<span class="tag2">BANNED</span> ' : '')+'<span class="am">'+p.reports+' report'+(p.reports === 1 ? '' : 's')+' · posted '+ago(p.created_at)+' ago</span></div>'
      + '<div class="ab">'+escapeHtml(p.body)+'</div><div class="abtn">'
      + '<button class="btn2 sm" onclick="adminAct(\'dismiss\',\''+p.id+'\',\''+p.user_id+'\')">Keep post</button>'
      + '<button class="btn2 sm r" onclick="adminAct(\'delete\',\''+p.id+'\',\''+p.user_id+'\')">Delete post</button>'
      + (p.banned ? '<button class="btn2 sm" onclick="adminAct(\'unban\',\''+p.id+'\',\''+p.user_id+'\')">Unban author</button>' : '<button class="btn2 sm r" onclick="adminAct(\'ban\',\''+p.id+'\',\''+p.user_id+'\')">Delete and ban author</button>')
      + '</div></div>';
  }).join('') : '<div class="empty"><b>Nothing reported</b>All clear.</div>';
  el.innerHTML = h;
}
async function adminAct(action, postId, userId){
  const msg = { delete: 'Delete this post?', ban: 'Delete this post and stop this person from posting, replying and messaging?' }[action];
  if(msg && !confirm(msg)) return;
  const r = await rpc('cockpit_admin_action', { p_action: action, p_post: postId, p_user: userId });
  if(r !== true){ toast(errText(r, 'Could not do that'), true); return; }
  if(action === 'unban') (window._adminRows || []).forEach(function(p){ if(p.user_id === userId) p.banned = false; });
  else window._adminRows = (window._adminRows || []).filter(function(p){ return p.id !== postId; });
  renderAdmin(); toast('Done');
}

/* ---------- onboarding and invites ---------- */
const OB_TICKERS = ['AAPL','MSFT','NVDA','TSLA','AMZN','GOOGL','META','JPM','COST','AMD','NFLX','DIS','SPY','QQQ','KO','XOM'];
let obPicks = [];
function maybeOnboard(){
  try{ if(localStorage.getItem('ck_ob')) return; }catch(e){ return; }
  if(/^#(p|t|compose|search)=/.test(location.hash || '')) return;
  setTimeout(showOnboard, 1400);
}
function showOnboard(){
  obPicks = getWatch().slice();
  const fids = following.map(function(f){ return f.followee_id; }), me = myId(), seen = {}, people = [];
  if(signedIn()) posts.forEach(function(p){ if(p.user_id !== me && fids.indexOf(p.user_id) < 0 && !seen[p.user_id] && people.length < 4){ seen[p.user_id] = 1; people.push(p); } });
  const card = document.getElementById('obCard');
  card.innerHTML = '<button class="x" onclick="obClose()">&times;</button><h3>Welcome to the Cockpit</h3><div class="st" style="margin-bottom:6px">Debate stocks with other students. Tag a stock like $NVDA, call it Bull or Bear, and we score your call 7 days later.</div>'
    + '<div class="sec" style="margin:14px 0 0">Pick stocks you care about</div><div class="obchips">'+OB_TICKERS.map(function(t){ return '<button type="button" data-ob="'+t+'" class="'+(obPicks.indexOf(t) >= 0 ? 'on' : '')+'">$'+t+'</button>'; }).join('')+'</div>'
    + (people.length ? '<div class="sec" style="margin:0 0 6px">People to follow</div>'+people.map(function(p){ return '<div class="frow" id="obp_'+p.user_id+'">'+avatar(p.author_name,'',p.user_id)+'<div class="fn">'+escapeHtml(p.author_name)+'</div><div class="fb"><button class="btn2 sm g" data-obf="'+p.user_id+'" data-n="'+escapeHtml(p.author_name)+'">Follow</button></div></div>'; }).join('') : '')
    + '<div class="acts" style="margin-top:16px;justify-content:flex-end"><button class="btn2" onclick="obClose()">Skip</button><button class="btn2 g" onclick="obDone()">Done</button></div>';
  document.getElementById('obModal').classList.add('open');
}
document.addEventListener('click', function(e){
  const b = e.target.closest && e.target.closest('[data-ob]');
  if(b){ const t = b.getAttribute('data-ob'), i = obPicks.indexOf(t); if(i >= 0) obPicks.splice(i, 1); else if(obPicks.length < 12) obPicks.push(t); b.className = obPicks.indexOf(t) >= 0 ? 'on' : ''; return; }
  const f = e.target.closest && e.target.closest('[data-obf]');
  if(f){ doFollow(f.getAttribute('data-obf'), f.getAttribute('data-n')).then(function(ok){ if(ok){ f.textContent = 'Following'; f.disabled = true; } }); }
});
function obClose(){ try{ localStorage.setItem('ck_ob', '1'); }catch(e){} document.getElementById('obModal').classList.remove('open'); }
function obDone(){
  try{ localStorage.setItem('ck_watch', JSON.stringify(obPicks)); }catch(e){}
  obClose(); renderRail();
  if(obPicks.length) toast('Added a My tickers tab with your stocks');
}
async function inviteFriends(){
  const ref = signedIn() ? '?ref='+ckEnc(myName().slice(0, 30)) : '';
  const url = ckBase() + ref;
  try{ if(navigator.share){ await navigator.share({ title: 'Join me on the StockPilot Cockpit', text: 'Debate stocks with me on the StockPilot Cockpit.', url: url }); return; } }
  catch(e){ if(e && e.name === 'AbortError') return; }
  const ok = await ckCopy(url);
  toast(ok ? 'Invite link copied' : 'Could not copy the link', !ok);
}

/* ---------- scoring trigger, auth hook, routing, timers ---------- */
function triggerScoring(){
  try{
    const last = +localStorage.getItem('ck_scored_at') || 0;
    if(Date.now() - last < 3600000) return;
    localStorage.setItem('ck_scored_at', String(Date.now()));
    fetch(BACKEND + '/api/cockpit-score').catch(function(){});
  }catch(e){}
}
function afterAuthV2(){
  refreshNotifs(); checkAdmin(); applyPendingCompose();
  if(!signedIn() && (view === 'notifs' || view === 'admin')) goHome();
}
function routeHashV2(){
  const h = location.hash || '';
  if(h.indexOf('#p=') === 0) openPostById(h.slice(3));
  else if(h.indexOf('#t=') === 0){ const t = h.slice(3).toUpperCase(); if(validTk(t)) setTicker(t); }
  else if(h === '#notifs') openNotifsView();
  else if(h.indexOf('#u=') === 0){ const u = h.slice(3); if(/^[0-9a-f-]{36}$/i.test(u)) openProfile(u, ''); }
  else if(h === '#leaders') openLeadersView();
  else if(h === '#admin') openAdminView();
  else if(h.indexOf('#search=') === 0){ try{ openSearchView(decodeURIComponent(h.slice(8))); }catch(e){} }
  else if(h.indexOf('#compose=') === 0){
    try{
      const q = new URLSearchParams(h.slice(1)), text = (q.get('compose') || '').slice(0, MAX_POST), s = q.get('s');
      if(text){ ckPendingCompose = { text: text, s: s }; history.replaceState(null, '', location.pathname); if(signedIn()) applyPendingCompose(); else openSignin(); }
    }catch(e){}
  }
}
(function(){
  try{
    const ref = new URLSearchParams(location.search).get('ref');
    if(ref){ localStorage.setItem('ck_ref', ref.slice(0, 40)); if(typeof trackEvent === 'function') trackEvent('invite_visit', 'cockpit', ref.slice(0, 40)); }
  }catch(e){}
  refreshNotifs(); checkAdmin(); loadSideLeaders(); triggerScoring(); routeHashV2(); maybeOnboard();
  setInterval(function(){ if(signedIn() && document.visibilityState === 'visible') refreshNotifs(); }, 45000);
  setInterval(checkNewPosts, 30000);
})();
