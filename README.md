# WellScope

App web para explorar la distribución de pozos de petróleo y gas de Argentina sobre un mapa
interactivo, con filtros, ficha por pozo, producción mensual y un panel de **Análisis**
estadístico con proyecciones estimadas, comparaciones y glosario.

![Captura del mapa](screenshots/mapa.png)

## Requisitos

- Node.js 18 o superior
- Chrome o Edge instalado (solo para el chequeo automático `npm run smoke`)

## Puesta en marcha

```bash
npm install          # dependencias (solo para procesar datos y tests)
npm run process      # data/raw -> data/processed  (~15 s)
npm run serve        # servidor estático en http://localhost:8080
```

Abrir **http://localhost:8080** en el navegador.

`npm run process` se puede repetir tantas veces como haga falta: extrae los zips a
`data/raw/` (nunca modifica los originales) y regenera `data/processed/`.

### Verificación automática

Con el servidor corriendo, en otra terminal:

```bash
npm run smoke
```

Abre la app en Chrome headless y verifica: capas dibujadas, panel de filtros
(despliegue y cierre), filtro por provincia, ficha con producción, cambio de año
(serie histórica), leyenda plegable, zoom a una zona productiva y vista móvil;
además el **panel de Análisis** completo (4 secciones, área desde geometría,
proyección con banda e "Último mes completo", R² del ajuste, períodos de
producción, proyección por provincia, glosario con filtro, comparaciones en ambos
modos, contexto de pozo individual, cierre/Escape) y la vista móvil del panel.
Guarda diez capturas en `screenshots/` e imprime un JSON con el resultado;
termina con código distinto de cero si hay errores de consola o fallos.

## Datos de entrada (raíz del proyecto)

| Archivo | Contenido |
|---|---|
| `shapefile-de-pozos.zip` | 85.797 pozos (point shapefile, WGS84) |
| `produccin-hidrocarburos-yacimientos.zip` | 879 yacimientos (multipolygon) |
| `produccin-de-pozos-de-gas-y-petrleo-AAAA.csv` | producción mensual de **cada año disponible** (2020-2026) |

Fuentes oficiales (Secretaría de Energía). Los archivos crudos son de solo lectura.

## Salida (`data/processed/`)

| Archivo | Contenido |
|---|---|
| `wells.geojson` | 85.797 puntos con atributos (35 MB → 2,4 MB comprimido) |
| `yacimientos.geojson` | 879 polígonos simplificados (Douglas-Peucker) |
| `production-<anio>.json` | producción de un año, indexada por `idpozo` (~6 MB c/u) |
| `meta.json` | años disponibles, corte de datos (último mes completo), provincias, cuencas, tipos, empresas y conteos |

## Estructura

```
data/raw/            originales extraídos (solo lectura)
data/processed/      datos listos para la app
scripts/
  process_data.mjs   pipeline de datos
  smoke.mjs          verificación end-to-end en Chrome
app/
  index.html         plantilla
  styles.css         estilos
  js/
    main.js          orquestación de la app
    map.js           basemap, capas geográficas y selección de pozos
    ui.js            buscador, panel de filtros, leyenda y conteo
    ficha.js         ficha del pozo + producción histórica (SVG)
    data.js          carga de datos (perezosa y cacheada)
    colors.js        paleta por tipo de pozo
    panel.js         panel de Análisis (contextos, producción, proyección, comparaciones)
    analisis.js      alcances, estadísticas, áreas desde geometría y series comparadas
    graficos.js      gráficos SVG reutilizables (líneas, barras, mensual, proyección)
    forecast.js      modelos de proyección explicables (declinación exponencial, lineal)
    glosario.js      mini-glosario de términos Oil & Gas
  vendor/            MapLibre GL v6 (local, sin CDN)
server.js            servidor estático con gzip (sin dependencias)
```

## Panel de Análisis

Botón **Análisis** de la barra superior (o clic en un polígono de yacimiento). Panel
derecho con tres pestañas, siempre con el mapa visible a la izquierda:

- **Análisis** — contexto según lo que esté seleccionado: pozo individual, yacimiento
  o los filtros actuales. Secciones `Información` (datos del alcance + **área asociada
  desde las geometrías**: superficie geodésica de los polígonos de yacimiento con
  pozos del alcance, con desglose por provincia; para empresas, polígonos donde es
  operadora/informante), `Estadísticas` (conteos, productores, totales, evolución por
  año, perfil por mes, distribuciones y principales productores), `Producción`
  (selector de período Mensual/Anual/Histórico y de variable) y `Proyección`
  (alcance configurable, variable, horizonte y modelo; línea proyectada con intervalo
  de incertidumbre, siempre etiquetada **Estimación** e informando el último mes
  completo usado como base).
- **Comparar** — hasta 6 entidades (empresas, provincias, cuencas, yacimientos o
  pozos) o modo *variables* (petróleo vs gas, inyecciones), con gráfico, leyenda
  interactiva y tabla por año.
- **Glosario** — ~18 términos Oil & Gas en lenguaje llano, con buscador.

Los meses posteriores al **corte de datos** (`meta.corteMensual`) se excluyen de
gráficos, estadísticas y ajustes: son reportes parciales del extracto y, de
incluirse, distorsionan cualquier proyección.

## Decisiones

- **MapLibre GL** con `worker/bundle` local: sin CDN ni API key.
- **Basemap vectorial Positron** (OpenFreeMap, sin API key): se descarga al inicio y se
  atenúa (límites más finos y grises, etiquetas suaves). Si no responde, la app cae en un
  respaldo raster de OpenStreetMap. La paleta, el estilo de las capas y la atribución se
  controlan en `app/js/map.js`.
- **Clustering** de pozos (`clusterRadius` 46 px) para que el país se vea limpio; al hacer
  zoom los puntos aparecen coloreados por tipo de pozo, con halo blanco y resalte ámbar.
- **Producción por año**: la ficha trae un selector de año; cada `production-<anio>.json`
  se descarga solo cuando se consulta (cacheado en memoria).
- **Corte de datos**: el pipeline cuenta las filas por mes y define el último mes
  completo (`meta.corteMensual`, ≥90 % de las filas máximas de los últimos 24 meses).
  La cola de reportes parciales (p. ej. sep-2026 con 16 reportes de 42 mil pozos) se
  excluye de gráficos, estadísticas, comparaciones y ajustes, y se etiqueta a la vista.
- **Proyección simple y explicable**: regresión sobre la tasa mensual (declinación
  Arps por defecto, modelo lineal alternativo), banda ~95 %, mínimo 12 meses con datos;
  siempre marcada como *Estimación*. Preparada para sustituir por ML sin tocar la UI.
- **Área desde geometría**: las superficies salen de los polígonos reales (geodésica
  Chamberlain-Duquette) — nunca del conteo de pozos — y devuelven *null* si no hay
  geometría.
- **Sin dependencias de runtime**: la app usa solo módulos ES y el servidor es Node puro.
- Sin IA/ML: todo el procesamiento es reglas y agregaciones simples.

## Cómo agregar más datos históricos

`process_data.mjs` detecta en la raíz **todos** los archivos
`produccin-de-pozos-de-gas-y-petrleo-AAAA.csv` y genera un `production-AAAA.json` por año,
agrupando por `idpozo`/`mes` sin asumir un período fijo (`meta.productionYears` lista los
años disponibles y la app los ofrece en el selector de la ficha).

Para sumar un año nuevo: dejar el CSV en la raíz con el mismo esquema y ejecutar
`npm run process`.
