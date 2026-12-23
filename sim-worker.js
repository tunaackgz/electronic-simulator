// ngspice (WASM) simulation worker
import { Simulation } from "./engine.js";
// ---- worker body (shared with the single-file build) ----
let sim = null, pending = null, watch = 0;
async function init() {
  try {
    sim = new Simulation();
    await sim.start();
    postMessage({ type: "ready" });
  } catch (e) {
    postMessage({ type: "fatal", message: String(e && e.message || e) });
  }
}
function cleanErrs() {
  const seen = new Set();
  return (sim.getError() || [])
    .map(e => String(e || "").trim())
    .filter(e => e && !/^Note:|can't find the init|spinit|there is no circuit loaded|'remcirc' is ignored|Compatibility modes/i.test(e))
    .filter(e => (seen.has(e) ? false : (seen.add(e), true)));
}
self.onmessage = async (ev) => {
  const msg = ev.data;
  if (msg.type === "init") { if (msg.wasm) globalThis.__SPICE_WASM__ = new Uint8Array(msg.wasm); init(); return; }
  if (msg.type !== "run" || !sim) return;
  const t0 = performance.now();
  pending = msg.id;
  clearInterval(watch);
  // ngspice can exit() on malformed input; the promise then never settles. Detect it.
  watch = setInterval(() => {
    const info = sim.getInfo() || "";
    if (pending === msg.id && /fatal error in ngspice/i.test(info)) {
      clearInterval(watch); pending = null;
      const tail = info.split("\n").map(s => s.trim()).filter(Boolean).slice(-6);
      postMessage({ type: "result", id: msg.id, result: null, fatal: true, errors: tail, info, ms: performance.now() - t0 });
    }
  }, 300);
  try {
    // a run that aborts writes no output: without this the engine would read back the previous run's file as if it were the new result
    { const m = sim.spiceModule || (sim.__getSpiceModuleForTests && sim.__getSpiceModuleForTests()); if (m && m.FS) m.FS.writeFile("out.raw", "Title: no result\nFlags: real\nNo. Variables: 1\nNo. Points: 0\nVariables:\n\t0\tnone\tnotype\nBinary:\n"); }
    sim.setNetList(msg.netlist);
    const noise = /^\s*\.noise\b/im.test(msg.netlist);
    sim.commandList = noise
      ? [" ", "set ngbehavior=ltpsa", "source test.cir", "destroy all", "run", "setplot noise1", "write out.raw"]
      : [" ", "set ngbehavior=ltpsa", "source test.cir", "destroy all", "run", "write out.raw"];
    const r = await sim.runSim();
    clearInterval(watch);
    if (pending !== msg.id) return;
    pending = null;
    let out = null;
    if (r && r.data && r.data.length && r.numPoints > 0) {
      out = {
        dataType: r.dataType, names: r.variableNames, numPoints: r.numPoints,
        cols: r.data.map(d => {
          if (r.dataType === "complex") {
            const re = new Float64Array(d.values.length), im = new Float64Array(d.values.length);
            d.values.forEach((v, i) => { re[i] = v.real; im[i] = v.img; });
            return { name: d.name, re, im };
          }
          return { name: d.name, re: Float64Array.from(d.values) };
        })
      };
    }
    postMessage({ type: "result", id: msg.id, result: out, errors: cleanErrs(), info: sim.getInfo(), ms: performance.now() - t0 });
  } catch (e) {
    clearInterval(watch); pending = null;
    postMessage({ type: "result", id: msg.id, result: null, errors: [String(e && e.message || e)], info: sim ? sim.getInfo() : "", ms: performance.now() - t0 });
  }
};
if (!self.__WAIT_INIT__) init();
