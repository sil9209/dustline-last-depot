const $=id=>document.getElementById(id);
const cards={
  flare:['신호탄','사거리 안 상대의 화물과 체력을 1 줄임'],
  cargo:['폐화물 회수','선로에서 화물 1개 획득'],
  scope:['망원경','사거리 +1 · 최대 3'],
  water:['수통','체력 +1 · 최대 4'],
  papers:['운송 계약','카드 2장 뽑기'],
  lamp:['차단등','다음 공격 1회 방어']
};
const params=new URLSearchParams(location.search);
let room=params.get('room')||'';
const storage=key=>'dustline:'+key;
let token=room?localStorage.getItem(storage(room)):'';
let state, selected=-1, busy=false, polling=false, messageTimer;
let eventQueue=[], showing=false;
let directoryVersion;
const popup=element('aside','move-popup');
popup.setAttribute('role','status');
popup.setAttribute('aria-live','polite');
popup.hidden=true;
document.body.append(popup);
const invite=()=>location.origin+'/?room='+encodeURIComponent(room);
const tabTitle=()=>{
  $('entryTitle').textContent=room?'초대받은 방':'마지막 화물 열차';
  $('enter').textContent=room?'방 입장':'새 방 만들기';
  $('listingOption').hidden=!!room;
  $('roomDirectory').hidden=!!room;
  $('lobbyBack').hidden=!room;
};
async function refreshDirectory() {
  if(room||state||busy) return;
  try {
    const data=await api('');
    if(room||state||busy) return;
    const version=JSON.stringify(data.rooms);
    if(version===directoryVersion) {
      $('roomStatus').textContent=data.rooms.length?'':'지금은 참가 가능한 공개 방이 없습니다.';
      return;
    }
    directoryVersion=version;
    const entries=data.rooms.map(item=>{
      const row=element('li');
      const link=element('a','room-link');
      link.href='/?room='+encodeURIComponent(item.id);
      const image=element('img');
      image.src='/train.webp';
      image.alt='';
      image.loading='lazy';
      link.append(image,element('strong','',item.name+' 님의 방'),element('span','',item.count+'/7명 · 입장'));
      row.append(link);
      return row;
    });
    $('roomList').replaceChildren(...entries);
    $('roomStatus').textContent=entries.length?'':'지금은 참가 가능한 공개 방이 없습니다.';
  } catch {
    $('roomStatus').textContent='방 목록을 불러오지 못했습니다.';
  }
}
function say(message,persist=false) {
  clearTimeout(messageTimer);
  $('message').textContent=message;
  if(!persist) messageTimer=setTimeout(()=>$('message').textContent='',4000);
}
async function api(path, body) {
  const response=await fetch('/api/rooms'+path,{
    method:body?'POST':'GET',
    cache:'no-store',
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},
    body:body?JSON.stringify(body):undefined
  });
  const data=await response.json().catch(()=>({error:'서버에 연결할 수 없습니다.'}));
  if(!response.ok) throw Object.assign(new Error(data.error),{status:response.status});
  return data;
}
function element(name,css,text) {
  const node=document.createElement(name);
  if(css) node.className=css;
  if(text!==undefined) node.textContent=text;
  return node;
}
function drawTable() {
  const s=state;
  const mine=s.players[s.me];
  const playing=s.phase==='game';
  const myTurn=playing&&s.turn===s.me;
  const lobby=s.phase==='lobby';
  const isHost=s.me===s.host;
  $('entry').hidden=true;
  $('game').hidden=false;
  $('lobby').hidden=!lobby;
  $('handPanel').hidden=!playing;
  $('copy').hidden=!lobby;
  $('info').textContent=s.players.length+' / 7명';
  $('lobbyText').textContent=isHost?'친구를 초대하거나 AI로 자리를 채워 주세요.':'방장이 게임을 시작하기를 기다리는 중';
  $('bot').hidden=!isHost;
  $('bot').disabled=s.players.length>=7;
  $('start').hidden=!isHost;
  $('start').disabled=s.players.length<2;
  $('round').textContent=lobby?'대기실':s.phase==='done'?'결과':s.round+' / 12 라운드';
  $('pool').textContent=lobby?'화물 집결지':s.phase==='done'?'게임 종료':'선로 화물 '+s.pool;
  $('turn').textContent='';
  if(playing) $('turn').textContent=myTurn?'내 차례':s.players[s.turn].name+'의 차례';
  if(s.phase==='done') {
    $('turn').replaceChildren(element('span','',s.winners.map(i=>s.players[i].name).join(', ')+' 승리'));
    if(isHost) {
      const again=element('button','primary','다시 시작');
      again.onclick=()=>send('start');
      $('turn').append(document.createElement('br'),again);
    }
  }

  const nodes=s.players.map((player,i)=>{
    const turn=playing&&i===s.turn;
    const canAim=myTurn&&s.hand[selected]==='flare'&&i!==s.me&&player.distance<=mine.range;
    const angle=((i-s.me+s.players.length)%s.players.length)*Math.PI*2/s.players.length;
    const spot=element('div','seat'+(i===s.me?' mine':'')+(turn?' active':'')+(canAim?' target':''));
    spot.dataset.seat=i;
    spot.style.left=50+37*Math.sin(angle)+'%';
    spot.style.top=50+39*Math.cos(angle)+'%';
    const name=player.name+(i===s.me?' · 나':'');
    spot.append(element('b','',name));
    spot.firstChild.title=name;
    if(!lobby) {
      spot.append(element('span','','화물 '+player.cargo+' · 체력 '+player.hp));
      const range=i===s.me?'사거리 '+mine.range:'거리 '+player.distance;
      spot.append(element('span','',range+(player.guard?' · 방어':'')+' · 패 '+player.cards));
    } else spot.append(element('span','',i===s.host?'방장':player.bot?'AI':'참가자'));
    if(canAim) {
      const aim=element('button','','선택');
      aim.setAttribute('aria-label',player.name+' 공격');
      aim.onclick=()=>send('play',{index:selected,target:i});
      spot.append(aim);
    }
    if(lobby&&isHost&&player.bot) {
      const remove=element('button','remove','제거');
      remove.setAttribute('aria-label',player.name+' 제거');
      remove.onclick=()=>send('remove',{target:i});
      spot.append(remove);
    }
    return spot;
  });
  $('seats').replaceChildren(...nodes);

  $('end').disabled=!myTurn;
  $('hint').textContent=!myTurn?'차례를 기다리는 중':selected>=0?'강조된 좌석을 선택하세요.':'남은 카드 사용 '+(2-s.used)+'회';
  const active=document.activeElement?.dataset?.card;
  const hand=s.hand.map((type,i)=>{
    const card=element('button','card');
    card.type='button';
    card.dataset.card=i;
    card.setAttribute('aria-pressed',String(i===selected));
    const canPlay={flare:true,cargo:s.pool>0,scope:mine.range<3,water:mine.hp<4,papers:true,lamp:!mine.guard};
    card.disabled=!myTurn||s.used>=2||!canPlay[type];
    card.append(element('div','art '+type),element('strong','',cards[type][0]),element('small','',cards[type][1]));
    card.onclick=()=>{
      if(type==='flare') {
        selected=selected===i?-1:i;
        drawTable();
      } else send('play',{index:i});
    };
    return card;
  });
  $('hand').replaceChildren(...hand);
  if(active!==undefined&&hand[active]&&!hand[active].disabled) hand[active].focus({preventScroll:true});
  $('log').replaceChildren(...(s.log||[]).map(line=>element('li','',line)));
}
function showMove() {
  if(showing||!eventQueue.length) return;
  const move=eventQueue.shift();
  const {type,key,before,after,cargoLoss}=move;
  const title=move.actorName+' · '+cards[type][0];
  const labels={hp:'체력',cargo:'화물',range:'사거리',hand:'카드 획득'};
  const change=after-before;
  let detail=key==='guard'
    ? type==='flare'?'차단등으로 공격 방어':'다음 공격 1회 방어'
    : key==='hand'?'카드 +'+change+'장'
    : labels[key]+' '+before+' → '+after;
  if(type==='flare') detail=move.targetName+' · '+detail+(cargoLoss?' · 화물 −'+cargoLoss:'');
  popup.className='move-popup move-'+type;
  popup.replaceChildren(element('div','art '+type),element('strong','',title),element('span','',detail));
  popup.hidden=false;
  showing=true;
  const seat=document.querySelector('[data-seat="'+move.target+'"]');
  const mark=key==='guard'?'방어':labels[key]+' '+(change>0?'+':'')+change;
  const delta=element('span','move-delta move-'+type,mark);
  if(seat) {
    seat.append(delta);
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const color=type==='flare'&&key!=='guard'?'#df6854':type==='water'?'#8ff1ac':'#edbb70';
      seat.animate([{boxShadow:'0 0 0 2px '+color},{boxShadow:'0 0 19px 8px '+color},{boxShadow:'0 0 0 0 transparent'}],{duration:900});
    }
  }
  setTimeout(()=>{
    delta.remove();
    popup.hidden=true;
    showing=false;
    showMove();
  }, eventQueue.length>2?760:1450);
}
function accept(data) {
  if(data.token) {
    token=data.token;
    room=data.room;
    localStorage.setItem(storage(room),token);
    history.replaceState(null,'',invite());
  }
  if(state&&data.rev<=state.rev) return;
  if(state) {
    const last=state.events?.at(-1)?.id??0;
    eventQueue.push(...(data.events??[]).filter(move=>move.id>last).map(move=>({
      ...move, actorName:data.players[move.actor].name, targetName:data.players[move.target].name
    })));
    eventQueue=eventQueue.slice(-12);
  }
  selected=-1;
  state=data;
  drawTable();
  showMove();
}
async function refresh() {
  if(!room||!token||busy||polling) return;
  const requestedRoom=room;
  const requestedToken=token;
  polling=true;
  try {
    const data=await api('/'+requestedRoom);
    if(room===requestedRoom&&token===requestedToken) accept(data);
  }
  catch(error) {
    if(room!==requestedRoom||token!==requestedToken) return;
    if(error.status===401||error.status===404) {
      localStorage.removeItem(storage(room));
      token='';
      state=undefined;
      $('entry').hidden=false;
      $('game').hidden=true;
    }
    say(error.message);
  } finally { polling=false; }
}
async function send(action,extra) {
  if(busy||!state) return;
  busy=true;
  try { accept(await api('/'+room,{action,rev:state.rev,...extra})); }
  catch(error) { say(error.message); }
  finally { busy=false; }
}
$('entryForm').onsubmit=async event=>{
  event.preventDefault();
  if(busy) return;
  busy=true;
  $('enter').disabled=true;
  try { accept(await api(room?'/'+room+'/join':'',{name:$('name').value,listed:$('listed').checked})); }
  catch(error) { say(error.message); }
  finally { busy=false; $('enter').disabled=false; }
};
$('copy').onclick=async()=>{
  try { await navigator.clipboard.writeText(invite()); say('초대 링크를 복사했습니다.'); }
  catch { say(invite(),true); }
};
$('bot').onclick=()=>send('bot');
$('start').onclick=()=>send('start');
$('end').onclick=()=>send('end');
async function leaveRoom(create) {
  if(busy||!state) return;
  if(state.phase==='game'&&!confirm('나가면 AI가 내 자리를 이어서 플레이합니다. 방을 나갈까요?')) return;
  busy=true;
  const departingRoom=room;
  const name=state.players[state.me].name;
  try {
    await api('/'+room,{action:'leave',rev:state.rev});
    localStorage.removeItem(storage(room));
    room='';
    token='';
    state=undefined;
    eventQueue=[];
    popup.hidden=true;
    history.replaceState(null,'','/');
    $('game').hidden=true;
    $('entry').hidden=false;
    $('name').value=name;
    tabTitle();
    if(create) {
      accept(await api('',{name,listed:$('listed').checked}));
      say('새 방을 만들었습니다.');
    } else say('방에서 나왔습니다.');
  } catch(error) {
    if(room!==departingRoom) $('name').focus();
    say(error.message);
  } finally { busy=false; if(!room) refreshDirectory(); }
}
$('leave').onclick=()=>leaveRoom(false);
$('newRoom').onclick=()=>leaveRoom(true);
$('rules').onclick=()=>$('help').showModal();
tabTitle();
refresh();
refreshDirectory();
setInterval(refresh,1500);
setInterval(refreshDirectory,7000);
