import { research } from './research.ts'
import { referenceBytes } from './reference.ts'
import { readFile, realpath } from 'node:fs/promises'
import { artifactBytes, inspectArtifact, reviewState, saveReview } from './reviews.ts'
import { workspace } from './workstreams.ts'
import { threadStore } from './threads.ts'
import { target } from '../src/thread-types.ts'
import type { Plugin, Connect } from 'vite'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { registry, snapshot, type Project } from './projects.ts'

export function projectsPlugin(): Plugin {
  return {
    name: 'atlas-projects',
    configureServer(server) {
      const store = registry(server.config.root, join(homedir(), '.config/agent-atlas/projects.json'))
      const threads = threadStore(join(homedir(), '.config/agent-atlas/threads'))
      const handle: Connect.NextHandleFunction = async (req, res) => {
        res.setHeader('Content-Type','application/json')
        res.setHeader('Cache-Control','no-store')
        try {
          const host: string = req.headers.host ?? ''
          if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
              !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') ||
              req.headers['x-atlas'] !== 'local' ||
              (req.headers.origin && req.headers.origin !== 'http://' + host) ||
              (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
            res.statusCode = 403
            res.end(JSON.stringify({ error:'仅接受来自本机页面的请求' }))
            return
          }
          const params: URLSearchParams = new URL(req.url ?? '/', 'http://localhost').searchParams
          const id: string | null = params.get('id')
          if (params.has('research')) {
            const project = (await store.list()).find(p=>p.id===id)
            if (!project || req.method!=='GET') throw Error('无效的研发任务请求')
            const line = (await workspace(project.root)).lines.find(l=>l.id===params.get('research'))
            if (!line) throw Error('工作线未就绪')
            res.end(JSON.stringify(await research(project.root,line)))
            return
          }
          if (params.has('image')) {
            const project = (await store.list()).find(p => p.id === id)
            const path: string = params.get('image') ?? ''
            if (req.method !== 'GET' || !project || await realpath(project.root) !== project.root ||
                path.split('/').some(part => part.startsWith('.') || part === 'node_modules')) throw Error('无效的项目图片路径')
            const image = await inspectArtifact(project.root,{path,title:path,type:'image'})
            const bytes: Buffer = await readFile(image.path)
            res.setHeader('Content-Type',image.mime)
            res.setHeader('X-Content-Type-Options','nosniff')
            res.end(bytes)
            return
          }
          if (params.has('review')) {
            const project = (await store.list()).find(p => p.id === id)
            if (!project) throw Error('未登记的项目')
            const stage: string = params.get('review') ?? ''
            if (req.method === 'POST' && req.headers.origin) {
              let body: string = ''
              req.setEncoding('utf8')
              for await (const chunk of req) {
                body += chunk
                if (body.length > 32768) throw Error('验收意见过长')
              }
              const roadmap: string = await saveReview(project.root,JSON.parse(body))
              res.end(JSON.stringify({roadmap}))
            } else if (req.method === 'GET' && params.has('reference')) {
              const state = await reviewState(project.root,stage)
              if (state.revision !== params.get('revision')) throw Error('材料已变化，请重新打开验收中心')
              const file = await referenceBytes(project,params.get('reference') ?? '')
              res.setHeader('Content-Type',file.mime)
              res.setHeader('X-Content-Type-Options','nosniff')
              res.end(file.bytes)
            } else if (req.method === 'GET' && params.has('artifact')) {
              const file = await artifactBytes(project.root,stage,Number(params.get('artifact')),params.get('revision') ?? '')
              if (file.downloadOnly) res.setHeader('Content-Disposition','attachment')
              res.setHeader('Content-Type',file.downloadOnly ? 'application/octet-stream' : file.mime)
              res.setHeader('X-Content-Type-Options','nosniff')
              res.end(file.bytes)
            } else if (req.method === 'GET') {
              const state = await reviewState(project.root,stage)
              res.end(JSON.stringify({ revision:state.revision,stage:state.stage, downloadOnly:state.files.map(f => 'downloadOnly' in f && f.downloadOnly), errors:state.files.map(f => 'error' in f ? f.error : '') }))
            } else throw Error('不支持该验收操作')
            return
          }
          if (params.has('threads')) {
            const project = (await store.list()).find(p => p.id === id)
            if (!id || !project) throw Error('未登记的项目')
            if (req.method === 'GET') res.end(JSON.stringify(await threads(id)))
            else if (req.method === 'POST' && req.headers.origin) {
              const edit = target.parse({stream:params.get('stream') ?? undefined,stage:params.get('scope') === 'project' ? null : params.get('stage'),threadId:params.get('thread')})
              if (edit.stream && !(await workspace(project.root)).lines.some(line => line.id === edit.stream)) {
                throw Error('该工作线不存在，请刷新后重试')
              }
              res.end(JSON.stringify(await threads(id,{...edit,remove:params.get('remove') === '1'})))
            } else throw Error('无效的绑定请求')
            return
          }
          if (req.method === 'POST') {
            if (!req.headers.origin) throw Error('缺少请求来源')
            let path: string = ''
            req.setEncoding('utf8')
            for await (const chunk of req) {
              path += chunk
              if (path.length > 4096) throw Error('路径过长')
            }
            res.end(JSON.stringify(await store.update(id ? undefined : path, id ?? undefined, params.get("name") ?? undefined)))
            return
          }
          if (req.method !== 'GET') throw Error('不支持此操作')
          const projects: Project[] = await store.list()
          if (!id) { res.end(JSON.stringify(projects)); return }
          const project: Project | undefined = projects.find(p => p.id === id)
          if (!project) throw Error('未登记的项目，请刷新项目列表')
          res.end(JSON.stringify(await snapshot(project.root, params.get('doc') ?? '', params.get('view') === 'plan')))
        } catch (error) {
          res.statusCode = 400
          res.end(JSON.stringify({error:String(error)}))
        }
      }
      server.middlewares.use('/api/projects', handle)
    }
  }
}
