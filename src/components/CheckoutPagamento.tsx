// Checkout in stile negozio: a sinistra i passaggi fino al pagamento, a destra il riepilogo con totale e codice sconto.
// Su telefono il riepilogo sta in cima.
import { useState, type ReactNode } from 'react'
import { formatEuro } from '../lib/format'
import { stampaContratto, type CheckoutOrdine, type OrdineCliente } from '../lib/ordini'
import { CodiceSconto } from './CheckoutExtra'
import { Icon } from './Icon'
import { TestoContratto } from './TestoContratto'
import { MessaggioErrore, Spinner } from './ui'

function Passo({ numero, titolo, fatto, children }: { numero: number; titolo: string; fatto?: boolean; children: ReactNode }) {
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="flex items-center gap-3 text-lg font-bold text-slate-900">
        <span
          aria-hidden="true"
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${fatto ? 'bg-lime-accento text-brand-950' : 'bg-brand-950 text-white'}`}
        >
          {fatto ? <Icon name="check" className="h-4 w-4" /> : numero}
        </span>
        {titolo}
      </h2>
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  )
}

function Riga({ etichetta, children, className = 'text-slate-600' }: { etichetta: string; children: ReactNode; className?: string }) {
  return (
    <div className={`flex justify-between gap-4 ${className}`}>
      <dt>{etichetta}</dt>
      <dd className="shrink-0 tabular-nums">{children}</dd>
    </div>
  )
}

export function CheckoutPagamento({
  token,
  ordine,
  checkout,
  firmatario,
  onFirmatario,
  accetto,
  onAccetto,
  inCorso,
  errore,
  onPaga,
  onCambiato,
  children,
}: {
  token: string
  ordine: OrdineCliente
  checkout: CheckoutOrdine | null
  firmatario: string
  onFirmatario: (v: string) => void
  accetto: boolean
  onAccetto: (v: boolean) => void
  inCorso: boolean
  errore: string | null
  onPaga: () => void
  onCambiato: () => Promise<void>
  /** Sotto i passaggi: ticket e dettagli della richiesta */
  children: ReactNode
}) {
  const [intero, setIntero] = useState(false)
  const inProva = ordine.tipo_ordine === 'prova'
  const daPagare = Number(ordine.acconto ?? ordine.prezzo ?? 0)
  const saldo = Number(ordine.prezzo ?? 0) - daPagare
  const firmato = accetto && firmatario.trim().length >= 2

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
      <aside className="lg:sticky lg:top-24 lg:order-2" aria-label="Riepilogo dell'ordine">
        <div className="card overflow-hidden">
          <div className="bg-brand-950 p-5 text-white sm:p-6">
            <p className="text-sm text-brand-100">{inProva ? 'Da pagare ora (mese di prova)' : 'Da pagare ora'}</p>
            <p className="mt-1 font-display text-4xl font-extrabold tracking-tight text-lime-accento tabular-nums" aria-live="polite">
              {formatEuro(daPagare)}
            </p>
          </div>
          <div className="space-y-4 p-5 sm:p-6">
            <div>
              <p className="font-semibold break-words text-slate-900">{ordine.nome_attivita || ordine.tipo_sito || 'Il tuo sito'}</p>
              <p className="text-sm text-slate-500">
                {[ordine.tipo_sito, ordine.pagine, ordine.consegna_giorni ? `consegna in ${ordine.consegna_giorni} giorni` : ''].filter(Boolean).join(' · ')}
              </p>
              {ordine.funzionalita.length > 0 && <p className="mt-1 text-sm text-slate-500">{ordine.funzionalita.join(', ')}</p>}
            </div>

            <dl className="space-y-1.5 border-t border-slate-100 pt-4 text-sm">
              {checkout?.codice_sconto && (
                <>
                  <Riga etichetta="Prezzo prima del codice">
                    <s>{formatEuro(checkout.prezzo_pieno)}</s>
                  </Riga>
                  <Riga etichetta="Sconto" className="font-medium text-emerald-700">
                    −{formatEuro(checkout.sconto_importo)}
                  </Riga>
                </>
              )}
              <Riga etichetta={inProva ? 'Prezzo pieno del sito' : 'Prezzo del sito'} className="font-bold text-slate-900">
                {formatEuro(ordine.prezzo)}
              </Riga>
              {saldo > 0 && <Riga etichetta={inProva ? 'Dopo il mese di prova' : 'Saldo alla consegna'}>{formatEuro(saldo)}</Riga>}
            </dl>

            {saldo > 0 && (
              <p className="text-xs text-slate-500">
                {inProva
                  ? `Il resto di ${formatEuro(saldo)} lo paghi alla fine del mese di prova, solo se decidi di tenere il sito. Se non ti convince, non paghi altro.`
                  : `Il saldo di ${formatEuro(saldo)} è dovuto alla consegna del sito.`}
              </p>
            )}

            {checkout && (
              <div className="border-t border-slate-100 pt-4">
                <CodiceSconto token={token} checkout={checkout} onCambiato={onCambiato} />
              </div>
            )}
          </div>
        </div>
      </aside>

      <div className="min-w-0 space-y-6 lg:order-1">
        <Passo numero={1} titolo="Il tuo preventivo" fatto>
          <p className="text-sm text-slate-600">
            Importo confermato da FormaWeb per <strong>{ordine.cliente_nome}</strong> ({ordine.cliente_email}).
          </p>
          {ordine.nota_preventivo && <p className="rounded-xl bg-slate-50 p-3 text-sm whitespace-pre-line text-slate-700">{ordine.nota_preventivo}</p>}
        </Passo>

        <Passo numero={2} titolo="Contratto e firma" fatto={firmato}>
          <p className="text-sm text-slate-600">Leggilo con calma: è già compilato con i tuoi dati e quelli del tuo ordine.</p>
          {ordine.contratto ? (
            <>
              <TestoContratto testo={ordine.contratto} className={intero ? 'max-h-[70vh]' : 'max-h-48'} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-ghost text-xs" aria-expanded={intero} onClick={() => setIntero(!intero)}>
                  <Icon name="eye" className="h-4 w-4" /> {intero ? 'Riduci' : 'Ingrandisci'}
                </button>
                <button type="button" className="btn-ghost text-xs" onClick={() => stampaContratto(ordine.contratto!, `Contratto ${ordine.numero_ordine}`)}>
                  <Icon name="download" className="h-4 w-4" /> Stampa / salva in PDF
                </button>
              </div>
            </>
          ) : (
            <MessaggioErrore>Il contratto non è disponibile. Contattaci.</MessaggioErrore>
          )}
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-700">
            <input type="checkbox" checked={accetto} onChange={(e) => onAccetto(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-600" />
            Ho letto il contratto e lo accetto integralmente.
          </label>
          <label className="block">
            <span className="label">Scrivi nome e cognome per firmare</span>
            <input value={firmatario} onChange={(e) => onFirmatario(e.target.value)} maxLength={200} className="input" autoComplete="name" />
          </label>
        </Passo>

        <Passo numero={3} titolo="Pagamento">
          {errore && <MessaggioErrore>{errore}</MessaggioErrore>}
          <button onClick={onPaga} disabled={!firmato || inCorso || !ordine.contratto} className="btn-primary w-full py-4 text-base">
            {inCorso ? <Spinner className="h-4 w-4" /> : <Icon name="lock" className="h-4 w-4" />} {inProva ? 'Accetta e paga la prova' : 'Accetta e paga'} {formatEuro(daPagare)}
          </button>
          {!firmato && <p className="text-sm text-amber-800">Per pagare, accetta il contratto e firma al passaggio 2.</p>}
          <p className="text-xs text-slate-500">Pagamento sicuro con carta tramite Stripe. Dopo il pagamento ti arriva il contratto compilato.</p>
        </Passo>

        {children}
      </div>
    </div>
  )
}
