"""Dependencias compartidas por todos los routers.

`SesionDB` y `RequiereSesion` existen para que la firma de cada endpoint diga
lo que hace el endpoint y no repita el cableado de FastAPI. Antes cada una de
las ~70 funciones arrastraba

    db: Session = Depends(get_db), current_user: models.Usuario = Depends(auth.get_current_user)

y `current_user` casi nunca se usaba: su unico efecto era exigir sesion. Eso
se declara ahora una sola vez por router (`dependencies=[RequiereSesion]`), lo
que ademas evita el fallo silencioso de agregar un endpoint nuevo y olvidarse
de pedir autenticacion.
"""
from typing import Annotated

from fastapi import Depends, HTTPException, status
from sqlalchemy.orm import Session

import auth
import models
import permisos
from database import get_db

# Sesion de base de datos.
SesionDB = Annotated[Session, Depends(get_db)]

# Para los routers: exige sesion valida sin agregar parametros al endpoint.
RequiereSesion = Depends(auth.get_current_user)
RequiereAdmin = Depends(auth.require_admin)

# Para los pocos endpoints que SI necesitan saber quien es el usuario.
UsuarioActual = Annotated[models.Usuario, Depends(auth.get_current_user)]
AdminActual = Annotated[models.Usuario, Depends(auth.require_admin)]


# --- Permisos especificos ----------------------------------------------------
# Se declaran en cada endpoint: `@router.post(..., dependencies=[Permiso("empresas", "crear")])`.
# Las listas de catalogo (empresas, trabajadores, medicamentos...) siguen
# pidiendo solo sesion a proposito: son los desplegables de los formularios de
# OTROS modulos. Quien registra una atencion necesita elegir el paciente aunque
# no tenga acceso a la pantalla de Planilla. Lo que si se protege al leer son
# los registros propios de un modulo (atenciones, kardex, inspecciones,
# reportes).

def _verificar_permiso(*pares):
    def verificar(usuario: models.Usuario = Depends(auth.get_current_user)) -> models.Usuario:
        if any(permisos.tiene(usuario, modulo, accion) for modulo, accion in pares):
            return usuario
        modulo, accion = pares[0]
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"No tiene permiso para {permisos.descripcion(modulo, accion)}.",
        )
    return verificar


def Permiso(modulo: str, accion: str):
    return Depends(_verificar_permiso((modulo, accion)))


def PermisoAlguno(*pares):
    """Basta con uno de los pares (modulo, accion): p. ej. el kardex de un
    producto se abre tanto desde Almacen como desde el Catalogo."""
    return Depends(_verificar_permiso(*pares))
