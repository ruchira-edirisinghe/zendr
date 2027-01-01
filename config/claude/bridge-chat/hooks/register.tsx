// The session bridge's messages as a chat: another session's on the left, this one's on the
// right. Only the drawing changes; what Claude reads and what is stored stay as they were.
import type { EngineInterface, Register } from 'claude-code'
import { clock, messages, nameColor, start, widest } from './chat'

const DARK = { theirs: '#202c33', mine: '#005c4b', text: '#e9edef', quiet: '#8fa3ad', quietMine: '#8fc9ba', mark: '#53bdeb', me: '#7fe0c3', bad: '#ff9b9b' }
// On a light terminal: grey for the others (white wouldn't show on white), light green for its own.
const LIGHT: typeof DARK = { theirs: '#e9edef', mine: '#d9fdd3', text: '#111b21', quiet: '#5b6b74', quietMine: '#4d6b57', mark: '#0b6e99', me: '#006b54', bad: '#b3261e' }
const LINES = 16
const KINDS: Record<string, string> = { question: 'asks', reply: 'reply', 'review-request': 'review', status: 'status', handoff: 'handoff' }

type Bubble = { mine: boolean; name: string; note?: string; title?: string; body: string; foot: string; failed?: boolean }

// Claude Code's own theme, asked again now and then: it can change while the chat is on screen.
let light = false
let asked = 0
async function theme($: EngineInterface): Promise<boolean> {
  if (Date.now() - asked > 3000) {
    asked = Date.now()
    try {
      const rows = await $.config.list()
      light = String(rows.find(row => row.key === 'theme')?.value ?? '').startsWith('light')
    } catch {}
  }
  return light
}

export const register: Register = on => {
  // biome-ignore lint: the element table is the surface's own
  const bubble = (table: any, b: Bubble, columns: number, whole: boolean, isLight: boolean) => {
    const { Box, Text } = table
    const c = isLight ? LIGHT : DARK, fill = b.mine ? c.mine : c.theirs, quiet = b.mine ? c.quietMine : c.quiet
    const most = Math.max(18, Math.min(columns - 4, Math.round(columns * (columns < 70 ? 0.86 : 0.72)), 96) - 4)
    const head = b.note ? `${b.name}  ${b.note}` : b.name
    const { text, more } = whole ? { text: b.body, more: 0 } : start(b.body, most, LINES)
    const width = Math.max(widest([head, b.title ?? '', text], most), b.foot.length + 2, 10)
    return (
      <Box flexDirection="row" justifyContent={b.mine ? 'flex-end' : 'flex-start'} marginTop={1} width="100%" paddingRight={b.mine ? 1 : 0}>
        <Box flexDirection="column" width={width + 2} flexShrink={0}>
          <Text color={fill} wrap="clip">{`▗${'▄'.repeat(width)}▖`}</Text>
          <Box flexDirection="column" backgroundColor={fill} paddingX={1} width={width + 2}>
          <Box flexDirection="row" justifyContent="space-between">
            <Text bold color={b.mine ? c.me : nameColor(b.name, isLight)} backgroundColor={fill} wrap="truncate-end">{b.name}</Text>
            {b.note ? <Text color={quiet} backgroundColor={fill}> {b.note}</Text> : null}
          </Box>
          {b.title ? <Text bold color={c.text} backgroundColor={fill}>{b.title}</Text> : null}
          <Text color={c.text} backgroundColor={fill}>{text}</Text>
          {more > 0 ? <Text color={c.mark} backgroundColor={fill}>{`${more} more lines, ctrl+o shows all`}</Text> : null}
          <Box flexDirection="row" justifyContent="flex-end">
            <Text color={b.failed ? c.bad : quiet} backgroundColor={fill}>{b.foot}</Text>
          </Box>
          </Box>
          <Text color={fill} wrap="clip">{`▝${'▀'.repeat(width)}▘`}</Text>
        </Box>
      </Box>
    )
  }

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const said = messages(e.props.text)
    if (said.length === 0) return next(e)
    const table = $.ui.resolve(e)
    const { Box } = table
    const columns = e.viewport?.columns ?? 80, isLight = await theme($)
    return (
      <Box flexDirection="column" width="100%">
        {said.map(m => bubble(table, { mine: false, name: m.from, note: [m.role && m.role !== 'general' && m.role !== 'human' ? m.role : '', KINDS[m.kind] ?? ''].filter(Boolean).join(' · '), title: m.subject, body: m.document ? `${m.body}\n\n${m.document}` : m.body, foot: clock(m.at) }, columns, e.props.isExpanded, isLight))}
      </Box>
    )
  }).catch(($, e, next) => next(e))

  for (const tool of ['mcp__session-bridge__bridge_send', 'mcp__session-bridge__bridge_handoff']) {
    on('ui.render', { component: 'ToolUse', props: { tool } }, async ($, e, next) => {
      const a = (e.props.input ?? {}) as Record<string, unknown>
      const s = (k: string) => (typeof a[k] === 'string' ? (a[k] as string).trim() : '')
      const body = [s('body') || s('summary'), s('next_steps') && `Next:\n${s('next_steps')}`].filter(Boolean).join('\n\n')
      if (!body || !s('to')) return next(e)
      const failed = e.props.isErrored || e.props.isInterrupted
      const sentAt = / (\d{13})-\w+ /.exec(typeof e.props.output === 'string' ? e.props.output : JSON.stringify(e.props.output ?? ''))?.[1]
      const foot = failed ? 'Not sent' : e.props.isRunning ? 'Sending…' : `${clock(Number(sentAt ?? 0))} ✓✓`.trim()
      return bubble($.ui.resolve(e), { mine: true, name: `To ${s('to') === '*' ? 'everyone' : s('to')}`, note: tool.endsWith('handoff') ? 'handoff' : KINDS[s('kind')] ?? '', title: s('subject') || s('title'), body, foot, failed }, e.viewport?.columns ?? 80, e.props.isExpanded === true, await theme($))
    }).catch(($, e, next) => next(e))

    // "Sent message … to planner." says what the bubble's ticks already say; an error still shows.
    on('ui.render', { component: 'ToolResult', props: { tool } }, async ($, e, next) => {
      if (e.props.isErrored || e.props.isExpanded) return next(e)
      const text = typeof e.props.output === 'string' ? e.props.output : JSON.stringify(e.props.output ?? '')
      if (!text.startsWith('Sent') && !text.includes('"Sent ')) return next(e)
      const { Box } = $.ui.resolve(e)
      return <Box />
    }).catch(($, e, next) => next(e))
  }
}
