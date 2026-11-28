"""Permisos especificos por usuario.

Antes bastaba una sesion para hacer cualquier cosa fuera de la administracion
de cuentas. Ahora cada cuenta ESTANDAR tiene sus permisos por modulo, y el
backend los exige endpoint por endpoint: ocultar un boton en la pantalla no
alcanza, cualquiera puede llamar al API directo.
"""
import auth
import models
from database import SessionLocal


def _crear_usuario(username, rol="ESTANDAR", permisos=None, password="secreto8"):
    import json

    sesion = SessionLocal()
    usuario = models.Usuario(
        username=username, password_hash=auth.hash_password(password),
        nombre=username.title(), rol=rol, estado="ACTIVO",
        permisos=None if permisos is None else json.dumps(permisos),
    )
    sesion.add(usuario)
    sesion.commit()
    uid = usuario.id
    sesion.close()
    return uid


def _cabeceras(client, username, password="secreto8"):
    token = client.post("/auth/login", data={"username": username, "password": password}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_me_devuelve_los_permisos_efectivos(client):
    _crear_usuario("lectora", permisos={"empresas": ["ver"]})
    yo = client.get("/auth/me", headers=_cabeceras(client, "lectora")).json()
    assert yo["permisos"] == {"empresas": ["ver"]}
    assert yo["permisos_personalizados"] is True


def test_un_admin_tiene_todos_los_permisos(client):
    yo = client.get("/auth/me").json()
    assert yo["rol"] == "ADMIN"
    assert yo["permisos"]["atenciones"] == ["ver", "crear", "editar", "eliminar"]
    assert yo["permisos"]["almacen"] == ["ver", "crear"]


def test_una_cuenta_anterior_a_los_permisos_conserva_su_acceso(client):
    """NULL en la columna = cuenta de antes de esta version: actualizar el
    sistema no puede dejar a nadie sin acceso de un dia para otro."""
    _crear_usuario("antigua", permisos=None)
    cab = _cabeceras(client, "antigua")
    assert client.post("/empresas/", json={"nombre": "ACME", "ruc": "20111111111"}, headers=cab).status_code == 200
    # ...pero sigue sin poder administrar cuentas.
    assert client.get("/admin/usuarios", headers=cab).status_code == 403


def test_sin_permiso_de_crear_el_backend_lo_rechaza(client):
    _crear_usuario("lectora", permisos={"empresas": ["ver"]})
    cab = _cabeceras(client, "lectora")
    respuesta = client.post("/empresas/", json={"nombre": "ACME", "ruc": "20111111112"}, headers=cab)
    assert respuesta.status_code == 403
    assert "crear" in respuesta.json()["detail"].lower()
    # La lista de catalogo sigue abierta: es el desplegable de otros formularios.
    assert client.get("/empresas/", headers=cab).status_code == 200


def test_editar_y_eliminar_son_permisos_distintos(client):
    empresa = client.post("/empresas/", json={"nombre": "ACME", "ruc": "20111111113"}).json()
    _crear_usuario("editora", permisos={"empresas": ["editar"]})
    cab = _cabeceras(client, "editora")
    editada = client.put(f"/empresas/{empresa['id']}", json={"nombre": "ACME SAC", "ruc": "20111111113"},
                         headers=cab)
    assert editada.status_code == 200
    assert client.delete(f"/empresas/{empresa['id']}", headers=cab).status_code == 403


def test_anular_una_atencion_exige_el_permiso_de_eliminar(client):
    _crear_usuario("medico", permisos={"atenciones": ["ver", "crear", "editar"]})
    cab = _cabeceras(client, "medico")
    assert client.get("/atenciones/", headers=cab).status_code == 200
    assert client.delete("/atenciones/cualquiera", headers=cab).status_code == 403


def test_los_registros_de_un_modulo_no_se_leen_sin_ver(client):
    _crear_usuario("almacen", permisos={"almacen": ["ver", "crear"]})
    cab = _cabeceras(client, "almacen")
    assert client.get("/kardex/todos/", headers=cab).status_code == 200
    assert client.get("/atenciones/", headers=cab).status_code == 403
    assert client.get("/dashboard/kpis", headers=cab).status_code == 403


def test_quien_puede_crear_tambien_puede_ver(client):
    """Sin «ver» tendria el permiso pero no la pantalla para usarlo."""
    uid = client.post("/admin/usuarios", json={
        "username": "nueva", "nombre": "Nueva", "password": "claveLarga1",
        "permisos": {"inspecciones": ["crear"]},
    }).json()["id"]
    cuenta = next(u for u in client.get("/admin/usuarios").json() if u["id"] == uid)
    assert cuenta["permisos"] == {"inspecciones": ["ver", "crear"]}


def test_se_ignoran_modulos_y_acciones_que_no_existen(client):
    uid = client.post("/admin/usuarios", json={
        "username": "rara", "nombre": "Rara", "password": "claveLarga1",
        "permisos": {"empresas": ["ver", "volar"], "inventado": ["ver"], "consumo": ["eliminar", "ver"]},
    }).json()["id"]
    cuenta = next(u for u in client.get("/admin/usuarios").json() if u["id"] == uid)
    assert cuenta["permisos"] == {"empresas": ["ver"], "consumo": ["ver"]}


def test_una_cuenta_estandar_necesita_al_menos_un_permiso(client):
    respuesta = client.post("/admin/usuarios", json={
        "username": "vacia", "nombre": "Vacia", "password": "claveLarga1", "permisos": {},
    })
    assert respuesta.status_code == 400


def test_se_editan_los_permisos_de_una_cuenta(client):
    uid = _crear_usuario("juan", permisos={"empresas": ["ver"]})
    respuesta = client.patch(f"/admin/usuarios/{uid}", json={"permisos": {"planilla": ["ver", "crear"]}})
    assert respuesta.status_code == 200
    assert respuesta.json()["permisos"] == {"planilla": ["ver", "crear"]}
    cab = _cabeceras(client, "juan")
    assert client.post("/empresas/", json={"nombre": "X", "ruc": "20111111114"}, headers=cab).status_code == 403


def test_el_admin_no_necesita_permisos_guardados(client):
    uid = _crear_usuario("juan", permisos={"empresas": ["ver"]})
    respuesta = client.patch(f"/admin/usuarios/{uid}", json={"rol": "ADMIN"})
    assert respuesta.json()["permisos"]["empresas"] == ["ver", "crear", "editar", "eliminar"]
    sesion = SessionLocal()
    assert sesion.query(models.Usuario).filter_by(id=uid).first().permisos is None
    sesion.close()


def test_se_elimina_una_cuenta_y_ya_no_entra(client):
    uid = _crear_usuario("juan")
    assert client.delete(f"/admin/usuarios/{uid}").status_code == 200
    assert uid not in {u["id"] for u in client.get("/admin/usuarios").json()}
    respuesta = client.post("/auth/login", data={"username": "juan", "password": "secreto8"})
    assert respuesta.status_code == 401


def test_un_admin_no_puede_eliminarse_a_si_mismo(client):
    yo = client.get("/auth/me").json()
    assert client.delete(f"/admin/usuarios/{yo['id']}").status_code == 400


def test_el_catalogo_de_permisos_lista_los_modulos(client):
    catalogo = client.get("/admin/permisos").json()
    claves = [m["clave"] for m in catalogo["modulos"]]
    assert "atenciones" in claves and "inspecciones" in claves and "almacen" in claves
    assert catalogo["acciones"]["eliminar"].startswith("Eliminar")
