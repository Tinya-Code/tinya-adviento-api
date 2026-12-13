# Endpoints y funcionalidades eliminadas (para ajustar el Frontend)

Este documento detalla lo que se eliminó del backend (`adviento-api`) respecto al contrato original de `doc/api-nestjs-firebase.md`, para que puedas limpiar o ajustar las llamadas en el frontend Angular / `@tinya-code/gas-admin-ui`.

---

## 1. Endpoint eliminado

| # | Método | Ruta | Motivo |
| --- | --- | --- | --- |
| 34 | `POST` | `/api/v1/admin/upload-signature` | Se eliminó el módulo `upload` (firma de subida de imágenes/videos a Cloudinary). |

Si el frontend intenta llamar a `POST /api/v1/admin/upload-signature`, el backend ahora responderá **`404 Not Found`**.

---

## 2. Qué revisar y ajustar en el Frontend

1. **Configuración de `@tinya-code/gas-admin-ui` / driver REST**:
   - Quitar la configuración de `uploadSignatureEndpoint` / `uploadUrl` (o cualquier referencia a `/admin/upload-signature`) si está declarada en el provider del admin engine.
2. **Schemas (`src/app/schemas/*.schema.ts`)**:
   - En los campos que usaban selector/subida de imagen o video (por ejemplo `tipo: 'image'` / uploader en `campaign.schema.ts` o `days.schema.ts`):
     - Si ya no se manejan archivos, eliminar esos campos del schema o cambiarlos a texto/URL manual (`string` / `url`) si solo se va a pegar una URL externa.
3. **Bootstrap / App Initializer**:
   - El contrato original mencionaba `POST /admin/upload-signature` dentro de los checks de bootstrap/permisos. Verificar que el inicializador no dependa de una respuesta `200`/`401` de este endpoint.
4. **Variables de entorno eliminadas en el backend**:
   - Ya no se usan `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` ni `CLOUDINARY_API_SECRET`.

---

## 3. Endpoints activos actuales

Los **33 endpoints restantes** (`#1` al `#33`, más `GET /api/v1/health`) siguen activos y documentados en [frontend-integration.md](./frontend-integration.md).
