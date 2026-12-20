-- Permette all'admin di cambiare la password principale della cassaforte.
-- Esegui una volta nel SQL Editor di Supabase. La policy "cassaforte: solo admin" resta quella che protegge la tabella.
-- Attenzione: se in futuro riesegui clienti_recensioni.sql, questo permesso viene tolto: rilancia anche questo file.
grant update on public.cassaforte to authenticated;
