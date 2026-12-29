import { useEffect, useRef, useState, type ReactElement } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSlug from 'rehype-slug'

type Props = {
  project: { id:string, root:string }, name:string, text:string, anchor:string,
  navigate:(name:string, heading:string) => void
}
type Section = {id:string, title:string, depth:number}

function local(root:string, name:string, href:string):string | undefined {
  if (!href || /^[a-z]+:/i.test(href)) return
  try {
    const path:string = decodeURIComponent(href.split(/[?#]/)[0])
    if (!path) return name
    if (path.startsWith('/')) return path.startsWith(root+'/') ? path.slice(root.length+1) : undefined
    const parts:string[] = name.split('/').slice(0,-1)
    for (const part of path.split('/')) {
      if (part === '..') {
        if (!parts.length) return
        parts.pop()
      } else if (part && part !== '.') parts.push(part)
    }
    return parts.join('/')
  } catch (error) {
    if (error instanceof URIError) return
    throw error
  }
}

function ProjectImage({project,path,alt}:{project:string,path:string,alt:string}):ReactElement {
  const [url,setUrl] = useState('')
  const [error,setError] = useState('')
  useEffect(() => {
    const controller:AbortController = new AbortController()
    let objectUrl:string = ''
    async function load():Promise<void> {
      const params:URLSearchParams = new URLSearchParams({id:project,image:path})
      const res:Response = await fetch('/api/projects?'+params,{headers:{'X-Atlas':'local'},signal:controller.signal})
      if (!res.ok) throw Error((await res.json()).error)
      const blob:Blob = await res.blob()
      if (controller.signal.aborted) return
      objectUrl = URL.createObjectURL(blob)
      setUrl(objectUrl)
    }
    load().catch(cause => {if (!controller.signal.aborted) setError(String(cause))})
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  },[project,path])
  if (error) return <span title={error}>图片不可用 · {alt || path}</span>
  return url ? <img src={url} alt={alt} onError={() => setError('无法解码图片')}/> : <span>加载图片…</span>
}

export default function DocumentPage({project,name,text,anchor,navigate}:Props):ReactElement {
  const article = useRef<HTMLElement>(null)
  const [sections,setSections] = useState<Section[]>([])
  const [notice,setNotice] = useState('')
  function jump(fragment:string):void {
    let id:string
    try { id = decodeURIComponent(fragment) }
    catch (error) {
      if (!(error instanceof URIError)) throw error
      setNotice('无效章节地址：'+fragment)
      return
    }
    const target:HTMLElement | null = document.getElementById('atlas-doc-'+id)
    setNotice(target ? '' : '未找到章节：'+id)
    target?.scrollIntoView({block:'start'})
  }
  useEffect(() => {
    const headings = article.current!.querySelectorAll('h1,h2,h3')
    setSections(Array.from(headings,h => ({id:h.id,title:h.textContent ?? '',depth:Number(h.tagName[1])})))
  },[text])
  useEffect(() => { if (anchor) jump(anchor) },[anchor])
  return <div className="docLayout">
    <article className="docBody" ref={article}>
      {notice && <button className="linkNote" onClick={() => setNotice('')}>{notice}　×</button>}
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeSlug,{prefix:'atlas-doc-'}]]} skipHtml components={{
        a:({href='',children}) => {
          if (/^https?:\/\//i.test(href)) return <a href={href} target="_blank" rel="noreferrer">{children} ↗</a>
          const path:string | undefined = local(project.root,name,href)
          const fragment:string = href.split('#')[1] ?? ''
          if (!path || !/\.md$/i.test(path)) return <span className="pathHint" title={href}>{children}
            <button aria-label="查看本地路径" onClick={() => setNotice('无法在文档页打开：'+href)}>↗</button></span>
          return <button className="docLink" title={path} onClick={() => {
            if (path !== name) navigate(path,fragment)
            else if (fragment) jump(fragment)
            else window.scrollTo(0,0)
          }}>{children}</button>
        },
        img:({src,alt}) => {
          const path:string | undefined = local(project.root,name,typeof src === 'string' ? src : '')
          return path && /\.(png|jpe?g|gif|webp)$/i.test(path)
            ? <ProjectImage key={path} project={project.id} path={path} alt={alt ?? ''}/>
            : <em>未加载图片 · {alt || src}</em>
        }
      }}>{text}</Markdown>
    </article>
    {sections.length > 1 && <div className="docToc" aria-label="章节目录">
      <b>本页目录</b>
      {sections.map(section => <a key={section.id} className={'level'+section.depth} href={'#'+section.id}
        onClick={e => {e.preventDefault();document.getElementById(section.id)?.scrollIntoView()}}>{section.title}</a>)}
    </div>}
  </div>
}
