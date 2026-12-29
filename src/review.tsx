import { useEffect, useRef, useState, type ReactElement } from 'react'
import { z } from 'zod'
import { ClipboardCheck, X, ExternalLink, FileText, Image, Film, CodeXml } from 'lucide-react'
import { streamOf, criteria, isPending, type Roadmap, type Stage } from './roadmap.ts'
import { request } from './projects.tsx'
import { DownloadReport, Viewer } from './viewer.tsx'
import { forStage, type Connection } from './thread-types.ts'
import { referenceType, resolveReference, type Reference } from './reference.ts'
import './review.css'

const manifest = z.object({ revision:z.string(), stage:z.unknown(), downloadOnly:z.array(z.boolean()), errors:z.array(z.string()) })
const verbs = { approve:'通过验收', rework:'要求返工', comment:'保存评价' }
const icons = {markdown:FileText,image:Image,video:Film,html:CodeXml}
type Props = {
  scope?:string, project:string, plan:Roadmap, initial:string, rows:Connection[], saved:(text:string)=>void, close:()=>void
}

export function ReviewCenter(props:Props): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null)
  const [id,select] = useState(props.initial)
  const [saving,setSaving] = useState(false)
  const [dirty,setDirty] = useState(false)
  const queue:Stage[] = props.plan.stages.filter(stage => !props.scope || streamOf(stage.id) === props.scope)
  const pending: Stage[] = queue.filter(isPending)
  const stage: Stage | undefined = props.plan.stages.find(s => s.id === id)
  useEffect(() => {
    const element: HTMLDialogElement = dialog.current!
    element.showModal()
    return () => element.close()
  },[])
  function canLeave(): boolean {
    return !saving && (!dirty || confirm('放弃未提交的验收意见和勾选？'))
  }
  return <dialog className="reviews" aria-label="验收中心" ref={dialog}
    onKeyDown={e => e.stopPropagation()} onCancel={e => { if (e.target === e.currentTarget && !canLeave()) e.preventDefault() }} onClose={e => { if (e.target === e.currentTarget) props.close() }}>
    <div className="reviewBar"><ClipboardCheck/>验收中心 <small>{props.plan.streams?.find(line => line.id === props.scope)?.name ?? props.plan.project}</small>
      <button aria-label="关闭验收中心" onClick={() => {if (canLeave()) dialog.current?.close()}}><X/></button>
    </div>
    <div className="reviewLayout">
      <div className="queue">
        {['待验收','其他阶段'].map((group,i) => <div key={group}>
          <h3>{group} {i === 0 && pending.length}</h3>
          {queue.filter(s => isPending(s) === (i === 0)).map(s =>
            <button key={s.id} aria-pressed={s.id === id} onClick={() => {
              if (id !== s.id && canLeave()) { setDirty(false); select(s.id) }
            }}><small>{s.id}</small>{s.title}</button>)}
        </div>)}
      </div>
      {stage ? <Review key={id} {...props} stage={stage} saving={saving} setSaving={setSaving} setDirty={setDirty}/>
        : <p role="alert">该阶段已移除，请选择其他阶段。</p>}
    </div>
  </dialog>
}

function ReferenceDialog({initial,endpoint,close}:{initial:Reference,endpoint:string,close:()=>void}):ReactElement {
  const dialog = useRef<HTMLDialogElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const [trail,setTrail] = useState<(Reference & {scroll?:number})[]>([initial])
  const current = trail[trail.length-1]
  const [error,setError] = useState('')
  useEffect(() => {
    const element:HTMLDialogElement = dialog.current!
    element.showModal()
    return () => element.close()
  },[])
  function follow(href:string):void {
    try {
      const target:Reference = resolveReference(current.path,href)
      referenceType(target.path)
      setTrail([...trail.slice(0,-1),{...current,scroll:pane.current?.scrollTop},target])
      setError('')
    } catch (cause) { setError(String(cause)) }
  }
  return <dialog className="referenceDialog" ref={dialog} aria-label="关联文件"
    onClose={e => {if (e.target === e.currentTarget) close()}}>
    <div className="reviewBar">
      <button onClick={() => {
        if (trail.length === 1) dialog.current?.close()
        else { setTrail(trail.slice(0,-1)); setError('') }
      }}>← {trail.length === 1 ? '返回验收' : '上一级'}</button>
      <strong title={current.path}>{current.path.split('/').pop()}</strong>
      <button aria-label="关闭关联文件" onClick={() => dialog.current?.close()}><X/></button>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="referenceBody" ref={pane}>
      <Viewer key={trail.length} item={{path:current.path,title:current.path,type:referenceType(current.path)}}
        url={endpoint+'&reference='+encodeURIComponent(current.path)} openLink={follow}
        anchor={current.anchor} restore={current.scroll}/>
    </div>
  </dialog>
}

