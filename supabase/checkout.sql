-- =============================================================================
-- Checkout dell'ordine: codici sconto e ticket collegati all'acquisto.
-- Esegui DOPO tutti gli altri script (anche configuratore.sql e ticket_tutti.sql):
-- SQL Editor → New query → incolla → Run. Si può rieseguire.
--
-- Il codice sconto riscrive prezzo e «da pagare ora» dell'ordine: così contratto,
-- pagamento Stripe, progetto e riepiloghi usano gli stessi numeri. I valori di prima
-- restano in prezzo_pieno / acconto_pieno e tornano togliendo il codice.
-- =============================================================================

create table if not exists public.codici_sconto (
  codice     text primary key check (codice ~ '^[A-Z0-9_-]{3,30}$'),
  tipo       text not null check (tipo in ('percentuale', 'importo')),
  valore     numeric(12,2) not null check (valore > 0),
  scadenza   date,                                        -- compresa; vuota = senza scadenza
  usi_max    integer check (usi_max is null or usi_max > 0), -- contati sugli ordini pagati
  vale_prova boolean not null default true,
  attivo     boolean not null default true,
  created_at timestamptz not null default now(),
  check (tipo <> 'percentuale' or valore <= 99)
);

alter table public.codici_sconto enable row level security;
drop policy if exists "codici_sconto: admin tutto" on public.codici_sconto;
create policy "codici_sconto: admin tutto"
  on public.codici_sconto for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.codici_sconto from anon, authenticated;
grant select, insert, update, delete on public.codici_sconto to authenticated;

alter table public.ordini_siti add column if not exists codice_sconto    text;
alter table public.ordini_siti add column if not exists sconto_importo   numeric(12,2);
alter table public.ordini_siti add column if not exists prezzo_pieno     numeric(12,2);
alter table public.ordini_siti add column if not exists acconto_pieno    numeric(12,2);
alter table public.ordini_siti add column if not exists tentativi_codice integer not null default 0;

-- Se l'admin riscrive il prezzo, vale quello che ha scritto: il codice si toglie
create or replace function public.ordini_siti_codice()
returns trigger language plpgsql as $$
begin
  if old.codice_sconto is not null
     and new.prezzo is distinct from old.prezzo
     and new.codice_sconto is not distinct from old.codice_sconto then
    new.codice_sconto := null;
    new.sconto_importo := null;
    new.prezzo_pieno := null;
    new.acconto_pieno := null;
  end if;
  return new;
end $$;

drop trigger if exists ordini_siti_codice on public.ordini_siti;
create trigger ordini_siti_codice before update on public.ordini_siti
  for each row execute function public.ordini_siti_codice();

-- Perché il codice non si può usare su questo ordine (null = si può)
create or replace function public._codice_problema(p_ordine uuid, p_codice text)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  o public.ordini_siti;
  c public.codici_sconto;
begin
  select * into o from public.ordini_siti where id = p_ordine;
  select * into c from public.codici_sconto where codice = p_codice;
  if c.codice is null or not c.attivo then return 'Codice non valido.'; end if;
  if c.scadenza is not null and c.scadenza < (now() at time zone 'Europe/Rome')::date then
    return 'Questo codice è scaduto.';
  end if;
  if o.tipo_ordine = 'prova' and not c.vale_prova then return 'Questo codice non vale per la prova di un mese.'; end if;
  if c.usi_max is not null and (
       select count(*) from public.ordini_siti
        where codice_sconto = c.codice and stato = 'pagato' and id <> o.id) >= c.usi_max then
    return 'Questo codice è esaurito.';
  end if;
  return null;
end $$;

revoke all on function public._codice_problema(uuid, text) from public, anon, authenticated;

-- Toglie il codice dall'ordine e rimette i prezzi di prima
create or replace function public._codice_togli(p_ordine uuid)
returns void
language sql security definer set search_path = public
as $$
  update public.ordini_siti
     set prezzo = prezzo_pieno, acconto = acconto_pieno,
         codice_sconto = null, sconto_importo = null, prezzo_pieno = null, acconto_pieno = null
   where id = p_ordine and codice_sconto is not null and stato <> 'pagato';
$$;

revoke all on function public._codice_togli(uuid) from public, anon, authenticated;

