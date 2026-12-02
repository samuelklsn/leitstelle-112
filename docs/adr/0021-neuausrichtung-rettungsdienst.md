# ADR-0021: Neuausrichtung 2.0 – reiner Rettungsdienst auf einer echten Region

- Status: Angenommen
- Datum: 2026-12-02

## Kontext

Rückmeldung des Product Owners zu Version 1.2: Das Spiel wirkt nicht realistisch und ist
schwächer als vergleichbare Browserspiele. Konkret:

- Feuerwehr und Polizei gehören nicht ins Spiel – gewünscht ist ein reiner
  Rettungsdienst-Leitstellensimulator. Feuerwehr und Polizei dürfen nur als Hintergrund im Funk
  vorkommen.
- Die Karte wirkt künstlich (prozedurales Raster im Kreis, keine echten Straßen, keine
  Straßennamen auf der Karte).
- Zu klein und zu wenig: wenige Wachen, wenige Fahrzeuge, wenige Krankheitsbilder.
- Der Spielablauf ist eintönig, Optik und Bedienung wirken wie ein Prototyp.

Gewählt wurde ein ländlicher Landkreis als echte Region; das Laden von OpenStreetMap-Daten zur
Build-Zeit ist freigegeben.

## Entscheidung

1. **Nur Rettungsdienst.** Das Basisspiel kennt nur RTW, NEF, KTW, ITW, NAW und RTH sowie
   Kliniken. Feuerwehrfahrzeuge, -wachen, Brand- und Hilfeleistungseinsätze entfallen aus den
   Basisinhalten; Großlagen (MANV) behalten nur ihren Rettungsdienst-Anteil.
2. **Feuerwehr und Polizei als Funk-Hintergrund.** Krankheitsbilder können Begleitumstände tragen
   (z. B. eingeklemmte Person, Tragehilfe, verschlossene Wohnung, Gewalt). Dann meldet sich im
   Funk die Feuerwehr bzw. Polizei über die Nachbarleitstelle, und die Versorgung vor Ort verzögert
   sich. Diese Kräfte sind nicht disponierbar und erscheinen nicht in Listen oder auf der Karte.
3. **Feuerwehr-Logik bleibt im Kern, aber ruht.** Die Systeme für Brand- und
   Hilfeleistungseinsätze bleiben als Mod-Fähigkeit erhalten; ohne Inhalte erzeugen sie nichts.
   Die Oberfläche blendet alles Feuerwehrbezogene aus, solange die Inhalte keine
   Feuerwehrfahrzeuge enthalten. Ihre Tests laden die Feuerwehr-Inhalte als Test-Vorlage.
4. **Landkreis Fulda als Standardregion.** Der Region-Builder lädt den Auszug über die
   Overpass-API (`region:fetch`, nur zur Build-Zeit) und erzeugt daraus ein Regionspaket, das mit
   dem Spiel ausgeliefert und – abweichend von ADR-0020, Punkt 5 – als erzeugtes Artefakt
   committet wird (Ausnahme nach CLAUDE.md, Abschnitt Git). Der Stand der Daten steht im Paket.
   Brakenfeld bleibt als Übungslandkreis für Tutorial und Tests.
5. **Wachen und Kliniken aus OSM, Ausstattung als Annahme.** Standorte der Rettungswachen, der
   Luftrettung und der Kliniken kommen aus OSM. Fahrzeuge je Wache, Dienstzeiten, Fachabteilungen
   und Betten sind Annahmen, dokumentiert in `docs/domain/region-fulda.md`. Betreiber- und
   Markennamen werden nicht übernommen; Wachen heißen nach ihrem Ort.
6. **Echte Kartengeometrie.** Die Karte zeichnet die unvereinfachten Straßen, Siedlungs-, Wald-
   und Wasserflächen sowie die Kreisgrenze. Straßen- und Ortsnamen werden als Kartenbeschriftung
   gezeichnet; die Glyphen erzeugt der Renderer zur Laufzeit aus der Windows-Systemschrift
   (`@mapbox/tiny-sdf`, `pbf`) – keine mitgelieferten Schriften, keine Kacheln.
7. **Mehr Inhalt.** Deutlich mehr Krankheitsbilder mit eigenen Anrufer-Schilderungen,
   Nachforderungen aus der Lage (NEF, zweiter RTW, RTH, ITW) und ein Stichwortkatalog, der nur
   Rettungsdienstmittel vorschlägt.

## Konsequenzen

- Version 2.0.0 (SemVer-Major): Spielstände aus 1.x mit Feuerwehr-Einsätzen bleiben ladbar,
  neue Spiele beginnen im Landkreis Fulda.
- Das Repository wächst um das Regionspaket (einige MB JSON). Neu erzeugt wird es nur bewusst
  und in eigenem Commit.
- Die Feuerwehr-Systeme im Kern werden weiter getestet, obwohl das Basisspiel sie nicht nutzt.
- Abhängigkeit von der Verfügbarkeit öffentlicher Overpass-Server nur beim Neuerzeugen der
  Region, nie beim Spielen.
