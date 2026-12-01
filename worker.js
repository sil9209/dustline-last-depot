function json(body,status=200) {
  return Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
function nameOf(value) {
  if(typeof value!=='string' || !value.trim() || Array.from(value.trim()).length>16) fail('닉네임을 1~16자로 입력해 주세요.');
  return value.trim();
}
function reply(state, actor, rev, room, includeToken=false) {
  const data=view(state,actor,rev,room);
  return json(includeToken?{...data,token:state.players[actor].token}:data);
}
async function route(request,env) {
  const url=new URL(request.url);
  if(request.method==='GET' && url.pathname==='/') {
    return new Response(page,{headers:{
      'Content-Type':'text/html;charset=UTF-8',
      'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'self'; script-src 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'"
    }});
  }
  if(request.method==='GET' && url.pathname==='/cards.webp' && art) {
    return new Response(Uint8Array.from(atob(art),x=>x.charCodeAt(0)),{headers:{'Content-Type':'image/webp','Cache-Control':'public,max-age=3600'}});
  }
  if(request.method==='GET' && url.pathname==='/train.webp') {
    return new Response(Uint8Array.from(atob(train),byte=>byte.charCodeAt(0)),{
      headers:{'Content-Type':'image/webp','Cache-Control':'public,max-age=3600','X-Content-Type-Options':'nosniff'}
    });
  }
  if(request.method==='GET' && url.pathname==='/logo.webp') {
    return new Response(Uint8Array.from(atob(logo),byte=>byte.charCodeAt(0)),{
      headers:{'Content-Type':'image/webp','Cache-Control':'public,max-age=3600','X-Content-Type-Options':'nosniff'}
    });
  }
  if(!url.pathname.startsWith('/api/')) fail('페이지를 찾을 수 없습니다.',404);
  const db=env.DB;
  if(!db) fail('게임 서버가 아직 연결되지 않았습니다.',503);
  const writing=request.method==='POST';
  if(!writing && request.method!=='GET') fail('지원하지 않는 요청입니다.',405);
  let body={};
  if(writing) {
    if(request.headers.get('Origin') && request.headers.get('Origin')!==url.origin) fail('다른 사이트에서 보낸 요청입니다.',403);
    const reader=request.body?.getReader();
    const decoder=new TextDecoder();
    let data='', bytes=0;
    if(reader) {
      for(;;) {
        const {value,done}=await reader.read();
        if(done) break;
        bytes+=value.byteLength;
        if(bytes>4096) { await reader.cancel(); fail('요청이 너무 큽니다.',413); }
        data+=decoder.decode(value,{stream:true});
      }
    }
    try { body=JSON.parse(data+decoder.decode()); } catch { fail('요청을 읽을 수 없습니다.'); }
    if(!body || typeof body!=='object') fail('요청을 읽을 수 없습니다.');
  }
  const now=Date.now();
  if(url.pathname==='/api/rooms' && !writing) {
    const result=await db.prepare(`SELECT id,
      json_extract(state,'$.players[0].name') AS name,
      json_array_length(state,'$.players') AS count
      FROM rooms WHERE updated>=? AND json_extract(state,'$.listed')=1
      AND json_extract(state,'$.phase')='lobby' AND json_array_length(state,'$.players')<7
      ORDER BY updated DESC LIMIT 30`).bind(now-TTL).all();
    return json({rooms:result.results});
  }
  if(url.pathname==='/api/rooms' && writing) {
    const room=crypto.randomUUID();
    const state={phase:'lobby', listed:body.listed===true,players:[seat(nameOf(body.name))], log:[]};
    await db.prepare('INSERT INTO rooms (id,rev,state,updated) VALUES (?,0,?,?)').bind(room,JSON.stringify(state),now).run();
    await db.prepare('DELETE FROM rooms WHERE updated < ?').bind(now-TTL).run();
    return reply(state,0,0,room,true);
  }
  const path=/^\/api\/rooms\/([a-f0-9-]{36})(\/join)?$/.exec(url.pathname);
  if(!path) fail('방을 찾을 수 없습니다.',404);
  const [,room,joining]=path;
  const row=await db.prepare('SELECT rev,state FROM rooms WHERE id=? AND updated>=?').bind(room,now-TTL).first();
  if(!row) fail('방이 만료됐거나 주소가 잘못됐습니다.',404);
  const state=JSON.parse(row.state);
  const token=request.headers.get('Authorization')?.replace(/^Bearer /,'');
  let actor=state.players.findIndex(p=>!p.bot && p.token===token);
  if(joining && writing) {
    if(actor>=0) return reply(state,actor,row.rev,room,true);
    if(state.phase!=='lobby') fail('이미 시작한 방입니다.',409);
    if(state.players.length>=7) fail('빈자리가 없습니다.',409);
    actor=state.players.length;
    state.players.push(seat(nameOf(body.name)));
  } else {
    if(actor<0) fail('입장한 플레이어만 게임을 볼 수 있습니다.',401);
    if(!writing && !joining) return reply(state,actor,row.rev,room);
    if(!writing) fail('지원하지 않는 요청입니다.',405);
    if(body.rev!==row.rev) fail('방 상태가 바뀌었습니다. 다시 선택해 주세요.',409);
    action(state,actor,body);
  }
  const result=await db.prepare('UPDATE rooms SET rev=rev+1,state=?,updated=? WHERE id=? AND rev=?').bind(JSON.stringify(state),now,room,row.rev).run();
  if(result.meta.changes!==1) fail('방 상태가 바뀌었습니다. 한 번 더 시도해 주세요.',409);
  if(!joining && body.action==='leave') return json({left:true});
  return reply(state,actor,row.rev+1,room,!!joining);
}
export default {
  async fetch(request,env) {
    try { return await route(request,env); }
    catch(error) {
      if(error.status) return json({error:error.message},error.status);
      console.error(error);
      return json({error:'게임 서버에 문제가 생겼습니다. 다시 시도해 주세요.'},500);
    }
  }
};
