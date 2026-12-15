import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { KEY } from '@killpot/shared'
import {
  actions, bindings, conflict, crouchModifier, defaults, keyLabel, physicalKey, saveBindings, type Action, type Bindings,
} from '../game/bindings.ts'
import { TEXT } from './text.ts'
import './controls.css'

const copy = TEXT.controls
const available = actions.filter(a => a !== 'crouch' || 'crouch' in KEY)
const movement: Action[] = ['forward', 'left', 'back', 'right']

function label(map: Bindings, action: Action) {
  const key = keyLabel(map[action])
  return action === 'crouch' && map.crouch !== 'ControlLeft' ? 'Ctrl / ' + key : key
}

export function DesktopControls() {
  const [open, setOpen] = useState(false)
  const map = bindings()
  const move = movement.map(a => keyLabel(map[a]))
  return <>
    <div className="desktop-controls">
      <button className="edit-controls" data-testid="controls" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <svg aria-hidden="true" viewBox="0 0 24 18" width="22" height="18">
          <rect x="1" y="2" width="22" height="14" rx="2" />
          <path d="M5 6h2m2 0h2m2 0h2m2 0h2M5 9h2m2 0h2m2 0h2m2 0h2M8 12h8" />
        </svg>
        {copy.title}
      </button>
      <dl className="keys">
        <div><dt>{move.join(move.every(k => k.length === 1) ? '' : ' ')}</dt><dd>{copy.move}</dd></div>
        {available.filter(a => !movement.includes(a) && a !== 'fire').map(a =>
          <div key={a}><dt>{label(map, a)}</dt><dd>{copy.names[a]}</dd></div>)}
        <div><dt>Esc</dt><dd>{copy.menu}</dd></div>
      </dl>
    </div>
    {open && createPortal(<Editor close={() => setOpen(false)} />, document.querySelector('#ui')!)}
  </>
}

function Editor({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(bindings)
  const [listening, listen] = useState<Action | null>(null)
  const [pending, setPending] = useState('')
  const [error, report] = useState('')
  function capture(action: Action | null) {
    setPending('')
    report('')
    listen(action)
  }
  useEffect(() => {
    const dialog = ref.current!
    const stop = () => capture(null)
    dialog.showModal()
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', stop)
    return () => {
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', stop)
      dialog.close()
    }
  }, [])

  function assign(code: string) {
    if (!listening) return
    const owner = conflict(draft, listening, code)
    if (owner) {
      report(owner === 'reserved' || !available.includes(owner)
        ? copy.reserved : copy.conflict(keyLabel(code), copy.names[owner]))
      return
    }
    setDraft({ ...draft, [listening]: code })
    capture(null)
  }

  function keyDown(e: KeyboardEvent<HTMLDialogElement>) {
    e.stopPropagation()
    if (!listening) return
    if (e.code === 'Tab') { capture(null); return }
    e.preventDefault()
    if (e.repeat || e.nativeEvent.isComposing) return
    setPending('')
    if (e.code === 'Escape') { capture(null); return }
    const code = physicalKey(e.code)
    // Wait for release so a shortcut like Cmd+C never binds its modifier.
    if (listening === 'crouch' && crouchModifier(code) && !e.altKey && !e.shiftKey && !(e.ctrlKey && e.metaKey)) {
      setPending(e.code)
      report('')
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) { report(copy.reserved); return }
    assign(e.code === 'Backspace' ? defaults[listening] : code)
  }

  function keyUp(e: KeyboardEvent<HTMLDialogElement>) {
    if (pending && e.code === pending) assign(physicalKey(pending))
  }

  return <dialog ref={ref} className="control-editor" aria-labelledby="controls-title" data-testid="control-editor"
    onKeyDown={keyDown} onKeyUp={keyUp} onCancel={close} onClick={e => { if (e.target === e.currentTarget) close() }}>
    <section>
      <div className="kicker"><i className="bars" />{copy.device}</div>
      <h2 id="controls-title">{copy.title}</h2>
      <div className="control-grid">
        {available.map(action => <button key={action} data-testid={'bind-' + action}
          aria-pressed={action === listening} onClick={() => capture(action === listening ? null : action)}>
          {copy.names[action]}
          <kbd>{action === listening ? (pending ? keyLabel(physicalKey(pending)) : copy.listen) : label(draft, action)}</kbd>
        </button>)}
      </div>
      <div role="status" className={error ? 'bind-error' : ''}>
        {error || (pending ? copy.release : listening ? copy.stop : copy.edit)}
      </div>
      <div className="fixed-controls">
        <span>{copy.mouse}</span><span>{copy.click}</span><span>{copy.zoom}</span><span>{copy.arrows}</span>
      </div>
      <div className="control-actions">
        <button data-testid="reset-controls" onClick={() => { capture(null); setDraft(defaults) }}>{copy.reset}</button>
        <button data-testid="cancel-controls" onClick={close}>{copy.cancel}</button>
        <button data-testid="save-controls" className="primary" disabled={!!listening}
          onClick={() => { if (saveBindings(draft)) close(); else report(copy.failed) }}>{copy.save}</button>
      </div>
    </section>
  </dialog>
}
