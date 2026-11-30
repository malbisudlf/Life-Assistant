-- Las misiones: un objetivo abierto que Jarvis persigue solo, a pasos, durante horas o días.
-- Ver «LAS MISIONES» en `backend/main.py` y `docs/MISIONES.md`.
--
-- En una tabla y no en memoria, como los recados: una misión dura días, y el backend se
-- despliega varias veces en ese tiempo.
create table if not exists public.jarvis_misiones (
  id             uuid primary key,
  -- Lo que hay que conseguir, con sus palabras, y lo que le importa.
  objetivo       text not null,
  detalle        text,
  -- activa (esperando su siguiente paso), esperando (su respuesta a una pregunta), hecha,
  -- fallida, cancelada.
  estado         text not null default 'activa',
  -- Cuándo toca el siguiente paso. Mientras un paso la trabaja, unos minutos más tarde: si
  -- el backend muere a medias, vuelve sola.
  proximo        timestamptz,
  caduca         timestamptz not null,
  pasos          integer not null default 0,
  -- La memoria de trabajo del modelo entre pasos (la reescribe entera en cada uno).
  notas          text not null default '',
  -- Lo que fue pasando: [{cuando, quien, que}]. Puede traer lo que leyó de otros.
  bitacora       jsonb not null default '[]'::jsonb,
  -- Lo que le dijo Mikel después de encargarla: [{cuando, texto}]. Solo lo escribe él.
  ordenes        jsonb not null default '[]'::jsonb,
  ordenes_vistas integer not null default 0,
  -- Lo que dejó propuesto en su móvil: [{id (jarvis_preguntas), texto, cuando}].
  propuestas     jsonb not null default '[]'::jsonb,
  -- Las herramientas con texto de otros que ha usado alguna vez: contaminan los pasos
  -- siguientes (ver `_ajeno_bloquea`).
  fuentes_ajenas jsonb not null default '[]'::jsonb,
  -- La pregunta en el aire (`jarvis_preguntas.id`).
  pregunta       uuid,
  preguntado     timestamptz,
  ultimo_aviso   timestamptz,
  ultimo_paso    timestamptz,
  resultado      text,
  origen         text,
  creada         timestamptz not null default now(),
  actualizada    timestamptz not null default now()
);

-- El reloj pregunta cada pocos minutos por las abiertas.
create index if not exists jarvis_misiones_estado on public.jarvis_misiones (estado, proximo);

-- Sin policies: solo entra el backend con la service key, que salta RLS por diseño.
alter table public.jarvis_misiones enable row level security;

insert into public.migraciones_aplicadas (nombre) values ('20261130_jarvis_misiones')
  on conflict (nombre) do nothing;
