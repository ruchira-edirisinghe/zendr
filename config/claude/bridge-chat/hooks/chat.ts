// What the session bridge's messages look like as text, read back into who said what.

export type Said = { id: string; from: string; role?: string; kind: string; at: number; subject?: string; document?: string; body: string }

const unescaped = (v: string) => v.replace(/&quot;/g, '"').replace(/&amp;/g, '&')

/** Every bridge message in `text`: one that came by itself, or several an idle session was given. */
export function messages(text: string): Said[] {
  const out: Said[] = []
  for (const [, head = '', inside = ''] of text.matchAll(/<peer-session-message((?:\s+[a-z_]+="[^"]*")*)>\n([\s\S]*?)\n?<\/peer-session-message>/g)) {
    const a: Record<string, string> = {}
    for (const [, k = '', v = ''] of head.matchAll(/([a-z_]+)="([^"]*)"/g)) a[k] = unescaped(v)
    const lines = inside.split('\n')
    const take = (start: string) => (lines[0]?.startsWith(start) ? lines.shift()?.slice(start.length) : undefined)
    const subject = take('Subject: ')
    const document = take('Handoff document: ')
    if (!a.id || !a.from) continue
    out.push({ id: a.id, from: a.from, role: a.from_role, kind: a.kind ?? 'message', at: Number.parseInt(a.id, 10) || 0, subject, document, body: lines.join('\n').trim() })
  }
  return out
}

/** The time on a bubble, as the clock here shows it. */
export function clock(at: number): string {
  if (!at) return ''
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** One colour for each name, the same wherever that session speaks. */
const NAMES = ['#53bdeb', '#ff9f7a', '#c4a1ff', '#7bd88f', '#ffb3d1', '#e6c35c', '#7fd4c8', '#f2887f']
const NAMES_LIGHT = ['#0b6e99', '#a8480f', '#6b3fb5', '#1a7337', '#a82a5c', '#7a5a00', '#0d6b60', '#b3261e']
export function nameColor(name: string, light = false): string {
  let n = 0
  for (const c of name) n = (n * 31 + (c.codePointAt(0) ?? 0)) >>> 0
  return (light ? NAMES_LIGHT : NAMES)[n % NAMES.length] ?? '#53bdeb'
}

/** The columns `text` needs, up to `most`: a short message gets a short bubble. */
export function widest(lines: readonly string[], most: number): number {
  let w = 0
  for (const line of lines.join('\n').split('\n')) {
    let n = 0
    for (const c of line) n += (c.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1
    w = Math.max(w, n)
    if (w >= most) return most
  }
  return w
}

/** The start of a long message, and how many lines were left out. */
export function start(body: string, width: number, most: number): { text: string; more: number } {
  const rows = (line: string) => Math.max(1, Math.ceil(line.length / Math.max(1, width)))
  const lines = body.split('\n')
  let used = 0
  for (let i = 0; i < lines.length; i++) {
    used += rows(lines[i] ?? '')
    if (used > most && i > 0) return { text: lines.slice(0, i).join('\n').trimEnd(), more: lines.length - i }
  }
  return { text: body, more: 0 }
}
