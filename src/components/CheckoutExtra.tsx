// Pezzi del checkout (pagina dell'ordine): codice sconto e ticket sull'acquisto.
// Il database è in supabase/checkout.sql.
import { useState, type FormEvent } from 'react'
import { formatDataOra, formatEuro } from '../lib/format'
import type { CheckoutOrdine, TicketOrdine } from '../lib/ordini'
import { notificaTicket } from '../lib/push'
import { messaggioErrore, supabase } from '../lib/supabase'
import { ATTESA_CHAT, useAggiornamento } from '../lib/ticket'
import type { TicketPubblico } from '../lib/types'
import { esegui, useQuery } from '../lib/useQuery'
import { Chat } from './Chat'
import { Icon } from './Icon'
import { Caricamento, MessaggioErrore, Spinner } from './ui'

export function CodiceSconto({ token, checkout, onCambiato }: { token: string; checkout: CheckoutOrdine; onCambiato: () => Promise<void> }) {
  const [codice, setCodice] = useState('')
  const [attesa, setAttesa] = useState(false)
  const [errore, setErrore] = useState<string | null>(null)

  async function applica(valore: string) {
    setErrore(null)
    setAttesa(true)
    try {
      const r = await esegui<{ errore?: string }>(supabase.rpc('applica_codice_sconto', { p_token: token, p_codice: valore }))
      if (r?.errore) return setErrore(r.errore)
      setCodice('')
      await onCambiato()
    } catch (e) {
      setErrore(messaggioErrore(e))
    } finally {
      setAttesa(false)
    }
  }

  return (
    <div className="space-y-2">
      {checkout.codice_sconto ? (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">
          <span className="flex min-w-0 items-center gap-2">
            <Icon name="check" className="h-4 w-4 shrink-0" />
            <span className="break-all">
              Codice <strong>{checkout.codice_sconto}</strong>: risparmi {formatEuro(checkout.sconto_importo)}
            </span>
          </span>
          <button type="button" className="font-semibold underline" disabled={attesa} onClick={() => applica('')}>
            Togli
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            if (codice.trim()) applica(codice)
          }}
        >
          <label className="label" htmlFor="codice-sconto">
            Hai un codice sconto?
          </label>
          <div className="flex gap-2">
            <input
              id="codice-sconto"
              value={codice}
              onChange={(e) => setCodice(e.target.value.toUpperCase())}
              maxLength={30}
              className="input min-w-0 flex-1 uppercase"
              autoComplete="off"
              autoCapitalize="characters"
            />
            <button className="btn-secondary" disabled={attesa || !codice.trim()}>
              {attesa && <Spinner className="h-4 w-4" />} Applica
            </button>
          </div>
        </form>
      )}
      {errore && <MessaggioErrore>{errore}</MessaggioErrore>}
    </div>
  )
}

/** Conversazione di un ticket dentro la pagina dell'ordine. */
function Conversazione({ token, onNovita }: { token: string; onNovita: () => void }) {
  const { dati, caricamento, errore, ricarica, setDati } = useQuery(
    () => esegui<TicketPubblico | null>(supabase.rpc('leggi_ticket', { p_token: token })),
    [token],
  )
  const aggiorna = async () => {
    const { data } = await supabase.rpc('leggi_ticket', { p_token: token })
    if (data?.messaggi) setDati(data as TicketPubblico)
  }
  useAggiornamento(aggiorna, ATTESA_CHAT, !!dati)

  if (caricamento && !dati) return <Caricamento />
  if (errore || !dati) return <MessaggioErrore onRiprova={ricarica}>{errore ?? 'Conversazione non trovata.'}</MessaggioErrore>
  return (
    <Chat
      messaggi={dati.messaggi}
      mio="richiedente"
      avviso={dati.stato === 'chiuso' ? 'Il ticket è chiuso: scrivendo lo riapri.' : undefined}
      onInvia={async (testo) => {
        await esegui(supabase.rpc('scrivi_ticket', { p_token: token, p_testo: testo }))
        notificaTicket()
        await aggiorna()
        onNovita()
      }}
    />
  )
}

export function TicketAcquisto({ token, ticket, onCambiato }: { token: string; ticket: TicketOrdine[]; onCambiato: () => Promise<void> }) {
  const [aperto, setAperto] = useState<string | null>(null)
  const [scrivi, setScrivi] = useState(false)
  const [testo, setTesto] = useState('')
  const [attesa, setAttesa] = useState(false)
  const [errore, setErrore] = useState<string | null>(null)

  async function apri(e: FormEvent) {
    e.preventDefault()
    setErrore(null)
    if (testo.trim().length < 10) return setErrore('Scrivi almeno 10 caratteri.')
    setAttesa(true)
    try {
      const r = await esegui<{ token: string }>(supabase.rpc('apri_ticket_ordine', { p_token: token, p_messaggio: testo.trim() }))
      notificaTicket()
      setTesto('')
      setScrivi(false)
      setAperto(r.token)
      await onCambiato()
    } catch (err) {
      setErrore(messaggioErrore(err))
    } finally {
      setAttesa(false)
    }
  }

  return (
    <section className="card space-y-4 p-5 sm:p-6" aria-labelledby="titolo-ticket">
      <div>
        <h2 id="titolo-ticket" className="text-lg font-bold text-slate-900">
          Domande su questo acquisto?
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Apri un ticket: ti rispondiamo qui. La conversazione resta salvata insieme al tuo ordine, la ritrovi riaprendo questa pagina.
        </p>
      </div>

      {ticket.length > 0 && (
        <ul className="space-y-3">
          {ticket.map((t) => (
            <li key={t.token} className="space-y-3">
              <button
                type="button"
                aria-expanded={aperto === t.token}
                onClick={() => setAperto(aperto === t.token ? null : t.token)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3 text-left text-sm hover:border-slate-300"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-slate-900">{t.oggetto}</span>
                  <span className="text-xs text-slate-500">
                    Ticket n. {t.numero} · {t.stato} · {formatDataOra(t.ultimo_messaggio_il)}
                  </span>
                </span>
                {t.da_leggere && aperto !== t.token ? (
                  <span className="shrink-0 rounded-full bg-lime-accento px-2.5 py-0.5 text-xs font-bold text-brand-950">Nuova risposta</span>
                ) : (
                  <Icon name="chat" className="h-5 w-5 shrink-0 text-slate-400" />
                )}
              </button>
              {aperto === t.token && <Conversazione token={t.token} onNovita={onCambiato} />}
            </li>
          ))}
        </ul>
      )}

      {scrivi ? (
        <form onSubmit={apri} className="space-y-3">
          <label className="block">
            <span className="label">Il tuo messaggio</span>
            <textarea value={testo} onChange={(e) => setTesto(e.target.value)} rows={4} maxLength={4000} className="input" autoFocus />
          </label>
          {errore && <MessaggioErrore>{errore}</MessaggioErrore>}
          <div className="flex gap-2">
            <button className="btn-primary" disabled={attesa}>
              {attesa && <Spinner className="h-4 w-4" />} Invia
            </button>
            <button type="button" className="btn-ghost" onClick={() => setScrivi(false)}>
              Annulla
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn-secondary" onClick={() => setScrivi(true)}>
          <Icon name="chat" className="h-4 w-4" /> {ticket.length ? 'Apri un altro ticket' : 'Apri un ticket'}
        </button>
      )}
    </section>
  )
}
