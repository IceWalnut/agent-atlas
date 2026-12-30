import { z } from 'zod'

export const threadIdSchema = z.union([z.uuid(),z.string().regex(/^mcp:launch:[a-f0-9]{64}$/)])
export const threadInfo = z.object({
  threadId:threadIdSchema, title:z.string(), status:z.string(), model:z.string(),
  link:z.string().regex(/^https:\/\/app\.t3\.codes\/threads\/[\w-]+\/(?:[\w-]+|mcp(?:%3A|:)launch(?:%3A|:)[a-f0-9]{64})$/i).nullish(),
  pendingRequestCount:z.number().default(0), archived:z.boolean().default(false)
})
export type ThreadInfo = z.infer<typeof threadInfo>
export const target = z.object({stream:z.string().regex(/^[a-z][a-z0-9-]{0,47}$/).optional(),stage:z.string().min(1).max(200).nullable(),threadId:threadIdSchema})
export const binding = target.extend({ bookmark:threadInfo.pick({title:true,link:true}).optional(), past:z.boolean().optional() })
export type Binding = z.infer<typeof binding>
export const connection = binding.extend({
  info:threadInfo.optional(), checkedAt:z.string().optional(), error:z.string().optional()
})
export type Connection = z.infer<typeof connection>

export function threadIdFrom(input: string): string {
  const value: string = input.trim()
  if (threadIdSchema.safeParse(value).success) return value
  const url: URL = new URL(value)
  if (!((url.origin === 'https://app.t3.codes' && url.pathname.startsWith('/threads/')) ||
        (url.protocol === 't3-thread:' && url.host === 'v2'))) throw Error('请粘贴本机 T3 Thread 链接或 ID')
  const id: string = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '')
  if (!threadIdSchema.safeParse(id).success) throw Error('Thread ID 格式不正确')
  return id
}

export function forStage(rows:Connection[], id:string): Connection[] {
  const stream:string = id.includes('/') ? id.split('/')[0] : 'main'
  const direct: Connection[] = rows.filter(row => row.stage === id && !row.past)
  return direct.length ? direct : rows.filter(row => row.stage === null && !row.past && (row.stream ?? 'main') === stream)
}
