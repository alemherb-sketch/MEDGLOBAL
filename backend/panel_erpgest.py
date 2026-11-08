"""Conector con el panel de ERPGEST (el proveedor): usuarios, actividad, suspension, limite y acceso.

El panel de ERPGEST (Panel > Subdominios) da ordenes firmadas con Ed25519 a
/erpgest-conector/v1/<operacion>. Este modulo las comprueba con
conector_erpgest.py (copiado tal cual de ERPGEST) y las cumple con las reglas
de MEDGLOBAL. Sin ERPGEST_CONECTOR_SISTEMA y ERPGEST_CONECTOR_LLAVE en el
entorno el conector no existe (404) y la suspension no se consulta: asi el
instalable de escritorio, que no las tiene, sigue igual.

Lo que se guarda (tablas panel_erpgest_*) es del servidor, como EventoAdmin: no
entra en SYNCABLE_MODELS. Los usuarios si viajan a los escritorios, asi que una
contrasena restablecida aqui les llega con la sincronizacion.
"""
import json
import logging
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool
from starlette.middleware.base import BaseHTTPMiddleware

import auth
import conector_erpgest as conector
import models
from database import SessionLocal
from servicios.tiempo import ahora_utc

logger = logging.getLogger(__name__)

MAXIMO_USUARIOS = 500
ACTOR = "ERPGEST (proveedor)"
LIMA = timezone(timedelta(hours=-5))  # el Peru no tiene horario de verano
MENSAJE_LIMITE = ("Su plan permite hasta {n} usuarios activos. Para ampliarlo, "
                  "comuniquese con su proveedor (ERPGEST).")

router = APIRouter(prefix="/erpgest-conector/v1", tags=["conector ERPGEST"], include_in_schema=False)


# --- Reglas -------------------------------------------------------------------

def leer_estado(db):
    """El estado vigente; sin fila, uno nuevo sin guardar (sistema normal y sin limite)."""
    return (db.query(models.PanelEstado).filter(models.PanelEstado.id == 1).first()
            or models.PanelEstado(id=1, suspendido=False, mensaje="", limite_usuarios=0))


def _vigentes(db):
    return db.query(models.Usuario).filter(or_(models.Usuario.is_deleted.is_(False),
                                               models.Usuario.is_deleted.is_(None)))


def _activos(db, excluir=None):
    q = _vigentes(db).filter(models.Usuario.estado == "ACTIVO")
    if excluir:
        q = q.filter(models.Usuario.id != excluir)
    return q


def error_de_limite(db, usuario_id, activo):
    """Texto del aviso si dejar ACTIVO a este usuario pasaria del limite contratado; "" si se puede.

    Quien ya estaba activo no suma: el limite solo frena altas y reactivaciones."""
    limite = leer_estado(db).limite_usuarios or 0
    if not limite or not activo:
        return ""
    if usuario_id and _activos(db).filter(models.Usuario.id == usuario_id).first() is not None:
        return ""
    return MENSAJE_LIMITE.format(n=limite) if _activos(db, excluir=usuario_id).count() >= limite else ""


def registrar_ingreso(db, usuario):
    """Anota el ultimo ingreso de un usuario al servidor (no viaja a los escritorios)."""
    try:
        fila = db.query(models.PanelIngreso).filter(models.PanelIngreso.usuario_id == usuario.id).first()
        if fila is None:
            db.add(models.PanelIngreso(usuario_id=usuario.id, ultimo=ahora_utc()))
        else:
            fila.ultimo = ahora_utc()
        db.commit()
    except IntegrityError:  # dos ingresos a la vez del mismo usuario: basta con uno
        db.rollback()


def _evento(db, accion, objetivo="", objetivo_id="", detalle=""):
    db.add(models.EventoAdmin(actor=ACTOR, accion=accion, objetivo=objetivo, objetivo_id=objetivo_id,
                              detalle=detalle, ip=""))


# --- Operaciones --------------------------------------------------------------

def _iso(valor):
    return valor.replace(tzinfo=timezone.utc).isoformat() if valor else None


def _json(datos, status=200):
    return JSONResponse(datos, status_code=status, headers={"Cache-Control": "no-store"})


