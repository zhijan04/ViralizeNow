# Frame Ops

Sistema interno de **Frame Ag** para gestionar la producción de videos: tablero Kanban, entregas con backup obligatorio en Google Drive, revisiones, notificaciones y métricas de cada editor.

**Sin servidores ni servicios pagos:**

- La página se publica gratis con **GitHub Pages**.
- Los datos se guardan en una **Google Sheet** tuya.
- Un **Apps Script** pegado en esa planilla hace de backend: valida usuarios, permisos y reglas.

No hay que instalar nada, no hay paso de build ni dependencias.

> **Versión más rápida con Supabase (plan gratis):** mismas reglas y misma interfaz, pero cada
> acción tarda décimas de segundo, los cambios aparecen al instante y no se pone lenta con los
> meses. Los pasos para pasarte, sin perder datos ni contraseñas, están en **[SUPABASE.md](SUPABASE.md)**.

---

## Instalación (unos 10 minutos)

### 1. Crear la planilla y el backend

1. Creá una **Google Sheet nueva** y vacía (por ejemplo, "Frame Ops · Datos").
2. En la planilla: **Extensiones → Apps Script**.
3. Borrá lo que aparece en `Código.gs` y pegá **todo** el contenido de [`apps-script/Code.gs`](apps-script/Code.gs). Guardá con el ícono de disquete.
4. Arriba, en el selector de funciones, elegí **`setup`** y tocá **Ejecutar**.
   - Google te va a pedir permisos: **Revisar permisos → tu cuenta → Configuración avanzada → Ir a … (no seguro) → Permitir**. Es tu propio script; el aviso aparece porque no está verificado por Google.
   - Al terminar, la planilla tiene pestañas nuevas: `Usuarios`, `Clientes`, `Proyectos`, `Videos`, `Revisiones`, etc. Si ya tenías pestañas en inglés de una versión anterior, `setup` las renombra.
5. **Implementar → Nueva implementación**:
   - Tipo (rueda dentada): **Aplicación web**.
   - Ejecutar como: **Yo**.
   - Quién tiene acceso: **Cualquier usuario**.
   - **Implementar** y copiá la **URL de la aplicación web** (termina en `/exec`).

> "Cualquier usuario" significa que la página puede hablar con el script, no que cualquiera vea los datos. Toda acción exige usuario y contraseña de Frame Ops, y cada rol solo recibe lo que le corresponde.

### 2. Conectar la página

Abrí [`config.js`](config.js) y pegá la URL:

```js
window.FRAME_OPS_CONFIG = {
  apiUrl: "https://script.google.com/macros/s/XXXXXXXX/exec",
};
```

### 3. Publicar en GitHub Pages

1. Creá un repositorio en GitHub (por ejemplo, `frame-ops`) y subí todos los archivos de esta carpeta. Desde la web podés usar **Add file → Upload files** y arrastrar todo. Por terminal:

   ```bash
   git init
   git add .
   git commit -m "Frame Ops"
   git branch -M main
   git remote add origin https://github.com/<tu-usuario>/frame-ops.git
   git push -u origin main
   ```

2. En el repo: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
3. En un minuto queda online en `https://<tu-usuario>.github.io/frame-ops/`.

### 4. Primer uso

1. Abrí la página. La primera vez te pide **crear el administrador**: ese sos vos.
2. **Editores → Nuevo usuario**: cargá a cada editor. La app genera una contraseña temporal y te la deja lista para copiar y mandar por WhatsApp. Cada editor la puede cambiar en **Ajustes**.
3. **Clientes → Nuevo cliente → Nuevo proyecto** (por ejemplo, "Mensual IG · Enero", 12 videos contratados).
4. En el proyecto, **+ Videos**: creá los 12 de una vez, con el editor asignado y entregas escalonadas cada 2 días.

### 5. Aviso diario de atrasados (opcional)

Los atrasados ya se marcan solos en el tablero y en el dashboard, y se notifican la primera vez que alguien abre la app cada día. Para que el aviso llegue aunque nadie entre, en Apps Script elegí la función **`installDailyTrigger`** y tocá **Ejecutar** una vez. Queda programado todos los días a las 9.

---

## Cómo funciona

| Rol | Puede |
| --- | --- |
| **Admin** | Todo: clientes, proyectos, usuarios, crear y asignar videos (también en lote), mover cualquier tarjeta, revisar, aprobar, pedir cambios, rechazar, marcar entregado, ver métricas de todos. |
| **Editor** | Ver solo sus videos, empezar la edición, cargar links y observaciones, completar el checklist, entregar para revisión, comentar, ver su productividad. |

