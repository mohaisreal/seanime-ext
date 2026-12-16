import { gcm } from "@noble/ciphers/aes";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha256";
import { unzlibSync, strFromU8, strToU8 } from "fflate";

type GotakuTitle = {
  id: string;
  name: string;
  url: string;
  episodes?: { latest_sub?: number; latest_dub?: number };
};
type GotakuEpisode = {
  id: string;
  number: number;
  label: string;
  name?: string;
  sub: boolean;
  dub: boolean;
};
type RawResponse = FetchResponse & { body: number[] };

const playerKey = new Uint8Array([
  69, 142, 84, 3, 196, 10, 115, 51, 39, 6, 223, 64, 97, 147, 221, 107, 4, 10,
  46, 169, 122, 107, 181, 155, 82, 178, 148, 166, 16, 6, 230, 239,
]);
// The player key is public in Gotaku's bundle. These values are protocol nonces,
// not credentials; Seanime's provider runtime does not expose a CSPRNG.
function b64encode(data: Uint8Array): string {
  return Buffer.from(Array.from(data))
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
function b64decode(data: string): Uint8Array {
  return new Uint8Array(
    Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64") as any,
  );
}
function randomBytes(length: number): Uint8Array {
  const result = new Uint8Array(length);
  for (let i = 0; i < length; i++) result[i] = Math.floor(Math.random() * 256);
  return result;
}
function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  let r = new Uint8Array(a.length + b.length);
  r.set(a);
  r.set(b, a.length);
  return r;
}