def _estado(db, datos, sistema):
    ahora = ahora_utc()
    inicio_hoy = (datetime.now(LIMA).replace(hour=0, minute=0, second=0, microsecond=0)
                  .astimezone(timezone.utc).replace(tzinfo=None))
    inicio_mes = inicio_hoy.replace(day=1)
    estado = leer_estado(db)
    ingresos = db.query(models.PanelIngreso)

    def ingresaron(desde):
        return ingresos.filter(models.PanelIngreso.ultimo >= desde).count()

    return _json({
        "protocolo": 1, "sistema": sistema, "version": None, "hora": _iso(ahora),
        "suspendido": bool(estado.suspendido), "mensaje_suspension": estado.mensaje or "",
        "limite_usuarios": estado.limite_usuarios or 0,
        "usuarios": {"total": _vigentes(db).count(), "activos": _activos(db).count(),
                     "administradores": _activos(db).filter(func.upper(models.Usuario.rol) == "ADMIN").count()},
        "actividad": {"ultimo_ingreso": _iso(db.query(func.max(models.PanelIngreso.ultimo)).scalar()),
                      "activos_hoy": ingresaron(inicio_hoy), "activos_7d": ingresaron(ahora - timedelta(days=7)),
                      "activos_30d": ingresaron(ahora - timedelta(days=30))},
        "datos": [
            {"nombre": "Trabajadores", "valor": db.query(models.Trabajador).count()},
            {"nombre": "Empresas", "valor": db.query(models.Empresa).count()},
            {"nombre": "Atenciones del mes",
             "valor": db.query(models.Atencion).filter(models.Atencion.fecha >= inicio_mes).count()},
        ],
    })


def _usuarios(db, datos, sistema):
    ultimos = dict(db.query(models.PanelIngreso.usuario_id, models.PanelIngreso.ultimo).all())
    usuarios = _vigentes(db).order_by(models.Usuario.username)
    lista = [{
        "id": u.id, "usuario": u.username, "nombre": u.nombre or u.username, "email": None,
        "rol": "Administrador" if (u.rol or "").upper() == "ADMIN" else "Estándar",
        "administrador": (u.rol or "").upper() == "ADMIN", "activo": u.estado == "ACTIVO",
        "ultimo_ingreso": _iso(ultimos.get(u.id)), "creado": _iso(u.creado_en),
    } for u in usuarios.limit(MAXIMO_USUARIOS)]
    return _json({"total": usuarios.count(), "usuarios": lista})


def _guardar_estado(db, estado):
    db.add(estado)  # nuevo o ya cargado: igual queda en la sesion


def _suspension(db, datos, sistema):
    estado = leer_estado(db)
    estado.suspendido = bool(datos.get("suspendido"))
    estado.mensaje = str(datos.get("mensaje") or "").strip()[:300] if estado.suspendido else ""
    _guardar_estado(db, estado)
    _evento(db, "suspender_servicio" if estado.suspendido else "reactivar_servicio", detalle=estado.mensaje)
    db.commit()
    return _json({"suspendido": estado.suspendido, "mensaje_suspension": estado.mensaje})


def _limite(db, datos, sistema):
    limite = datos.get("limite")
    if not isinstance(limite, int) or isinstance(limite, bool) or limite < 0:
        return _json({"error": "El limite debe ser un numero entero de 0 en adelante."}, 400)
    estado = leer_estado(db)
    estado.limite_usuarios = limite
    _guardar_estado(db, estado)
    _evento(db, "limite_usuarios", detalle=f"limite={limite}")
    db.commit()
    return _json({"limite_usuarios": limite, "activos": _activos(db).count()})


def _usuario(db, datos):
    return _vigentes(db).filter(models.Usuario.id == str(datos.get("usuario"))).first()


