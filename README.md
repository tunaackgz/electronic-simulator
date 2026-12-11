# TunaSimLab — browser circuit simulator

An AWR / TINA-TI style circuit simulator that runs entirely in the browser. The simulation engine is
[ngspice](https://ngspice.sourceforge.io/) compiled to WebAssembly and run in a Web Worker.

Designed by TunaBoy.

## Running it

- **Online / from this folder:** serve the folder with any static web server (or GitHub Pages) and open `index.html`.
  It needs a server because the engine is loaded with `fetch` and a Web Worker.
- **Offline:** open `TunaSimLab.html` directly in the browser. Everything (engine, models, library) is inside that one file.

## Features

- Schematic editor: Altium-style wiring, segment drag, net labels, probes, enable/disable parts, undo
- Analyses: operating point, DC sweep, transient, AC (with S-parameters at ports), noise (noise figure or density),
  large signal (P1dB, harmonics, AM-PM; output in dBm and/or volts)
- Parameter sweep and Monte Carlo
- Graphs in tabs or split windows, markers, box zoom, freeze/compare traces, PDF report
- Part library with vendor SPICE models (op-amps, transistors, Murata ferrite beads, …)

## Files

| File | Contents |
|---|---|
| `index.html` | page and styles |
| `app.js` | application |
| `engine.js`, `spice.wasm`, `sim-worker.js` | ngspice WebAssembly engine |
| `library.json`, `models.json`, `devices.json` | part library and SPICE models |
| `TunaSimLab.html` | single-file offline build |

ngspice is distributed under its own (BSD-style) licence. Vendor SPICE models remain the property of their manufacturers.
