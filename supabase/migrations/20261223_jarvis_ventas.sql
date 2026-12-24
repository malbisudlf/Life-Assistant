-- Lo que Mikel tiene en venta: el anuncio que preparó Jarvis, los precios con sus
-- referencias y cómo acabó. Ver «VÉNDAMELO» en `backend/main.py`, `backend/ventas.py` y
-- `docs/VENDER.md`.
--
-- Sin esta migración, con VENTAS=1, el anuncio llega igual pero no se guarda ni se sigue, y
-- el mensaje lo dice.
create table if not exists public.jarvis_ventas (
  id            uuid primary key default gen_random_uuid(),
  titulo        text not null,
  -- Cómo se llama la cosa («Bicicleta Orbea MX 40»), para encontrarla por «la bici».
  articulo      text not null default '',
  descripcion   text not null default '',
  categoria     text not null default 'Otros',
  -- Lo que se pide ahora. Nulo si no hubo referencias para dar un precio.
  precio        numeric check (precio is null or precio >= 0),
  -- {rapido, justo, optimista, referencias, paginas, minimo, maximo, sitios, enlaces}
  precios       jsonb,
  estado        text not null default 'en_venta' check (estado in ('en_venta', 'vendido', 'retirado')),
  precio_final  numeric check (precio_final is null or precio_final >= 0),
  -- La tarea de Microsoft To Do de vender esto, si la había: se cierra al venderse.
  tarea_id      text,
  tarea_titulo  text,
  -- Cuándo se propuso bajar el precio. Se escribe ANTES de avisar y no se borra nunca: es lo
  -- que hace que se proponga una sola vez.
  empujon_at    timestamptz,
  creada        timestamptz not null default now(),
  cerrada       timestamptz
);

-- El reloj pregunta cada hora por lo que sigue en venta y sin empujón.
create index if not exists jarvis_ventas_abiertas
  on public.jarvis_ventas (creada) where estado = 'en_venta';

-- Sin policies: solo entra el backend con la service key, que salta RLS por diseño.
alter table public.jarvis_ventas enable row level security;

insert into public.migraciones_aplicadas (nombre) values ('20261223_jarvis_ventas')
  on conflict (nombre) do nothing;
