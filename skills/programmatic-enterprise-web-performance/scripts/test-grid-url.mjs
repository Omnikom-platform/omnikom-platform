// GRID-URL (BROWSE-LIKE-A-PERSON): every request local-grid plans carries its own Google Maps address with its own @lat,lng,14z.
import { planGrid, cityList } from "./local-grid.mjs";
let bad = 0;
const t = (name, f) => { try { f(); console.log("ok  " + name); } catch (e) { bad++; console.log("not ok  " + name + ": " + e.message); } };
const centers = [{ city: "Fakeville, OR", lat: 44.1, lng: -121.5, source: "invented fixture", readAt: "2026-01-01" }];
const pl = planGrid({ cities: ["Fakeville, OR"], centers, n: 3, spacingKm: 3, queryTemplates: ["plumber {cityName}"] });

t("G1 every request carries mapsUrl with its own @lat,lng,14z", () => {
  if (pl.requests.length !== 9) throw new Error("expected 9 requests, got " + pl.requests.length);
  const seen = new Set();
  for (const r of pl.requests) {
    const want = "/maps/search/plumber+Fakeville/@" + r.point.lat + "," + r.point.lng + ",14z";
    if (typeof r.mapsUrl !== "string" || !r.mapsUrl.includes(want)) throw new Error("request " + r.id + " mapsUrl=" + r.mapsUrl + " lacks " + want);
    seen.add(r.mapsUrl);
  }
  if (seen.size !== 9) throw new Error("addresses are not all different: " + seen.size);
});
t("G2 cityList reads the places through placesOf: the locations' own names when no service area exists, a service area wins", () => {
  const named = cityList({ locations: [{ name: "Fakeville, OR" }, { name: "Otherton, OR", serviceArea: [] }] });
  if (named.join("|") !== "Fakeville, OR|Otherton, OR") throw new Error("named: " + JSON.stringify(named));
  const area = cityList({ locations: [{ name: "Fakeville, OR", serviceArea: ["Elsewhere, OR"] }, { name: "Otherton, OR" }] });
  if (area.join("|") !== "Elsewhere, OR") throw new Error("area: " + JSON.stringify(area));
});
process.exit(bad ? 1 : 0);
