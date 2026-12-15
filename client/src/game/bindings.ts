// KeyboardEvent.code keeps a binding on the same physical key across layouts.
export const defaults = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space',
  sprint: 'ShiftLeft', crouch: 'KeyC', reload: 'KeyR', fire: 'KeyF', scores: 'Tab', camera: 'KeyV',
} as const
export type Action = keyof typeof defaults
export type Bindings = Readonly<Record<Action, string>>
export const actions = Object.keys(defaults) as Action[]

const storageKey = 'killpot.bindings.v1'
const fixed: Partial<Record<Action, string>> = {
  forward: 'ArrowUp', back: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', crouch: 'ControlLeft',
}

export function physicalKey(code: string): string {
  if (code === 'ShiftRight') return 'ShiftLeft'
  if (code === 'ControlRight') return 'ControlLeft'
  return code
}

export function keyLabel(code: string): string {
  if (code === 'ControlLeft') return 'Ctrl'
  if (code === 'MetaLeft') return 'L Cmd'
  return code === 'ShiftLeft' ? 'Shift' : code.replace(/^(Key|Digit)/, '')
}

// Some keyboards send left Command for the physical Ctrl key.
export function crouchModifier(code: string): boolean {
  return code === 'ControlLeft' || code === 'MetaLeft'
}

// Reserve menu shortcuts, system modifiers and the three equipment slots.
export function conflict(map: Bindings, action: Action, code: string): Action | 'reserved' | undefined {
  const key = physicalKey(code)
  if (action === 'crouch' && crouchModifier(key)) return
  const owner = actions.find(a => fixed[a] === key || (a !== action && map[a] === key))
  if (owner) return owner
  if (key === 'Tab' && action === 'scores') return
  if (!/^(Key[A-Z]|Digit[04-9]|Space|ShiftLeft)$/.test(key)) return 'reserved'
}

function valid(map: Bindings): boolean {
  return actions.every(a => typeof map[a] === 'string' && map[a] === physicalKey(map[a]) && !conflict(map, a, map[a]))
}

function load(): Bindings {
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || 'null')
    // Retain older layouts, including a custom action already assigned to V.
    if (parsed && !('camera' in parsed)) {
      parsed.camera = [...'VBNMGHJKLTYUPOIQEXZ'].map(c => 'Key' + c).find(key => !Object.values(parsed).includes(key))
    }
    if (parsed && valid(parsed)) return parsed
  } catch { /* A denied or unreadable preference should not block play. */ }
  return defaults
}

let current = load()
export const bindings = () => current

export function saveBindings(next: Bindings): boolean {
  if (!valid(next)) return false
  try {
    localStorage.setItem(storageKey, JSON.stringify(next))
    current = next
    return true
  } catch {
    return false
  }
}

export function matches(action: Action, code: string): boolean {
  const key = physicalKey(code)
  return current[action] === key || fixed[action] === key
}

export function held(action: Action, down: ReadonlySet<string>): boolean {
  for (const code of down) if (matches(action, code)) return true
  return false
}
