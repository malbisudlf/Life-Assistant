-- Recordatorios por sitio o por persona (2026-12-10): «la próxima vez que hable con Erik,
-- dile…», «cada vez que llegue al gimnasio…», «…esta semana». Ver «Recordatorios por sitio
-- o por persona» en `docs/JARVIS.md` y `backend/recordar.py`.
--
-- Se reutiliza `recordatorios_lugar` (de `20261005_lugares`) en vez de abrir otra tabla: un
-- recordatorio por persona es lo mismo que uno por lugar con otro disparador, y así
-- `mis_recordatorios` y `cancelar_recordatorio` siguen mirando las mismas dos tablas.
-- Las filas que ya hay no cambian de sentido: sin persona, de una vez y sin caducidad.
--
-- Sin esta migración el backend sigue como antes mientras `RECORDAR_CUANDO` esté a 0. Con
-- RECORDAR_CUANDO=1 y la migración sin aplicar, apuntar uno por persona dice qué falta.

-- 1. Un recordatorio es de un lugar O de una persona.
alter table public.recordatorios_lugar alter column lugar drop not null;
alter table public.recordatorios_lugar drop constraint if exists recordatorios_lugar_lugar_check;
alter table public.recordatorios_lugar add constraint recordatorios_lugar_lugar_check
  check (lugar is null or lugar in ('casa', 'gimnasio', 'uni'));

alter table public.recordatorios_lugar drop constraint if exists recordatorios_lugar_momento_check;
alter table public.recordatorios_lugar add constraint recordatorios_lugar_momento_check
  check (momento in ('llegar', 'salir', 'hablar'));

-- La persona como la tienes en la agenda, y su teléfono (E.164) para reconocerla en una
-- llamada o en su chat de WhatsApp sin depender de cómo se escriba el nombre.
alter table public.recordatorios_lugar add column if not exists persona     text;
alter table public.recordatorios_lugar add column if not exists persona_tel text;

alter table public.recordatorios_lugar drop constraint if exists recordatorios_lugar_lugar_o_persona;
alter table public.recordatorios_lugar add constraint recordatorios_lugar_lugar_o_persona
  check ((lugar is not null and persona is null and momento in ('llegar', 'salir'))
      or (lugar is null and persona is not null and momento = 'hablar'));

-- 2. Una vez (lo de siempre: `disparado_at` lo cierra) o cada vez (`ultimo_disparo` frena
-- que salte en cada mensaje de una conversación), y hasta cuándo vale.
alter table public.recordatorios_lugar add column if not exists cada_vez       boolean not null default false;
alter table public.recordatorios_lugar add column if not exists caduca         timestamptz;
alter table public.recordatorios_lugar add column if not exists ultimo_disparo timestamptz;
alter table public.recordatorios_lugar add column if not exists veces          integer not null default 0;

-- Cada pasada por WhatsApp o cada llamada pregunta por los de persona pendientes.
create index if not exists recordatorios_lugar_personas
  on public.recordatorios_lugar (persona_tel) where disparado_at is null and persona is not null;

insert into public.migraciones_aplicadas (nombre) values ('20261210_recordar_cuando')
  on conflict (nombre) do nothing;
