import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { readRoadmap } from '../src/roadmap.ts'

const executable:string = resolve('skills/agent-atlas/scripts/atlas.ts')
const fixture = `# existing record
project: Demo
goal: test
next: start
stages:
  - id: A
    title: test
    outcome: test
    acceptance: test
    status: in_progress
    dependsOn: []
    tasks:
      - {id: A.1, title: collect, status: planned}
    reviews:
      - {at: 2026-12-29T01:00:00.000Z, author: human, decision: comment, checked: [], comment: keep, revision: old}
`

test('Skill 在其他工作目录中预览、保护验收历史、写入并拒绝过期版本', async t => {
  const root:string = await mkdtemp(join(tmpdir(),'atlas skill-'))
  t.after(() => rm(root,{recursive:true,force:true}))
  const path:string = join(root,'.atlas/roadmap.yaml')
  await mkdir(join(root,'.atlas'))
  await writeFile(path,fixture)
  await writeFile(join(root,'demo.md'),'# Example')
  function run(command:string,...args:string[]):string {
    return execFileSync(process.execPath,[executable,command,root,...args],{cwd:tmpdir(),encoding:'utf8',stdio:'pipe'})
  }
  const version:string = JSON.parse(run('check')).revision
  const target = {project:'Demo',stage:'A',revision:version}
  const changes:string = JSON.stringify({...target,status:'needs_review',note:'检查结果',next:'review',
    tasks:[{id:'A.1',status:'implemented'}],addArtifacts:[{title:'报告',type:'markdown',path:'demo.md'}]})
  assert.equal(JSON.parse(run('sync',changes)).preview,true)
  for (const patch of [{status:'validated'},{reviews:[]},{project:'Other',note:'bad'},
    {tasks:[{id:'A.1',status:'validated'}]},{status:'blocked'},
    {addArtifacts:[{title:'bad',type:'markdown',path:'../test.md'}]}]) {
    assert.throws(() => run('sync',JSON.stringify({...target,...patch}),'--apply'))
  }
  assert.equal(await readFile(path,'utf8'),fixture)
  const result = JSON.parse(run('sync',changes,'--apply'))
  const updated:string = await readFile(path,'utf8')
  const stage = readRoadmap(updated).stages[0]
  assert.equal(stage.status,'needs_review')
  assert.equal(stage.tasks?.[0].status,'implemented')
  assert.equal(stage.artifacts?.[0].path,'demo.md')
  assert.deepEqual(stage.reviews,readRoadmap(fixture).stages[0].reviews)
  assert.equal(JSON.parse(run('check')).revision,result.revision)
  assert.throws(() => run('sync',changes,'--apply'),/版本不一致/)
  assert.equal(await readFile(path,'utf8'),updated)
})
