import type { Plugin, Connect } from 'vite'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { registry, snapshot, type Project } from './projects.ts'

export function projectsPlugin(): Plugin {
  return {
    name: 'atlas-projects',
    configureServer(server) {
      const store = registry(server.config.root, join(homedir(), '.config/agent-atlas/projects.json'))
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
          if (req.method === 'POST') {
            if (!req.headers.origin) throw Error('缺少请求来源')
            let path: string = ''
            req.setEncoding('utf8')
            for await (const chunk of req) {
              path += chunk
              if (path.length > 4096) throw Error('路径过长')
            }
            res.end(JSON.stringify(await store.update(id ? undefined : path, id ?? undefined)))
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
