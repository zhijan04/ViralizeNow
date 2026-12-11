// Dónde está el servidor de Frame Ops.
//
// Con Supabase (recomendado): pegá la URL de la función y los datos del proyecto.
//   apiUrl:      https://TU-PROYECTO.supabase.co/functions/v1/frame-ops
//   supabaseUrl: https://TU-PROYECTO.supabase.co           (para el tiempo real)
//   supabaseKey: la clave «publishable» o «anon» (es pública: puede ir acá sin problema)
//
// Con la planilla (versión anterior): apiUrl es la URL del Apps Script (termina en /exec)
// y supabaseUrl / supabaseKey quedan vacíos.
window.FRAME_OPS_CONFIG = {
  apiUrl: "https://script.google.com/macros/s/AKfycbwCwc0gOd3tRa41fbCN4F-K1ud_F5a80Gg-dtY2kn8Ywio1_uvEU5b99d_NpRKo_SVI/exec",
  supabaseUrl: "",
  supabaseKey: "",
};
