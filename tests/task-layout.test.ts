import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adjacent, card, layoutTasks } from '../src/task-layout.ts'
import type { Task } from '../src/roadmap.ts'

function task(id:string, ...dependsOn:string[]):Task {
  return {id, title:id, status:'planned', dependsOn}
}
const tasks:Task[] = [task('E','D'),task('A'),task('B','A'),task('C','A'),task('D','B','C','A'),task('独立')]

test('横向和纵向布局保留跨层路径、汇合节点与独立任务',()=>{
  for (const horizontal of [true,false]) {
    const {nodes,edges} = layoutTasks(tasks,horizontal)
    assert.equal(nodes.length,6)
    assert.equal(edges.length,6)
    for (const node of nodes) {
      for (const other of nodes) {
        if (node === other) continue
        assert.ok(Math.abs(node.position.x-other.position.x) >= card.width ||
          Math.abs(node.position.y-other.position.y) >= card.height)
      }
    }
    for (const edge of edges) {
      const axis = horizontal ? 'x' : 'y'
      const from = nodes.find(n=>n.task.id===edge.source)!
      const to = nodes.find(n=>n.task.id===edge.target)!
      assert.ok(from.position[axis]<to.position[axis])
      assert.match(edge.path,/^M.*L/)
      assert.doesNotMatch(edge.path,/NaN|undefined/)
    }
  }
})

test('聚焦只包含选中节点和直接依赖，排除不可见边',()=>{
  const ids = adjacent(tasks,'B')
  assert.deepEqual(ids,new Set(['A','B','D']))
  const graph = layoutTasks(tasks.filter(t=>ids.has(t.id)),true)
  assert.equal(graph.edges.length,3)
  assert.equal(layoutTasks([task('only')],true).edges.length,0)
})
