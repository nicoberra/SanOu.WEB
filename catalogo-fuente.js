// Fuente del catálogo (precios, stock, destacados) para la tienda, el catálogo imprimible y las fichas SEO.
// 1) Lo pide al backend (Apps Script, acción pública "catalogo"): devuelve SOLO las columnas públicas
//    (sin "Costo USD") en el mismo formato CSV que usaba la web, así ningún parser cambia.
// 2) Si el backend no responde (o todavía no tiene la acción), cae al CSV publicado de la planilla.
//    Cuando la planilla quede privada, este respaldo dará error y no se usa.
// PRECIOS (desde 2026-10-15): la planilla tiene el precio CON TRANSFERENCIA. El precio normal de la web
// (tarjeta / Mercado Pago) es 10% más, redondeado a la centena. Mismo cálculo en el backend (apps-script-crm.gs).
window.SANOU_RECARGO_WEB = 0.10;
window.sanouPrecioLista = function (transferencia) {
    var t = Number(transferencia) || 0;
    return t > 0 ? Math.round(t * (1 + window.SANOU_RECARGO_WEB) / 100) * 100 : 0;
};
// Sin precio en la planilla pero con precio de Mercado Libre: el de ML es el precio normal y el de
// transferencia es 10% menos (la misma regla al revés: ML / 1,10, a la centena). Pedido de Nicolás 18/11/2026.
window.sanouTransferDeLista = function (lista) {
    var l = Number(lista) || 0;
    return l > 0 ? Math.round(l / (1 + window.SANOU_RECARGO_WEB) / 100) * 100 : 0;
};
(function () {
    var EXEC = 'https://script.google.com/macros/s/AKfycbxMW0TTu37oiDySEaGgF--ZLXoz3JNEWhoHvzGViQ4vVQMJGX5AeIi-9C4IcY1Uc1P2/exec';
    var CSV_RESPALDO = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTtIfGdbPDoIrVhs0zQPEB_wu_rMGz5280eSTygqqTKpjqaFpcZLWN0fSet_4wKgzcZNNEuk2PfK-i0/pub?output=csv';

    function desdeBackend(ms) {
        return new Promise(function (resolve, reject) {
            var cb = 'catcb_' + Date.now() + Math.floor(Math.random() * 1e5);
            var s = document.createElement('script');
            var to = setTimeout(function () { limpiar(); reject(new Error('timeout')); }, ms);
            function limpiar() { clearTimeout(to); try { delete window[cb]; } catch (e) { window[cb] = undefined; } if (s.parentNode) s.parentNode.removeChild(s); }
            window[cb] = function (d) {
                limpiar();
                if (d && d.ok && typeof d.csv === 'string' && d.csv.indexOf('\n') > 0) resolve(d.csv);
                else reject(new Error((d && d.error) || 'sin catálogo'));
            };
            // Si un bloqueador (Brave, Edge/Firefox estricto, uBlock) corta el <script> de Google, se reintenta con fetch (14/12/2026).
            s.onerror = function () {
                limpiar();
                fetch(EXEC + '?action=catalogo&tab=Clientes&_=' + Math.floor(Date.now() / 60000), { cache: 'no-store' })
                    .then(function (r) { return r.json(); })
                    .then(function (d) { if (d && d.ok && typeof d.csv === 'string' && d.csv.indexOf('\n') > 0) resolve(d.csv); else reject(new Error('sin catálogo')); })
                    .catch(function () { reject(new Error('red')); });
            };
            s.src = EXEC + '?action=catalogo&tab=Clientes&callback=' + cb + '&_=' + Math.floor(Date.now() / 60000);
            (document.body || document.head).appendChild(s);
        });
    }
    function desdeCsv(ms) {
        var ctrl = new AbortController();
        var t = setTimeout(function () { ctrl.abort(); }, ms);
        return fetch(CSV_RESPALDO, { signal: ctrl.signal }).then(function (r) {
            clearTimeout(t);
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.text();
        });
    }
    var enCurso = null;   // una sola descarga por página aunque la pidan varios scripts
    window.sanouCatalogoCsv = function () {
        if (!enCurso) enCurso = desdeBackend(6000).catch(function () { return desdeCsv(7000); })
            .catch(function (e) { enCurso = null; throw e; });
        return enCurso;
    };
})();
