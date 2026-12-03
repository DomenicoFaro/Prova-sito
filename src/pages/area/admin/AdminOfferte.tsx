import { useState, type FormEvent } from 'react'
import { Caricamento, MessaggioErrore, MessaggioSuccesso, Spinner } from '../../../components/ui'
import { oggiInItalia, prezzoStima, type Impostazioni } from '../../../lib/configuratore'
import { formatData, formatEuro, parseNumero } from '../../../lib/format'
import { messaggioErrore, supabase } from '../../../lib/supabase'
import { esegui, useQuery } from '../../../lib/useQuery'

function StatoOfferta({ attiva, scadenza }: { attiva: boolean; scadenza: string }) {
  const [classe, testo] = !attiva
    ? ['bg-slate-100 text-slate-600', 'Spenta']
    : scadenza < oggiInItalia()
      ? ['bg-amber-50 text-amber-700', `Scaduta il ${formatData(scadenza)}`]
      : ['bg-emerald-50 text-emerald-700', `Online fino al ${formatData(scadenza)}`]
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${classe}`}>{testo}</span>
}

function Modulo({ impostazioni, onSalvato }: { impostazioni: Impostazioni; onSalvato: () => void }) {
  const [ribasso, setRibasso] = useState(impostazioni.ribasso_stima ?? '0')
  const [sconto, setSconto] = useState(impostazioni.offerta_sconto ?? '0')
  const [scadenza, setScadenza] = useState(impostazioni.offerta_scadenza ?? '')
  const [scadenzaProva, setScadenzaProva] = useState(impostazioni.prova_offerta_scadenza ?? '')
  const [attesa, setAttesa] = useState(false)
  const [errore, setErrore] = useState<string | null>(null)
  const [ok, setOk] = useState(false)

  const r = parseNumero(ribasso)
  const s = parseNumero(sconto)
  const valida = (n: number) => Number.isFinite(n) && n >= 0 && n <= 99
  const esempio = valida(r) ? prezzoStima(300, r) : null

  async function salva(e: FormEvent) {
    e.preventDefault()
    setErrore(null)
    setOk(false)
    if (!valida(r)) return setErrore('Il ribasso dei prezzi mostrati deve essere tra 0 e 99.')
    if (!valida(s)) return setErrore('Lo sconto dell’offerta deve essere tra 0 e 99.')
    if (s > 0 && !scadenza) return setErrore('Indica fino a quando vale lo sconto.')
    setAttesa(true)
    try {
      // Il database accetta al massimo due cifre intere: si salva con due decimali al più
      const testo = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')
      await esegui(
        supabase.from('configuratore_impostazioni').upsert([
          { chiave: 'ribasso_stima', valore: testo(r) },
          { chiave: 'offerta_sconto', valore: testo(s) },
          { chiave: 'offerta_scadenza', valore: scadenza },
          { chiave: 'prova_offerta_scadenza', valore: scadenzaProva },
        ]),
      )
      setOk(true)
      onSalvato()
    } catch (err) {
      setErrore(messaggioErrore(err))
    } finally {
      setAttesa(false)
    }
  }

  return (
    <form onSubmit={salva} className="max-w-3xl space-y-5">
      <section className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-slate-900">Sconto sull&apos;acquisto del sito</h3>
          <StatoOfferta attiva={Number(parseNumero(impostazioni.offerta_sconto ?? '0')) > 0} scadenza={impostazioni.offerta_scadenza ?? ''} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="label">Sconto (%)</span>
            <input value={sconto} onChange={(e) => setSconto(e.target.value)} inputMode="decimal" className="input" />
            <span className="mt-1 block text-xs text-slate-500">0 = offerta spenta. Non si applica alla prova.</span>
          </label>
          <label className="block">
            <span className="label">Valido fino al (compreso)</span>
            <input type="date" value={scadenza} onChange={(e) => setScadenza(e.target.value)} className="input" />
            <span className="mt-1 block text-xs text-slate-500">Dal giorno dopo sparisce da sola dal sito.</span>
          </label>
        </div>
      </section>

      <section className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-slate-900">Offerta «Prova il tuo sito»</h3>
          <StatoOfferta attiva={Boolean(impostazioni.prova_offerta_scadenza)} scadenza={impostazioni.prova_offerta_scadenza ?? ''} />
        </div>
        <label className="block max-w-xs">
          <span className="label">In evidenza tra le offerte fino al</span>
          <input type="date" value={scadenzaProva} onChange={(e) => setScadenzaProva(e.target.value)} className="input" />
        </label>
        <p className="text-xs text-slate-500">
          Il prezzo della prova si cambia in <strong>Listino prezzi e servizi → Impostazioni</strong>. Dopo la scadenza sparisce solo il riquadro
          dell&apos;offerta: la prova resta ordinabile al prezzo impostato, finché non lo cambi.
        </p>
      </section>

      <section className="card space-y-4 p-5">
        <h3 className="font-semibold text-slate-900">Prezzi mostrati ai clienti</h3>
        <label className="block max-w-xs">
          <span className="label">Ribasso rispetto al listino (%)</span>
          <input value={ribasso} onChange={(e) => setRibasso(e.target.value)} inputMode="decimal" className="input" />
        </label>
        <p className="text-sm text-slate-600">
          I clienti vedono prezzi indicativi («circa»).
          {esempio != null && (
            <>
              {' '}
              Esempio: una voce da 300 € a listino compare come <strong>circa {esempio} €</strong>.
            </>
          )}{' '}
          Il prezzo finale lo scrivi tu su ogni preventivo.
        </p>
      </section>

      {errore && <MessaggioErrore>{errore}</MessaggioErrore>}
      {ok && <MessaggioSuccesso>Offerte salvate. Sono già visibili sul sito e valgono per le nuove richieste.</MessaggioSuccesso>}
      <button className="btn-primary" disabled={attesa}>
        {attesa && <Spinner className="h-4 w-4" />} Salva offerte
      </button>
    </form>
  )
}

interface Codice {
  codice: string
  tipo: 'percentuale' | 'importo'
  valore: number
  scadenza: string | null
  usi_max: number | null
  vale_prova: boolean
  attivo: boolean
}

/** Codici che il cliente scrive al checkout (supabase/checkout.sql). */
function CodiciSconto() {
  const { dati, errore, ricarica } = useQuery(async () => {
    const [codici, ordini] = await Promise.all([
      esegui<Codice[]>(supabase.from('codici_sconto').select('*').order('created_at', { ascending: false })),
      esegui<{ codice_sconto: string | null }[]>(supabase.from('ordini_siti').select('codice_sconto').eq('stato', 'pagato')),
    ])
    return { codici, usi: ordini.map((o) => o.codice_sconto) }
  })
  const [codice, setCodice] = useState('')
  const [tipo, setTipo] = useState<Codice['tipo']>('percentuale')
  const [valore, setValore] = useState('')
  const [scadenza, setScadenza] = useState('')
  const [usiMax, setUsiMax] = useState('')
  const [valeProva, setValeProva] = useState(true)
  const [attesa, setAttesa] = useState(false)
  const [problema, setProblema] = useState<string | null>(null)

  async function azione(f: () => Promise<unknown>) {
    setProblema(null)
    setAttesa(true)
    try {
      await f()
      ricarica()
    } catch (e) {
      setProblema((e as { code?: string }).code === '23505' ? 'Esiste già un codice con questo nome.' : messaggioErrore(e))
    } finally {
      setAttesa(false)
    }
  }

  function crea(e: FormEvent) {
    e.preventDefault()
    const nome = codice.trim().toUpperCase()
    const v = parseNumero(valore)
    const usi = usiMax.trim() === '' ? null : Number(usiMax)
    if (!/^[A-Z0-9_-]{3,30}$/.test(nome)) return setProblema('Il codice: da 3 a 30 caratteri, solo lettere, numeri, - e _.')
    if (!(v > 0) || (tipo === 'percentuale' && v > 99)) return setProblema(tipo === 'percentuale' ? 'La percentuale va da 1 a 99.' : 'Inserisci l’importo dello sconto.')
    if (usi != null && (!Number.isInteger(usi) || usi < 1)) return setProblema('Il numero di utilizzi deve essere un intero maggiore di 0.')
    azione(async () => {
      await esegui(
        supabase.from('codici_sconto').insert({ codice: nome, tipo, valore: v, scadenza: scadenza || null, usi_max: usi, vale_prova: valeProva }),
      )
      setCodice('')
      setValore('')
      setScadenza('')
      setUsiMax('')
    })
  }

  return (
    <section className="card mt-5 max-w-3xl space-y-4 p-5">
      <div>
        <h3 className="font-semibold text-slate-900">Codici sconto</h3>
        <p className="mt-1 text-sm text-slate-600">
          Il cliente li scrive al checkout. Lo sconto si calcola sul prezzo del preventivo che hai inviato (quindi si somma a un&apos;eventuale offerta
          già compresa lì).
        </p>
      </div>

      {errore ? (
        <MessaggioErrore onRiprova={ricarica}>
          {errore} Hai eseguito <code>supabase/checkout.sql</code>?
        </MessaggioErrore>
      ) : (
        <>
          <form onSubmit={crea} className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className="label">Codice</span>
              <input value={codice} onChange={(e) => setCodice(e.target.value.toUpperCase())} maxLength={30} className="input uppercase" placeholder="AMICI10" />
            </label>
            <label className="block">
              <span className="label">Tipo</span>
              <select value={tipo} onChange={(e) => setTipo(e.target.value as Codice['tipo'])} className="input">
                <option value="percentuale">Percentuale (%)</option>
                <option value="importo">Importo fisso (€)</option>
              </select>
            </label>
            <label className="block">
              <span className="label">Sconto</span>
              <input value={valore} onChange={(e) => setValore(e.target.value)} inputMode="decimal" className="input" placeholder={tipo === 'percentuale' ? '10' : '50'} />
            </label>
            <label className="block">
              <span className="label">Scade il (facoltativo)</span>
              <input type="date" value={scadenza} onChange={(e) => setScadenza(e.target.value)} className="input" />
            </label>
            <label className="block">
              <span className="label">Utilizzi massimi</span>
              <input value={usiMax} onChange={(e) => setUsiMax(e.target.value)} inputMode="numeric" className="input" placeholder="Senza limite" />
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 self-end pb-3 text-sm text-slate-700">
              <input type="checkbox" checked={valeProva} onChange={(e) => setValeProva(e.target.checked)} className="h-4 w-4 accent-brand-600" />
              Vale anche per la prova
            </label>
            <div className="sm:col-span-3">
              <button className="btn-primary" disabled={attesa}>
                {attesa && <Spinner className="h-4 w-4" />} Crea codice
              </button>
            </div>
          </form>
          {problema && <MessaggioErrore>{problema}</MessaggioErrore>}

          {dati && dati.codici.length > 0 && (
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {dati.codici.map((c) => {
                const usati = dati.usi.filter((u) => u === c.codice).length
                return (
                  <li key={c.codice} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-mono font-semibold break-all text-slate-900">
                        {c.codice} · −{c.tipo === 'percentuale' ? `${Number(c.valore)}%` : formatEuro(c.valore)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {c.scadenza ? (c.scadenza < oggiInItalia() ? 'Scaduto il ' : 'Fino al ') + formatData(c.scadenza) : 'Senza scadenza'} · usato {usati}
                        {c.usi_max ? ` di ${c.usi_max}` : ''} · {c.vale_prova ? 'anche prova' : 'solo acquisto'}
                        {c.attivo ? '' : ' · spento'}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn-secondary py-1.5 text-xs"
                        disabled={attesa}
                        onClick={() => azione(() => esegui(supabase.from('codici_sconto').update({ attivo: !c.attivo }).eq('codice', c.codice)))}
                      >
                        {c.attivo ? 'Spegni' : 'Riattiva'}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost py-1.5 text-xs text-red-600"
                        disabled={attesa}
                        onClick={() => window.confirm(`Eliminare il codice ${c.codice}?`) && azione(() => esegui(supabase.from('codici_sconto').delete().eq('codice', c.codice)))}
                      >
                        Elimina
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </section>
  )
}

/** Preventivi → Offerte: sconti, scadenze e ribasso dei prezzi mostrati. Solo admin. */
export function AdminOfferte() {
  const { dati, caricamento, errore, ricarica } = useQuery(async () => {
    const righe = await esegui<{ chiave: string; valore: string }[]>(supabase.from('configuratore_impostazioni').select('chiave, valore'))
    return Object.fromEntries(righe.map((r) => [r.chiave, r.valore])) as Impostazioni
  })
  // Il modulo resta montato mentre si ricarica dopo il salvataggio, così il messaggio di conferma non sparisce
  if (caricamento && !dati) return <Caricamento />
  if (errore || !dati) {
    return (
      <MessaggioErrore onRiprova={ricarica}>
        {errore} Hai eseguito <code>supabase/configuratore.sql</code>?
      </MessaggioErrore>
    )
  }
  return (
    <>
      {dati.ribasso_stima === undefined && (
        <div className="mb-5">
          <MessaggioErrore>
            Per attivare offerte e prezzi «circa» esegui di nuovo <code>supabase/configuratore.sql</code> nell&apos;SQL Editor di Supabase.
          </MessaggioErrore>
        </div>
      )}
      <Modulo impostazioni={dati} onSalvato={ricarica} />
      <CodiciSconto />
    </>
  )
}
