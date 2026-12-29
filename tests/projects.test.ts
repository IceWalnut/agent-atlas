import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, symlink, writeFile, readFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { localPath, registry, snapshot } from '../server/projects.ts'

test('WSL 与盘符路径指向同一目录', () => {
  assert.equal(localPath('D:\\Workspace\\中文 项目'), '/mnt/d/Workspace/中文 项目')
  assert.equal(localPath('~/demo'), join(homedir(),'demo'))
  assert.throws(() => localPath('../demo'), /绝对目录/)
})

test('项目登记可持久化，拒绝重复与文件，移除不删除文件', async t => {
  const home: string = await mkdtemp(join(tmpdir(),'atlas-'))
  t.after(() => rm(home,{recursive:true,force:true}))
  const root: string = join(home,'demo')
  const file: string = join(home,'config/projects.json')
  await mkdir(root)
  const store = registry(home,file)
  const projects = await store.update(root)
  assert.deepEqual(await registry(home,file).list(),projects)
  await assert.rejects(store.update(root+'/'),/已经添加/)
  await assert.rejects(store.update(file),/项目目录/)
  await assert.rejects(store.update(undefined,'atlas'),/默认项目/)
  await writeFile(join(root,'README.md'),'hello')
  assert.equal((await store.update(undefined,projects[1].id)).length,1)
  assert.equal(await readFile(join(root,'README.md'),'utf8'),'hello')
})

test('无计划可读文档，拒绝越界路径和外部链接', async t => {
  const home: string = await mkdtemp(join(tmpdir(),'atlas-'))
  t.after(() => rm(home,{recursive:true,force:true}))
  const root: string = join(home,'demo')
  await mkdir(join(root,'docs/sub'),{recursive:true})
  await writeFile(join(root,'readme.md'),'hello')
  await writeFile(join(root,'docs/sub/intro.md'),'intro')
  await writeFile(join(home,'external.md'),'private')
  await symlink(home,join(root,'.atlas'))
  await writeFile(join(home,'roadmap.yaml'),'private')
  await symlink(join(home,'external.md'),join(root,'other.md'))
  const data = await snapshot(root,'')
  assert.equal(data.text,'hello')
  assert.equal(data.roadmap,null)
  assert.match(data.warnings[0],/超出项目范围/)
  assert.deepEqual(data.documents,['docs/sub/intro.md','readme.md'])
  assert.equal((await snapshot(root,'docs/sub/intro.md')).text,'intro')
  assert.equal((await snapshot(root,'../external.md')).text,'')
})

test('按链接打开未索引的 Markdown，不访问隐藏文件、外部链接或非文档', async t => {
  const root: string = await mkdtemp(join(tmpdir(),'atlas-doc-'))
  t.after(() => rm(root,{recursive:true,force:true}))
  await mkdir(join(root,'d4/测量板'),{recursive:true})
  await writeFile(join(root,'d4/测量板/revision.md'),'# 说明')
  await writeFile(join(root,'.hidden.md'),'hidden')
  await writeFile(join(root,'d4/report.html'),'html')
  await symlink(join(root,'d4/测量板/revision.md'),join(root,'alias.md'))
  assert.deepEqual((await snapshot(root,'')).documents,[])
  assert.equal((await snapshot(root,'d4/测量板/revision.md')).text,'# 说明')
  for (const name of ['alias.md','.hidden.md','d4/report.html','d4/missing.md']) {
    const result = await snapshot(root,name)
    assert.equal(result.text,'')
    assert.ok(result.warnings.length)
  }
})
