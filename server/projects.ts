import { workspace } from './workstreams.ts'
import { readRoadmap } from '../src/roadmap.ts'
import { mkdir, readFile, realpath, rename, stat, writeFile, readdir } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'

const entry = z.object({ id: z.string(), root: z.string(), reviewRoots:z.array(z.string()).optional(), name: z.string().trim().min(1).optional() })
export type Project = z.infer<typeof entry>

export function localPath(input: string): string {
  const path: string = input.trim()
  if (path.startsWith('~/')) return join(homedir(), path.slice(2))
  if (/^[a-z]:[\\/]/i.test(path)) return resolve('/mnt', path[0].toLowerCase(), path.slice(3).replaceAll('\\','/').replace(/^\/+/, ''))
  if (!isAbsolute(path)) throw Error('请输入绝对目录，例如 ~/workspace/demo 或 D:\\Workspace\\demo')
  return resolve(path)
}

function missing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

export function registry(home: string, file: string) {
  const initial: Project = { id: 'atlas', root: home }
  async function list(): Promise<Project[]> {
    try {
      return [initial, ...z.array(entry).parse(JSON.parse(await readFile(file, 'utf8')))]
    } catch (error) {
      if (missing(error)) return [initial]
      throw error
    }
  }
  let queue: Promise<void> = Promise.resolve()
  function update(path?: string, remove?: string, name?: string): Promise<Project[]> {
    const result: Promise<Project[]> = queue.then(async () => {
      const projects: Project[] = await list()
      if (path !== undefined) {
        const root: string = await realpath(localPath(path))
        if (!(await stat(root)).isDirectory()) throw Error('请选择项目目录')
        if (projects.some(p => p.root === root)) throw Error('该目录已经添加')
        projects.push(entry.parse({ id: randomUUID(), root, ...(name?.trim() ? { name } : {}) }))
      } else {
        const index: number = projects.findIndex(p => p.id === remove)
        if (index < 1) throw Error('无法移除默认项目或未知项目')
        projects.splice(index, 1)
      }
      await mkdir(dirname(file), { recursive:true, mode:0o700 })
      const temporary: string = file + '.' + randomUUID()
      await writeFile(temporary, JSON.stringify(projects.slice(1), null, 2), { mode:0o600 })
      await rename(temporary, file)
      return projects
    })
    // The caller receives the failure. Release the queue for subsequent edits.
    queue = result.then(() => undefined, () => undefined)
    return result
  }
  return { list, update }
}

export async function confined(root: string, name: string): Promise<string> {
  const path: string = await realpath(join(root, name))
  const rel: string = relative(root, path)
  if (rel === '..' || rel.startsWith('../')) throw Error('路径超出项目范围：' + name)
  return path
}

export async function readText(root: string, name: string): Promise<string> {
  const path: string = await confined(root, name)
  const info = await stat(path)
  if (!info.isFile() || info.size > 2 * 1024 * 1024) throw Error(name + ' 不是普通文件或超过 2 MiB')
  return readFile(path, 'utf8')
}

export async function snapshot(root: string, document: string, preferPlan = false) {
  const documents: string[] = []
  const warnings: string[] = []
  async function scan(folder: string): Promise<void> {
    const dir: string = await confined(root, folder)
    for (const item of await readdir(dir, { withFileTypes:true })) {
      const name: string = join(folder, item.name)
      if (item.isFile() && !item.name.startsWith('.') && /\.md$/i.test(name)) documents.push(name)
      if (item.isDirectory() && (folder || /^(docs|docs_claude|docs_codex)$/i.test(item.name))
        && !item.name.startsWith('.') && item.name !== 'node_modules') await scan(name)
    }
  }
  if (await realpath(root) !== root) throw Error('项目目录已变更，请重新添加')
  let roadmap: string | null = null
  try { roadmap = (await workspace(root,warnings)).roadmap }
  catch (error) {
    warnings.push('读取路线图失败：' + String(error))
  }
  if (preferPlan && roadmap !== null) {
    // Skip walking large documentation trees while the roadmap is open.
    try {
      readRoadmap(roadmap, 'display')
      return { title:basename(root), documents, name:'', text:'', roadmap, warnings }
    } catch (error) {
      warnings.push('无法解析 .atlas/roadmap.yaml：' + String(error))
      roadmap = null
    }
  }
  try { await scan('') } catch (error) { warnings.push('扫描文档失败：' + String(error)) }
  documents.sort()
  const name: string = document || documents.find(d => /^readme\.md$/i.test(d)) || documents[0] || ''
  // Follow explicit Markdown links without walking the entire source tree.
  if (name && !documents.includes(name) && /\.md$/i.test(name) && !name.includes('\\')
    && name.split('/').every(part => part && !part.startsWith('.') && part !== 'node_modules')) {
    try {
      if (await confined(root,name) === join(root,name)) documents.push(name)
    } catch (error) {
      if (!missing(error)) warnings.push(String(error))
    }
  }
  let text: string = ''
  if (name && documents.includes(name)) {
    try { text = await readText(root, name) } catch (error) { warnings.push(String(error)) }
  } else if (name) warnings.push('未找到文档：' + name)
  return { title:basename(root) || root, documents, name, text, roadmap, warnings }
}
