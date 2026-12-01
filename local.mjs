import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {existsSync, readFileSync} from 'node:fs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import worker from './dist/server/index.js';

const filename='dustline-local.sqlite';
const fresh=!existsSync(filename);
const sqlite=new DatabaseSync(filename);
if(fresh) sqlite.exec(readFileSync('drizzle/0000_rooms.sql','utf8'));
const DB={prepare:sql=>({bind:(...args)=>({
  first:()=>sqlite.prepare(sql).get(...args),
  all:()=>({results:sqlite.prepare(sql).all(...args)}),
  run:()=>({meta:sqlite.prepare(sql).run(...args)})
})})};
const port=Number(process.env.PORT||8787);
const external=process.env.RENDER_EXTERNAL_URL;
const base=external||'http://127.0.0.1:'+port;
createServer(async (req,res)=>{
  try {
    const body=req.method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{};
    const request=new Request(base+req.url,{method:req.method,headers:req.headers,...body});
    const response=await worker.fetch(request,{DB});
    res.writeHead(response.status,Object.fromEntries(response.headers));
    if(response.body) await pipeline(Readable.fromWeb(response.body),res);
    else res.end();
  } catch {
    if(res.headersSent) res.destroy();
    else res.writeHead(500).end();
  }
}).listen(port,external?'0.0.0.0':'127.0.0.1',()=>console.log(base));
