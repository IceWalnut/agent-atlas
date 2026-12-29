import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readRoadmap, readiness } from '../src/roadmap.ts'
import { saveReview, reviewState, artifactBytes } from '../server/reviews.ts'

const source = `# keep this comment
project: Demo
goal: test
next: review
stages:
  - id: A
    title: first
    status: implemented
    dependsOn: []
    outcome: demo
    acceptance: check
    checklist: [one, two]
    artifacts:
      - { title: document, type: markdown, path: doc.md }
    assessments:
      - { reviewer: Art Director, summary: looks good, evidence: doc.md }
  - id: B
    title: second
    status: needs_review
    note: verify B
    dependsOn: [A]
    outcome: demo
    acceptance: check
  - id: C
    title: third
    status: planned
    dependsOn: [A]
    outcome: demo
    acceptance: check
`
async function fixture(t: import('node:test').TestContext) {
  const root: string = await mkdtemp(join(tmpdir(),'atlas-review-'))
  t.after(() => rm(root,{recursive:true,force:true}))
  await mkdir(join(root,'.atlas'))
  const path: string = join(root,'.atlas/roadmap.yaml')
  await writeFile(path,source)
  await writeFile(join(root,'doc.md'),'hello')
  const state = await reviewState(root,'A')
  const action = {stage:'A', decision:'approve', revision:state.revision, comment:'', checked:[0,1]}
  return {root,path,action}
}
test('评审意见独立于验收，前置条件和清单通过后才解锁', async t => {
  const {root,path,action} = await fixture(t)
  const b = await reviewState(root,'B')
  assert.equal(readiness(b.plan.stages).get('C')?.status,'waiting')
  await assert.rejects(saveReview(root,{...action,stage:'B',revision:b.revision}),/前置/)
  await assert.rejects(saveReview(root,{...action,checked:[0,0]}),/所有验收/)
  assert.equal(await readFile(path,'utf8'),source)
  const updated: string = await saveReview(root,action)
  assert.match(updated,/keep this comment/)
  const plan = readRoadmap(updated)
  assert.equal(plan.stages[0].status,'validated')
  assert.equal(plan.stages[0].assessments?.length,1)
  assert.equal(plan.stages[0].reviews?.[0].author,'human')
  assert.equal(readiness(plan.stages).get('C')?.status,'ready')
  await assert.rejects(saveReview(root,action),/变更/)
})
test('评价不改状态，返工要求理由，保留两次历史', async t => {
  const {root,action} = await fixture(t)
  await assert.rejects(saveReview(root,{...action,decision:'rework'}),/意见/)
  await saveReview(root,{...action,decision:'comment',comment:'looks good'})
  const next = await reviewState(root,'A')
  assert.equal(next.stage.status,'implemented')
  const updated = readRoadmap(await saveReview(root,{...action,decision:'rework',comment:'check again',revision:next.revision}))
  assert.equal(updated.stages[0].status,'rework')
  assert.equal(updated.stages[0].reviews?.length,2)
})
test('材料更新、越界、缺失和符号链接均不得误批', async t => {
  const {root,action,path} = await fixture(t)
  assert.equal((await artifactBytes(root,'A',0,action.revision)).bytes.toString(),'hello')
  await writeFile(join(root,'doc.md'),'updated content')
  await assert.rejects(saveReview(root,action),/变更/)
  await symlink(join(root,'doc.md'),join(root,'link.md'))
  for (const file of ['../doc.md','missing.md','link.md','/.env']) {
    await writeFile(path,source.replace('path: doc.md','path: '+file))
    const {revision} = await reviewState(root,'A')
    await assert.rejects(artifactBytes(root,'A',0,revision))
    await assert.rejects(saveReview(root,{...action,revision}),/材料不可用/)
  }
})

test('大 HTML 保持为可下载的验收附件，不做页内预览', async t => {
  const {root,path} = await fixture(t)
  await writeFile(path,source.replace('type: markdown, path: doc.md','type: html, path: report.html'))
  const bytes: Buffer = Buffer.alloc(2097153,32)
  await writeFile(join(root,'report.html'),bytes)
  const {revision} = await reviewState(root,'A')
  const report = await artifactBytes(root,'A',0,revision)
  assert.equal(report.downloadOnly,true)
  assert.deepEqual(report.bytes,bytes)
})
