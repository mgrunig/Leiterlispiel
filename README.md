# Leiterlispiel 3D

Das Leiterlispiel als 3D Browserspiel für eine bis vier Figuren, jede wahlweise von einem Menschen oder vom Computer gespielt. Brett und Regeln orientieren sich an der [Vorlage von muster-vorlage.ch](https://muster-vorlage.ch/leiterlispiel-vorlage/), Grafik und Klänge entstehen vollständig im Code.

## Sofort spielen

Online: **https://mgrunig.github.io/Leiterlispiel/**

[`dist/Leiterlispiel.html`](dist/Leiterlispiel.html) enthält das komplette Spiel in einer Datei. Herunterladen, doppelklicken, spielen, auch ohne Internet. Diese Datei kann beliebig weitergegeben werden.

## Entwickeln

Benötigt wird nur Node.js, für den lokalen Server ist nichts zu installieren.

```
npm start
```

Danach http://localhost:5173 öffnen. Ein Doppelklick auf `index.html` im Hauptordner genügt nicht, weil Browser JavaScript Module nur über einen Webserver laden. GitHub Pages veröffentlicht jeden Push auf `main` automatisch.

Nach Änderungen am Code wird die Einzeldatei so neu erzeugt:

```
npm install
npm run build
```

## Elemente

| Element | Wirkung |
| --- | --- |
| Leiter | Die Figur klettert Sprosse um Sprosse hoch. |
| Rakete | Fliegt die Figur weit nach oben. |
| Blume | Wächst und trägt die Figur nach oben. |
| Schlange | Verschluckt die Figur und gibt sie am Schwanz wieder frei. |
| Rutschbahn | Die Figur rutscht nach unten. |
| Stern | Nochmals würfeln. |
| Pausenzeichen | Eine Runde aussetzen. |

Jede Partie beginnt mit einem neuen Zufallsbrett. Mit «Brett in Bewegung» wandert nach jeder Runde ein Element auf neue Felder. Mit «Ziel genau treffen» läuft zurück, wer zu viel würfelt.

## Bedienung

Gewürfelt wird mit der Leertaste, dem Knopf oder einem Klick auf den Würfel. Ziehen dreht die Kamera, das Mausrad zoomt.

## Aufbau

`src/logic.js` enthält die Regeln ohne Darstellung, `src/pieces.js` die beweglichen Elemente, `src/world.js` Szene, Figuren und Würfel, `src/main.js` Ablauf und Bedienung. Anzahl und Art der Elemente stehen in `BOARD_PLAN` und `TYPES` in `src/logic.js`.

```
npm test
```

[three.js](https://threejs.org) 0.188.0 (MIT) liegt unter `vendor/` bei, damit das Spiel ohne fremde Server auskommt.
