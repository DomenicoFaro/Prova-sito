// Checkout: codici sconto e ticket collegati all'ordine (supabase/checkout.sql).
// Esegui con:  npm run test:db
import { come, preparaDb } from '../anteprima/backend.mjs'

let ok = 0
const falliti = []
async function prova(nome, fn) {
  try {
    await fn()
    ok++
    console.log(`  ok   ${nome}`)
  } catch (e) {
    falliti.push(nome)
    console.log(`  FAIL ${nome}\n       ${e.message}`)
  }
}
const eq = (a, b, msg = '') => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg} atteso ${JSON.stringify(b)}, ottenuto ${JSON.stringify(a)}`)
}

console.log('\nCheckout')
const db = await preparaDb()
const q = (chi, sql, p) => come(db, chi, async (tx) => (await tx.query(sql, p)).rows)

await db.exec(`insert into public.codici_sconto (codice, tipo, valore, scadenza, usi_max, vale_prova) values
  ('DIECI', 'percentuale', 10, null, null, true),
  ('CINQUANTA', 'importo', 50, null, 1, false),
  ('VECCHIO', 'percentuale', 20, '2020-01-01', null, true),
  ('TUTTO', 'importo', 9999, null, null, true)`)

async function ordine({ prezzo = 600, acconto = 200, tipo = 'standard' } = {}) {
  const r = await db.query(
    `insert into public.ordini_siti (cliente_nome, cliente_email, descrizione, stato, prezzo, acconto, preventivo_il, tipo_ordine)
     values ('Cliente Demo', 'cliente@esempio.it', 'Sito di prova per il test', 'preventivo_inviato', $1, $2, now(), $3) returning id, token`,
    [prezzo, acconto, tipo],
  )
  return r.rows[0]
}
const leggi = async (id) =>
  (await db.query(`select prezzo::float, acconto::float, codice_sconto, sconto_importo::float, prezzo_pieno::float from public.ordini_siti where id = $1`, [id])).rows[0]
const applica = async (token, codice) => (await q(null, `select public.applica_codice_sconto($1, $2) as r`, [token, codice]))[0].r

await prova('Il visitatore applica un codice: prezzo e acconto scendono in proporzione', async () => {
  const o = await ordine()
  eq(await applica(o.token, ' dieci '), { ok: true })
  eq(await leggi(o.id), { prezzo: 540, acconto: 180, codice_sconto: 'DIECI', sconto_importo: 60, prezzo_pieno: 600 })
})

await prova('Cambiare codice non somma gli sconti; toglierlo rimette i prezzi', async () => {
  const o = await ordine()
  await applica(o.token, 'DIECI')
  await applica(o.token, 'CINQUANTA')
  eq((await leggi(o.id)).prezzo, 550)
  await applica(o.token, '')
  eq(await leggi(o.id), { prezzo: 600, acconto: 200, codice_sconto: null, sconto_importo: null, prezzo_pieno: null })
})

await prova('Codici inesistenti, scaduti, non per la prova o che azzerano il totale sono rifiutati', async () => {
  const o = await ordine({ tipo: 'prova' })
  for (const c of ['NIENTE', 'VECCHIO', 'CINQUANTA', 'TUTTO']) if (!(await applica(o.token, c)).errore) throw new Error(`${c} accettato`)
  eq((await leggi(o.id)).prezzo, 600)
})

await prova('Dopo 20 tentativi sbagliati l’ordine non accetta altri codici', async () => {
  const o = await ordine()
  for (let i = 0; i < 20; i++) await applica(o.token, `NO${i}XX`)
  if (!(await applica(o.token, 'DIECI')).errore) throw new Error('accettato')
})

await prova('L’admin che riscrive il prezzo toglie il codice', async () => {
  const o = await ordine()
  await applica(o.token, 'DIECI')
  await db.query(`update public.ordini_siti set prezzo = 500 where id = $1`, [o.id])
  eq(await leggi(o.id), { prezzo: 500, acconto: 180, codice_sconto: null, sconto_importo: null, prezzo_pieno: null })
})

await prova('Codice con un solo utilizzo: esaurito dopo il pagamento, tolto prima del secondo', async () => {
  const a = await ordine()
  const b = await ordine()
  await applica(a.token, 'CINQUANTA')
  await applica(b.token, 'CINQUANTA')
  await db.query(`update public.ordini_siti set stripe_session_id = 'sess_a' where id = $1`, [a.id])
  await q('service', `select public._ordine_segna_pagato('sess_a', 183.33)`)
  const [{ r }] = await q('service', `select public._codice_ricontrolla($1) as r`, [b.id])
  if (!r) throw new Error('ancora valido')
  eq((await leggi(b.id)).prezzo, 600)
  eq((await leggi(a.id)).codice_sconto, 'CINQUANTA')
})

await prova('Il visitatore non legge l’elenco dei codici', async () => {
  let negato = false
  await q(null, `select * from public.codici_sconto`).catch(() => (negato = true))
  eq(negato, true)
})

await prova('Ticket sull’ordine: resta salvato e collegato', async () => {
  const o = await ordine()
  const [{ r }] = await q(null, `select public.apri_ticket_ordine($1, 'Quando iniziate il lavoro?') as r`, [o.token])
  const [{ c }] = await q(null, `select public.leggi_checkout($1) as c`, [o.token])
  eq(c.ticket.length, 1)
  eq(c.ticket[0].token, r.token)
  const [t] = (await db.query(`select ordine_id, sito_nome, email from public.tickets where token = $1`, [r.token])).rows
  eq(t.ordine_id, o.id)
  eq(t.email, 'cliente@esempio.it')
  const [{ m }] = await q(null, `select public.leggi_ticket($1) as m`, [r.token])
  eq(m.messaggi.length, 1)
})

console.log(`\n${ok} ok, ${falliti.length} falliti`)
process.exit(falliti.length ? 1 : 0)
