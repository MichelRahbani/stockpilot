// Leave or delete a Bullpen league. Shared by the website's "My Leagues" list and the Bullpen app.
// Same rules as the league page: leaving hands the commissioner role to the longest-standing member,
// and only the commissioner can delete a league (after typing its name).
(function(){
  var U='https://xkfxofcmrmpazfjviatq.supabase.co', K='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhrZnhvZmNtcm1wYXpmanZpYXRxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgzNzE5MDcsImV4cCI6MjA5Mzk0NzkwN30.DiO5Xo-gh-t_gq_IuSiqXlwX6_LIw3YvZgugknz1o_Q';
  async function token(){
    try{ if(window.BPA) { var t=await BPA.fresh(); if(t) return t; } }catch(e){}
    return localStorage.getItem('supabase_token') || K;
  }
  async function call(method, path, body){
    var t=await token();
    var r=await fetch(U+'/rest/v1/'+path,{method:method,headers:{apikey:K,Authorization:'Bearer '+t,'Content-Type':'application/json',Prefer:'return=representation'},body:body?JSON.stringify(body):undefined});
    var d=null; try{ d=await r.json(); }catch(e){}
    return {ok:r.ok,data:d};
  }
  function forget(code){
    try{ if(localStorage.getItem('bullpen_my_league')===code){ ['bullpen_my_league','bullpen_my_member_id','bullpen_my_name'].forEach(function(k){localStorage.removeItem(k);}); } }catch(e){}
  }
  window.BPL = {
    // returns 'left', 'cancelled' or an error message starting with 'error:'
    leave: async function(code, memberId, myName, leagueName){
      var lg=await call('GET','bullpen_leagues?code=eq.'+encodeURIComponent(code)+'&select=commissioner_name');
      var mem=await call('GET','bullpen_members?league_code=eq.'+encodeURIComponent(code)+'&select=id,name,joined_at');
      var members=Array.isArray(mem.data)?mem.data:[];
      var isCommish=!!(lg.data&&lg.data[0]&&lg.data[0].commissioner_name===myName);
      var others=members.filter(function(m){return String(m.id)!==String(memberId);});
      var msg=isCommish&&others.length
        ? 'You are the commissioner of "'+leagueName+'". Leaving hands the commissioner role to the next member. Leave this league?'
        : 'Leave "'+leagueName+'"? Your team and picks are removed. This cannot be undone.';
      if(!confirm(msg)) return 'cancelled';
      var del=await call('DELETE','bullpen_members?id=eq.'+encodeURIComponent(memberId));
      if(!del.ok) return 'error: could not leave the league. Try again.';
      if(isCommish&&others.length){
        others.sort(function(a,b){return new Date(a.joined_at)-new Date(b.joined_at);});
        await call('PATCH','bullpen_leagues?code=eq.'+encodeURIComponent(code),{commissioner_name:others[0].name});
      }
      forget(code);
      return 'left';
    },
    // returns 'deleted', 'cancelled' or 'error: ...'
    remove: async function(code, leagueName){
      var typed=prompt('This permanently deletes "'+leagueName+'" and every member\'s team. This cannot be undone.\n\nType the league name to confirm:');
      if(typed===null) return 'cancelled';
      if(typed.trim()!==leagueName) return 'error: that name did not match, so nothing was deleted.';
      var a=await call('DELETE','bullpen_members?league_code=eq.'+encodeURIComponent(code));
      var b=await call('DELETE','bullpen_leagues?code=eq.'+encodeURIComponent(code));
      if(!b.ok) return 'error: could not delete the league. Only the commissioner can delete it.';
      forget(code);
      return 'deleted';
    }
  };
})();
