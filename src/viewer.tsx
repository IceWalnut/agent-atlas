import { useEffect, useRef, useState, type ReactElement } from 'react'
import Markdown from 'react-markdown'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'
import DOMPurify from 'dompurify'
import type { Artifact } from './roadmap.ts'

function safePage(html:string): string {
  const policy: string = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"
  const clean: string = DOMPurify.sanitize(html,{
    WHOLE_DOCUMENT:true, USE_PROFILES:{html:true}, FORBID_TAGS:['meta','link','base','form','iframe'],
    FORBID_ATTR:['href','action','formaction','srcset']
  })
  return '<meta http-equiv="Content-Security-Policy" content="' + policy + '">' + clean
}

export function Viewer({item,url,openLink,thumbnail,anchor,restore}:{
  anchor?:string, restore?:number,
  item:Artifact | {type:'text',title:string,path:string}, url:string, thumbnail?:boolean, openLink:(href:string)=>void
}): ReactElement {
  const [value,setValue] = useState<string>()
  const [error,setError] = useState('')
  const body = useRef<HTMLElement>(null)
  const [missing,setMissing] = useState(false)
  useEffect(() => {
    if (!body.current || !value) return
    const pane = body.current.closest('.referenceBody')
    if (pane && restore !== undefined) { pane.scrollTop = restore; return }
    if (!anchor) return
    const headings = Array.from(body.current.querySelectorAll('h1,h2,h3,h4,h5,h6'))
    let target:Element | undefined = headings.find(h => h.id === 'review-'+anchor)
    // Resolve named anchors before headings without enabling raw HTML.
    if (!target) {
      const marker = Array.from(value.matchAll(/<a\s+(?:name|id)=["']([^"']+)["']\s*><\/a>\s*#{1,6}\s+([^\n]+)/gi))
        .find(match => match[1] === anchor)
      if (marker) target = headings.find(h => h.textContent?.trim() === marker[2].trim())
    }
    if (target) target.scrollIntoView({block:'start'})
    else setMissing(true)
  },[value,anchor,restore])
  const zoom = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const controller: AbortController = new AbortController()
    let objectUrl: string | undefined
    async function load(): Promise<void> {
      const response: Response = await fetch(url,{headers:{'X-Atlas':'local'},signal:controller.signal})
      if (!response.ok) throw Error((await response.json()).error)
      if (item.type === 'markdown' || item.type === 'html' || item.type === 'text') {
        const text: string = await response.text()
        setValue(item.type === 'html' ? safePage(text) : text)
      } else {
        const blob: Blob = await response.blob()
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setValue(objectUrl)
      }
    }
    load().catch(cause => { if (!controller.signal.aborted) setError(String(cause)) })
    return () => {controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl)}
  },[url,item.type])
  if (thumbnail) return value && !error ? <img alt="" src={value}/> : <span>{error ? '!' : '…'}</span>
  if (error) return <p role="alert">{error}</p>
  if (value === undefined) return <p>读取材料中…</p>
  if (item.type === 'text') return <pre className="refText">{value}</pre>
  if (item.type === 'markdown') return <article className="reviewMarkdown" ref={body}>
    {missing && <p role="alert">未找到章节：{anchor}</p>}
    <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeSlug,{prefix:"review-"}]]} skipHtml components={{
      img:({alt,src}) => <button onClick={() => openLink(typeof src === 'string' ? src : '')}>{alt || '查看引用图片'}</button>,
      a:({href,children}) => href && /^https?:\/\//.test(href)
        ? <a href={href} target="_blank" rel="noreferrer">{children}</a>
        : <button onClick={() => openLink(href ?? '')}>{children}</button>
    }}>{value}</Markdown>
  </article>
  if (item.type === 'html') return <>
    <small>隔离预览 · 禁用脚本和外部资源，支持内嵌图片与样式</small>
    <iframe sandbox="" referrerPolicy="no-referrer" title={item.title} srcDoc={value}/>
  </>
  if (item.type === 'video') return <video controls playsInline src={value} onError={() => setError('无法播放，请检查文件与浏览器编码支持')}/>
  return <div className="proofImage">
    <button onClick={() => zoom.current?.showModal()} aria-label={'放大 '+item.title}>
      <img src={value} alt={item.title} onError={() => setError('无法解码图片')}/>
    </button>
    <dialog ref={zoom} onClick={() => zoom.current?.close()} aria-label="图片大图">
      <button aria-label="关闭大图"><img src={value} alt={item.title}/></button>
    </dialog>
  </div>
}

export function DownloadReport({item,url}:{item:Artifact,url:string}): ReactElement {
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  async function download(): Promise<void> {
    setBusy(true)
    setError('')
    try {
      const response: Response = await fetch(url,{headers:{'X-Atlas':'local'}})
      if (!response.ok) throw Error((await response.json()).error)
      const link: HTMLAnchorElement = document.createElement('a')
      link.href = URL.createObjectURL(await response.blob())
      link.download = item.title + '.html'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href),60000)
    } catch (cause) { setError(String(cause)) }
    finally { setBusy(false) }
  }
  return <div className="emptyProof">
    <b>报告超过 2 MiB，无法在此静态预览</b>
    <p>{item.path}</p>
    <p>可以直接打开项目中的原文件。下载副本只包含 HTML，打开时可能执行脚本，请确认来源可信。</p>
    <button className="openGraph" disabled={busy} onClick={download}>{busy ? '正在下载…' : '下载原始 HTML'}</button>
    {error && <p role="alert">{error}</p>}
  </div>
}
