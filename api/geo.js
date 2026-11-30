// Ubicación aproximada del visitante (país / provincia / ciudad) para las estadísticas del CRM.
// La da Vercel con sus propias cabeceras (x-vercel-ip-*): no se llama a ningún servicio de terceros
// (antes se usaban ipwho.is / geojs y antivirus como McAfee WebAdvisor los marcaban como riesgosos).
// No guarda nada ni devuelve la IP.
const PROV_AR = {
  A: 'Salta', B: 'Buenos Aires', C: 'Ciudad Autónoma de Buenos Aires', D: 'San Luis', E: 'Entre Ríos',
  F: 'La Rioja', G: 'Santiago del Estero', H: 'Chaco', J: 'San Juan', K: 'Catamarca', L: 'La Pampa',
  M: 'Mendoza', N: 'Misiones', P: 'Formosa', Q: 'Neuquén', R: 'Río Negro', S: 'Santa Fe', T: 'Tucumán',
  U: 'Chubut', V: 'Tierra del Fuego', W: 'Corrientes', X: 'Córdoba', Y: 'Jujuy', Z: 'Santa Cruz'
};
function dec(v) { try { return decodeURIComponent(String(v || '')); } catch (e) { return String(v || ''); } }
module.exports = (req, res) => {
  const h = req.headers || {};
  const cc = dec(h['x-vercel-ip-country']).toUpperCase();
  const reg = dec(h['x-vercel-ip-country-region']).toUpperCase();
  let pais = cc;
  try { if (cc) pais = new Intl.DisplayNames(['es'], { type: 'region' }).of(cc) || cc; } catch (e) {}
  const region = cc === 'AR' ? (PROV_AR[reg] || reg) : reg;
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ pais: pais, region: region, ciudad: dec(h['x-vercel-ip-city']) }));
};
