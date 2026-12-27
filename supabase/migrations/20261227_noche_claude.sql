-- El turno de Claude: lo que Jarvis decide hacer cada noche mientras duermes, y los encargos
-- que se le dejan para ella. Ver «EL TURNO DE CLAUDE» en `backend/main.py`,
-- `backend/noche_claude.py` y `docs/TURNO_NOCHE.md`.
--
-- Sin esta migración, con NOCHE_CLAUDE=1, el turno no corre (y se dice en el registro) y
-- los encargos no se pueden apuntar.

-- Una fila por noche. La fecha es la clave primaria por lo mismo que en `noche_partes`: dos
-- ticks no pueden abrir la misma noche dos veces, porque el segundo choca con un 409.
create table if not exists public.noche_claude (
  fecha           date primary key,
  -- La sesión de esta noche: es lo que ata lo que pasa por `/mcp/noche` a esta fila.
  turno           uuid not null,
  estado          text not null check (estado in
                    ('trabajando', 'cribando', 'cerrando', 'cerrado', 'archivado')),
  empezado        timestamptz not null default now(),
  lanzado         timestamptz,
  actualizado     timestamptz not null default now(),
  -- La segunda sesión, la que quita lo que sobra.
  criba           uuid,
  -- Los apuntes de Jarvis para la noche siguiente: lo único que recuerda de una a otra.
  cuaderno        text,
  -- [{clave, titulo, detalle, por_que, encargo, propuesta}]
  candidatos      jsonb not null default '[]'::jsonb,
  -- [{id, herramienta, argumentos, texto}]. Se vacía en cuanto se manda al móvil o caduca:
  -- dentro puede ir el texto de un WhatsApp.
  propuestas      jsonb not null default '[]'::jsonb,
  -- [{titulo, motivo}]
  descartados     jsonb not null default '[]'::jsonb,
  -- Los encargos que se llevó esta noche, tal como estaban.
  encargos        jsonb not null default '[]'::jsonb,
  -- Qué herramientas usó y cuáles le enseñaron texto de otros. Lo segundo es la frontera:
  -- se escribe ANTES de enseñárselo a la sesión.
  usadas          jsonb not null default '[]'::jsonb,
  fuentes_ajenas  jsonb not null default '[]'::jsonb,
  error           text
);

-- «Déjalo para esta noche».
create table if not exists public.noche_encargos (
  id           uuid primary key default gen_random_uuid(),
  texto        text not null,
  detalle      text,
  estado       text not null default 'pendiente' check (estado in
                 ('pendiente', 'hecho', 'sin_salir', 'cancelado')),
  -- Las noches que se ha intentado sin que saliera. A la tercera se dice y se deja.
  noches       integer not null default 0 check (noches >= 0),
  -- Por dónde se dejó (chat, voz, teléfono…).
  origen       text,
  creado       timestamptz not null default now(),
  actualizado  timestamptz not null default now()
);

create index if not exists noche_encargos_pendientes
  on public.noche_encargos (creado) where estado = 'pendiente';

-- Sin policies: solo entra el backend con la service key, que salta RLS por diseño.
alter table public.noche_claude   enable row level security;
alter table public.noche_encargos enable row level security;

insert into public.migraciones_aplicadas (nombre) values ('20261227_noche_claude')
  on conflict (nombre) do nothing;