-- Il cliente inserisce (o toglie, con testo vuoto) il codice dal checkout.
-- Restituisce {"errore": testo} invece di sollevare un'eccezione, così i tentativi restano contati.
create or replace function public.applica_codice_sconto(p_token uuid, p_codice text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  o         public.ordini_siti;
  c         public.codici_sconto;
  v_codice  text := upper(trim(coalesce(p_codice, '')));
  v_base    numeric;
  v_acconto numeric;
  v_sconto  numeric;
  v_prezzo  numeric;
  v_ora     numeric;
  v_errore  text;
begin
  select * into o from public.ordini_siti where token = p_token for update;
  if not found then return jsonb_build_object('errore', 'Ordine non trovato.'); end if;
  if o.stato <> 'preventivo_inviato' or o.prezzo is null or (o.approvazione_manuale and o.preventivo_il is null) then
    return jsonb_build_object('errore', 'Il codice si può usare solo quando il preventivo è pronto e non ancora pagato.');
  end if;

  if v_codice = '' then
    perform public._codice_togli(o.id);
    return jsonb_build_object('ok', true);
  end if;

  if o.tentativi_codice >= 20 then
    return jsonb_build_object('errore', 'Troppi tentativi: scrivici e controlliamo noi il codice.');
  end if;

  v_errore := public._codice_problema(o.id, v_codice);
  if v_errore is not null then
    update public.ordini_siti set tentativi_codice = tentativi_codice + 1 where id = o.id;
    return jsonb_build_object('errore', v_errore);
  end if;
  select * into c from public.codici_sconto where codice = v_codice;

  v_base    := coalesce(o.prezzo_pieno, o.prezzo);
  v_acconto := case when o.codice_sconto is null then o.acconto else o.acconto_pieno end;
  v_sconto  := least(v_base, case when c.tipo = 'percentuale' then round(v_base * c.valore / 100, 2) else c.valore end);
  v_prezzo  := v_base - v_sconto;
  -- L'acconto si riduce nella stessa proporzione del prezzo
  v_ora     := case when v_acconto is null then v_prezzo else round(v_acconto * v_prezzo / nullif(v_base, 0), 2) end;
  if coalesce(v_ora, 0) < 0.50 then
    return jsonb_build_object('errore', 'Con questo codice non resta nulla da pagare online: scrivici.');
  end if;

  update public.ordini_siti
     set prezzo = v_prezzo,
         acconto = case when v_acconto is null then null else v_ora end,
         codice_sconto = v_codice, sconto_importo = v_sconto,
         prezzo_pieno = v_base, acconto_pieno = v_acconto
   where id = o.id;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.applica_codice_sconto(uuid, text) from public;
grant execute on function public.applica_codice_sconto(uuid, text) to anon, authenticated;

-- Usata dal server prima di aprire il pagamento: un codice scaduto o esaurito nel frattempo si toglie
create or replace function public._codice_ricontrolla(p_ordine uuid)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_codice text;
  v_errore text;
begin
  select codice_sconto into v_codice from public.ordini_siti where id = p_ordine for update;
  if v_codice is null then return null; end if;
  v_errore := public._codice_problema(p_ordine, v_codice);
  if v_errore is not null then perform public._codice_togli(p_ordine); end if;
  return v_errore;
end $$;

revoke all on function public._codice_ricontrolla(uuid) from public, anon, authenticated;
grant execute on function public._codice_ricontrolla(uuid) to service_role;

-- -----------------------------------------------------------------------------
-- Ticket collegati a un ordine
-- -----------------------------------------------------------------------------
alter table public.tickets add column if not exists ordine_id uuid references public.ordini_siti (id) on delete set null;
create index if not exists tickets_ordine_idx on public.tickets (ordine_id);

-- Apre un ticket sull'acquisto: nome ed email sono quelli dell'ordine
create or replace function public.apri_ticket_ordine(p_token uuid, p_messaggio text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  o        public.ordini_siti;
  t        public.tickets;
  v_testo  text := trim(coalesce(p_messaggio, ''));
  v_numero text;
  v_nome   text;
begin
  select * into o from public.ordini_siti where token = p_token for update;
  if not found then raise exception 'Ordine non trovato.' using errcode = '42501'; end if;
  if char_length(v_testo) < 10 or char_length(v_testo) > 4000 then
    raise exception 'Il messaggio deve avere tra 10 e 4000 caratteri.' using errcode = '22023';
  end if;
  if (select count(*) from public.tickets where ordine_id = o.id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Hai già aperto diversi ticket per questo ordine: scrivi in uno di quelli.' using errcode = '54000';
  end if;

  v_numero := 'W-' || lpad(o.numero::text, 5, '0');
  v_nome := left(trim(o.cliente_nome), 100);

  insert into public.tickets (cliente_id, sito_nome, nome, email, telefono, oggetto, ordine_id)
  values (
    case when public.is_cliente() then auth.uid() end,
    'Ordine ' || v_numero,
    v_nome, lower(o.cliente_email), o.cliente_telefono,
    left('Ordine ' || v_numero || ': ' || regexp_replace(v_testo, '\s+', ' ', 'g'), 120),
    o.id
  ) returning * into t;

  insert into public.ticket_messaggi (ticket_id, autore, autore_nome, testo)
  values (t.id, 'richiedente', v_nome, v_testo);

  return jsonb_build_object('numero', t.numero, 'token', t.token);
end $$;

revoke all on function public.apri_ticket_ordine(uuid, text) from public;
grant execute on function public.apri_ticket_ordine(uuid, text) to anon, authenticated;

-- Quello che il checkout aggiunge all'ordine: codice applicato e ticket già aperti.
-- Il link dell'ordine è privato: chi ce l'ha può riaprire le sue conversazioni.
create or replace function public.leggi_checkout(p_token uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  o public.ordini_siti;
begin
  select * into o from public.ordini_siti where token = p_token;
  if not found then return null; end if;
  return jsonb_build_object(
    'codice_sconto',  o.codice_sconto,
    'sconto_importo', o.sconto_importo,
    'prezzo_pieno',   o.prezzo_pieno,
    'ticket', (select coalesce(jsonb_agg(jsonb_build_object(
        'token', t.token, 'numero', t.numero, 'oggetto', t.oggetto, 'stato', t.stato,
        'ultimo_messaggio_il', t.ultimo_messaggio_il,
        'da_leggere', t.ultimo_autore = 'staff' and (t.letto_richiedente_il is null or t.letto_richiedente_il < t.ultimo_messaggio_il)
      ) order by t.ultimo_messaggio_il desc), '[]'::jsonb)
      from public.tickets t where t.ordine_id = o.id)
  );
end $$;

revoke all on function public.leggi_checkout(uuid) from public;
grant execute on function public.leggi_checkout(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
