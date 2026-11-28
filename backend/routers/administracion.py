"""Administracion de cuentas (pantalla Usuarios y panel del ERP).

Antes los usuarios se creaban con scripts sueltos en el servidor
(crear_admin.py, cambiar_password.py) y no habia forma de verlos ni
bloquearlos a distancia.

Bloquear surte efecto de inmediato: authenticate_user rechaza a quien no este
ACTIVO y get_current_user lo revalida en cada peticion, asi que ademas corta
las sesiones que ya estuvieran abiertas.

Cada cuenta ESTANDAR lleva sus permisos especificos por modulo (ver
permisos.py); un ADMIN puede todo y es el unico que entra aca.
"""
from typing import List

from fastapi import APIRouter, HTTPException, Request
from sqlalchemy import or_

import auth
import models
import panel_erpgest
import permisos
import schemas
from dependencias import AdminActual, RequiereAdmin, SesionDB
from servicios.tiempo import ahora_utc

router = APIRouter(prefix="/admin", tags=["administracion"], dependencies=[RequiereAdmin])

LARGO_MINIMO_PASSWORD = 8
ROLES = ("ADMIN", "ESTANDAR")
ESTADOS = ("ACTIVO", "BLOQUEADO")


def salida_usuario(usuario, ultimo_ingreso=None) -> dict:
    """Lo que la API muestra de una cuenta: nunca el hash, y los permisos ya
    resueltos en vez del JSON crudo de la columna."""
    return {
        "id": usuario.id,
        "username": usuario.username,
        "nombre": usuario.nombre or usuario.username,
        "rol": (usuario.rol or "ESTANDAR").upper(),
        "estado": usuario.estado or "ACTIVO",
        "permisos": permisos.efectivos(usuario),
        "permisos_personalizados": not permisos.es_admin(usuario) and usuario.permisos is not None,
        "creado_en": usuario.creado_en,
        "ultimo_ingreso": ultimo_ingreso,
    }


def _registrar_evento(db, request: Request, actor, accion: str,
                      objetivo: str = "", objetivo_id: str = "", detalle: str = "") -> None:
    db.add(models.EventoAdmin(
        actor=getattr(actor, "username", None) or "sistema",
        accion=accion,
        objetivo=objetivo,
        objetivo_id=objetivo_id,
        detalle=detalle,
        ip=(request.client.host if request and request.client else ""),
    ))


def _validar_password(password: str) -> None:
    if len(password or "") < LARGO_MINIMO_PASSWORD:
        raise HTTPException(
            status_code=400,
            detail=f"La contraseña debe tener al menos {LARGO_MINIMO_PASSWORD} caracteres.",
        )


def _validar_rol(rol: str) -> str:
    rol = (rol or "ESTANDAR").upper()
    if rol not in ROLES:
        raise HTTPException(status_code=400, detail="Rol inválido: use ADMIN o ESTANDAR.")
    return rol


def _validar_estado(estado: str) -> str:
    estado = (estado or "ACTIVO").upper()
    if estado not in ESTADOS:
        raise HTTPException(status_code=400, detail="Estado inválido: use ACTIVO o BLOQUEADO.")
    return estado


def _permisos_para_guardar(rol: str, pedidos):
    """NULL para un ADMIN (puede todo). Para un ESTANDAR, la lista limpia; una
    cuenta sin ningun permiso no podria abrir ni una pantalla.

    Si la peticion no trae `permisos` (el panel del ERP y los clientes de antes
    de esta version) se guarda NULL: la cuenta queda como siempre quedo, con
    acceso a todo menos a administrar cuentas."""
    if rol == "ADMIN" or pedidos is None:
        return None
    limpios = permisos.normalizar(pedidos)
    if not limpios:
        raise HTTPException(status_code=400, detail="Asigne al menos un permiso a la cuenta.")
    return permisos.serializar(limpios)


def _vigentes(db):
    return db.query(models.Usuario).filter(
        or_(models.Usuario.is_deleted.is_(False), models.Usuario.is_deleted.is_(None))
    )