function Review({stage,project,plan,rows,saved,saving,setSaving,setDirty}:Props & {
  stage:Stage, saving:boolean, setSaving:(busy:boolean)=>void, setDirty:(dirty:boolean)=>void
}): ReactElement {
  const [snapshot,setSnapshot] = useState<z.infer<typeof manifest>>()
  const [selected,pick] = useState(0)
  const [checked,setChecked] = useState<number[]>([])
  const [comment,write] = useState('')
  const [error,fail] = useState('')
  const [notice,notify] = useState('')
  const [retry,refresh] = useState(0)
  const query: string = '?' + new URLSearchParams({id:project,review:stage.id})
  const serialized: string = JSON.stringify(stage)
  useEffect(() => {
    const controller: AbortController = new AbortController()
    setSnapshot(undefined)
    setChecked([])
    fail('')
    request(manifest,query,{signal:controller.signal}).then(data => {
      if (controller.signal.aborted) return
      if (JSON.stringify(data.stage) !== serialized) throw Error('阶段已更新，请重新加载')
      setSnapshot(data)
    }).catch(cause => { if (!controller.signal.aborted) fail(String(cause)) })
    return () => controller.abort()
  },[serialized,query,retry])
  const checks: string[] = criteria(stage)
  const items = stage.artifacts ?? []
  const item = items[selected]
  const imageCount: number = items.filter(entry => entry.type === 'image').length
  const url = (i:number): string => '/api/projects'+query+'&artifact='+i+'&revision='+snapshot?.revision
  const waiting: string[] = stage.dependsOn.filter(id => !plan.stages.some(s => s.id === id && s.status === 'validated'))
  const links = forStage(rows,stage.id).filter(row => row.info?.link)
  const reason: string = waiting.length ? '等待前置验收 · ' + waiting.join('、')
    : snapshot?.errors.some(Boolean) ? '材料不可用，请先修复'
    : checked.length !== checks.length ? '请逐项确认验收条件'
    : !items.length && !stage.evidence && !comment.trim() ? '请填写验收依据' : ''
  async function submit(decision:keyof typeof verbs): Promise<void> {
    if (!snapshot || saving || !confirm(stage.id + ' · ' + verbs[decision] + '？将写入对应路线图。')) return
    setSaving(true)
    fail('')
    try {
      const result = await request(z.object({roadmap:z.string()}),query,{method:'POST',
        body:JSON.stringify({stage:stage.id,revision:snapshot.revision,decision,comment,checked})})
      saved(result.roadmap)
      write('')
      setDirty(false)
      notify('已记录 · ' + verbs[decision])
    } catch (cause) { fail(String(cause)) }
    finally { setSaving(false) }
  }
  const [reference,setReference] = useState<Reference>()
  function openLink(href:string):void {
    try {
      const target:Reference = resolveReference(item.path,href)
      const index:number = items.findIndex(entry => entry.path === target.path)
      if (index >= 0 && !target.anchor) pick(index)
      else { referenceType(target.path); setReference(target) }
      notify('')
    } catch (cause) { notify(String(cause)) }
  }
  return <>
    {reference && snapshot && <ReferenceDialog initial={reference}
      endpoint={'/api/projects'+query+'&revision='+snapshot.revision} close={() => setReference(undefined)}/>}
    <div className="proofs">
      <small>{stage.id}　/　{isPending(stage) ? '待验收' : stage.status === 'validated' ? '已通过' : stage.status === 'rework' ? '需返工' : stage.status === 'blocked' ? '受阻' : stage.status === 'in_progress' ? '进行中' : '未提交'}</small>
      {stage.validationIssue && <p role="alert">{stage.validationIssue}</p>}
      <h2>{stage.title}</h2><p>{stage.outcome}</p>
      <div className="proofTabs">{items.map((entry,i) => {
        const Icon = icons[entry.type]
        return <button key={i} aria-pressed={i === selected} onClick={() => { pick(i); notify('') }}>
          <Icon/>{entry.title}{snapshot?.errors[i] && ' ⚠'}
        </button>
      })}</div>
      {item?.type === 'image' && imageCount > 1 && snapshot && <div className="gallery" aria-label="图片画廊">
        {items.map((entry,i) => entry.type === 'image' && Math.abs(i-selected) <= 4 && <button
          key={snapshot.revision+i} aria-label={entry.title} aria-pressed={selected === i} onClick={() => pick(i)}>
          <Viewer thumbnail item={entry} openLink={openLink} url={url(i)}/>
        </button>)}
      </div>}
      {notice && <p role="status">{notice}</p>}
      {!item ? <div className="emptyProof">{stage.evidence ?? '尚未登记验收材料'}</div> :
        snapshot && (snapshot.errors[selected] ? <p role="alert">{snapshot.errors[selected]}</p> :
          snapshot.downloadOnly[selected] ? <DownloadReport key={snapshot.revision+selected} url={url(selected)} item={item}/> :
          <Viewer key={snapshot.revision+selected} item={item} openLink={openLink}
            url={url(selected)}/>)}
    </div>
    <div className="verdict">
      <h4>人工验收 <small>{checked.length} / {checks.length}</small></h4>
      {stage.checklist && <p>{stage.acceptance}</p>}
      {checks.map((check,i) => <label key={i}>
        <input type="checkbox" checked={checked.includes(i)} disabled={saving || !isPending(stage)}
          onChange={e => {setDirty(true);setChecked(e.target.checked ? [...checked,i] : checked.filter(n => n !== i))}}/>{check}
      </label>)}
      {stage.assessments?.map((entry,i) => <div className="advice" key={i}>
        <b>评审建议 · {entry.reviewer}</b><p>{entry.summary}</p><small>{entry.evidence}</small>
      </div>)}
      {links.map(row => <a key={row.threadId} href={row.info?.link ?? ''} target="_blank" rel="noreferrer">
        <ExternalLink/> 前往 T3 讨论 · {row.info?.title}</a>)}
      <textarea aria-label="验收意见" disabled={saving} value={comment} maxLength={4000}
        placeholder="记录判断依据或具体返工意见…" onChange={e => {setDirty(true);write(e.target.value)}}/>
      {isPending(stage) && reason && <small>{reason}</small>}
      {error && <p role="alert">{error} <button onClick={() => refresh(retry+1)}>重新核对</button></p>}
      <div className="decisions">
        {isPending(stage) && <>
          <button className="accept" disabled={saving || !snapshot || !!reason} onClick={() => submit('approve')}>通过验收</button>
          <button className="revise" disabled={saving || !snapshot || !comment.trim()} onClick={() => submit('rework')}>要求返工</button>
        </>}
        <button disabled={saving || !snapshot || !comment.trim()} onClick={() => submit('comment')}>保存评价</button>
      </div>
      <small>只更新本地记录，不会启动 Agent。</small>
      <h4>验收历史</h4>
      {!stage.reviews?.length && <small>暂无记录</small>}
      {stage.reviews?.slice().reverse().map(record => <details key={record.at}>
        <summary>{verbs[record.decision]} · {new Date(record.at).toLocaleString()}</summary>
        <p>{record.comment}</p>{record.checked.map((label,i) => <div key={i}>✓ {label}</div>)}
      </details>)}
    </div>
  </>
}
