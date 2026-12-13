# WellScope

App web para explorar los pozos de petróleo y gas de Argentina sobre un mapa
interactivo: filtros, ficha por pozo con pestañas (general, producción, geología,
agua y fractura, economía estimada) y un panel de **Análisis** con estadísticas,
proyecciones, comparaciones y glosario. Datos oficiales de la Secretaría de Energía.

**Sitio:** <https://hersimonelligit.github.io/wellscoper/> (GitHub Pages)

![Mapa y ficha de un pozo](screenshots/2026-12-13_192723/ficha-produccion.png)

## Requisitos

- Node.js 18 o superior
- Chrome o Edge instalado (solo para `npm run smoke`)

## Uso local

```bash
npm install          # dependencias (solo para procesar datos y tests)
npm run update       # descarga datos oficiales nuevos y los procesa
npm run serve        # http://localhost:8080
```

| Comando | Qué hace |
|---|---|
| `npm run update` | Consulta el catálogo de datos.energia.gob.ar, descarga a `data/descargas/<fecha>/` lo que cambió (reutiliza lo ya bajado) y corre el pipeline. `-- --solo-descargar` no procesa. |
| `npm run process` | Regenera `data/processed/` a partir de las últimas descargas (respaldando antes la versión anterior en `data/archivo/`). |
| `npm run serve` | Servidor estático con gzip. |
| `npm run smoke` | Verificación de punta a punta en Chrome/Edge sin ventana (ver abajo). |
| `npm run build:pages` | Arma el sitio publicable en `deploy/pages-<fecha>/`. |
| `npm run export` | Igual, más un zip para Netlify Drop. |

**Ningún script borra archivos**: descargas, respaldos, exports, capturas y perfiles
del navegador del smoke se escriben en carpetas nuevas con fecha
(`data/descargas/`, `data/archivo/`, `deploy/`, `screenshots/`, `.smoke-perfiles/`).
Limpiarlas queda a criterio de quien mantiene el proyecto.

### Verificación automática

Con el servidor corriendo:

```bash
npm run smoke
# o contra otra URL, p. ej. el sitio armado servido en una subcarpeta:
APP_URL=http://localhost:8081/wellscoper/ npm run smoke
```

