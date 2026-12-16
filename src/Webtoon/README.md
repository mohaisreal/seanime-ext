# WEBTOON (Gateway)

Proveedor de manga para Seanime que busca series públicas en español e inglés en WEBTOON, obtiene sus episodios y muestra las imágenes públicas mediante el proxy de imágenes de Seanime. Los resultados incluyen `[ES]` o `[EN]` para identificar el idioma; cada edición se selecciona por separado. La configuración permite buscar en ambos idiomas o elegir solo uno, reduciendo las búsquedas. El campo **URL del gateway** permite usar una instancia propia. Por defecto utiliza `https://api.mohaisreal.com`.

Instala el manifiesto desde:

```text
https://raw.githubusercontent.com/mohaisreal/seanime-ext/main/src/Webtoon/manifest.json
```

El gateway debe incluir el perfil `webtoon` de [proxy-gateway](https://github.com/mohaisreal/proxy-gateway). Los episodios que requieren cuenta, compra, Daily Pass, acceso anticipado u otra autorización pueden no estar disponibles: el proveedor solo devuelve lo que la web entregue públicamente. No se proporcionan credenciales ni se omiten controles de pago. Algunas series largas tienen muchas páginas de listado y la primera carga puede tardar; se preserva el orden y se informa de errores de paginación.

Las imágenes proceden de WEBTOON y se descargan a través del proxy del servidor Seanime del usuario, no del gateway compartido. La disponibilidad, la estructura y los dominios del sitio pueden cambiar.