def _restablecer_acceso(db, datos, sistema):
    usuario = _usuario(db, datos)
    if usuario is None:
        return _json({"error": "No existe ese usuario."}, 404)
    clave = datos.get("clave")
    if not isinstance(clave, str) or len(clave) < 8:
        return _json({"error": "La contraseña debe tener al menos 8 caracteres."}, 400)
    cerrar = bool(datos.get("cerrar_sesiones"))
    usuario.password_hash = auth.hash_password(clave)
    usuario.estado = "ACTIVO"  # devolver el acceso no cuenta contra el limite de usuarios
    if cerrar:
        estado = leer_estado(db)
        estado.sesiones_desde = ahora_utc()  # los tokens emitidos antes ya no valen (auth._sesion_vigente)
        _guardar_estado(db, estado)
    _evento(db, "restablecer_acceso", objetivo=usuario.username, objetivo_id=usuario.id,
            detalle="y cerro todas las sesiones" if cerrar else "")
    db.commit()
    return _json({"usuario": usuario.username, "sesiones_cerradas": cerrar})


def _usuario_activo(db, datos, sistema):
    usuario = _usuario(db, datos)
    if usuario is None:
        return _json({"error": "No existe ese usuario."}, 404)
    activo = bool(datos.get("activo"))
    if activo:
        mensaje = error_de_limite(db, usuario.id, True)
        if mensaje:
            return _json({"error": mensaje}, 409)
    elif (usuario.rol or "").upper() == "ADMIN" and usuario.estado == "ACTIVO" and not _activos(
            db, excluir=usuario.id).filter(func.upper(models.Usuario.rol) == "ADMIN").count():
        return _json({"error": "No se puede desactivar al ultimo administrador activo."}, 409)
    usuario.estado = "ACTIVO" if activo else "BLOQUEADO"
    _evento(db, "editar_usuario", objetivo=usuario.username, objetivo_id=usuario.id, detalle=f"estado={usuario.estado}")
    db.commit()
    return _json({"usuario": usuario.username, "activo": activo})


OPERACIONES = {"estado": _estado, "usuarios": _usuarios, "suspension": _suspension, "limite-usuarios": _limite,
               "restablecer-acceso": _restablecer_acceso, "usuario-activo": _usuario_activo}


def _atender(operacion, datos, sistema):
    db = SessionLocal()
    try:
        return OPERACIONES[operacion](db, datos, sistema)
    finally:
        db.close()


@router.api_route("/{operacion}", methods=["GET", "POST"])
async def orden(operacion: str, request: Request):
    configuracion = conector.configuracion()
    if configuracion is None or operacion not in OPERACIONES:
        return _json({"error": "No existe."}, 404)
    sistema, llave = configuracion
    cuerpo = await request.body()
    try:
        conector.verificar(request.method, operacion, cuerpo, request.headers.get(conector.CABECERA_FECHA),
                           request.headers.get(conector.CABECERA_FIRMA), sistema, llave)
    except conector.FirmaInvalida:
        return _json({"error": "firma"}, 401)
    if request.method != conector.OPERACIONES[operacion]:
        return _json({"error": "Metodo no permitido."}, 405)
    try:
        datos = json.loads(cuerpo) if cuerpo else {}
    except ValueError:
        return _json({"error": "El cuerpo no es JSON."}, 400)
    if not isinstance(datos, dict):
        return _json({"error": "El cuerpo debe ser un objeto JSON."}, 400)
    return await run_in_threadpool(_atender, operacion, datos, sistema)


# --- Suspension ---------------------------------------------------------------

def _suspendido():
    db = SessionLocal()
    try:
        estado = db.query(models.PanelEstado).filter(models.PanelEstado.id == 1).first()
        return (estado.mensaje or "El servicio esta suspendido temporalmente.") if estado and estado.suspendido else None
    finally:
        db.close()


class MiddlewareSuspension(BaseHTTPMiddleware):
    """Con el servidor suspendido desde el panel, toda ruta (API, sincronizacion de los escritorios, login) responde
    503 con el aviso del proveedor y motivo "suspendido", que el frontend muestra en su propia pantalla. Solo sigue
    el conector, para poder reactivarlo. Los datos no se tocan."""

    async def dispatch(self, request, call_next):
        if conector.configuracion() is not None and not request.url.path.startswith(conector.PREFIJO):
            mensaje = await run_in_threadpool(_suspendido)
            if mensaje:
                return JSONResponse({"detail": mensaje, "motivo": "suspendido"}, status_code=503,
                                    headers={"Cache-Control": "no-store"})
        return await call_next(request)
