import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { register } from '../skills/agent-atlas/scripts/register.ts'
import { readBindings } from '../server/threads.ts'

async function fixture(t:import('node:test').TestContext) {
  const directory:string = await mkdtemp(join(tmpdir(),'atlas-reg-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  const file:string = join(directory,'atlas.json')
  const self:string = 'mcp:launch:'+'9'.repeat(64)
  const old:string = randomUUID()
  const states = new Map<string,object>()
  const inspect = async (id:string) => ({
    threadId:id,title:id,model:'test',status:'completed',pendingRequestCount:0,activeRunId:null,
    parentThreadId:null,relationshipToParent:null,archived:false,settled:false,snoozed:false,...states.get(id)
  })
  const options = {directory,project:'atlas',streams:['main','skin'],stream:'skin',self,inspect}
  return {file,self,old,states,options}
}

test('空位注册、重复调用、接续确认和历史保留',async t=>{
  const {file,old,options} = await fixture(t)
  const stage = {stage:'M1',threadId:randomUUID(),stream:'skin'}
  await writeFile(file,JSON.stringify([stage]))
  const result = await register({...options,self:old})
  assert.equal(result.action,'registered')
  assert.deepEqual(result.routes?.map(r=>r.status),['unbound','completed'])
  const before:string = await readFile(file,'utf8')
  assert.equal((await register({...options,self:old})).action,'unchanged')
  assert.equal((await register(options)).action,'confirm')
  await assert.rejects(register({...options,replace:randomUUID()}),/已变化/)
  assert.equal(await readFile(file,'utf8'),before)
  assert.equal((await register({...options,replace:old})).action,'replaced')
  const rows = await readBindings(file)
  assert.deepEqual(rows.find(r=>r.stage==='M1'),stage)
  assert.equal(rows.find(r=>r.threadId===old)?.past,true)
  assert.deepEqual(rows.filter(r=>r.stage===null&&!r.past).map(r=>r.threadId),[options.self])
})

test('拒绝子 Agent、忙碌对话、待审批、缺失身份及跨工作线重复占位',async t=>{
  const {file,self,old,states,options} = await fixture(t)
  await assert.rejects(register({...options,self:undefined}),/缺少/)
  await assert.rejects(register({...options,stream:'other'}),/不存在/)
  states.set(self,{parentThreadId:old,relationshipToParent:'subagent'})
  await assert.rejects(register(options),/独立主对话/)
  states.clear()
  await register({...options,self:old})
  const before:string = await readFile(file,'utf8')
  await assert.rejects(register({...options,stream:'main',self:old}),/其他工作线/)
  for (const busy of [{status:'running'},{activeRunId:'run'},{pendingRequestCount:1},
    {pendingBackgroundTasks:[{}]},{status:'waiting'},{snoozed:true},{archived:true}]) {
    states.set(old,busy)
    await assert.rejects(register({...options,replace:old}),/已保留绑定/)
  }
  assert.equal(await readFile(file,'utf8'),before)
})

test('仅探测不落盘，并发时不覆盖别人的注册',async t=>{
  const {options,file,old} = await fixture(t)
  const probe = await register({...options,stream:undefined})
  assert.equal(probe.action,'probe')
  await assert.rejects(readFile(file),{code:'ENOENT'})
  const attempts = await Promise.allSettled([register(options),register({...options,self:old})])
  assert.equal(attempts.filter(r=>r.status==='fulfilled' && r.value.action==='registered').length,1)
  assert.equal((await readBindings(file)).length,1)
})
