const CARDS = {
  flare: {name:'신호탄', text:'사거리 안 상대의 화물 1개를 떨어뜨립니다.'},
  cargo: {name:'폐화물 회수', text:'선로에 떨어진 화물 1개를 가져옵니다.'},
  scope: {name:'망원경', text:'내 사거리를 1 늘립니다. 최대 3.'},
  water: {name:'수통', text:'내 체력을 1 회복합니다. 최대 4.'},
  papers: {name:'운송 계약', text:'카드 2장을 뽑습니다.'},
  lamp: {name:'차단등', text:'다음 공격을 한 번 막습니다.'}
};
const TYPES = Object.keys(CARDS);
const TTL = 48*60*60*1000;
const LIMIT = 12;
const fail = (message, status=400) => { throw Object.assign(new Error(message), {status}); };
const seat = (name, bot=false) => ({
  name, bot, token:crypto.randomUUID(), hand:[], hp:4, cargo:1, range:1, guard:false
});

function note(state, line) {
  state.log.push(line);
  if(state.log.length>12) state.log.shift();
}
function dist(state, a, b) {
  const count = state.players.length;
  const diff = Math.abs(a-b);
  return Math.min(diff, count-diff);
}
function score(player) {
  return player.cargo*10 + player.hp;
}
function draw(player, count) {
  while(count-- > 0 && player.hand.length < 7) {
    const coin = crypto.getRandomValues(new Uint32Array(1))[0];
    player.hand.push(TYPES[coin % TYPES.length]);
  }
}
function start(state) {
  if(state.players.length < 2) fail('두 자리 이상 채워 주세요.');
  state.phase='game';
  state.turn=0;
  state.round=1;
  state.used=0;
  state.pool=state.players.length;
  state.winners=[];
  for(const p of state.players) {
    Object.assign(p, {hand:['flare','cargo'], hp:4, cargo:1, range:1, guard:false});
    draw(p, 2);
  }
  note(state, '마지막 화물 열차가 도착했습니다.');
}
function end(state) {
  if(state.turn === state.players.length-1 && state.round===LIMIT) {
    state.phase='done';
    const high=Math.max(...state.players.map(score));
    state.winners=state.players.flatMap((p,i)=>score(p)===high?[i]:[]);
    return;
  }
  state.turn=(state.turn+1)%state.players.length;
  if(state.turn===0) {
    state.round++;
    if(state.round%3===0) {
      state.pool++;
      note(state,'선로에 추가 화물 1개가 도착했습니다.');
    }
  }
  state.used=0;
  draw(state.players[state.turn],1);
}
function eligible(state, actor, type, target) {
  const p=state.players[actor];
  switch(type) {
    case 'flare': return Number.isInteger(target) && target!==actor && !!state.players[target] && dist(state,actor,target)<=p.range;
    case 'cargo': return state.pool>0;
    case 'scope': return p.range<3;
    case 'water': return p.hp<4;
    case 'papers': return true;
    case 'lamp': return !p.guard;
    default: return false;
  }
}
function play(state, actor, index, target) {
  const p=state.players[actor];
  const type=p.hand[index];
  if(!Number.isInteger(index) || state.used>=2 || !eligible(state,actor,type,target)) fail('지금은 그 카드를 사용할 수 없습니다.');
  const affected=type==='flare'?target:actor;
  const player=state.players[affected];
  const key={flare:player.guard?'guard':'hp',cargo:'cargo',scope:'range',water:'hp',papers:'hand',lamp:'guard'}[type];
  const value=()=>key==='hand'?player.hand.length:player[key];
  p.hand.splice(index,1);
  const before=value();
  const cargoBefore=player.cargo;
  state.used++;
  note(state,p.name+' · '+CARDS[type].name);
  switch(type) {
    case 'flare': {
      const q=state.players[target];
      if(q.guard) {
        q.guard=false;
        note(state,q.name+'의 차단등이 공격을 막았습니다.');
        break;
      }
      if(q.cargo>0) {
        q.cargo--;
        state.pool++;
      }
      q.hp=Math.max(0,q.hp-1);
      note(state,q.name+' 좌석에 신호탄이 떨어졌습니다.');
      break;
    }
    case 'cargo': state.pool--; p.cargo++; break;
    case 'scope': p.range++; break;
    case 'water': p.hp++; break;
    case 'papers': draw(p,2); break;
    case 'lamp': p.guard=true; break;
  }
  const events=state.events??=[];
  events.push({id:(events.at(-1)?.id??0)+1,actor,target:affected,type,key,before,after:value(),cargoLoss:cargoBefore-player.cargo});
  if(events.length>32) events.shift();
}
function runBots(state) {
  while(state.phase==='game' && state.players[state.turn].bot) {
    const actor=state.turn;
    const p=state.players[actor];
    for(let n=0; n<2; n++) {
      const candidates=state.players.map((q,i)=>({q,i})).filter(({i})=>eligible(state,actor,'flare',i));
      candidates.sort((a,b)=>score(b.q)-score(a.q));
      const target=candidates[0]?.i;
      const priority=['cargo','flare','lamp','scope','papers','water'];
      const type=priority.find(k=>p.hand.includes(k)&&eligible(state,actor,k,target));
      if(!type) break;
      play(state,actor,p.hand.indexOf(type),target);
    }
    end(state);
  }
}
function action(state, actor, body) {
  if(body.action==='leave') {
    if(state.phase==='lobby') state.players.splice(actor,1);
    else Object.assign(state.players[actor],{bot:true,token:null});
    if(hostIndex(state)<0) state.phase='closed';
    else if(state.phase==='game') runBots(state);
    return;
  }
  if(state.phase==='lobby' || state.phase==='done') {
    if(actor!==hostIndex(state)) fail('방장만 설정할 수 있습니다.',403);
    if(body.action==='start') {
      start(state);
      return runBots(state);
    }
    if(state.phase==='lobby' && body.action==='bot' && state.players.length<7) {
      const names=new Set(state.players.filter(p=>p.bot).map(p=>botName(p.name)));
      let number=1;
      while(names.has('AI '+number)) number++;
      state.players.push(seat('AI '+number,true));
      return;
    }
    if(state.phase==='lobby' && body.action==='remove' && Number.isInteger(body.target) && state.players[body.target]?.bot) {
      state.players.splice(body.target,1);
      return;
    }
    fail('현재 상태에서는 이 동작을 할 수 없습니다.');
  }
  if(state.turn!==actor) fail('아직 내 차례가 아닙니다.',409);
  if(body.action==='play') play(state,actor,body.index,body.target);
  else if(body.action==='end') end(state);
  else fail('알 수 없는 동작입니다.');
  runBots(state);
}
function botName(name) {
  return name.replace(/^자동 플레이 /,'AI ');
}
function hostIndex(state) {
  return state.players.findIndex(p=>!p.bot);
}
function view(state, actor, rev, room) {
  return {
    room, rev, me:actor, host:hostIndex(state), phase:state.phase, turn:state.turn, round:state.round,
    used:state.used, pool:state.pool, winners:state.winners, log:state.log,
    hand:state.players[actor].hand, events:state.events??[],
    players:state.players.map((p,i)=>({
      name:p.bot?botName(p.name):p.name, bot:p.bot, hp:p.hp, cargo:p.cargo, range:p.range,
      guard:p.guard, cards:p.hand.length, distance:dist(state,actor,i)
    }))
  };
}
