"""Conector con el panel de ERPGEST: firmas, estado, usuarios, suspension, limite y restablecer el acceso.

El panel de ERPGEST (Panel > Subdominios) da ordenes firmadas con Ed25519; panel_erpgest.py las comprueba con la
llave publica de ERPGEST_CONECTOR_LLAVE y las cumple con las reglas de MEDGLOBAL.
"""
import base64
import json
import time

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

import auth
import conector_erpgest as conector
import models
from database import SessionLocal


def _llave():
    privada = Ed25519PrivateKey.generate()
    crudo = privada.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return privada, base64.b64encode(crudo).decode()


@pytest.fixture(autouse=True)
def sin_ordenes_previas():
    import main  # noqa: F401  (crea las tablas, tambien las del conector)

    sesion = SessionLocal()
    sesion.query(models.PanelEstado).delete()
    sesion.query(models.PanelIngreso).delete()
    sesion.query(models.EventoAdmin).delete()
    sesion.commit()
    sesion.close()


@pytest.fixture
def panel(monkeypatch):
    privada, publica = _llave()
    monkeypatch.setenv("ERPGEST_CONECTOR_SISTEMA", "medglobal")
    monkeypatch.setenv("ERPGEST_CONECTOR_LLAVE", publica)
    return privada


def orden(cliente, privada, operacion, datos=None, sistema="medglobal", fecha=None):
    metodo = conector.OPERACIONES[operacion]
    cuerpo = json.dumps(datos).encode() if datos is not None else b""
    fecha = int(time.time()) if fecha is None else fecha
    firma = base64.b64encode(privada.sign(conector.mensaje(fecha, metodo, sistema, operacion, cuerpo))).decode()
    cabeceras = {conector.CABECERA_FECHA: str(fecha), conector.CABECERA_FIRMA: firma}
    url = "/erpgest-conector/v1/" + operacion
    if metodo == "POST":
        return cliente.post(url, content=cuerpo, headers={**cabeceras, "Content-Type": "application/json"})
    return cliente.get(url, headers=cabeceras)


def _crear_usuario(username, estado="ACTIVO", rol="ESTANDAR", password="secreto8"):
    sesion = SessionLocal()
    usuario = models.Usuario(username=username, password_hash=auth.hash_password(password), nombre=username.title(),
                             rol=rol, estado=estado)
    sesion.add(usuario)
    sesion.commit()
    uid = usuario.id
    sesion.close()
    return uid


def test_sin_configuracion_el_conector_no_existe(client):
    assert client.get("/erpgest-conector/v1/estado").status_code == 404


def test_solo_ordenes_firmadas_para_este_sistema(client, panel):
    assert client.get("/erpgest-conector/v1/estado").status_code == 401
    otra, _ = _llave()
    assert orden(client, otra, "estado").status_code == 401
    assert orden(client, panel, "estado", sistema="porkysselect").status_code == 401
    assert orden(client, panel, "estado", fecha=int(time.time()) - 301).status_code == 401
    assert orden(client, panel, "estado").status_code == 200


def test_estado_y_usuarios(client, panel):
    client.post("/auth/login", data={"username": "tester", "password": "secreto"})  # deja su ultimo ingreso
    datos = orden(client, panel, "estado").json()
    assert (datos["sistema"], datos["suspendido"], datos["limite_usuarios"]) == ("medglobal", False, 0)
    assert datos["usuarios"] == {"total": 1, "activos": 1, "administradores": 1}
    assert datos["actividad"]["activos_hoy"] == 1
    assert datos["actividad"]["ultimo_ingreso"].endswith("+00:00")
    assert [d["nombre"] for d in datos["datos"]] == ["Trabajadores", "Empresas", "Atenciones del mes"]
    usuarios = orden(client, panel, "usuarios").json()["usuarios"]
    assert [(u["usuario"], u["administrador"], u["activo"]) for u in usuarios] == [("tester", True, True)]
    assert usuarios[0]["ultimo_ingreso"] is not None


