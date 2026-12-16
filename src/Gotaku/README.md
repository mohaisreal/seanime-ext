# Gotaku para Seanime

Proveedor de anime de Gotaku. Con el doblaje desactivado solicita la versión original con subtítulos integrados en inglés; con el doblaje activado solicita la pista doblada disponible. No añade pistas externas. Incluye los dos servidores del sitio.

## Instalación

En Seanime, abre **Extensions → Add extensions** e introduce la URL del manifiesto:

https://raw.githubusercontent.com/mohaisreal/seanime-ext/main/src/Gotaku/manifest.json

No es necesario instalar ni iniciar ningún servicio adicional. Para desarrollo local, el manifiesto `gotaku.development.json` apunta a `D:/seanime-ext/src/Gotaku/main.ts`.

## Comprobaciones y límites

Se han probado la búsqueda, los episodios y los servidores en el Playground de Seanime. En la interfaz de Seanime, el episodio 1 de Naruto se reprodujo en los modos subtitulado y doblado; en la versión original se observaron subtítulos integrados en inglés.

Gotaku entrega segmentos con extensiones de archivo atípicas. FFmpeg 9.1 necesitó `-allowed_extensions ALL -allowed_segment_extensions ALL -extension_picky 0` para reproducirlos; otros reproductores basados en FFmpeg pueden tener la misma restricción. Las fuentes y la clave pública del reproductor pueden cambiar cuando Gotaku actualice su página.

## Desarrollo

`provider.ts` contiene el proveedor y `main.ts` es el archivo autocontenido que carga Seanime. Para regenerarlo después de editar el código: `npm ci` y `npm run build` en esta carpeta. Las dependencias se incorporan al archivo generado y solo son necesarias para compilar; sus licencias están en `THIRD_PARTY_LICENSES.txt`.
