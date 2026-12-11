// Avisos en tiempo real con Supabase: cuando alguien guarda algo, la función
// manda un aviso al canal «frame-ops» y las pantallas abiertas se actualizan al
// instante. El aviso no trae datos (solo «hubo cambios»): los datos se piden
// con la sesión de cada uno, así que nadie ve lo que no le corresponde.
let live = false;

export function isLive() {
  return live;
}

export async function startRealtime(onChange) {
  const c = window.FRAME_OPS_CONFIG || {};
  if (!c.supabaseUrl || !c.supabaseKey) return;
  try {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    const sb = createClient(c.supabaseUrl, c.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
    sb.channel("frame-ops")
      .on("broadcast", { event: "changed" }, () => onChange())
      .subscribe((status) => {
        const was = live;
        live = status === "SUBSCRIBED";
        // Al reconectar puede haberse perdido algún aviso: se pide lo último.
        if (live && !was) onChange();
      });
  } catch (e) {
    console.warn("Tiempo real no disponible; se sigue consultando cada pocos segundos.", e);
  }
}
