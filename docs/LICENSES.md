# Lizenzen und Quellen

Jede fremde Komponente, Schrift, Grafik und jeder Datensatz wird hier eingetragen, **bevor**
er ins Repository kommt. Eigene Werke sind als „Eigenwerk" vermerkt. Versionen und Lizenzen sind aus
den installierten Paketen ausgelesen (Stand v0.1.0).

## Projektlizenz

- Quellcode: GPL-3.0-or-later (`LICENSE`)
- Eigene Inhalte, Grafiken, Texte, Regionsdaten: CC BY-SA 4.0 (`content/LICENSE.md`)
- Begründung: ADR-0013. Alle Abhängigkeiten müssen GPL-3.0-kompatibel sein – MIT, ISC,
  BSD-3-Clause und Apache-2.0 sind es.

## Im ausgelieferten Spiel enthalten

| Komponente                              | Version         | Lizenz                             | Zweck           |
| --------------------------------------- | --------------- | ---------------------------------- | --------------- |
| Electron (inkl. Chromium, Node.js)      | 45.4.1          | MIT (Chromium: BSD-3-Clause u. a.) | Desktop-Shell   |
| React, React DOM                        | 19.3.1          | MIT                                | Oberfläche      |
| MapLibre GL JS                          | 6.19.0          | BSD-3-Clause                       | Offline-Karte   |
| Zustand                                 | 5.1.0           | MIT                                | UI-Zustand      |
| i18next / react-i18next                 | 27.2.6 / 18.0.3 | MIT                                | Übersetzungen   |
| Zod                                     | 4.6.7           | MIT                                | Inhalts-Schemas |
| yaml (eemeli/yaml)                      | 2.9.1           | ISC                                | YAML-Parser     |
| pino                                    | 10.4.0          | MIT                                | Logging         |
| SQLite (über `node:sqlite` in Electron) | –               | Public Domain                      | Spielstände     |

## Nur zum Entwickeln und Bauen

| Komponente                          | Version                 | Lizenz     |
| ----------------------------------- | ----------------------- | ---------- |
| TypeScript                          | 6.0.3                   | Apache-2.0 |
| Vite, @vitejs/plugin-react          | 8.3.8                   | MIT        |
| esbuild                             | 0.28.2                  | MIT        |
| electron-builder (NSIS)             | 26.18.0                 | MIT        |
| ESLint, typescript-eslint, Prettier | 10.15.0, 8.74.0, 3.10.1 | MIT        |
| Vitest, fast-check                  | 5.1.1, 4.11.0           | MIT        |
| Playwright                          | 1.65.1                  | Apache-2.0 |

## Geplant (beim Einbau prüfen)

| Komponente          | Erwartete Lizenz | Zweck                                           |
| ------------------- | ---------------- | ----------------------------------------------- |
| Radix UI Primitives | MIT              | zugängliche Dialoge und Menüs                   |
| TanStack Virtual    | MIT              | sehr lange Listen (MANV)                        |
| Noto Sans o. a.     | SIL OFL 1.1      | Kartenbeschriftung als Glyphen (echte Regionen) |

## Daten

| Datensatz                                                 | Lizenz                         | Verwendung                      | Attribution im Spiel                                            |
| --------------------------------------------------------- | ------------------------------ | ------------------------------- | --------------------------------------------------------------- |
| Fiktiver Landkreis „Brakenfeld"                           | Eigenwerk, CC BY-SA 4.0        | Vertical Slice                  | „Fiktiver Landkreis – Kartendaten: eigenes Werk"                |
| Straßennamen (Gattungsnamen wie „Lindenstraße")           | gemeinfrei, Allgemeingut       | Generator                       | –                                                               |
| OpenStreetMap – Landkreis Fulda (`content/regions/fulda`) | ODbL 1.0                       | mitgelieferte Region (ADR-0021) | „© OpenStreetMap-Mitwirkende, ODbL 1.0" dauerhaft auf der Karte |
| Einwohnerzahl Landkreis Fulda (gerundet, Statistik)       | amtliche Statistik, Einzelwert | Verteilung der Einwohner        | –                                                               |

## Grafiken, Icons, Sounds, Schriften

| Asset                                | Urheber                                                                | Lizenz       |
| ------------------------------------ | ---------------------------------------------------------------------- | ------------ |
| Logo „112", Kartenstil, Marker (CSS) | Eigenwerk                                                              | CC BY-SA 4.0 |
| Schriften                            | Windows-Systemschriften (Segoe UI, Cascadia Mono) – nicht mitgeliefert | –            |
| Screenshots in `docs/images`         | Eigenwerk (erzeugt aus dem Spiel)                                      | CC BY-SA 4.0 |

## Daten aus OpenStreetMap

Seit Version 2.0 bringt das Spiel ein Regionspaket aus OpenStreetMap mit: den Landkreis Fulda in
`content/regions/fulda` (ADR-0021). Es ist eine abgeleitete Datenbank unter der
[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/) – © OpenStreetMap-Mitwirkende;
der Datenstand steht in der Namensnennung des Pakets und wird auf der Karte angezeigt. Wer das Paket
weitergibt oder verändert, gibt es unter der ODbL weiter; das Rezept (`tools/region-builder/regions`)
und der Builder machen die Ableitung nachvollziehbar. Wachen- und Klinikstandorte stammen aus OSM;
Fahrzeuge, Dienstzeiten und Fachabteilungen sind eigene Annahmen (`docs/domain/region-fulda.md`).
Betreiber- und Markennamen werden nicht übernommen.

Wer mit dem Region-Builder eine eigene Region aus einem OSM-Auszug erzeugt, verarbeitet Daten unter der
[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/) – © OpenStreetMap-Mitwirkende.
Das erzeugte Regionspaket trägt die Namensnennung; die Karte zeigt sie an. Für die Umwandlung von
PBF nach XML wird das externe Werkzeug [Osmium](https://osmcode.org/osmium-tool/) (Boost Software
License 1.0) empfohlen; es ist nicht Teil des Projekts.
