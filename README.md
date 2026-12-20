# POI-Route (Version 3)

Offline-Karte speziell für eine Route. Ablauf:

1. Zuhause im WLAN: Tab "Setup" – GPX importieren, Bereich wählen, "Offline-Daten laden" (POIs + Karten bis Zoom 16).
2. Unterwegs: Tab "Unterwegs" – Kategorien, Modus (entlang der Route / um den Standort), Abstand wählen, "Anzeigen". Alles läuft offline.

Kartendaten: © OpenStreetMap-Mitwirkende, CyclOSM, OpenTopoMap, OpenSeaMap. POIs über die Overpass-API.

Build: GitHub Actions (.github/workflows/build-apk.yml) erzeugt die APK als Artefakt "poi-route-apk".

Menü-Schalter "WLAN nutzen": an = Karten und POIs live (wie Version 2), aus = nur gespeicherte Daten.
