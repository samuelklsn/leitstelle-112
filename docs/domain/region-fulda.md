# Der Landkreis Fulda (echte Region)

Rezept: [`tools/region-builder/regions/fulda.yaml`](../../tools/region-builder/regions/fulda.yaml),
erzeugtes Paket: [`content/regions/fulda`](../../content/regions/fulda), Entscheidung: ADR-0021.

Seit Version 2.0 ist der Landkreis Fulda die Standardregion. Straßen, Orte, Adressen, Flächen,
Gewässer, die Kreisgrenze sowie die **Standorte** von Rettungswachen, Notarzt, Luftrettung und
Kliniken stammen aus OpenStreetMap (© OpenStreetMap-Mitwirkende, ODbL 1.0). Alles Weitere –
Fahrzeuge, Dienstzeiten, Fachabteilungen, Aufnahmeplätze – ist eine **Annahme** für ein
glaubwürdiges Spiel und bildet keinen echten Bedarfsplan ab. Betreiber- und Markennamen werden nicht
übernommen. Personen, Anrufer und Einsätze sind frei erfunden.

## Daten und Herleitung

| Was                       | Quelle                                                                      |
| ------------------------- | --------------------------------------------------------------------------- |
| Straßennetz, Straßennamen | OSM `highway=*` (Autobahn bis Wohnstraße); fürs Routing vereinfacht         |
| Orte                      | OSM `place=town/village/hamlet` (350 Orte und Ortsteile)                    |
| Einwohner je Ort          | OSM `population`, sonst geschätzt (s. u.)                                   |
| Adressen                  | OSM `addr:street` + `addr:housenumber` (rund 72.000)                        |
| Kartenbild                | OSM Wald, Siedlung, Gewerbe, Wasser, Fließgewässer, Kreisgrenze             |
| Wachen- und Klinikorte    | OSM `emergency=ambulance_station`, `emergency=air_rescue_service`, Kliniken |
| Ausstattung               | Annahme im Rezept                                                           |

**Einwohner (Annahme):** Der Landkreis hat rund 225.000 Einwohner (amtliche Statistik, gerundet).
Orte mit OSM-Angabe behalten sie (z. B. die Stadt Fulda), der Rest wird nach der Zahl der Adressen
auf die übrigen Orte verteilt. So wiegen Ortsteile mit vielen Häusern mehr als Weiler – Notrufe
entstehen dort, wo Menschen wohnen.

**Hilfsfrist:** Hessen – 10 Minuten in 90 % der Notfälle (Preset `base:hf-he`), als
Regionseinstellung im Rezept.

## Vorhaltung (Annahme)

| Standort                                                                            | Fahrzeuge (Dienstzeit, wenn nicht rund um die Uhr)                                                       |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Rettungswache Fulda-Klinikum (1)                                                    | RTW 1/83-1, RTW 1/83-2, RTW 1/83-3 (7–19), KTW 1/85-1 (7–19), KTW 1/85-2 (Mo–Fr 8–16), ITW 1/81-1 (8–20) |
| Notarztstandort Klinikum Fulda                                                      | NEF 1/82-1, NEF 1/82-2                                                                                   |
| Luftrettungsstation Fulda                                                           | RTH „Christoph 28“ (Tageslicht)                                                                          |
| Rettungswache Fulda-West (2)                                                        | RTW 2/83-1, RTW 2/83-2, KTW 2/85-1 (7–19)                                                                |
| Rettungswache Petersberg (3)                                                        | RTW 3/83-1, RTW 3/83-2 (8–20)                                                                            |
| Rettungswache Hünfeld (4)                                                           | RTW 4/83-1, RTW 4/83-2, KTW 4/85-1 (Mo–Fr 8–16)                                                          |
| Notarztstandort Hünfeld                                                             | NEF 4/82-1                                                                                               |
| Rettungswachen Leibolz (5), Hofbieber (6), Hilders-Dietges (7)                      | je 1 RTW                                                                                                 |
| Rettungswachen Tann-Lahrbach (8), Gersfeld (9), Eichenzell-Lütter (10), Neuhof (11) | je 1 RTW                                                                                                 |
| Notarztstandorte Gersfeld, Neuhof                                                   | je 1 NEF                                                                                                 |
| Einsatzleitung RD (Rufbereitschaft)                                                 | LNA, OrgL (Ausrücken 5–11 min)                                                                           |
| SEG Sanität Fulda (Reserve)                                                         | 2 RTW, 2 KTW, GW-San (Ausrücken 10–20 min)                                                               |

Der Funkrufname des Rettungshubschraubers ist ein öffentlich bekannter, gattungsartiger Rufname der
Luftrettung und kein Marken- oder Betreibername.

**Kliniken (Annahme bei Abteilungen und Plätzen):**

| Klinik                       | Stufe             | Abteilungen                                                      |
| ---------------------------- | ----------------- | ---------------------------------------------------------------- |
| Klinikum Fulda               | Maximalversorgung | alle, u. a. Herzkatheter, Stroke Unit, Kinderklinik, Psychiatrie |
| Herz-Jesu-Krankenhaus Fulda  | Regelversorgung   | Innere, Chirurgie, Unfallchirurgie, Gynäkologie, Geriatrie       |
| St. Elisabeth Klinik Hünfeld | Grundversorgung   | Innere, Chirurgie, Unfallchirurgie, Geriatrie                    |

## Neu erzeugen

```powershell
pnpm --filter @ls112/region-builder region -- fetch --recipe regions/fulda.yaml --cache C:/dev/osm-cache
pnpm --filter @ls112/region-builder region -- build --recipe regions/fulda.yaml --cache C:/dev/osm-cache --out ../../content/regions/fulda
```

`fetch` lädt den Auszug über die Overpass-API – nur beim Erzeugen, nie im Spiel. Das Paket wird in
einem eigenen Commit aktualisiert; der Datenstand steht in der Namensnennung.
