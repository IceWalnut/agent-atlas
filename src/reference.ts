export type Reference = {path:string, anchor:string}

export function resolveReference(source:string, href:string):Reference {
  if (!href || /^[a-z][\w+.-]*:|^\/\//i.test(href)) throw Error('不支持该链接：' + href)
  const [raw,hash = ''] = href.split('#',2)
  const link:string = decodeURIComponent(raw.split('?')[0])
  const anchor:string = decodeURIComponent(hash)
  if (!link) return {path:source,anchor}
  const absolute:boolean = link.startsWith('/') || source.startsWith('/')
  const parts:string[] = link.startsWith('/') ? [] : source.split('/').filter(Boolean).slice(0,-1)
  for (const part of link.split('/')) {
    if (part === '..') {
      if (!parts.length) throw Error('链接超出文档根目录：' + href)
      parts.pop()
    } else if (part && part !== '.') parts.push(part)
  }
  return {path:(absolute ? '/' : '') + parts.join('/'),anchor}
}

export function referenceType(path:string):'markdown' | 'image' | 'text' | 'html' {
  if (/\.(md|markdown)$/i.test(path)) return 'markdown'
  if (/\.(png|jpe?g|gif|webp)$/i.test(path)) return 'image'
  if (/\.(txt|log|json|diff|gd|py|cpp|h|ts|js|yaml|yml)$/i.test(path)) return 'text'
  if (/\.html?$/i.test(path)) return 'html'
  throw Error('无法预览此目录或文件类型：' + path)
}