def _obtener(db, usuario_id: str):
    usuario = _vigentes(db).filter(models.Usuario.id == usuario_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Usuario no encontrado.")
    return usuario


def _ultimo_ingreso(db, usuario_id):
    fila = db.query(models.PanelIngreso).filter(models.PanelIngreso.usuario_id == usuario_id).first()
    return fila.ultimo if fila else None


def _sin_admin_activo(db) -> bool:
    """El conteo corre con los cambios ya pendientes en la sesion (autoflush):
    si la operacion deja el sistema sin ADMIN activo, nadie podria volver a
    administrarlo."""
    return _vigentes(db).filter(
        models.Usuario.rol == "ADMIN", models.Usuario.estado == "ACTIVO"
    ).count() == 0


@router.get("/permisos")
def catalogo_de_permisos():
    """Modulos y acciones que se pueden asignar, en el orden de la pantalla."""
    return {
        "acciones": permisos.ACCIONES,
        "modulos": [
            {"clave": clave, "nombre": info["nombre"], "grupo": info["grupo"], "acciones": list(info["acciones"])}
            for clave, info in permisos.MODULOS.items()
        ],
    }


@router.get("/usuarios", response_model=List[schemas.Usuario])
def listar_usuarios(db: SesionDB):
    ultimos = dict(db.query(models.PanelIngreso.usuario_id, models.PanelIngreso.ultimo).all())
    return [
        salida_usuario(u, ultimos.get(u.id))
        for u in _vigentes(db).order_by(models.Usuario.username).all()
    ]


@router.post("/usuarios", response_model=schemas.Usuario, status_code=201)
def crear_usuario(datos: schemas.UsuarioAdminCreate, request: Request, db: SesionDB, actor: AdminActual):
    username = (datos.username or "").strip()
    nombre = (datos.nombre or "").strip()
    if not username or not nombre:
        raise HTTPException(status_code=400, detail="El usuario y el nombre son obligatorios.")
    if db.query(models.Usuario).filter(models.Usuario.username == username).first():
        raise HTTPException(status_code=400, detail="Ese nombre de usuario ya existe.")
    _validar_password(datos.password)
    rol = _validar_rol(datos.rol)
    estado = _validar_estado(datos.estado)
    # Usuarios activos contratados con el proveedor (lo fija el panel de ERPGEST)
    limite = panel_erpgest.error_de_limite(db, None, estado == "ACTIVO")
    if limite:
        raise HTTPException(status_code=409, detail=limite)

    usuario = models.Usuario(
        username=username,
        nombre=nombre,
        rol=rol,
        estado=estado,
        password_hash=auth.hash_password(datos.password),
        permisos=_permisos_para_guardar(rol, datos.permisos),
    )
    db.add(usuario)
    db.flush()
    _registrar_evento(db, request, actor, "crear_usuario",
                      objetivo=usuario.username, objetivo_id=usuario.id,
                      detalle=f"rol={usuario.rol} estado={usuario.estado}")
    db.commit()
    db.refresh(usuario)
    return salida_usuario(usuario)


@router.patch("/usuarios/{usuario_id}", response_model=schemas.Usuario)
def editar_usuario(usuario_id: str, datos: schemas.UsuarioAdminUpdate, request: Request,
                   db: SesionDB, actor: AdminActual):
    usuario = _obtener(db, usuario_id)

    # Candado contra dejarse fuera: un administrador no puede bloquearse ni
    # quitarse el rol a si mismo.
    if usuario.id == actor.id:
        if datos.estado and datos.estado.upper() != "ACTIVO":
            raise HTTPException(status_code=400, detail="No puede bloquear su propia cuenta.")
        if datos.rol and datos.rol.upper() != "ADMIN":
            raise HTTPException(status_code=400, detail="No puede quitarse el rol de administrador.")

    cambios = []
    if datos.nombre is not None and datos.nombre.strip() and datos.nombre.strip() != usuario.nombre:
        usuario.nombre = datos.nombre.strip()
        cambios.append("nombre")
    if datos.rol is not None and _validar_rol(datos.rol) != (usuario.rol or "").upper():
        usuario.rol = _validar_rol(datos.rol)
        cambios.append(f"rol={usuario.rol}")
        if usuario.rol == "ADMIN":
            usuario.permisos = None
    if datos.estado is not None and _validar_estado(datos.estado) != usuario.estado:
        nuevo = _validar_estado(datos.estado)
        limite = panel_erpgest.error_de_limite(db, usuario.id, nuevo == "ACTIVO")
        if limite:
            raise HTTPException(status_code=409, detail=limite)
        usuario.estado = nuevo
        cambios.append(f"estado={usuario.estado}")
    if (usuario.rol or "").upper() != "ADMIN" and datos.permisos is not None:
        nuevos = _permisos_para_guardar("ESTANDAR", datos.permisos)
        if nuevos != usuario.permisos:
            usuario.permisos = nuevos
            cambios.append("permisos")
    # Vacio o ausente = no tocar la contrasena; si no, editar el nombre
    # obligaria a reescribirla en cada cambio.
    if datos.password:
        _validar_password(datos.password)
        usuario.password_hash = auth.hash_password(datos.password)
        cambios.append("contraseña")

    if not cambios:
        return salida_usuario(usuario, _ultimo_ingreso(db, usuario.id))

    if _sin_admin_activo(db):
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="No puede dejar el sistema sin ningún administrador activo.",
        )

    usuario.updated_at = ahora_utc()
    _registrar_evento(db, request, actor, "editar_usuario",
                      objetivo=usuario.username, objetivo_id=usuario.id,
                      detalle=", ".join(cambios))
    db.commit()
    db.refresh(usuario)
    return salida_usuario(usuario, _ultimo_ingreso(db, usuario.id))


@router.delete("/usuarios/{usuario_id}")
def eliminar_usuario(usuario_id: str, request: Request, db: SesionDB, actor: AdminActual):
    """Baja logica: la cuenta deja de existir para el sistema (no entra ni
    aparece), pero la fila queda para la traza de quien hizo que. El nombre de
    usuario no se libera, igual que el resto de codigos del sistema."""
    usuario = _obtener(db, usuario_id)
    if usuario.id == actor.id:
        raise HTTPException(status_code=400, detail="No puede eliminar su propia cuenta.")
    usuario.is_deleted = True
    usuario.estado = "BLOQUEADO"
    usuario.updated_at = ahora_utc()
    if _sin_admin_activo(db):
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="No puede dejar el sistema sin ningún administrador activo.",
        )
    _registrar_evento(db, request, actor, "eliminar_usuario",
                      objetivo=usuario.username, objetivo_id=usuario.id)
    db.commit()
    return {"detail": "Usuario eliminado"}


@router.get("/actividad", response_model=List[schemas.EventoAdmin])
def actividad(db: SesionDB, limit: int = 100):
    return (
        db.query(models.EventoAdmin)
        .order_by(models.EventoAdmin.creado_en.desc())
        .limit(min(max(limit, 1), 500))
        .all()
    )
