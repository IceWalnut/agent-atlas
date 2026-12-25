import { useEffect, useRef, useState, type ReactElement, type FormEvent } from 'react'
import { ChevronDown, FolderOpen, FileText, Plus, RefreshCw, X, Check, Trash2, MapIcon } from 'lucide-react'
import { z } from 'zod'
import { readRoadmap, type Roadmap } from './roadmap.ts'

const projectsSchema = z.array(z.object({ id:z.string(), root:z.string() })).min(1)
const snapshotSchema = z.object({
  title:z.string(), documents:z.array(z.string()), text:z.string(), name:z.string(),
  warnings:z.array(z.string()), roadmap:z.string().nullable()
})
type Project = z.infer<typeof projectsSchema>[number]
type Snapshot = z.infer<typeof snapshotSchema>

async function request<T>(schema: z.ZodType<T>, query: string, options: RequestInit = {}): Promise<T> {
  const response: Response = await fetch('/api/projects' + query, { ...options, headers:{ 'X-Atlas':'local' } })
  const data: unknown = await response.json()
  if (!response.ok) throw Error(z.object({error:z.string()}).parse(data).error)
  return schema.parse(data)
}

function title(project: Project): string {
  return project.id === 'atlas' ? 'Agent Atlas' : project.root.split('/').pop() || project.root
}

function Picker({ projects, active, choose }: {
  projects: Project[], active: Project, choose: (projects: Project[], id: string) => void
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null)
  const [path, setPath] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  function open(list: Project[], id: string): void {
    dialog.current?.close()
    choose(list, id)
  }
  async function change(remove?: Project): Promise<void> {
    if (remove && !confirm('从列表移除 ' + remove.root + '？项目文件将保留。')) return
    setError('')
    setSaving(true)
    try {
      const list: Project[] = await request(projectsSchema, remove ? '?id=' + remove.id : '', {
        method:'POST', body:remove ? '' : path
      })
      setPath('')
      open(list, remove ? (active.id === remove.id ? 'atlas' : active.id) : list[list.length - 1].id)
    } catch (cause) { setError(String(cause)) }
    finally { setSaving(false) }
  }
  return <>
    <button className="picker" aria-label="切换项目" title={active.root} onClick={() => {
      setError('')
      dialog.current?.showModal()
    }}><FolderOpen/><span>{title(active)}</span><ChevronDown/></button>
    <dialog ref={dialog} aria-label="本地项目" onKeyDown={e => e.stopPropagation()} onCancel={e => { if (saving) e.preventDefault() }}>
      <div className="dialogTitle">本地项目<button disabled={saving} aria-label="关闭" onClick={() => dialog.current?.close()}><X/></button></div>
      {projects.map(project => <div className="projectRow" key={project.id}>
        <button disabled={saving} onClick={() => open(projects,project.id)}>
          <FolderOpen/><span><strong>{title(project)}</strong><small>{project.root}</small></span>
          {project.id === active.id && <Check/>}
        </button>
        {project.id !== 'atlas' && <button disabled={saving} aria-label={'移除 ' + title(project)} onClick={() => change(project)}><Trash2/></button>}
      </div>)}
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); void change() }}>
        <label htmlFor="folder">添加已有目录</label>
        <div><input id="folder" value={path} required placeholder="~/workspace/demo 或 D:\Workspace\demo" onChange={e => setPath(e.target.value)}/>
          <button disabled={saving || !path.trim()}><Plus/>添加</button></div>
        <p>只读访问路线图和 Markdown 文件，不修改项目目录。</p>
        {error && <p role="alert">{error}</p>}
      </form>
    </dialog>
  </>
}

type RenderBoard = (plan: Roadmap, controls: ReactElement) => ReactElement
export function Projects({ renderBoard }: {renderBoard: RenderBoard}): ReactElement {
  const [projects, setProjects] = useState<Project[]>([])
  const [error, setError] = useState('')
  const [id, setId] = useState(() => localStorage.getItem('atlas.active') || 'atlas')
  useEffect(() => {
    request(projectsSchema,'').then(setProjects).catch(cause => setError(String(cause)))
  }, [])
  const active: Project | undefined = projects.find(p => p.id === id) ?? projects[0]
  if (!active) return <main>{error ? '读取项目列表失败：' + error : '正在加载项目…'}</main>
  const picker: ReactElement = <Picker projects={projects} active={active} choose={(list, next) => {
    localStorage.setItem('atlas.active',next)
    setId(next)
    setProjects(list)
  }}/>
  return <Workspace key={active.id} project={active} picker={picker} renderBoard={renderBoard}/>
}

function Workspace({ project, picker, renderBoard }: {
  project: Project, picker: ReactElement, renderBoard: RenderBoard
}): ReactElement {
  const [documentName, setDocumentName] = useState('')
  const [reading, setReading] = useState(false)
  const [data, setData] = useState<Snapshot>()
  const [error, setError] = useState('')
  const [revision, refresh] = useState(0)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    const controller: AbortController = new AbortController()
    let timer: number
    setLoading(true)
    async function load(): Promise<void> {
      try {
        const params: URLSearchParams = new URLSearchParams({id:project.id, doc:documentName, view:reading ? 'docs' : 'plan'})
        const next: Snapshot = await request(snapshotSchema, '?' + params, {signal:controller.signal})
        if (controller.signal.aborted) return
        setData(prev => JSON.stringify(prev) === JSON.stringify(next) ? prev : next)
        setError('')
      } catch (cause) {
        if (!controller.signal.aborted) setError('读取项目失败：' + String(cause))
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
          timer = window.setTimeout(load, 5000)
        }
      }
    }
    void load()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [project.id, documentName, revision, reading])

  let plan: Roadmap | undefined
  const warnings: string[] = [...(data?.warnings ?? [])]
  if (data?.roadmap != null) {
    try { plan = readRoadmap(data.roadmap) }
    catch (cause) { warnings.push('无法读取 .atlas/roadmap.yaml：' + String(cause)) }
  }
  const board: boolean = !!plan && !reading && !error
  const controls: ReactElement = <div className="projectTools">
    {picker}
    {plan && <button onClick={() => setReading(board)}>{board ? <FileText/> : <MapIcon/>}{board ? '文档' : '路线图'}</button>}
    <button aria-label="刷新项目" disabled={loading} onClick={() => refresh(n => n + 1)}><RefreshCw/></button>
  </div>
  if (board && plan) return renderBoard(plan, controls)
  return <div className="reader"><header>{controls}</header>
    <main><h1>{data?.title || title(project)}</h1>
    {error ? <p role="alert">{error}</p> : !data || (loading && reading) ? <p>正在加载…</p> : <>
      {warnings.map((message, i) => <pre role="alert" key={i}>{message}</pre>)}
      {data.roadmap === null && !warnings.length && <p>项目中没有 .atlas/roadmap.yaml，可以先阅读文档。</p>}
      {data.documents.length ? <>
        <select aria-label="项目文档" value={data.name} onChange={e => setDocumentName(e.target.value)}>
          {!data.documents.includes(data.name) && <option value={data.name}>文件已移除</option>}
          {data.documents.map(name => <option key={name}>{name}</option>)}
        </select>
        <pre className="markdown">{data.text}</pre>
      </> : <p>未发现 Markdown 文件。可在根目录添加 README.md，或在 docs 中放入文档。</p>}
    </>}</main>
  </div>
}
