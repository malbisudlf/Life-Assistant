-- Fricción (docs/EVALS.md, «Fricción»): los momentos en que Jarvis tropezó en el chat o
-- en Telegram —te repetiste, le corregiste, una herramienta falló, tardó de más, pidió
-- botón para algo que no es irreversible—, para que la noche los convierta en casos de
-- examen. Lo escribe `_friccion_guardar` en `backend/main.py` (solo con FRICCION=1) y lo
-- lee `evals/friccion_noche.py` en caja.
--
-- NO es el historial de Jarvis, que no vive en el backend por decisión (docs/IDEAS.md,
-- «Descartadas»): solo hay fila si hubo roce, solo las dos frases que lo explican
-- (recortadas a 300 caracteres) y el backend purga lo que pasa de FRICCION_RETENCION_DIAS
-- (14 por defecto). Las llamadas de teléfono no entran aquí: las mira el repaso de las
-- 05:10 en caja y no salen de allí.

create table if not exists public.jarvis_friccion (
  id                      uuid primary key default gen_random_uuid(),
  ts                      timestamptz not null default now(),
  boca                    text not null,
  motor                   text not null default '',
  -- se_repite, corrige, no_contesta, herramienta_fallo, lento, confirma_de_mas,
  -- motor_caido, no_puede (backend/friccion.py, NOMBRES).
  tipos                   text[] not null,
  detalle                 text not null default '',
  peticion                text not null default '',
  respuesta               text not null default '',
  anterior                text not null default '',
  respuesta_anterior      text not null default '',
  herramientas            text[] not null default '{}',
  herramientas_anteriores text[] not null default '{}',
  errores                 text[] not null default '{}',
  segundos                real not null default 0,
  -- El turno leyó texto de otros (WhatsApp, correo, web): lo de arriba es dato, no orden.
  ajeno                   boolean not null default false
);

create index if not exists jarvis_friccion_ts_idx on public.jarvis_friccion (ts desc);

-- Como todas las tablas del proyecto: solo entra el backend con la service key.
alter table public.jarvis_friccion enable row level security;

insert into public.migraciones_aplicadas (nombre) values ('20261210_jarvis_friccion')
  on conflict (nombre) do nothing;
