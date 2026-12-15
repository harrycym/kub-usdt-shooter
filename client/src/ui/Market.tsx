import { ADDRESSES, NETWORK, SKINS } from '@killpot/shared'
import { BuySkin, useWallet } from '../wallet/index.tsx'
import { TEXT } from './text.ts'
import './market.css'

const list = [{ id: 0, name: TEXT.defaultSkin, priceUsdt: '' }, ...SKINS]
const config = ADDRESSES[NETWORK]
// The hackathon build is preview-only, including when contract addresses arrive.
const salesOpen = false
const available = salesOpen && !!(config.skins && config.usdt)
const copy = TEXT.shop

type Selection = { skin: number; equipped: number }

export function SkinList({ skin, equipped, photos, select }: Selection & {
  photos: Record<string, string>; select: (id: number) => void
}) {
  return (
    <section className="catalog">
      <div className="kicker"><i className="bars" />{copy.title}</div>
      <div className="skin-list">
        {list.map(item => (
          <button key={item.id} data-testid={'skin-' + item.id} aria-pressed={skin === item.id}
            onClick={() => select(item.id)}>
            <span className="product-shot">
              {photos[item.id] && <img alt="" src={photos[item.id]} />}
            </span>
            <b>{item.name}</b>
            <small>{equipped === item.id ? copy.equipped : item.id === 0 ? copy.included : copy.price(item.priceUsdt)}</small>
          </button>
        ))}
      </div>
    </section>
  )
}

export function SkinDetails({ skin, equipped, equip, wallet, close }: Selection & {
  equip: (id: number) => void; wallet: () => void; close: () => void
}) {
  const { address, skins } = useWallet()
  const item = list.find(entry => entry.id === skin)!
  const owned = skin === 0 || skins.includes(skin)
  return (
    <section className="details">
      <span className="kicker">{copy.cosmetic}</span>
      <h2>{item.name}</h2>
      <strong>{item.id ? copy.price(item.priceUsdt) : copy.included}</strong>
      <p>{item.id ? copy.gold : copy.standard}</p>
      {owned ? (
        <button className="primary" data-testid="equip" disabled={skin === equipped} onClick={() => equip(skin)}>
          {skin === equipped ? copy.equipped : copy.equip}
        </button>
      ) : !available ? <p className="preview-note" role="status">{copy.unavailable}</p> :
        !address && <button onClick={wallet}>{TEXT.connect}</button>}
      {item.id !== 0 && (available || owned) && address && (
        <BuySkin key={skin} skinId={skin} onBought={() => equip(skin)} />
      )}
      <button data-testid="back" onClick={close}>{TEXT.lobby}</button>
    </section>
  )
}
