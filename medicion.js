// Medición para Google Tag Manager (GTM-MZ68FHRZ) con el formato de ecommerce de GA4 (15/12/2026).
// - Si la página no tiene GTM, lo carga (antes estaba solo en la home, gracias y las guías).
// - Traduce a dataLayer los eventos que la web ya manda con gtag: view_item, add_to_cart, purchase.
// - whatsapp_click en cualquier botón o link de WhatsApp (también los que se abren con window.open),
//   con el producto si el click fue en una ficha.
// - window.sanouDL(evento, ecommerce, extra) para los eventos que no pasan por gtag (purchase por
//   transferencia, generate_lead del presupuesto, view_item de las páginas /producto/).
// No toca el diseño ni el carrito: solo escucha y empuja al dataLayer.
(function () {
    if (window.sanouDL || /\/panel/.test(location.pathname)) return;
    var GTM_ID = 'GTM-MZ68FHRZ';
    var w = window;
    w.dataLayer = w.dataLayer || [];

    // 1) GTM en todas las páginas públicas
    // (gtag.js también crea window.google_tag_manager: se busca el ID del contenedor, no el objeto)
    if (!document.querySelector('script[src*="gtm.js?id=' + GTM_ID + '"]') && !(w.google_tag_manager && w.google_tag_manager[GTM_ID])) {
        w.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
        var s = document.createElement('script'); s.async = true;
        s.src = 'https://www.googletagmanager.com/gtm.js?id=' + GTM_ID;
        var f = document.getElementsByTagName('script')[0]; f.parentNode.insertBefore(s, f);
    }

    function catNombre(c) {
        try { if (typeof CAT_NAMES !== 'undefined' && CAT_NAMES[c]) return CAT_NAMES[c]; } catch (e) {}
        return c || '';
    }
    function item(i) {
        i = i || {};
        var o = {
            item_id: String(i.item_id != null ? i.item_id : (i.id != null ? i.id : '')),
            item_name: i.item_name || i.name || '',
            price: Math.round(Number(i.price) || 0),
            quantity: Number(i.quantity || i.qty) || 1
        };
        var cat = catNombre(i.item_category || i.category);
        if (cat) o.item_category = cat;
        o.item_brand = 'San Ou';
        return o;
    }
    function valor(items) { return items.reduce(function (s, i) { return s + i.price * i.quantity; }, 0); }

    // Purchase una sola vez por pedido (recargar pago.html o la confirmación no lo duplica)
    function yaMedida(tid) {
        if (!tid) return false;
        try {
            var k = 'sanou_dl_compras', l = JSON.parse(localStorage.getItem(k) || '[]');
            if (l.indexOf(tid) >= 0) return true;
            l.push(tid); localStorage.setItem(k, JSON.stringify(l.slice(-30)));
        } catch (e) {}
        return false;
    }

    var ultimoItem = null;   // último producto visto (para whatsapp_click dentro de la ficha)

    function push(evento, ecommerce, extra) {
        if (ecommerce && evento === 'purchase' && yaMedida(ecommerce.transaction_id)) return;
        if (ecommerce) w.dataLayer.push({ ecommerce: null });   // limpia el ecommerce anterior (recomendación de GA4)
        var o = { event: evento };
        if (ecommerce) o.ecommerce = ecommerce;
        if (extra) for (var k in extra) o[k] = extra[k];
        w.dataLayer.push(o);
        if (evento === 'view_item' && ecommerce && ecommerce.items) ultimoItem = ecommerce.items[0];
    }
    w.sanouDL = push;

    // Arma el ecommerce desde los parámetros de gtag
    function desdeGtag(evento, p) {
        p = p || {};
        var items = (Array.isArray(p.items) ? p.items : []).map(item);
        var e = { currency: p.currency || 'ARS', value: Math.round(Number(p.value) || valor(items)) };
        if (items.length) e.items = items;
        if (p.transaction_id) e.transaction_id = String(p.transaction_id);
        return e;
    }

    // 2) Copia los eventos de gtag al dataLayer de GTM
    var MAPA = { view_item: 1, add_to_cart: 1, purchase: 1 };
    // Si la ficha se abre antes de que lleguen los precios de la planilla, view_item espera el precio (hasta 6 s).
    function precioActual(id) {
        try { if (typeof products !== 'undefined') { var p = products.find(function (x) { return String(x.id) === String(id); }); return p ? Number(p.price) || 0 : 0; } } catch (e) {}
        return 0;
    }
    function medirDesdeGtag(evento, params) {
        var e = desdeGtag(evento, params);
        if (evento !== 'view_item' || !e.items || e.items[0].price > 0) return push(evento, e);
        var it = e.items[0], n = 0;
        ultimoItem = it;
        (function esperar() {
            var pr = precioActual(it.item_id);
            if (pr > 0 || ++n > 30) { if (pr > 0) { it.price = Math.round(pr); e.value = it.price; } push(evento, e); }
            else setTimeout(esperar, 200);
        })();
    }
    function envolverGtag() {
        var orig = w.gtag;
        if (typeof orig !== 'function' || orig._sanouDL) return;
        var nuevo = function () {
            try { if (arguments[0] === 'event' && MAPA[arguments[1]]) medirDesdeGtag(arguments[1], arguments[2]); } catch (e) {}
            return orig.apply(this, arguments);
        };
        nuevo._sanouDL = true;
        w.gtag = nuevo;
    }
    envolverGtag();

    // 3) WhatsApp: clicks en links/botones y aperturas por window.open
    var ultimoWa = 0;
    function enFicha(el) {
        if (el && el.closest && el.closest('.modal-product, #productModal, .product-modal')) return ultimoItem;
        if (/\/producto\//.test(location.pathname)) return ultimoItem || itemDePagina();
        return null;
    }
    function medirWa(el, url) {
        var ahora = Date.now();
        if (ahora - ultimoWa < 800) return;   // el click y el window.open del mismo botón cuentan una vez
        ultimoWa = ahora;
        var it = enFicha(el);
        var ubic = el && el.closest ? (el.closest('header') ? 'header' : el.closest('footer') ? 'footer'
            : el.closest('.wa-float') ? 'flotante' : it ? 'ficha' : 'pagina') : 'pagina';
        // Sin el texto del mensaje: el link de la confirmación lleva nombre y dirección del cliente (no van a GTM).
        var base = ''; try { var x = new URL(String(url || ''), location.href); base = x.origin + x.pathname; } catch (e) {}
        var extra = { whatsapp_ubicacion: ubic, link_url: base };
        if (it) { extra.item_id = it.item_id; extra.item_name = it.item_name; }
        push('whatsapp_click', it ? { currency: 'ARS', value: it.price, items: [it] } : null, extra);
    }
    var RE_WA = /(wa\.me\/|api\.whatsapp\.com|web\.whatsapp\.com|whatsapp:\/\/|whatsapp\.com\/channel)/i;
    var ultimoClickEl = null;
    document.addEventListener('click', function (ev) {
        var el = ev.target && ev.target.closest ? ev.target.closest('a, button') : null;
        ultimoClickEl = el;
        if (el && el.tagName === 'A' && RE_WA.test(el.getAttribute('href') || '')) medirWa(el, el.href);
    }, true);
    var abrir = w.open;
    w.open = function (url) {
        try { if (RE_WA.test(String(url || ''))) medirWa(ultimoClickEl, url); } catch (e) {}
        return abrir.apply(this, arguments);
    };

    // 4) Páginas /producto/: view_item con los datos de la ficha (el precio lo actualiza precio-seo.js)
    function itemDePagina() {
        try {
            var ld = document.getElementById('ld-product'); if (!ld) return null;
            var j = JSON.parse(ld.textContent);
            var m = location.pathname.match(/-(\d+)(\.html)?$/);
            return item({ item_id: m ? m[1] : (j.sku || ''), item_name: j.name, item_category: j.category,
                price: j.offers && j.offers.price });
        } catch (e) { return null; }
    }
    if (/\/producto\//.test(location.pathname)) {
        var listo = function () {
            setTimeout(function () {
                var it = itemDePagina();
                if (it) push('view_item', { currency: 'ARS', value: it.price, items: [it] });
            }, 1800);   // da tiempo a que precio-seo.js ponga el precio del día
        };
        if (document.readyState === 'complete') listo(); else w.addEventListener('load', listo);
    }
})();
