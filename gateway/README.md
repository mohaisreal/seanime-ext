# Gateway compartido para Seanime

Prototipo para un VPS: un navegador Chromium compartido obtiene las respuestas y conserva las cookies en memoria. Los perfiles de `profiles.mjs` fijan dominios, rutas y parámetros permitidos; no se aceptan URLs arbitrarias. `mangadex` ofrece las rutas de la API necesarias para el proveedor de manga; `animejara` expone un ejemplo de transporte HTML para un proveedor de streaming. Esta versión no modifica el proveedor AnimeJara ni resuelve reproductores o retransmite vídeo. Los dos perfiles usan la misma cola y transporte.

MangaDex usa POWBlock, que puede necesitar JavaScript y WebAssembly. Se usa Playwright directamente para esperar la navegación posterior al desafío; **no se usa FlareSolverr**: no hay garantía de que FlareSolverr espere o resuelva POWBlock. El navegador usa un `User-Agent` de Chrome y oculta el indicador `navigator.webdriver`, ya que el desafío observado entra en un bucle cuando identifica Chromium automatizado. Cloudflare, captchas interactivos o cambios del sitio pueden impedir el acceso. El navegador bloquea las peticiones fuera del origen configurado, salvo las rutas concretas del desafío de MangaDex; esto limita algunos desafíos, pero evita abrir el navegador hacia destinos arbitrarios. El navegador no se expone a los clientes. No se devuelven cookies ni credenciales.

## Despliegue en Dokploy como Application

El repositorio debe estar accesible desde Dokploy y contener estos archivos en la rama seleccionada. Los archivos que solo estén en tu equipo no se despliegan desde Git. La aplicación necesita un único contenedor; no requiere servicio FlareSolverr ni Docker Compose.

1. Crea un proyecto y una **Application** en Dokploy. Configura el proveedor Git, el repositorio y la rama que contiene `gateway/`.
2. En la configuración del repositorio, establece **Build Path** en `/gateway`. En **Build Type**, selecciona `Dockerfile`, con **Dockerfile Path** `Dockerfile` y **Docker Context Path** `.`. Guarda los cambios.
3. En **Environment**, configura `PORT=8080` y, opcionalmente, `MAX_PENDING=20`. Usa una sola réplica: las cookies, la cola, la caché y el límite de peticiones viven en memoria y no se comparten entre réplicas.
4. En **Domains**, añade un dominio o genera uno, con ruta `/` y **Container Port** `8080`. Para un dominio propio, apunta el DNS al VPS y activa HTTPS con un certificado válido. No publiques el puerto 8080 en **Advanced → Ports**: Traefik se conecta al puerto interno.
5. Despliega la aplicación. La imagen incluye un healthcheck contra `/health`. Comprueba después `https://TU-DOMINIO/health` y la búsqueda de prueba de abajo. La salud confirma que responde el servidor HTTP; no comprueba que MangaDex o Chromium funcionen.

La primera petición puede tardar hasta aproximadamente un minuto si aparece un desafío. `/dev/shm` debe tener espacio suficiente para Chromium; si hay cierres del navegador o errores de memoria, aumenta la memoria compartida del contenedor si tu versión de Dokploy permite configurarla. La imagen es grande porque incluye Chromium y sus dependencias. Los reinicios descartan las sesiones.

Por defecto, `TRUST_PROXY` está desactivado y el límite de 60 peticiones por minuto se aplica a la dirección de la conexión; detrás de Traefik eso puede agrupar a varios usuarios. Si has verificado que solo el proxy de confianza puede alcanzar el contenedor y que sustituye `X-Real-IP` por la IP correcta, establece `TRUST_PROXY=true` y redespliega. Si hay otro proxy delante de Traefik, configura sus direcciones de confianza en Traefik; no aceptes cabeceras enviadas directamente por el cliente. Comprueba el comportamiento de tu instalación antes de depender de este límite.

Referencia: [Build Type de Dokploy](https://docs.dokploy.com/docs/core/applications/build-type) y [configuración de dominios](https://docs.dokploy.com/docs/core/domains/others).

## Despliegue alternativo con Docker Compose

Necesitas Docker Compose, un dominio HTTPS y un proxy inverso. En el VPS:

```sh
cd gateway
docker compose up -d --build
curl http://127.0.0.1:8080/health
```

El puerto se publica solo en loopback. Ejemplo de Caddy en el host, que obtiene TLS y sobrescribe la IP indicada por el cliente:

```caddy
gateway.tudominio.example {
    reverse_proxy 127.0.0.1:8080 {
        header_up X-Real-IP {remote_host}
    }
}
```

En este ejemplo Compose activa `TRUST_PROXY=true`: no abras directamente el puerto 8080 a Internet y asegúrate de que Caddy sobrescribe `X-Real-IP`. El gateway limita a 60 peticiones por minuto por IP, una cola de 20 peticiones únicas, caché temporal y navegación secuencial. Son límites básicos para una primera prueba, no una garantía contra abuso distribuido; usa también límites en el proxy y monitoriza CPU, memoria y tráfico. Los datos y las cookies son compartidos; no introduzcas credenciales personales.

Comprueba primero:

```sh
curl 'https://gateway.tudominio.example/v1/mangadex/manga?title=one%20piece&limit=1'
curl 'https://gateway.tudominio.example/v1/animejara/catalogo/?q=one'
```

Genera después un manifiesto instalable de Seanime desde la raíz del repositorio:

```sh
GATEWAY_URL=https://gateway.tudominio.example node src/MangaDex/build.cjs
```

En PowerShell: `$env:GATEWAY_URL='https://gateway.tudominio.example'; node src/MangaDex/build.cjs`. Instala `src/MangaDex/mangadex.json`. La URL no es un secreto y quedará incluida en la extensión. Para publicar la extensión por `payloadURI` hay que publicar un payload construido con esa dirección: `main.ts` contiene deliberadamente un marcador.

## Límites de MangaDex

El proveedor devuelve los nombres de los grupos de traducción y enlaza a MangaDex. Revisa las [condiciones de la API de MangaDex](https://gitlab.com/mangadex-pub/mangadex-api-docs/-/blob/main/index.md), en particular sus requisitos de atribución y de retirada de contenido. Las imágenes se entregan directamente con URLs temporales de MangaDex@Home, sin pasar por el VPS. Esta primera versión no informa a MangaDex@Home del resultado de las descargas, porque Seanime realiza las peticiones de imagen fuera del proveedor; verifica este requisito antes de ponerla en producción. Si el cliente no puede acceder a las imágenes, haría falta una solución específica que implemente también los informes. No hay proxy de imágenes ni vídeo, soporte de cuentas, POST genérico ni despliegue automático al VPS.

Para agregar otro origen, crea una regla estricta en `profiles.mjs`, decide el formato de respuesta y adapta la extensión. No habilites destinos ni redirects arbitrarios. El endpoint de AnimeJara solo devuelve HTML como `{content, upstreamStatus}` y aún no está integrado en una extensión.
