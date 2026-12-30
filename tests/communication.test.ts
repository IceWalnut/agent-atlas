import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { endpoints, routeMode } from '../skills/agent-communication/scripts/protocol.ts'

const sender:string = 'mcp:launch:'+'b'.repeat(64)
const receiver:string = randomUUID()
const bindings = [{threadId:sender,stage:null},{threadId:receiver,stage:null,stream:'skin'}]
const state = {status:'completed',archived:false,snoozed:false,settled:false,activeRunId:null,pendingRequestCount:0}

test('只向当前工作线主对话投递，按状态与紧急程度选择方式',()=>{
  assert.equal(endpoints([...bindings,{...bindings[1],past:true}],sender,'skin').target,receiver)
  assert.throws(()=>endpoints(bindings,sender,'main'))
  assert.throws(()=>endpoints([...bindings,bindings[0]],sender,'skin'))
  assert.equal(routeMode(state,'normal'),'auto')
  const running = {...state,status:'running',activeRunId:'run'}
  assert.equal(routeMode(running,'urgent'),'steer')
  assert.equal(routeMode(running,'normal'),'queue')
  for (const change of [{archived:true},{snoozed:true},{settled:true},{pendingRequestCount:1},
    {status:'waiting'},{blockedOnThreadWait:true},{activeRunId:null},{status:'unknown'}]) {
    assert.equal(routeMode({...running,...change},'urgent'),'hold')
  }
  assert.equal(routeMode({},'urgent'),'hold')
})

test('隔离的双向三轮交接，拒绝冒领、重复消息、无限追问和通知回声',t=>{
  const home:string = mkdtempSync(join(tmpdir(),'atlas-comm-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const dir:string = join(home,'.config/agent-atlas/threads')
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,'atlas.json'),JSON.stringify(bindings))
  writeFileSync(join(home,'t3'),`#!/bin/sh
[ "$1 $2 $4 $5 $6" = "thread show --messages 0 --json" ] || exit 7
printf '{"thread":{"threadId":"%s",${JSON.stringify(state).slice(1)}}' "$3"
`,{mode:0o700})
  const file:string = resolve('skills/agent-communication/scripts/communication.ts')
  function run(cmd:string,...args:string[]) {
    return JSON.parse(execFileSync(process.execPath,[file,cmd,'atlas',...args],{
      env:{...process.env,HOME:home,PATH:home},cwd:home,encoding:'utf8',stdio:'pipe'}))
  }
  const draft = (id:string,kind:string,replyTo?:string) => JSON.stringify({id,kind,to:kind==='reply'?'main':'skin',summary:'test',replyTo})
  function deliver(id:string,from:string,to:string,kind:string,replyTo?:string):void {
    const msg = run('prepare',from,draft(id,kind,replyTo))
    assert.equal(msg.threadId,to)
    assert.equal(msg.mode,'auto')
    run('sent',from,id,JSON.stringify({delivery:'started',runId:'run',messageId:id,threadId:to,read:false}))
    assert.throws(()=>run('receive',to,id,to))
    run('receive',to,id,from)
    assert.throws(()=>run('receive',to,id,from))
    run('decide',to,id,JSON.stringify({decision:'MERGE',reason:'same data'}))
  }
  for(let i:number=1;i<=3;i++){
    deliver('q'+i,sender,receiver,'question',i>1?'a'+(i-1):undefined)
    assert.throws(()=>run('finish',receiver,'q'+i))
    deliver('a'+i,receiver,sender,'reply','q'+i)
    run('finish',receiver,'q'+i)
  }
  assert.throws(()=>run('prepare',sender,draft('q4','question','a3')),/三轮/)
  assert.throws(()=>run('prepare',sender,draft('q1','question')),/重复/)
  deliver('info',sender,receiver,'notice')
  assert.throws(()=>run('prepare',receiver,draft('echo','reply','info')),/不自动/)
  run('finish',receiver,'info')
  assert.equal(run('history').length,7)
})