Abre la app y verifica: fecha de los datos, carga del detalle por pozo, mapa y
capas, filtros, las 5 pestañas de la ficha (campos, gráficos, comparación con
promedios, declinación, etiqueta "Referencial por formación", fractura y "Sin datos
publicados", aviso de estimación y ausencia de la palabra "ganancia"), resaltado de
yacimiento y concesión, panel de Análisis completo, modo oscuro y vista móvil.
Guarda las capturas en `screenshots/<fecha>/` y termina con código ≠ 0 ante
cualquier error de consola o verificación fallida.

Para probar el sitio publicable tal como queda en GitHub Pages:

```bash
npm run build:pages
SITIO=deploy/pages-<fecha> BASE=/wellscoper/ PORT=8081 node server.js
```

(En Git Bash anteponer `MSYS_NO_PATHCONV=1`, que si no convierte `/wellscoper/` en
una ruta de Windows.)

## Fuentes de datos

Todas del portal oficial **datos.energia.gob.ar** (Secretaría de Energía), leídas por
la API de CKAN; cada descarga queda registrada en `manifest.json` (URL, fecha de
modificación del recurso, tamaño y SHA-256).

| Dataset | Uso |
|---|---|
| Producción de petróleo y gas por pozo (Cap. IV), un CSV por año | Series mensuales, atributos declarados, corte de datos |
| Shapefile de pozos | Ubicación y padrón de los ~86 mil pozos |
| Yacimientos (SHP) | Polígonos de yacimientos |
| Concesiones de explotación (SHP) | Polígono de la concesión del pozo (resaltado) |
| Datos de fractura de pozos (Adjunto IV) | Etapas, rama horizontal, arena, agua de fractura |
| Precios de gas natural | Precio de referencia (USD/MMBTU, `precio_ppp`, contrato TOTAL, por cuenca) |

**Datos que hoy no se pueden obtener:** el precio de referencia del **petróleo**
(precios de liquidación de regalías de crudo) está publicado en www.energia.gob.ar,
que no respondió desde este equipo. La pestaña Economía lo informa y solo estima el
ingreso del gas.

"Datos actualizados a" muestra el **último mes completo**: el último con al menos 90 %
de las declaraciones habituales. Los meses posteriores son reportes parciales y se
excluyen de gráficos, estadísticas y proyecciones.

## Salida (`data/processed/`)

Ningún archivo publicado supera 25 MB (el pipeline lo verifica).

| Archivo | Contenido |
|---|---|
| `pozos-mapa.json` | Lo mínimo para dibujar el mapa (~6,7 MB, columnas con diccionarios) |
| `pozos/bNNN.json` | Detalle por pozo, de a 1.000 pozos por archivo: padrón, atributos Cap. IV, fractura, serie completa de producción. Se descarga solo al abrir un pozo. |
| `yacimientos.geojson` / `concesiones.geojson` | Polígonos simplificados |
| `production-<año>.json` | Producción de un año por pozo (panel de Análisis) |
| `promedios-yacimiento.json` / `promedios-formacion.json` | Promedio mensual por pozo productivo de cada grupo |
| `precios.json` | Series de precio de referencia y fuente |
| `meta.json` | Fecha de corte, fuentes usadas y lista de archivos publicables |

## Ficha del pozo

- **General**: sigla, operadora, área, yacimiento, cuenca, provincia, tipo, estado, fecha de inicio.
- **Producción**: petróleo, gas o agua mes a mes; acumulada, pico y último mes;
  comparación con el promedio de su yacimiento y de su formación; declinación
  exponencial (Arps) estimada desde el pico.
- **Geología**: formación productiva, profundidades, tipo de recurso. La descripción
  litológica sale de una tabla de referencia en `app/js/formaciones.js` (fuentes
  citadas) y se muestra como **"Referencial por formación"**: no es un dato medido en el pozo.
- **Agua y fractura**: datos del Adjunto IV y agua producida e inyectada. Sin datos
  publicados se muestra "Sin datos publicados", nunca un cero.
- **Economía (estimada)**: producción × precio de referencia de cada mes, con el aviso
  "Estimación: no incluye costos, regalías ni impuestos" y la fuente del precio.

Al abrir un pozo se resaltan en el mapa su yacimiento y su concesión.

## Estética

Dirección "Carta técnica": inspirada en las cartas geológicas y catastrales.
Petróleo en verde y gas en rojo (convención de los mapas petroleros), yacimientos en
oliva, concesión con contorno magenta. Tipografía Encode Sans / Encode Sans Condensed
(Impallari Type, licencia OFL, alojada en `app/vendor/fonts/`). Modo oscuro con
el botón de la barra; animaciones de 150–400 ms que se desactivan con
`prefers-reduced-motion`.

## Estructura

```
.github/workflows/pages.yml   publicación en GitHub Pages
data/descargas/<fecha>/       descargas crudas + manifest (no versionado)
data/archivo/                 respaldos de data/processed y de la app (no versionado)
data/processed/               datos listos para la app
scripts/
  update_data.mjs             descarga desde el catálogo oficial
  process_data.mjs            pipeline de datos
  build_pages.mjs             arma el sitio estático
  export_netlify.mjs          sitio + zip para Netlify
  smoke.mjs                   verificación de punta a punta
  lib/                        fuentes, CSV, fractura, precios, armado del sitio, utilidades seguras
app/
  index.html  styles.css
  js/
    main.js        orquestación
    map.js         mapa base, capas, resaltado y tema del mapa
    ui.js          buscador, filtros, leyenda
    ficha.js       ficha con pestañas
    formaciones.js tabla referencial de formaciones
    panel.js       panel de Análisis
    analisis.js    alcances, estadísticas y áreas
    graficos.js    gráficos SVG
    forecast.js    proyecciones (Arps exponencial, lineal)
    colors.js      colores de tipos de pozo y series
    tema.js        modo claro/oscuro y movimiento reducido
    data.js        carga perezosa y cacheada de datos
  vendor/          MapLibre GL v6 y fuentes (locales, sin CDN)
server.js          servidor estático (modo desarrollo y modo "sitio armado")
```

## Publicación

**GitHub Pages (principal).** Cada push a `main` dispara `.github/workflows/pages.yml`,
que arma el sitio con `node scripts/build_pages.mjs _site` y lo publica. El workflow
no descarga ni procesa datos: publica lo que esté versionado en `data/processed/`.
Para actualizar los datos del sitio: `npm run update`, revisar, commitear
`data/processed/` y hacer push.

Configuración única en GitHub: *Settings → Pages → Build and deployment → Source:
GitHub Actions*.

La app usa **rutas relativas** (`index.html` y `app/js/data.js`), así que funciona
igual en la raíz de un dominio (`localhost:8080`, `*.netlify.app`) que en una
subcarpeta (`usuario.github.io/wellscoper/`).

**Netlify (alternativa).** `npm run export` y arrastrar la carpeta o el zip a
<https://app.netlify.com/drop>. El zip lo crea `tar` y no `Compress-Archive`: PowerShell
5.1 escribe las rutas con barra invertida y Netlify las sirve como 404.

## Cómo crece

- **Más años**: `npm run update -- --anios=2019,2020,…` descarga los CSV de producción
  de esos años; la app detecta los años disponibles desde `meta.json`.
- **Nuevas fuentes**: se agregan como entradas del catálogo en `scripts/lib/fuentes.mjs`
  y un lector en `scripts/lib/`.
- Sin IA/ML: todo es reglas y agregaciones simples; las proyecciones son modelos
  explicables y siempre se marcan como estimación.
