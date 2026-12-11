# Pasar Frame Ops a Supabase

La página sigue en GitHub Pages, igual que hoy. Lo único que cambia es el servidor:
en vez de Apps Script + Google Sheet, una base de datos Postgres en Supabase (plan gratis).

**Qué se gana:** cada acción tarda décimas de segundo en vez de 1 a 3 segundos, los cambios
de los demás aparecen al instante (tiempo real) y no se pone más lenta con los meses.

**Qué no cambia:** la interfaz, los usuarios, **las contraseñas** y las sesiones abiertas.
Las reglas (permisos, estados, backup obligatorio) son exactamente las mismas: la función de
Supabase corre el mismo `Code.gs`.

Tiempo total: unos 30 minutos. El paso 4 conviene hacerlo cuando nadie esté trabajando.

---

## 1. Crear el proyecto

1. Entrá a <https://supabase.com> y creá una cuenta (podés entrar con GitHub).
2. **New project**:
   - Name: `frame-ops`
   - Database password: generá una y guardala en tu gestor de contraseñas (no se usa en la app).
   - Region: **South America (São Paulo)** — es la más cercana.
   - Plan: Free.
3. Esperá 1 o 2 minutos a que termine de crearse.

## 2. Crear las tablas

1. Menú izquierdo → **SQL Editor** → **New query**.
2. Abrí [`supabase/schema.sql`](supabase/schema.sql), copiá todo y pegalo.
3. **Run**. Tiene que decir *Success. No rows returned*.

Las tablas quedan cerradas al público: nadie puede leerlas desde el navegador, solo la función.

## 3. Crear la función

1. Menú izquierdo → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Nombre: `frame-ops` (exactamente así).
3. Borrá el código de ejemplo y pegá todo el contenido de
   [`supabase/functions/frame-ops/index.ts`](supabase/functions/frame-ops/index.ts)
   (botón **Raw** en GitHub → seleccionar todo → copiar).
4. **Deploy function**.
5. En la función → **Details** (o *Settings*) → desactivá **Enforce JWT Verification**
   (*Verify JWT*) → **Save**. La app tiene su propio login: sin este paso, Supabase rechaza los pedidos.
6. Copiá la URL de la función. Es así: `https://XXXXXXXX.supabase.co/functions/v1/frame-ops`
7. Probala: abrila en el navegador. Tiene que mostrar `{"ok":true,"app":"Frame Ops",...}`.

## 4. Copiar los datos de la planilla

Avisale al equipo que no use la app durante 10 minutos.

1. Abrí tu Apps Script (el de la planilla).
2. **+** al lado de *Archivos* → **Secuencia de comandos** → nombre: `Supabase`.
3. Pegá todo el contenido de [`apps-script/Supabase.gs`](apps-script/Supabase.gs).
4. En la línea `SUPABASE_FUNCTION_URL`, reemplazá la URL de ejemplo por la de tu función. Guardá.
5. Arriba, elegí la función **migrarASupabase** → **Ejecutar**.
   La primera vez pide permiso para «conectarse a un servicio externo»: aceptalo.
6. En el registro de ejecución tiene que aparecer un ✔ por cada pestaña y al final
   **«Listo: se copió todo»**.

La planilla no se toca. La importación solo funciona una vez (con la base vacía): no se puede duplicar.

## 5. Conectar la página

1. En Supabase: **Project Settings → API Keys**. Copiá:
   - la **Project URL** (`https://XXXXXXXX.supabase.co`),
   - la clave **publishable** (`sb_publishable_…`) o, si no aparece, la **anon** (pestaña *Legacy*).
   Estas dos son públicas: pueden ir en el repositorio. **Nunca** copies la *secret* / *service_role*.
2. En GitHub, editá `config.js`:

   ```js
   window.FRAME_OPS_CONFIG = {
     apiUrl: "https://XXXXXXXX.supabase.co/functions/v1/frame-ops",
     supabaseUrl: "https://XXXXXXXX.supabase.co",
     supabaseKey: "sb_publishable_...",
   };
   ```

3. **Commit changes**. Esperá 1 o 2 minutos y recargá con **Ctrl + Shift + R**.
4. Todos entran con la misma contraseña de siempre (las sesiones abiertas siguen andando).

## 6. Copia de seguridad todas las noches (recomendado)

El plan gratis de Supabase no hace copias automáticas. Esto copia todo a tu planilla cada noche,
así siempre tenés los datos en Google y podés volver atrás si hiciera falta.

1. En Apps Script, ejecutá **generarClave** y copiá la clave del registro.
2. En Supabase: **Edge Functions → Secrets** (o *Manage secrets*) → **Add new secret**:
   nombre `BACKUP_KEY`, valor la clave. Guardá.
3. En `Supabase.gs`, pegá la misma clave en `SUPABASE_BACKUP_KEY`. Guardá.
4. Ejecutá **copiarDesdeSupabase** una vez para probar (el registro muestra cuántas filas copió).
5. Ejecutá **activarCopiaDiaria**. Listo: corre todas las noches a las 3.

La clave queda solo en tu Apps Script (privado) y en Supabase: no va al repositorio.

## 7. Que no se pause

Supabase pausa los proyectos gratis después de 7 días sin uso. El repositorio ya trae una tarea
de GitHub (`.github/workflows/supabase-keepalive.yml`) que le hace una consulta cada 3 días en
cuanto `config.js` apunta a Supabase. Podés verla en la pestaña **Actions** del repo.
Si GitHub la desactiva por inactividad del repo (pasa a los 60 días sin commits), se reactiva ahí mismo.

---

## Volver a la planilla

1. Ejecutá **copiarDesdeSupabase** para traer lo último a la planilla.
2. En `config.js`, volvé a poner la URL de Apps Script en `apiUrl` y dejá vacíos `supabaseUrl` y `supabaseKey`.

## Actualizar la función

Cuando cambie `Code.gs`, se regenera `index.ts` (`node tools/build-supabase.js`) y se vuelve a pegar
en **Edge Functions → frame-ops → Code → Deploy**. Las tablas no se tocan.

## Pruebas

```bash
node tests/test-backend.js                                  # versión planilla
NODE_PATH=... BACKEND=supabase node tests/test-backend.js   # misma batería contra Postgres
NODE_PATH=... node tests/test-migration.js                  # migración, copia, simultáneos
```
