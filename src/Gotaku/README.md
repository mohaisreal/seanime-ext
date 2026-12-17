# Gotaku for Seanime

An anime streaming provider for Gotaku. With dub disabled, it requests the original audio with built-in English subtitles. With dub enabled, it requests the available dubbed audio. The provider does not add external subtitle tracks and supports both site servers.

## Installation

In Seanime, open **Extensions → Add extensions** and enter the manifest URL:

https://raw.githubusercontent.com/mohaisreal/seanime-ext/main/src/Gotaku/manifest.json

No additional services or dependencies are required. For local development, `gotaku.development.json` points to `D:/seanime-ext/src/Gotaku/main.ts`.

## Validation and limitations

Search, episode lists and both servers have been tested in Seanime's Playground. In Seanime's interface, Naruto episode 1 played in both subtitled and dubbed modes; built-in English subtitles were observed in the original-audio version.

Gotaku serves segments with unusual file extensions. FFmpeg 9.1 required `-allowed_extensions ALL -allowed_segment_extensions ALL -extension_picky 0` to play them; other FFmpeg-based players may have the same restriction. The sources and the player's public key may change when Gotaku updates its site.

## Development

`provider.ts` contains the provider and `main.ts` is the self-contained file loaded by Seanime. After editing the source, run `npm ci` and `npm run build` in this directory. Dependencies are bundled into the generated file and are only needed for building; their licenses are in `THIRD_PARTY_LICENSES.txt`.
