import { execFileSync } from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readRoadmap, stageStates, taskStates } from '../src/roadmap.ts'
import { workspace, compose } from '../server/workstreams.ts'
import { reviewState, saveReview } from '../server/reviews.ts'
import { snapshot } from '../server/projects.ts'

const manifest = 'project: Demo\ngoal: Test\nstreams: [{id: main, name: Main}, {id: skin, name: Skin}]'
const handoff = {from:'skin/M1',to:'main/M1',kind:'hard',title:'Deliver'}
const data = JSON.stringify({project:'Demo',goal:'Goal',next:'Next',stages:[
  {id:'M1',title:'First',status:'implemented',dependsOn:[],outcome:'package',acceptance:'check',evidence:'report',
    tasks:[{id:'A',title:'Use',status:'planned'},{id:'B',title:'Prepare',status:'planned'}]}
]})
const lines = ['main','skin'].map(id => ({id,filename:id,source:data}))
test('新增工作线尚未落盘时保留已有路线图，保护强依赖并自动恢复',async t => {
  const root:string = await mkdtemp(join(tmpdir(),'atlas-pending-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const dir:string = join(root,'.atlas')
  await mkdir(dir)
  await writeFile(join(dir,'roadmap.yaml'),data)
  await writeFile(join(dir,'project.yaml'),manifest)
  await writeFile(join(dir,'dependencies.yaml'),JSON.stringify([{...handoff,kind:'soft'}]))
  const partial = await snapshot(root,'',true)
  assert.match(partial.warnings[0],/skin\/roadmap.yaml/)
  assert.equal(readRoadmap(partial.roadmap!).stages[0].status,'implemented')
  const state = await reviewState(root,'main/M1')
  await assert.rejects(saveReview(root,{stage:'main/M1',revision:state.revision,decision:'approve',checked:[0],comment:''}),/尚未创建/)
  await writeFile(join(dir,'dependencies.yaml'),JSON.stringify([handoff]))
  assert.equal(readRoadmap((await snapshot(root,'',true)).roadmap!).stages[0].status,'blocked')
  assert.equal(await readFile(join(dir,'roadmap.yaml'),'utf8'),data)
  await mkdir(join(dir,'workstreams/skin'),{recursive:true})
  await writeFile(join(dir,'workstreams/skin/roadmap.yaml'),data)
  const full = await snapshot(root,'',true)
  assert.deepEqual(full.warnings,[])
  assert.deepEqual(readRoadmap(full.roadmap!).stages[0].dependsOn,['skin/M1'])
})
test('同名里程碑按工作线隔离，接口参考不阻断，硬交接检查引用与循环', () => {
  const soft = readRoadmap(compose(manifest,JSON.stringify([{...handoff,kind:'soft'}]),lines))
  assert.deepEqual(soft.stages[0].dependsOn,[])
  assert.throws(() => compose(manifest,JSON.stringify([handoff,{...handoff,from:handoff.to,to:handoff.from}]),lines),/循环/)
  assert.throws(() => compose(manifest,JSON.stringify([{...handoff,toTask:'missing'}]),lines),/无效/)
  const plan = readRoadmap(compose(manifest,JSON.stringify([{...handoff,toTask:'A'}]),lines))
  assert.deepEqual(stageStates(plan).get('main/M1')?.waitingFor,[])
  const tasks = taskStates(plan,plan.stages[0],[])
  assert.deepEqual(tasks.get('A')?.waitingFor,['skin/M1'])
  assert.equal(tasks.get('B')?.status,'ready')
})
test('跨线验收只写一个源文件，交接前禁止越过依赖，单线无需迁移',async t => {
  const root:string = await mkdtemp(join(tmpdir(),'atlas-streams-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const dir:string = join(root,'.atlas')
  await mkdir(join(dir,'workstreams/skin'),{recursive:true})
  await writeFile(join(dir,'roadmap.yaml'),data)
  assert.equal((await workspace(root)).roadmap,data)
  await writeFile(join(dir,'workstreams/skin/roadmap.yaml'),data)
  await writeFile(join(dir,'project.yaml'),manifest)
  await writeFile(join(dir,'dependencies.yaml'),JSON.stringify([handoff]))
  const approve = async (stage:string) => saveReview(root,{stage,revision:(await reviewState(root,stage)).revision,
    checked:[0],comment:'OK',decision:'approve'})
  await assert.rejects(approve('main/M1'),/前置/)
  const result = readRoadmap(await approve('skin/M1'))
  assert.equal(result.stages[1].status,'validated')
  assert.equal(await readFile(join(dir,'roadmap.yaml'),'utf8'),data)
  await approve('main/M1')
  await assert.rejects(reviewState(root,'../M1'))
  await assert.rejects(reviewState(root,'M1'))
})

test('Skill 必须选线，重复编号只更新目标工作线',async t => {
  const root:string = await mkdtemp(join(tmpdir(),'atlas-skill-lines-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const dir:string = join(root,'.atlas')
  await mkdir(join(dir,'workstreams/skin'),{recursive:true})
  await writeFile(join(dir,'roadmap.yaml'),data)
  await writeFile(join(dir,'workstreams/skin/roadmap.yaml'),data)
  await writeFile(join(dir,'project.yaml'),manifest)
  const run = (name:string,...args:string[]):string => execFileSync(process.execPath,
    ['skills/agent-atlas/scripts/atlas.ts',name,root,...args],{encoding:'utf8',stdio:'pipe'})
  const {revision} = JSON.parse(run('check','--stream','skin'))
  const patch:string = JSON.stringify({project:'Demo',stage:'M1',revision,next:'new goal'})
  assert.throws(()=>run('sync',patch,'--apply'),/必须指定/)
  assert.throws(()=>run('sync','--stream','main',patch,'--apply'),/版本/)
  run('sync','--stream','skin',patch,'--apply')
  assert.equal(await readFile(join(dir,'roadmap.yaml'),'utf8'),data)
  assert.equal(JSON.parse(run('check','--stream','skin')).next,'new goal')
})
