"""Las cuentas de Jarvis (docs/CUENTAS.md): el alta y, sobre todo, que nada se mezcle."""
import importlib.util
import os
import re
import stat

import pytest

RAIZ = os.path.join(os.path.dirname(__file__), "..", "..")
_spec = importlib.util.spec_from_file_location("cuentas", os.path.join(RAIZ, "cuentas", "cuentas.py"))
cuentas = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cuentas)

PRINCIPAL = {"SUPABASE_URL": "https://uno.supabase.co", "SUPABASE_KEY": "llave-de-la-principal",
             "SECRET_KEY": "secreto-principal-largo", "HA_TOKEN": "token-ha-principal",
             "TELEGRAM_CHAT_ID": "12345", "OPENAI_API_KEY": "sk-principal-largo",
             "HOME_ADDRESS": "Calle Falsa 123", "ONEDRIVE": "1"}
BUENA = {"CUENTA": "jon", "DUENO_NOMBRE": "Jon", "SECRET_KEY": "otro-secreto-bien-largo",
         "DASHBOARD_PASSWORD": "987654", "SUPABASE_URL": "https://dos.supabase.co",
         "SUPABASE_KEY": "llave-de-jon-distinta", "ONEDRIVE": "1", "HOME_ADDRESS": "Calle Falsa 123"}


def _errores(**cambios):
    return cuentas.comprobar("jon", {**BUENA, **cambios}, {"principal": PRINCIPAL})[0]


class TestComprobar:
    def test_una_cuenta_aparte_pasa_aunque_vivan_en_la_misma_casa(self):
        assert cuentas.comprobar("jon", BUENA, {"principal": PRINCIPAL}) == ([], [])

    @pytest.mark.parametrize("cambio", [
        {"SUPABASE_URL": "https://uno.supabase.co"},
        {"SUPABASE_URL": "https://uno.supabase.co/"},      # la barra no la hace otra
        {"SECRET_KEY": "secreto-principal-largo"},          # sus JWT valdrían en la otra
        {"TELEGRAM_CHAT_ID": "12345"},
        {"HA_TOKEN": "token-ha-principal", "CASA_PERMITIDA": "light.cuarto"},
        {"JARVIS_TOKEN": "token-ha-principal"},             # el mismo token con otro nombre
    ])
    def test_compartir_base_llave_o_identidad_es_un_error(self, cambio):
        assert _errores(**cambio)

    def test_lo_que_solo_calcula_se_puede_compartir_pero_lo_dice(self):
        errores, avisos = cuentas.comprobar("jon", {**BUENA, "OPENAI_API_KEY": "sk-principal-largo"},
                                            {"principal": PRINCIPAL})
        assert not errores and "OPENAI_API_KEY" in avisos[0]

    def test_dos_cuentas_secundarias_tampoco_se_mezclan(self):
        errores, _ = cuentas.comprobar("jon", BUENA, {"ane": {**BUENA, "CUENTA": "ane"}})
        assert any("SUPABASE_URL" in e and "ane" in e for e in errores)

    @pytest.mark.parametrize("variable", sorted(cuentas.PROHIBIDAS))
    def test_lo_que_manda_en_la_maquina_no_se_presta(self, variable):
        assert any(variable in e for e in _errores(**{variable: "algo"}))

    @pytest.mark.parametrize("patron", ["*", "*.cuarto", "sensor.*", "person.jon",
                                        "device_tracker.movil", "notify.*", "[a-z]*.x"])
    def test_un_patron_que_ensena_lo_de_otros_no_pasa(self, patron):
        assert _errores(CASA_PERMITIDA=f"light.cuarto,{patron}")

    @pytest.mark.parametrize("falta", ["CUENTA", "DUENO_NOMBRE", "SUPABASE_URL", "SECRET_KEY"])
    def test_a_medias_no_pasa(self, falta):
        assert _errores(**{falta: ""})

    def test_ningun_mensaje_ensena_un_secreto(self):
        errores, avisos = cuentas.comprobar("jon", {**PRINCIPAL, "CUENTA": "jon"}, {"principal": PRINCIPAL})
        texto = " ".join(errores + avisos)
        assert errores and not any(v in texto for v in PRINCIPAL.values() if len(v) > 4)


