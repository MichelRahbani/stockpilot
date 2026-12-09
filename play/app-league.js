// Bullpen app mode for bullpen-league.html: app header, bottom tabs, and a Players tab.
// All league logic (scoring, matchups, swaps, trades, chat) still comes from the page itself.
(function(){
  var ICON={
    team:'<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.9 3.1-7 7-7s7 3.1 7 7"/>',
    match:'<path d="M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4"/>',
    players:'<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    league:'<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H4v2a3 3 0 0 0 4 2.8M16 6h4v2a3 3 0 0 1-4 2.8M12 13v4M8.5 20h7"/>'
  };
  var TABS=[['team','My Team'],['match','Matchup'],['players','Players'],['league','League']];
  var KEY={team:'team',match:'matchup',players:'players',league:'league'};
  var tab=(location.hash||'').replace('#','')||'matchup';
  if(['team','matchup','players','league'].indexOf(tab)<0) tab='matchup';
  var $=function(i){return document.getElementById(i);};
  function svg(d){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';}

  // Tag each existing block with the tab it belongs to.
  function tag(el,t){ if(el) el.setAttribute('data-ap',t); }
  function closestCard(id){ var e=$(id); return e?e.closest('.card'):null; }
  function tagAll(){
    tag(document.querySelector('.season-bar'),'matchup');
    tag($('weeklyRecapBanner'),'matchup'); tag($('h2hCard'),'matchup'); tag(closestCard('leaderboard'),'matchup'); tag($('weeklyHistoryCard'),'matchup');
    tag($('seasonStandingsBar'),'league'); tag($('discussionCard'),'league'); tag(document.querySelector('.invite-card'),'league'); tag(closestCard('memberList'),'league');
    tag(closestCard('rosterBody'),'team'); tag($('tradesCard'),'team');
  }
  function showTab(){
    document.querySelectorAll('[data-ap]').forEach(function(el){ el.classList.toggle('ap-off', el.getAttribute('data-ap')!==tab); });
  }
  function applyTab(){
    showTab();
    document.querySelectorAll('#apTabs button').forEach(function(b){ b.classList.toggle('on', KEY[b.dataset.k]===tab); });
    try{ history.replaceState(null,'',location.pathname+location.search+'#'+tab); }catch(e){}
    window.scrollTo(0,0);
    if(tab==='players') renderPlayers();
  }
  function build(){
    var meta=document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]'); if(meta) meta.content='black-translucent';
    var tc=document.querySelector('meta[name="theme-color"]'); if(tc) tc.content='#080c10';
    var am=document.querySelector('meta[name="apple-mobile-web-app-title"]'); if(am) am.content='Bullpen';
    var head=document.createElement('header'); head.id='apHead';
    head.innerHTML='<a href="/play/leagues.html" aria-label="Back to my leagues"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></a><div class="t"><b id="apTitle">League</b><span id="apSub"></span></div><button class="rules" onclick="showLeagueRules()">Rules</button>';
    document.body.insertBefore(head,document.body.firstChild);
    var bar=document.createElement('nav'); bar.id='apTabs'; bar.setAttribute('aria-label','League tabs');
    bar.innerHTML=TABS.map(function(t){return '<button data-k="'+t[0]+'">'+svg(ICON[t[0]])+t[1]+'</button>';}).join('');
    document.body.appendChild(bar);
    bar.addEventListener('click',function(e){ var b=e.target.closest('button'); if(!b) return; tab=KEY[b.dataset.k]; applyTab(); });
    var pl=document.createElement('section'); pl.id='apPlayers'; pl.setAttribute('data-ap','players');
    var page=document.querySelector('.page'); page.insertBefore(pl,page.firstChild);
  }
  function syncHeader(){
    var n=$('leagueName'), i=$('leagueInfo'), w=$('statWeek');
    if(n&&n.textContent) $('apTitle').textContent=n.textContent;
    var sub=[]; if(w&&w.textContent&&w.textContent!=='—') sub.push('Week '+w.textContent.replace(/^W/i,''));
    if(i&&i.textContent) sub.push(i.textContent.split('·').slice(-1)[0].trim().replace(/^Head-to-Head$/i,'Head to head'));
        $('apSub').textContent=sub.join(' · ');
  }

  // ---- Players tab: browse by sector or search, tap + to start a free agency pickup ----
  var LISTS={
    all:['NVDA','AAPL','MSFT','AMZN','GOOGL','META','TSLA','AMD','PLTR','NFLX','COIN','LLY'],
    tech:['NVDA','AAPL','MSFT','AMD','AVGO','ORCL','CRM','PLTR','ADBE','INTC'],
    health:['LLY','UNH','JNJ','ABBV','MRK','PFE','ISRG','TMO','AMGN','ABT'],
    finance:['JPM','V','MA','GS','BAC','COIN','MS','AXP','BLK','SCHW'],
    energy:['XOM','CVX','COP','SLB','OXY','EOG','MPC','PSX'],
    consumer:['AMZN','TSLA','COST','WMT','HD','NKE','MCD','SBUX','TGT','LOW'],
    comm:['GOOGL','META','NFLX','DIS','TMUS','VZ','T','CMCSA']
  };
  var CHIPS=[['all','All'],['tech','Tech'],['health','Health'],['finance','Finance'],['energy','Energy'],['consumer','Consumer'],['comm','Media']];
  var plState={chip:'all',q:'',rows:[],loading:false,seq:0};
  function esc(s){var d=document.createElement('div');d.textContent=s==null?'':s;return d.innerHTML;}
  function me(){ return (typeof myMember!=='undefined'&&myMember)?myMember:null; }
  function lg(){ return (typeof league!=='undefined'&&league)?league:null; }
  function mine(){ var m=me(); return new Set(((m&&m.starters)||[]).concat((m&&m.bench)||[])); }
  async function quotes(syms){
    var r=await fetch(BACKEND+'/api/quotes?symbols='+encodeURIComponent(syms.join(',')));
    var d=await r.json(); return (d&&d.quoteResponse&&d.quoteResponse.result)||[];
  }
  async function loadRows(){
    var seq=++plState.seq; plState.loading=true; paintRows();
    try{
      var syms, names={};
      if(plState.q){
        var r=await fetch(BACKEND+'/api/search?q='+encodeURIComponent(plState.q)); var d=await r.json();
        var res=((d&&d.quotes)||[]).filter(function(x){return x.quoteType==='EQUITY'||x.quoteType==='ETF';}).slice(0,10);
        res.forEach(function(x){names[x.symbol]=x.shortname||x.longname||x.symbol;}); syms=res.map(function(x){return x.symbol;});
      } else syms=LISTS[plState.chip];
      var have=mine(); syms=syms.filter(function(s){return !have.has(s);});
      var q=syms.length?await quotes(syms):[]; if(seq!==plState.seq) return;
      var by={}; q.forEach(function(x){by[x.symbol]=x;});
      plState.rows=syms.filter(function(s){return by[s];}).map(function(s){var x=by[s];return {t:s,name:names[s]||x.shortName||x.longName||s,px:x.regularMarketPrice,chg:x.regularMarketChangePercent||0};});
    }catch(e){ plState.rows=null; }
    plState.loading=false; paintRows();
  }
  function paintRows(){
    var box=$('apRows'); if(!box) return;
    if(plState.loading){ box.innerHTML='<div class="empty">Loading...</div>'; return; }
    if(plState.rows===null){ box.innerHTML='<div class="empty">Could not load stocks. Check your connection.</div>'; return; }
    if(!plState.rows.length){ box.innerHTML='<div class="empty">No stocks found. Try another search.</div>'; return; }
    box.innerHTML=plState.rows.map(function(r){
      var up=r.chg>=0;
      return '<div class="row"><div class="tk">'+esc(r.t.slice(0,5))+'</div><div class="nm"><b>'+esc(r.name)+'</b><span>'+(r.px!=null?'$'+Number(r.px).toFixed(2)+' · ':'')+'<i style="font-style:normal;color:'+(up?'#00e676':'#ff5252')+'">'+(up?'+':'')+r.chg.toFixed(2)+'%</i> today</span></div><button class="add" aria-label="Add '+esc(r.t)+'" data-t="'+esc(r.t)+'" data-n="'+esc(r.name).replace(/"/g,'')+'">+</button></div>';
    }).join('');
  }
  function renderPlayers(){
    var el=$('apPlayers'); if(!el) return;
    if(!el.dataset.built){
      el.dataset.built='1';
      el.innerHTML='<div class="srch"><input id="apQ" type="search" placeholder="Search a ticker or company" enterkeyhint="search" autocomplete="off"><button class="go" id="apGo">Search</button></div>'
        +'<div class="chips" id="apChips">'+CHIPS.map(function(c){return '<button data-c="'+c[0]+'"'+(c[0]==='all'?' class="on"':'')+'>'+c[1]+'</button>';}).join('')+'</div>'
        +'<div class="moves" id="apMoves"></div><div id="apRows"></div>';
      $('apGo').onclick=function(){ plState.q=$('apQ').value.trim(); loadRows(); };
      $('apQ').addEventListener('keydown',function(e){ if(e.key==='Enter'){ plState.q=$('apQ').value.trim(); loadRows(); } });
      $('apChips').addEventListener('click',function(e){ var b=e.target.closest('button'); if(!b) return; plState.chip=b.dataset.c; plState.q=''; $('apQ').value=''; document.querySelectorAll('#apChips button').forEach(function(x){x.classList.toggle('on',x===b);}); loadRows(); });
      $('apRows').addEventListener('click',function(e){ var b=e.target.closest('.add'); if(b) pick(b.dataset.t,b.dataset.n); });
    }
    var m=me(); var left=m?(m.fa_moves==null?2:m.fa_moves):null;
    $('apMoves').textContent=left==null?'Join this league to add players.':'Free agency moves left this week: '+left;
    loadRows();
  }
  function pick(t,name){
    if(!me()){ showToast('Join this league first','err'); return; }
    if(lg()&&lg().format==='nfl'&&isSoldOut(t)){ showToast(t+' is fully owned in this league','err'); return; }
    faDropTicker=null; openFA();
    faPickup={ticker:t,name:name};
    var res=$('faResults'); if(res) res.innerHTML='<div class="trade-slot sel"><span class="t-ticker">'+esc(t)+'</span><span class="t-name">'+esc(name)+'</span></div>';
    var b=$('confirmFABtn'); if(b) b.disabled=true;
  }

  function init(){
    build(); tagAll(); syncHeader(); applyTab();
    var obs=new MutationObserver(function(){ syncHeader(); });
    ['leagueName','leagueInfo','statWeek'].forEach(function(id){ var e=$(id); if(e) obs.observe(e,{childList:true,characterData:true,subtree:true}); });
    window.addEventListener('hashchange',function(){ var h=location.hash.replace('#',''); if(['team','matchup','players','league'].indexOf(h)>=0&&h!==tab){ tab=h; applyTab(); } });
    // Cards the page builds later (like the trades card) still need their tab.
    setTimeout(function(){ tagAll(); showTab(); },1500); setTimeout(function(){ tagAll(); showTab(); },4000);
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init); else init();
})();
