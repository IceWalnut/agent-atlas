import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { resolveReference, referenceType } from '../src/reference.ts'
import { referenceBytes } from '../server/reference.ts'

test('相对链接以当前文件为基准，保留中文、加号和章节', () => {
  assert.deepEqual(resolveReference('v3/a.md','../docs/%E5%AE%9E%E6%96%BD.md#reed'),{path:'docs/实施.md',anchor:'reed'})
  assert.equal(resolveReference('v3/a.md','#标题').path,'v3/a.md')
  assert.equal(resolveReference('a.md','/lab/s/../+45.png').path,'/lab/+45.png')
  assert.equal(resolveReference('/lab/a.md','img/a%20b.png').path,'/lab/img/a b.png')
  assert.throws(() => resolveReference('a.md','%2e%2e/a.md'),/超出/)
  assert.throws(() => resolveReference('a.md','file:///etc/passwd'))
  assert.throws(() => referenceType('tool.exe'))
})

test('关联文件只在项目和本项目允许的素材目录内预览', async t => {
  const base:string = await mkdtemp(join(tmpdir(),'atlas-ref-'))
  t.after(() => rm(base,{recursive:true,force:true}))
  const root:string = join(base,'project')
  const lab:string = join(base,'lab')
  const project = {id:'demo',root,reviewRoots:[lab]}
  await mkdir(root)
  await mkdir(lab)
  await mkdir(lab+'-other')
  await writeFile(join(root,'plan.md'),'plan')
  await writeFile(join(lab,'front.png'),'sample')
  await writeFile(join(lab,'checks.json'),'{}')
  await writeFile(join(lab,'.hidden.md'),'hidden')
  await symlink(join(lab,'checks.json'),join(root,'alias.json'))
  assert.equal((await referenceBytes(project,'plan.md')).bytes.toString(),'plan')
  assert.equal((await referenceBytes(project,join(lab,'front.png'))).mime,'image/png')
  assert.equal((await referenceBytes(project,join(lab,'checks.json'))).bytes.toString(),'{}')
  await assert.rejects(referenceBytes({id:'other',root},join(lab,'front.png')),/只读范围/)
  await assert.rejects(referenceBytes(project,join(lab+'-other','x.md')),/只读范围/)
  await assert.rejects(referenceBytes(project,join(lab,'.hidden.md')),/不允许/)
  await assert.rejects(referenceBytes(project,'alias.json'),/不允许/)
  await assert.rejects(referenceBytes(project,'missing.md'),/ENOENT/)
})
