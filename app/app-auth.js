// Bullpen app session helper. The main site keeps only a one-hour access token, which would sign people out of an app
// every hour, so the app also keeps the refresh token and renews the session quietly.
(function(){
  var URL_='https://xkfxofcmrmpazfjviatq.supabase.co', KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhrZnhvZmNtcm1wYXpmanZpYXRxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgzNzE5MDcsImV4cCI6MjA5Mzk0NzkwN30.DiO5Xo-gh-t_gq_IuSiqXlwX6_LIw3YvZgugknz1o_Q';
  function expOf(t){ try{ var b=t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'); while(b.length%4) b+='='; return JSON.parse(atob(b)).exp*1000; }catch(e){ return 0; } }
  function subOf(t){ try{ var b=t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'); while(b.length%4) b+='='; return JSON.parse(atob(b)).sub||''; }catch(e){ return ''; } }
  function store(d){ if(d && d.access_token){ localStorage.setItem('supabase_token', d.access_token); if(d.refresh_token) localStorage.setItem('bp_refresh', d.refresh_token); return d.access_token; } return null; }
  function needsRefresh(){ var t=localStorage.getItem('supabase_token'); return !(t && expOf(t)-Date.now() > 120000); }
  window.BPA = {
    URL: URL_, KEY: KEY,
    uid: function(){ var t=localStorage.getItem('supabase_token'); return t ? subOf(t) : ''; },
    store: store,
    fresh: async function(){
      if(!needsRefresh()) return localStorage.getItem('supabase_token');
      var r=localStorage.getItem('bp_refresh'); if(!r) return null;
      try{
        var res=await fetch(URL_+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{'Content-Type':'application/json',apikey:KEY},body:JSON.stringify({refresh_token:r})});
        var d=await res.json(); return store(d);
      }catch(e){ return null; }
    },
    freshSync: function(){
      if(!needsRefresh()) return;
      var r=localStorage.getItem('bp_refresh'); if(!r) return;
      try{
        var x=new XMLHttpRequest(); x.open('POST',URL_+'/auth/v1/token?grant_type=refresh_token',false);
        x.setRequestHeader('Content-Type','application/json'); x.setRequestHeader('apikey',KEY); x.send(JSON.stringify({refresh_token:r}));
        if(x.status===200) store(JSON.parse(x.responseText));
      }catch(e){}
    },
    signedIn: function(){ return !!localStorage.getItem('supabase_token') && (!needsRefresh() || !!localStorage.getItem('bp_refresh')); },
    signOut: function(){ ['supabase_token','bp_refresh','supabase_email','supabase_name','bullpen_my_league','bullpen_my_name','bullpen_my_member_id'].forEach(function(k){ localStorage.removeItem(k); }); sessionStorage.removeItem('bp_app'); },
    post: async function(table, body){
      var t=(await BPA.fresh())||KEY;
      var r=await fetch(URL_+'/rest/v1/'+table,{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+t,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify(body)});
      var d=await r.json().catch(function(){return null;});
      if(!r.ok) throw new Error((d&&(d.message||d.error))||'Request failed');
      return d;
    },
    get: async function(path){
      var t=(await BPA.fresh())||KEY;
      var r=await fetch(URL_+'/rest/v1/'+path,{headers:{apikey:KEY,Authorization:'Bearer '+t}}); return r.json();
    }
  };
  setInterval(function(){ BPA.fresh(); }, 40*60*1000);
})();
