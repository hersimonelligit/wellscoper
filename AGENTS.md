# WellScope

## Qué es

WellScope es una aplicación web para explorar información de pozos de petróleo y gas de Argentina.

La idea principal es combinar un **mapa interactivo** con una ficha detallada para cada pozo, funcionando como una especie de "Wikipedia geográfica de pozos".

## Funcionalidad principal

* Mostrar un mapa grande e interactivo de Argentina.
* Mostrar la distribución geográfica de los pozos.
* Permitir visualizar y filtrar pozos según sus características.
* Mostrar información de yacimientos, áreas y otras capas geográficas cuando estén disponibles.
* Al seleccionar un pozo, mostrar una ficha con su información.
* Mostrar el historial de producción del pozo mediante gráficos.
* Permitir explorar los datos de forma sencilla e intuitiva.

La aplicación debe diseñarse para que pueda incorporar más datos históricos y nuevas fuentes en el futuro, sin asumir desde el principio un período temporal fijo.

## Estilo

La interfaz debe tener una estética **moderna, técnica y limpia**, orientada a exploración de datos geográficos.

El **mapa debe ser el elemento principal de la aplicación**, ocupando gran parte de la pantalla.

Se busca una experiencia similar a una herramienta GIS moderna, pero mucho más sencilla de utilizar.

Prioridades visuales:

* Mapa grande y protagonista.
* Buena visualización de la distribución de los pozos.
* Capas geográficas claramente diferenciadas.
* Interfaz limpia y sin elementos innecesarios.
* Información clara al seleccionar un pozo.
* Gráficos simples y legibles.
* Diseño responsive.

Evitar una estética de dashboard genérico con demasiadas tarjetas, métricas o gráficos.

## Desarrollo

* Mantener el proyecto simple y escalable.
* Priorizar la funcionalidad antes que características innecesarias.
* No implementar IA/ML hasta que sea necesario.
* No introducir dependencias o arquitectura compleja sin justificación.
* Antes de modificar código existente, revisar cómo está estructurado el proyecto.
* Evitar reescrituras grandes cuando una modificación puntual sea suficiente.
* Mantener separadas la interfaz, la lógica y el procesamiento de datos.
* Utilizar fuentes de datos oficiales siempre que sea posible.

## Principio general

Construir primero una **beta funcional, simple y sólida**.

Las decisiones de arquitectura deben permitir que WellScope crezca posteriormente sin obligarnos a rehacer la aplicación.