def test_suspendido_todo_el_api_responde_el_aviso_y_el_conector_sigue(client, panel):
    r = orden(client, panel, "suspension", {"suspendido": True, "mensaje": "Pago pendiente."})
    assert r.json() == {"suspendido": True, "mensaje_suspension": "Pago pendiente."}
    for metodo, ruta in [("get", "/auth/me"), ("get", "/admin/usuarios"), ("post", "/auth/login")]:
        respuesta = getattr(client, metodo)(ruta)
        assert respuesta.status_code == 503
        assert respuesta.json() == {"detail": "Pago pendiente.", "motivo": "suspendido"}
    assert orden(client, panel, "estado").json()["suspendido"] is True
    orden(client, panel, "suspension", {"suspendido": False})
    assert client.get("/auth/me").status_code == 200
    sesion = SessionLocal()
    assert [e.accion for e in sesion.query(models.EventoAdmin).order_by(models.EventoAdmin.creado_en)] == [
        "suspender_servicio", "reactivar_servicio"]
    sesion.close()


def test_sin_configuracion_la_suspension_no_se_consulta(client):
    sesion = SessionLocal()
    sesion.add(models.PanelEstado(id=1, suspendido=True, mensaje="x", limite_usuarios=0))
    sesion.commit()
    sesion.close()
    assert client.get("/auth/me").status_code == 200  # escritorio: no tiene el conector


def test_el_limite_frena_altas_y_reactivaciones(client, panel):
    assert orden(client, panel, "limite-usuarios", {"limite": 1}).json() == {"limite_usuarios": 1, "activos": 1}
    alta = client.post("/admin/usuarios", json={"username": "ana", "nombre": "Ana", "password": "secreto8"})
    assert alta.status_code == 409
    assert "Su plan permite hasta 1 usuarios activos" in alta.json()["detail"]
    bloqueada = client.post("/admin/usuarios", json={"username": "ana", "nombre": "Ana", "password": "secreto8",
                                                     "estado": "BLOQUEADO"})
    assert bloqueada.status_code == 201
    uid = bloqueada.json()["id"]
    assert client.patch(f"/admin/usuarios/{uid}", json={"estado": "ACTIVO"}).status_code == 409
    assert orden(client, panel, "usuario-activo", {"usuario": uid, "activo": True}).status_code == 409
    assert orden(client, panel, "limite-usuarios", {"limite": -1}).status_code == 400
    orden(client, panel, "limite-usuarios", {"limite": 0})
    assert orden(client, panel, "usuario-activo", {"usuario": uid, "activo": True}).json() == {
        "usuario": "ana", "activo": True}


def test_no_se_desactiva_al_ultimo_administrador(client, panel):
    sesion = SessionLocal()
    tester = sesion.query(models.Usuario).filter(models.Usuario.username == "tester").first().id
    sesion.close()
    assert orden(client, panel, "usuario-activo", {"usuario": tester, "activo": False}).status_code == 409
    assert orden(client, panel, "usuario-activo", {"usuario": "no-existe", "activo": False}).status_code == 404


def test_restablecer_el_acceso_cierra_todas_las_sesiones(client, panel):
    uid = _crear_usuario("ana", estado="BLOQUEADO")
    assert client.get("/auth/me").status_code == 200  # el token del tester sirve
    orden(client, panel, "limite-usuarios", {"limite": 1})  # devolver el acceso no cuenta contra el limite
    r = orden(client, panel, "restablecer-acceso", {"usuario": uid, "clave": "NuevaClave2026",
                                                    "cerrar_sesiones": True})
    assert r.json() == {"usuario": "ana", "sesiones_cerradas": True}
    assert client.get("/auth/me").status_code == 401  # las sesiones abiertas se cerraron
    nuevo = client.post("/auth/login", data={"username": "ana", "password": "NuevaClave2026"}).json()["access_token"]
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {nuevo}"}).json()["username"] == "ana"
    assert orden(client, panel, "restablecer-acceso", {"usuario": uid, "clave": "corta"}).status_code == 400
    sesion = SessionLocal()
    evento = sesion.query(models.EventoAdmin).filter(models.EventoAdmin.accion == "restablecer_acceso").one()
    assert (evento.actor, evento.objetivo) == ("ERPGEST (proveedor)", "ana")
    assert "NuevaClave2026" not in (evento.detalle or "")
    sesion.close()


def test_vector_del_protocolo():
    conector.verificar("POST", "suspension", b'{"suspendido":true,"mensaje":"Prueba"}', "1794150000",
                       "Dbf1jB2FIqgckXAPIFqSftZmZOGSiSNhZUMaVKh1i9N81kiGpy8IdQcRca2ascuadul1DM5Me2bLpWllhK3vCg==",
                       "metsalud", "A6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=", ahora=1794150010)
