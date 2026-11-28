"""Permisos especificos por usuario.

Hasta ahora el unico control era el rol: ADMIN administraba cuentas y
cualquier otra sesion podia hacer todo lo demas. Ahora cada cuenta ESTANDAR
lleva la lista de lo que puede hacer en cada modulo (ver, crear, editar,
eliminar/anular), guardada como JSON en `usuarios.permisos`.

Reglas:
  - ADMIN puede todo, sin importar lo que diga la columna.
  - Una cuenta ESTANDAR con `permisos` en NULL es una cuenta de antes de esta
    version: conserva lo que ya podia hacer (todo menos administrar cuentas).
    Asi actualizar el sistema no deja a nadie sin acceso de un dia para otro.
  - Quien puede crear, editar o eliminar en un modulo tambien puede verlo:
    sin eso tendria el permiso pero no la pantalla para usarlo.

La administracion de cuentas NO es un permiso asignable: sigue exigiendo rol
ADMIN. Un permiso «usuarios» abriria la puerta a que una cuenta se diera a si
misma (o a otra) el rol de administrador.
"""
import json

ACCIONES = {
    "ver": "Ver",
    "crear": "Crear",
    "editar": "Editar",
    "eliminar": "Eliminar / Anular",
}

TODAS = ("ver", "crear", "editar", "eliminar")

# Orden y nombres tal cual se muestran en la pantalla de Usuarios.
MODULOS = {
    "dashboard": {"nombre": "Dashboard", "grupo": "General", "acciones": ("ver",)},
    "atenciones": {"nombre": "Atenciones", "grupo": "General", "acciones": TODAS},
    "botiquines": {"nombre": "Botiquines", "grupo": "Botiquín", "acciones": TODAS},
    "inspecciones": {"nombre": "Inspección", "grupo": "Botiquín", "acciones": TODAS},
    "almacen": {"nombre": "Almacén / Kardex", "grupo": "Farmacia", "acciones": ("ver", "crear")},
    "medicamentos": {"nombre": "Catálogo Medicamentos", "grupo": "Farmacia", "acciones": TODAS},
    "consumo": {"nombre": "Consumo Medicamentos", "grupo": "Farmacia", "acciones": ("ver",)},
    "empresas": {"nombre": "Empresas", "grupo": "Maestros", "acciones": TODAS},
    "planilla": {"nombre": "Planilla", "grupo": "Maestros", "acciones": TODAS},
    "personal_salud": {"nombre": "Personal de Salud", "grupo": "Maestros", "acciones": TODAS},
    "cie10": {"nombre": "Catálogo CIE-10", "grupo": "Maestros", "acciones": TODAS},
    "sistemas": {"nombre": "Sistemas y Obras", "grupo": "Maestros", "acciones": TODAS},
}


def es_admin(usuario) -> bool:
    return (getattr(usuario, "rol", None) or "").upper() == "ADMIN"


def completos() -> dict:
    """Todo lo que existe: lo que tiene un ADMIN o una cuenta anterior a los permisos."""
    return {modulo: list(info["acciones"]) for modulo, info in MODULOS.items()}


def normalizar(permisos) -> dict:
    """Deja solo modulos y acciones que existen, sin repetir, en el orden del
    catalogo, y agrega «ver» a todo modulo que tenga alguna otra accion."""
    if not isinstance(permisos, dict):
        return {}
    limpio = {}
    for modulo, info in MODULOS.items():
        pedidas = permisos.get(modulo) or []
        if isinstance(pedidas, str):
            pedidas = [pedidas]
        pedidas = {str(a).strip().lower() for a in pedidas if a}
        acciones = [a for a in info["acciones"] if a in pedidas]
        if acciones and "ver" not in acciones and "ver" in info["acciones"]:
            acciones.insert(0, "ver")
        if acciones:
            limpio[modulo] = acciones
    return limpio


def leer(texto) -> dict:
    """La columna tal cual esta guardada. Un JSON roto cuenta como «sin permisos»:
    mejor negar de mas que abrir todo por un dato corrupto."""
    if not texto:
        return {}
    try:
        return normalizar(json.loads(texto))
    except (TypeError, ValueError):
        return {}


def serializar(permisos) -> str:
    return json.dumps(normalizar(permisos), ensure_ascii=False)


def efectivos(usuario) -> dict:
    """Lo que el usuario puede hacer hoy, ya resuelto (rol + columna)."""
    if es_admin(usuario):
        return completos()
    guardados = getattr(usuario, "permisos", None)
    if guardados is None:
        return completos()
    return leer(guardados)


def tiene(usuario, modulo: str, accion: str) -> bool:
    return accion in efectivos(usuario).get(modulo, [])


def descripcion(modulo: str, accion: str) -> str:
    nombre = MODULOS.get(modulo, {}).get("nombre", modulo)
    return f"{ACCIONES.get(accion, accion).lower()} en {nombre}"
