// A QR code of a link, drawn as SVG, and a button that copies the link. The encoder only loads when one is shown.
import { useEffect, useState } from 'react'
import { TEXT } from './text.ts'
import './qr.css'

export function Qr({ text, label }: { text: string; label: string }) {
  const [code, setCode] = useState<{ text: string; size: number; d: string } | null>(null)
  useEffect(() => {
    let on = true
    void import('uqr').then(({ encode }) => {
      const { data, size } = encode(text, { ecc: 'M', border: 2 })
      let d = ''
      data.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x} ${y}h1v1h-1z` }))
      if (on) setCode({ text, size, d })
    })
    return () => { on = false }
  }, [text])
  if (code?.text !== text) return <div className="qr" role="img" aria-label={label} />
  return (
    <svg className="qr" role="img" aria-label={label} viewBox={`0 0 ${code.size} ${code.size}`} shapeRendering="crispEdges">
      <rect width={code.size} height={code.size} fill="#fff" />
      <path d={code.d} fill="#05080c" />
    </svg>
  )
}

/** The link without https:// and the trailing slash, short enough to read off a projector. */
export const shortLink = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/(\?|$)/, '$1')

export function CopyLink({ url, label = TEXT.watch.copy }: { url: string; label?: string }) {
  const [copied, setCopied] = useState<'ready' | 'copied' | 'manual'>('ready')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied('copied')
    } catch {
      setCopied('manual')
    }
  }
  return <>
    <button className="copy-link" data-testid="copy-watch" onClick={copy}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M15 5V3H3v12h2" /></svg>
      <span aria-live="polite">{copied === 'copied' ? TEXT.watch.copied : label}</span>
    </button>
    {copied === 'manual' && <input aria-label={label} value={url} readOnly autoFocus onFocus={(e) => e.currentTarget.select()} />}
  </>
}