@pytest.fixture
def casa(tmp_path, monkeypatch):
    monkeypatch.setattr(cuentas, "RAIZ", tmp_path / "cuentas")
    monkeypatch.setattr(cuentas, "STACK", tmp_path / "stack")
    (tmp_path / "stack").mkdir()
    (tmp_path / "stack" / "backend.env").write_text(
        "\n".join(f"{k}={v}" for k, v in {**PRINCIPAL, "OIDO_URL": "http://oido", "OIDO_TOKEN": "t" * 20}.items()),
        encoding="utf-8")
    return tmp_path / "cuentas"


class TestCrear:
    def test_nace_separada_en_cuanto_tiene_su_base_de_datos(self, casa, capsys):
        assert cuentas.main(["crear", "jon", "--nombre", "Jon", "--comparte", "oido"]) == 0
        assert cuentas.main(["comprobar", "jon"]) == 1          # aún sin Supabase
        env = casa / "jon" / "backend.env"
        env.write_text(env.read_text(encoding="utf-8")
                       .replace("SUPABASE_URL=", "SUPABASE_URL=https://dos.supabase.co")
                       .replace("SUPABASE_KEY=", "SUPABASE_KEY=su-propia-llave"), encoding="utf-8")
        assert cuentas.main(["comprobar"]) == 0
        salida = capsys.readouterr().out
        for clave, valor in cuentas.leer_env(env).items():
            if clave.endswith(("TOKEN", "SECRET", "SECRET_KEY", "PASSWORD")):
                assert valor not in salida, clave

    def test_dos_cuentas_no_comparten_llaves_ni_puertos(self, casa):
        for c in ("jon", "ane"):
            assert cuentas.main(["crear", c, "--nombre", c.title()]) == 0
        a, b = (cuentas.leer_env(casa / c / "backend.env") for c in ("jon", "ane"))
        secretas = [k for k in a if k.endswith(("TOKEN", "SECRET", "SECRET_KEY", "PASSWORD"))]
        assert len(secretas) >= 10 and all(a[k] != b[k] for k in secretas)
        a, b = (cuentas.leer_env(casa / c / "cuenta.env") for c in ("jon", "ane"))
        assert all(a[k] != b[k] for k in ("PUERTO", "PUERTO_CHAT", "PUERTO_VIDA", "DIR"))

    def test_las_dos_puntas_de_cada_llave_son_la_misma(self, casa):
        cuentas.main(["crear", "jon", "--nombre", "Jon"])
        e = {f: cuentas.leer_env(casa / "jon" / f"{f}.env") for f in ("backend", "chat", "vida", "whatsapp", "reloj")}
        assert e["chat"]["JARVIS_CLAUDE_TOKEN"] == e["backend"]["JARVIS_CLAUDE_TOKEN"]
        assert e["chat"]["JARVIS_MCP_CHAT_TOKEN"] == e["backend"]["JARVIS_MCP_CHAT_TOKEN"]
        assert e["vida"]["VIDA_TOKEN"] == e["backend"]["VIDA_TOKEN"]
        assert e["whatsapp"]["PUENTE_TOKEN"] == e["backend"]["WHATSAPP_PUENTE_TOKEN"]
        assert e["reloj"]["HA_POLL_TOKEN"] == e["backend"]["HA_POLL_TOKEN"]

    def test_no_pisa_una_que_ya_existe(self, casa):
        cuentas.main(["crear", "jon", "--nombre", "Jon"])
        antes = (casa / "jon" / "backend.env").read_bytes()
        assert cuentas.main(["crear", "jon", "--nombre", "Jon"]) == 1
        assert (casa / "jon" / "backend.env").read_bytes() == antes

    @pytest.mark.parametrize("corto,nombre", [("../x", "Jon"), ("Jon", "Jon"), ("principal", "Jon"),
                                              ("api", "Jon"), ("jon", "Jon\nHA_TOKEN=x"), ("jon", "{x}")])
    def test_nombres_que_no_valen(self, casa, corto, nombre):
        assert cuentas.main(["crear", corto, "--nombre", nombre]) == 1
        assert not casa.exists()

    @pytest.mark.skipif(os.name != "posix", reason="los permisos son de Linux")
    def test_solo_lo_lee_su_usuario(self, casa):
        cuentas.main(["crear", "jon", "--nombre", "Jon"])
        for f in (casa / "jon", *(casa / "jon").iterdir()):
            assert not stat.S_IMODE(f.stat().st_mode) & 0o077, f.name

    def test_toda_variable_de_la_plantilla_existe(self):
        """Una con una errata se queda sin efecto y nadie se entera."""
        texto = cuentas.plantillas("jon", "Jon", (1, 2, 3), {})["backend.env"]
        with open(os.path.join(RAIZ, "backend", ".env.example"), encoding="utf-8") as f:
            conocidas = set(re.findall(r"^#?\s*([A-Z][A-Z0-9_]+)=", f.read(), re.M))
        assert not set(re.findall(r"^([A-Z][A-Z0-9_]+)=", texto, re.M)) - conocidas

    def test_sin_la_principal_delante_no_dice_que_todo_va_bien(self, casa):
        cuentas.main(["crear", "jon", "--nombre", "Jon"])
        (cuentas.STACK / "backend.env").unlink()
        assert cuentas.main(["comprobar"]) == 1


