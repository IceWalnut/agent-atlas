import { readFile, realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import { referenceType } from '../src/reference.ts'
import { readText, type Project } from './projects.ts'
import { inspectArtifact } from './reviews.ts'

export async function referenceBytes(project:Project, path:string):Promise<{bytes:Buffer,mime:string}> {
  const file:string = resolve(project.root,path)
  const root:string | undefined = [project.root,...(project.reviewRoots ?? [])].find(dir => {
    const name:string = relative(dir,file)
    return isAbsolute(dir) && !!name && !name.startsWith('../') && name !== '..'
  })
  if (!root) throw Error('文件不在该项目的只读范围内：' + path)
  const name:string = relative(root,file)
  if (/\\|\0/.test(path) || name.split('/').some(part => part.startsWith('.') || part === 'node_modules')
      || await realpath(root) !== root || await realpath(file) !== file) throw Error('不允许读取此路径：' + path)
  const type = referenceType(name)
  if (type === 'image') {
    const image = await inspectArtifact(root,{title:name,path:name,type})
    return {bytes:await readFile(image.path),mime:image.mime}
  }
  return {bytes:Buffer.from(await readText(root,name)),mime:'text/plain; charset=utf-8'}
}