```
Pendiente de edición ─empieza─▶ En edición ─entrega─▶ Falta por revisar ─en orden─▶ Falta por aprobar ─aprueba─▶ Aprobado ─publica─▶ Entregado
                                    ▲                        │                            │   │
                                    └────── pide cambios ────┴────────────────────────────┘   └─rechaza─▶ Rechazado (se gestiona por fuera)
```

- **Entregar** exige el link de Google Drive y confirmar el backup (`CLIENTE / MES / DÍA / VIDEOS EDITADOS`). Si falta algo, el servidor lo rechaza.
- **Pedir cambios** y **rechazar** exigen un comentario. Pedir cambios devuelve el video a edición, abre una nueva ronda en el historial y le pide al editor que vuelva a confirmar el backup.
- Todo queda registrado en la línea de tiempo de cada tarjeta y genera notificaciones dentro de la app.
- La página se actualiza sola cada 25 segundos y al volver a la pestaña.
- En el celular, cada tarjeta tiene un menú **"Mover a…"** en lugar de arrastrar.

### Seguridad

Los editores usan la página, así que el servidor decide qué le manda a cada uno. Un editor nunca recibe:

- emails, WhatsApp ni Telegram de nadie más, incluido el admin;
- hashes de contraseñas, sesiones ajenas ni la URL o el ID de la planilla;
- notas internas de los clientes, videos contratados ni descripciones de proyectos;
- videos, comentarios, revisiones o historial de videos que no son suyos;
- notificaciones de otros.

Además:

- Las reglas viven en el Apps Script, no en el navegador: un editor no puede crear clientes, aprobar ni tocar videos ajenos aunque llame a la API a mano.
- Contraseñas con hash y sal. Después de 5 intentos fallidos, ese email queda bloqueado 15 minutos.
- Todo lo que escriben los usuarios se muestra como texto: no se puede inyectar código en la página del admin.
- Los errores internos no muestran detalles; quedan en Apps Script → **Ejecuciones**.
- El script corre con tu cuenta de Google, pero solo lee y escribe esta planilla: no da acceso a tu Drive ni a tu mail.
- **No compartas la planilla con los editores.** Es la base de datos: quien la abre ve todo. Ellos entran solo por la página.

### Si cambiás el código del Apps Script

Pegá el código nuevo, guardá y andá a **Implementar → Gestionar implementaciones → ✏️ → Versión: Nueva versión → Implementar**. Así se mantiene la misma URL y no hay que tocar `config.js`.

---

## Archivos

```
index.html          # la página
config.js           # la URL de tu Apps Script
assets/
  app.js            # navegación, eventos, arrastrar y soltar, sincronización
  pages.js          # dashboard, tablero, revisiones, clientes, editores, ajustes
  video.js          # ficha del video: entrega, revisión, checklist, comentarios, historial
  dialogs.js        # formularios
  store.js  ui.js  lib.js  styles.css
apps-script/
  Code.gs           # backend: se pega en la planilla
tests/
  test-backend.js   # prueba el Code.gs completo con una planilla simulada: node tests/test-backend.js
```

## Integraciones futuras

- **WhatsApp / Telegram:** cada notificación queda en la pestaña `Notificaciones`, con el WhatsApp o Telegram del destinatario si lo cargó en Ajustes. Un flujo de **n8n** con el disparador "Google Sheets → Row added" sobre esa pestaña puede mandar el mensaje por Evolution API o por Telegram y completar la columna «Enviada por WhatsApp/Telegram». No hace falta tocar la app.
- **Carpetas automáticas en Drive:** el cliente ya guarda su carpeta raíz y la ruta sugerida se arma sola. Un flujo de n8n o un Apps Script puede crear la carpeta al asignar el video y completar `drive_url`.
- **Reportes:** las fechas de cada hito (columnas «Empezó», «Primera entrega», «Aprobado» y «Entregado») quedan en la pestaña `Videos`, listas para un resumen semanal.

## Límites a tener en cuenta

Google Sheets alcanza de sobra para una agencia: miles de videos y decenas de usuarios. Cada acción tarda 1 o 2 segundos porque pasa por Google. Si algún día la agencia crece mucho, los datos se pueden migrar a una base de datos sin cambiar la forma de trabajar.
