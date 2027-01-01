import { expect, test } from 'claude-code/testing'

const SURFACE = { plugin: 'zendr-bridge-chat', surface: 'terminal' } as const
const SEND = 'mcp__session-bridge__bridge_send'

test('a message from another session is a bubble with its name and words', async $ => {
  const ui = await $.ui.mount({
    ...SURFACE,
    component: 'UserMessage',
    props: { text: '<peer-session-message id="1767240000000-abc" from="builder" from_role="build" kind="question">\nCan you check the coupon field?\n</peer-session-message>' },
  })
  expect(await ui.find({ type: 'Text', text: 'builder' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Can you check the coupon field?' })).toBeDefined()
  await ui.unmount()
})

test('a message sent is a bubble of its own, ticked once it went', async $ => {
  const ui = await $.ui.mount({
    ...SURFACE,
    component: 'ToolUse',
    props: { tool: SEND, input: { to: 'tester', body: 'Fix that one first, please.' }, output: 'Sent message 1767240000000-abc to tester.' },
  })
  expect(await ui.find({ type: 'Text', text: 'To tester' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Fix that one first, please.' })).toBeDefined()
  await ui.unmount()
})

test('on a light theme the bubbles are light', async ($, on) => {
  on('config.list', () => ({ value: [{ key: 'theme', label: 'Theme', kind: 'choice', value: 'light', provider: { kind: 'engine' }, isLocked: false }] }) as never)
  const ui = await $.ui.mount({
    ...SURFACE,
    component: 'ToolUse',
    props: { tool: SEND, input: { to: 'tester', body: 'Fix that one first, please.' }, output: 'Sent message 1767240000000-abc to tester.' },
  })
  const text = await ui.find({ type: 'Text', text: 'Fix that one first, please.' })
  expect(text?.props.backgroundColor).toBe('#d9fdd3')
  await ui.unmount()
})

// Only the bridge's own messages are a chat: everything else in Claude Code looks as it always did.
test('what a person types, and any other tool, is left alone', async ($, on) => {
  const plain: string[] = []
  on('ui.render', { component: 'UserMessage' }, ($, e) => { plain.push('typed'); const { Text } = $.ui.resolve(e); return <Text>plain</Text> })
  on('ui.render', { component: 'ToolUse' }, ($, e) => { plain.push(e.props.tool); const { Text } = $.ui.resolve(e); return <Text>plain</Text> })
  const typed = await $.ui.mount({ ...SURFACE, component: 'UserMessage', props: { text: 'Tell the builder to fix the cart' } })
  expect(await typed.find({ type: 'Text', text: 'plain' })).toBeDefined()
  await typed.unmount()
  for (const tool of ['Bash', 'mcp__session-bridge__bridge_peers', 'mcp__tg__telegram_send_message']) {
    const ui = await $.ui.mount({ ...SURFACE, component: 'ToolUse', props: { tool, input: { to: 'tester', body: 'hello' } } })
    expect(await ui.find({ type: 'Text', text: 'plain' })).toBeDefined()
    await ui.unmount()
  }
  expect(plain).toEqual(['typed', 'Bash', 'mcp__session-bridge__bridge_peers', 'mcp__tg__telegram_send_message'])
})
