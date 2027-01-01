import { expect, test } from 'claude-code/testing'
import { messages, nameColor, start, widest } from '../hooks/chat'

const one = (id: string, from: string, body: string, more = '') => `<peer-session-message id="${id}" from="${from}"${more}>\n${body}\n</peer-session-message>`

test('a message is read back into who said what', () => {
  const [m] = messages(one('1767240000000-abc', 'builder', 'Subject: Cart totals\nDone.\n\nAll 32 pass.', ' from_role="build" kind="reply"'))
  expect(m).toEqual({ id: '1767240000000-abc', from: 'builder', role: 'build', kind: 'reply', at: 1767240000000, subject: 'Cart totals', document: undefined, body: 'Done.\n\nAll 32 pass.' })
})

test('several messages come out in order, and quotes in a name are undone', () => {
  const said = messages(`Two came:\n${one('1-a', 'builder', 'First')}\n${one('2-b', 'R&amp;D &quot;x&quot;', 'Second')}`)
  expect(said.map(m => [m.from, m.body])).toEqual([['builder', 'First'], ['R&D "x"', 'Second']])
})

test('what a person typed is no message', () => {
  expect(messages('fix the <peer-session-message> tag')).toEqual([])
  expect(messages('')).toEqual([])
})

test('a bubble is as wide as its longest line, and no wider than it may be', () => {
  expect(widest(['ok', 'a longer line'], 40)).toBe(13)
  expect(widest(['x'.repeat(90)], 40)).toBe(40)
  expect(widest(['日本'], 40)).toBe(4)
})

test('a long message shows its start and says how much is left', () => {
  const body = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n')
  const { text, more } = start(body, 40, 16)
  expect(text.split('\n').length).toBe(16)
  expect(more).toBe(14)
  expect(start('short', 40, 16)).toEqual({ text: 'short', more: 0 })
})

test('a name keeps its colour', () => {
  expect(nameColor('builder')).toBe(nameColor('builder'))
})
