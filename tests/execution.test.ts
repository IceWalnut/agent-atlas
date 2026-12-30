import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readiness, type Task } from '../src/roadmap.ts'
import { threadStore } from '../server/threads.ts'
import { forStage, threadIdFrom, threadInfo } from '../src/thread-types.ts'

function node(id: string, dependsOn: string[] = [], status: Task['status'] = 'planned'): Task {
  return {id,title:id,dependsOn,status}
}
test('三个并行分支等待验收，汇合只列出未通过的前置项', () => {
  const plan: Task[] = [node('P1',[],'implemented'), ...['P2','P3','P4'].map(id => node(id,['P1'])), node('P5',['P2','P3','P4'])]
  assert.equal(readiness(plan).get('P2')?.status,'waiting')
  plan[0].status = 'validated'
  assert.deepEqual([...readiness(plan)].filter(([,v]) => v.status === 'ready').map(([id]) => id),['P2','P3','P4'])
  plan[1].status = 'validated'
  plan[2].status = 'blocked'
  assert.deepEqual(readiness(plan).get('P5')?.waitingFor,['P3','P4'])
  assert.equal(readiness(plan).get('P3')?.status,'blocked')
  assert.equal(plan[3].status,'planned')
  assert.equal(readiness([node('child')], ['P0']).get('child')?.status,'waiting')
  assert.equal(readiness([node('child')]).get('child')?.status,'ready')
})
test('只接受 T3 链接或 UUID，元数据移除多余字段', () => {
  const id: string = randomUUID()
  for (const url of [id,'t3-thread://v2/local/'+id,'https://app.t3.codes/threads/local/'+id]) assert.equal(threadIdFrom(url),id)
  assert.throws(() => threadIdFrom('https://example.org/'+id))
  assert.throws(() => threadIdFrom('--help'))
  assert.ok(!('messages' in threadInfo.parse({threadId:id,title:'demo',status:'idle',model:'test',messages:['private']})))
})
test('绑定持久化、按项目隔离，离线仍能解除关联', async t => {
  const dir: string = await mkdtemp(join(tmpdir(),'atlas-bind-'))
  t.after(() => rm(dir,{recursive:true,force:true}))
  const store = threadStore(dir, async threadId => ({threadId,title:'demo',model:'test',status:'running',pendingRequestCount:0,archived:false}))
  const edit = {stage:'P1',threadId:randomUUID(),remove:false}
  await store('atlas', edit)
  assert.equal((await store('atlas',edit)).length,1)
  assert.equal((await store(randomUUID())).length,0)
  const offline = threadStore(dir,async () => { throw Error('offline') })
  assert.ok((await offline('atlas'))[0].error)
  assert.equal((await offline('atlas',{...edit,remove:true})).length,0)
})
test('主对话交接保留历史，单独绑定优先，解绑恢复继承', async t => {
  const dir: string = await mkdtemp(join(tmpdir(),'atlas-main-'))
  t.after(() => rm(dir,{recursive:true,force:true}))
  const calls: string[] = []
  const store = () => threadStore(dir,async threadId => {
    calls.push(threadId)
    return {threadId,title:threadId,model:'test',status:'running',pendingRequestCount:0,archived:false}
  })
  const update = store()
  const first = {stage:null,threadId:randomUUID(),remove:false}
  const next = {...first,threadId:randomUUID()}
  const assigned = {...first,stage:'P2',threadId:randomUUID()}
  await update('atlas',first)
  await update('atlas',assigned)
  await update('atlas',next)
  calls.length = 0
  const rows = await store()('atlas')
  assert.equal(rows.filter(row => row.past).length,1)
  assert.ok(!calls.includes(first.threadId))
  assert.equal(forStage(rows,'P1')[0].threadId,next.threadId)
  assert.equal(forStage(rows,'P2')[0].threadId,assigned.threadId)
  const reset = await update('atlas',{...assigned,remove:true})
  assert.equal(forStage(reset,'P2')[0].threadId,next.threadId)
  assert.equal(forStage(await update('atlas',{...next,remove:true}),'P1').length,0)
})

test('更换专项主对话保留主线与各自历史，不把运行状态传播到其他工作线',async t => {
  const dir:string = await mkdtemp(join(tmpdir(),'atlas-stream-binding-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const update = threadStore(dir,async threadId => ({threadId,title:threadId,model:'test',status:'running',pendingRequestCount:0,archived:false}))
  const legacy = {stage:null,threadId:randomUUID(),remove:false}
  const skin = {...legacy,stream:'skin',threadId:randomUUID()}
  await update('atlas',legacy)
  await update('atlas',skin)
  const replacement = {...skin,threadId:randomUUID()}
  const rows = await update('atlas',replacement)
  assert.equal(forStage(rows,'main/M1')[0].threadId,legacy.threadId)
  assert.equal(forStage(rows,'skin/M1')[0].threadId,replacement.threadId)
  assert.equal(forStage(rows,'other/M1').length,0)
  assert.deepEqual(rows.filter(row => row.past).map(row => row.threadId),[skin.threadId])
  const removed = await update('atlas',{...replacement,remove:true})
  assert.equal(forStage(removed,'skin/M1').length,0)
  assert.equal(forStage(removed,'main/M1').length,1)
})

test('T3 自动创建的对话支持原始和编码链接，拒绝伪造后缀',()=>{
  const id:string = 'mcp:launch:'+'a'.repeat(64)
  const link:string = 'https://app.t3.codes/threads/local/'+encodeURIComponent(id)
  for (const value of [id,link,'t3-thread://v2/local/'+id]) assert.equal(threadIdFrom(value),id)
  assert.equal(threadInfo.parse({threadId:id,link,title:'probe',status:'idle',model:'test'}).threadId,id)
  for (const value of [id+'0',id.slice(0,-1),link+'%2Fextra','mcp:launch:--help']) assert.throws(()=>threadIdFrom(value))
})
