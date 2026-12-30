import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { research } from '../server/research.ts'
import { metrics } from '../src/research.ts'
import { readiness } from '../src/roadmap.ts'

const header = '| 编号 | 子树 / 交付项 | 优先级 | 直接前置 | 进度 | 验收标准 |\n|---|---|---|---|---|---|\n'
test('研发任务跨分支解析、更新和校验，区分原型与签收',async t=>{
  const root:string = await mkdtemp(join(tmpdir(),'atlas-tasks-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  await mkdir(join(root,'.atlas'))
  await mkdir(join(root,'docs'))
  const line = {id:'main',filename:'.atlas/roadmap.yaml',source:JSON.stringify({project:'P',goal:'G',next:'N',
    stages:['M1','M2'].map(id=>({id,title:id,status:'planned',dependsOn:[],acceptance:'test',outcome:'test'}))})}
  const load = () => research(root,line)
  assert.equal(await load(),null)
  const config = {groups:['A','B'].map(id=>({id,name:id,file:'docs/'+id+'.md',milestones:['M1']})),overrides:{B1:['M1','M2']}}
  await writeFile(join(root,'.atlas/tasks.yaml'),JSON.stringify(config))
  const set = (row:string)=>writeFile(join(root,'docs/A.md'),header+row)
  await set('| A1 | sample | P0 | — | [原型已测](../proof.md) | check |')
  await writeFile(join(root,'docs/B.md'),header+'| B1 | test | P1 | A1 | 待办 | result |')
  const tasks = (await load())!
  assert.deepEqual(metrics(tasks),{branches:2,tasks:2,links:1,cross:1})
  assert.deepEqual(tasks[1].milestones,['M1','M2'])
  assert.equal(tasks[0].evidence,'proof.md')
  assert.equal(readiness(tasks).get('B1')?.status,'waiting')
  await set('| A1 | sample | P0 | — | [通过](../proof.md) | check |')
  assert.equal(readiness((await load())!).get('B1')?.status,'ready')
  for (const [id,dep,status] of [['A1','B1','待办'],['A1','X','待办'],['B1','—','待办'],['A1','—','通过'],['A1','—','unknown']]) {
    await set('| '+id+' | work | P0 | '+dep+' | '+status+' | check |')
    await assert.rejects(load())
  }
  config.groups[0].file='../outside.md'
  await writeFile(join(root,'.atlas/tasks.yaml'),JSON.stringify(config))
  await assert.rejects(load(),/非法/)
})