def test_el_compose_no_le_da_nada_de_la_maquina():
    with open(os.path.join(RAIZ, "cuentas", "compose.yaml"), encoding="utf-8") as f:
        texto = re.sub(r"^\s*#.*$", "", f.read(), flags=re.M)
    montados = re.findall(r"^\s+- (\$\{[A-Z_]+\}\S*):(/\S+?)(:ro)?$", texto, re.M)
    assert len(montados) == 4
    for origen, _, solo_lectura in montados:
        assert origen.startswith("${DIR}/") or solo_lectura, origen
    assert "docker.sock" not in texto and "network_mode" not in texto and "external" not in texto


def test_el_esquema_acaba_dando_permiso_solo_a_la_llave_secreta():
    sql = cuentas.esquema()
    assert sql.rstrip().endswith("commit;") and sql.index(cuentas.PERMISOS) > sql.rindex("create table")
    assert "service_role" in cuentas.PERMISOS and not re.search(r"\b(anon|authenticated|public;)", cuentas.PERMISOS)


def test_el_esquema_lleva_todas_las_migraciones_y_en_un_orden_que_entra():
    ficheros = [f.stem for f in cuentas.migraciones()]
    todas = {f[:-4] for f in os.listdir(os.path.join(RAIZ, "supabase", "migrations")) if f.endswith(".sql")}
    assert set(ficheros) == todas and len(ficheros) == len(todas)
    # Ninguna toca una tabla que aún no existe (una base nueva fallaba por la hora de las
    # aportaciones, que va delante de su tabla en el alfabeto).
    creadas = set()
    for f in cuentas.migraciones():
        for linea in re.sub(r"--.*", "", f.read_text(encoding="utf-8")).lower().split(";"):
            if m := re.search(r"alter table (?:if exists )?(?:only )?(?:public\.)?([a-z_]+)", linea):
                assert m[1] in creadas, f"{f.stem} toca {m[1]} antes de crearla"
            creadas |= set(re.findall(r"create table (?:if not exists )?(?:public\.)?([a-z_]+)", linea))