export class Provider {
  baseUrl = "https://gotaku.to";
  private seal?: { version: number; key: Uint8Array };
  getSettings(): Settings {
    return { episodeServers: ["Gotaku 1", "Gotaku 2"], supportsDub: true };
  }
  async search(opts: SearchOptions): Promise<SearchResult[]> {
    const res = await fetch(
      `${this.baseUrl}/api/v1/titles?q=${encodeURIComponent(opts.query)}&limit=48`,
      { headers: { Accept: "application/json" } },
    );
    if (!res.ok) throw `Gotaku: búsqueda fallida (HTTP ${res.status})`;
    const json = res.json() as { data: GotakuTitle[] };
    return (json.data || [])
      .filter(
        (t) =>
          /^[a-z0-9]+$/i.test(t.id) &&
          typeof t.name === "string" &&
          (opts.dub
            ? (t.episodes?.latest_dub || 0) > 0
            : (t.episodes?.latest_sub || 0) > 0),
      )
      .map((t) => ({
        id: `${t.id}::${opts.dub ? "dub" : "sub"}`,
        title: t.name,
        url: `${this.baseUrl}/title/${t.id}`,
        subOrDub: opts.dub ? "dub" : "sub",
      }));
  }
  async findEpisodes(id: string): Promise<EpisodeDetails[]> {
    const [titleId, mode] = id.split("::");
    if (!/^[a-z0-9]+$/i.test(titleId) || !["sub", "dub"].includes(mode))
      throw "Gotaku: identificador inválido";
    const json = (await this.sealed(`/titles/${titleId}/episodes`)) as {
      data: GotakuEpisode[];
    };
    return (json.data || [])
      .filter(
        (ep) =>
          /^[a-z0-9]+$/i.test(ep.id) &&
          (mode === "dub" ? ep.dub : ep.sub) &&
          Number.isInteger(ep.number) &&
          ep.number > 0,
      )
      .map((ep) => ({
        id: `${ep.id}::${mode}`,
        number: ep.number,
        title: ep.name || `Episode ${ep.label}`,
        url: `${this.baseUrl}/title/${titleId}?ep=${ep.number}`,
      }))
      .sort((a, b) => a.number - b.number);
  }
  async findEpisodeServer(
    ep: EpisodeDetails,
    server: string,
  ): Promise<EpisodeServer> {
    const [id, mode] = ep.id.split("::");
    if (!/^[a-z0-9]+$/i.test(id) || !["sub", "dub"].includes(mode))
      throw "Gotaku: episodio inválido";
    if (server && !["default", "Gotaku 1", "Gotaku 2"].includes(server))
      throw "Gotaku: servidor desconocido";
    const chosen = server === "Gotaku 2" ? "2" : "1";
    const embed = (await this.sealed(
      `/episodes/${id}/embed`,
      `type=${mode === "dub" ? "dub" : "hard_sub"}&server=${chosen}`,
    )) as { data: { url: string } };
    if (!/^https:\/\/gotakuplay\.nl\/embed\//.test(embed.data.url))
      throw "Gotaku: reproductor desconocido";
    const page = await fetch(embed.data.url, {
      headers: { Referer: this.baseUrl + "/" },
    });
    if (!page.ok) throw `Gotaku: reproductor HTTP ${page.status}`;
    const html = page.text(),
      base = html.match(/data-manifest-base="([^"]+)"/)?.[1],
      stamp = html.match(/data-manifest-stamp="([^"]+)"/)?.[1];
    if (
      !base ||
      !stamp ||
      !/^https:\/\/gotakuplay\.nl\/embed\/\d+\/manifest$/.test(base)
    )
      throw "Gotaku: no se encontró el manifiesto";
    const nonce = randomBytes(16),
      iv = randomBytes(12);
    const payload = strToU8(
      JSON.stringify({
        nonce: b64encode(nonce),
        stamp,
        remote: true,
        ...(chosen === "2" ? { server: 2 } : {}),
      }),
    );
    const token = b64encode(concat(iv, gcm(playerKey, iv).encrypt(payload)));
    const res = await fetch(`${base}/${token}`, {
      headers: { Accept: "text/plain", Referer: embed.data.url },
    });
    if (!res.ok) throw `Gotaku: manifiesto HTTP ${res.status}`;
    const sealed = b64decode(res.text().trim()),
      key = hkdf(sha256, playerKey, nonce, strToU8("manifest-resp|v1"), 32);
    let manifest: any;
    try {
      manifest = JSON.parse(
        strFromU8(gcm(key, sealed.slice(0, 12)).decrypt(sealed.slice(12))),
      );
    } catch (e) {
      throw `Gotaku: no se pudo descifrar el manifiesto: ${String(e)}`;
    }
    const source = manifest.remoteSource;
    const hosts = [
      ...(Array.isArray(manifest.hosts) ? manifest.hosts : []),
      ...(Array.isArray(manifest.fallbacks) ? manifest.fallbacks : []),
    ];
    if (
      typeof source !== "string" ||
      !/^https:\/\/[a-z0-9.-]+(?::443)?\//i.test(source) ||
      !hosts.some(
        (host: unknown) =>
          typeof host === "string" &&
          /^https:\/\/[a-z0-9.-]+(?::443)?$/i.test(host) &&
          source.startsWith(host + "/"),
      )
    )
      throw "Gotaku: el servidor no ofrece una fuente compatible";
    return {
      server: `Gotaku ${chosen}`,
      headers: {},
      videoSources: [
        {
          url: manifest.remoteSource,
          type: "m3u8",
          quality: "Auto",
          subtitles: [],
        },
      ],
    };
  }
  private async sealed(path: string, query = ""): Promise<any> {
    if (!this.seal) {
      const home = await fetch(this.baseUrl);
      if (!home.ok) throw `Gotaku: portada HTTP ${home.status}`;
      const script = home
        .text()
        .match(/<script\s+type="module"\s+src="([^"]+)"/);
      if (!script) throw "Gotaku: módulo no encontrado";
      const js = await fetch(`${this.baseUrl}${script[1]}`);
      if (!js.ok) throw `Gotaku: módulo HTTP ${js.status}`;
      const match = js
        .text()
        .match(
          /(?:var|let|const)\s+\w+\s*=\s*(\[\s*\d+\s*,\s*\[[\d,\s]+\]\s*,\s*\[[\d,\s]+\]\s*\])/,
        );
      if (!match) throw "Gotaku: clave de API no encontrada";
      const [version, a, b] = JSON.parse(match[1]);
      const material = new Uint8Array(
        a.map((x: number, i: number) => x ^ b[i]),
      );
      this.seal = {
        version,
        key: hkdf(
          sha256,
          material,
          new Uint8Array(0),
          strToU8("api-seal|v1"),
          32,
        ),
      };
    }
    const res = (await fetch(
      `${this.baseUrl}/api/v1${path}?${query ? query + "&" : ""}k=${this.seal.version}`,
      { headers: { Accept: "application/json" } },
    )) as RawResponse;
    if (!res.ok) throw `Gotaku: API HTTP ${res.status}`;
    if (!Array.isArray(res.body) || res.body.length > 4 * 1024 * 1024)
      throw "Gotaku: respuesta de API demasiado grande o inválida";
    const bytes = new Uint8Array(res.body);
    if (bytes.length <= 29 || bytes[0] !== this.seal.version)
      throw "Gotaku: respuesta cifrada inválida";
    // Bound decompressed output from a remote server to avoid unbounded allocation.
    try {
      return JSON.parse(
        strFromU8(
          unzlibSync(
            gcm(this.seal.key, bytes.slice(1, 13)).decrypt(bytes.slice(13)),
            { out: new Uint8Array(8 * 1024 * 1024) },
          ),
        ),
      );
    } catch (e) {
      throw `Gotaku: no se pudo descifrar la API: ${String(e)}`;
    }
  }
}
