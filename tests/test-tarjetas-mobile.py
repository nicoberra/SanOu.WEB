# Prueba en Safari de iPhone (WebKit): en ninguna tarjeta de producto la foto (ni el recorte que
# sobresale) puede tapar el nombre, la medida, los precios o los botones de ninguna tarjeta.
# Uso: python tests/test-tarjetas-mobile.py [url]   (por defecto http://localhost:8765/)
import sys, json
from playwright.sync_api import sync_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/'
DEV = sys.argv[2] if len(sys.argv) > 2 else 'iPhone 13'
JS = r"""() => {
  const sel = '.product-card .product-info *, .feat-card .feat-card-name, .feat-card .feat-card-name *';
  const fallas = [];
  const vis = e => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight; };
  document.querySelectorAll(sel).forEach(e => {
    if (!vis(e) || e.children.length > 3) return;
    const r = e.getBoundingClientRect();
    for (const [fx, fy] of [[.15,.5],[.5,.5],[.85,.5],[.5,.2],[.5,.8]]) {
      const x = r.left + r.width*fx, y = r.top + r.height*fy;
      if (x < 1 || x > innerWidth-1 || y < 1 || y > innerHeight-1) continue;
      const top = document.elementFromPoint(x, y);
      if (top && top.tagName === 'IMG' && top.closest('.product-media, .feat-card-media')) {
        const c = e.closest('.product-card, .feat-card'), ci = top.closest('.product-card, .feat-card');
        fallas.push({ texto: (e.textContent||'').trim().slice(0,30), tarjeta: (c && (c.querySelector('.product-name,.feat-card-name')||{}).textContent||'').trim().slice(0,45),
                      foto_de: (ci && (ci.querySelector('.product-name,.feat-card-name')||{}).textContent||'').trim().slice(0,45) });
        break;
      }
    }
  });
  return fallas;
}"""
with sync_playwright() as p:
    b = p.webkit.launch()
    ctx = b.new_context(**p.devices[DEV])
    pg = ctx.new_page(); pg.goto(URL, wait_until='networkidle'); pg.wait_for_timeout(4000)
    pg.evaluate("typeof mostrarTodosProductos==='function' && mostrarTodosProductos()"); pg.wait_for_timeout(4000)
    # Las fotos tienen pointer-events:none y elementFromPoint las saltearía: solo para medir, se las hace 'tocables'.
    pg.add_style_tag(content='.product-media img, .feat-card-media img { pointer-events: auto !important; }')
    total = {}
    H = pg.evaluate('document.documentElement.scrollHeight')
    y = 0
    while y < H:
        pg.evaluate(f'window.scrollTo(0,{y})'); pg.wait_for_timeout(350)
        for f in pg.evaluate(JS): total[(f['tarjeta'], f['texto'])] = f
        y += 500; H = pg.evaluate('document.documentElement.scrollHeight')
    n = pg.evaluate("document.querySelectorAll('.product-card').length"); np = pg.evaluate("document.querySelectorAll('.tiene-pop').length")
    print(f'[{DEV}] tarjetas: {n}, con recorte que sobresale: {np}, textos tapados: {len(total)}')
    for f in list(total.values())[:25]: print(' -', f['tarjeta'], '|', f['texto'], '| foto de:', f['foto_de'])
    b.close()
    sys.exit(1 if total else 0)
