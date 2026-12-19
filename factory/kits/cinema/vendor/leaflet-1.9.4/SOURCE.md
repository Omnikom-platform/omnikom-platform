# Leaflet 1.9.4, served from the site itself (since 2026-11-14)

The city pages (and the Properties and listing pages when homes are shown) draw their map with Leaflet. Until
2026-11-14 the pages loaded it from cdnjs.cloudflare.com: a third party on the site, and a style sheet from another
host ahead of the first paint. These are the same two files of the same version, byte for byte.

| File | Bytes | Fetched from | sha256 | sha512, equal to the one cdnjs publishes for 1.9.4 |
|---|---|---|---|---|
| `leaflet.min.css` | 10879 | https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css | `b570abbda963c60b4de4b4ff4b26f9326f53fb2ccf1461fdf0955ca094fb2539` | `sha512-h9FcoyWjHcOcmEVkxOfTLnmZFWIH0iZhZT1H2TbOq55xssQGEJHEaIm+PgoUaZbRvQTNTluNOEfb1ZRy6D3BOw==` |
| `leaflet.min.js` | 147171 | https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js | `5c9aecfc30e4564519dbdcddcc53a418227dcc7568e619e9762ddcec7609ed47` | `sha512-puJW3E/qXDqYp9IfhAI54BJEaWIfloJ7JWs7OeD5i6ruC9JZL1gERT1wjtwXFlh7CjE7ZJ+/vcRZRkIYIb6p4g==` |
| `LICENSE.txt` | 1395 | https://raw.githubusercontent.com/Leaflet/Leaflet/v1.9.4/LICENSE | `53e8dc25862014e4324741ca18fbe3611e11d42ef69f59f86ea8c5389647d4cb` | (BSD 2-Clause; cdnjs does not carry it; upstream names it `LICENSE`, the same bytes) |

Fetched 2026-11-14. The published hashes were read from `https://api.cdnjs.com/libraries/leaflet/1.9.4?fields=sri`
and compared with the files as fetched: both equal.

Not shipped: the library's `images/` folder (the layer switch's icon and the default marker icon, which its style sheet
names). The pages use circle markers and no controls, so no page asks for them; cdnjs publishes no hash for them, so
they were left out rather than shipped unverified.

`build.mjs` copies these files to `assets/v4/leaflet-1.9.4/` and refuses a file whose sha256 is not the one above.
To change the version: fetch the new files the same way, compare, replace this folder and the hashes in `build.mjs`.
