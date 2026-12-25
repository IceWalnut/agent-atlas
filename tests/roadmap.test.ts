import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readRoadmap } from '../src/roadmap.ts'

test('仓库路线图可读取', () => {
  assert.ok(readRoadmap(readFileSync('.atlas/roadmap.yaml', 'utf8')).layers.length)
})
function item(id: string, dependsOn: string[] = [], status: string = 'planned') {
  return { id, title: id, dependsOn, status, outcome: '交付', acceptance: '验收' }
}
function read(...stages: ReturnType<typeof item>[]) {
  return readRoadmap(JSON.stringify({ project: 'Atlas', goal: '目标', next: '试用', stages }))
}
test('按依赖分层，允许乱序和并行', () => {
  const plan = read(item('C',['A','B']), item('A'), item('B'))
  assert.deepEqual(plan.layers.map(layer => layer.map(s => s.id)), [['A','B'],['C']])
})
test('定位错误阶段', () => {
  assert.throws(() => read(item('A'),item('A')), /重复阶段 A/)
  assert.throws(() => read(item('A',['X'])), /不存在的阶段 X/)
  assert.throws(() => read(item('A',['B']),item('B',['A'])), /循环依赖/)
  assert.throws(() => read(item('A',[],'validated')), /缺少验收证据/)
  assert.throws(() => read(item('A',[],'blocked')), /缺少说明/)
})
