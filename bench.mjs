import {createServer} from 'vite'
import {chromium} from 'playwright'
const server=await createServer({server:{host:'127.0.0.1',port:0,open:false},plugins:[{name:'bench',configureServer(s){s.middlewares.use((req,res,next)=>{if(req.url.startsWith('/stockfish-18'))req.url='/dist'+req.url;if(req.url==='/bench'){res.setHeader('Content-Type','text/html');return res.end('<title>Rook benchmark</title>')}next()})}}]})
await server.listen()
const browser=await chromium.launch({channel:'msedge'})
try{
const p=await browser.newPage()
await p.goto(server.resolvedUrls.local[0]+'bench')
console.log(await p.evaluate(async()=>{
const {Chess}=await import('/node_modules/chess.js/dist/esm/chess.js')
const {analyze}=await import('/baseline.ts'),{search}=await import('/search.ts')
const c=new Chess();c.loadPgn('1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6')
const moves=c.history({verbose:true}),data=[]
let nodes=0,count=0
const Native=Worker
window.Worker=class extends Native{constructor(url){super(url);let last=0;this.addEventListener('message',e=>{const hit=String(e.data).match(/ nodes (\d+)/);if(hit)last=+hit[1];if(String(e.data).startsWith('bestmove')){nodes+=last;count++}})}}
let ref,stored
for(const mode of ['before','after','before-repeat','after-repeat','saved','verified']){
nodes=count=0;let result
const start=performance.now(),args=[moves,10,new AbortController().signal,(s)=>result=s]
if(mode.startsWith('before'))await analyze(...args)
else await search(...args,mode==='saved'?stored:[],undefined,false,mode==='verified')
if(mode==='after')stored=result
ref??=result
data.push({mode,ms:Math.round(performance.now()-start),nodes,count,positions:result.length,matching:result.filter((x,i)=>x.line[0]===ref[i].line[0]).length,meanDiff:Math.round(result.reduce((sum,x,i)=>sum+Math.abs(x.cp-ref[i].cp),0)/result.length)})
}
return data
}))
}finally{await browser.close();await server.close()}
