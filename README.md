# TunaSimLab — browser circuit simulator

An AWR / TINA-TI style circuit simulator that runs entirely in the browser. The simulation engine is
[ngspice](https://ngspice.sourceforge.io/) compiled to WebAssembly and run in a Web Worker.

Designed by TunaBoy.

## Running it

- **Online / from this folder:** serve the folder with any static web server (or GitHub Pages) and open `index.html`.
  It needs a server because the engine is loaded with `fetch` and a Web Worker.
- **Offline:** open `TunaSimLab.html` directly in the browser. Everything (engine, models, library) is inside that one file.

## Features

- Schematic editor: Altium-style wiring with crossing hops, segment drag, Ctrl+arrow nudge, net labels, DC power ports,
  voltage / current / differential probes, AWR-style equation blocks (variables as part values), enable/disable parts, undo
- Analyses: operating point, DC sweep, transient, AC (with S-parameters at ports), noise (noise figure or density),
  large signal (P1dB, harmonics, AM-PM; output in dBm and/or volts),
  spectrum (FFT in dBm / dBV / V; automatic or by FFT size and sampling rate, with windows)
- Multi-tone source: any mix of sine, square, triangle, sawtooth, AM and FM tones, levels in V or dBm, mixer-output fill-in
- Parameter sweep and Monte Carlo
- Graphs in tabs or split windows, markers, box zoom, freeze/compare traces, PDF report
- Generic parts built in; manufacturers' SPICE models (op-amps, transistors, RF capacitors and inductors, ferrite beads…)
  load from your own **parts library pack** (File → Parts library pack…)

## Files

| File | Contents |
|---|---|
| `index.html` | page and styles |
| `app.js` | application |
| `engine.js`, `spice.wasm`, `sim-worker.js` | ngspice WebAssembly engine |
| `TunaSimLab.html` | single-file offline build (without manufacturer models) |

## License

**Copyright (c) 2026 TunaBoy. All rights reserved.**

You are welcome to **use** this simulator for free, for personal or professional work.
You may **not** modify it, copy or re-host its code, redistribute it, or present it as your own work
without written permission. See [LICENSE](LICENSE) for the full terms.

The ngspice engine is distributed under its own (BSD-style) licence. Manufacturer SPICE models are **not** part of this
repository: their licences allow using them in a simulator but not redistributing them. Load your own copies through
a parts library pack. Simulation results are provided without warranty.
