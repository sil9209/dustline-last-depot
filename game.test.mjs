import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import worker from './dist/server/index.js';

test('independent seats, private hands, concurrency, wraparound range, bots and rematch', async()=>{
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(readFileSync('drizzle/0000_rooms.sql','utf8'));
  const DB={prepare:sql=>({bind:(...args)=>({
    first:()=>sqlite.prepare(sql).get(...args),
    all:()=>({results:sqlite.prepare(sql).all(...args)}),
    run:()=>({meta:sqlite.prepare(sql).run(...args)})
  })})};
  async function call(path='',body,token,status=200) {
    const response=await worker.fetch(new Request('https://game.test/api/rooms'+path,{
      method:body?'POST':'GET',
      headers:token?{Authorization:'Bearer '+token}:{},
      body:body?JSON.stringify(body):undefined
    }),{DB});
    const data=await response.json();
    assert.equal(response.status,status,JSON.stringify(data));
    return data;
  }
  const host=await call('',{name:'주인'});
  const room='/'+host.room;
  const guest=await call(room+'/join',{name:'손님'});
  const third=await call(room+'/join',{name:'세 번째'});
  await call(room,undefined,undefined,401);
  await call(room,{action:'bot',rev:guest.rev},host.token,409);
  await call(room,{action:'start',rev:third.rev},guest.token,403);
  const lobby=await call(room,{action:'bot',rev:third.rev},host.token);
  const start=await call(room,{action:'start',rev:lobby.rev},host.token);
  const guestView=await call(room,undefined,guest.token);
  assert.equal(guestView.me,1);
  assert.equal(guestView.hand.length,4);
  assert.equal(guestView.players[0].hand,undefined);
  assert.equal(guestView.players[0].token,undefined);
  assert.equal(start.players[3].distance,1);
  assert.equal(start.players[2].distance,2);
  await call(room,{action:'play',index:0,target:2,rev:start.rev},host.token,400);
  const attack=await call(room,{action:'play',index:0,target:3,rev:start.rev},host.token);
  assert.equal(attack.players[3].hp,3);
  assert.deepEqual(attack.events[0],{id:1,actor:0,target:3,type:'flare',key:'hp',before:4,after:3,cargoLoss:1});
  const transfer=await call(room,{action:'play',index:0,rev:attack.rev},host.token);
  assert.equal(transfer.players[0].cargo,2);
  assert.deepEqual((await call(room,undefined,guest.token)).events,transfer.events);
  const tokens=[host.token,guest.token,third.token];
  let state=transfer;
  for(let i=0;i<36;i++) {
    assert.equal(state.phase,'game');
    state=await call(room,{action:'end',rev:state.rev},tokens[state.turn]);
  }
  assert.equal(state.phase,'done');
  assert.ok(state.winners.length);
  const replay=await call(room,{action:'start',rev:state.rev},host.token);
  assert.equal(replay.round,1);
  assert.equal(replay.players[0].cargo,1);
  assert.deepEqual(await call(room,{action:'leave',rev:replay.rev},host.token),{left:true});
  await call(room,undefined,host.token,401);
  const afterLeave=await call(room,undefined,guest.token);
  assert.equal(afterLeave.host,1);
  assert.equal(afterLeave.turn,1);
  assert.equal(afterLeave.players[0].bot,true);
  const newRoom=await call('',{name:'방장'});
  const newPath='/'+newRoom.room;
  const successor=await call(newPath+'/join',{name:'친구'});
  await call(newPath,{action:'leave',rev:successor.rev},newRoom.token);
  const moved=await call(newPath,undefined,successor.token);
  assert.equal(moved.me,0);
  assert.equal(moved.host,0);
  assert.equal(moved.players.length,1);
  const visible=await call('',{name:'공개 방장',listed:true});
  const listing=await call('');
  assert.deepEqual(listing.rooms,[{id:visible.room,name:'공개 방장',count:1}]);
});
