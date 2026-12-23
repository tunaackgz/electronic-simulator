// TunaSimLab — browser circuit simulator (ngspice WASM). Designed by TunaBoy.
// Copyright (c) 2026 TunaBoy (github.com/tunaackgz). All rights reserved.
// Free to use; copying, modifying or redistributing this code is not permitted without written permission.
{
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const G = 10;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const LS = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

// ================================================================ numbers
const MULT = { t: 1e12, g: 1e9, meg: 1e6, k: 1e3, m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15, mil: 25.4e-6 };
const RKM = /^(\d+)(meg|[TtGgKkMmUuNnPpFfRr])(\d+)$/;
const rkm = s => s.replace(RKM, (m, a, u, b) => `${a}.${b}${/^[rR]$/.test(u) ? "" : u === "M" ? "Meg" : u}`);
function parseEng(s) {
  if (typeof s === "number") return s;
  s = normVal(s).toLowerCase();
  const m = s.match(/^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(meg|mil|[tgkmunpf])?/);
  if (!m) return NaN;
  return parseFloat(m[1]) * (MULT[m[2]] || 1);
}
// TINA users type 1M meaning mega; SPICE reads M as milli.
function normVal(s) { s = rkm(String(s ?? "").trim().replace(/µ|μ/g, "u").replace(/Ω|ohm$/i, "")); return s.replace(/^([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)M(?![eE][gG])/, "$1Meg"); }
const SI = [[1e12, "T"], [1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"], [1e-15, "f"]];
function fmtEng(v, unit = "", d = 4) {
  if (v === undefined || v === null || !isFinite(v)) return "—";
  if (v === 0) return "0" + (unit ? " " + unit : "");
  const a = Math.abs(v);
  for (const [m, s] of SI) if (a >= m * 0.99995) return parseFloat((v / m).toPrecision(d)) + " " + s + unit;
  return v.toExponential(2) + " " + unit;
}
const fmtX = (v, kind) => kind === "lspd" ? `${+(+v).toFixed(2)} dBm` : fmtEng(v, kind === "tran" ? "s" : kind === "dc" ? "" : kind === "lspv" ? "V" : "Hz", 4);
const E = s => parseEng(normVal(s));
const gnum = v => String(+(+v).toPrecision(6));
const N = normVal;

// ================================================================ libraries
// generic models of our own, so the basic symbols simulate even without the manufacturers' library
const GENDEV = {
  D_GENERIC: { d: "d", s: "Generic small-signal diode", m: ".model D_GENERIC D(IS=4n RS=0.5 N=1.9 CJO=2p M=0.33 TT=5n BV=100 IBV=100u)" },
  NPN_GENERIC: { d: "npn", s: "Generic small-signal NPN", m: ".model NPN_GENERIC NPN(IS=10f BF=200 VAF=100 IKF=50m BR=3 RB=10 RC=1 CJE=8p CJC=4p TF=0.4n TR=50n)" },
  PNP_GENERIC: { d: "pnp", s: "Generic small-signal PNP", m: ".model PNP_GENERIC PNP(IS=10f BF=180 VAF=80 IKF=50m BR=3 RB=10 RC=1 CJE=9p CJC=5p TF=0.5n TR=50n)" },
  NMOS_GENERIC: { d: "nmos", s: "Generic small-signal N-MOSFET (level 1)", m: ".model NMOS_GENERIC NMOS(LEVEL=1 VTO=1.8 KP=0.1 LAMBDA=0.01 RD=1 RS=1 CGSO=40n CGDO=10n CBD=20p)" },
  PMOS_GENERIC: { d: "pmos", s: "Generic small-signal P-MOSFET (level 1)", m: ".model PMOS_GENERIC PMOS(LEVEL=1 VTO=-1.8 KP=0.05 LAMBDA=0.01 RD=2 RS=2 CGSO=40n CGDO=10n CBD=20p)" },
  NJF_GENERIC: { d: "njf", s: "Generic N-JFET", m: ".model NJF_GENERIC NJF(VTO=-2 BETA=1.5m LAMBDA=0.01 RD=10 RS=10 CGS=4p CGD=2p IS=1f)" },
  PJF_GENERIC: { d: "pjf", s: "Generic P-JFET", m: ".model PJF_GENERIC PJF(VTO=2 BETA=1m LAMBDA=0.01 RD=10 RS=10 CGS=5p CGD=2p IS=1f)" } };
const addGen = m => { Object.entries(GENDEV).forEach(([n, g]) => { if (!m.has(n.toLowerCase())) m.set(n.toLowerCase(), { n, d: g.d, m: g.m, s: g.s, f: "Generic" }); }); return m; };
const GENFOR = { D: "D_GENERIC", Q: "NPN_GENERIC", M: "NMOS_GENERIC", J: "NJF_GENERIC" };
const DIODES = { D1N4148: ".model D1N4148 D(IS=2.52n RS=0.568 N=1.752 CJO=4p M=0.4 TT=20n BV=100 IBV=100u)", DIDEAL: ".model DIDEAL D(IS=1e-14 N=1)" };
let LIB = [], ULIB = [], DEV = new Map();
try { ULIB = JSON.parse(LS.get("spicelab.lib.v1") || "[]"); } catch { ULIB = []; }
const DEVNAME = { npn: "NPN BJT", pnp: "PNP BJT", nmos: "N-channel MOSFET", pmos: "P-channel MOSFET", d: "Diode", njf: "N-channel JFET", pjf: "P-channel JFET" };
const devType = d => (d === "npn" || d === "pnp" ? "Q" : d === "nmos" || d === "pmos" ? "M" : d === "njf" || d === "pjf" ? "J" : "D");
let MODELS = null, modelsP = null, LIBMAP = new Map();
const allLib = () => [...LIB, ...ULIB.filter(u => u.kind !== "model" && u.kind !== "diode" && !LIB.some(b => b.name.toLowerCase() === u.name.toLowerCase()))];
function reindexLib() { LIBMAP = new Map(); allLib().forEach(e => { const k = e.name.toLowerCase(); if (!LIBMAP.has(k)) LIBMAP.set(k, e); }); }
const libGet = n => LIBMAP.get(String(n).toLowerCase());
const saveULib = () => { LS.set("spicelab.lib.v1", JSON.stringify(ULIB)); reindexLib(); };
// model texts of the built-in library are a separate, lazily loaded file
function ensureModels() {
  if (MODELS) return Promise.resolve(MODELS);
  if (!modelsP) modelsP = (libSrc === "bundled" ? loadData("mod-gz", "./models.json", true) : Promise.resolve({})).then(m => (MODELS = m)).catch(e => { modelsP = null; throw e; });
  return modelsP;
}
// ================================================================ parts library pack
// Manufacturer models are not part of the public app (their licences don't allow redistribution). They come either
// bundled with a personal build, or as a library pack (.zip with library.json, models.json, devices.json) that the
// user loads once; it is kept in this browser (IndexedDB).
let libSrc = "none", packInfo = null;
const idb = () => new Promise((res, rej) => { const r = indexedDB.open("tunasimlab", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function kvGet(k) { try { const db = await idb(); return await new Promise((res, rej) => { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); } catch { return undefined; } }
async function kvSet(k, v) { const db = await idb(); await new Promise((res, rej) => { const t = db.transaction("kv", "readwrite"); v === undefined ? t.objectStore("kv").delete(k) : t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
async function unzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), out = new Map();
  let e = buf.byteLength - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a zip file");
  let p = dv.getUint32(e + 16, true); const n = dv.getUint16(e + 10, true);
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("damaged zip");
    const meth = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    if (name.endsWith("/")) continue;
    const ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), raw = u8.subarray(ds, ds + csz);
    if (meth === 0) out.set(name, raw.slice());
    else if (meth === 8) out.set(name, new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()));
  }
  return out;
}
function useLibData(lib, dev, mod) {
  LIB = lib || []; DEV = addGen(new Map((dev || []).map(e => [e.n.toLowerCase(), e]))); if (mod) { MODELS = mod; modelsP = Promise.resolve(mod); }
  reindexLib(); netCache = null; if (doc) { render(); doc.graphs.forEach(g => isShown(g.id) && drawGraph(g.id)); }
}
const libCount = () => LIB.length + DEV.size;
async function importPack(file) {
  let files; try { files = await unzip(await file.arrayBuffer()); } catch (e) { toast(`${file.name}: ${e.message}.`, true); return false; }
  const get = n => { for (const [k, v] of files) if (k.split("/").pop().toLowerCase() === n) return JSON.parse(new TextDecoder().decode(v)); return null; };
  let lib, mod, dev, meta; try { lib = get("library.json"); mod = get("models.json"); dev = get("devices.json"); meta = get("pack.json") || {}; } catch { toast(`${file.name} is damaged.`, true); return false; }
  if (!Array.isArray(lib) || !mod || !Array.isArray(dev)) { toast(`${file.name} is not a TunaSimLab parts library pack.`, true); return false; }
  packInfo = { name: file.name, version: meta.version || "", at: Date.now(), parts: lib.length + dev.length };
  await kvSet("pack", { lib, mod, dev, info: packInfo }); libSrc = "pack"; useLibData(lib, dev, mod);
  toast(`Parts library loaded: ${(lib.length + dev.length).toLocaleString("en")} parts. It stays in this browser.`); return true;
}
function packDialog() {
  const st = libSrc === "bundled" ? `Built into this copy of the app — ${libCount().toLocaleString("en")} parts.` : libSrc === "pack" ? `Loaded from <b>${esc(packInfo?.name || "a pack")}</b>${packInfo?.version ? ` (version ${esc(packInfo.version)})` : ""} — ${libCount().toLocaleString("en")} parts, kept in this browser.` : `<span style="color:var(--bad)">Not loaded.</span> Only the generic parts (R, C, L, sources, ideal op-amp, basic diode and transistors) are available.`;
  openDlg({ title: "Parts library pack", body: `<p style="margin:0 0 10px">${st}</p>
    <div class="drop" id="pkDrop">Drop the library pack (.zip) here or <label style="color:var(--acc);cursor:pointer;text-decoration:underline">browse<input type="file" id="pkFile" accept=".zip" hidden></label></div>
    <p class="note">The pack holds the manufacturers' SPICE models (op-amps, transistors, Coilcraft and Murata parts…). Their licences allow using them in a simulator but not publishing them, so the public app ships without them. Load the pack once; this browser remembers it.</p>`,
    buttons: [...(libSrc === "pack" ? [{ label: "Remove from this browser", cls: "dng", act: async () => { await kvSet("pack", undefined); toast("Library pack removed. Reload the page to finish."); } }] : []), { label: "Close", cls: "pri" }] });
  const go = async f => { if (f && await importPack(f)) closeDlg(); };
  const d = $("#pkDrop", dlg); d.addEventListener("dragover", e => { e.preventDefault(); d.classList.add("over"); }); d.addEventListener("dragleave", () => d.classList.remove("over"));
  d.addEventListener("drop", e => { e.preventDefault(); d.classList.remove("over"); go(e.dataTransfer.files[0]); }); $("#pkFile", dlg).onchange = e => go(e.target.files[0]);
}
const modelText = e => e.model || (e.mk && MODELS ? MODELS[e.mk] : null);
const docNeedsModels = d => !MODELS && (d || doc).parts.some(p => p.t === "lib" && (libGet(p.lib) || {}).mk);
function devGet(n) {
  if (!n) return null; const k = String(n).toLowerCase();
  const u = ULIB.find(e => (e.kind === "model" || e.kind === "diode") && e.name.toLowerCase() === k);
  if (u) return { n: u.name, d: u.dev || "d", m: u.model, v: u.vd ? 1 : 0, f: "user", s: u.desc || "" };
  if (DIODES[String(n).toUpperCase()]) return { n: String(n).toUpperCase(), d: "d", m: DIODES[String(n).toUpperCase()], s: "DIODE" };
  const g = GENDEV[String(n).toUpperCase()]; if (g) return { n: String(n).toUpperCase(), d: g.d, m: g.m, s: g.s, f: "generic" };
  return DEV.get(k) || null;
}
const userDevs = () => ULIB.filter(e => e.kind === "model").map(e => devGet(e.name));
const WL = {
  bjt: new Set("is bf nf vaf va ikf ik ise ne br nr var vb ikr isc nc rb irb rbm re rc cje vje pe mje me tf xtf vtf itf ptf cjc vjc pc mjc mc xcjc tr cjs vjs ps mjs ms xtb eg xti kf af fc tnom nk iss ns".split(" ")),
  d: new Set("is n rs cjo cj0 cj vj pb m mj tt bv ibv nbv eg xti kf af fc tnom ikf ikr isr nr".split(" ")),
  vd: new Set("vto kp phi lambda theta rd rs rg rb cgdmin cgdmax a cgs cjo is n vj m fc tt bv ibv nbv eg xti mtriode ksubthres tnom kf af".split(" ")),
  jfet: new Set("vto beta lambda rd rs cgs cgd pb is b kf af fc tnom n isr nr alpha vk m xti betatce vtotc".split(" ")),
  mos: new Set("level vto kp gamma phi lambda rd rs cbd cbs is pb cgso cgdo cgbo rsh cj mj cjsw mjsw js tox nsub nss nfs tpg xj ld uo ucrit uexp utra vmax neff kf af fc delta theta eta kappa tnom".split(" "))
};
function cleanModel(line) {
  const m = line.match(/^\s*\.model\s+(\S+)\s+([A-Za-z]+)\b(.*)$/i); if (!m) return null;
  const name = m[1], typ = m[2].toLowerCase(), rest = m[3].split(";")[0];
  let dev = { npn: "npn", pnp: "pnp", nmos: "nmos", pmos: "pmos", d: "d", njf: "njf", pjf: "pjf" }[typ];
  if (typ === "vdmos") dev = /\bpchan\b/i.test(rest) ? "pmos" : "nmos";
  if (!dev) return null;
  const wl = dev === "d" ? WL.d : dev === "npn" || dev === "pnp" ? WL.bjt : dev === "njf" || dev === "pjf" ? WL.jfet : typ === "vdmos" ? WL.vd : WL.mos;
  const kept = [...rest.matchAll(/(\w+)\s*=\s*([^\s()]+)/g)].filter(([, k, v]) => wl.has(k.toLowerCase()) && /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?[a-zA-Z]*$/.test(v) && !(k.toLowerCase() === "ksubthres" && parseFloat(v) < 0.01)).map(([, k, v]) => `${k}=${v}`);
  return { n: name, d: dev, v: typ === "vdmos" ? 1 : 0, m: `.model ${name} ${typ === "vdmos" ? "VDMOS" : typ.toUpperCase()}(${kept.join(" ")}${typ === "vdmos" && dev === "pmos" ? " pchan" : ""})` };
}
// SPICE2 POLY(n) controlled sources need XSPICE in this ngspice build: rewrite them as B-sources.
// PSpice passives with a model name (R1 1 2 10 RMOD — only temperature coefficients in practice) are not
// accepted by ngspice inside subcircuits; the simulation runs at TNOM, so the model name is dropped.
const PASSMOD = /^(\s*[RCL]\S*\s+\S+\s+\S+\s+[-+.\d][^\s=]*)\s+([A-Za-z_][\w.]*)\s*$/;
function fixPoly(text) {
  text = text.replace(/\r/g, "").replace(/\n[ \t]*\+/g, " ");
  if (/^\s*[RCL]\S*\s+\S+\s+\S+\s+[-+.\d][^\s=]*\s+[A-Za-z_]/im.test(text)) text = text.split("\n").map(l => l.replace(PASSMOD, "$1")).join("\n");
  if (!/poly\s*\(/i.test(text)) return text;
  return text.split("\n").map(l => {
    const m = l.match(/^\s*([EFGHefgh]\S*)\s+(\S+)\s+(\S+)\s+poly\s*\(\s*(\d+)\s*\)\s*(.*)$/i);
    if (!m) return l;
    const [, name, np, nn, nd, rest] = m, n = +nd, typ = name[0].toUpperCase();
    const t = rest.replace(/[(),]/g, " ").trim().split(/\s+/).filter(Boolean);
    let vars, coefs;
    if (typ === "E" || typ === "G") { vars = []; for (let i = 0; i < n; i++) vars.push(`V(${t[2 * i]},${t[2 * i + 1]})`); coefs = t.slice(2 * n); }
    else { vars = t.slice(0, n).map(v => `I(${v})`); coefs = t.slice(n); }
    const terms = [[]];
    for (let d = 1; terms.length < coefs.length && d < 6; d++) { const rec = (s, acc) => { if (acc.length === d) { terms.push(acc); return; } for (let i = s; i < n; i++) rec(i, [...acc, i]); }; rec(0, []); }
    const parts = coefs.map((c, i) => terms[i] && parseEng(c) !== 0 ? `(${N(c)})${terms[i].map(k => "*" + vars[k]).join("")}` : null).filter(Boolean);
    return `B${name.slice(1)}_${typ} ${np} ${nn} ${typ === "E" || typ === "H" ? "V" : "I"}=${parts.join("+") || "0"}`;
  }).join("\n");
}

// ================================================================ AC source signals
const gx = v => String(+(+v).toPrecision(12));   // full precision: tone frequencies must stay exact multiples of each other
// sawtooth: rise, fall (flyback) and flat-top time; flyback empty = 0.1 % of the period
const sawT = (per, fb) => { const t = String(fb ?? "").trim() ? E(fb) : NaN; if (!(t > 0)) return [per * .998, per * .001, per * .001]; const f = Math.min(t, per * .98), top = per * 1e-4; return [per - f - top, f, top]; };
const TD0 = "-1e-18";                            // AM / FM sources output 0 while time ≤ TD: a tiny negative delay makes t = 0 correct too
const SIG = {
  none: { name: "None (DC + AC small signal only)", f: [["off", "DC value", "0"], ["acm", "AC amplitude", "1"]], sp: () => "", dc: v => v.off, amp: v => E(v.acm) },
  sine: { name: "Sine", f: [["amp", "Amplitude (peak)", "1"], ["off", "DC offset", "0"], ["freq", "Frequency", "1k"], ["phase", "Phase (°)", "0"], ["td", "Delay", "0"], ["damp", "Damping (1/s)", "0"]],
    sp: v => `SIN(${N(v.off)} ${N(v.amp)} ${N(v.freq)} ${N(v.td)} ${N(v.damp)} ${N(v.phase)})`, dc: v => v.off,
    ev: (v, t) => { const td = E(v.td); return E(v.off) + (t < td ? 0 : E(v.amp) * Math.exp(-(t - td) * E(v.damp)) * Math.sin(2 * Math.PI * E(v.freq) * (t - td) + E(v.phase) * Math.PI / 180)); }, per: v => 1 / E(v.freq) },
  square: { name: "Square", f: [["amp", "Amplitude (peak)", "1"], ["off", "DC offset", "0"], ["freq", "Frequency", "1k"], ["duty", "Duty cycle (%)", "50"], ["tr", "Rise time", "1n"], ["tf", "Fall time", "1n"], ["td", "Delay", "0"]],
    pul: v => { const per = 1 / E(v.freq), a = E(v.amp), o = E(v.off), tr = E(v.tr), tf = E(v.tf); return [o - a, o + a, E(v.td), tr, tf, Math.max(per * E(v.duty) / 100 - tr, per * 1e-6), per]; } },
  pulse: { name: "Pulse", f: [["v1", "Initial level", "0"], ["v2", "Pulsed level", "1"], ["td", "Delay", "0"], ["tr", "Rise time", "1n"], ["tf", "Fall time", "1n"], ["pw", "Pulse width", "10n"], ["per", "Period", "20n"]],
    pul: v => [E(v.v1), E(v.v2), E(v.td), E(v.tr), E(v.tf), E(v.pw), E(v.per)] },
  triangle: { name: "Triangle", f: [["amp", "Amplitude (peak)", "1"], ["off", "DC offset", "0"], ["freq", "Frequency", "1k"], ["sym", "Symmetry (% rising)", "50"], ["td", "Delay", "0"]],
    pul: v => { const per = 1 / E(v.freq), s = Math.min(99.8, Math.max(0.2, E(v.sym))) / 100, a = E(v.amp), o = E(v.off), k = 1 - 1e-4; return [o - a, o + a, E(v.td), per * s * k, per * (1 - s) * k, per * 1e-4, per]; } },   // the short flat top keeps the solver from tripping over two breakpoints at the same instant
  saw: { name: "Sawtooth", f: [["amp", "Amplitude (peak)", "1"], ["off", "DC offset", "0"], ["freq", "Frequency", "1k"], ["fb", "Flyback time (empty: 0.1 %)", ""], ["td", "Delay", "0"]],
    pul: v => { const per = 1 / E(v.freq), a = E(v.amp), o = E(v.off); return [o - a, o + a, E(v.td), ...sawT(per, v.fb), per]; } },
  exp: { name: "Exponential (EXP)", f: [["v1", "Initial level", "0"], ["v2", "Target level", "1"], ["td1", "Rise delay", "0"], ["tau1", "Rise time constant", "1u"], ["td2", "Fall delay", "5u"], ["tau2", "Fall time constant", "1u"]],
    sp: v => `EXP(${["v1", "v2", "td1", "tau1", "td2", "tau2"].map(k => N(v[k])).join(" ")})`, dc: v => v.v1,
    ev: (v, t) => { const v1 = E(v.v1), v2 = E(v.v2), td1 = E(v.td1), t1 = E(v.tau1), td2 = E(v.td2), t2 = E(v.tau2); let y = v1; if (t >= td1) y += (v2 - v1) * (1 - Math.exp(-(t - td1) / t1)); if (t >= td2) y += (v1 - v2) * (1 - Math.exp(-(t - td2) / t2)); return y; }, per: v => E(v.td2) + 5 * E(v.tau2) },
  am: { name: "Amplitude modulation (AM)", f: [["va", "Amplitude scale", "1"], ["vo", "Carrier offset", "1"], ["mf", "Modulation frequency", "1k"], ["fc", "Carrier frequency", "20k"], ["td", "Delay", "0"]],
    // ngspice ≥ 42: AM(VO VMO VMA FM FC TD) = VO + (VMO + VMA·sin ωm·t)·sin ωc·t
    sp: v => `AM(0 ${gx(E(v.va) * E(v.vo))} ${N(v.va)} ${N(v.mf)} ${N(v.fc)} ${E(v.td) > 0 ? N(v.td) : TD0})`, dc: () => "0",
    ev: (v, t) => t < E(v.td) ? 0 : E(v.va) * (E(v.vo) + Math.sin(2 * Math.PI * E(v.mf) * (t - E(v.td)))) * Math.sin(2 * Math.PI * E(v.fc) * (t - E(v.td))), per: v => 1 / E(v.mf) },
  fm: { name: "Frequency modulation (FM)", f: [["off", "DC offset", "0"], ["amp", "Amplitude (peak)", "1"], ["fc", "Carrier frequency", "20k"], ["mdi", "Modulation index", "5"], ["fs", "Signal frequency", "1k"]],
    // ngspice ≥ 42: SFFM(VO VA FM MDI FC TD) — the modulating frequency comes first
    sp: v => `SFFM(${["off", "amp", "fs", "mdi", "fc"].map(k => N(v[k])).join(" ")} ${TD0})`, dc: v => v.off,
    ev: (v, t) => E(v.off) + E(v.amp) * Math.sin(2 * Math.PI * E(v.fc) * t + E(v.mdi) * Math.sin(2 * Math.PI * E(v.fs) * t)), per: v => 1 / E(v.fs) },
  pwl: { name: "Piecewise linear (PWL)", f: [["pts", "Points (time value …)", "0 0 1u 1 2u 1 3u 0"], ["rep", "Repeat forever", "no", ["no", "yes"]]],
    sp: v => `PWL(${String(v.pts).trim().split(/[\s,;]+/).map(N).join(" ")})${v.rep === "yes" ? " r=0" : ""}`, dc: v => N(String(v.pts).trim().split(/[\s,;]+/)[1] || "0"),
    ev: (v, t) => { const a = String(v.pts).trim().split(/[\s,;]+/).map(E); const T = a[a.length - 2] || 1; if (v.rep === "yes" && t > T) t = t % T; for (let i = 2; i < a.length; i += 2) if (t <= a[i]) { const t0 = a[i - 2], v0 = a[i - 1]; return v0 + (a[i + 1] - v0) * (t - t0) / ((a[i] - t0) || 1); } return a[a.length - 1]; },
    per: v => { const a = String(v.pts).trim().split(/[\s,;]+/).map(E); return (a[a.length - 2] || 1) * (v.rep === "yes" ? 1 : 0.8); } },
  multi: { name: "Multi-tone (mixer output, two-tone…)", f: [["off", "DC offset", "0"], ["acm", "AC analysis amplitude", "1"]], sp: () => "", dc: v => v.off, amp: v => E(v.acm),
    ev: (v, t) => E(v.off) + mtRows(v).reduce((a, r) => a + (r.on ? mtEv(v, r, t) : 0), 0), per: v => mtSpan(v) / 2 },
  noise: { name: "White noise (TRNOISE)", f: [["na", "RMS amplitude", "10m"], ["nt", "Sample interval", "1n"]],
    sp: v => `TRNOISE(${N(v.na)} ${N(v.nt)} 0 0)`, dc: () => "0", ev: v => (Math.random() * 2 - 1) * 1.7 * E(v.na), per: v => 200 * E(v.nt) }
};
["square", "pulse", "triangle", "saw"].forEach(k => {
  const s = SIG[k];
  s.sp = v => `PULSE(${s.pul(v).map(gnum).join(" ")})`; s.dc = v => gnum(s.pul(v)[0]); s.per = v => s.pul(v)[6];
  s.ev = (v, t) => { const [v1, v2, td, tr, tf, pw, per] = s.pul(v); if (t < td) return v1; let x = (t - td) % per; if (x < tr) return v1 + (v2 - v1) * x / tr; x -= tr; if (x < pw) return v2; x -= pw; if (x < tf) return v2 + (v1 - v2) * x / tf; return v1; };
});
// one amplitude for every analysis: the AC (small-signal) magnitude is the waveform's amplitude
const AMPF = { sine: v => E(v.amp), square: v => E(v.amp), triangle: v => E(v.amp), saw: v => E(v.amp), fm: v => E(v.amp), pulse: v => Math.abs(E(v.v2) - E(v.v1)), exp: v => Math.abs(E(v.v2) - E(v.v1)), am: v => Math.abs(E(v.va) * (1 + Math.abs(E(v.vo)))), noise: v => E(v.na),
  pwl: v => { const a = String(v.pts).trim().split(/[\s,;]+/).map(E).filter((_, i) => i % 2); return a.length ? Math.max(...a) - Math.min(...a) : 0; } };
function acAmp(v) { const s = SIG[v.sig] || SIG.none; const a = s.amp ? s.amp(v) : AMPF[v.sig] ? AMPF[v.sig](v) : 0; return isFinite(a) ? a : 0; }
const acPhase = v => v.sig === "sine" ? (E(v.phase) || 0) : 0;
// ---------------- multi-tone source: rows t1_…, t2_… in the part's values (plain keys, so equations and sweeps work on every field)
const MT_TYPES = [["sine", "Sine"], ["square", "Square"], ["tri", "Triangle"], ["saw", "Sawtooth"], ["am", "AM"], ["fm", "FM"]], MT_MAX = 24;
const MT_KEYS = ["on", "t", "f", "a", "p", "m", "d"];
const mtN = v => Math.max(0, Math.min(MT_MAX, parseInt(v.tn) || 0));
const mtRows = v => Array.from({ length: mtN(v) }, (_, i) => { const r = { i: i + 1 }; MT_KEYS.forEach(k => r[k] = v[`t${i + 1}_${k}`]); r.on = r.on !== "0"; r.t = r.t || "sine"; return r; });
const mtSet = (v, rows) => { Object.keys(v).forEach(k => { if (/^t\d+_/.test(k)) delete v[k]; }); v.tn = String(rows.length); rows.forEach((r, i) => MT_KEYS.forEach(k => v[`t${i + 1}_${k}`] = k === "on" ? (r.on === false || r.on === "0" ? "0" : "1") : String(r[k] ?? ""))); };
const mtDbm = v => v.tunit === "dBm", mtLv = x => parseFloat(String(x).replace(/−/g, "-").replace(/\s*dbm$/i, ""));
const mtDuty = r => r.t === "square" ? Math.min(99, Math.max(1, E(r.d) || 50)) / 100 : 0.5;
const mtFb = r => sawT(1 / E(r.f), r.d)[1] * E(r.f);   // flyback as a fraction of the period
const mtSawC = r => { const q = Math.min(.98, Math.max(1e-6, mtFb(r))); return 2 * Math.sin(Math.PI * q) / (Math.PI ** 2 * q * (1 - q)); };
// peak amplitude → amplitude of the line at the tone's own frequency (what a spectrum analyser shows)
const mtCoef = r => r.t === "square" ? 4 / Math.PI * Math.sin(Math.PI * mtDuty(r)) : r.t === "tri" ? 8 / Math.PI ** 2 : r.t === "saw" ? mtSawC(r) : 1;
// EMF peak of a row; dBm = available power of its fundamental, Vpk² / (8·Rs)
const mtAmp = (v, r) => mtDbm(v) ? Math.sqrt(8 * (E(v.rs) || 0) * 1e-3 * 10 ** (mtLv(r.a) / 10)) / mtCoef(r) : E(r.a);
const mtPh = r => E(r.p) || 0;
function mtEv(v, r, t) {
  const f = E(r.f), a = mtAmp(v, r), w = 2 * Math.PI, ph = mtPh(r) / 360;
  if (r.t === "am") return a * (1 + (E(r.d) || 0) / 100 * Math.sin(w * E(r.m) * t)) * Math.sin(w * (f * t + ph));
  if (r.t === "fm") return a * Math.sin(w * (f * t + ph) + (E(r.d) / E(r.m) || 0) * Math.sin(w * E(r.m) * t));
  if (r.t === "sine") return a * Math.sin(w * (f * t + ph));
  let x = (f * t + ph) % 1; if (x < 0) x += 1;
  return r.t === "square" ? (x < mtDuty(r) ? a : -a) : r.t === "saw" ? (q => x < 1 - q ? a * (2 * x / (1 - q) - 1) : a * (1 - 2 * (x - 1 + q) / q))(mtFb(r)) : a * (x < .5 ? 4 * x - 1 : 3 - 4 * x);
}
function mtBad(v) {   // first problem of the table, or ""
  const rows = mtRows(v), pos = x => E(x) > 0 && isFinite(E(x)); if (!rows.length) return "add at least one tone";
  if (mtDbm(v) && !(E(v.rs) > 0)) return "levels in dBm need an internal resistance Rs (e.g. 50 Ω) — or switch the level unit to V";
  for (const r of rows) { if (!r.on) continue; const n = `tone ${r.i}: `;
    if (!pos(r.f)) return n + `frequency “${r.f}” is not valid`; if (!isFinite(mtDbm(v) ? mtLv(r.a) : E(r.a))) return n + `level “${r.a}” is not valid`;
    if ((r.t === "am" || r.t === "fm") && !pos(r.m)) return n + "enter the modulation frequency"; if ((r.t === "am" || r.t === "fm") && !isFinite(E(r.d))) return n + (r.t === "am" ? "enter the modulation depth (%)" : "enter the peak deviation (Hz)");
    if (r.t === "saw" && String(r.d ?? "").trim() && !(E(r.d) > 0 && E(r.d) < .98 / E(r.f))) return n + `the flyback time must be shorter than the period (${fmtEng(1 / E(r.f), "s", 4)})`; }
  return "";
}
// series string of independent sources: the named one carries DC and AC (so .dc / .noise / AC work as usual), one more per tone
function mtLines(p, a, b, ac) {
  const v = p.v, bad = mtBad(v); if (bad) throw new Error(`${p.ref}: ${bad}.`);
  const nm = spName(p, "V"), src = [`DC ${gx(E(v.off) || 0)}${ac ? ` AC ${gnum(ac)} 0` : ""}`], id = [nm], W = (o, n, w) => { id.push(`${nm}_T${n}`); src.push(`DC 0 ${w}`); };
  mtRows(v).filter(r => r.on).forEach(r => { const f = E(r.f), A = mtAmp(v, r), ph = mtPh(r), T = 1 / f;
    if (r.t === "sine") W(r, r.i, `SIN(0 ${gx(A)} ${gx(f)} 0 0 ${gx(ph)})`);
    else if (r.t === "am") { const m = E(r.d) / 100, fm = E(r.m); W(r, r.i, `SIN(0 ${gx(A)} ${gx(f)} 0 0 ${gx(ph)})`); W(r, r.i + "L", `SIN(0 ${gx(A * m / 2)} ${gx(f - fm)} 0 0 ${gx(ph + 90)})`); W(r, r.i + "U", `SIN(0 ${gx(A * m / 2)} ${gx(f + fm)} 0 0 ${gx(ph - 90)})`); }   // carrier and its two sidebands
    else if (r.t === "fm") W(r, r.i, `SFFM(0 ${gx(A)} ${gx(E(r.m))} ${gx(E(r.d) / E(r.m))} ${gx(f)} ${TD0} 0 ${gx(ph)})`);
    else { const td = -(((ph % 360) + 360) % 360) / 360 * T, e = T / 200, pul = r.t === "square" ? [-A, A, td, e, e, T * mtDuty(r) - e, T] : r.t === "saw" ? [-A, A, td, ...sawT(T, r.d), T] : [-A, A, td, T * .5 * (1 - 1e-4), T * .5 * (1 - 1e-4), T * 1e-4, T];
      W(r, r.i, `PULSE(${pul.map(gx).join(" ")})`); } });
  return id.map((n, i) => `${n} ${i ? `${nm}_M${i}` : a} ${i < id.length - 1 ? `${nm}_M${i + 1}` : b} ${src[i]}`).join("\n");
}
// frequencies a source generates: f = tone and modulation frequencies (they define the common period), hi = highest line that matters
function srcFreqs(v) {
  const P = f => f.filter(x => x > 0 && isFinite(x)), one = f => ({ f: P([f]), hi: f });
  if (v.sig === "multi") { const f = []; let hi = 0; mtRows(v).filter(r => r.on).forEach(r => { const f0 = E(r.f), m = E(r.m), md = r.t === "am" || r.t === "fm"; f.push(f0); if (md) f.push(m); hi = Math.max(hi, f0 + (r.t === "am" ? m : r.t === "fm" ? E(r.d) + m : 0)); }); return { f: P(f), hi }; }
  if (["sine", "square", "triangle", "saw"].includes(v.sig)) return one(E(v.freq));
  if (v.sig === "pulse") return one(1 / E(v.per));
  if (v.sig === "am") return { f: P([E(v.fc), E(v.mf)]), hi: E(v.fc) + E(v.mf) };
  if (v.sig === "fm") return { f: P([E(v.fc), E(v.fs)]), hi: E(v.fc) + (E(v.mdi) + 1) * E(v.fs) };
  return { f: [], hi: 0 };
}
const mtSpan = v => { const f = [...new Set(srcFreqs(v).f)].sort((a, b) => a - b); if (!f.length) return 1; let d = f[0]; for (let i = 1; i < f.length; i++) d = Math.min(d, f[i] - f[i - 1]); return Math.min(2 / d, 60 / f[f.length - 1]); };
const MTDEF = () => { const v = { sig: "multi", off: "0", acm: "1", rs: "50", tunit: "dBm" }; mtSet(v, [{ t: "sine", f: "100M", a: "-10", p: "0" }, { t: "sine", f: "110M", a: "-10", p: "0" }]); return v; };
const mtDesc = (v, r) => `${fmtEng(E(r.f), "Hz", 5)}: ${mtDbm(v) ? `${+mtLv(r.a).toFixed(2)} dBm` : fmtEng(E(r.a), "V", 4)}${r.t === "sine" ? "" : " " + (MT_TYPES.find(t => t[0] === r.t) || ["", ""])[1]}`;
const sigDefaults = () => { const o = {}; Object.values(SIG).forEach(s => s.f.forEach(([k, , d]) => { if (o[k] === undefined) o[k] = d; })); return o; };

// ================================================================ part definitions
const EXTRA_POS = [[20, -30], [20, 30], [-20, -30], [-20, 30]];
const FDA_POS = { inp: [-40, -20], inm: [-40, 20], vocm: [-40, 0], outn: [40, -10], outp: [40, 10], vp: [0, -30], vn: [0, 30], fbn: [20, -30], fbp: [20, 30] };
const AMP_POS = { inp: [-40, 0], out: [40, 0], gnd: [0, 30], vp: [0, -30] };
const symKind = e => e.kind === "comp" ? "opamp" : e.kind;
function libPins(e) {
  if (!e) return [];
  if (e.kind === "bjt" || e.kind === "fet") { const pos = { c: [10, -30], b: [-30, 0], e: [10, 30], d: [10, -30], g: [-30, 0], s: [10, 30] }; let k = 0; return e.pins.map((pin, i) => { const role = Object.keys(e.roles).find(r => e.roles[r] === i && pos[r]); const p = role ? pos[role] : [-20 + 30 * (k++), 30]; return { x: p[0], y: p[1], name: e.pinNames[i] || pin, role: role || "x" }; }); }
  if (isTwoT(e.kind)) return e.pins.map((pin, i) => ({ x: i ? 30 : -30, y: 0, name: e.pinNames[i] || pin, role: "x" }));
  if (e.kind === "amp") { let k = 0; return e.pins.map((pin, i) => { const role = Object.keys(e.roles).find(r => e.roles[r] === i && AMP_POS[r]); const p = role ? AMP_POS[role] : [-20 + 40 * (k++ % 2), 30]; return { x: p[0], y: p[1], name: e.pinNames[i] || pin, role: role || "x" }; }); }
  if (e.kind === "comp") e = { ...e, kind: "opamp" };
  if (e.kind === "opamp" || e.kind === "fda") {
    const pos = e.kind === "fda" ? FDA_POS : { inm: [-40, -10], inp: [-40, 10], out: [40, 0], vp: [0, -30], vn: [0, 30] };
    let k = 0;
    return e.pins.map((pin, i) => {
      const role = Object.keys(e.roles).find(r => e.roles[r] === i && pos[r]);
      const p = role ? pos[role] : (e.kind === "fda" ? [-20, -30 + 60 * (k++ % 2)] : EXTRA_POS[k++] || [40, 20 + 10 * k]);
      return { x: p[0], y: p[1], name: e.pinNames[i] || pin, role: role || "x" };
    });
  }
  const n = e.pins.length, L = Math.ceil(n / 2), R = n - L;
  return e.pins.map((pin, i) => { const left = i < L, j = left ? i : i - L, cnt = left ? L : R; return { x: left ? -40 : 40, y: Math.round(((j - (cnt - 1) / 2) * 20) / G) * G, name: e.pinNames[i] || pin, role: "x" }; });
}
function blockBox(e) { const ys = libPins(e).map(p => p.y); return [-30, Math.min(...ys) - 12, 30, Math.max(...ys) + 12]; }
const TWO = (a, b) => [{ x: -30, y: 0, name: a }, { x: 30, y: 0, name: b }];
const VERT = [{ x: 0, y: -30, name: "+" }, { x: 0, y: 30, name: "−" }];
const spName = (p, L) => (p.ref.toUpperCase().startsWith(L) ? p.ref : L + p.ref).replace(/[^A-Za-z0-9_]/g, "_");
function addDev(ctx, p, kinds) {
  const e = devGet(p.v.model);
  if (!e) throw new Error(`${p.ref}: model “${p.v.model}” not found. ${libSrc === "none" ? "Load your parts library pack (File → Parts library pack…), or use a generic model (NPN_GENERIC, NMOS_GENERIC, D_GENERIC…)." : "Search it in the Parts library or upload the model."}`);
  if (!kinds.includes(e.d)) throw new Error(`${p.ref}: “${e.n}” is a ${DEVNAME[e.d]}; it does not fit this symbol.`);
  ctx.models.set("dev:" + e.n.toLowerCase(), e.m);
  return e;
}
function sigSummary(v) {
  const V = x => fmtEng(E(x), "V", 4), F = x => fmtEng(E(x), "Hz", 4), T = x => fmtEng(E(x), "s", 4), L = [];
  const nm = (SIG[v.sig] || SIG.none).name.split(" (")[0];
  if (v.sig === "none") { L.push(`DC=${V(v.off)}`); if (E(v.acm)) L.push(`AC=${V(v.acm)}`); }
  else if (["sine", "square", "triangle", "saw"].includes(v.sig)) { L.push(nm, `Vpeak=${V(v.amp)}`, `Freq=${F(v.freq)}`); if (E(v.off)) L.push(`Offset=${V(v.off)}`); if (v.sig === "square" && E(v.duty) !== 50) L.push(`Duty=${v.duty} %`); }
  else if (v.sig === "pulse") L.push(nm, `V1=${V(v.v1)}  V2=${V(v.v2)}`, `PW=${T(v.pw)}  Per=${T(v.per)}`);
  else if (v.sig === "exp") L.push("Exp", `V1=${V(v.v1)}  V2=${V(v.v2)}`);
  else if (v.sig === "am") L.push("AM", `Fc=${F(v.fc)}`, `Fm=${F(v.mf)}`);
  else if (v.sig === "fm") L.push("FM", `Fc=${F(v.fc)}`, `Fm=${F(v.fs)}`);
  else if (v.sig === "noise") L.push("Noise", `Vrms=${V(v.na)}`);
  else if (v.sig === "multi") { const on = mtRows(v).filter(r => r.on); L.push(`Multi-tone (${on.length})`, ...on.slice(0, on.length > 6 ? 5 : 6).map(r => mtDesc(v, r))); if (on.length > 6) L.push(`+${on.length - 5} more`); if (E(v.off)) L.push(`Offset=${V(v.off)}`); }
  else L.push(nm);
  if (E(v.rs)) L.push(`Rs=${fmtEng(E(v.rs), "Ω", 4)}`);
  return L.join("\n");
}
const OPAMP_BODY = `<path class="body" d="M-30-30V30L30 0Z"/>`;
const PDEF = {
  R: { name: "Resistor", pre: "R", pins: () => TWO("1", "2"), box: [-30, -8, 30, 8], def: { value: "1k" },
    body: () => `<path class="body" d="M-30 0H-18l3-6 6 12 6-12 6 12 6-12 6 12 3-6H30"/>`, val: p => p.v.value, line: (p, n) => `${spName(p, "R")} ${n[0]} ${n[1]} ${N(p.v.value)}` },
  C: { name: "Capacitor", pre: "C", pins: () => TWO("1", "2"), box: [-30, -11, 30, 11], def: { value: "100n" },
    body: () => `<path class="body" d="M-30 0H-4M-4-10V10M4-10V10M4 0H30"/>`, val: p => p.v.value, line: (p, n) => `${spName(p, "C")} ${n[0]} ${n[1]} ${N(p.v.value)}` },
  L: { name: "Inductor", pre: "L", pins: () => TWO("1", "2"), box: [-30, -8, 30, 8], def: { value: "1u" },
    body: () => `<path class="body" d="M-30 0H-20a5 5 0 0 1 10 0a5 5 0 0 1 10 0a5 5 0 0 1 10 0a5 5 0 0 1 10 0H30"/>`, val: p => p.v.value, line: (p, n) => `${spName(p, "L")} ${n[0]} ${n[1]} ${N(p.v.value)}` },
  D: { name: "Diode", pre: "D", pins: () => TWO("A", "K"), box: [-30, -9, 30, 9], def: { model: "1N4148" },
    body: () => `<path class="body" d="M-30 0H-8M8 0H30M-8-8V8L8 0ZM8-8V8"/>`, val: p => p.v.model, line: (p, n, ctx) => { addDev(ctx, p, ["d"]); return `${spName(p, "D")} ${n[0]} ${n[1]} ${p.v.model}`; } },
  Q: { name: "BJT", pre: "Q", body0: null, pins: () => [{ x: 10, y: -30, name: "C" }, { x: -30, y: 0, name: "B" }, { x: 10, y: 30, name: "E" }], box: [-30, -30, 20, 30], def: { model: "2N3904" },
    body: p => `<circle class="body" r="18"/><path class="body" d="M-30 0H-10M-10-6L10-18V-30M-10 6L10 18V30"/><path class="body" style="stroke-width:3" d="M-10-12V12"/>` + ((devGet(p.v.model) || {}).d === "pnp" ? `<polygon class="fillbody" points="-1,11.4 3.2,18 6.8,12"/>` : `<polygon class="fillbody" points="7,16.2 -0.8,15.6 2.8,9.6"/>`),
    val: p => p.v.model, line: (p, n, ctx) => { addDev(ctx, p, ["npn", "pnp"]); return `${spName(p, "Q")} ${n[0]} ${n[1]} ${n[2]} ${p.v.model}`; } },
  M: { name: "MOSFET", pre: "M", pins: () => [{ x: 10, y: -30, name: "D" }, { x: -30, y: 0, name: "G" }, { x: 10, y: 30, name: "S" }], box: [-30, -30, 20, 30], def: { model: "2N7002" },
    body: p => `<circle class="body" r="18"/><path class="body" d="M-30 0H-12M-12-12V12M-6-14V-6M-6-4V4M-6 6V14M-6-10H10V-30M-6 10H10V30M-6 0H10V10"/>` + ((devGet(p.v.model) || {}).d === "pmos" ? `<polygon class="fillbody" points="4,0 -1,-3 -1,3"/>` : `<polygon class="fillbody" points="-5,0 0,-3 0,3"/>`),
    val: p => p.v.model, line: (p, n, ctx) => { const e = addDev(ctx, p, ["nmos", "pmos"]); return `${spName(p, "M")} ${n[0]} ${n[1]} ${n[2]}${e.v ? "" : " " + n[2]} ${p.v.model}`; } },
  J: { name: "JFET", pre: "J", pins: () => [{ x: 10, y: -30, name: "D" }, { x: -30, y: 0, name: "G" }, { x: 10, y: 30, name: "S" }], box: [-30, -30, 20, 30], def: { model: "2N5457" },
    body: p => `<circle class="body" r="18"/><path class="body" d="M-30 0H-4M-4-12V12M-4-8H10V-30M-4 8H10V30"/>` + ((devGet(p.v.model) || {}).d === "pjf" ? `<polygon class="fillbody" points="-14,0 -9,-3 -9,3"/>` : `<polygon class="fillbody" points="-6,0 -11,-3 -11,3"/>`),
    val: p => p.v.model, line: (p, n, ctx) => { addDev(ctx, p, ["njf", "pjf"]); return `${spName(p, "J")} ${n[0]} ${n[1]} ${n[2]} ${p.v.model}`; } },
  VDC: { name: "DC voltage source", pre: "V", pins: () => VERT, box: [-19, -30, 19, 30], def: { dc: "5", rs: "0" },
    body: () => `<circle class="body" r="18"/><path class="body" d="M0-30V-18M0 18V30M-4-9h8M0-13v8M-4 9h8"/>`, val: p => `${fmtEng(E(p.v.dc), "V", 4)}${E(p.v.rs) ? `\nRs=${fmtEng(E(p.v.rs), "Ω", 4)}` : ""}`,
    line: (p, n) => withRs(p, n, (a, b) => `${spName(p, "V")} ${a} ${b} DC ${N(p.v.dc) || 0}`) },
  VAC: { name: "AC / signal source", pre: "V", pins: () => VERT, box: [-19, -30, 19, 30], def: { sig: "sine", acm: "1", acp: "0", rs: "0", ...sigDefaults() },
    body: p => `<circle class="body" r="18"/><path class="body" d="M0-30V-18M0 18V30M10-24h5M12.5-26.5v5${p && p.v && p.v.sig === "multi" ? "M-11 8H11M-7 8V-3M0 8V-9M7 8V0" : "M-10 0c3.3-9 6.7-9 10 0s6.7 9 10 0"}"/>`, val: p => sigSummary(p.v),
    line: (p, n, ctx) => withRs(p, n, (a, b) => { const v = p.v, s = SIG[v.sig] || SIG.none;
      if (ctx && ctx.ls && ctx.ls.src === p.ref) { const off = v.sig === "sine" ? E(v.off) || 0 : E(s.dc(v)) || 0; return `${spName(p, "V")} ${a} ${b} DC ${gnum(off)} SIN(${gnum(off)} ${gnum(ctx.ls.amp)} ${gnum(ctx.ls.f)})`; }   // large-signal drive
      if (v.sig === "multi") return mtLines(p, a, b, acAmp(v) || (ctx && ctx.ana === "noise" ? 1 : 0));
      let l = `${spName(p, "V")} ${a} ${b} DC ${N(s.dc(v)) || 0}`; let am = acAmp(v); if (!am && ctx && ctx.ana === "noise") am = 1; if (am) l += ` AC ${gnum(am)} ${gnum(acPhase(v))}`; const f = s.sp(v); return f ? l + " " + f : l; }) },
  port: { name: "Port", pre: "PORT", pins: () => [{ x: 0, y: 0, name: "P" }], box: [-38, -10, 0, 10], def: { num: "1", z: "50" },
    body: () => `<path class="body" d="M0 0H-8M-8 0L-15-9H-38V9H-15Z"/><path class="body" d="M-38 9v6M-42 15h8M-40.5 18h5" style="stroke-width:1.4"/>`,
    val: p => `Z=${fmtEng(E(p.v.z) || 50, "Ω", 4)}`,
    line: (p, n, ctx) => { const z = N(p.v.z) || "50", k = parseInt(p.v.num) || 1, nn = `PORT${k}_INT`;
      if (ctx.ana === "ac" && k === ctx.drive) return `VPORT${k} ${nn} 0 DC 0 AC 2\nRPORT${k} ${n[0]} ${nn} ${z}`;
      return `RPORT${k} ${n[0]} 0 ${z}`; } },
  note: { name: "Note", pre: "", pins: () => [], box: [0, 0, 10, 10], def: { text: "Note", size: "12", color: "", bold: "", italic: "", frame: "1", fill: "" } },
  I: { name: "Current source", pre: "I", pins: () => VERT, box: [-19, -30, 19, 30], def: { dc: "1m", acm: "0" },
    body: () => `<circle class="body" r="18"/><path class="body" d="M0-30V-18M0 18V30M0-10V10M-5 4l5 6 5-6"/>`,
    val: p => `${p.v.dc} A${E(p.v.acm) ? ` · AC ${p.v.acm}` : ""}`, line: (p, n) => `${spName(p, "I")} ${n[0]} ${n[1]} DC ${N(p.v.dc) || 0}${E(p.v.acm) ? ` AC ${N(p.v.acm)}` : ""}` },
  gnd: { name: "Ground", pre: "", pins: () => [{ x: 0, y: 0, name: "0" }], box: [-11, -2, 11, 17], def: {}, body: () => `<path class="body" d="M0 0V8M-10 8H10M-6 12H6M-2 16H2"/>` },
  label: { name: "Net label", pre: "", pins: () => [{ x: 0, y: 0, name: "n" }], box: [-10, -20, 10, 0], def: { name: "net" } },
  vprobe: { name: "Voltage probe", pre: "P", pins: () => [{ x: 0, y: 0, name: "p" }], box: [-10, -20, 10, 0], def: {} },
  dprobe: { name: "Differential probe", pre: "PD", pins: () => TWO("+", "−"), box: [-30, -12, 30, 12], def: {},
    body: () => `<path class="body" d="M-30 0H-11M11 0H30"/><circle class="body" r="11"/><path class="body" d="M-5-5L0 5L5-5M-24-9h6M-21-12v6M18-9h6" style="stroke-width:1.5"/>`, val: () => "" },
  iprobe: { name: "Current probe", pre: "A", pins: () => TWO("+", "−"), box: [-30, -12, 30, 12], def: {},
    body: () => `<path class="body" d="M-30 0H-11M11 0H30"/><circle class="body" r="11"/><path class="body" d="M-6 0H6M2-4l4 4-4 4"/>`, val: () => "", line: (p, n) => `VIPRB_${spName(p, "A")} ${n[0]} ${n[1]} DC 0` },
  opamp: { name: "Ideal op-amp", pre: "U", pins: () => [{ x: -40, y: -10, name: "-IN" }, { x: -40, y: 10, name: "+IN" }, { x: 40, y: 0, name: "OUT" }], box: [-40, -30, 40, 30], def: { a0: "100k", gbw: "100M" },
    body: () => OPAMP_BODY + `<path class="body" d="M-40-10H-30M-40 10H-30M30 0H40M-25-10h6M-25 10h6M-22 7v6"/>`, val: p => `GBW ${p.v.gbw}`,
    line: (p, n, ctx) => {
      const A0 = parseEng(p.v.a0) || 1e5, gbw = parseEng(N(p.v.gbw)) || 1e8, R = A0 / 1e-3, fp = gbw / A0, C = 1 / (2 * Math.PI * fp * R), nm = "OPI_" + spName(p, "U");
      ctx.defs.push(`.subckt ${nm} inp inm out\nG1 0 n1 inp inm 1m\nR1 n1 0 ${R.toExponential(4)}\nC1 n1 0 ${C.toExponential(4)}\nE1 out 0 n1 0 1\n.ends ${nm}`);
      return `X${spName(p, "U")} ${n[1]} ${n[0]} ${n[2]} ${nm}`;
    } },
  lib: { name: "Library part", pre: "U", pins: p => libPins(libGet(p.lib)), box: null, def: {}, val: p => p.lib,
    line: (p, n, ctx) => { const e = libGet(p.lib); if (!e) throw new Error(`${p.ref}: “${p.lib}” is not in the library${libSrc === "none" ? " — load your parts library pack (File → Parts library pack…)" : ""}`); if (!ctx.models.has(e.name)) { const t = modelText(e); if (!t) throw new Error(`${p.ref}: the model of ${e.name} is still loading — run again in a moment.`); ctx.models.set(e.name, fixPoly(t)); }
      // parts with a separate time-domain model (Coilcraft "impedance" model) use it for transient, DC and operating point
      return `${xName(p)} ${n.join(" ")} ${e.tsub && !["ac", "noise"].includes(ctx.ana) ? e.tsub : e.subckt}`; } }
};
const NOEL = new Set(["gnd", "label", "vprobe", "dprobe", "note"]);
// series source resistance: V between an internal node and n−, R from n+ to the internal node
function withRs(p, n, mk) { if (!(E(p.v.rs) > 0)) return mk(n[0], n[1]); const int = spName(p, "V") + "_RS"; return `${mk(int, n[1])}\nR${int} ${n[0]} ${int} ${N(p.v.rs)}`; }
const SRC = p => p.t === "VDC" || p.t === "VAC" || p.t === "I";
const isProbe = p => p.t === "vprobe" || p.t === "iprobe" || p.t === "dprobe";
const isVProbe = p => p && (p.t === "vprobe" || p.t === "dprobe");
// the result column a probe reads: v(n) for a voltage probe, vd(a,b) = v(a) − v(b) for a differential probe, a current otherwise
function probeV(p, nt = nets()) {
  const nn = i => nt.nameOf(nt.rootOfPin(p.id, i)).toLowerCase();
  if (p.t === "vprobe") return `v(${nn(0)})`;
  if (p.t === "dprobe") { const a = nn(0), b = nn(1); return b === "0" ? `v(${a})` : `vd(${a},${b})`; }
  return `i(viprb_${spName(p, "A").toLowerCase()})`;
}
// SPICE output expression for .noise: v(a) or v(a,b)
const probeSpice = p => { const v = probeV(p); const m = /^vd\(([^,]+),([^)]+)\)$/.exec(v); return m ? (m[1] === "0" ? null : `v(${m[1]},${m[2]})`) : v; };
function diffCol(get, name) {
  const m = /^vd\(([^,]+),([^)]+)\)$/.exec(name); if (!m) return null;
  const A = m[1] === "0" ? null : get(`v(${m[1]})`), B = m[2] === "0" ? null : get(`v(${m[2]})`);
  if ((m[1] !== "0" && !A) || (m[2] !== "0" && !B)) return null;
  const r = A || B, n = r.re.length, re = new Float64Array(n), cx = (A && A.im) || (B && B.im), im = cx ? new Float64Array(n) : null;
  for (let i = 0; i < n; i++) { re[i] = (A ? A.re[i] : 0) - (B ? B.re[i] : 0); if (im) im[i] = (A && A.im ? A.im[i] : 0) - (B && B.im ? B.im[i] : 0); }
  return { name, re, im };
}
const probeVal = (vals, v) => { const m = /^vd\(([^,]+),([^)]+)\)$/.exec(v); if (!m) return vals.get(v) ?? (v === "v(0)" ? 0 : undefined); const a = m[1] === "0" ? 0 : vals.get(`v(${m[1]})`), b = m[2] === "0" ? 0 : vals.get(`v(${m[2]})`); return a === undefined || b === undefined ? undefined : a - b; };
function partBox(p) {
  if (p.t === "lib") { const e = libGet(p.lib); if (!e) return [-30, -30, 30, 30]; if (e.kind === "bjt" || e.kind === "fet") return [-30, -30, 20, 30]; if (e.kind === "cap") return [-30, -11, 30, 11]; if (isTwoT(e.kind)) return [-30, -8, 30, 8]; if (e.kind === "opamp" || e.kind === "fda" || e.kind === "comp" || e.kind === "amp") return [-40, -30, 40, 30]; const b = blockBox(e); return [-40, b[1], 40, b[3]]; }
  return PDEF[p.t].box;
}
function bjtBody(pnp) { return `<circle class="body" r="18"/><path class="body" d="M-30 0H-10M-10-6L10-18V-30M-10 6L10 18V30"/><path class="body" style="stroke-width:3" d="M-10-12V12"/>` + (pnp ? `<polygon class="fillbody" points="-1,11.4 3.2,18 6.8,12"/>` : `<polygon class="fillbody" points="7,16.2 -0.8,15.6 2.8,9.6"/>`); }
function libBody(e) {
  if (!e) return `<rect class="body" x="-30" y="-30" width="60" height="60" stroke-dasharray="4 3"/><path class="body" d="M-20-20L20 20M20-20L-20 20"/>`;
  const ps = libPins(e);
  if (e.kind === "bjt") return bjtBody(e.d === "pnp");
  if (e.kind === "cap") return PDEF.C.body(); if (e.kind === "ind") return PDEF.L.body();
  if (e.kind === "bead") return `<path class="body" d="M-30 0H-13M13 0H30"/><rect class="body" x="-13" y="-6" width="26" height="12" rx="2"/><path class="body" d="M-7-6v12M7-6v12" style="stroke-width:1.2"/>`;
  if (e.kind === "amp") {
    let d = "M-30-25V25L30 0ZM-40 0H-30M30 0H40";
    const edge = x => 25 - (x + 30) * 25 / 60;
    ps.forEach(q => { if (q.y >= 30) d += `M${q.x} ${edge(q.x)}V${q.y}`; else if (q.y <= -30) d += `M${q.x} ${-edge(q.x)}V${q.y}`; });
    return `<path class="body" d="${d}"/>`;
  }
  if (e.kind === "opamp" || e.kind === "comp") {
    let d = "M-40-10H-30M-40 10H-30M30 0H40M-25-10h6M-25 10h6M-22 7v6";
    ps.forEach(q => { if (q.role === "vp") d += "M0-15V-30"; else if (q.role === "vn") d += "M0 15V30"; else if (q.role === "x") { const ey = 15 - q.x / 2; d += `M${q.x} ${q.y < 0 ? -ey : ey}V${q.y}`; } });
    return OPAMP_BODY + `<path class="body" d="${d}"/>`;
  }
  if (e.kind === "fda") {
    const edge = x => -30 + (x + 30) * 0.3;  // top edge of the trapezoid at x
    let d = "M-30-30V30L30 12V-12Z";
    ps.forEach(q => {
      if (q.x === -40) d += `M-40 ${q.y}H-30`; else if (q.x === 40) d += `M30 ${q.y}H40`;
      else { const ey = edge(q.x); d += `M${q.x} ${q.y < 0 ? ey : -ey}V${q.y}`; }
    });
    const nm = r => { const q = ps.find(p => p.role === r); return q ? esc(q.name) : ""; };
    return `<path class="body" d="${d}"/><path class="body" d="M-26-20h6M-23-23v6M-26 20h6M16-10h5M16 10h5M18.5 7.5v5"/>` +
      `<text class="pn" x="-26" y="3">${nm("vocm")}</text><text class="pn" x="14" y="-7" text-anchor="end">OUT</text><text class="pn" x="14" y="13" text-anchor="end">OUT</text>`;
  }
  const b = blockBox(e); let d = `M-30 ${b[1]}H30V${b[3]}H-30Z`;
  ps.forEach(q => { d += q.x < 0 ? `M-40 ${q.y}H-30` : `M30 ${q.y}H40`; });
  return `<path class="body" d="${d}"/>`;
}
const partBody = p => p.t === "lib" ? libBody(libGet(p.lib)) : PDEF[p.t].body ? PDEF[p.t].body(p) : "";

// ================================================================ document
let doc, sel = new Set(), undoS = [], redoS = [], uid = 1;
const nid = () => "o" + Date.now().toString(36) + (uid++);
// designator prefix: ferrite beads are FB, other library parts U
// two-terminal library parts: ferrite beads and manufacturers' capacitors / inductors
const isTwoT = k => k === "bead" || k === "cap" || k === "ind";
// part numbers of manufacturer C / L / beads can be hidden, per part or for the whole schematic
const pnShown = p => !p.hidepn && !(doc && doc.hidePN && p.hidepn !== false);
const hasPN = p => p && p.t === "lib" && !!libVal(libGet(p.lib));
function setPN(ids, show) { snap(); doc.parts.forEach(p => { if (ids.includes(p.id) && hasPN(p)) { if (show) { if (doc.hidePN) p.hidepn = false; else delete p.hidepn; } else p.hidepn = true; } }); changed(); }
function libVal(e) {
  if (!e || !isTwoT(e.kind)) return "";
  if (e.val) return e.val;
  const m = /(?:CAP|IND)\s+([\d.]+)\s*([fpnuµm]?)(F|H)/.exec(e.desc || ""); if (m) return `${m[1]} ${m[2]}${m[3]}`;
  const b = /([\d.]+)\s*Ω\s*@\s*([\d.]+\s*[kMG]?Hz)/.exec(e.desc || ""); return b ? `${b[1]} Ω @${b[2].replace(/\s/g, "")}` : "";
}
const refPre = p => { if (p.t !== "lib") return PDEF[p.t].pre; const k = (libGet(p.lib) || {}).kind; return k === "bead" ? "FB" : k === "cap" ? "C" : k === "ind" ? "L" : PDEF[p.t].pre; };
const xName = p => "X" + spName(p, refPre(p) || "U");
function nextRef(pre, taken) {
  let mx = 0; const all = [...doc.parts, ...(taken || [])];
  all.forEach(p => { const m = String(p.ref).match(new RegExp("^" + pre + "(\\d+)$", "i")); if (m) mx = Math.max(mx, +m[1]); });
  return pre + (mx + 1);
}
function mkPart(t, x, y, extra = {}) {
  const p = { id: nid(), t, x, y, rot: 0, mir: false, ref: "", ...extra, v: { ...PDEF[t].def, ...(extra.v || {}) } };
  if (GENFOR[t] && !(extra.v && extra.v.model) && !devGet(p.v.model)) p.v.model = GENFOR[t];   // no library: generic model
  if (PDEF[t].pre && !extra.ref) p.ref = nextRef(refPre(p));
  return p;
}
const ANA = { op: "DC operating point", dc: "DC sweep", tran: "Transient", ac: "AC analysis", noise: "Noise", ls: "Large signal (gain compression)", spec: "Spectrum (FFT)" };
// ---------------- spectrum: one transient, then an FFT over a whole number of periods of every tone (no leakage), or a flat-top window
const SPEC_MAX = 400000;
const SPEC_U = [["dBm", "dBm (power)"], ["dBV", "dBV (rms)"], ["Vpk", "V peak"], ["Vrms", "V rms"]];
function gcdF(fs) { let g = 0; for (const f of fs) { const x = f * 1e3, r = Math.round(x); if (!(r > 0) || Math.abs(x - r) > 1e-6 * Math.max(1, x * 1e-6) || r > 9e15) return 0; let a = g, b = r; while (b) { const t = a % b; a = b; b = t; } g = a; } return g / 1e3; }
const SPEC_W = [["", "Auto"], ["rect", "None (rectangular)"], ["hann", "Hann"], ["hamming", "Hamming"], ["bh", "Blackman-Harris"], ["flat", "Flat-top"]];
const WIN = { rect: [1], hann: [.5, .5], hamming: [.54, .46], bh: [.35875, .48829, .14128, .01168], flat: [0.21557895, 0.41663158, 0.277263158, 0.083578947, 0.006947368] };
const specMan = s => s.mode === "nfs";   // FFT given as size and sampling rate, like an ADC record
// FFT size and sampling rate → length of the record and line spacing
function specNF(s) { const n = Math.round(E(s.n)), fsa = E(s.fsa); return { n, fsa, ok: n >= 8 && n <= 2 ** 20 && fsa > 0 && isFinite(fsa), Tm: n / fsa, df: fsa / n }; }
function specPlan(g, parts = doc.parts) {
  const s = g.set, nm = g.name, man = specMan(s), blank = k => !String(s[k] ?? "").trim(), num = (k, t) => { const v = E(s[k]); if (!(v > 0 && isFinite(v))) throw new Error(`${nm}: invalid ${t}.`); return v; };
  const vac = parts.filter(p => p.t === "VAC" && !p.off), src = vac.map(p => srcFreqs(p.v)), lo1 = Math.min(...vac.flatMap(p => p.v.sig === "multi" ? mtRows(p.v).filter(r => r.on).map(r => E(r.f)) : [srcFreqs(p.v).hi]).filter(f => f > 0)), fs = [...new Set(src.flatMap(x => x.f))].sort((a, b) => a - b), hi = Math.max(0, ...src.map(x => x.hi));
  const ppp = Math.max(20, Math.min(500, parseInt(s.ppp) || 50)), whole = df => fs.length > 0 && fs.every(f => Math.abs(f / df - Math.round(f / df)) < 1e-6 * Math.max(1, f / df * 1e-3)), f0 = gcdF(fs);
  if (man) {
    const q = specNF(s); if (!(q.n >= 8 && q.n <= 2 ** 20)) throw new Error(`${nm}: the FFT size must be 8 … 1048576 points.`); if (!q.ok) throw new Error(`${nm}: enter the sampling rate Fs.`);
    const { n: N, fsa: Fs, Tm, df } = q, coh = whole(df), win = s.win || (coh ? "rect" : "hann"), dl = blank("start") || E(s.start) === 0 ? 0 : num("start", "start delay"), flo = fs[0] || df;
    // the record starts "start delay" after a whole number of common periods of all sources, so it always lands on the same part of the waveform
    const P = f0 > 0 && 1 / f0 <= Math.max(50 * Tm, 100 / flo) ? 1 / f0 : 0, up = t => P ? Math.max(1, Math.ceil(t / P - 1e-9)) * P : t, Tb = up(blank("settle") ? Math.max(20 / flo, Tm) : num("settle", "settling time")), Ts = Tb + dl;
    let dt = Math.min(hi > 0 ? 1 / (ppp * hi) : Infinity, 1 / (4 * Fs)); if ((Ts + Tm) / dt > SPEC_MAX) dt = Math.max(dt, Math.min((Ts + Tm) / SPEC_MAX, hi > 0 ? 1 / (20 * hi) : Infinity, 1 / Fs));
    const steps = Math.ceil((Ts + Tm) / dt); if (steps > 1.5 * SPEC_MAX) throw new Error(`${nm}: ${(steps / 1e6).toPrecision(2)} million time steps would be needed (${fmtEng(Ts + Tm, "s", 3)} at Fs = ${fmtEng(Fs, "Hz", 4)}). Use a lower sampling rate, a smaller FFT or a shorter settling time.`);
    return { df, coh: coh && win === "rect", win, fstop: Math.min(blank("fstop") ? Infinity : num("fstop", "stop frequency"), Fs / 2), dt, Tm, Ts, Tb, dl, shift: P ? Math.max(1, Math.ceil(Tm / P / 4)) * P : 0, steps, fs, N, Fs };
  }
  if (!fs.length && (blank("fstop") || blank("df"))) throw new Error(`${nm}: no source has a repeating signal. Add a sine or multi-tone source, or set the stop frequency and the resolution.`);
  const fstop = blank("fstop") ? (hi > 3 * lo1 ? 1.3 : 3.2) * hi : num("fstop", "stop frequency"), dt = Math.min(hi > 0 ? 1 / (ppp * hi) : Infinity, 1 / (12 * fstop)), flo = fs[0] || fstop / 100;
  const st = Tm => blank("settle") ? Math.max(Tm, 20 / flo) : Math.max(Tm, num("settle", "settling time"));   // at least one window, so the last two can be compared
  const steps = Tm => (st(Tm) + Tm) / dt; let df, coh;
  if (!blank("df")) { df = num("df", "frequency resolution"); coh = whole(df); }
  else { coh = f0 > 0 && steps(1 / f0) <= SPEC_MAX; if (coh) df = f0; else { let d = fs[0]; for (let i = 1; i < fs.length; i++) d = Math.min(d, fs[i] - fs[i - 1]); df = d / 12; } }
  const Tm = 1 / df, n = Math.ceil(steps(Tm)), win = s.win || (coh ? "rect" : "flat");
  if (n > 1.5 * SPEC_MAX) throw new Error(`${nm}: ${(n / 1e6).toPrecision(2)} million time steps would be needed (highest tone ${fmtEng(hi || fstop, "Hz", 4)}, resolution ${fmtEng(df, "Hz", 3)}${blank("settle") ? "" : `, settling ${s.settle}`}). Use rounder tone frequencies, or set a coarser frequency resolution${blank("settle") ? "" : " or a shorter settling time"}.`);
  return { df, coh: coh && win === "rect", win, fstop: Math.max(fstop, df), dt, Tm, Ts: st(Tm), Tb: st(Tm), dl: 0, shift: Tm, steps: n, fs };
}
// solver settings, tried in this order until one gets through: vendor op-amp models often refuse very tight tolerances
const SPEC_OPT = [".options reltol=1e-4 vntol=1e-7", ".options reltol=1e-3 abstol=1e-9 itl4=100", ".options reltol=1e-3 method=gear"];
const specTran = q => `${SPEC_OPT[0]}\n.tran ${q.dt.toExponential(6)} ${(q.Ts + q.Tm).toExponential(12)} ${Math.max(0, q.Ts - q.shift - 4 * q.dt).toExponential(12)} ${q.dt.toExponential(6)}`;
const specSave = map => { const v = new Set(); map.forEach(m => { const d = /^vd\(([^,]+),([^)]+)\)$/.exec(m.v); (d ? [d[1], d[2]].filter(x => x !== "0").map(x => `v(${x})`) : [m.v]).forEach(x => v.add(x)); }); return v.size ? `.save ${[...v].join(" ")}\n` : ""; };
function fft(re, im) {   // in place, radix 2
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) { const h = len >> 1, c = new Float64Array(h), s = new Float64Array(h); for (let k = 0; k < h; k++) { const a = -2 * Math.PI * k / len; c[k] = Math.cos(a); s[k] = Math.sin(a); }
    for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) { const a = i + k, b = a + h, x = re[b] * c[k] - im[b] * s[k], y = re[b] * s[k] + im[b] * c[k]; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } }
}
function dftAny(x) {   // spectrum of a real record of any length (Bluestein when it is not a power of two)
  const n = x.length; if ((n & (n - 1)) === 0) { const re = Float64Array.from(x), im = new Float64Array(n); fft(re, im); return [re, im]; }
  const m = 2 ** Math.ceil(Math.log2(2 * n)), c = new Float64Array(n), d = new Float64Array(n), ar = new Float64Array(m), ai = new Float64Array(m), br = new Float64Array(m), bi = new Float64Array(m);
  for (let k = 0; k < n; k++) { const a = Math.PI * ((k * k) % (2 * n)) / n; c[k] = Math.cos(a); d[k] = Math.sin(a); ar[k] = x[k] * c[k]; ai[k] = -x[k] * d[k]; br[k] = c[k]; bi[k] = d[k]; if (k) { br[m - k] = c[k]; bi[m - k] = d[k]; } }
  fft(ar, ai); fft(br, bi); for (let i = 0; i < m; i++) { const r = ar[i] * br[i] - ai[i] * bi[i], q = ar[i] * bi[i] + ai[i] * br[i]; ar[i] = r; ai[i] = -q; } fft(ar, ai);
  const re = new Float64Array(n), im = new Float64Array(n); for (let k = 0; k < n; k++) { const r = ar[k] / m, q = -ai[k] / m; re[k] = r * c[k] + q * d[k]; im[k] = q * c[k] - r * d[k]; } return [re, im];
}
// amplitude of every bin 0 … fstop over the window that ends at tEnd (bin 0 = DC value)
function specAmp(t, y, q, tEnd) {
  // a given FFT size is sampled exactly at Fs, like an ADC (content above Fs/2 folds back); otherwise up to 8× denser than the simulator's steps
  const n = t.length, N0 = 2 ** Math.ceil(Math.log2(Math.max(64, q.Tm / q.dt))), N = q.N || Math.max(N0, Math.min(N0 * 8, 2 ** 20)), ys = new Float64Array(N), W = WIN[q.win] || WIN.rect, t0 = tEnd - q.Tm, h = q.Tm / N, wf = i => { const c = 2 * Math.PI * i / N; let w = 0; for (let k = 0; k < W.length; k++) w += (k & 1 ? -1 : 1) * W[k] * Math.cos(k * c); return w / W[0]; }; let j = 0, dc = 0;
  for (let i = 0; i < N; i++) { const x = t0 + i * h; while (j < n - 2 && t[j + 1] <= x) j++;
    const k = Math.max(0, Math.min(n - 4, j - 1)), a = t[j + 1] - t[j]; let v;
    // cubic through the simulator's own points; next to a source edge (very uneven steps) linear, so the cubic cannot ring
    const u1 = t[k + 1] - t[k], u3 = t[k + 3] - t[k + 2];
    if (u1 < a * .15 || u3 < a * .15 || u1 > a * 6 || u3 > a * 6) v = y[j] + (y[j + 1] - y[j]) * (x - t[j]) / (a || 1e-30);
    else { v = 0; for (let p = 0; p < 4; p++) { let w = 1; for (let r = 0; r < 4; r++) if (r !== p) w *= (x - t[k + r]) / ((t[k + p] - t[k + r]) || 1e-30); v += w * y[k + p]; } }
    ys[i] = v; dc += v * (W.length > 1 ? wf(i) : 1); }
  dc /= N; if (W.length > 1 || !q.coh) for (let i = 0; i < N; i++) ys[i] = (ys[i] - dc) * (W.length > 1 ? wf(i) : 1);   // DC is taken out first, so it does not leak into the first bins
  else for (let i = 0; i < N; i++) ys[i] -= dc;
  const [re, im] = dftAny(ys), M = Math.min(Math.floor(N / 2), Math.floor(q.fstop / q.df + 1e-6)) + 1, A = new Float64Array(M);
  for (let i = 1; i < M; i++) A[i] = Math.hypot(re[i], im[i]) / N * (2 * i === N ? 1 : 2);
  A[0] = Math.abs(dc); return A;
}
// simulator columns → amplitude spectra, plus a check that the circuit has settled (last window against the one before it)
function specCols(cols, map, q) {
  const get0 = k => cols.find(c => c.name.toLowerCase() === k), get = k => get0(k) || diffCol(get0, k), t = cols[0].re, tE = t[t.length - 1], out = []; let n = 0, drift = 0;
  map.forEach(m => { const c = get(m.v); if (!c || t.length < 8) return; const A = specAmp(t, c.re, q, tE), B = q.shift ? specAmp(t, c.re, q, tE - q.shift) : A; n = A.length; let mx = 0; for (let i = 1; i < n; i++) mx = Math.max(mx, A[i]);
    if (mx > 1e-9) for (let i = 1; i < n; i++) if (A[i] > mx * 1e-2 && (q.coh || (A[i] >= A[i - 1] && A[i] >= (A[i + 1] || 0)))) drift = Math.max(drift, Math.abs(20 * Math.log10((B[i] || 1e-30) / A[i])));
    out.push({ name: m.v, re: A }); });
  const x = new Float64Array(n); for (let i = 0; i < n; i++) x[i] = i * q.df; x.snap = true;   // snap: values exist only at the bins
  return { x, cols: [{ name: "frequency", re: x }, ...out], drift };
}
const specUnit = (u, cur) => ({ dBm: "dBm", dBV: cur ? "dBA" : "dBV", Vpk: cur ? "A" : "V", Vrms: cur ? "A" : "V" })[u] || "dBm";
function specY(g, A, isI) {   // peak amplitudes → display unit
  const u = g.set.unit || "dBm", rl = E(g.set.rl) || 50, n = A.length, y = new Float64Array(n);
  for (let i = 0; i < n; i++) { const r2 = A[i] * A[i] * (i ? .5 : 1); y[i] = u === "dBm" ? 10 * Math.log10(Math.max(isI ? r2 * rl : r2 / rl, 1e-40) / 1e-3) : u === "dBV" ? 10 * Math.log10(Math.max(r2, 1e-40)) : u === "Vpk" ? A[i] : Math.sqrt(r2); }
  if (g.set.dc !== "1") y[0] = NaN;
  return y;
}
const specDb = g => !/^V/.test(g.set.unit || "dBm"), specDyn = g => Math.max(10, Math.min(250, parseFloat(g.set.dyn) || 90));
// spectral lines of a trace in view, strongest first
function specPeaks(s, pv, g, max = 40) {
  const x = s.run.x, y = s.y, coh = s.run.coh !== false, db = specDb(g), nb = { flat: 4, bh: 3 }[(s.run.plan || {}).win] || 2, out = []; let mx = -Infinity; if (!y) return out;
  for (let i = 0; i < x.length; i++) if (isFinite(y[i]) && y[i] > mx) mx = y[i];
  const th = db ? mx - Math.min(90, specDyn(g)) : mx * 10 ** (-60 / 20);
  for (let i = 0; i < x.length; i++) { if (!isFinite(y[i]) || y[i] < th || x[i] < pv.x0 - 1e-9 || x[i] > pv.x1 * (1 + 1e-12)) continue; if (!coh) { let top = true; for (let d = 1; d <= nb && top; d++) if (y[i - d] > y[i] || y[i + d] >= y[i]) top = false; if (!top) continue; } out.push({ x: x[i], y: y[i], i }); }
  return out.sort((a, b) => b.y - a.y).slice(0, max);
}
// markers sit on a spectral line: strongest bin within a few pixels
function specSnap(gm, X, ss) {
  if (gm.k !== "spec") return X; const px = gm.fx(X); let best = X, by = -Infinity, near = X, nd = Infinity;
  ss.forEach(s => { const xs = s.run.x, y = s.y; if (!y) return; const df = xs[1] - xs[0], i0 = Math.max(0, Math.floor(gm.ix(px - 7) / df)), i1 = Math.min(xs.length - 1, Math.ceil(gm.ix(px + 7) / df)), c = Math.max(0, Math.min(xs.length - 1, Math.round(X / df))); if (Math.abs(xs[c] - X) < nd) { nd = Math.abs(xs[c] - X); near = xs[c]; } for (let i = i0; i <= i1; i++) if (Math.abs(gm.fx(xs[i]) - px) <= 7 && isFinite(y[i]) && y[i] > by) { by = y[i]; best = xs[i]; } });
  return by > -Infinity ? best : near;
}
// ---------------- large signal: a transient per sweep point, fundamental and harmonics by an exact DFT over whole periods
function lsDefaults(srcs, vps) {
  const vac = srcs.find(p => p.t === "VAC"), out = vps.find(p => /out/i.test(p.ref)) || vps[vps.length - 1], inp = vps.find(p => /^in/i.test(p.ref) && p !== out);
  const rs = vac && E(vac.v.rs) > 0;
  return { src: vac ? vac.ref : "", out: out ? out.id : "", inp: inp ? inp.id : "", mode: "pwr", unit: rs ? "dBm" : "V",
    f0: "10M", start: rs ? "-30" : "10m", stop: rs ? "10" : "1", step: "1", npts: "31",
    fstart: "1M", fstop: "1G", ppd: "10", lvl: rs ? "-10" : "100m", rl: "50", settle: "10", meas: "4", ppp: "100" };
}
const lsRs = g => { const p = srcPart(g.set.src); return p ? E(p.v.rs) || 0 : 0; };
// sweep points: x (axis value), amp (source EMF amplitude, V peak), f (Hz)
function lsPoints(g) {
  const s = g.set, rs = lsRs(g), dbm = s.unit === "dBm";
  if (dbm && !(rs > 0)) throw new Error(`${g.name}: an input level in dBm needs the source's internal resistance Rs (e.g. 50 Ω) — or switch the unit to V.`);
  const amp = v => dbm ? Math.sqrt(8 * rs * 1e-3 * 10 ** (v / 10)) : v;   // dBm = available power Vpk²/(8·Rs)
  const lv = v => dbm ? parseFloat(String(v).replace(/dbm$/i, "")) : E(v);
  if (s.mode === "freq") {
    const a = E(s.fstart), b = E(s.fstop), n = Math.max(1, parseInt(s.ppd) || 10), L = lv(s.lvl);
    if (!(a > 0 && b > a)) throw new Error(`${g.name}: invalid frequency range.`); if (!isFinite(L) || (!dbm && L <= 0)) throw new Error(`${g.name}: invalid input level.`);
    const m = Math.max(2, Math.round(Math.log10(b / a) * n) + 1); if (m > 300) throw new Error(`${g.name}: ${m} points — at most 300 (use fewer points per decade).`);
    return Array.from({ length: m }, (_, i) => { const f = a * (b / a) ** (i / (m - 1)); return { x: f, amp: amp(L), f }; });
  }
  const f0 = E(s.f0), a = lv(s.start), b = lv(s.stop); if (!(f0 > 0)) throw new Error(`${g.name}: invalid frequency.`); if (!isFinite(a) || !isFinite(b) || b <= a) throw new Error(`${g.name}: invalid level range (stop must be above start).`);
  if (!dbm && a <= 0) throw new Error(`${g.name}: amplitudes must be above 0 V.`);
  let xs; const st = dbm ? parseFloat(s.step) : NaN;
  if (dbm) { if (!(st > 0)) throw new Error(`${g.name}: invalid step.`); xs = []; for (let v = a; v <= b + st * 1e-6; v += st) xs.push(+v.toFixed(6)); }
  else { const n = Math.max(2, parseInt(s.npts) || 31); xs = Array.from({ length: n }, (_, i) => a * (b / a) ** (i / (n - 1))); }
  if (xs.length > 300) throw new Error(`${g.name}: ${xs.length} points — at most 300 (use a larger step).`);
  return xs.map(x => ({ x, amp: amp(x), f: f0 }));
}
function lsTran(g) {
  const s = g.set, pt = g._ls || lsPoints(g)[0], T = 1 / pt.f, nS = Math.max(1, parseInt(s.settle) || 10), nM = Math.max(1, parseInt(s.meas) || 4), ppp = Math.max(16, Math.min(1000, parseInt(s.ppp) || 100)), dt = T / ppp;
  return `.options reltol=1e-6 vntol=1e-9\n.tran ${dt.toExponential(6)} ${((nS + nM) * T).toExponential(9)} ${(nS * T - 2 * dt).toExponential(9)} ${dt.toExponential(6)}`;
}
const lsEnd = (g, pt) => (Math.max(1, parseInt(g.set.settle) || 10) + Math.max(1, parseInt(g.set.meas) || 4)) / pt.f;
// fundamental [re, im], H2, H3 and DC of the last nM whole periods (uniform resample, so the DFT bins fall exactly on the harmonics)
function lsHarm(t, y, f, nM, ppp) {
  const T = 1 / f, t1 = t[t.length - 1], t0 = t1 - nM * T, N = nM * ppp, dt = nM * T / N, out = [];
  // 4-point (cubic) Lagrange interpolation on the simulator's own time points: error ~ (ω·dt)⁴, far below the harmonics of interest
  let j = 0; const n = t.length, at = x => { while (j < n - 2 && t[j + 1] < x) j++; const k = Math.max(0, Math.min(n - 4, j - 1)); let v = 0;
    for (let a = 0; a < 4; a++) { let w = 1; for (let b = 0; b < 4; b++) if (b !== a) w *= (x - t[k + b]) / ((t[k + a] - t[k + b]) || 1e-30); v += w * y[k + a]; } return v; };
  const ys = new Float64Array(N); for (let i = 0; i < N; i++) ys[i] = at(t0 + i * dt);
  for (const h of [1, 2, 3]) { let re = 0, im = 0; for (let i = 0; i < N; i++) { const ph = 2 * Math.PI * h * nM * i / N; re += ys[i] * Math.cos(ph); im -= ys[i] * Math.sin(ph); } out.push([2 * re / N, 2 * im / N]); }
  let dc = 0; for (let i = 0; i < N; i++) dc += ys[i]; out.push(dc / N);
  return out;
}
function newGraph(ana, name) {
  const srcs = doc ? doc.parts.filter(SRC) : [], vps = doc ? doc.parts.filter(isVProbe) : [];
  const n = doc ? doc.graphs.filter(g => g.ana === ana).length + 1 : 1;
  return {
    id: nid(), ana, name: name || `${ana === "ls" ? "Large signal" : ana === "spec" ? "Spectrum" : ANA[ana].replace(" analysis", "")} ${n}`,
    set: { ls: lsDefaults(srcs, vps), tran: { tstop: "1m", tmax: "" }, ac: { fstart: "1", fstop: "100M", ppd: "50" }, dc: { src: srcs[0]?.ref || "", start: "0", stop: "5", step: "10m" }, spec: { mode: "auto", n: "1024", fsa: "10M", win: "", start: "", fstop: "", df: "", settle: "", ppp: "50", unit: "dBm", rl: "50", dyn: "90", dc: "", lab: "1" }, noise: { src: (srcs.find(p => p.t === "VAC") || srcs[0])?.ref || "", out: vps[vps.length - 1]?.id || "", fstart: "10", fstop: "100M", ppd: "20", temp: "16.85", nfrs: "", nout: "" } }[ana] || {},
    probes: ana === "noise" || ana === "op" || ana === "ls" ? [] : doc ? doc.parts.filter(isProbe).map(p => p.id) : [],
    sp: ana === "ac" && doc ? (n => n >= 2 ? ["S11", "S21"] : n === 1 ? ["S11"] : [])(doc.parts.filter(p => p.t === "port").length) : [],
    ref: "", disp: "dbphase", hidden: ana === "ls" ? ["ph"] : [], cur: [], ui: {}, multi: { mode: "off", step: { pid: "", key: "value", vals: "" }, mc: { n: "30", dist: "gauss" } }
  };
}
function demoDoc() {
  const d = { v: 4, parts: [], wires: [], graphs: [], layout: { mode: "l1", panes: ["sch"], focus: 0 } };
  const P = (t, x, y, o = {}) => { const p = { id: nid(), t, x, y, rot: 0, mir: false, ref: "", ...o, v: { ...PDEF[t].def, ...(o.v || {}) } }; d.parts.push(p); return p; };
  P("lib", 400, 200, { ref: "U1", lib: "LMH6629" });
  P("VAC", 200, 270, { ref: "VIN", v: { sig: "pulse", v1: "0", v2: "50m", td: "1n", tr: "0.5n", tf: "0.5n", pw: "10n", per: "30n", rs: "50" } });
  P("gnd", 200, 300); const rt = P("R", 320, 240, { ref: "RT", rot: 1, v: { value: "50" } }); P("gnd", 320, 270);
  P("R", 290, 150, { ref: "RG", rot: 1, v: { value: "27.4" } }); P("gnd", 290, 180); P("R", 390, 120, { ref: "RF", v: { value: "249" } });
  P("R", 520, 230, { ref: "RL", rot: 1, v: { value: "100" } }); P("gnd", 520, 260);
  P("label", 320, 210, { v: { name: "inp" } }); P("label", 480, 200, { v: { name: "out" } }); P("label", 400, 170, { v: { name: "VP" } }); P("label", 440, 150, { v: { name: "VP" } }); P("label", 400, 250, { v: { name: "VN" } });
  P("VDC", 620, 130, { ref: "VS1", v: { dc: "2.5" } }); P("label", 620, 100, { v: { name: "VP" } }); P("gnd", 620, 160);
  P("VDC", 740, 130, { ref: "VS2", v: { dc: "-2.5" } }); P("label", 740, 100, { v: { name: "VN" } }); P("gnd", 740, 160);
  const pin = P("vprobe", 280, 210, { ref: "In", v: { ox: -38, oy: 10 } }), pout = P("vprobe", 500, 200, { ref: "Out", v: { ox: 8, oy: -24 } });
  const W = (...pts) => d.wires.push({ id: nid(), pts });
  W([200, 240], [200, 210], [280, 210]); W([280, 210], [360, 210]); W([360, 190], [340, 190], [340, 120], [360, 120]); W([290, 120], [340, 120]);
  W([420, 120], [460, 120], [460, 200]); W([440, 200], [520, 200]); W([420, 170], [420, 150], [440, 150]); W([400, 230], [400, 250]);
  const save = doc; doc = d;
  const g1 = newGraph("ac", "AC gain"); g1.set = { fstart: "1M", fstop: "3G", ppd: "50" }; g1.probes = [pout.id]; g1.ref = pin.id;
  const g2 = newGraph("tran", "Pulse response"); g2.set = { tstop: "30n", tmax: "" }; g2.probes = [pin.id, pout.id];
  const g3 = newGraph("noise", "Noise figure"); g3.set = { src: "VIN", out: pout.id, fstart: "1k", fstop: "1G", ppd: "20", temp: "16.85", nfrs: "", nout: "nf" };
  g3.multi = { mode: "step", step: { pid: rt.id, key: "value", vals: "50 200" }, mc: { n: "30", dist: "gauss" } };
  const g4 = newGraph("ls", "Large signal (P1dB)"); g4.set = { ...g4.set, src: "VIN", out: pout.id, inp: pin.id, mode: "pwr", unit: "dBm", f0: "10M", start: "-30", stop: "10", step: "2" };
  doc = save; d.graphs = [g1, g2, g3, g4];
  return d;
}
const emptyDoc = () => ({ v: 4, parts: [], wires: [], graphs: [], layout: { mode: "l1", panes: ["sch"], focus: 0 } });
function migrate(o) {
  if (!o || !o.parts) return null;
  if (o.v === 3 || o.v === 4) { o.v = 4; (o.graphs || []).forEach(g => { g.cur ||= []; g.ui ||= {}; g.hidden ||= []; }); return o; }
  const d = emptyDoc(); d.wires = o.wires || [];
  d.parts = o.parts.map(p => {
    if (p.t !== "V") return p.t === "D" && p.v.model === "D1N4148" ? { ...p, v: { model: "1N4148" } } : p;
    const v = p.v || {};
    if ((v.fn && v.fn !== "none") || parseEng(v.ac)) {
      const nv = { ...PDEF.VAC.def, acm: v.ac || "0" };
      if (v.fn === "sin") Object.assign(nv, { sig: "sine", off: v.s_off, amp: v.s_amp, freq: v.s_f });
      else if (v.fn === "pulse") Object.assign(nv, { sig: "pulse", v1: v.p_v1, v2: v.p_v2, td: v.p_td, tr: v.p_tr, tf: v.p_tf, pw: v.p_pw, per: v.p_per });
      else Object.assign(nv, { sig: "none", off: v.dc || "0" });
      return { ...p, t: "VAC", v: nv };
    }
    return { ...p, t: "VDC", v: { dc: v.dc || "0" } };
  });
  return d;
}
function loadDoc() { try { const s = migrate(JSON.parse(LS.get("spicelab.doc.v1"))); if (s) return s; } catch {} return demoDoc(); }
let saveT = 0;
function persist() { clearTimeout(saveT); saveT = setTimeout(() => LS.set("spicelab.doc.v1", JSON.stringify(doc)), 300); }
function snap() { undoS.push(JSON.stringify({ parts: doc.parts, wires: doc.wires })); if (undoS.length > 200) undoS.shift(); redoS = []; }
function restore(s) { const o = JSON.parse(s); doc.parts = o.parts; doc.wires = o.wires; sel.clear(); changed(); }
function undo() { if (!undoS.length) return; redoS.push(JSON.stringify({ parts: doc.parts, wires: doc.wires })); restore(undoS.pop()); }
function redo() { if (!redoS.length) return; undoS.push(JSON.stringify({ parts: doc.parts, wires: doc.wires })); restore(redoS.pop()); }
let netCache = null;
let circuitRev = 0;
function changed() { tidy(); netCache = null; circuitRev++; persist(); render(); updUndo(); clearTimeout(staleT); staleT = setTimeout(refreshStale, 120); }
// after every schematic edit: recheck every graph's result against the new circuit, at once — visible graphs show the
// “run again” banner, tabs of out-of-date graphs get a dot
let staleT = 0;
function checkStale(g) { const res = RES[g.id]; if (!res || res.failed) return false; if (res.rev !== circuitRev) { try { const v0 = variants(g)[0]; res.stale = buildNetlist(res.dr0 == null ? g : { ...g, _drive: res.dr0 }, v0.mod).txt !== res.nl0; } catch { res.stale = true; } res.rev = circuitRev; } return !!res.stale; }
function refreshStale() {
  if (running) return;
  doc.graphs.forEach(g => { const was = RES[g.id] && RES[g.id].stale, now = checkStale(g); if (isShown(g.id) && was !== now) drawGraph(g.id); });
  renderTabs();
}
function updUndo() { $("#bUndo").disabled = !undoS.length; $("#bRedo").disabled = !redoS.length; }

// ================================================================ geometry
function xf(p, x, y) { if (p.mir) x = -x; for (let k = 0; k < (p.rot & 3); k++) { const t = x; x = -y; y = t; } return [p.x + x, p.y + y]; }
function pinsW(p) { return PDEF[p.t].pins(p).map(q => { const [x, y] = xf(p, q.x, q.y); return { x, y, name: q.name, role: q.role }; }); }
const labelW = n => String(n).length * 7 + 10;
const PDIR = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
function probeGeo(p) {
  const w = String(p.ref).length * 6.8 + 12, h = 15;
  let rx, ry;
  if (p.v && p.v.ox !== undefined && p.v.ox !== null) { rx = p.x + p.v.ox; ry = p.y + p.v.oy; }
  else { const [dx, dy] = PDIR[p.rot & 3], ex = p.x + 8 * dx, ey = p.y + 8 * dy; rx = dx > 0 ? ex : ex - w; ry = dy < 0 ? ey - h : ey; }
  const ex = Math.max(rx, Math.min(p.x, rx + w)), ey = Math.max(ry, Math.min(p.y, ry + h));   // leader ends on the nearest edge point
  return { ex, ey, rx, ry, w, h };
}
// DC power port: a net label (same name = same net) that also feeds its net from an ideal DC source to ground
const isPwr = p => p && p.t === "label" && !!p.v.pwr;
const pwrAuto = dc => { const v = E(dc); return isFinite(v) ? `${v < 0 ? "-" : "+"}${gnum(Math.abs(v))}V` : String(dc || "VCC").toUpperCase(); };
const pwrText = p => p.v.name === pwrAuto(p.v.dc) ? p.v.name : `${p.v.name} = ${p.v.dc}${isFinite(E(p.v.dc)) ? " V" : ""}`;
function labelGeo(p) {
  if (isPwr(p)) {
    const w = labelW(pwrText(p)) - 6, h = 14, r = p.rot & 3, x0 = p.x, y0 = p.y;
    if (r === 0) return { x: x0 - w / 2, y: y0 - 13 - h, w, h, stem: `M${x0} ${y0}v-10`, bar: `M${x0 - 9} ${y0 - 10}h18` };
    if (r === 2) return { x: x0 - w / 2, y: y0 + 13, w, h, stem: `M${x0} ${y0}v10`, bar: `M${x0 - 9} ${y0 + 10}h18` };
    if (r === 1) return { x: x0 + 13, y: y0 - h / 2, w, h, stem: `M${x0} ${y0}h10`, bar: `M${x0 + 10} ${y0 - 9}v18` };
    return { x: x0 - 13 - w, y: y0 - h / 2, w, h, stem: `M${x0} ${y0}h-10`, bar: `M${x0 - 10} ${y0 - 9}v18` };
  }
  const w = labelW(p.v.name), h = 14, r = p.rot & 3;
  const x = r === 1 ? p.x + 6 : r === 3 ? p.x - 6 - w : p.x - w / 2, y = r === 0 ? p.y - 6 - h : r === 2 ? p.y + 6 : p.y - h / 2;
  const sx = r === 1 ? 6 : r === 3 ? -6 : 0, sy = r === 0 ? -6 : r === 2 ? 6 : 0;
  return { x, y, w, h, stem: `M${p.x} ${p.y}l${sx} ${sy}` };
}

// ================================================================ equations (AWR style)
// An equation block holds lines "name = expression". Any part value can then be a name or an expression of names
// (cap, 2*cap, {rf/9}); the netlist gets the numbers. Variables can be swept like part values.
const EQFN = { sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10, log10: Math.log10, sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan, min: Math.min, max: Math.max, pow: Math.pow, db: x => 20 * Math.log10(x) };
const EQK = { pi: Math.PI };
function eqEval(src, vars) {
  const s = String(src).trim().replace(/^\{([\s\S]*)\}$/, "$1"); let i = 0;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const peek = () => { ws(); return s[i]; };
  const fail = m => { throw new Error(m); };
  function atom() {
    const c = peek();
    if (c === "(") { i++; const v = expr(); if (peek() !== ")") fail("missing )"); i++; return v; }
    let m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?(?:meg|mil|[TGMKkmunpfµ])?/i.exec(s.slice(i));
    if (m) { i += m[0].length; const unit = /^[A-Za-zΩ]*/.exec(s.slice(i))[0]; i += unit.length; const v = parseEng(normVal(m[0])); if (!isFinite(v)) fail(`bad number ${m[0]}`); return v; }
    m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
    if (m) { i += m[0].length; const id = m[0].toLowerCase();
      if (peek() === "(") { const f = EQFN[id]; if (!f) fail(`unknown function ${m[0]}`); i++; const args = []; if (peek() !== ")") { args.push(expr()); while (peek() === ",") { i++; args.push(expr()); } } if (peek() !== ")") fail("missing )"); i++; return f(...args); }
      if (vars.has(id)) return vars.get(id); if (id in EQK) return EQK[id]; fail(`unknown name ${m[0]}`); }
    fail(c === undefined ? "incomplete expression" : `unexpected “${c}”`);
  }
  function unary() { const c = peek(); if (c === "-") { i++; return -unary(); } if (c === "+") { i++; return unary(); } const b = atom(); if (peek() === "^") { i++; return b ** unary(); } return b; }
  function term() { let v = unary(); for (;;) { const c = peek(); if (c === "*") { i++; v *= unary(); } else if (c === "/") { i++; v /= unary(); } else return v; } }
  function expr() { let v = term(); for (;;) { const c = peek(); if (c === "+") { i++; v += term(); } else if (c === "-") { i++; v -= term(); } else return v; } }
  if (!s) fail("empty"); const v = expr(); ws(); if (i < s.length) fail(`unexpected “${s[i]}”`); return v;
}
const isEqn = p => p && p.t === "note" && !!p.v.eqn;
const eqLine = l => { const t = String(l).replace(/(\/\/|!).*$/, "").trim(); if (!t) return null; const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/.exec(t); return m ? { raw: m[1], name: m[1].toLowerCase(), expr: m[2].trim() } : { bad: t }; };
function eqTable(parts = doc.parts) {
  const defs = [], errs = [];
  parts.filter(isEqn).forEach(p => String(p.v.text || "").split("\n").forEach(l => { const d = eqLine(l); if (!d) return; if (d.bad) { errs.push(`“${d.bad}” — write name = value`); return; } const ov = p.v["eq:" + d.name]; if (ov !== undefined) d.expr = String(ov); defs.push(d); }));
  const vars = new Map(), seen = new Set(); defs.forEach(d => { if (seen.has(d.name)) errs.push(`${d.raw} is defined twice`); seen.add(d.name); });
  let left = defs.slice();
  while (left.length) { const next = []; left.forEach(d => { try { const v = eqEval(d.expr, vars); if (!isFinite(v)) throw new Error("not a finite number"); vars.set(d.name, v); d.v = v; d.err = null; } catch (e) { d.err = e.message; next.push(d); } }); if (next.length === left.length) break; left = next; }
  left.forEach(d => errs.push(`${d.raw} = ${d.expr}: ${d.err}`));
  return { vars, defs, errs };
}
let eqC = { rev: -2 };
const eqNow = () => { if (eqC.rev !== circuitRev || eqC.doc !== doc) eqC = { rev: circuitRev, doc, t: eqTable() }; return eqC.t; };
const EQSKIP = new Set(["model", "sig", "name", "text", "lib", "pts", "rep", "eqn", "pwr", "color", "fill", "frame", "bold", "italic", "size", "num", "ox", "oy", "tn", "tunit"]);
const plainNum = t => /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?[A-Za-zΩµ]*$/.test(t);
function eqValue(str, vars) {
  const t = String(str ?? "").trim(); if (!t || plainNum(t) || !/[A-Za-z_]/.test(t)) return null;
  const ids = (t.match(/[A-Za-z_][A-Za-z0-9_]*/g) || []).map(x => x.toLowerCase()); if (!ids.some(id => vars.has(id))) return null;
  try { const v = eqEval(t, vars); return isFinite(v) ? v : null; } catch { return null; }
}
function eqSubst(parts, vars) {
  if (!vars.size) return parts;
  return parts.map(p => { if (p.t === "note" || !p.v) return p; let nv = null;
    for (const [k, val] of Object.entries(p.v)) { if (EQSKIP.has(k) || /^t\d+_(t|on)$/.test(k) || typeof val !== "string") continue; const r = eqValue(val, vars); if (r !== null) (nv ||= { ...p.v })[k] = gx(r); }
    return nv ? { ...p, v: nv } : p; });
}
// values that look like a variable but have no equation behind them
function eqMissing(parts, vars) {
  const out = [];
  parts.forEach(p => { if (p.off || !p.v) return; const keys = ["R", "C", "L"].includes(p.t) ? ["value"] : p.t === "VDC" || p.t === "I" || isPwr(p) ? ["dc"] : [];
    keys.forEach(k => { const t = String(p.v[k] ?? "").trim(); if (t && !plainNum(t) && /^[{(]?[A-Za-z_]/.test(t)) { const ids = (t.match(/[A-Za-z_][A-Za-z0-9_]*/g) || []).filter(x => !(x.toLowerCase() in EQFN) && !(x.toLowerCase() in EQK) && !vars.has(x.toLowerCase())); if (ids.length) out.push(`${p.ref || p.v.name}: “${t}” — no equation defines ${ids[0]}. Add an equation block (toolbar) with ${ids[0]} = …`); } }); });
  return out;
}
const eqV = v => { const t = eqNow(); return t.vars.size ? eqSubst([{ t: "VAC", v }], t.vars)[0].v : v; };   // a source's values with the equation variables filled in
const eqShow = p => { const t = eqNow(); return t.vars.size ? eqSubst([p], t.vars)[0] : p; };
function eqnDialog(n) {
  const help = `<div class="note">One variable per line: <code>name = value</code> or an expression — <code>cap = 10n</code>, <code>rf = 249</code>, <code>rg = rf/9</code>, <code>f0 = 1/(2*pi*sqrt(lval*cap))</code>. Then type the name as a part's value (C = <code>cap</code>, or <code>2*cap</code>). Suffixes T G M(eg) k m u n p f; functions sqrt abs exp ln log10 sin cos min max db. <code>//</code> starts a comment. Variables can be swept in an analysis's Parameter sweep.</div>`;
  openDlg({ title: "Equations", body: `<textarea class="code" id="eqT" spellcheck="false" style="min-height:150px;font-size:13px">${esc(n.v.text ?? "")}</textarea><div id="eqP" class="note" style="margin-top:6px"></div>${help}`,
    buttons: [{ label: "Delete", cls: "dng", act: () => { sel = new Set([n.id]); segSel = null; delSel(); } }, { label: "Cancel" },
      { label: "OK", cls: "pri", act: () => { snap(); n.v = { ...n.v, text: $("#eqT", dlg).value }; Object.keys(n.v).forEach(k => { if (k.startsWith("eq:")) delete n.v[k]; }); changed(); doc.graphs.forEach(g => isShown(g.id) && drawGraph(g.id)); } }] });
  const prev = () => { const t = eqTable([...doc.parts.filter(p => isEqn(p) && p.id !== n.id), { ...n, v: { ...n.v, text: $("#eqT", dlg).value } }]);
    $("#eqP", dlg).innerHTML = t.defs.map(d => `<b>${esc(d.raw)}</b> = ${d.err ? `<span style="color:var(--bad)">${esc(d.err)}</span>` : esc(fmtEng(d.v, "", 5))}`).join(" · ") + (t.errs.filter(e => !/: /.test(e) || !t.defs.some(d => e.startsWith(d.raw + " ="))).map(e => `<div style="color:var(--bad)">${esc(e)}</div>`).join("")); };
  $("#eqT", dlg).addEventListener("input", prev); prev(); setTimeout(() => $("#eqT", dlg)?.focus(), 40);
}
function noteLines(p) {
  const lines = String(p.v.text ?? "").split("\n"); if (!isEqn(p)) return lines;
  const t = eqNow(), byName = new Map(t.defs.map(d => [d.name, d]));
  return ["Equations", ...lines.map(l => { const d = eqLine(l); if (!d || d.bad) return l; const e = byName.get(d.name); if (!e) return l; if (e.err) return `${l}   ⚠ ${e.err}`; return plainNum(e.expr) ? l : `${l}   → ${fmtEng(e.v, "", 4)}`; })];
}
function noteGeo(p) {
  const size = +p.v.size || 12, lines = noteLines(p), lh = size * 1.3, wt = p.v.bold ? 600 : 400;
  const w = Math.max(20, ...lines.map(l => twidth(l, size, wt))) + 12, h = lines.length * lh + 8;
  return { x: p.x, y: p.y, w, h, lines, size, lh, wt };
}
function wbox(p) {
  if (p.t === "label") { const g = labelGeo(p); return [Math.min(p.x, g.x) - 2, Math.min(p.y, g.y) - 2, Math.max(p.x, g.x + g.w) + 2, Math.max(p.y, g.y + g.h) + 2]; }
  if (p.t === "note") { const g = noteGeo(p); return [g.x, g.y, g.x + g.w, g.y + g.h]; }
  if (p.t === "vprobe") { const g = probeGeo(p); return [Math.min(p.x, g.rx) - 2, Math.min(p.y, g.ry) - 2, Math.max(p.x, g.rx + g.w) + 2, Math.max(p.y, g.ry + g.h) + 2]; }
  const b = partBox(p), c = [xf(p, b[0], b[1]), xf(p, b[2], b[3])];
  return [Math.min(c[0][0], c[1][0]), Math.min(c[0][1], c[1][1]), Math.max(c[0][0], c[1][0]), Math.max(c[0][1], c[1][1])];
}
const K = (x, y) => x + "," + y;
function onSeg(x, y, a, b) {
  if (a[0] === b[0] && x === a[0]) return y > Math.min(a[1], b[1]) && y < Math.max(a[1], b[1]);
  if (a[1] === b[1] && y === a[1]) return x > Math.min(a[0], b[0]) && x < Math.max(a[0], b[0]);
  return false;
}
function segDist(px, py, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; let t = L ? ((px - a[0]) * dx + (py - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy); }

// ================================================================ connectivity
const sanit = s => String(s || "").trim().replace(/[^A-Za-z0-9_]/g, "_") || "net";
function nets() {
  if (netCache) return netCache;
  const par = new Map();
  const f = k => { let r = k; while (par.has(r) && par.get(r) !== r) r = par.get(r); let c = k; while (par.has(c) && par.get(c) !== r) { const n = par.get(c); par.set(c, r); c = n; } if (!par.has(r)) par.set(r, r); return r; };
  const u = (a, b) => { const ra = f(a), rb = f(b); if (ra !== rb) par.set(ra, rb); };
  const segs = [], deg = new Map(), addDeg = (k, n) => deg.set(k, (deg.get(k) || 0) + n);
  doc.wires.forEach(w => { w.pts.forEach((pt, i) => { u(K(...pt), K(...w.pts[0])); addDeg(K(...pt), i === 0 || i === w.pts.length - 1 ? 1 : 2); }); for (let i = 1; i < w.pts.length; i++) segs.push([w.pts[i - 1], w.pts[i]]); });
  const probe = [];
  doc.parts.forEach(p => pinsW(p).forEach((q, i) => { const k = K(q.x, q.y); u("P:" + p.id + ":" + i, k); probe.push([q.x, q.y, p.t]); if (p.t !== "label" && p.t !== "vprobe") addDeg(k, 1); }));
  doc.wires.forEach(w => { probe.push([...w.pts[0], "w"], [...w.pts[w.pts.length - 1], "w"]); });
  const tj = new Set();
  probe.forEach(([x, y, t]) => segs.forEach(s => { if (onSeg(x, y, s[0], s[1])) { u(K(x, y), K(...s[0])); const k = K(x, y) + "|" + s[0]; if (!tj.has(k) && t !== "label" && t !== "vprobe") { tj.add(k); addDeg(K(x, y), 2); } } }));
  const lbl = new Map(), gnd = new Set(), warn = [];
  doc.parts.forEach(p => {
    const r = f("P:" + p.id + ":0");
    if (p.off) return;
    if (p.t === "gnd") gnd.add(r);
    if (p.t === "label") { const n = sanit(p.v.name); if (/^(0|gnd)$/i.test(n)) gnd.add(r); else { if (!lbl.has(n)) lbl.set(n, []); lbl.get(n).push(r); } }
  });
  lbl.forEach(rs => rs.forEach(r => u(r, rs[0])));
  const gr = [...gnd].map(f); gr.forEach(r => u(r, gr[0]));
  const G0 = gr.length ? f(gr[0]) : null, name = new Map(); if (G0) name.set(G0, "0");
  lbl.forEach((rs, n) => { const r = f(rs[0]); if (r === G0) return; if (name.has(r) && name.get(r) !== n) warn.push(`Two labels on one net: ${name.get(r)} / ${n}`); else name.set(r, n); });
  let auto = 1;
  const nameOf = r => { r = f(r); if (!name.has(r)) { let n; do { n = "N" + String(auto++).padStart(3, "0"); } while ([...name.values()].includes(n)); name.set(r, n); } return name.get(r); };
  const partNodes = {}, pinCount = new Map();
  doc.parts.forEach(p => { if (NOEL.has(p.t)) return; partNodes[p.id] = pinsW(p).map((q, i) => { const r = f("P:" + p.id + ":" + i); pinCount.set(r, (pinCount.get(r) || 0) + 1); return nameOf(r); }); });
  const junc = [...deg].filter(([, n]) => n >= 3).map(([k]) => k.split(",").map(Number));
  netCache = { f, nameOf, partNodes, junc, deg, warn, hasGnd: !!G0, pinCount, rootOfPt: (x, y) => f(K(x, y)), rootOfPin: (id, i) => f("P:" + id + ":" + i) };
  return netCache;
}

// ================================================================ netlist
const srcPart = ref => doc.parts.find(q => SRC(q) && q.ref.toLowerCase() === String(ref).toLowerCase());
const srcElem = p => spName(p, p.t === "I" ? "I" : "V");
function anaLine(g) {
  const s = g.set;
  switch (g.ana) {
    case "op": return ".op";
    case "ls": return lsTran(g);
    case "spec": return g._plan ? specSave(g._smap || []) + specTran(g._plan) : "";
    case "dc": { const p = srcPart(s.src); return `.dc ${p ? srcElem(p) : s.src} ${N(s.start)} ${N(s.stop)} ${N(s.step)}`; }
    case "tran": { const T = E(s.tstop), hi = Math.max(0, ...doc.parts.filter(p => p.t === "VAC" && !p.off && p.v.sig === "multi").map(p => srcFreqs(p.v).hi));   // multi-tone: at least 25 points per period of the highest tone (up to 400 000 points)
      const mt = !s.tmax && hi > 0 && T * hi * 25 > 2000 ? Math.max(1 / (25 * hi), T / SPEC_MAX) : 0;
      return mt ? `.tran ${mt.toExponential(4)} ${N(s.tstop)} 0 ${mt.toExponential(4)}` : `.tran ${(T / 2000).toExponential(3)} ${N(s.tstop)}${s.tmax ? " 0 " + N(s.tmax) : ""}`; }
    case "ac": return `.ac dec ${parseInt(s.ppd) || 50} ${N(s.fstart)} ${N(s.fstop)}`;
    case "noise": { const p = srcPart(s.src), pr = doc.parts.find(q => q.id === s.out); const ov = pr && isVProbe(pr) ? probeSpice(pr) || "v(0)" : "v(0)"; return `${isFinite(E(s.temp)) && String(s.temp ?? "").trim() !== "" ? `.options temp=${gnum(E(s.temp))}\n` : ""}.noise ${ov} ${p ? srcElem(p) : s.src} dec ${parseInt(s.ppd) || 20} ${N(s.fstart)} ${N(s.fstop)}`; }
  }
}
function buildNetlist(g, mod) {
  const saved = doc.parts;
  let ps = mod && Object.keys(mod).length ? saved.map(p => mod[p.id] ? { ...p, v: { ...p.v, ...mod[p.id] } } : p) : saved;
  const eq = eqTable(ps); ps = eqSubst(ps, eq.vars); doc.parts = ps;
  try { const r = buildNetlist0(g); r.errs.unshift(...eq.errs.map(e => `Equations: ${e}`), ...eqMissing(ps, eq.vars)); return r; } finally { doc.parts = saved; }
}
// nodes that have no DC path to ground: ngspice cannot solve those (singular matrix / endless gmin stepping)
function dcFloating(lines) {
  const par = new Map(), f = a => { if (!par.has(a)) par.set(a, a); while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; };
  const u = (a, b) => { const x = f(a), y = f(b); if (x !== y) par.set(x, y); }, all = new Set();
  lines.join("\n").split("\n").forEach(l => {
    l = l.trim(); if (!l || /^[*.+]/.test(l)) return;
    const t = l.split(/\s+/), c = t[0][0].toUpperCase();
    let nodes, conn;
    if ("RLVDBEH".includes(c)) { nodes = t.slice(1, 3); conn = nodes; }
    else if (c === "C" || c === "I" || c === "G" || c === "F") { nodes = t.slice(1, 3); conn = []; }
    else if (c === "Q" || c === "J") { nodes = t.slice(1, 4); conn = nodes; }
    else if (c === "M") { nodes = t.slice(1, 5); conn = [nodes[0], nodes[2], nodes[3]].filter(Boolean); }
    else if (c === "X") { const k = t.findIndex((x, i) => i > 0 && (/=/.test(x) || /^params:/i.test(x))); nodes = t.slice(1, (k > 0 ? k : t.length) - 1); conn = nodes; }
    else return;
    nodes.forEach(n => { all.add(n.toLowerCase()); f(n.toLowerCase()); });
    for (let i = 1; i < conn.length; i++) u(conn[0].toLowerCase(), conn[i].toLowerCase());
  });
  if (!all.has("0")) return [];
  const g0 = f("0"); return [...all].filter(n => f(n) !== g0);
}
function buildNetlist0(g) {
  const nt = nets(), ctx = { defs: [], models: new Map(), ana: g.ana, ls: g.ana === "ls" ? { src: g.set.src, ...(g._ls || (() => { try { return lsPoints(g)[0]; } catch { return { amp: 0, f: 1e6 }; } })()) } : null, drive: g._drive != null ? g._drive : (parseInt((g.set || {}).drive) || 1) }, lines = [], errs = [];
  const parts = doc.parts.filter(p => !NOEL.has(p.t) && !p.off), offs = doc.parts.filter(p => p.off && !NOEL.has(p.t));
  if (!parts.length) errs.push(offs.length ? "Every part is disabled." : "The schematic is empty.");
  if (offs.length) lines.push(`* disabled (left out): ${offs.map(p => p.ref || p.t).join(", ")}`);
  [g.set && g.set.src].filter(Boolean).forEach(r => { const p = srcPart(r); if (p && p.off && (g.ana === "noise" || g.ana === "dc")) errs.push(`${p.ref} is disabled — enable it (right-click → Enable) or choose another source.`); });
  if (!nt.hasGnd && parts.length && !parts.some(p => p.t === "port")) errs.push(doc.parts.some(p => p.t === "gnd" && p.off) ? "No ground in the circuit: the ground symbol is disabled." : "No ground in the circuit. Add a ground symbol from the toolbar.");
  parts.forEach(p => { try { lines.push(PDEF[p.t].line(p, nt.partNodes[p.id], ctx)); } catch (e) { errs.push(e.message); } });
  { const pw = new Map();   // power ports: one ideal DC source per supply net
    doc.parts.filter(p => isPwr(p) && !p.off).forEach(p => {
      const node = nt.nameOf(nt.rootOfPin(p.id, 0)), v = E(p.v.dc);
      if (!isFinite(v)) { errs.push(`Power port ${p.v.name}: DC voltage “${p.v.dc}” is not a number.`); return; }
      if (node === "0") { errs.push(`Power port ${p.v.name} is connected to ground.`); return; }
      if (pw.has(node)) { if (Math.abs(pw.get(node).v - v) > 1e-12 * Math.max(1, Math.abs(v))) errs.push(`Power ports on one net disagree: ${pw.get(node).name} = ${gnum(pw.get(node).v)} V, ${p.v.name} = ${gnum(v)} V.`); return; }
      pw.set(node, { v, name: p.v.name });
    });
    if (pw.size) lines.push("* power ports");
    pw.forEach((o, node) => lines.push(`VPWR_${node.replace(/[^A-Za-z0-9_]/g, "_")} ${node} 0 DC ${gnum(o.v)}`)); }
  const refs = new Set();
  parts.forEach(p => { const r = (p.t === "lib" ? xName(p) : p.t === "opamp" ? "X" + spName(p, "U") : p.t === "iprobe" ? "VIPRB_" + spName(p, "A") : p.t === "port" ? "PORT" + (parseInt(p.v.num) || 1) : spName(p, PDEF[p.t].pre)).toUpperCase(); if (refs.has(r)) errs.push(p.t === "port" ? `Two ports with number ${p.v.num}` : `Duplicate name: ${p.ref}`); refs.add(r); });
  const pn = new Set(); doc.parts.filter(isProbe).forEach(p => { if (pn.has(p.ref)) errs.push(`Two probes share the name ${p.ref}`); pn.add(p.ref); });
  if (g.ana === "noise") { if (!srcPart(g.set.src)) errs.push("Noise analysis: choose an input source."); if (!doc.parts.some(q => q.id === g.set.out && isVProbe(q))) errs.push("Noise analysis: choose an output probe."); }
  if (g.ana === "dc" && !srcPart(g.set.src)) errs.push(`DC sweep source “${g.set.src}” is not in the schematic.`);
  const warns = [...nt.warn];
  nt.pinCount.forEach((n, r) => { if (n === 1 && nt.nameOf(r) !== "0") warns.push(`Net ${nt.nameOf(r)} has a single connection (floating pin?)`); });
  const fl = dcFloating(lines); if (fl.length) { lines.push("* nodes with no DC path to ground (floating pins / capacitor-only nets): 1 TΩ to ground keeps the matrix solvable", ...fl.map((n, i) => `RFLT${i} ${n} 0 1e12`)); warns.push(`No DC path to ground: ${fl.join(", ")} (tied to ground through 1 TΩ)`); }
  if (g.ana === "spec") { try { const tm = traceMap(g); g = { ...g, _plan: specPlan(g), _smap: tm.map }; } catch (e) { errs.push(e.message); } }
  if (g.ana === "tran" && !g.set.tmax) doc.parts.filter(p => p.t === "VAC" && !p.off && p.v.sig === "multi").forEach(p => { const hi = srcFreqs(p.v).hi, n = E(g.set.tstop) * hi; if (n * 10 > SPEC_MAX) warns.push(`${p.ref}: ${Math.round(n).toLocaleString("en-US")} periods of ${fmtEng(hi, "Hz", 4)} fit in the stop time — too many to resolve; use a shorter stop time.`); });
  const txt = ["* TunaSimLab netlist", ...lines, ...ctx.defs, ...[...ctx.models.values()].map(m => m.trim()), anaLine(g), ".end"].join("\n");
  return { txt, errs, warns, plan: g._plan };
}
const portList = () => doc.parts.filter(p => p.t === "port" && !p.off).sort((a, b) => (+a.v.num) - (+b.v.num));
// which port has to be the source for each simulation of an AC graph (S-parameters need one run per driven port)
function drivesFor(g, tm) {
  if (g.ana !== "ac" || !portList().length) return { drives: [null], d0: null };
  const d0 = parseInt((g.set || {}).drive) || +portList()[0].v.num, ds = new Set();
  if (tm.map.some(m => !m.drive)) ds.add(d0);
  tm.map.forEach(m => { if (m.drive) ds.add(m.drive); });
  if (!ds.size) ds.add(d0);
  return { drives: [...ds], d0: ds.has(d0) ? d0 : [...ds][0] };
}
// noise figure: F = 1 + (vn,in² − 4kT·Rs) / (4kT0·Rs), T0 = 290 K (IEEE); vn,in is ngspice's input-referred noise,
// which already contains the source resistance's own noise at the simulation temperature T
const T0K = 290;
const noiseTK = g => (String(g.set.temp ?? "").trim() !== "" && isFinite(E(g.set.temp)) ? E(g.set.temp) : 27) + 273.15;
const noiseOut = g => g.set.nout === "nf" || g.set.nout === "dens" ? g.set.nout : (nfRs(g) > 0 ? "nf" : "dens");
function nfRs(g) { const o = E(g.set.nfrs); if (String(g.set.nfrs ?? "").trim() && o > 0) return o; const p = srcPart(g.set.src); return p && p.v ? (E(p.v.rs) || 0) : 0; }
function nfCol(run, v) {
  const [, rs, tk] = v.split(":"), c = run.cols.get("inoise_spectrum"); if (!c) return null;
  const R = +rs, T = +tk, n = c.re.length, y = new Float64Array(n), ks = 4 * KB * T * R, k0 = 4 * KB * T0K * R;
  for (let i = 0; i < n; i++) { const F = 1 + (c.re[i] ** 2 - ks) / k0; y[i] = 10 * Math.log10(Math.max(F, 1e-12)); }
  return y;
}
// large signal: how the output level is shown — dBm (needs a load), volts peak / rms, or dBm and volts together
function lsShow(g) { const o = (g.set || {}).oshow || "", rl = E((g.set || {}).rl) > 0; if (o === "vpk" || o === "vrms") return o; if (!rl) return "vpk"; return o === "both" ? "both" : "dbm"; }
function p1OutTxt(p1, show) {
  const v = fmtEng(p1.vout, "V", 4) + " pk", vr = fmtEng(p1.vout / Math.SQRT2, "V", 4) + " rms", d = p1.pout !== null ? p1.pout.toFixed(2) + " dBm" : null;
  if (show === "vrms") return vr; if (show === "vpk" || !d) return v; return show === "both" ? `${d} (${v})` : d;
}
function traceMap(g) {
  const nt = nets(), map = [], warn = [];
  if (g.ana === "ls") {
    const s = g.set, out = doc.parts.find(q => q.id === s.out && isVProbe(q)), inp = doc.parts.find(q => q.id === s.inp && isVProbe(q)), rs = lsRs(g), rl = E(s.rl);
    if (!out) return { map, warn: ["choose an output probe in the settings."], refV: null };
    const on = probeV(out, nt);
    if (on === "v(0)") return { map, warn: [`${out.ref} sits on ground.`], refV: null };
    map.push({ pid: "gain", label: inp ? `gain ${out.ref}/${inp.ref}` : rs > 0 && rl > 0 ? "transducer gain (Pout − Pavs)" : `gain ${out.ref}/source`, v: "ls:gain", u: "dB" });
    const show = lsShow(g);
    if (((s.oshow === "dbm" || s.oshow === "both") && !(rl > 0))) warn.push("output in dBm needs a load resistance: give one in the settings (showing volts).");
    if (show === "dbm" || show === "both") map.push({ pid: "pout", label: `Pout (${out.ref}, RL ${fmtEng(rl, "Ω", 3)})`, v: "ls:pout", u: "dBm" });
    if (show === "vpk" || show === "both") map.push({ pid: "vout", label: `${out.ref} fundamental (peak)`, v: "ls:vout", u: "V" });
    if (show === "vrms") map.push({ pid: "vrms", label: `${out.ref} fundamental (rms)`, v: "ls:vrms", u: "V" });
    map.push({ pid: "h2", label: "H2 (2nd harmonic)", v: "ls:h2", u: "dBc" }, { pid: "h3", label: "H3 (3rd harmonic)", v: "ls:h3", u: "dBc" }, { pid: "ph", label: `phase ${out.ref}${inp ? "/" + inp.ref : ""} (AM-PM)`, v: "ls:ph", u: "°" });
    return { map, warn, refV: null, ls: { out: on, inp: inp ? probeV(inp, nt) : null, rs, rl, show } };
  }
  if (g.ana === "noise") {
    const pr = doc.parts.find(q => q.id === g.set.out);
    const rs = nfRs(g);
    if (noiseOut(g) === "nf") {   // one output per graph, chosen in the settings
      if (rs > 0) map.push({ pid: "nf", label: `noise figure (Rs ${fmtEng(rs, "Ω", 3)})`, v: `nf:${rs}:${noiseTK(g)}`, u: "dB" });
      else warn.push(`it needs a source resistance: give ${g.set.src || "the input source"} an Rs (e.g. 50 Ω) or set “Source resistance for NF” in the settings.`);
    } else map.push({ pid: "in", label: `input-referred (${g.set.src})`, v: "inoise_spectrum", u: "V/√Hz" }, { pid: "out", label: `output (${pr ? pr.ref : "?"})`, v: "onoise_spectrum", u: "V/√Hz" });
    return { map, warn, refV: null };
  }
  g.probes.forEach(id => {
    const p = doc.parts.find(q => q.id === id); if (!p) return;
    if (p.t === "vprobe") { const n = nt.nameOf(nt.rootOfPin(p.id, 0)); if (n === "0") { warn.push(`${p.ref} sits on ground (0 V).`); return; } map.push({ pid: id, label: p.ref, v: `v(${n.toLowerCase()})`, u: "V" }); }
    else if (p.t === "dprobe") { const v = probeV(p, nt); if (v === "v(0)" || nt.rootOfPin(p.id, 0) === nt.rootOfPin(p.id, 1)) { warn.push(`${p.ref}: both tips are on the same net (0 V).`); return; } map.push({ pid: id, label: p.ref, v, u: "V" }); }
    else map.push({ pid: id, label: p.ref, v: `i(viprb_${spName(p, "A").toLowerCase()})`, u: "A" });
  });
  if (g.ana === "ac") { const ports = portList(); (g.sp || []).forEach(sp => { const m = /^S(\d)(\d)$/.exec(sp); if (!m) return; const pi = ports.find(p => +p.v.num === +m[1]), pj = ports.find(p => +p.v.num === +m[2]); if (!pi || !pj) { warn.push(`${sp}: port ${pi ? m[2] : m[1]} is not on the schematic.`); return; }
    const ni = nt.nameOf(nt.rootOfPin(pi.id, 0)).toLowerCase(); map.push({ pid: sp, label: sp, v: `s:${m[1]}:${m[2]}:${ni}:${E(pi.v.z) || 50}:${E(pj.v.z) || 50}`, u: "", drive: +m[2] }); }); }
  if (g.ana === "spec") map.forEach(m => { m.u = specUnit(g.set.unit || "dBm", m.v.startsWith("i(")); });
  const rp = doc.parts.find(q => q.id === g.ref && isVProbe(q));
  return { map, warn, refV: g.ana === "ac" && rp ? probeV(rp, nt) : null, refLabel: rp ? rp.ref : "" };
}

// ================================================================ multi-run
const TOLDEF = { R: 1, C: 5, L: 5 };
const SWEEPK = { R: [["value", "Resistance"]], C: [["value", "Capacitance"]], L: [["value", "Inductance"]], VDC: [["dc", "DC voltage"]], VAC: [["amp", "Amplitude"], ["acm", "AC amplitude (type None)"], ["freq", "Frequency"], ["off", "DC offset"]], I: [["dc", "DC current"]], opamp: [["gbw", "GBW"], ["a0", "DC gain"]], Q: [["model", "Model"]], M: [["model", "Model"]], D: [["model", "Model"]], J: [["model", "Model"]] };
const sweepKeys = p => p.t === "VAC" && p.v.sig === "multi" ? [...mtRows(p.v).flatMap(r => [[`t${r.i}_a`, `Tone ${r.i} level (${mtDbm(p.v) ? "dBm" : "V"})`], [`t${r.i}_f`, `Tone ${r.i} frequency`]]), ["off", "DC offset"]] : isEqn(p) ? eqTable([p]).defs.map(d => ["eq:" + d.name, d.raw]) : isPwr(p) ? [["dc", "DC voltage"]] : SWEEPK[p.t] || null;
function parseVals(s) {
  const t = String(s || "").trim().split(/[\s,;]+/).filter(Boolean);
  if (!t.length) return [];
  if (/^(lin|log)$/i.test(t[0])) {
    const a = E(t[1]), b = E(t[2]), n = Math.max(2, Math.min(50, parseInt(t[3]) || 5)), lg = t[0].toLowerCase() === "log";
    if (!isFinite(a) || !isFinite(b) || (lg && (a <= 0 || b <= 0))) throw new Error("Invalid sweep range");
    return Array.from({ length: n }, (_, i) => { const f = i / (n - 1); return gnum(lg ? a * (b / a) ** f : a + (b - a) * f); });
  }
  return t.map(v => /^[-+.\d]/.test(v) ? normVal(v) : v);
}
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function variants(g) {
  const m = g.multi;
  if (g.ana === "op" || !m || m.mode === "off") return [{ label: "", mod: {} }];
  if (m.mode === "step") {
    const p = doc.parts.find(q => q.id === m.step.pid); if (!p) throw new Error(`${g.name}: choose a part to sweep.`);
    const vals = parseVals(m.step.vals); if (!vals.length) throw new Error(`${g.name}: enter sweep values.`);
    if (vals.length > 50) throw new Error("At most 50 steps.");
    return vals.map(v => ({ label: `${isEqn(p) ? m.step.key.slice(3) : isPwr(p) ? p.v.name : p.ref}=${v}`, mod: { [p.id]: { [m.step.key]: v } } }));
  }
  const n = Math.max(2, Math.min(200, parseInt(m.mc.n) || 20)), out = [{ label: "nominal", mod: {}, nominal: true }];
  const tp = doc.parts.filter(p => TOLDEF[p.t] !== undefined);
  for (let i = 0; i < n; i++) {
    const mod = {};
    tp.forEach(p => {
      const tol = (p.v.tol !== undefined && p.v.tol !== "" ? parseFloat(p.v.tol) : TOLDEF[p.t]) / 100, v0 = E(p.v.value);
      if (!(tol > 0) || !isFinite(v0)) return;
      const d = m.mc.dist === "uniform" ? (Math.random() * 2 - 1) * tol : Math.max(-tol, Math.min(tol, gauss() * tol / 3));
      mod[p.id] = { value: (v0 * (1 + d)).toPrecision(6) };
    });
    out.push({ label: `MC ${i + 1}`, mod });
  }
  return out;
}

// ================================================================ tabs & panes
const work = $("#work"), park = $("#park"), views = new Map([["sch", $("#vSch")]]);
const LAYOUTS = { l1: 1, l2h: 2, l2v: 2, l3: 3, l4: 4 };
const gById = id => doc.graphs.find(g => g.id === id);
const tabName = id => id === "sch" ? "Schematic" : (gById(id) || {}).name || "?";
const ICON = {
  sch: '<svg width="15" height="15" viewBox="0 0 20 20"><path d="M2 10h3l2-5 3 10 2-5h6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  ac: '<svg width="15" height="15" viewBox="0 0 20 20"><path d="M2 6h8c4 0 5 3 8 10" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  tran: '<svg width="15" height="15" viewBox="0 0 20 20"><path d="M2 14h4V5h5v9h4V5h3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  noise: '<svg width="15" height="15" viewBox="0 0 20 20"><path d="M2 12l2-4 2 6 2-8 2 7 2-5 2 6 2-3 2 2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  dc: '<svg width="15" height="15" viewBox="0 0 20 20"><path d="M2 17C8 17 10 3 18 3" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  ls: '<svg width="15" height="15" viewBox="0 0 20 20"><path d="M2 17L11 8C13 6 15 5.2 18 5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M11 8L17 2" fill="none" stroke="currentColor" stroke-width="1.1" stroke-dasharray="1.6 1.8"/></svg>',
  spec: '<svg width="15" height="15" viewBox="0 0 20 20"><path d="M2 17H18M4.5 17V9M8 17V13M11.5 17V3M15 17V11" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  op: '<svg width="15" height="15" viewBox="0 0 20 20"><rect x="3" y="4" width="14" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6 8h8M6 12h5" stroke="currentColor" stroke-width="1.5"/></svg>'
};
const tabIcon = id => id === "sch" ? ICON.sch : ICON[(gById(id) || {}).ana] || "";
const allTabs = () => ["sch", ...doc.graphs.map(g => g.id)];
function fixLayout() {
  const L = doc.layout; if (!LAYOUTS[L.mode]) L.mode = "l1";
  const n = LAYOUTS[L.mode], tabs = allTabs();
  L.panes = (L.panes || []).filter(id => tabs.includes(id) || id === "");
  const seen = new Set(); L.panes = L.panes.map(id => (id && seen.has(id)) ? "" : (seen.add(id), id));
  while (L.panes.length < n) L.panes.push(tabs.find(t => !L.panes.includes(t)) || "");
  L.panes.length = n;
  if (!(L.focus >= 0 && L.focus < n)) L.focus = 0;
  if (n === 1 && !L.panes[0]) L.panes[0] = "sch";
  const si = L.panes.indexOf("sch"); if (si > 0) { L.panes[si] = L.panes[0]; L.panes[0] = "sch"; if (L.focus === si) L.focus = 0; else if (L.focus === 0) L.focus = si; }
}
let fitted = false, schSize = "";
function renderWork() {
  fixLayout();
  const L = doc.layout;
  views.forEach(v => park.appendChild(v));
  work.className = L.mode; work.innerHTML = "";
  L.panes.forEach((id, i) => {
    const pane = document.createElement("div"); pane.className = "pane" + (i === L.focus ? " focus" : ""); pane.dataset.i = i;
    pane.innerHTML = `<div class="phead">${id ? tabIcon(id) : ""}<select aria-label="Show in this window">${allTabs().map(t => `<option value="${t}"${t === id ? " selected" : ""}>${esc(tabName(t))}</option>`).join("")}<option value=""${!id ? " selected" : ""}>(empty)</option></select></div><div class="pslot"></div>`;
    if (id) pane.querySelector(".pslot").appendChild(viewFor(id));
    else pane.querySelector(".pslot").innerHTML = `<div class="empty">Click a tab above, or pick a document from this window's list.</div>`;
    pane.addEventListener("pointerdown", () => { if (doc.layout.focus !== i) { doc.layout.focus = i; $$(".pane", work).forEach((pp, j) => pp.classList.toggle("focus", j === i)); renderTabs(); persist(); } }, true);
    pane.querySelector("select").addEventListener("change", e => assignPane(i, e.target.value));
    work.appendChild(pane);
  });
  renderTabs();
  requestAnimationFrame(() => {
    if (L.panes.includes("sch")) { const r = svg.getBoundingClientRect(), sz = Math.round(r.width) + "x" + Math.round(r.height); if (!fitted || sz !== schSize) { fitted = fit(); schSize = sz; } render(); }
    L.panes.forEach(id => id && id !== "sch" && drawGraph(id));
  });
}
function assignPane(i, id) { const L = doc.layout, j = L.panes.indexOf(id); if (id && j >= 0 && j !== i) L.panes[j] = L.panes[i]; L.panes[i] = id; L.focus = i; persist(); renderWork(); }
function showTab(id) {
  const L = doc.layout; fixLayout();
  const j = L.panes.indexOf(id);
  if (j >= 0) { L.focus = j; persist(); $$(".pane", work).forEach((pp, k) => pp.classList.toggle("focus", k === j)); renderTabs(); return; }
  assignPane(L.focus, id);
}
const isShown = id => doc.layout.panes.includes(id);
const focusedId = () => doc.layout.panes[doc.layout.focus];
function renderTabs() {
  queueMicrotask(() => setHint());
  const act = focusedId();
  $("#tabs").innerHTML = allTabs().map(id => `<div class="tab${isShown(id) ? " shown" : ""}" role="tab" tabindex="0" aria-selected="${id === act}" data-tab="${id}" title="${id === "sch" ? "Schematic" : esc(ANA[gById(id).ana]) + " — double-click for settings"}">${tabIcon(id)}<span>${esc(tabName(id))}</span>${id !== "sch" && RES[id] && RES[id].stale ? `<i class="stdot" title="The schematic changed — run again"></i>` : ""}${id !== "sch" ? `<button class="x" data-close="${id}" aria-label="Close">×</button>` : ""}</div>`).join("");
}
$("#tabs").addEventListener("click", e => {
  const x = e.target.closest("[data-close]");
  if (x) { e.stopPropagation(); if (x.classList.contains("confirm")) removeGraph(x.dataset.close); else { x.classList.add("confirm"); x.textContent = "Delete?"; setTimeout(() => { if (x.isConnected) { x.classList.remove("confirm"); x.textContent = "×"; } }, 2500); } return; }
  const t = e.target.closest("[data-tab]"); if (t) showTab(t.dataset.tab);
});
$("#tabs").addEventListener("dblclick", e => { const t = e.target.closest("[data-tab]"); if (t && t.dataset.tab !== "sch") simDialog(gById(t.dataset.tab), false); });
$("#tabs").addEventListener("keydown", e => { if (e.key === "Enter") { const t = e.target.closest("[data-tab]"); if (t) showTab(t.dataset.tab); } });
function opFromRes(r) { return r && !r.failed ? new Map([...r.runs[0].cols].map(([k, c]) => [k, c.re[0]])) : null; }
function removeGraph(id) {
  const gone = gById(id);
  doc.graphs = doc.graphs.filter(g => g.id !== id); delete RES[id]; delete VS[id];
  if (gone && gone.ana === "op") { const o = doc.graphs.find(g => g.ana === "op" && RES[g.id] && !RES[g.id].failed); opRes = o ? opFromRes(RES[o.id]) : null; render(); }
  const v = views.get(id); if (v) { v.remove(); views.delete(id); }
  doc.layout.panes = doc.layout.panes.map(p => p === id ? "" : p);
  persist(); renderWork();
}

// ================================================================ schematic view
const svg = $("#sch"), world = $("#world"), viewG = $("#viewG");
let view = { s: 1.5, tx: 0, ty: 0 };
const applyView = () => viewG.setAttribute("transform", `translate(${view.tx},${view.ty}) scale(${view.s})`);
function fit() {
  const r = svg.getBoundingClientRect(); if (!r.width) return false;
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  const add = w => { b = [Math.min(b[0], w[0]), Math.min(b[1], w[1]), Math.max(b[2], w[2]), Math.max(b[3], w[3])]; };
  doc.parts.forEach(p => { add(wbox(p)); try { textLayout(p).forEach(t => add(t.box)); if (p.t === "vprobe") { const g = probeGeo(p); add([g.rx, g.ry, g.rx + g.w, g.ry + g.h]); } } catch { } });
  doc.wires.forEach(w => w.pts.forEach(([x, y]) => { b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; }));
  if (!isFinite(b[0])) { view = { s: 1.5, tx: r.width / 2, ty: r.height / 2 }; applyView(); return true; }
  const pad = 40, s = Math.max(0.4, Math.min(2.6, Math.min((r.width - pad * 2) / (b[2] - b[0] || 1), (r.height - pad * 2) / (b[3] - b[1] || 1))));
  view = { s, tx: r.width / 2 - s * (b[0] + b[2]) / 2, ty: r.height / 2 - s * (b[1] + b[3]) / 2 };
  applyView(); return true;
}
function zoomAt(f, cx, cy) { const s = Math.max(0.25, Math.min(6, view.s * f)); const k = s / view.s; view.tx = cx - (cx - view.tx) * k; view.ty = cy - (cy - view.ty) * k; view.s = s; applyView(); }

let tool = "select", ghost = null, draft = null, band = null, hot = null, opShow = true, opRes = null, pasteG = null;
const MCX = document.createElement("canvas").getContext("2d");
function twidth(str, px, wt = 400) { MCX.font = `${wt} ${px}px "IBM Plex Sans", system-ui, sans-serif`; return MCX.measureText(String(str)).width; }
// designator (ref) and value / part number texts; each can be dragged (offsets in p.to)
function textLayout(p) {
  const def = PDEF[p.t]; if (!def || !def.val) return [];
  let val = String(def.val(p) ?? ""); if (/NaN/.test(val)) val = String(def.val(eqShow(p)) ?? ""); const ref = String(p.ref || ""), b = wbox(p), out = [];
  const R = (x, y, a) => ({ k: "ref", s: ref, x, y, a, px: 10.5, wt: 400, cls: "ref" }), V = (x, y, a) => ({ k: "val", s: val, x, y, a, px: 11, wt: 500, cls: "val" });
  const lk = p.t === "lib" ? (libGet(p.lib) || {}).kind : "";
  if (lk === "fda") out.push(R(b[0] + 34, b[1] - 17, "end"), V(b[0] + 34, b[1] - 4, "end"));
  else if (lk === "block") out.push(R(b[0] + 10, b[1] - 17, "start"), V(b[0] + 10, b[1] - 4, "start"));
  else if (p.t === "opamp" || (p.t === "lib" && !isTwoT(lk))) out.push(R(b[2] + 4, b[3] - 14, "start"), V(b[2] + 4, b[3] - 1, "start"));
  else if (p.t === "lib" && libVal(libGet(p.lib))) {   // manufacturer C / L / bead: reference and value, part number in small type
    const pv = libVal(libGet(p.lib)), PV = (x, y, a) => ({ k: "pv", s: pv, x, y, a, px: 11, wt: 600, cls: "val" }), PN = (x, y, a) => ({ k: "val", s: pnShown(p) ? val : "", x, y, a, px: 9, wt: 400, cls: "ref", st: "font-size:9px" });
    if (b[2] - b[0] > b[3] - b[1]) { const wr = twidth(ref, 10.5), wv = twidth(pv, 11, 600), x0 = (b[0] + b[2]) / 2 - (wr + 4 + wv) / 2; out.push(R(x0, b[1] - 5, "start"), PV(x0 + wr + 4, b[1] - 5, "start"), PN((b[0] + b[2]) / 2, b[3] + 10, "middle")); }
    else { const yc = (b[1] + b[3]) / 2; out.push(R(b[2] + 5, yc - 8, "start"), PV(b[2] + 5, yc + 5, "start"), PN(b[2] + 5, yc + 16, "start")); }
  }
  else if (b[2] - b[0] > b[3] - b[1]) { const wr = twidth(ref, 10.5), wv = val ? twidth(val, 11, 500) : 0, gap = val ? 4 : 0, x0 = (b[0] + b[2]) / 2 - (wr + gap + wv) / 2; out.push(R(x0, b[1] - 5, "start"), V(x0 + wr + gap, b[1] - 5, "start")); }
  else out.push(R(b[2] + 5, (b[1] + b[3]) / 2 - 2, "start"), V(b[2] + 5, (b[1] + b[3]) / 2 + 11, "start"));
  return out.filter(t => t.s).map(t => {
    const o = p.to && p.to[t.k]; if (o) { t.x += o[0]; t.y += o[1]; }
    const ls = t.s.split("\n"), w = Math.max(...ls.map(l => twidth(l, t.px, t.wt))), x0 = t.a === "end" ? t.x - w : t.a === "middle" ? t.x - w / 2 : t.x;
    t.box = [x0 - 1, t.y - t.px * .85, x0 + w + 1, t.y + t.px * .3 + (ls.length - 1) * 13]; return t;
  });
}
const PINLBL = { vp: "V+", vn: "V−", out: "OUT", outp: "+OUT", outn: "−OUT", fbp: "+FB", fbn: "−FB", gnd: "GND" };
function pinLabels(p) {
  let ps;
  if (p.t === "opamp") ps = PDEF.opamp.pins(p).map((q, i) => ({ ...q, role: ["inm", "inp", "out"][i] }));
  else if (p.t === "lib") { const e = libGet(p.lib); if (!e || e.kind === "block" || e.kind === "bjt" || e.kind === "fet" || isTwoT(e.kind)) return ""; ps = libPins(e); if (e.kind === "amp") ps = ps.map(q => q.role === "inp" ? { ...q, role: "in" } : q); }
  else return "";
  let h = "";
  ps.forEach(q => {
    if (q.role === "inp" || q.role === "inm" || q.role === "vocm" || q.role === "outp" || q.role === "outn") return;   // drawn inside the body
    if (q.role === "in") { const [x, y] = xf(p, -35, -6); h += `<text class="pn" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central">IN</text>`; return; }
    const str = PINLBL[q.role] || String(q.name || "").replace(/^-/, "−"); if (!str) return;
    const w = str.length * 4.9; let lx, ly;
    if (q.y <= -30) { lx = q.x + 3 + w / 2; ly = q.y + 7; }
    else if (q.y >= 30) { lx = q.x + 3 + w / 2; ly = q.y - 6; }
    else if (q.x >= 40) { lx = 35; ly = q.role === "outp" ? q.y + 7 : q.y - 6; }
    else { lx = -35; ly = q.y - 6; }
    const [x, y] = xf(p, lx, ly);
    h += `<text class="pn" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central">${esc(str)}</text>`;
  });
  return h;
}
function partSVG(p, cls = "", ex = false) {
  const s = !ex && sel.has(p.id) ? " sel" : "";
  const off = p.off ? " off" : "";
  if (isPwr(p)) { const g = labelGeo(p); return `<g class="lbl pwr${s}${off} ${cls}"><path class="wire" d="${g.stem}"/><path class="pbar" d="${g.bar}"/><rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}"/><text x="${g.x + g.w / 2}" y="${g.y + 10.5}" text-anchor="middle">${esc(pwrText(p))}</text></g>`; }
  if (p.t === "label") { const g = labelGeo(p); return `<g class="lbl${s}${off} ${cls}"><path class="wire" d="${g.stem}"/><rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" rx="3"/><text x="${g.x + g.w / 2}" y="${g.y + 10.5}" text-anchor="middle">${esc(p.v.name)}</text></g>`; }
  if (p.t === "note") { const g = noteGeo(p), col = p.v.color || "var(--ink)";
    return `<g class="note${s} ${cls}">${p.v.frame || p.v.fill ? `<rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" rx="4" style="fill:${p.v.fill || "none"};stroke:${p.v.frame ? col : "none"};stroke-width:1"/>` : `<rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" style="fill:transparent;stroke:none"/>`}${s ? `<rect x="${g.x - 2}" y="${g.y - 2}" width="${g.w + 4}" height="${g.h + 4}" rx="5" style="fill:none;stroke:var(--selc);stroke-dasharray:3 2"/>` : ""}<text style="fill:${col};font-size:${g.size}px;font-weight:${g.wt};${p.v.italic ? "font-style:italic;" : ""}">${g.lines.map((l, i) => `<tspan x="${g.x + 6}" y="${g.y + 4 + g.size + i * g.lh}"${i === 0 && isEqn(p) ? ' style="font-weight:700;fill:var(--acc)"' : ""}>${esc(l) || " "}</tspan>`).join("")}</text></g>`; }
  if (p.t === "vprobe") { const g = probeGeo(p); return `<g class="vprb${s} ${cls}"><path d="M${p.x} ${p.y}L${g.ex} ${g.ey}"/><circle cx="${p.x}" cy="${p.y}" r="2.8"/><rect x="${g.rx}" y="${g.ry}" width="${g.w}" height="${g.h}" rx="3"/><text x="${g.rx + 6}" y="${g.ry + 11}">${esc(p.ref)}</text></g>`; }
  const t = p.t === "port" && (p.rot & 3) === 2 ? `translate(${p.x},${p.y}) scale(${p.mir ? 1 : -1},1)` : `translate(${p.x},${p.y}) rotate(${(p.rot & 3) * 90})${p.mir ? " scale(-1,1)" : ""}`;
  let out = `<g class="part${s}${off}${p.t === "iprobe" || p.t === "dprobe" ? " iprb" : ""} ${cls}"><g transform="${t}">${partBody(p)}</g>`;
  if (p.off) { const b = wbox(p); out += `<path class="offx" d="M${b[0] - 3} ${b[1] - 3}L${b[2] + 3} ${b[3] + 3}M${b[2] + 3} ${b[1] - 3}L${b[0] - 3} ${b[3] + 3}"/>`; }
  textLayout(p).forEach(x => { const ls = x.s.split("\n"); out += `<text class="${x.cls} ptx" x="${x.x}" y="${x.y}"${x.a !== "start" ? ` text-anchor="${x.a}"` : ""}${(p.t === "iprobe" || p.t === "dprobe") && x.k === "ref" ? ` style="fill:var(--prb);font-weight:600"` : x.st ? ` style="${x.st}"` : ""}>${ls.length > 1 ? ls.map((l, i) => `<tspan x="${x.x}" dy="${i ? 13 : 0}">${esc(l)}</tspan>`).join("") : esc(x.s)}</text>`; });
  if (p.t === "port") { const [cx, cy] = xf(p, -24, 0); out += `<text class="pnum" x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central">${esc(p.v.num)}</text>`; }
  out += pinLabels(p);
  if (p.t === "lib") { const e = libGet(p.lib); if (e && e.kind === "block") PDEF.lib.pins(p).forEach(q => {
    const [px] = xf(p, q.x, q.y), [x, y] = xf(p, q.x < 0 ? -27 : 27, q.y);
    out += `<text class="pn" x="${x}" y="${y}" dominant-baseline="central" text-anchor="${x > px ? "start" : "end"}">${esc(q.name)}</text>`; }); }
  return out + "</g>";
}
// wires that cross without connecting (interior of a horizontal segment over the interior of a vertical one) are
// drawn with a small hop on the horizontal wire, as in Altium
const HOP = 4;
function vSegs() { const v = []; doc.wires.forEach(w => { for (let i = 1; i < w.pts.length; i++) { const a = w.pts[i - 1], b = w.pts[i]; if (a[0] === b[0] && a[1] !== b[1]) v.push([a[0], Math.min(a[1], b[1]), Math.max(a[1], b[1])]); } }); return v; }
function wireD(w, vs) {
  let d = `M${w.pts[0][0]},${w.pts[0][1]}`;
  for (let i = 1; i < w.pts.length; i++) {
    const a = w.pts[i - 1], b = w.pts[i];
    if (a[1] === b[1] && a[0] !== b[0]) {
      const y = a[1], sg = Math.sign(b[0] - a[0]), lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]);
      const xs = [...new Set(vs.filter(([x, y0, y1]) => x > lo + HOP && x < hi - HOP && y > y0 && y < y1).map(v => v[0]))].sort((p, q) => sg * (p - q));
      xs.forEach(x => { d += ` L${x - sg * HOP},${y} A${HOP},${HOP} 0 0 ${sg > 0 ? 1 : 0} ${x + sg * HOP},${y}`; });
    }
    d += ` L${b[0]},${b[1]}`;
  }
  return d;
}
function schMarkup(ex) {
  const nt = nets(); let h = "";
  const vs = vSegs(); doc.wires.forEach(w => { h += `<path class="wire${!ex && sel.has(w.id) ? " sel" : ""}" d="${wireD(w, vs)}"/>`; });
  doc.parts.filter(p => p.t !== "vprobe").forEach(p => h += partSVG(p, "", ex));
  nt.junc.forEach(([x, y]) => h += `<circle class="jd" cx="${x}" cy="${y}" r="3"/>`);
  const conn = connIndex();
  doc.parts.forEach(p => { if (p.t === "note" || p.t === "vprobe" || p.off) return; pinsW(p).forEach(q => { if (!conn(q.x, q.y)) h += `<circle class="pinend" cx="${q.x}" cy="${q.y}" r="2.6"/>`; }); });
  if (!ex && segSel) { const w = doc.wires.find(x => x.id === segSel.wid); if (w && w.pts[segSel.k + 1]) h += `<polyline class="seg" points="${w.pts[segSel.k].join(",")} ${w.pts[segSel.k + 1].join(",")}"/>`; }
  if (opShow && opRes) h += opAnnot(nt);
  doc.parts.filter(p => p.t === "vprobe").forEach(p => h += partSVG(p, "", ex));
  if (ex) return h;
  if (draft) h += `<polyline class="prev" points="${draftPts().map(p => p.join(",")).join(" ")}"/>`;
  if (ghost) h += partSVG(ghost, "ghost");
  if (pasteG && lastMouse) { const dx = sn(lastMouse[0]) - pasteG.ax, dy = sn(lastMouse[1]) - pasteG.ay; pasteG.wires.forEach(w => h += `<polyline class="wire ghost" points="${w.pts.map(([x, y]) => (x + dx) + "," + (y + dy)).join(" ")}"/>`); pasteG.parts.forEach(p => h += partSVG({ ...p, x: p.x + dx, y: p.y + dy }, "ghost")); }
  if (band) h += `<rect class="band" x="${Math.min(band.x0, band.x1)}" y="${Math.min(band.y0, band.y1)}" width="${Math.abs(band.x1 - band.x0)}" height="${Math.abs(band.y1 - band.y0)}"/>`;
  if (hot) h += `<circle class="pinhot" cx="${hot[0]}" cy="${hot[1]}" r="${4 / Math.min(view.s, 1.5) + 1}"/>`;
  return h;
}
function render() { if (!doc) return; world.innerHTML = schMarkup(false); }
// is anything else attached at (x, y)? another pin, a wire end or corner, or a point inside a wire segment
function connIndex() {
  const pinAt = new Map(); doc.parts.forEach(p => { if (p.t === "note") return; pinsW(p).forEach(q => { const k = K(q.x, q.y); pinAt.set(k, (pinAt.get(k) || 0) + 1); }); });
  const vtx = new Set(); doc.wires.forEach(w => w.pts.forEach(q => vtx.add(K(q[0], q[1]))));
  return (x, y) => (pinAt.get(K(x, y)) || 0) > 1 || vtx.has(K(x, y)) || doc.wires.some(w => w.pts.some((q, i) => i && onSeg(x, y, w.pts[i - 1], q)));
}
function unconnected() {
  const conn = connIndex(), out = [];
  doc.parts.forEach(p => { if (p.t === "note" || p.off) return; const loc = PDEF[p.t].pins(p); pinsW(p).forEach((q, i) => { if (conn(q.x, q.y)) return;
    out.push(p.t === "label" ? `net label “${p.v.name}”` : p.t === "gnd" ? "a ground symbol" : p.t === "vprobe" ? `probe ${p.ref}` : p.t === "port" ? `${p.ref}` : `${p.ref} pin ${loc[i] ? loc[i].name : i + 1}`); }); });
  return out;
}
// net of an arbitrary point that lies on a wire, a wire corner or a pin
function netAt(nt, x, y) {
  for (const w of doc.wires) for (let i = 0; i < w.pts.length; i++) { const q = w.pts[i]; if ((q[0] === x && q[1] === y) || (i && onSeg(x, y, w.pts[i - 1], q))) return nt.rootOfPt(...w.pts[0]); }
  for (const p of doc.parts) { const ps = pinsW(p); for (let i = 0; i < ps.length; i++) if (ps[i].x === x && ps[i].y === y) return nt.rootOfPin(p.id, i); }
  return null;
}
// DC operating-point voltage tags: a dot on the net, a leader line and a draggable value box (offsets in doc.opTags)
let opGeo = [];
function opAnnot(nt) {
  opGeo = [];
  const obs = [], out = [];
  doc.parts.forEach(p => { if (p.t === "gnd") return; obs.push(wbox(p)); textLayout(p).forEach(t => obs.push(t.box)); });
  const hitsObs = r => obs.some(o => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]);
  const groups = new Map(), add = (r, c) => { if (!groups.has(r)) groups.set(r, []); groups.get(r).push(c); };
  doc.parts.filter(p => p.t === "label").forEach(p => { const r = nt.rootOfPin(p.id, 0), w = labelW(p.v.name); add(r, () => [p.x + w / 2 + 6, p.y - 20, p.x, p.y]); add(r, tw => [p.x - w / 2 - 6 - tw, p.y - 20, p.x, p.y]); });
  doc.wires.forEach(w => { const r = nt.rootOfPt(...w.pts[0]); for (let i = 1; i < w.pts.length; i++) { const a = w.pts[i - 1], b = w.pts[i];
    if (a[1] === b[1]) { if (Math.abs(a[0] - b[0]) < 20) continue; const m = sn((a[0] + b[0]) / 2); add(r, tw => [m - tw / 2, a[1] + 7, m, a[1]]); add(r, tw => [m - tw / 2, a[1] - 20, m, a[1]]); }
    else { if (Math.abs(a[1] - b[1]) < 20) continue; const m = sn((a[1] + b[1]) / 2); add(r, () => [a[0] + 7, m - 6, a[0], m]); add(r, tw => [a[0] - 7 - tw, m - 6, a[0], m]); } } });
  const stored = new Map();
  Object.entries(doc.opTags || {}).forEach(([key, o]) => { const [ax, ay] = key.split(",").map(Number), r = netAt(nt, ax, ay); if (r !== null && !stored.has(r)) stored.set(r, { key, ax, ay, ...o }); });
  new Set([...groups.keys(), ...stored.keys()]).forEach(r => {
    const n = nt.nameOf(r); if (n === "0") return;
    const v = opRes.get("v(" + n.toLowerCase() + ")"); if (v === undefined) return;
    const t = fmtEng(v, "V", 4), tw = twidth(t, 10, 500) + 9, th = 13;
    let x, y, ax, ay;
    const st = stored.get(r);
    if (st) { ax = st.ax; ay = st.ay; x = ax + st.dx; y = ay + st.dy; }
    else {
      const cands = groups.get(r) || []; let pos = null;
      for (const c of cands) { const q = c(tw); if (!hitsObs([q[0], q[1], q[0] + tw, q[1] + th])) { pos = q; break; } }
      pos = pos || cands[0](tw); [x, y, ax, ay] = pos;
    }
    obs.push([x, y, x + tw, y + th]);
    const ex = Math.max(x, Math.min(ax, x + tw)), ey = Math.max(y, Math.min(ay, y + th));
    opGeo.push({ key: K(ax, ay), ax, ay, x, y, w: tw, h: th });
    out.push(`<g class="opv">${Math.hypot(ex - ax, ey - ay) > 2 ? `<path d="M${ax} ${ay}L${ex} ${ey}"/>` : ""}<circle cx="${ax}" cy="${ay}" r="2.2"/><rect x="${x}" y="${y}" width="${tw}" height="${th}" rx="3"/><text x="${x + 4.5}" y="${y + 10}">${esc(t)}</text></g>`);
  });
  return out.join("");
}
function opTagAt(x, y) { if (!(opShow && opRes)) return null; const tol = 2 / view.s; for (let i = opGeo.length - 1; i >= 0; i--) { const g = opGeo[i]; if (x >= g.x - tol && x <= g.x + g.w + tol && y >= g.y - tol && y <= g.y + g.h + tol) return g; } return null; }
function textAt(x, y) { const tol = 1.5 / view.s; for (let i = doc.parts.length - 1; i >= 0; i--) { const p = doc.parts[i]; for (const t of textLayout(p)) { const b = t.box; if (x >= b[0] - tol && x <= b[2] + tol && y >= b[1] - tol && y <= b[3] + tol) return { p, k: t.k }; } } return null; }

// ---------------- hit testing
function toW(e) { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left - view.tx) / view.s, (e.clientY - r.top - view.ty) / view.s]; }
const sn = v => Math.round(v / G) * G;
function connPts() {
  const pts = [];
  doc.parts.forEach(p => pinsW(p).forEach((q, i) => pts.push({ x: q.x, y: q.y, part: p, i })));
  doc.wires.forEach(w => [w.pts[0], w.pts[w.pts.length - 1]].forEach(pt => pts.push({ x: pt[0], y: pt[1], wire: w })));
  return pts;
}
function nearPin(x, y, tolPx = 7) { const tol = tolPx / view.s; let best = null, bd = tol; connPts().forEach(c => { const d = Math.hypot(c.x - x, c.y - y); if (d <= bd) { bd = d; best = c; } }); return best; }
function probeTagAt(x, y) { const tol = 2 / view.s; for (const p of [...doc.parts].reverse()) { if (p.t !== "vprobe") continue; const g = probeGeo(p); if (x >= g.rx - tol && x <= g.rx + g.w + tol && y >= g.ry - tol && y <= g.ry + g.h + tol) return p; } return null; }
function hitPart(x, y) {
  const tag = probeTagAt(x, y); if (tag) return tag;
  const tol = 3 / view.s;
  for (const p of doc.parts.filter(q => q.t === "vprobe")) if (Math.hypot(x - p.x, y - p.y) <= 5 / view.s) return p;
  for (let i = doc.parts.length - 1; i >= 0; i--) { const p = doc.parts[i]; if (p.t === "vprobe") continue; const b = wbox(p); if (x >= b[0] - tol && x <= b[2] + tol && y >= b[1] - tol && y <= b[3] + tol) return p; }
  return null;
}
function hitWire(x, y) { const tol = 5 / view.s; for (const w of doc.wires) for (let i = 1; i < w.pts.length; i++) if (segDist(x, y, w.pts[i - 1], w.pts[i]) <= tol) return w; return null; }
function isConn(x, y) { if (connPts().some(c => c.x === x && c.y === y)) return true; return doc.wires.some(w => w.pts.some((p, i) => (p[0] === x && p[1] === y) || (i && onSeg(x, y, w.pts[i - 1], p)))); }

// ---------------- tools & pointer
const hintEl = $("#hint");
const HINTS = {
  select: "Click: select · Drag: move (Ctrl: detach) · Space while dragging: rotate · Tab on a wire: whole net · Double-click a value: edit · Right-drag: pan · Wheel: scroll · Shift+wheel: sideways · Ctrl+wheel: zoom",
  wire: "Wire: click to add corners · click a pin or wire to finish · Space: flip the L · Esc: finish",
  place: "Place: click · Space or right-click: rotate · X: mirror · Esc: done",
  paste: "Paste: click to drop · Esc: cancel"
};
const GRAPH_HINT = "Middle-drag: pan · Left: hold to read a trace · drag a marker or its value box · Right-drag: zoom box · Right-click: fit / marker menu · Wheel: zoom X · Shift+wheel: pan X · Double-click a marker: move to X / Y";
const setHint = () => { const id = focusedId(), gp = id && id !== "sch" && gById(id); hintEl.textContent = gp ? (VS[id] && VS[id].placing ? hintEl.textContent : GRAPH_HINT) : HINTS[tool.startsWith("place") ? "place" : tool] || ""; };
let lastPwr = "5";
// ================================================================ change part (Altium style)
// Right-click → Change part… opens the library; the picked part takes the place of the selected ones: same position,
// rotation, mirroring, reference (when the prefix fits) and wiring.
const canChange = p => p && !["note", "label", "gnd", "vprobe", "dprobe", "iprobe"].includes(p.t);
let replaceIds = null;
function changePart(ids) {
  const p = doc.parts.find(q => q.id === ids[0]); if (!p) return;
  const e = p.t === "lib" ? libGet(p.lib) : null;
  const start = e ? (isTwoT(e.kind) ? (e.cat === "pwrind" ? "pwrind" : e.kind === "cap" ? "rfcap" : e.kind === "ind" ? "rfind" : "bead") : null) : p.t === "C" ? "rfcap" : p.t === "L" ? "rfind" : null;
  partsBrowser("", { ids, start, what: ids.length > 1 ? `${ids.length} parts` : p.ref || (e ? e.name : PDEF[p.t].name) });
}
function replaceWith(ids, t, opts) {
  let [, ty, ln] = t.split(":"); if (ty === "mtone") { ty = "VAC"; opts = { ...opts, v: MTDEF() }; } if (!PDEF[ty] || ["note", "label", "gnd", "vprobe", "dprobe", "iprobe", "pwr", "eqn"].includes(ty)) { toast("That can't replace a part — pick a component.", true); return; }
  snap(); let n = 0; const moved = [];
  ids.forEach(id => {
    const i = doc.parts.findIndex(q => q.id === id); if (i < 0) return; const o = doc.parts[i];
    const np = mkPart(ty, o.x, o.y, ty === "lib" ? { lib: ln, ref: o.ref } : { ref: o.ref, ...(opts.v ? { v: opts.v } : {}) });
    Object.assign(np, { id: o.id, rot: o.rot, mir: o.mir }); if (o.off && canOff(np)) np.off = true; if (o.hidepn !== undefined) np.hidepn = o.hidepn;
    if (refPre(np) !== refPre(o)) np.ref = PDEF[np.t].pre ? nextRef(refPre(np), [np]) : "";
    const pk = q => pinsW(q).map(v => K(v.x, v.y)).sort().join(" ");
    if (pk(o) !== pk(np)) moved.push(np.ref || ln || ty);
    doc.parts[i] = np; n++;
  });
  sel = new Set(ids); segSel = null; changed();
  const name = ty === "lib" ? ln : PDEF[ty].name;
  toast(moved.length ? `Changed to ${name}. Its pins sit differently from the old part — check the wiring of ${moved.join(", ")}.` : `Changed ${n} part${n === 1 ? "" : "s"} to ${name}.`, !!moved.length);
}
function setTool(t, opts = {}) {
  if (replaceIds && t.startsWith("place:")) { const ids = replaceIds; replaceIds = null; replaceWith(ids, t, opts); return; }
  tool = t; draft = null; ghost = null; hot = null; if (t !== "paste") pasteG = null;
  if (t.startsWith("place:") || t === "paste" || t === "wire") { if (!isShown("sch")) showTab("sch"); }
  if (t.startsWith("place:")) {
    const [, ty, ln] = t.split(":");
    ghost = ty === "lib" ? { ...mkPart("lib", 0, 0, { lib: ln }), id: "ghost" } : ty === "pwr" ? { ...mkPart("label", 0, 0, { v: { name: pwrAuto(lastPwr), dc: lastPwr, pwr: "1" } }), id: "ghost" }
      : ty === "mtone" ? { ...mkPart("VAC", 0, 0, { v: MTDEF() }), id: "ghost" } : ty === "eqn" ? { ...mkPart("note", 0, 0, { v: { ...PDEF.note.def, eqn: "1", text: "cap = 10n", size: "12" } }), id: "ghost" } : { ...mkPart(ty, 0, 0, opts.v ? { v: opts.v } : {}), id: "ghost" };
    if (lastMouse) { ghost.x = sn(lastMouse[0]); ghost.y = sn(lastMouse[1]); }
  }
  $$("[data-tool]").forEach(b => b.setAttribute("aria-pressed", b.dataset.tool === t ? "true" : "false"));
  setHint(); svg.style.cursor = t === "select" ? "default" : "crosshair";
  render();
}
let lastMouse = null, drag = null, rdrag = null, lastDown = null, tagDrag = null, opDrag = null, txtDrag = null, segDrag = null, segSel = null;
const snapStr = () => JSON.stringify({ parts: doc.parts, wires: doc.wires });
function draftPts() {
  if (!draft) return [];
  const pts = draft.pts.slice(), last = pts[pts.length - 1], c = draft.cur;
  if (c && (c[0] !== last[0] || c[1] !== last[1])) { const corner = draft.hv ? [c[0], last[1]] : [last[0], c[1]]; if (corner[0] !== last[0] || corner[1] !== last[1]) pts.push(corner); pts.push(c); }
  return pts;
}
function cleanPts(pts) {
  const o = []; pts.forEach(p => { if (!o.length || o[o.length - 1][0] !== p[0] || o[o.length - 1][1] !== p[1]) o.push([p[0], p[1]]); });
  for (let i = o.length - 2; i > 0; i--) { const a = o[i - 1], b = o[i], c = o[i + 1]; if ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])) o.splice(i, 1); }
  return o;
}
// after every edit, keep the wiring clean (Altium style):
//  - a wire piece that runs under a part straight from one of its pins to another is removed: a part dropped on a wire
//    is inserted into it instead of being shorted by it (and its pins don't get junction dots)
//  - two wires that just meet end to end (nothing else at that point) become one wire
//  - empty / zero-length wires go
function tidy() {
  if (!doc) return;
  const pinOwn = new Map(); doc.parts.forEach(p => { if (["note", "label", "gnd", "vprobe"].includes(p.t)) return; pinsW(p).forEach(q => { const k = K(q.x, q.y); if (!pinOwn.has(k)) pinOwn.set(k, []); pinOwn.get(k).push(p); }); });
  const allPins = new Set(); doc.parts.forEach(p => { if (p.t !== "note") pinsW(p).forEach(q => allPins.add(K(q.x, q.y))); });
  let ws = doc.wires.map(w => ({ ...w, pts: cleanPts(w.pts) })).filter(w => w.pts.length >= 2);
  const under = (u, v) => { const a = pinOwn.get(K(...u)), b = pinOwn.get(K(...v)); if (!a || !b) return false;
    const mx = (u[0] + v[0]) / 2, my = (u[1] + v[1]) / 2;
    return a.some(p => b.includes(p) && (() => { const bx = wbox(p); return mx > bx[0] + 1 && mx < bx[2] - 1 && my > bx[1] + 1 && my < bx[3] - 1; })()); };
  const out = [];
  ws.forEach(w => {
    const cps = []; allPins.forEach(k => cps.push(k.split(",").map(Number))); ws.forEach(o => { if (o !== w) o.pts.forEach(q => cps.push(q)); });
    const ex = [w.pts[0]];
    for (let i = 1; i < w.pts.length; i++) { const p0 = w.pts[i - 1], p1 = w.pts[i];
      cps.filter(([x, y]) => onSeg(x, y, p0, p1)).sort((u, v) => Math.abs(u[0] - p0[0]) + Math.abs(u[1] - p0[1]) - Math.abs(v[0] - p0[0]) - Math.abs(v[1] - p0[1])).forEach(q => { const l = ex[ex.length - 1]; if (l[0] !== q[0] || l[1] !== q[1]) ex.push([q[0], q[1]]); });
      ex.push(p1); }
    let bad = false; for (let i = 1; i < ex.length; i++) if (under(ex[i - 1], ex[i])) { bad = true; break; }
    if (!bad) { out.push(w); return; }
    let cur = [ex[0]], j = 0;
    for (let i = 1; i < ex.length; i++) { if (under(ex[i - 1], ex[i])) { if (cur.length >= 2) out.push({ ...w, id: j++ ? w.id + "_u" + j : w.id, pts: cleanPts(cur) }); cur = [ex[i]]; } else cur.push(ex[i]); }
    if (cur.length >= 2) out.push({ ...w, id: j++ ? w.id + "_u" + j : w.id, pts: cleanPts(cur) });
  });
  ws = out.filter(w => w.pts.length >= 2);
  // merge wires that meet only each other at an end
  for (let guard = 0; guard < 500; guard++) {
    const cnt = new Map(), add = k => cnt.set(k, (cnt.get(k) || 0) + 1);
    ws.forEach(w => w.pts.forEach(q => add(K(...q))));
    const inside = (x, y) => ws.some(o => o.pts.some((q, i) => i && onSeg(x, y, o.pts[i - 1], q)));
    let done = true;
    outer: for (let i = 0; i < ws.length; i++) for (const ei of [0, 1]) {
      const a = ws[i], pa = ei ? a.pts[a.pts.length - 1] : a.pts[0], k = K(...pa);
      if (cnt.get(k) !== 2 || allPins.has(k) || inside(...pa)) continue;
      for (let j = 0; j < ws.length; j++) { if (j === i) continue; const b = ws[j], bs = b.pts[0], be = b.pts[b.pts.length - 1];
        const ej = bs[0] === pa[0] && bs[1] === pa[1] ? 0 : be[0] === pa[0] && be[1] === pa[1] ? 1 : -1; if (ej < 0) continue;
        if (sel.has(a.id) !== sel.has(b.id)) continue;
        const A = ei ? a.pts : [...a.pts].reverse(), B = ej ? [...b.pts].reverse() : b.pts;
        ws[i] = { ...a, pts: cleanPts([...A, ...B.slice(1)]) }; ws.splice(j, 1); done = false; break outer; }
    }
    if (done) break;
  }
  doc.wires = ws;
  if (segSel) { const w = ws.find(x => x.id === segSel.wid); if (!w || !w.pts[segSel.k + 1]) segSel = null; }
}
// end the wire being drawn. keep=false (Esc / right-click): a wire started by clicking a pin (auto) that never reached a
// connection is dropped — no stray stubs on pins; in the wire tool (W) the placed corners are kept, like Altium.
// A wire started from a pin returns to Select when it is done; the wire tool stays active.
function finishWire(keep = true) {
  const d = draft; draft = null; let made = false;
  if (d) { const pts = cleanPts(d.pts); if (pts.length >= 2 && (keep || !d.auto)) { snap(); doc.wires.push({ id: nid(), pts }); made = true; } }
  if (d && d.auto) setTool("select");
  if (made) changed(); else render();
}
svg.addEventListener("contextmenu", e => e.preventDefault());
// no browser context menu anywhere in the app (our own menus open under the cursor and would otherwise receive it);
// text fields keep it for copy / paste
document.addEventListener("contextmenu", e => { const t = e.target; if (t && t.closest && t.closest("input:not([type=checkbox]):not([type=radio]):not([type=color]), textarea, [contenteditable=true]")) return; e.preventDefault(); }, true);
// Altium style: wheel = scroll up/down · Shift+wheel = scroll sideways · Ctrl+wheel (or trackpad pinch) = zoom at the cursor
const wheelPx = (e, d) => d * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1);
const capPx = d => Math.sign(d) * Math.min(Math.abs(d), 240);
svg.addEventListener("wheel", e => { e.preventDefault();
  if (e.ctrlKey || e.metaKey) {   // ±100 px per mouse notch → ×1.15; small pinch steps zoom smoothly
    const r = svg.getBoundingClientRect(), d = Math.max(-100, Math.min(100, wheelPx(e, e.deltaY)));
    zoomAt(Math.pow(1.15, -d / 100), e.clientX - r.left, e.clientY - r.top); render(); return;
  }
  let dx = wheelPx(e, e.deltaX), dy = wheelPx(e, e.deltaY);
  if (e.shiftKey) { dx = dx || dy; dy = 0; }   // some browsers already turn Shift+wheel into deltaX
  view.tx -= capPx(dx); view.ty -= capPx(dy); applyView(); render(); }, { passive: false });
svg.addEventListener("pointerdown", e => {
  svg.setPointerCapture(e.pointerId);
  const [wx, wy] = toW(e), gx = sn(wx), gy = sn(wy);
  if (e.button === 2 || e.button === 1) { rdrag = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty, moved: false, btn: e.button, wx, wy, cx: e.clientX, cy: e.clientY }; return; }
  if (e.button !== 0) return;
  if (tool === "paste") { dropPaste(gx, gy); return; }
  if (tool === "wire") {
    const np = nearPin(wx, wy); const p = np ? [np.x, np.y] : [gx, gy];
    const now = performance.now(), dblW = draft && draft.lastClick && now - draft.lastClick.t < 400 && draft.lastClick.p[0] === p[0] && draft.lastClick.p[1] === p[1];   // pointer events carry no click count: time it ourselves
    if (!draft) { draft = { pts: [p], cur: p, hv: true, lastClick: { t: now, p } }; render(); return; }
    if (dblW) { finishWire(true); return; }   // double-click: end the wire here
    draft.cur = p; draft.pts = draftPts(); draft.lastClick = { t: now, p };
    const start = draft.pts[0];
    if (isConn(p[0], p[1]) && !(p[0] === start[0] && p[1] === start[1])) finishWire(true); else render();
    return;
  }
  if (tool.startsWith("place:")) {
    snap(); const p = { ...ghost, id: nid(), v: { ...ghost.v } };
    if (p.t === "port") { p.v.num = String(nextPortNum()); p.ref = "PORT" + p.v.num; }
    else if (PDEF[p.t].pre) p.ref = nextRef(refPre(p));
    doc.parts.push(p); sel = new Set([p.id]); segSel = null;
    if (ghost.t === "port") { ghost.v.num = String(nextPortNum()); ghost.ref = "PORT" + ghost.v.num; } else ghost.ref = PDEF[p.t].pre ? nextRef(refPre(p)) : "";
    changed();
    if (p.t === "note") { setTool("select"); noteDialog(p, null); }
    return;
  }
  const now = performance.now(), dbl = id => lastDown && lastDown.id === id && now - lastDown.t < 450;
  const ot = opTagAt(wx, wy);
  if (ot && !e.shiftKey) { opDrag = { g: ot, sx: wx, sy: wy, dx0: ot.x - ot.ax, dy0: ot.y - ot.ay, moved: false, prev: JSON.stringify(doc.opTags || {}) }; return; }
  const tag = probeTagAt(wx, wy), tx = tag ? null : textAt(wx, wy);
  if (tx && !e.shiftKey) {
    const key = tx.p.id + ":" + tx.k;
    if (dbl(key)) { lastDown = null; inlineEdit(tx.p, tx.k); return; }
    lastDown = { id: key, t: now }; sel = new Set([tx.p.id]); segSel = null;
    txtDrag = { p: tx.p, k: tx.k, sx: wx, sy: wy, o0: (tx.p.to && tx.p.to[tx.k]) || [0, 0], orig: snapStr(), moved: false };
    render(); return;
  }
  if (tag && !e.shiftKey) {   // drag only the probe's label box; double-click renames
    if (dbl(tag.id + ":tag")) { lastDown = null; inlineEdit(tag, "ref"); return; }
    lastDown = { id: tag.id + ":tag", t: now }; sel = new Set([tag.id]); segSel = null; const g = probeGeo(tag);
    tagDrag = { p: tag, sx: wx, sy: wy, ox: g.rx - tag.x, oy: g.ry - tag.y, orig: snapStr(), moved: false };
    render(); return;
  }
  const np = nearPin(wx, wy, 5), hp = hitPart(wx, wy), hs = hp ? null : hitSeg(wx, wy);
  if (hp && dbl(hp.id)) { lastDown = null; sel = new Set([hp.id]); render(); if (hp.t === "label" && !isPwr(hp)) inlineEdit(hp, "name"); else if (hp.t === "note") noteDialog(hp, null); else propsDialog(hp); return; }
  if (np && np.part && !["vprobe", "note"].includes(np.part.t) && !(hp && hp.t === "label" && np.part === hp && !e.altKey && dist2(wx, wy, np) > 9)) { setTool("wire"); draft = { pts: [[np.x, np.y]], cur: [np.x, np.y], hv: true, auto: true, lastClick: { t: performance.now(), p: [np.x, np.y] } }; render(); return; }
  lastDown = { id: hp ? hp.id : hs ? hs.w.id + ":" + hs.k : null, t: now };
  if (hp) {
    segSel = null;
    if (!sel.has(hp.id)) { if (!e.shiftKey) sel.clear(); sel.add(hp.id); } else if (e.shiftKey) { sel.delete(hp.id); render(); return; }
    startDrag(gx, gy); render(); return;
  }
  if (hs) {
    if (sel.has(hs.w.id) && sel.size > 1 && !e.shiftKey) { segSel = null; startDrag(gx, gy); render(); return; }
    if (e.shiftKey) { sel.has(hs.w.id) ? sel.delete(hs.w.id) : sel.add(hs.w.id); segSel = null; render(); return; }
    sel.clear(); segSel = { wid: hs.w.id, k: hs.k };
    segDrag = { wid: hs.w.id, k: hs.k, x0: gx, y0: gy, base: snapStr(), moved: false };
    render(); return;
  }
  if (!e.shiftKey) { sel.clear(); segSel = null; }
  band = { x0: wx, y0: wy, x1: wx, y1: wy }; render();
});
const dist2 = (x, y, q) => (x - q.x) ** 2 + (y - q.y) ** 2;
// Ctrl + arrow keys move the selection one grid step (Shift: five), keeping connections like a mouse drag.
// Presses in quick succession count as one move, so one undo takes it all back.
let nudge = null;
function nudgeSel(ux, uy, big) {
  if (!sel.size || drag || draft || ghost || tool === "paste") return false;
  const ids = [...sel].sort().join(), now = Date.now(), step = G * (big ? 5 : 1);
  const cont = nudge && nudge.ids === ids && now - nudge.t < 1200 && nudge.rev === circuitRev;
  if (!cont) { startDrag(0, 0); nudge = { base: drag.base, cx: drag.cx, cy: drag.cy, dx: 0, dy: 0 }; drag = null; undoS.push(nudge.base); redoS = []; }
  nudge.dx += ux * step; nudge.dy += uy * step;
  applyDrag({ base: nudge.base, rot: 0, cx: nudge.cx, cy: nudge.cy, dx: nudge.dx, dy: nudge.dy, brk: false });
  segSel = null; changed();
  nudge.ids = [...sel].sort().join(); nudge.t = Date.now(); nudge.rev = circuitRev;
  return true;
}
function startDrag(gx, gy) {
  const ps = doc.parts.filter(p => sel.has(p.id)); let cx = gx, cy = gy;
  if (ps.length === 1) { cx = ps[0].x; cy = ps[0].y; } else if (ps.length) { cx = sn(ps.reduce((a, p) => a + p.x, 0) / ps.length); cy = sn(ps.reduce((a, p) => a + p.y, 0) / ps.length); }
  drag = { x0: gx, y0: gy, base: snapStr(), moved: false, rot: 0, cx, cy, dx: 0, dy: 0, brk: false };
}
svg.addEventListener("pointermove", e => {
  const [wx, wy] = toW(e); lastMouse = [wx, wy];
  const gx = sn(wx), gy = sn(wy);
  if (rdrag) { const dx = e.clientX - rdrag.x, dy = e.clientY - rdrag.y; if (Math.abs(dx) + Math.abs(dy) > 3) rdrag.moved = true; if (rdrag.moved) { view.tx = rdrag.tx + dx; view.ty = rdrag.ty + dy; applyView(); } return; }
  if (opDrag) { const d = opDrag; d.moved = true; doc.opTags ||= {}; doc.opTags[d.g.key] = { dx: Math.round(d.dx0 + wx - d.sx), dy: Math.round(d.dy0 + wy - d.sy) }; render(); return; }
  if (txtDrag) { const t = txtDrag; t.moved = true; t.p.to = { ...(t.p.to || {}), [t.k]: [Math.round(t.o0[0] + wx - t.sx), Math.round(t.o0[1] + wy - t.sy)] }; render(); return; }
  if (tagDrag) { const t = tagDrag; t.moved = true; t.p.v = { ...t.p.v, ox: Math.round((t.ox + wx - t.sx) / 2) * 2, oy: Math.round((t.oy + wy - t.sy) / 2) * 2 }; render(); return; }
  if (drag) { const dx = gx - drag.x0, dy = gy - drag.y0; if (dx !== drag.dx || dy !== drag.dy || e.ctrlKey !== drag.brk) { drag.moved = drag.moved || !!(dx || dy); drag.dx = dx; drag.dy = dy; drag.brk = e.ctrlKey; if (drag.moved || drag.rot) { applyDrag(drag); render(); } } return; }
  if (segDrag) { const dx = gx - segDrag.x0, dy = gy - segDrag.y0; if (dx || dy || segDrag.moved) { segDrag.moved = true; applySeg(segDrag, dx, dy, e.ctrlKey); render(); } return; }
  if (band) { band.x1 = wx; band.y1 = wy; render(); return; }
  if (ghost) { ghost.x = gx; ghost.y = gy; render(); return; }
  if (tool === "paste") { render(); return; }
  if (tool === "wire") { const np = nearPin(wx, wy); hot = np ? [np.x, np.y] : null; if (draft) draft.cur = np ? [np.x, np.y] : [gx, gy]; render(); return; }
  if (tool === "select") { svg.style.cursor = opTagAt(wx, wy) || probeTagAt(wx, wy) || textAt(wx, wy) ? "move" : hitSeg(wx, wy) ? "pointer" : "default"; const np = probeTagAt(wx, wy) ? null : nearPin(wx, wy, 5); const h2 = np && np.part && !["vprobe", "note"].includes(np.part.t) ? [np.x, np.y] : null; if (String(h2) !== String(hot)) { hot = h2; render(); } }
});
svg.addEventListener("pointerup", () => {
  if (rdrag) { const was = rdrag; rdrag = null; if (!was.moved && was.btn === 2) { if (ghost) { ghost.rot = (ghost.rot + 1) & 3; render(); } else if (tool === "paste") rotatePaste(); else if (draft) finishWire(false); else if (tool !== "select") setTool("select"); else ctxMenu(was); } return; }
  if (opDrag) { if (opDrag.moved) persist(); opDrag = null; return; }
  if (txtDrag) { if (txtDrag.moved) { lastDown = null; undoS.push(txtDrag.orig); redoS = []; changed(); } txtDrag = null; return; }
  if (tagDrag) { if (tagDrag.moved) { lastDown = null; undoS.push(tagDrag.orig); redoS = []; changed(); } tagDrag = null; return; }
  if (drag) { if (drag.moved || drag.rot) { undoS.push(drag.base); redoS = []; lastDown = null; changed(); } drag = null; return; }
  if (segDrag) { if (segDrag.moved) { lastDown = null; undoS.push(segDrag.base); redoS = []; tidy(); const w = doc.wires.find(x => x.pts.some((q, i) => i && segDist(lastMouse[0], lastMouse[1], x.pts[i - 1], q) < 1e-6 + 6 / view.s)) || doc.wires.find(x => x.id === segDrag.wid); if (w) segDrag.wid = w.id; const w0 = doc.wires.find(x => x.id === segDrag.wid); if (w) { const k = w.pts.findIndex((q, i) => i < w.pts.length - 1 && segDist(lastMouse[0], lastMouse[1], q, w.pts[i + 1]) < 1e-6 + 6 / view.s); segSel = { wid: w.id, k: Math.max(0, k) }; } changed(); } segDrag = null; return; }
  if (band) {
    const x0 = Math.min(band.x0, band.x1), x1 = Math.max(band.x0, band.x1), y0 = Math.min(band.y0, band.y1), y1 = Math.max(band.y0, band.y1);
    if (x1 - x0 > 2 || y1 - y0 > 2) {   // touching selection (Altium style): anything the rectangle touches
      const touch = b => b[0] <= x1 && b[2] >= x0 && b[1] <= y1 && b[3] >= y0;
      doc.parts.forEach(p => { if (touch(wbox(p))) sel.add(p.id); });
      doc.wires.forEach(w => { for (let i = 1; i < w.pts.length; i++) { const a = w.pts[i - 1], c = w.pts[i]; if (touch([Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1])])) { sel.add(w.id); break; } } });
    }
    band = null; render();
  }
});
// Esc while dragging: put everything back the way it was
function cancelOp() {
  let did = false;
  if (drag) { const o = JSON.parse(drag.base); doc.parts = o.parts; doc.wires = o.wires; drag = null; did = true; }
  if (segDrag) { const o = JSON.parse(segDrag.base); doc.parts = o.parts; doc.wires = o.wires; segDrag = null; did = true; }
  if (txtDrag) { const o = JSON.parse(txtDrag.orig); doc.parts = o.parts; doc.wires = o.wires; txtDrag = null; did = true; }
  if (tagDrag) { const o = JSON.parse(tagDrag.orig); doc.parts = o.parts; doc.wires = o.wires; tagDrag = null; did = true; }
  if (opDrag) { doc.opTags = JSON.parse(opDrag.prev); opDrag = null; did = true; }
  if (band) { band = null; did = true; }
  if (did) { lastDown = null; netCache = null; sel = new Set([...sel].filter(id => doc.parts.some(p => p.id === id) || doc.wires.some(w => w.id === id))); render(); }
  return did;
}
// end of a wire follows a moving connection point, keeping the wire orthogonal
function stretchEnd(pts, end, to) {
  pts = pts.map(q => [...q]);
  const n = pts.length, nb = end === 0 ? 1 : n - 2, P = pts[end], Q = pts[nb];
  const horiz = P[1] === Q[1] && P[0] !== Q[0], vert = P[0] === Q[0] && P[1] !== Q[1];
  pts[end] = [to[0], to[1]];
  if (n === 2 || (!horiz && !vert)) { const corner = horiz ? [Q[0], to[1]] : [to[0], Q[1]]; if (end === 0) pts.splice(1, 0, corner); else pts.splice(n - 1, 0, corner); }
  else if (horiz) pts[nb] = [Q[0], to[1]]; else pts[nb] = [to[0], Q[1]];
  return pts;
}
// move (and rotate) the selection; wires attached to it stretch unless Ctrl is held
function applyDrag(d) {
  const o = JSON.parse(d.base), rot = d.rot & 3, dx = d.dx, dy = d.dy, cx = d.cx, cy = d.cy, brk = d.brk;
  const T = (x, y) => { let X = x - cx, Y = y - cy; for (let k = 0; k < rot; k++) { const t = X; X = -Y; Y = t; } return [cx + X + dx, cy + Y + dy]; };
  const mv = new Map(), fixedPin = new Set();
  doc.parts = o.parts.map(p => {
    if (!sel.has(p.id)) { pinsW(p).forEach(q => fixedPin.add(K(q.x, q.y))); return p; }
    const [nx, ny] = T(p.x, p.y), np = { ...p, x: nx, y: ny, rot: (p.rot + rot) & 3, ...(d.mir ? { mir: !p.mir } : {}) };
    if (rot || d.mir) { delete np.to; if (np.t === "vprobe") { np.v = { ...np.v }; delete np.v.ox; delete np.v.oy; } }
    const a = pinsW(p), b = pinsW(np); a.forEach((q, i) => mv.set(K(q.x, q.y), [b[i].x, b[i].y]));
    return np;
  });
  {   // split wires that will change shape at every point where something that stays put touches their middle (a pin or another wire's end):
      // the contact becomes a fixed wire end, so reshaping cannot pull the wire off it
    const fixedEnd = new Set(fixedPin); o.wires.forEach(w => { if (!sel.has(w.id)) { fixedEnd.add(K(...w.pts[0])); fixedEnd.add(K(...w.pts[w.pts.length - 1])); } });
    const selSegs = o.wires.filter(w => sel.has(w.id));
    const moving = w => { const n = w.pts.length; return [0, n - 1].some(i => mv.has(K(...w.pts[i])) || selSegs.some(sw => sw.pts.some((q, j) => j && (onSeg(w.pts[i][0], w.pts[i][1], sw.pts[j - 1], q) || (q[0] === w.pts[i][0] && q[1] === w.pts[i][1]))))); };
    mv.forEach((_, k) => fixedEnd.add(k));   // moving pins on a wire's middle are contacts too
    const fxs = [...fixedEnd].map(k => k.split(",").map(Number));
    o.wires = o.wires.flatMap(w => {
      if (sel.has(w.id) || !moving(w)) return [w];
      const out = [], n = w.pts.length; let cur = [w.pts[0]];
      for (let i = 1; i < n; i++) {
        const a = w.pts[i - 1], b = w.pts[i];
        fxs.filter(([x, y]) => onSeg(x, y, a, b)).sort((p, q) => Math.abs(p[0] - a[0]) + Math.abs(p[1] - a[1]) - Math.abs(q[0] - a[0]) - Math.abs(q[1] - a[1])).forEach(pt => { cur.push(pt); out.push(cur); cur = [pt]; });
        cur.push(b);
        if (i < n - 1 && fixedEnd.has(K(...b))) { out.push(cur); cur = [b]; }
      }
      out.push(cur);
      return out.length === 1 ? [w] : out.map((pts, j) => ({ ...w, id: j ? w.id + "_s" + j : w.id, pts }));
    });
  }
  const selW = o.wires.filter(w => sel.has(w.id)), unselW = o.wires.filter(w => !sel.has(w.id));
  const onSelSeg = (x, y) => selW.some(w => w.pts.some((q, i) => i && onSeg(x, y, w.pts[i - 1], q)));
  selW.forEach(w => w.pts.forEach(([x, y]) => mv.set(K(x, y), T(x, y))));
  const vtx = new Set(); o.wires.forEach(w => w.pts.forEach(q => vtx.add(K(q[0], q[1]))));
  const stretched = [];
  doc.wires = o.wires.map(w => {
    if (sel.has(w.id)) return { ...w, pts: w.pts.map(([x, y]) => T(x, y)) };
    if (brk) return w;
    // a wire end follows a moving pin — unless a part that stays put also has a pin there: then the wire belongs to that part and stays
    const n = w.pts.length, tgt = i => { const k = K(...w.pts[i]); if (fixedPin.has(k) && !selW.some(sw => sw.pts.some(q => K(...q) === k))) return null; return mv.get(k) || (onSelSeg(...w.pts[i]) ? T(...w.pts[i]) : null); };
    const A = tgt(0), B = tgt(n - 1);
    if (A && B && !rot && A[0] - w.pts[0][0] === dx && A[1] - w.pts[0][1] === dy && B[0] - w.pts[n - 1][0] === dx && B[1] - w.pts[n - 1][1] === dy) return { ...w, pts: w.pts.map(([x, y]) => [x + dx, y + dy]) };
    if (!A && !B) return w;
    let pts = w.pts;
    if (A) pts = stretchEnd(pts, 0, A);
    if (B) pts = stretchEnd(pts, pts.length - 1, B);
    const nw = { ...w, pts: cleanPts(pts) }; stretched.push([nw, w]); return nw;
  });
  let rt = null;
  if (stretched.length) { rt = rbRouter(new Set(stretched.map(([w]) => w.id))); const fixed = new Map(stretched.map(([nw, w]) => [nw.id, fixStretched(rt, nw, w)])); doc.wires = doc.wires.map(w => fixed.get(w.id) || w); }
  if (!brk) { const need = [];
    mv.forEach((to, k) => {   // a pin that touched another pin or the middle of a wire: keep it connected with a new wire
      const [x0, y0] = k.split(",").map(Number); if (to[0] === x0 && to[1] === y0 || (vtx.has(k) && !fixedPin.has(k))) return;
      if (fixedPin.has(k) || unselW.some(w => w.pts.some((q, i) => i && onSeg(x0, y0, w.pts[i - 1], q)))) need.push([[x0, y0], to]);
    });
    if (need.length) { rt ||= rbRouter(); need.forEach(([a, b]) => doc.wires.push({ id: "rb" + nid(), pts: rt(a, b) })); }
  }
  netCache = null;
}
// route for a rubber-band wire: orthogonal, never touching a connection point other than its own two ends and
// never running along another wire (either would short two nets); tries L, then Z shapes, then wider detours
function rbRouter(skip = new Set()) {
  const pts = new Set(), segs = [];
  doc.parts.forEach(p => { if (p.t !== "note") pinsW(p).forEach(q => pts.add(K(q.x, q.y))); });
  doc.wires.forEach(w => { if (skip.has(w.id)) return; w.pts.forEach(q => pts.add(K(q[0], q[1]))); for (let i = 1; i < w.pts.length; i++) segs.push([w.pts[i - 1], w.pts[i]]); });
  const boxes = doc.parts.filter(p => !["label", "gnd", "note", "vprobe"].includes(p.t)).map(wbox);
  const okSeg = (a, b, ends) => {
    if (a[0] === b[0] && a[1] === b[1]) return true;
    for (const k of pts) { if (ends.has(k)) continue; const [x, y] = k.split(",").map(Number); if (onSeg(x, y, a, b) || (x === a[0] && y === a[1]) || (x === b[0] && y === b[1])) return false; }
    for (const [c, d] of segs) {   // collinear overlap with an existing wire
      if (a[0] === b[0] && c[0] === d[0] && a[0] === c[0]) { const lo = Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1])), hi = Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1])); if (hi > lo) return false; }
      if (a[1] === b[1] && c[1] === d[1] && a[1] === c[1]) { const lo = Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0])), hi = Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0])); if (hi > lo) return false; }
    }
    return true;
  };
  const cross = (a, b) => boxes.reduce((n, bx) => { const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]); return n + (x1 > bx[0] + 1 && x0 < bx[2] - 1 && y1 > bx[1] + 1 && y0 < bx[3] - 1 ? 1 : 0); }, 0);
  // fallback: shortest orthogonal path on the 10-unit grid (few bends), avoiding foreign points and running along wires
  const maze = (a, b, ends) => {
    const hE = new Set(), vE = new Set();
    segs.forEach(([c, d]) => { if (c[1] === d[1]) for (let x = Math.min(c[0], d[0]); x < Math.max(c[0], d[0]); x += G) hE.add(x + "," + c[1]); else if (c[0] === d[0]) for (let y = Math.min(c[1], d[1]); y < Math.max(c[1], d[1]); y += G) vE.add(c[0] + "," + y); });
    const x0 = Math.min(a[0], b[0]) - 120, x1 = Math.max(a[0], b[0]) + 120, y0 = Math.min(a[1], b[1]) - 120, y1 = Math.max(a[1], b[1]) + 120;
    const D = [[G, 0], [-G, 0], [0, G], [0, -G]], dist = new Map(), prev = new Map(), q = [[0, a[0], a[1], -1]];
    const key = (x, y, d) => x + "," + y + "," + d; dist.set(key(a[0], a[1], -1), 0);
    let it = 0;
    while (q.length && it++ < 60000) {
      let bi = 0; for (let i = 1; i < q.length; i++) if (q[i][0] < q[bi][0]) bi = i;
      const [c, x, y, d] = q.splice(bi, 1)[0]; if (c > (dist.get(key(x, y, d)) ?? Infinity)) continue;
      if (x === b[0] && y === b[1]) { const path = []; let k = key(x, y, d); while (k) { const [px, py] = k.split(",").map(Number); path.unshift([px, py]); k = prev.get(k); } return cleanPts(path); }
      D.forEach(([ddx, ddy], nd) => {
        const nx = x + ddx, ny = y + ddy; if (nx < x0 || nx > x1 || ny < y0 || ny > y1) return;
        const nk = K(nx, ny); if (pts.has(nk) && !ends.has(nk)) return;
        if (ddy === 0 ? hE.has(Math.min(x, nx) + "," + y) : vE.has(x + "," + Math.min(y, ny))) return;
        const cost = c + G + (d >= 0 && d !== nd ? 30 : 0), k2 = key(nx, ny, nd);
        if (cost < (dist.get(k2) ?? Infinity)) { dist.set(k2, cost); prev.set(k2, key(x, y, d)); q.push([cost, nx, ny, nd]); }
      });
    }
    return null;
  };
  const add = p => { p.forEach(q => pts.add(K(q[0], q[1]))); for (let i = 1; i < p.length; i++) segs.push([p[i - 1], p[i]]); };
  const route = (a, b) => {
    const ends = new Set([K(...a), K(...b)]), c = [];
    c.push([a, [b[0], a[1]], b], [a, [a[0], b[1]], b]);
    const mx = Math.round((a[0] + b[0]) / 2 / G) * G, my = Math.round((a[1] + b[1]) / 2 / G) * G;
    for (const d of [0, 10, -10, 20, -20, 30, -30, 40, -40, 60, -60]) { c.push([a, [mx + d, a[1]], [mx + d, b[1]], b], [a, [a[0], my + d], [b[0], my + d], b]); }
    for (const d of [20, -20, 40, -40, 60, -60, 80, -80]) { c.push([a, [a[0] + d, a[1]], [a[0] + d, b[1]], b], [a, [a[0], a[1] + d], [b[0], a[1] + d], b], [a, [a[0], a[1] + d], [b[0] + d, a[1] + d], [b[0] + d, b[1]], b]); }
    let best = null, bs = Infinity;
    c.forEach(p => { p = cleanPts(p); let good = true; for (let i = 1; i < p.length && good; i++) good = okSeg(p[i - 1], p[i], ends); if (!good) return;
      let len = 0; for (let i = 1; i < p.length; i++) len += Math.abs(p[i][0] - p[i - 1][0]) + Math.abs(p[i][1] - p[i - 1][1]);
      let crs = 0; for (let i = 1; i < p.length; i++) crs += cross(p[i - 1], p[i]);
      const sc = len + 40 * (p.length - 2) + 200 * crs; if (sc < bs) { bs = sc; best = p; } });
    best ||= maze(a, b, ends) || cleanPts([a, [b[0], a[1]], b]);
    add(best); return best;
  };
  route.add = add; route.ok = okSeg; return route;
}
// a wire whose end followed a moving pin: if its new part touches a foreign pin / wire, re-route that part
function fixStretched(rt, w, orig) {
  const p = w.pts, o = orig.pts, oi = new Set(o.slice(1, -1).map(q => K(q[0], q[1]))), own = new Set([K(...p[0]), K(...p[p.length - 1])]);
  p.slice(1, -1).forEach(q => { if (oi.has(K(q[0], q[1]))) own.add(K(q[0], q[1])); });   // its own corners that were already there
  const same = (i, j) => p[i] && o[j] && p[i][0] === o[j][0] && p[i][1] === o[j][1];
  let bad = false;
  for (let i = 1; i < p.length && !bad; i++) { const unchanged = o.some((q, j) => j && same(i - 1, j - 1) && same(i, j)); if (!unchanged && !rt.ok(p[i - 1], p[i], own)) bad = true; }
  if (!bad) { rt.add(p); return w; }
  const endMoved = !(p[p.length - 1][0] === o[o.length - 1][0] && p[p.length - 1][1] === o[o.length - 1][1]), startMoved = !(p[0][0] === o[0][0] && p[0][1] === o[0][1]);
  let np;
  if (endMoved && !startMoved) { let j = 0; while (j + 1 < p.length - 1 && same(j + 1, j + 1)) j++; const r = rt(p[j], p[p.length - 1]); np = [...p.slice(0, j), ...r]; }
  else if (startMoved && !endMoved) { const d = o.length - p.length; let j = p.length - 1; while (j - 1 > 0 && same(j - 1, j - 1 + d)) j--; const r = rt(p[0], p[j]); np = [...r, ...p.slice(j + 1)]; }
  else np = rt(p[0], p[p.length - 1]);
  return { ...w, pts: cleanPts(np) };
}
// drag one wire segment sideways; its neighbours and anything attached to it follow
function applySeg(d, dx, dy, brk) {   // drag one wire segment sideways (Altium style); Ctrl (brk) detaches
  const o = JSON.parse(d.base), w0 = o.wires.find(w => w.id === d.wid); if (!w0) return;
  const k = d.k, n = w0.pts.length, a = w0.pts[k], b = w0.pts[k + 1];
  if (a[0] === b[0]) dy = 0; else if (a[1] === b[1]) dx = 0;
  const na = [a[0] + dx, a[1] + dy], nb = [b[0] + dx, b[1] + dy], endA = k === 0, endB = k + 1 === n - 1;
  const pinPts = new Set(); o.parts.forEach(p => { if (p.t !== "note" && !p.off) pinsW(p).forEach(q => pinPts.add(K(q.x, q.y))); });
  const othersW = o.wires.filter(w => w.id !== d.wid);
  const attached = (x, y) => pinPts.has(K(x, y)) || othersW.some(w => w.pts.some((q, i) => (q[0] === x && q[1] === y) || (i && onSeg(x, y, w.pts[i - 1], q))));
  let pts = w0.pts.map(q => [...q]); pts[k] = na; pts[k + 1] = nb;
  // an attached end: if it is only the corner of one other wire, that wire stretches with it; if another wire runs on
  // through it in the drag direction, the end slides along that wire; otherwise a jog keeps it connected.
  // A free end simply moves with the segment.
  const follow = new Map();
  const endRule = (P, NP) => {
    if (brk || !attached(...P)) return null;
    const kP = K(...P); let ends = 0, inter = 0;
    othersW.forEach(w => w.pts.forEach((q, i) => { if (q[0] === P[0] && q[1] === P[1]) { if (i === 0 || i === w.pts.length - 1) ends++; else inter++; } else if (i && onSeg(P[0], P[1], w.pts[i - 1], q)) inter++; }));
    if (!pinPts.has(kP) && !inter && ends === 1) { follow.set(kP, NP); return null; }
    const dir = [Math.sign(NP[0] - P[0]), Math.sign(NP[1] - P[1])], L = Math.abs(NP[0] - P[0]) + Math.abs(NP[1] - P[1]); let cov = 0;
    othersW.forEach(w => { for (let i = 1; i < w.pts.length; i++) { const s0 = w.pts[i - 1], s1 = w.pts[i];
      if (!(onSeg(P[0], P[1], s0, s1) || (s0[0] === P[0] && s0[1] === P[1]) || (s1[0] === P[0] && s1[1] === P[1]))) continue;
      [s0, s1].forEach(q => { const ex = q[0] - P[0], ey = q[1] - P[1]; if ((dir[0] && !ey && Math.sign(ex) === dir[0]) || (dir[1] && !ex && Math.sign(ey) === dir[1])) cov = Math.max(cov, Math.abs(ex) + Math.abs(ey)); }); } });
    cov = Math.min(cov, L); return cov === L ? null : [P[0] + dir[0] * cov, P[1] + dir[1] * cov];
  };
  const jb = endB ? endRule(b, nb) : null, ja = endA ? endRule(a, na) : null;
  if (jb) pts.push(jb); if (ja) pts.unshift(ja);
  const mid = (x, y) => onSeg(x, y, a, b), moving = (x, y) => mid(x, y) || (x === a[0] && y === a[1] && !endA) || (x === b[0] && y === b[1] && !endB);
  doc.wires = o.wires.map(w => {
    if (w.id === d.wid) return { ...w, pts: cleanPts(pts) };
    if (brk) return w;
    const m = w.pts.length, tgt = i => { const [x, y] = w.pts[i]; if (mid(x, y)) return [x + dx, y + dy]; if (x === a[0] && y === a[1] && k > 0) return na; if (x === b[0] && y === b[1] && k + 1 < n - 1) return nb; return follow.get(K(x, y)) || null; };
    const A = tgt(0), B = tgt(m - 1); let q = w.pts;
    if (A) q = stretchEnd(q, 0, A); if (B) q = stretchEnd(q, q.length - 1, B);
    return { ...w, pts: cleanPts(q) };
  });
  if (!brk && (dx || dy)) o.parts.forEach(p => {   // a component pin on the moving part of the wire: keep it with a short stub
    if (p.t === "note" || p.t === "label" || p.t === "vprobe" || p.off) return;
    pinsW(p).forEach(q => { if (moving(q.x, q.y)) doc.wires.push({ id: "st" + p.id + q.x + "_" + q.y, pts: [[q.x, q.y], [q.x + dx, q.y + dy]] }); });
  });
  doc.parts = o.parts.map(p => (p.t === "label" || p.t === "vprobe") && !brk && moving(p.x, p.y) ? { ...p, x: p.x + dx, y: p.y + dy } : p);
  netCache = null;
}
function hitSeg(x, y) { const tol = 5 / view.s; for (let j = doc.wires.length - 1; j >= 0; j--) { const w = doc.wires[j]; for (let i = 1; i < w.pts.length; i++) if (segDist(x, y, w.pts[i - 1], w.pts[i]) <= tol) return { w, k: i - 1 }; } return null; }
// Tab: from one wire segment to the whole net
function selectNet() {
  const w = segSel ? doc.wires.find(x => x.id === segSel.wid) : doc.wires.find(x => sel.has(x.id)); if (!w) return false;
  const nt = nets(), r = nt.rootOfPt(...w.pts[0]); sel = new Set(); segSel = null;
  doc.wires.forEach(x => { if (nt.rootOfPt(...x.pts[0]) === r) sel.add(x.id); });
  doc.parts.forEach(p => { if ((p.t === "label" || p.t === "vprobe") && nt.rootOfPin(p.id, 0) === r) sel.add(p.id); });
  render(); return true;
}
function rotatePaste() {
  if (!pasteG) return; const { ax, ay } = pasteG, R = (x, y) => [ax - (y - ay), ay + (x - ax)];
  pasteG = { ...pasteG, parts: pasteG.parts.map(p => { const [x, y] = R(p.x, p.y); return { ...p, x, y, rot: (p.rot + 1) & 3, to: undefined }; }), wires: pasteG.wires.map(w => ({ ...w, pts: w.pts.map(([x, y]) => R(x, y)) })) };
  render();
}
const nextPortNum = () => Math.max(0, ...doc.parts.filter(p => p.t === "port").map(p => parseInt(p.v.num) || 0)) + 1;
// inline editing of a value, a designator or a net label name (double-click on the text)
function inlineEdit(p, k) {
  let field, cur, box;
  if (k === "ref") { field = "ref"; cur = p.ref; }
  else if (k === "name") { field = "v.name"; cur = p.v.name; }
  else { const f = { R: "value", C: "value", L: "value", VDC: "dc", I: "dc", D: "model", Q: "model", M: "model", J: "model", opamp: "gbw", port: "z" }[p.t]; if (!f) { propsDialog(p); return; } field = "v." + f; cur = p.v[f]; }
  if (k === "name") { const g = labelGeo(p); box = [g.x, g.y, g.x + g.w, g.y + g.h]; }
  else if (p.t === "vprobe") { const g = probeGeo(p); box = [g.rx, g.ry, g.rx + g.w, g.ry + g.h]; }
  else { const t = textLayout(p).find(t => t.k === k); if (!t) { propsDialog(p); return; } box = t.box; }
  const r = svg.getBoundingClientRect(), sx = r.left + view.tx + view.s * box[0], sy = r.top + view.ty + view.s * box[1];
  const inp = document.createElement("input"); inp.className = "inl"; inp.value = cur ?? ""; inp.spellcheck = false; inp.setAttribute("autocomplete", "off");
  inp.style.left = Math.max(4, sx - 6) + "px"; inp.style.top = Math.max(4, sy - 6) + "px"; inp.style.width = Math.max(90, (box[2] - box[0]) * view.s + 48) + "px";
  if (field === "v.model") { inp.setAttribute("list", "inlDev"); let dl = $("#inlDev"); if (!dl) { dl = document.createElement("datalist"); dl.id = "inlDev"; document.body.appendChild(dl); } const kinds = { D: ["d"], Q: ["npn", "pnp"], M: ["nmos", "pmos"], J: ["njf", "pjf"] }[p.t]; const opts = []; for (const d of DEV.values()) if (kinds.includes(d.d)) opts.push(d.n); dl.innerHTML = opts.map(o => `<option value="${esc(o)}">`).join(""); }
  document.body.appendChild(inp); setTimeout(() => { if (inp.isConnected) { inp.focus(); inp.select(); } }, 0);   // after the pointer press, so it keeps focus
  let done = false;
  const finish = ok => { if (done) return; done = true; const v = inp.value.trim(); inp.remove(); if (ok && v !== String(cur ?? "")) commitField(p, field, v); };
  inp.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); finish(true); } if (e.key === "Escape") { e.preventDefault(); finish(false); } });
  inp.addEventListener("blur", () => finish(true));
}
function commitField(p, field, v) {
  if (field === "ref") {
    const r = v.replace(/\s+/g, "_"); if (!r) return;
    if (doc.parts.some(q => q !== p && q.ref && q.ref.toLowerCase() === r.toLowerCase())) { toast(`“${r}” is already used.`, true); return; }
    snap(); const old = p.ref; p.ref = r; if (p.t === "port") { const n = parseInt(r.replace(/\D/g, "")); if (n) p.v = { ...p.v, num: String(n) }; }
    doc.graphs.forEach(g => { if (g.set && g.set.src === old) g.set.src = r; }); changed(); return;
  }
  const k = field.slice(2);
  if (k === "model") { const e = devGet(v); if (!e) { toast(`Model “${v}” is not in the library.`, true); return; } v = e.n; }
  else if (k !== "name" && !isFinite(E(v))) { toast(`“${v}” is not a number.`, true); return; }
  snap(); p.v = { ...p.v, [k]: k === "name" ? v : v.replace(/µ|μ/g, "u") }; changed();
}
// enable / disable in place (AWR style): a disabled part stays on the schematic but is left out of every simulation
const canOff = p => p && !["note", "vprobe", "iprobe", "dprobe"].includes(p.t);
function toggleOff(ids = sel) {
  const ps = doc.parts.filter(p => ids.has(p.id) && canOff(p)); if (!ps.length) return false;
  snap(); const dis = ps.some(p => !p.off); ps.forEach(p => { if (dis) p.off = true; else delete p.off; });
  changed(); toast(`${ps.length === 1 ? (ps[0].ref || PDEF[ps[0].t].name) : ps.length + " parts"} ${dis ? "disabled — left out of the simulation" : "enabled"}.`);
  return true;
}
function ctxMenu(r) {
  const ot = opTagAt(r.wx, r.wy);
  if (ot) { openMenu({ x: r.cx, y: r.cy }, [{ head: "DC operating-point voltage" }, { label: "Reset position", act: () => { delete (doc.opTags || {})[ot.key]; persist(); render(); }, dis: !(doc.opTags || {})[ot.key] }, { label: "Reset all voltage positions", act: () => { doc.opTags = {}; persist(); render(); } }, { label: "Hide voltages on the schematic", act: () => { opShow = false; render(); const c = $("#opShowCb"); if (c) c.checked = false; } }]); return; }
  const tx = textAt(r.wx, r.wy);
  const p = tx ? tx.p : hitPart(r.wx, r.wy), hs = p ? null : hitSeg(r.wx, r.wy), w = hs ? hs.w : null;
  if (w && !sel.has(w.id)) { sel.clear(); segSel = { wid: w.id, k: hs.k }; render(); openMenu({ x: r.cx, y: r.cy }, [{ head: "Wire segment" }, { label: "Select the whole net", sub: "Tab", act: selectNet }, { label: "Delete segment", sub: "Del", act: delSel }]); return; }
  if (!p && !w) { openMenu({ x: r.cx, y: r.cy }, [{ label: "Paste", sub: "Ctrl V", act: startPaste, dis: !clip }, { sep: 1 }, { label: "Fit to window", sub: "F", act: () => { fit(); render(); } }, { label: "Select all", sub: "Ctrl A", act: selectAll },
    ...(doc.parts.some(hasPN) ? [{ sep: 1 }, { label: doc.hidePN ? "Show all part numbers (C, L, beads)" : "Hide all part numbers (C, L, beads)", act: () => { snap(); doc.hidePN = !doc.hidePN; doc.parts.forEach(q => delete q.hidepn); changed(); } }] : [])]); return; }
  const id = (p || w).id; if (!sel.has(id)) { sel = new Set([id]); render(); }
  const items = [];
  if (p) items.push({ label: "Properties…", sub: "double-click", act: () => propsDialog(p) });
  const reps = doc.parts.filter(q => sel.has(q.id) && canChange(q));
  if (reps.length) items.push({ label: reps.length > 1 ? `Change ${reps.length} parts…` : "Change part…", act: () => changePart(reps.map(q => q.id)) });
  const pns = doc.parts.filter(q => sel.has(q.id) && hasPN(q));
  if (pns.length) { const anyShown = pns.some(pnShown); items.push({ label: anyShown ? "Hide part number" : "Show part number", act: () => setPN(pns.map(q => q.id), !anyShown) }); }
  if (p) items.push({ sep: 1 });
  const offs = doc.parts.filter(q => sel.has(q.id) && canOff(q));
  if (offs.length) { const dis = offs.some(q => !q.off); items.push({ label: dis ? "Disable (leave out of the simulation)" : "Enable", sub: "E", act: () => toggleOff() }, { sep: 1 }); }
  items.push({ label: "Cut", sub: "Ctrl X", act: () => copySel(true) }, { label: "Copy", sub: "Ctrl C", act: () => copySel(false) }, { label: "Paste", sub: "Ctrl V", act: startPaste, dis: !clip }, { label: "Duplicate", sub: "Ctrl D", act: duplicate }, { sep: 1 },
    { label: "Rotate", sub: "Space", act: rotateSel }, { label: "Mirror", sub: "X", act: mirrorSel }, { sep: 1 }, { label: "Delete", sub: "Del", act: delSel });
  if (p && p.t === "vprobe" && p.v.ox !== undefined) items.splice(2, 0, { label: "Reset label position", act: () => { snap(); delete p.v.ox; delete p.v.oy; changed(); } });
  if (p && p.to) items.splice(2, 0, { label: "Reset text positions", act: () => { snap(); delete p.to; changed(); } });
  openMenu({ x: r.cx, y: r.cy }, items);
}
function moveSel(d, dx, dy) {
  const o = JSON.parse(d.orig), movedPins = new Map();
  doc.parts = o.parts.map(p => { if (!sel.has(p.id)) return p; if (!NOEL.has(p.t)) pinsW(p).forEach(q => movedPins.set(K(q.x, q.y), 1)); return { ...p, x: p.x + dx, y: p.y + dy }; });
  doc.wires = o.wires.map(w => {
    if (sel.has(w.id)) return { ...w, pts: w.pts.map(([x, y]) => [x + dx, y + dy]) };
    const pts = w.pts.map(p => [...p]), n = pts.length;
    [0, n - 1].forEach(end => {
      if (!movedPins.get(K(...w.pts[end]))) return;
      const nb = end === 0 ? 1 : n - 2, horiz = w.pts[end][1] === w.pts[nb][1];
      pts[end] = [w.pts[end][0] + dx, w.pts[end][1] + dy];
      if (n === 2) { const other = pts[nb]; const corner = horiz ? [other[0], pts[end][1]] : [pts[end][0], other[1]]; if (end === 0) pts.splice(1, 0, corner); else pts.splice(n - 1, 0, corner); }
      else if (horiz) pts[nb] = [pts[nb][0], pts[nb][1] + dy]; else pts[nb] = [pts[nb][0] + dx, pts[nb][1]];
    });
    return { ...w, pts: cleanPts(pts) };
  });
  netCache = null;
}
// rotate / mirror the selection in place; attached wires follow (same rules as dragging)
function transformSel(rot, mir) {
  const ps = doc.parts.filter(p => sel.has(p.id)); if (!ps.length) return;
  snap(); startDrag(0, 0); drag.rot = rot; drag.mir = mir; drag.dx = drag.dy = 0; applyDrag(drag); drag = null; changed();
}
function rotateSel() { transformSel(1, false); }
function mirrorSel() { transformSel(0, true); }
function delSel() {
  if (segSel && !sel.size) { const w = doc.wires.find(x => x.id === segSel.wid); if (!w) return; snap();
    const others = doc.wires.filter(x => x !== w), pinAt = new Set(); doc.parts.forEach(p => { if (p.t !== "note" && !p.off) pinsW(p).forEach(q => pinAt.add(K(q.x, q.y))); });
    const isC = (x, y) => pinAt.has(K(x, y)) || others.some(o => o.pts.some((q, i) => (q[0] === x && q[1] === y) || (i && onSeg(x, y, o.pts[i - 1], q))));
    // T-contacts in the middle of a segment are junctions too: put them in as corners first
    const cps = [...pinAt].map(k => k.split(",").map(Number)); others.forEach(o => o.pts.forEach(q => cps.push(q)));
    const ex = [w.pts[0]], rng = [];
    for (let i = 1; i < w.pts.length; i++) { const p0 = w.pts[i - 1], p1 = w.pts[i], s0 = ex.length - 1;
      cps.filter(([x, y]) => onSeg(x, y, p0, p1)).sort((u, v) => Math.abs(u[0] - p0[0]) + Math.abs(u[1] - p0[1]) - Math.abs(v[0] - p0[0]) - Math.abs(v[1] - p0[1])).forEach(q => { const l = ex[ex.length - 1]; if (l[0] !== q[0] || l[1] !== q[1]) ex.push(q); });
      ex.push(p1); rng.push([s0, ex.length - 1]); }
    const [r0, r1] = rng[segSel.k] || [segSel.k, segSel.k + 1], m = lastMouse || ex[r0];
    let kk = r0, bd = Infinity; for (let i = r0; i < r1; i++) { const d = segDist(m[0], m[1], ex[i], ex[i + 1]); if (d < bd) { bd = d; kk = i; } }   // the piece that was clicked
    const a = ex.slice(0, kk + 1), b = ex.slice(kk + 1);
    while (a.length >= 2 && !isC(...a[a.length - 1])) a.pop();   // back to the nearest junction or pin: what is left keeps a connection at both ends
    while (b.length >= 2 && !isC(...b[0])) b.shift();
    doc.wires = others; if (a.length >= 2) doc.wires.push({ id: nid(), pts: a }); if (b.length >= 2) doc.wires.push({ id: nid(), pts: b }); segSel = null; changed(); return; }
  if (!sel.size) return; snap(); doc.parts = doc.parts.filter(p => !sel.has(p.id)); doc.wires = doc.wires.filter(w => !sel.has(w.id)); sel.clear(); changed(); }
function selectAll() { doc.parts.forEach(p => sel.add(p.id)); doc.wires.forEach(w => sel.add(w.id)); render(); }

// ---------------- clipboard (cut / copy / paste)
let clip = null;
function copySel(cut, place = false) {
  const ps = doc.parts.filter(p => sel.has(p.id)), ws = doc.wires.filter(w => sel.has(w.id));
  if (!ps.length && !ws.length) { toast("Select something first."); return; }
  clip = JSON.parse(JSON.stringify({ parts: ps, wires: ws, lib: ULIB.filter(u => ps.some(p => p.lib === u.name || p.v.model === u.name)) }));
  try { navigator.clipboard.writeText(JSON.stringify({ tunasimlab: 1, ...clip })).catch(() => {}); } catch {}
  if (cut) delSel();
  const what = `${ps.length} part${ps.length === 1 ? "" : "s"}${ws.length ? ` and ${ws.length} wire${ws.length === 1 ? "" : "s"}` : ""}`;
  if (place) { startPaste(); toast(`${cut ? "Cut" : "Copied"} ${what} — click to place, Esc to keep it on the clipboard.`); }
  else toast(`${cut ? "Cut" : "Copied"} ${what}. Paste with Ctrl+V.`);
}
function startPaste() {
  if (!clip) { toast("Nothing to paste. Copy something first (Ctrl+C)."); return; }
  const xs = [], ys = []; clip.parts.forEach(p => { xs.push(p.x); ys.push(p.y); }); clip.wires.forEach(w => w.pts.forEach(([x, y]) => { xs.push(x); ys.push(y); }));
  pasteG = { parts: clip.parts, wires: clip.wires, ax: sn((Math.min(...xs) + Math.max(...xs)) / 2), ay: sn((Math.min(...ys) + Math.max(...ys)) / 2) };
  const keep = pasteG; setTool("paste"); pasteG = keep; render();
}
function dropPaste(gx, gy) {
  const g = pasteG; if (!g) return; const dx = gx - g.ax, dy = gy - g.ay;
  (clip.lib || []).forEach(u => { if (!libGet(u.name) && !devGet(u.name)) ULIB.push(u); }); saveULib();
  snap(); const ns = new Set(), added = [];
  g.parts.forEach(p => { const c = JSON.parse(JSON.stringify(p)); c.id = nid(); c.x += dx; c.y += dy; if (PDEF[c.t].pre) c.ref = nextRef(refPre(c), added); added.push(c); doc.parts.push(c); ns.add(c.id); });
  g.wires.forEach(w => { const c = { id: nid(), pts: w.pts.map(([x, y]) => [x + dx, y + dy]) }; doc.wires.push(c); ns.add(c.id); });
  sel = ns; pasteG = null; setTool("select"); changed();
}
function duplicate() { const saveClip = clip; copySel(false, false); if (!clip) return; startPaste(); dropPaste(pasteG.ax + 40, pasteG.ay + 40); clip = saveClip || clip; }
document.addEventListener("paste", e => {
  if (typing() || !isShown("sch") || modal.classList.contains("on")) return;
  const t = e.clipboardData && e.clipboardData.getData("text"); if (!t) return;
  try { const o = JSON.parse(t); if (o && (o.tunasimlab || o.spicelab) && o.parts) { clip = { parts: o.parts, wires: o.wires || [], lib: o.lib || [] }; e.preventDefault(); startPaste(); } } catch {}
});
$("#zin").onclick = () => { const r = svg.getBoundingClientRect(); zoomAt(1.25, r.width / 2, r.height / 2); render(); };
$("#zout").onclick = () => { const r = svg.getBoundingClientRect(); zoomAt(0.8, r.width / 2, r.height / 2); render(); };
$("#zfit").onclick = () => { fit(); render(); };

// ================================================================ menus & dialogs
const menuEl = $("#menu"); let menuOwner = null;
function openMenu(at, items) {
  if (menuOwner && at === menuOwner && menuEl.classList.contains("on")) { closeMenu(); return; }
  menuEl.innerHTML = items.map((it, i) => it.sep ? `<div class="msep"></div>` : it.head ? `<div class="mh">${esc(it.head)}</div>` : `<button class="mi${it.on ? " on" : ""}" data-i="${i}" role="menuitem"${it.dis ? " disabled" : ""}><span class="ic">${it.icon || ""}</span>${esc(it.label)}${it.sub ? `<small>${esc(it.sub)}</small>` : ""}</button>`).join("");
  menuEl._items = items; menuEl.classList.add("on");
  let x, y;
  if (at instanceof Element) { const r = at.getBoundingClientRect(); x = r.left; y = r.bottom + 4; menuOwner = at; } else { x = at.x; y = at.y; menuOwner = null; }
  menuEl.style.left = Math.max(6, Math.min(x, innerWidth - menuEl.offsetWidth - 6)) + "px"; menuEl.style.top = Math.max(6, Math.min(y, innerHeight - menuEl.offsetHeight - 6)) + "px";
  const f = menuEl.querySelector(".mi:not(:disabled)"); f && f.focus({ preventScroll: true });
}
function closeMenu() { menuEl.classList.remove("on"); menuOwner = null; }
menuEl.addEventListener("click", e => { const b = e.target.closest(".mi"); if (!b || b.disabled) return; const it = menuEl._items[+b.dataset.i]; closeMenu(); it.act && it.act(); });
menuEl.addEventListener("keydown", e => { const bs = $$(".mi:not(:disabled)", menuEl), i = bs.indexOf(document.activeElement); if (e.key === "ArrowDown") { e.preventDefault(); bs[(i + 1) % bs.length].focus(); } if (e.key === "ArrowUp") { e.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); } if (e.key === "Escape") closeMenu(); });
document.addEventListener("pointerdown", e => { if (!e.target.closest("#menu") && !(menuOwner && menuOwner.contains(e.target))) closeMenu(); }, true);

const modal = $("#modal"), dlg = $("#dlg");
function openDlg({ title, body, buttons = [], wide }) {
  closeMenu(); $("#toast").className = "";
  dlg.className = "dlg" + (wide ? " wide" : "");
  dlg.innerHTML = `<header><h2>${esc(title)}</h2><button class="x" data-dclose aria-label="Close">×</button></header><div class="bd">${body}</div>${buttons.length ? `<footer>${buttons.map((b, i) => `<button class="btn ${b.cls || ""}" data-b="${i}">${esc(b.label)}</button>`).join("")}</footer>` : ""}`;
  dlg._buttons = buttons; modal.classList.add("on");
  setTimeout(() => { const f = dlg.querySelector(".bd input:not([type=checkbox]):not([type=file]), .bd select, .bd textarea"); f && f.focus(); }, 30);
  return dlg;
}
function closeDlg() { modal.classList.remove("on"); dlg.innerHTML = ""; }
dlg.addEventListener("click", e => { if (e.target.closest("[data-dclose]")) return closeDlg(); const b = e.target.closest("[data-b]"); if (b) { const r = dlg._buttons[+b.dataset.b].act?.(); if (r !== false) closeDlg(); } });
dlg.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type !== "checkbox" && e.target.id !== "pbQ") { e.preventDefault(); const p = [...dlg.querySelectorAll("footer .btn.pri")].pop(); p && p.click(); } });
modal.addEventListener("pointerdown", e => { if (e.target === modal) closeDlg(); });
const row = (label, key, val, ph = "", extra = "") => `<div class="row"><label for="f_${key}">${esc(label)}</label><input id="f_${key}" data-k="${key}" value="${esc(val ?? "")}" placeholder="${esc(ph)}" spellcheck="false" autocomplete="off" ${extra}></div>`;
const srow = (label, key, val, opts) => `<div class="row"><label for="f_${key}">${esc(label)}</label><select id="f_${key}" data-k="${key}">${opts.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(val) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`;
const readK = (root = dlg) => { const o = {}; $$("[data-k]", root).forEach(el => o[el.dataset.k] = el.type === "checkbox" ? el.checked : el.value); return o; };
let toastT = 0;
function toast(msg, bad = false) { const t = $("#toast"); t.textContent = msg; t.className = "on" + (bad === "warn" ? " warn" : bad ? " bad" : ""); clearTimeout(toastT); toastT = setTimeout(() => t.className = "", bad === "warn" ? 9000 : 4200); }
async function copyText(s, ok = "Copied.") { try { await navigator.clipboard.writeText(s); toast(ok); } catch { toast("Clipboard blocked — select the text and copy it.", true); } }

// ================================================================ properties dialog
const engIn = f => { const t = [[1e9, "G"], [1e6, "M"], [1e3, "k"]].find(u => f >= u[0]); return t ? `${+(f / t[0]).toPrecision(9)}${t[1]}` : String(+f.toPrecision(9)); };
// table of tones in the source's properties
function mtHTML(v) {
  const u = mtDbm(v) ? "dBm" : "V", inp = (k, i, val, lab, ph = "", dis) => `<input data-k="v.t${i}_${k}" value="${esc(val ?? "")}" placeholder="${esc(ph)}" aria-label="Tone ${i} ${lab}" spellcheck="false" autocomplete="off"${dis ? " disabled" : ""}>`;
  const rows = mtRows(v).map(r => { const md = r.t === "am" || r.t === "fm", sq = r.t === "square" || r.t === "saw", i = r.i, un = { am: "%", fm: "Hz", square: "%", saw: "s" }[r.t] || "";
    return `<div class="mtr${r.on ? "" : " off"}"><label class="mtc" title="Tone on / off"><input type="checkbox" data-mton="${i}" aria-label="Tone ${i} on"${r.on ? " checked" : ""}><input type="hidden" data-k="v.t${i}_on" value="${r.on ? "1" : "0"}"></label>
      <select data-k="v.t${i}_t" data-mtt="${i}" aria-label="Tone ${i} type">${MT_TYPES.map(([a, b]) => `<option value="${a}"${a === r.t ? " selected" : ""}>${b}</option>`).join("")}</select>
      ${inp("f", i, r.f, "frequency", "2.4G")}${inp("a", i, r.a, "level", mtDbm(v) ? "-10" : "100m")}${inp("p", i, r.p, "phase", "0")}
      ${md ? inp("m", i, r.m, "modulation frequency", "mod. freq.") : `<span class="mtx">–</span><input type="hidden" data-k="v.t${i}_m" value="${esc(r.m ?? "")}">`}
      ${md || sq ? `<span class="mtu">${inp("d", i, r.d, { am: "depth %", fm: "peak deviation in Hz", square: "duty %", saw: "flyback time in seconds" }[r.t], { am: "depth", fm: "deviation", square: "duty 50", saw: "flyback" }[r.t])}<i>${un}</i></span>` : `<span class="mtx">–</span><input type="hidden" data-k="v.t${i}_d" value="${esc(r.d ?? "")}">`}
      <button type="button" class="mtd" data-mtdel="${i}" title="Remove this tone" aria-label="Remove tone ${i}">×</button></div>`; }).join("");
  return `<input type="hidden" data-k="v.tn" value="${mtN(v)}"><div class="mt"><div class="mtr mth"><span>On</span><span>Type</span><span>Frequency (Hz)</span><span><select data-k="v.tunit" id="mtU" aria-label="Level unit"><option value="V"${u === "V" ? " selected" : ""}>Level (V peak)</option><option value="dBm"${u === "dBm" ? " selected" : ""}>Level (dBm)</option></select></span><span>Phase (°)</span><span>Mod. freq. (Hz)</span><span>Depth · dev. · duty · flyback</span><span></span></div>${rows}</div>
    <div class="mtb"><button type="button" class="btn" data-mtadd>+ Add tone</button><span class="note" id="mtMsg"></span></div>
    <details class="more" id="mtMix"><summary>Fill in as a mixer output…</summary><div class="cols2" style="margin-top:8px">${row("Input frequency (RF or IF)", "mx.fr", v.mx_fr ?? "2.4G")}${row("LO frequency", "mx.fl", v.mx_fl ?? "2.3G")}${row("Input power (dBm)", "mx.pr", v.mx_pr ?? "-10")}${row("LO power (dBm)", "mx.pl", v.mx_pl ?? "7")}${row("Conversion loss (dB)", "mx.cl", v.mx_cl ?? "7")}${row("LO → output isolation (dB)", "mx.il", v.mx_il ?? "30")}${row("Input → output isolation (dB)", "mx.ir", v.mx_ir ?? "25")}<div class="row"><label></label><button type="button" class="btn" data-mtmix>Fill the table</button></div></div><div class="note">Writes four tones: the difference and the sum at input power − conversion loss, plus the LO and input leakage. Take the numbers from your mixer's datasheet; negative loss = conversion gain. It replaces the rows above.</div></details>
    <div class="cols2">${row("DC offset", "v.off", v.off ?? "0")}${row("AC analysis amplitude", "v.acm", v.acm ?? "1", "1 = read gain in dB")}</div>
    <div class="note">V = open-circuit (EMF) peak. dBm = power each tone delivers into a matched load, Vpk² / (8·Rs); for square, triangle and sawtooth it is the power of the fundamental. Sawtooth flyback: time of the fall back to the start (e.g. 5u); empty = 0.1 % of the period. Look at the result with <b>Simulate → Spectrum (FFT)</b>.</div>`;
}
function bindMt(tmp) {
  const bd = $(".bd", dlg), redraw = () => drawSigFields(tmp);
  bd.addEventListener("click", e => {
    const add = e.target.closest("[data-mtadd]"), del = e.target.closest("[data-mtdel]"), mix = e.target.closest("[data-mtmix]"); if (!add && !del && !mix) return;
    readInto(tmp); const rows = mtRows(tmp);
    if (add) { if (rows.length >= MT_MAX) { toast(`At most ${MT_MAX} tones.`, true); return; } const l = rows[rows.length - 1]; let f = l && E(l.f) > 0 ? E(l.f) : 1e8; const step = rows.length > 1 ? E(l.f) - E(rows[rows.length - 2].f) : f * .1; f = step > 0 ? f + step : f * 1.1; rows.push({ t: "sine", f: engIn(f), a: l ? l.a : mtDbm(tmp) ? "-10" : "100m", p: "0" }); mtSet(tmp, rows); redraw(); dlg.querySelector(`[data-k="v.t${rows.length}_f"]`)?.select(); return; }
    if (del) { rows.splice(+del.dataset.mtdel - 1, 1); mtSet(tmp, rows); redraw(); return; }
    const k = readK(), g = n => parseFloat(String(k["mx." + n]).replace(/−/g, "-")), fr = E(k["mx.fr"]), fl = E(k["mx.fl"]), bad = ["pr", "pl", "cl", "il", "ir"].some(n => !isFinite(g(n)));
    if (!(fr > 0 && fl > 0) || fr === fl || bad) { toast(fr === fl ? "Input and LO frequency are the same." : "Check the mixer values.", true); return; }
    ["fr", "fl", "pr", "pl", "cl", "il", "ir"].forEach(n => tmp["mx_" + n] = String(k["mx." + n]).trim());
    if (!(E(tmp.rs) > 0)) tmp.rs = "50"; tmp.tunit = "dBm"; const d = x => String(+x.toFixed(2));
    mtSet(tmp, [{ f: Math.abs(fr - fl), a: g("pr") - g("cl") }, { f: Math.min(fr, fl), a: fr < fl ? g("pr") - g("ir") : g("pl") - g("il") }, { f: Math.max(fr, fl), a: fr < fl ? g("pl") - g("il") : g("pr") - g("ir") }, { f: fr + fl, a: g("pr") - g("cl") }].map(r => ({ t: "sine", f: engIn(+r.f.toPrecision(12)), a: d(r.a), p: "0" })));
    const rs = dlg.querySelector("[data-k='v.rs']"); if (rs) rs.value = tmp.rs; redraw();
  });
  bd.addEventListener("change", e => {
    if (e.target.dataset.mton) { e.target.parentElement.querySelector("[type=hidden]").value = e.target.checked ? "1" : "0"; readInto(tmp); redraw(); return; }
    if (e.target.dataset.mtt) { readInto(tmp); const i = e.target.dataset.mtt, t = e.target.value; tmp[`t${i}_d`] = t === "square" ? "50" : t === "am" ? "50" : t === "fm" ? engIn((E(tmp[`t${i}_f`]) || 1e8) / 100) : ""; tmp[`t${i}_m`] = t === "am" || t === "fm" ? (E(tmp[`t${i}_m`]) > 0 ? tmp[`t${i}_m`] : engIn((E(tmp[`t${i}_f`]) || 1e8) / 50)) : ""; redraw(); return; }
    if (e.target.id === "mtU") {   // keep the physical levels when the unit changes
      const to = e.target.value; e.target.value = to === "dBm" ? "V" : "dBm"; readInto(tmp); const rows = mtRows(tmp);
      if (!(E(tmp.rs) > 0)) { tmp.rs = "50"; const rs = dlg.querySelector("[data-k='v.rs']"); if (rs) rs.value = "50"; toast("Rs set to 50 Ω — levels in dBm need a source resistance."); }
      rows.forEach(r => { const a = mtAmp(tmp, r); if (!(a > 0)) return; const w = a * mtCoef(r); r.a = to === "dBm" ? String(+(10 * Math.log10(w * w / (8 * E(tmp.rs)) / 1e-3)).toFixed(2)) : fmtIn(a); });
      tmp.tunit = to; mtSet(tmp, rows); redraw(); }
  });
}
const fmtIn = v => { const t = [[1, ""], [1e-3, "m"], [1e-6, "u"], [1e-9, "n"]].find(u => v >= u[0]) || [1e-9, "n"]; return `${+(v / t[0]).toPrecision(5)}${t[1]}`; };
// preview of a multi-tone source: its lines, and two beats of the waveform
function mtPreview(v) {
  const bad = mtBad(v), rows = mtRows(v).filter(r => r.on); if (bad) return `<div class="note err">${esc(bad[0].toUpperCase() + bad.slice(1))}.</div>`; if (!rows.length) return `<div class="note">Every tone is switched off.</div>`;
  const db = mtDbm(v), W = 700, H = 118, ln = [];
  rows.forEach(r => { const f = E(r.f), a = mtAmp(v, r) * mtCoef(r); ln.push([f, a, 1]); if (r.t === "am") { const m = E(r.d) / 200; if (m > 0) ln.push([f - E(r.m), a * m], [f + E(r.m), a * m]); } });
  const L = ln.map(([f, a, m]) => [f, 20 * Math.log10(Math.max(a, 1e-15)), a, m]), hi = Math.max(...L.map(x => x[1])), lo = Math.min(Math.max(hi - 90, Math.min(...L.map(x => x[1]))), hi) - 12, fx1 = Math.max(...L.map(x => x[0])) * 1.12, X = f => 8 + f / fx1 * (W - 16), Y = d => H - 18 - (Math.max(d, lo) - lo) / (hi - lo) * (H - 52), used = [];
  const st = L.sort((a, b) => b[1] - a[1]).map(([f, d, a, m]) => { const x = X(f), y = Y(d), t1 = fmtEng(f, "Hz", 5), t2 = db ? `${(10 * Math.log10(a * a / (8 * E(v.rs)) / 1e-3)).toFixed(1)} dBm` : fmtEng(a, "V", 3), w = Math.max(t1.length, t2.length) * 6.2, tx = Math.max(w / 2 + 2, Math.min(W - w / 2 - 2, x)), b = [tx - w / 2, y - 30, tx + w / 2, y - 2], hit = q => used.some(z => q[0] < z[2] && q[2] > z[0] && q[1] < z[3] && q[3] > z[1]), ok = m && !hit(b), w2 = (t1.length + t2.length + 2) * 6.2, b2 = [x + 7, y - 6, x + 7 + w2, y + 8], side = m && !ok && b2[2] < W && !hit(b2) && !L.some(q => X(q[0]) > b2[0] && X(q[0]) < b2[2] && Y(q[1]) < b2[3]); if (ok) used.push(b); else if (side) used.push(b2);
    return `<path d="M${x.toFixed(1)} ${H - 18}V${y.toFixed(1)}" stroke="var(--acc)" stroke-width="2.4"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="var(--acc)"/>${ok ? `<text x="${tx.toFixed(1)}" y="${(y - 18).toFixed(1)}">${esc(t1)}</text><text x="${tx.toFixed(1)}" y="${(y - 6).toFixed(1)}" class="b">${esc(t2)}</text>` : side ? `<text x="${(x + 7).toFixed(1)}" y="${(y + 4).toFixed(1)}" style="text-anchor:start">${esc(t1)} <tspan class="b" font-weight="600" fill="var(--acc)">${esc(t2)}</tspan></text>` : ""}`; }).join("");
  const T = mtSpan(v), n = 1400, ys = Array.from({ length: n + 1 }, (_, i) => SIG.multi.ev(v, T * i / n)), mx = Math.max(...ys), mn = Math.min(...ys), h2 = 74, r = (mx - mn) * .55 || 1, mid = (mx + mn) / 2;
  return `<svg class="mtp" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spectrum of the source"><path d="M8 ${H - 18}H${W - 8}" stroke="var(--line2)"/><text x="8" y="${H - 5}" text-anchor="start" class="m">0 Hz</text><text x="${W - 8}" y="${H - 5}" style="text-anchor:end" class="m">${esc(fmtEng(fx1, "Hz", 3))}</text>${st}</svg>
    <svg class="mtp" viewBox="0 0 ${W} ${h2}" role="img" aria-label="Waveform of the source" style="margin-top:6px"><path d="${ys.map((y, i) => `${i ? "L" : "M"}${(i / n * W).toFixed(1)} ${(h2 / 2 - (y - mid) / r * h2 / 2).toFixed(1)}`).join("")}" fill="none" stroke="var(--acc)" stroke-width="1.2" stroke-linejoin="round"/></svg>
    <div class="note">Open-circuit waveform, ${fmtEng(T, "s", 3)} shown · peak ${fmtEng(Math.max(Math.abs(mx), Math.abs(mn)), "V", 3)}</div>`;
}
function wavePreview(v) {
  if (v.sig === "multi") return mtPreview(eqV(v));
  const s = SIG[v.sig]; if (!s || !s.ev) return `<div class="note">This source only produces a value in DC and AC (small-signal) analyses.</div>`;
  let per; try { per = s.per(v); } catch { per = 1; }
  if (!(per > 0) || !isFinite(per)) return "";
  const T = per * 2, n = 240, ys = []; for (let i = 0; i <= n; i++) { let y; try { y = s.ev(v, T * i / n); } catch { y = NaN; } ys.push(isFinite(y) ? y : 0); }
  let lo = Math.min(...ys), hi = Math.max(...ys); if (hi - lo < 1e-15) { hi += 1; lo -= 1; } const pad = (hi - lo) * .12; lo -= pad; hi += pad;
  const W = 560, H = 90, d = ys.map((y, i) => `${i ? "L" : "M"}${(i / n * W).toFixed(1)} ${(H - (y - lo) / (hi - lo) * H).toFixed(1)}`).join("");
  const z = 0 >= lo && 0 <= hi ? H - (0 - lo) / (hi - lo) * H : null;
  return `<svg class="wave" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${z !== null ? `<line x1="0" x2="${W}" y1="${z}" y2="${z}" stroke="var(--line2)" stroke-dasharray="4 3"/>` : ""}<path d="${d}" fill="none" stroke="var(--acc)" stroke-width="1.8" vector-effect="non-scaling-stroke"/></svg><div class="note">Preview: ${fmtEng(T, "s", 3)} span · max ${fmtEng(Math.max(...ys), "", 3)} · min ${fmtEng(Math.min(...ys), "", 3)}</div>`;
}
function propsDialog(p) {
  if (!p) return;
  const def = PDEF[p.t], tmp = JSON.parse(JSON.stringify(p.v));
  let body = "";
  const title = p.t === "lib" ? `${p.lib} — ${p.ref}` : `${def.name}${p.ref ? " — " + p.ref : ""}`;
  const nameRow = def.pre ? row(isProbe(p) ? "Probe name" : "Name", "ref", p.ref) : "";
  const tolRow = t => row("Tolerance (%)", "v.tol", p.v.tol ?? "", `${TOLDEF[t]} (Monte Carlo)`);
  if (p.t === "R") body = nameRow + row("Resistance (Ω)", "v.value", p.v.value, "4k7, 1M, 100m") + tolRow("R");
  if (p.t === "C") body = nameRow + row("Capacitance (F)", "v.value", p.v.value, "100n, 10p") + tolRow("C");
  if (p.t === "L") body = nameRow + row("Inductance (H)", "v.value", p.v.value, "1u, 47n") + tolRow("L");
  if (p.t === "VDC") body = nameRow + row("Voltage (V)", "v.dc", p.v.dc) + row("Internal resistance Rs (Ω)", "v.rs", p.v.rs ?? "0", "0 = ideal source");
  if (p.t === "port") body = `<div class="cols2">${row("Port number", "v.num", p.v.num)}${row("Impedance Z (Ω)", "v.z", p.v.z)}</div><div class="note">In AC analysis the port selected as excitation becomes a source of 2 V EMF behind Z (1 V incident), every other port is a Z termination; in DC, transient and noise every port is just a Z resistor to ground. S-parameters are chosen in the AC graph's settings.</div>`;
  if (p.t === "I") body = nameRow + row("DC current (A)", "v.dc", p.v.dc) + row("AC magnitude (A)", "v.acm", p.v.acm, "0 = none");
  if (p.t === "label" && !isPwr(p)) body = row("Net name", "v.name", p.v.name) + `<div class="note">Labels with the same name are connected. “0” or “GND” means ground.</div>`;
  if (isPwr(p)) body = `<div class="cols2">${row("DC voltage (V)", "v.dc", p.v.dc, "3.3 · or an equation variable")}${row("Net name", "v.name", p.v.name, "VCC")}</div><div class="note">Feeds its net from an ideal DC source to ground — no separate supply source needed. Power ports and net labels with the same name are the same net. In AC and noise analyses the supply is an AC ground.</div>`;
  if (p.t === "opamp") body = nameRow + row("DC gain (V/V)", "v.a0", p.v.a0, "100k") + row("Gain-bandwidth", "v.gbw", p.v.gbw, "100M") + `<div class="note">Single-pole ideal model; no output or supply limits.</div>`;
  if (p.t === "vprobe") body = nameRow + `<div class="note">Measures the voltage of its net to ground. Pick which probes to plot when you add an analysis. Drag the label box to move it; Space resets its direction.</div>`;
  if (p.t === "iprobe") body = nameRow + `<div class="note">A 0 V measurement source in series; measures the current flowing from + to −.</div>`;
  if (p.t === "dprobe") body = nameRow + `<div class="note">Measures v(+) − v(−) between the two nets its pins are wired to. It draws no current. Pick it like any probe when you add an analysis; it can also be the gain reference in AC and the output in noise and large-signal analyses.</div>`;
  if (p.t === "gnd") body = `<div class="note">Ground node (0).</div>`;
  if (["D", "Q", "M", "J"].includes(p.t)) {
    const kinds = { D: ["d"], Q: ["npn", "pnp"], M: ["nmos", "pmos"], J: ["njf", "pjf"] }[p.t], opts = [];
    userDevs().forEach(d => { if (kinds.includes(d.d)) opts.push(d.n); }); for (const d of DEV.values()) if (kinds.includes(d.d)) opts.push(d.n);
    body = nameRow + row("Model", "v.model", p.v.model, "", 'list="devlist"') + `<datalist id="devlist">${opts.map(o => `<option value="${esc(o)}">`).join("")}</datalist><div id="devinfo"></div><div class="note">Type to pick from ${opts.length.toLocaleString("en-US")} models, or browse them in the Parts library.</div>`;
  }
  if (p.t === "VAC") body = nameRow + `<fieldset class="fs"><legend>Signal</legend>${srow("Signal type", "v.sig", tmp.sig, Object.entries(SIG).map(([k, s]) => [k, s.name]))}<div id="sigf"></div><div id="sigprev"></div><div class="note" id="sigNote">One amplitude for every analysis: transient uses the waveform, AC (small signal) drives with the same amplitude${""} — use a reference probe on the graph to read gain.</div></fieldset>` +
    `<fieldset class="fs"><legend>Source impedance</legend>${row("Internal resistance Rs (Ω)", "v.rs", tmp.rs ?? "0", "0 = ideal; 50 for an RF generator")}<div class="note">Rs sits in series with the source in every analysis. For a 50 Ω port with S-parameters use the Port symbol.</div></fieldset>`;
  if (p.t === "lib") {
    const e = libGet(p.lib);
    body = nameRow + (e && libVal(e) ? `<div class="row"><label>Value</label><input value="${esc(libVal(e))}" readonly disabled title="Set by the part number — pick another part to change it"></div><label class="chk" style="display:flex;gap:6px;align-items:center;margin:2px 0 8px"><input type="checkbox" id="pnShow"${pnShown(p) ? " checked" : ""}> Show the part number on the schematic</label>` : "") + (e ? `<div class="note">${esc((e.maker ? e.maker + " · " : "") + (e.desc || ""))}</div><div class="note">Pins: ${libPins(e).map(q => `<b>${esc(q.name)}</b>`).join(" · ")}</div>${e.notes ? `<div class="note">${esc(e.notes)}</div>` : ""}<details class="more"><summary>Model text (${esc(e.source || "user")})</summary><pre style="max-height:260px;overflow:auto;font-size:11px;margin-top:8px">${esc(modelText(e) || "(model text is loading…)")}</pre></details>` : `<div class="note err">Model not found in the library.</div>`);
  }
  openDlg({ title, body, buttons: [{ label: "Delete", cls: "dng", act: () => { sel = new Set([p.id]); delSel(); } }, ...(canChange(p) ? [{ label: "Change part…", act: () => { setTimeout(() => changePart([p.id])); } }] : []), { label: "Cancel" }, { label: "OK", cls: "pri", act: () => applyProps(p, tmp) }] });
  if (p.t === "VAC") { let sig0 = tmp.sig; bindMt(tmp); drawSigFields(tmp); dlg.querySelector("[data-k='v.sig']").addEventListener("change", e => { const was = sig0; sig0 = e.target.value; readInto(tmp); tmp.sig = e.target.value;
    if (tmp.sig === "multi" && !mtN(tmp)) { const f = was === "sine" && E(tmp.freq) > 0 ? E(tmp.freq) : 1e8, a = was === "sine" && E(tmp.amp) > 0 ? tmp.amp : "100m"; tmp.tunit = "V"; tmp.acm = "1"; mtSet(tmp, [{ t: "sine", f: engIn(f), a, p: "0" }, { t: "sine", f: engIn(f * 1.1), a, p: "0" }]); }
    drawSigFields(tmp); }); $(".bd", dlg).addEventListener("input", () => { readInto(tmp); $("#sigprev", dlg).innerHTML = wavePreview(tmp); }); }
  if (["D", "Q", "M", "J"].includes(p.t)) { const inp = dlg.querySelector("[data-k='v.model']"), upd = () => { const e = devGet(inp.value); $("#devinfo", dlg).innerHTML = e ? `<div class="note"><b>${esc(e.s || DEVNAME[e.d])}</b>${e.f ? " · " + esc(e.f) : ""}</div><details class="more"><summary>Model line</summary><pre style="font-size:11px;margin-top:6px">${esc(e.m)}</pre></details>` : `<div class="note err">“${esc(inp.value)}” not found.</div>`; }; upd(); inp.addEventListener("input", upd); }
}
function readInto(tmp) { $$("[data-k^='v.']", dlg).forEach(el => { tmp[el.dataset.k.slice(2)] = el.value; }); }
function drawSigFields(tmp) {
  const s = SIG[tmp.sig] || SIG.none; dlg.classList.toggle("mt", tmp.sig === "multi"); { const nt = $("#sigNote", dlg); if (nt) nt.hidden = tmp.sig === "multi"; }
  if (tmp.sig === "multi") { $("#sigf", dlg).innerHTML = mtHTML(tmp); $("#sigprev", dlg).innerHTML = wavePreview(tmp); return; }
  $("#sigf", dlg).innerHTML = `<div class="cols2">${s.f.map(([k, l, d, opts]) => opts ? srow(l, "v." + k, tmp[k] ?? d, opts.map(o => [o, o])) : row(l, "v." + k, tmp[k] ?? d)).join("")}</div>`;
  $("#sigprev", dlg).innerHTML = wavePreview(tmp);
}
function applyProps(p, tmp) {
  const pnc = $("#pnShow", dlg), pnWant = pnc ? pnc.checked : null;
  const k = readK();
  if (k.ref !== undefined) {
    const r = k.ref.trim().replace(/\s+/g, "_");
    if (!r) { toast("The name can't be empty.", true); return false; }
    if (doc.parts.some(q => q !== p && q.ref && q.ref.toLowerCase() === r.toLowerCase())) { toast(`“${r}” is already used.`, true); return false; }
  }
  if (p.t === "port") { const n = parseInt(k["v.num"]) || 1; if (doc.parts.some(q => q !== p && q.t === "port" && parseInt(q.v.num) === n)) { toast(`Port ${n} already exists.`, true); return false; } p.ref = "PORT" + n; k["v.num"] = String(n); }
  if (p.t === "VAC" && k["v.sig"] === "multi") { readInto(tmp); const bad = mtBad(eqV(tmp)); if (bad) { toast(bad[0].toUpperCase() + bad.slice(1) + ".", true); return false; } }
  snap();
  if (pnWant !== null && pnWant !== pnShown(p)) { if (pnWant) { if (doc.hidePN) p.hidepn = false; else delete p.hidepn; } else p.hidepn = true; }
  if (k.ref !== undefined) { const old = p.ref; p.ref = k.ref.trim().replace(/\s+/g, "_"); doc.graphs.forEach(g => { if (g.set && g.set.src === old) g.set.src = p.ref; }); }
  Object.entries(k).forEach(([key, v]) => {
    if (!key.startsWith("v.")) return; const kk = key.slice(2);
    if (kk === "model") { const e = devGet(v.trim()); v = e ? e.n : v.trim(); }
    else if (!["sig", "rep", "pts", "name", "text"].includes(kk)) v = String(v).trim().replace(/µ|μ/g, "u");
    tmp[kk] = v;
  });
  if (isPwr(p)) { if (!String(tmp.dc || "").trim()) { toast("Enter the DC voltage.", true); return false; } if (!String(tmp.name || "").trim() || p.v.name === pwrAuto(p.v.dc) && tmp.name === p.v.name) tmp.name = pwrAuto(tmp.dc); if (isFinite(E(tmp.dc))) lastPwr = tmp.dc; }
  p.v = tmp; changed(); doc.graphs.forEach(g => isShown(g.id) && drawGraph(g.id));
}

// ================================================================ notes
function noteDialog(n, g) {
  if (!n) return; if (!g && isEqn(n)) return eqnDialog(n); const v = g ? n : n.v;
  const sizes = ["9", "10", "11", "12", "13", "14", "16", "18", "20", "24", "28", "36"].map(x => [x, x + " px"]);
  openDlg({ title: g ? `Note on “${g.name}”` : "Note", body: `<textarea class="code" id="ntT" style="min-height:120px;font-family:var(--sans);font-size:14px">${esc(v.text ?? "")}</textarea>
    <div class="cols2">${srow("Font size", "size", String(v.size || (g ? 13 : 12)), sizes)}<div class="row"><label for="ntC">Text colour</label><input id="ntC" type="color" value="${v.color || "#1b1f24"}" style="height:34px;padding:2px"></div></div>
    <div class="cols2"><label class="chk"><input type="checkbox" id="ntB"${v.bold ? " checked" : ""}>Bold</label><label class="chk"><input type="checkbox" id="ntI"${v.italic ? " checked" : ""}>Italic</label><label class="chk"><input type="checkbox" id="ntF"${v.frame ? " checked" : ""}>Frame</label><label class="chk"><input type="checkbox" id="ntBg"${v.fill ? " checked" : ""}>Background <input id="ntBC" type="color" value="${v.fill || "#fff8d6"}" style="height:24px;width:40px;padding:0;margin-left:6px"></label></div>`,
    buttons: [{ label: "Delete", cls: "dng", act: () => { if (g) { g.notes = (g.notes || []).filter(x => x !== n); persist(); drawGraph(g.id); } else { sel = new Set([n.id]); segSel = null; delSel(); } } }, { label: "Cancel" },
      { label: "OK", cls: "pri", act: () => { const k = readK(), nv = { text: $("#ntT", dlg).value, size: k.size, color: $("#ntC", dlg).value === "#1b1f24" && !v.color ? "" : $("#ntC", dlg).value, bold: $("#ntB", dlg).checked ? "1" : "", italic: $("#ntI", dlg).checked ? "1" : "", frame: $("#ntF", dlg).checked ? "1" : "", fill: $("#ntBg", dlg).checked ? $("#ntBC", dlg).value : "" };
        if (g) { Object.assign(n, nv); persist(); drawGraph(g.id); } else { snap(); n.v = { ...n.v, ...nv }; changed(); } } }] });
  setTimeout(() => $("#ntT", dlg)?.focus(), 40);
}
function addNote() {
  const id = focusedId(), g = gById(id);
  if (g && g.ana !== "op") { const n = { id: nid(), text: "Note", size: "13", color: "", fx: .35, fy: .3 }; (g.notes ||= []).push(n); persist(); drawGraph(g.id); noteDialog(n, g); return; }
  setTool("place:note"); toast("Click on the schematic to place the note.");
}

// ================================================================ simulation menu & dialog
function simMenu(anchor) {
  const fg = gById(focusedId());
  openMenu(anchor, [
    { head: "Add a new analysis" },
    ...["op", "dc", "tran", "ac", "noise", "ls", "spec"].map(a => ({ label: ANA[a] + "…", icon: ICON[a], act: () => simDialog(newGraph(a), true) })),
    { sep: 1 },
    { label: "Run all graphs", sub: "F5", act: () => runGraphs(doc.graphs) },
    ...(fg ? [{ label: `Run “${fg.name}”`, act: () => runGraphs([fg]) }, { label: `Settings of “${fg.name}”…`, act: () => simDialog(fg, false) }] : []),
    { sep: 1 }, { label: "Show netlist", act: showNetlist }, { label: "Simulation log", act: showLog },
    { sep: 1 }, { label: "Verification tests (accuracy self-check)…", act: verifyDialog }
  ]);
}
function probeList(g) {
  const ps = doc.parts.filter(isProbe), nt = nets();
  if (!ps.length) return `<div class="note">There are no probes on the schematic. Use the <b style="color:var(--prb)">voltage probe</b> or <b style="color:var(--prb)">current probe</b> or <b style="color:var(--prb)">differential probe</b> on the toolbar to mark the points you want to measure.</div><button class="btn" data-act="placeprobe">Place a probe</button>`;
  return ps.map(p => `<label class="chk"><input type="checkbox" data-probe="${p.id}"${g.probes.includes(p.id) ? " checked" : ""}><span class="tag">${esc(p.ref)}</span>${p.t === "vprobe" ? "voltage" : p.t === "dprobe" ? "differential" : "current"}<small>${p.t === "vprobe" ? "v(" + esc(nt.nameOf(nt.rootOfPin(p.id, 0))) + ")" : p.t === "dprobe" ? `v(${esc(nt.nameOf(nt.rootOfPin(p.id, 0)))}) − v(${esc(nt.nameOf(nt.rootOfPin(p.id, 1)))})` : "series"}</small></label>`).join("");
}
function simDialog(g, isNew) {
  if (!g) return;
  const s = g.set, srcs = doc.parts.filter(SRC), vps = doc.parts.filter(isVProbe);
  const srcOpts = srcs.length ? srcs.map(p => [p.ref, p.ref + " · " + PDEF[p.t].name]) : [["", "— no source —"]];
  let b = row("Graph name", "name", g.name) + `<fieldset class="fs"><legend>${esc(ANA[g.ana])} parameters</legend>`;
  if (g.ana === "op") b += `<div class="note">Lists every node voltage and source current; probes are highlighted and voltages are shown on the schematic.</div>`;
  if (g.ana === "tran") b += `<div class="cols2">${row("Stop time", "s.tstop", s.tstop, "1m")}${row("Max time step", "s.tmax", s.tmax, "automatic")}</div><div class="note">Waveforms come from each AC source's signal settings.</div>`;
  if (g.ana === "ac") b += `<div class="cols2">${row("Start frequency", "s.fstart", s.fstart)}${row("Stop frequency", "s.fstop", s.fstop)}${row("Points / decade", "s.ppd", s.ppd)}</div><div class="note">AC sources drive with their signal amplitude (one amplitude for transient and AC).</div>`;
  if (g.ana === "dc") b += srow("Swept source", "s.src", s.src, srcOpts) + `<div class="cols2">${row("Start", "s.start", s.start)}${row("Stop", "s.stop", s.stop)}${row("Step", "s.step", s.step)}</div>`;
  if (g.ana === "noise") b += srow("Input source", "s.src", s.src, srcOpts) + srow("Output probe", "s.out", s.out, vps.length ? vps.map(p => [p.id, p.ref]) : [["", "— no voltage probe —"]]) + `<div class="cols2">${row("Start frequency", "s.fstart", s.fstart)}${row("Stop frequency", "s.fstop", s.fstop)}${row("Points / decade", "s.ppd", s.ppd)}</div>${srow("Show", "s.nout", noiseOut(g), [["nf", "Noise figure (dB)"], ["dens", "Noise density (V/√Hz): output and input-referred"]])}<div class="cols2">${row("Temperature (°C)", "s.temp", s.temp ?? "27", "16.85 = 290 K")}${row("Source resistance for NF (Ω)", "s.nfrs", s.nfrs ?? "", `auto: Rs of the source${(p => p && E(p.v.rs) ? ` (${fmtEng(E(p.v.rs), "Ω", 3)})` : "")(srcPart(s.src))}`)}</div><div class="note">Noise figure: NF = 10·log(1 + (vn,in² − 4kT·Rs) / (4kT₀·Rs)), T₀ = 290 K. vn,in is the input-referred noise, which includes the source resistance's own noise. Give the input source an internal resistance Rs (e.g. 50 Ω) — terminations and matching after it count as part of the amplifier. At 16.85 °C (290 K, AWR's default) a matched resistive pad gives exactly its loss as NF.</div>`;
  if (g.ana === "ls") {
    const vacs = doc.parts.filter(p => p.t === "VAC"), pr = vps.map(p => [p.id, p.ref]), dbm = s.unit === "dBm";
    b += srow("Driven source", "s.src", s.src, vacs.length ? vacs.map(p => [p.ref, `${p.ref} · Rs ${fmtEng(E(p.v.rs) || 0, "Ω", 3)}`]) : [["", "— no AC / signal source —"]])
      + `<div class="cols2">${srow("Output probe", "s.out", s.out, pr.length ? pr : [["", "— no voltage probe —"]])}${srow("Gain reference", "s.inp", s.inp, [["", "the source (power / EMF)"], ...pr])}</div>`
      + `<div class="cols2">${srow("Sweep", "s.mode", s.mode, [["pwr", "Input level (P1dB)"], ["freq", "Frequency"]])}${srow("Level unit", "s.unit", s.unit, [["dBm", "dBm"], ["V", "V (peak)"]])}</div>`
      + `<div id="lsP"${s.mode === "freq" ? " hidden" : ""}><div class="cols2">${row("Frequency", "s.f0", s.f0, "10M")}${row("Start level", "s.start", s.start, dbm ? "-30" : "10m")}${row("Stop level", "s.stop", s.stop, dbm ? "10" : "1")}<div id="lsStep"${dbm ? "" : " hidden"}>${row("Step (dB)", "s.step", s.step, "1")}</div><div id="lsN"${dbm ? " hidden" : ""}>${row("Points (log spaced)", "s.npts", s.npts, "31")}</div></div></div>`
      + `<div id="lsF"${s.mode === "freq" ? "" : " hidden"}><div class="cols2">${row("Start frequency", "s.fstart", s.fstart)}${row("Stop frequency", "s.fstop", s.fstop)}${row("Points / decade", "s.ppd", s.ppd)}${row("Input level", "s.lvl", s.lvl, dbm ? "-10 (dBm)" : "100m (V)")}</div></div>`
      + `<div class="cols2">${row("Load for output power (Ω)", "s.rl", s.rl, "50 · needed for dBm")}${srow("Show output as", "s.oshow", s.oshow || "", [["", "auto (dBm with a load, else V peak)"], ["dbm", "Power (dBm)"], ["vpk", "Voltage (V peak)"], ["vrms", "Voltage (V rms)"], ["both", "Power (dBm) and voltage (V peak)"]])}</div>`
      + `<details class="more"><summary>Accuracy</summary><div class="cols2" style="margin-top:8px">${row("Settling periods", "s.settle", s.settle, "10")}${row("Measured periods", "s.meas", s.meas, "4")}${row("Points / period", "s.ppp", s.ppp, "100")}</div><div class="note">Each point is one transient: the circuit settles for the first periods, then the fundamental, H2 and H3 come from an exact DFT over whole periods. Circuits with slow time constants (coupling capacitors, bias networks) need more settling periods.</div></details>`
      + `<div class="note">Like harmonic balance in AWR: the source is driven with a sine of each level (or frequency) and the circuit's real non-linear behaviour — clipping, slew rate, compression — is simulated. dBm is the source's available power, Vpk² / (8·Rs). Gain reference “the source” gives the transducer gain Pout − Pavs (needs Rs and a load), or Vout / EMF; a probe gives the voltage gain Out / In, like the AC graph. P1dB is marked on the gain curve.</div>`;
  }
  if (g.ana === "spec") { const man = specMan(s);
    b += `<div class="cols2">${srow("Show as", "s.unit", s.unit, SPEC_U)}${row("Load for dBm (Ω)", "s.rl", s.rl, "50")}</div>${srow("FFT record", "s.mode", man ? "nfs" : "auto", [["auto", "Automatic (whole periods of the tones)"], ["nfs", "FFT size and sampling rate"]])}`
      + `<div id="spN"${man ? "" : " hidden"}><div class="cols2">${row("FFT size (points)", "s.n", s.n ?? "1024", "1024")}${row("Sampling rate Fs", "s.fsa", s.fsa ?? "10M", "10M")}${row("Start delay (s)", "s.start", s.start ?? "", "0 = start of period")}</div><div class="note" id="spI" style="font-size:13px"></div></div>`
      + `<div class="cols2"><div id="spD"${man ? " hidden" : ""}>${row("Resolution Δf (Hz)", "s.df", s.df, "auto")}</div>${srow("Window", "s.win", s.win || "", SPEC_W)}${row("Stop frequency", "s.fstop", s.fstop, "auto")}</div>`
      + `<details class="more"${s.settle || s.dc === "1" || s.lab === "" ? " open" : ""}><summary>Accuracy and display</summary><div class="cols2" style="margin-top:8px">${row("Settling time", "s.settle", s.settle, "auto")}${row("Points / period", "s.ppp", s.ppp, "50")}${row("Range shown (dB)", "s.dyn", s.dyn, "90")}${srow("DC line", "s.dc", s.dc || "", [["", "Hidden"], ["1", "Shown"]])}${srow("Line labels", "s.lab", s.lab ?? "1", [["1", "Shown"], ["", "Hidden"]])}</div></details>`
      + `<div class="note" id="spT0"${man ? " hidden" : ""}>Runs a transient, waits for the circuit to settle and takes an FFT — so filtering, harmonics and intermodulation of the real circuit are all included. When the tones share a common step (100 MHz and 110 MHz → 10 MHz) the FFT covers whole periods and every line is exact; otherwise a flat-top window is used. Auto: the stop frequency covers all tones, the settling time starts at 20 periods of the lowest tone and is extended until the lines stop moving. dBm = Vrms² / load at the probed node.</div>`
      + `<div class="note" id="spT1"${man ? "" : " hidden"}>Takes exactly this many samples, like an ADC: once the circuit has settled, the record starts at the beginning of the sources' common period plus the start delay — use the delay to skip a flyback or its ringing. Like in a real ADC, anything above Fs/2 folds back. Auto window: none when the record holds whole periods, else Hann. dBm = Vrms² / load at the probed node.</div>`; }
  b += `</fieldset>`;
  if (g.ana !== "op" && g.ana !== "noise" && g.ana !== "ls") b += `<fieldset class="fs"><legend>Probes to plot</legend>${probeList(g)}</fieldset>`;
  const ports = portList();
  if (g.ana === "ac" && ports.length) { const sp = new Set(g.sp || []);
    b += `<fieldset class="fs"><legend>Ports & S-parameters</legend>${srow("Excitation port for probe traces", "s.drive", s.drive || ports[0].v.num, ports.map(p => [p.v.num, `Port ${p.v.num} (${fmtEng(E(p.v.z) || 50, "Ω", 3)})`]))}<div class="spgrid">${ports.flatMap(pi => ports.map(pj => `S${pi.v.num}${pj.v.num}`)).map(n => `<label class="chk"><input type="checkbox" data-sp="${n}"${sp.has(n) ? " checked" : ""}>${n}</label>`).join("")}</div><div class="note">S<sub>ij</sub>: wave out of port i when port j is driven (each driven port is one extra simulation). Shown in dB + phase like any AC trace.</div></fieldset>`; }
  if (g.ana === "ac") b += `<fieldset class="fs"><legend>Display</legend><div class="cols2">${srow("Reference (gain)", "ref", g.ref, [["", "none (absolute)"], ...vps.map(p => [p.id, p.ref])])}${srow("Axis", "disp", g.disp, [["dbphase", "dB + phase"], ["db", "dB only"], ["mag", "linear magnitude"]])}</div><div class="note">With a reference, each probe is divided by it (e.g. Out / In = gain).</div></fieldset>`;
  if (g.ana !== "op") {
    const m = g.multi, ps = doc.parts.filter(p => (sweepKeys(p) || []).length), p0 = ps.find(q => q.id === m.step.pid) || ps[0], keys = p0 ? sweepKeys(p0) : [];
    b += `<details class="more"${m.mode !== "off" ? " open" : ""}><summary>Parameter sweep / Monte Carlo${m.mode !== "off" ? " — " + (m.mode === "step" ? "sweep on" : "Monte Carlo on") : ""}</summary><div style="margin-top:10px">${srow("Mode", "m.mode", m.mode, [["off", "Off"], ["step", "Parameter sweep"], ["mc", "Monte Carlo"]])}<div id="mstep"${m.mode === "step" ? "" : " hidden"}>${srow("Part", "m.pid", p0 ? p0.id : "", ps.map(q => [q.id, isEqn(q) ? "Equations · variable" : isPwr(q) ? `${q.v.name} · DC power port` : q.ref + " · " + (q.t === "lib" ? q.lib : PDEF[q.t].name)]))}${srow("Property", "m.key", keys.some(k => k[0] === m.step.key) ? m.step.key : keys[0]?.[0] || "", keys)}${row("Values", "m.vals", m.step.vals, "100 249 1k  ·  lin 100 1k 10  ·  log 10 10k 7")}<div class="note">A list, linear (<b>lin a b n</b>) or logarithmic (<b>log a b n</b>). For a model sweep type model names: 2N3904 BC547B. At most 50 steps.</div></div><div id="mmc"${m.mode === "mc" ? "" : " hidden"}><div class="cols2">${row("Runs", "m.n", m.mc.n)}${srow("Distribution", "m.dist", m.mc.dist, [["gauss", "Gaussian (tolerance = 3σ)"], ["uniform", "Uniform"]])}</div><div class="note">R, C and L values vary within each part's tolerance (default R 1 %, C/L 5 %; change it in the part's properties). The nominal curve is drawn thick.</div></div></div></details>`;
  }
  openDlg({ title: isNew ? `New analysis: ${ANA[g.ana]}` : `Analysis settings: ${g.name}`, body: b, buttons: [{ label: "Cancel" }, { label: isNew ? "Add" : "Save", act: () => saveSim(g, isNew, false) }, { label: isNew ? "Add and run" : "Save and run", cls: "pri", act: () => saveSim(g, isNew, true) }] });
  if (g.ana === "spec") {   // live read-out of the record: length, resolution, span
    const f = k => dlg.querySelector(`[data-k='s.${k}']`), upd = () => { const man = f("mode").value === "nfs"; $("#spN", dlg).hidden = $("#spT1", dlg).hidden = !man; $("#spD", dlg).hidden = $("#spT0", dlg).hidden = man; if (!man) return;
      const q = specNF({ n: f("n").value, fsa: f("fsa").value }), box = $("#spI", dlg); if (!q.ok) { box.innerHTML = `<span style="color:var(--bad)">Enter an FFT size (8 … 1048576) and a sampling rate.</span>`; return; }
      let ex = ""; try { const p = specPlan({ ...g, set: { ...g.set, ...Object.fromEntries(["mode", "n", "fsa", "win", "start", "fstop", "settle", "ppp"].map(k => [k, f(k).value])) } }, eqSubst(doc.parts, eqNow().vars)); ex = `<br>Record from ${fmtEng(p.Ts, "s", 5)} to ${fmtEng(p.Ts + p.Tm, "s", 5)} · window: ${p.win === "rect" ? "none" + (p.coh ? " (whole periods)" : "") : SPEC_W.find(w => w[0] === p.win)[1]}`; } catch (e) { ex = `<br><span style="color:var(--bad)">${esc(e.message.replace(/^[^:]*: /, ""))}</span>`; }
      box.innerHTML = `FFT time <b>${fmtEng(q.Tm, "s", 5)}</b> · resolution Fs/N <b>${fmtEng(q.df, "Hz", 5)}</b> · span 0 … Fs/2 = <b>${fmtEng(q.fsa / 2, "Hz", 5)}</b>${ex}`; };
    $(".bd", dlg).addEventListener("input", upd); $(".bd", dlg).addEventListener("change", upd); upd();
  } else dlg.querySelector("[data-k='s.mode']")?.addEventListener("change", e => { $("#lsP", dlg).hidden = e.target.value === "freq"; $("#lsF", dlg).hidden = e.target.value !== "freq"; });
  dlg.querySelector("[data-k='s.unit']")?.addEventListener("change", e => { const d = e.target.value === "dBm", f = k => dlg.querySelector(`[data-k='${k}']`);
    $("#lsStep", dlg).hidden = !d; $("#lsN", dlg).hidden = d;
    const conv = (v, toDbm) => { const p = srcPart(dlg.querySelector("[data-k='s.src']").value), rs = p ? E(p.v.rs) || 0 : 0; if (!(rs > 0)) return v; if (toDbm) { const a = E(v); return a > 0 ? (10 * Math.log10(a * a / (8 * rs) / 1e-3)).toFixed(1) : v; } const x = parseFloat(v); return isFinite(x) ? gnum(+Math.sqrt(8 * rs * 1e-3 * 10 ** (x / 10)).toPrecision(3)) : v; };
    ["s.start", "s.stop", "s.lvl"].forEach(k => { const i = f(k); if (i) i.value = conv(i.value, d); }); });
  dlg.querySelector("[data-k='m.mode']")?.addEventListener("change", e => { $("#mstep", dlg).hidden = e.target.value !== "step"; $("#mmc", dlg).hidden = e.target.value !== "mc"; });
  dlg.querySelector("[data-k='m.pid']")?.addEventListener("change", e => { const p = doc.parts.find(q => q.id === e.target.value), ks = p ? sweepKeys(p) || [] : []; dlg.querySelector("[data-k='m.key']").innerHTML = ks.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join(""); });
  dlg.querySelector("[data-act='placeprobe']")?.addEventListener("click", () => { closeDlg(); setTool("place:vprobe"); toast("Click a net to drop the probe, then add the analysis again."); });
}
function saveSim(g, isNew, run) {
  const k = readK(), ng = JSON.parse(JSON.stringify(g));
  ng.name = (k.name || "").trim() || g.name;
  const set = {}; Object.entries(k).forEach(([kk, v]) => { if (kk.startsWith("s.")) set[kk.slice(2)] = /^(src|out)$/.test(kk.slice(2)) ? v : String(v).trim().replace(/µ|μ/g, "u"); });
  ng.set = { ...ng.set, ...set };
  if (k.ref !== undefined) ng.ref = k.ref; if (k.disp !== undefined) ng.disp = k.disp;
  const spc = $$("[data-sp]", dlg); if (spc.length) ng.sp = spc.filter(c => c.checked).map(c => c.dataset.sp);
  const cb = $$("[data-probe]", dlg); if (cb.length) ng.probes = cb.filter(c => c.checked).map(c => c.dataset.probe);
  if (k["m.mode"] !== undefined) ng.multi = { mode: k["m.mode"], step: { pid: k["m.pid"] || "", key: k["m.key"] || "value", vals: k["m.vals"] || "" }, mc: { n: k["m.n"] || "30", dist: k["m.dist"] || "gauss" } };
  if (ng.ana === "spec" && specMan(ng.set)) { if (!specNF(ng.set).ok) { toast("Enter an FFT size (8 … 1048576 points) and a sampling rate.", true); return false; } if (String(ng.set.start || "").trim() && !(E(ng.set.start) >= 0)) { toast("Invalid start delay.", true); return false; } }
  if (ng.ana === "spec") { for (const [kk, t] of [["fstop", "stop frequency"], ["df", "resolution"], ["settle", "settling time"], ["rl", "load"]]) if (String(ng.set[kk] || "").trim() ? !(E(ng.set[kk]) > 0) : kk === "rl" && ng.set.unit === "dBm") { toast(`Invalid ${t}.`, true); return false; } }
  if (ng.ana === "tran" && !(E(ng.set.tstop) > 0)) { toast("Invalid stop time.", true); return false; }
  if ((ng.ana === "ac" || ng.ana === "noise") && !(E(ng.set.fstart) > 0 && E(ng.set.fstop) > E(ng.set.fstart))) { toast("Invalid frequency range.", true); return false; }
  if (ng.ana === "ls") { if (!ng.set.out) { toast("Choose an output probe.", true); return false; } if ((ng.set.oshow === "dbm" || ng.set.oshow === "both") && !(E(ng.set.rl) > 0)) { toast("Output in dBm needs a load resistance (e.g. 50).", true); return false; } try { lsPoints(ng); } catch (e) { toast(e.message.replace(/^[^:]*: /, ""), true); return false; } }
  if (ng.multi && ng.multi.mode === "step") { try { if (!parseVals(ng.multi.step.vals).length) { toast("Enter sweep values.", true); return false; } } catch (e) { toast(e.message, true); return false; } }
  if (isNew) doc.graphs.push(ng); else Object.assign(g, ng);
  const gg = isNew ? ng : g;
  if (!isNew) delete RES[gg.id];
  persist(); renderTabs(); showTab(gg.id); if (isShown(gg.id)) drawGraph(gg.id);
  if (run) setTimeout(() => runGraphs([gg]), 20);
}

// ================================================================ parts library
const CHEV = '<svg width="12" height="12" viewBox="0 0 12 12"><path d="M8 2L4 6l4 4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const DTYPE = { schottky: "d-sch", zener: "d-zen", led: "d-led", varactor: "d-var", rectifier: "d-rec", fastrecovery: "d-rec" };
const DIODE_BODY = `<path class="body" d="M-30 0H-8M8 0H30M-8-8V8L8 0ZM8-8V8"/>`;
const TILEART = {
  passive: `<g transform="translate(0,-14)">${PDEF.R.body()}</g><g transform="translate(-14,16) scale(.6)">${PDEF.C.body()}</g><g transform="translate(18,16) scale(.6)">${PDEF.L.body()}</g>`,
  sources: `<g transform="translate(-20,0) scale(.8)">${PDEF.VDC.body()}</g><g transform="translate(20,0) scale(.8)">${PDEF.VAC.body()}</g>`,
  probes: `<g class="accent"><path class="body accent" d="M-30 14L-18 2"/><circle class="fillbody" cx="-30" cy="14" r="3" style="fill:var(--prb)"/><rect class="body accent" x="-18" y="-14" width="26" height="16" rx="3"/></g><g transform="translate(26,4) scale(.6)" class="accent">${PDEF.iprobe.body()}</g>`,
  opamp: PDEF.opamp.body(), fda: libBody({ kind: "fda", pins: Object.keys(FDA_POS), pinNames: [], roles: Object.fromEntries(Object.keys(FDA_POS).map((k, i) => [k, i])) }).replace(/<text[^>]*>[^<]*<\/text>/g, ""),
  npn: PDEF.Q.body({ v: { model: "2N3904" } }), pnp: PDEF.Q.body({ v: { model: "2N3906" } }), nmos: PDEF.M.body({ v: { model: "2N7002" } }), pmos: PDEF.M.body({ v: { model: "BSS84" } }),
  "d-gen": DIODE_BODY, "d-sch": DIODE_BODY + `<path class="body" d="M8-8h-3v-3M8 8h3v3"/>`, "d-zen": DIODE_BODY + `<path class="body" d="M8-8l-4-3M8 8l4 3"/>`,
  "d-rec": DIODE_BODY + `<path class="body" d="M-20-16h40M-20 16h40" style="stroke-dasharray:3 4"/>`, "d-led": DIODE_BODY + `<path class="body" d="M2-12l8-10M9-22l1 5M9-22l-5 1M10-10l8-10M17-20l1 5M17-20l-5 1"/>`,
  "d-var": `<path class="body" d="M-30 0H-8M14 0H30M-8-8V8L8 0ZM8-8V8M14-8V8"/>`,
  "opamp-hs": PDEF.opamp.body() + `<path class="body" d="M-12-4l6 0-3 6 7 0" style="stroke-width:1.6"/>`,
  comp: PDEF.opamp.body() + `<path class="body" d="M-12 4h5v-8h5v8h5" style="stroke-width:1.4"/>`,
  rfamp: `<path class="body" d="M-30-25V25L30 0ZM-40 0H-30M30 0H40M0 12.5V28M-8 28h16"/><path class="body" d="M-20-4c4-8 8 8 12 0" style="stroke-width:1.4"/>`,
  rfbjt: PDEF.Q.body({ v: { model: "2N3904" } }) + `<path class="body" d="M22-22c3-5 6 5 9 0" style="stroke-width:1.4"/>`,
  bead: `<path class="body" d="M-36 0H-16M16 0H36"/><rect class="body" x="-16" y="-8" width="32" height="16" rx="2"/><path class="body" d="M-8-8v16M8-8v16" style="stroke-width:1.3"/>`,
  vref: `<path class="body" d="M-30-18H30V18H-30ZM-40 0H-30M30 0H40"/><text x="0" y="5" text-anchor="middle" style="font:600 13px sans-serif;fill:currentColor">REF</text>`,
  rfcap: `<g transform="scale(1.1)">${PDEF.C.body()}</g><text x="0" y="27" text-anchor="middle" style="font-size:9px" class="fillbody">C0G · X7R</text>`,
  pwrind: `<g transform="scale(1.1)">${PDEF.L.body()}</g><path class="body" d="M-24-10H24M-24-13H24" style="stroke-width:1.2"/><text x="0" y="24" text-anchor="middle" style="font-size:9px" class="fillbody">power · saturation</text>`,
  rfind: `<g transform="scale(1.1)">${PDEF.L.body()}</g><text x="0" y="24" text-anchor="middle" style="font-size:9px" class="fillbody">RF · ferrite</text>`,
  njf: '', pjf: '', block: `<path class="body" d="M-20-20H20V20H-20ZM-30-10H-20M-30 10H-20M20-10H30M20 10H30"/>`
};
const BASIC = [["R", "Resistor", "RES · value, tolerance"], ["C", "Capacitor", "CAP · value, tolerance"], ["L", "Inductor", "IND · value, tolerance"], ["VDC", "DC voltage source", "SOURCE · DC"], ["VAC", "AC / signal source", "SOURCE · sine, square, pulse, AM, FM, PWL…"], ["I", "Current source", "SOURCE · DC + AC current"], ["gnd", "Ground", "node 0"], ["label", "Net label", "named connection"]];
TILEART.njf = PDEF.J.body({ v: { model: "" } }); TILEART.pjf = PDEF.J.body({ v: { model: "" } }).replace('points="-6,0 -11,-3 -11,3"', 'points="-14,0 -9,-3 -9,3"');
function catalog() {
  const cats = [
    { id: "passive", name: "Passives & basics", items: [...BASIC.filter(b => ["R", "C", "L", "gnd", "label"].includes(b[0])).map(([t, n, s]) => ({ n, s, f: "generic", place: () => setTool("place:" + t) })), { n: "Equation block", s: "VARIABLES · cap = 10n, use cap as a value", f: "generic", place: () => setTool("place:eqn") }] },
    { id: "sources", name: "Sources", items: [...BASIC.filter(b => ["VDC", "VAC", "I"].includes(b[0])).map(([t, n, s]) => ({ n, s, f: "generic", place: () => setTool("place:" + t) })), { n: "Multi-tone source", s: "SOURCE · mixer output, two-tone / IMD test, any mix of sine, square, AM, FM…", f: "generic", k: "multitone two-tone imd mixer rf lo if", place: () => setTool("place:VAC", { v: MTDEF() }) }, { n: "DC power port", s: "SUPPLY · VCC / +5V on a pin, no source needed", f: "generic", place: () => setTool("place:pwr") }] },
    { id: "probes", name: "Probes", items: [{ n: "Voltage probe", s: "PROBE · net voltage to ground", f: "generic", place: () => setTool("place:vprobe") }, { n: "Current probe", s: "PROBE · series current", f: "generic", place: () => setTool("place:iprobe") }, { n: "Differential probe", s: "PROBE · v(+) − v(−) between two nets", f: "generic", place: () => setTool("place:dprobe") }] },
    { id: "rfcap", name: "Capacitors — manufacturer models", items: [] },
    { id: "rfind", name: "Inductors — manufacturer models", items: [] },
    { id: "pwrind", name: "Power inductors — manufacturer models", items: [] },
    { id: "bead", name: "Ferrite beads", items: [] },
    { id: "opamp", name: "Op-amps — general & precision", items: [{ n: "Ideal op-amp", s: "IC OPAMP ideal · single pole, GBW set", f: "generic", place: () => setTool("place:opamp") }] },
    { id: "opamp-hs", name: "Op-amps — high speed", items: [] },
    { id: "fda", name: "Fully differential amps", items: [] },
    { id: "comp", name: "Comparators", items: [] },
    { id: "rfamp", name: "RF / MMIC amplifiers", items: [] },
    { id: "rfbjt", name: "RF transistors (packaged)", items: [] },
    { id: "vref", name: "Voltage references", items: [] },
    { id: "njf", name: "JFET — N-channel", items: [] }, { id: "pjf", name: "JFET — P-channel", items: [] },
    { id: "npn", name: "BJT — NPN", items: [] }, { id: "pnp", name: "BJT — PNP", items: [] },
    { id: "nmos", name: "MOSFET — N-channel", items: [] }, { id: "pmos", name: "MOSFET — P-channel", items: [] },
    { id: "d-gen", name: "Diodes — general purpose", items: [] }, { id: "d-sch", name: "Diodes — Schottky", items: [] }, { id: "d-zen", name: "Diodes — Zener", items: [] },
    { id: "d-rec", name: "Diodes — rectifier / fast", items: [] }, { id: "d-led", name: "LEDs", items: [] }, { id: "d-var", name: "Varactors", items: [] },
    { id: "block", name: "User blocks", items: [] }
  ];
  const by = Object.fromEntries(cats.map(c => [c.id, c]));
  allLib().forEach(e => (by[e.cat && by[e.cat] ? e.cat : e.kind === "opamp" ? "opamp" : e.kind === "fda" ? "fda" : e.kind === "comp" ? "comp" : e.kind === "amp" ? "rfamp" : e.kind === "bead" ? "bead" : e.kind === "cap" ? "rfcap" : e.kind === "ind" ? (e.cat === "pwrind" ? "pwrind" : "rfind") : "block"]).items.push({ n: e.name, s: e.desc || "subcircuit", f: e.maker || (e.source === "user upload" ? "user" : ""), k: e.kw || "", place: () => setTool("place:lib:" + e.name) }));
  [...userDevs(), ...DEV.values()].forEach(e => { const id = e.d === "d" ? (DTYPE[e.t] || "d-gen") : e.d; by[id].items.push({ n: e.n, s: e.s || DEVNAME[e.d], f: e.f || "", place: () => setTool("place:" + devType(e.d), { v: { model: e.n } }) }); });
  cats.forEach(c => { if (!["passive", "sources", "probes"].includes(c.id)) c.items.sort((a, b) => a.n.localeCompare(b.n, "en", { numeric: true })); c.items.forEach(i => { i.cat = c.name; i.cid = c.id; }); });
  return cats.filter(c => c.items.length || c.id !== "block");
}
// ---------------- smart part search: every word must match (word, prefix, substring or letters in order), ranked
const CATTAGS = {
  passive: "passive", sources: "source generator kaynak", probes: "probe prob",
  bead: "ferrite bead ferrit emi filter", rfcap: "capacitor kapasitor kondansator cap mlcc ceramic seramik rf", rfind: "inductor bobin endüktans coil rf chip", pwrind: "power inductor guc bobini dc-dc buck boost choke saturation doyma shielded", opamp: "opamp operational amplifier amp", "opamp-hs": "opamp operational amplifier amp high speed fast hizli", fda: "fda fully differential amplifier adc driver amp",
  comp: "comparator karsilastirici", rfamp: "rf mmic amplifier amp lna gain block", rfbjt: "rf transistor transistor bjt bipolar", vref: "voltage reference vref referans",
  njf: "nchannel jfet fet transistor transistor", pjf: "pchannel jfet fet transistor transistor", npn: "npn bjt bipolar transistor transistor", pnp: "pnp bjt bipolar transistor transistor",
  nmos: "nchannel nmos nfet mosfet mos fet transistor transistor", pmos: "pchannel pmos pfet mosfet mos fet transistor transistor",
  "d-gen": "diode diyot signal", "d-sch": "diode diyot schottky", "d-zen": "diode diyot zener", "d-rec": "diode diyot rectifier fast recovery", "d-led": "led diode diyot light", "d-var": "varactor varicap diode diyot tuning", block: "user block"
};
const ITEMTAGS = { Resistor: "resistor direnc res", Capacitor: "capacitor kondansator kapasitor cap", Inductor: "inductor bobin coil endukt", Ground: "ground toprak gnd", "Net label": "net label etiket", "DC power port": "dc power port supply besleme vcc vdd vee rail guc", "Equation block": "equation variable parameter denklem degisken esitlik", "Differential probe": "differential diff probe prob fark",
  "DC voltage source": "dc voltage source gerilim kaynak battery pil", "AC / signal source": "ac signal source generator sinyal kaynak sine pulse rf", "Current source": "current source akim kaynak" };
const normQ = t => String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[–—\-_/·,;:()\[\]"'+]/g, " ").replace(/\s+/g, " ").trim();
function queryTokens(q) {
  q = " " + normQ(q) + " ";
  q = q.replace(/ ([pn]) ?(?:channel|ch|kanal|kanalli|mos|mosfet|fet|type)(?= )/g, (m, c) => ` ${c}channel ${/mos/.test(m) ? "mosfet" : /fet/.test(m) ? "fet" : ""} `)
    .replace(/ (p|n)mos(?:fet)? /g, (m, c) => ` ${c}channel mosfet `).replace(/ op ?amps? /g, " opamp ").replace(/ ferrite? ?beads? /g, " ferrite bead ").replace(/ transistor /g, " transistor ");
  return q.trim().split(" ").filter(Boolean);
}
function isSubseq(t, h) { let j = 0; for (let i = 0; i < h.length && j < t.length; i++) if (h[i] === t[j]) j++; return j === t.length; }
function smartSearch(items, q) {
  const toks = queryTokens(q); if (!toks.length) return [];
  const compact = normQ(q).replace(/ /g, "");
  const scored = [];
  for (const it of items) {
    if (!it._h) { it._h = normQ(`${it.n} ${it.s} ${it.f} ${it.cat} ${it.k || ""} ${CATTAGS[it.cid] || ""} ${ITEMTAGS[it.n] || ""}`); it._w = it._h.split(" "); it._n = normQ(it.n).replace(/ /g, ""); }
    let sc = 0, all = true, any = 0;
    for (const t of toks) {
      let b = 0;
      if (it._w.includes(t)) b = 4;
      else if (it._w.some(w => w.startsWith(t))) b = t.length === 1 ? 2 : 3;
      else if (t.length > 1 && it._h.includes(t)) b = 1.5;
      else if (t.length > 3 && !/^[pn]channel$/.test(t) && it._w.some(w => w.length >= t.length && w[0] === t[0] && isSubseq(t, w))) b = 0.8;   // typo-tolerant: “schotky”, “ferit”
      else if (t.length > 2 && !/^[pn]channel$/.test(t) && isSubseq(t, it._n)) b = 0.6;
      if (b) { sc += b; any++; } else all = false;
    }
    if (!any) continue;
    if (it._n.startsWith(compact)) sc += 6; else if (it._n.includes(compact)) sc += 3;
    scored.push({ it, sc, all });
  }
  const strict = scored.filter(x => x.all), pool = strict.length ? strict : scored.filter(x => x.sc >= toks.length);   // all words first; if nothing has all, the best partial matches
  pool.sort((a, b) => b.sc - a.sc || a.it.n.localeCompare(b.it.n, "en", { numeric: true }));
  return pool.map(x => x.it);
}
let pb = null;
function partsBrowser(q = "", rep = null) {
  replaceIds = null;
  pb = { cats: catalog(), view: q ? "search" : rep && rep.start ? "cat" : "home", cat: rep && rep.start || null, q, list: [], shown: 0, replace: rep && rep.ids };
  openDlg({ title: rep ? `Change part — ${rep.what}: pick the replacement` : "Parts library", wide: true, body: `<div class="pbtop"><input class="inp" id="pbQ" placeholder="Search part number, type or maker: BC547, 2N7002, schottky, Analog Devices…" value="${esc(q)}" autocomplete="off" spellcheck="false"><button class="btn" id="pbAll">All parts A–Z</button></div><div id="pbBody"></div>`, buttons: [{ label: "Upload a model file…", act: () => { uploadDialog(($("#pbQ", dlg) || {}).value || ""); return false; } }, { label: "Close", cls: "pri" }] });
  const inp = $("#pbQ", dlg);
  inp.addEventListener("input", () => { pb.q = inp.value; pb.view = inp.value.trim() ? "search" : pb.cat ? "cat" : "home"; drawPB(); });
  $("#pbAll", dlg).addEventListener("click", () => { inp.value = ""; pb.q = ""; pb.view = "all"; drawPB(); });
  const body = $("#pbBody", dlg);
  body.addEventListener("click", e => {
    const t = e.target.closest("[data-cat]"); if (t) { pb.cat = t.dataset.cat; pb.view = "cat"; drawPB(); dlg.querySelector(".bd").scrollTop = 0; return; }
    if (e.target.closest("[data-home]")) { pb.cat = null; pb.view = "home"; inp.value = ""; pb.q = ""; drawPB(); return; }
    const it = e.target.closest("[data-it]"); if (it) { const item = pb.list[+it.dataset.it]; const r = pb.replace; closeDlg(); if (r) { replaceIds = r; item.place(); replaceIds = null; return; } item.place(); toast(`${item.n}: click on the schematic to place it.`); return; }
    const a = e.target.closest("[data-ask]"); if (a) copyText(a.dataset.ask, "Copied — paste it into your Claude chat.");
    const u = e.target.closest("[data-upload]"); if (u) uploadDialog(u.dataset.upload);
  });
  dlg.querySelector(".bd").addEventListener("scroll", e => { const b = e.target; if (pb.list.length > pb.shown && b.scrollTop + b.clientHeight > b.scrollHeight - 300) moreRows(); });
  drawPB();
}
function listHTML(items, wcat, alpha) {
  pb.list = items; pb.shown = 0; pb.wcat = wcat; pb.alpha = alpha;
  return `<div class="plist${wcat ? " wcat" : ""}" id="plist"><div class="ph"><span>Part number</span><span>Description</span><span>Manufacturer</span>${wcat ? "<span>Category</span>" : ""}</div></div>`;
}
function moreRows() {
  const el = $("#plist", dlg); if (!el) return;
  let h = "", prev = pb.shown ? pb.list[pb.shown - 1].n[0].toUpperCase() : "";
  const end = Math.min(pb.list.length, pb.shown + 300);
  for (let i = pb.shown; i < end; i++) {
    const it = pb.list[i];
    if (pb.alpha) { const L = /[A-Z]/.test(it.n[0].toUpperCase()) ? it.n[0].toUpperCase() : "#"; if (L !== prev) { h += `<div class="letter">${L}</div>`; prev = L; } }
    h += `<button class="it" data-it="${i}"><b>${esc(it.n)}</b><span>${esc(it.s)}</span><small>${esc(it.f)}</small>${pb.wcat ? `<small>${esc(it.cat)}</small>` : ""}</button>`;
  }
  el.insertAdjacentHTML("beforeend", h); pb.shown = end;
}
function drawPB() {
  const body = $("#pbBody", dlg); if (!body) return;
  const q = pb.q.trim().toLowerCase();
  if (pb.view === "home") {
    body.innerHTML = `<div class="crumb">Choose a category, search above, or open the full A–Z list.</div><div class="tiles">${pb.cats.map(c => `<button class="tile" data-cat="${c.id}"><svg viewBox="-45 -32 90 64">${TILEART[c.id] || ""}</svg><b>${esc(c.name)}</b><small>${c.items.length.toLocaleString("en-US")} part${c.items.length === 1 ? "" : "s"}</small></button>`).join("")}</div>`;
    return;
  }
  if (pb.view === "cat") { const c = pb.cats.find(x => x.id === pb.cat); body.innerHTML = `<div class="crumb"><button class="btn" data-home>${CHEV} All categories</button><b>${esc(c.name)}</b>· ${c.items.length.toLocaleString("en-US")} parts</div>` + listHTML(c.items, false, false); moreRows(); return; }
  if (pb.view === "all") { const all = pb.cats.flatMap(c => c.items).sort((a, b) => a.n.localeCompare(b.n, "en", { numeric: true })); body.innerHTML = `<div class="crumb"><button class="btn" data-home>${CHEV} All categories</button><b>All parts A–Z</b>· ${all.length.toLocaleString("en-US")} parts</div>` + listHTML(all, true, true); moreRows(); return; }
  const hits = smartSearch(pb.cats.flatMap(c => c.items), q);
  if (!hits.length) { const pn = q.toUpperCase().replace(/\s+/g, ""); body.innerHTML = `<div class="crumb"><button class="btn" data-home>${CHEV} All categories</button></div><div class="note">“${esc(pn)}” is not in the library.</div><div class="askc"><span>Let Claude find it:</span><code>Add the ${esc(pn)} model to TunaSimLab</code><button class="btn" data-ask="Add the ${esc(pn)} model to TunaSimLab">Copy</button></div><button class="btn" data-upload="${esc(pn)}">I'll upload the model file myself…</button>`; return; }
  body.innerHTML = `<div class="crumb"><button class="btn" data-home>${CHEV} All categories</button><b>${hits.length.toLocaleString("en-US")}</b> result${hits.length === 1 ? "" : "s"}</div>` + listHTML(hits, true, false); moreRows();
}

// ================================================================ model upload
let parsed = null;
function uploadDialog(pn) {
  openDlg({ title: pn ? `Add the ${pn} model` : "Add a model", wide: true, body:
    `<p class="note">Drop the vendor's SPICE model file (.lib, .mod, .cir, .sub, .txt) or paste its text. Subcircuits (.SUBCKT) and device models (.MODEL D/NPN/PNP/NMOS/PMOS/VDMOS) are supported; POLY sources are converted automatically; encrypted models can't run.</p>` +
    (pn ? `<div class="askc"><span>Let Claude find it:</span><code>Add the ${esc(pn)} model to TunaSimLab</code><button class="btn" data-ask="Add the ${esc(pn)} model to TunaSimLab">Copy</button></div>` : "") +
    `<div class="drop" id="drop">Drop the file here or <label style="color:var(--acc);cursor:pointer;text-decoration:underline">browse<input type="file" id="upFile" hidden></label></div><textarea class="code" id="upText" spellcheck="false" placeholder=".SUBCKT PART 1 2 3 4 5&#10;…&#10;.ENDS"></textarea><div id="upParse"></div>`,
    buttons: [{ label: "Cancel" }, { label: "Add to library", cls: "pri", act: saveUpload }] });
  parsed = null; setSave(false);
  const drop = $("#drop", dlg);
  $("#upFile", dlg).addEventListener("change", async e => { const f = e.target.files[0]; if (f) { $("#upText", dlg).value = await f.text(); parseUp(); } });
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", async e => { e.preventDefault(); drop.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f) { $("#upText", dlg).value = await f.text(); parseUp(); } });
  let t = 0; $("#upText", dlg).addEventListener("input", () => { clearTimeout(t); t = setTimeout(parseUp, 250); });
  dlg.querySelector("[data-ask]")?.addEventListener("click", e => copyText(e.target.dataset.ask, "Copied — paste it into your Claude chat."));
  $("#upParse", dlg).addEventListener("change", e => { if (e.target.id === "upSub") { parsed.cur = +e.target.value; drawParse(); } });
}
const setSave = on => { const b = [...dlg.querySelectorAll("footer .btn.pri")].pop(); if (b) b.disabled = !on; };
const joinLines = text => text.replace(/\r/g, "").replace(/\n[ \t]*\+/g, " ");
function guessRole(s) {
  s = String(s).toLowerCase();
  if (/vocm|common.?mode/.test(s)) return "vocm";
  if (/-fb|fb-|^fbn|fb_n|fd output negative/.test(s)) return "fbn";
  if (/\+fb|fb\+|^fbp|fb_p|fd output positive/.test(s)) return "fbp";
  if (/\+out|out\+|^outp|out_p|output positive|vout\+/.test(s)) return "outp";
  if (/-out|out-|^outn|out_n|output negative|vout-/.test(s)) return "outn";
  if (/non.?inv|\+in|in\+|^inp$|^in_?p|^vinp|^ip$|noninv|^\+$/.test(s)) return "inp";
  if (/inv|-in|in-|^inm$|^inn$|^in_?n|^vinn|^vinm|^im$|^-$/.test(s)) return "inm";
  if (/^out|output|^vout|^vo$|^o$/.test(s)) return "out";
  if (/\+v|v\+|vcc|vdd|positive|pos.*sup|^vs\+|^vp$|^vpos|^v\+s|^avdd|^vsp$/.test(s)) return "vp";
  if (/-v|v-|vee|vss|negative|neg.*sup|^vs-|^vn$|^vneg|^gnd$|^vsn$/.test(s)) return "vn";
  return "x";
}
function parseUp() {
  const raw = $("#upText", dlg).value, out = $("#upParse", dlg);
  if (!raw.trim()) { out.innerHTML = ""; setSave(false); return; }
  if (/\$CDNENCSTART|\$ENCRYPT|ENCRYPTED|\bencrypt/i.test(raw)) { out.innerHTML = `<div class="askc" style="background:color-mix(in srgb,var(--bad) 12%,transparent)">This model is encrypted. ngspice can't run encrypted PSpice/LTspice models. Find the vendor's open model or ask Claude for an alternative.</div>`; setSave(false); return; }
  const txt = joinLines(raw), lines = txt.split("\n"), subs = [];
  lines.forEach((ln, i) => {
    const m = ln.match(/^\s*\.subckt\s+(\S+)\s+(.*)$/i); if (!m) return;
    const pins = m[2].replace(/\bparams:.*$/i, "").replace(/\s\S+\s*=.*$/, "").trim().split(/\s+/).filter(Boolean);
    const cm = []; for (let j = Math.max(0, i - 40); j < Math.min(lines.length, i + 30); j++) if (/^\s*\*/.test(lines[j])) cm.push([j, lines[j]]);
    subs.push({ name: m[1], pins, line: i, cm });
  });
  const dm = lines.map(cleanModel).filter(Boolean);
  if (!subs.length && !dm.length) { out.innerHTML = `<div class="note err">No .SUBCKT or .MODEL definition found.</div>`; setSave(false); return; }
  if (!subs.length) {
    parsed = { kind: "models", list: dm };
    out.innerHTML = `<fieldset class="fs"><legend>${dm.length} device model${dm.length === 1 ? "" : "s"}</legend>${dm.slice(0, 30).map(e => `<div class="note"><b>${esc(e.n)}</b> · ${esc(DEVNAME[e.d])}${DEV.has(e.n.toLowerCase()) ? " · replaces the library version" : ""}</div>`).join("")}${dm.length > 30 ? `<div class="note">… and ${dm.length - 30} more</div>` : ""}<div class="note">LTspice-only extras (mfg, Vceo, Icrating…) are removed for ngspice.</div></fieldset>`;
    setSave(true); return;
  }
  const xl = lines.filter(l => /^\s*x/i.test(l)).join("\n").toLowerCase();
  const reEsc = n => n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const top = subs.find(s => !new RegExp("(^|\\s)" + reEsc(s.name) + "(\\s|$)", "m").test(xl)) || subs[0];
  parsed = { kind: "sub", subs, cur: subs.indexOf(top), raw };
  drawParse();
}
function pinNamesFor(s) {
  let names = s.pins.map(p => (/^\d+$/.test(p) ? "" : p));
  const po = s.cm.map(c => c[1]).find(l => /pinout\s+order/i.test(l) && /[a-z+\-]/i.test(l.replace(/pinout\s+order/i, "").replace(/[\d\s*]/g, "")));
  if (po) { const t = po.replace(/^\s*\*\s*pinout\s+order\s*/i, "").trim().split(/\s+/); if (t.length === s.pins.length) names = t; }
  const ci = s.cm.findIndex(c => /connections?\s*:|node assignments/i.test(c[1]));
  if (ci >= 0) { const t = []; for (let j = ci; j < s.cm.length && t.length < s.pins.length; j++) { const m = s.cm[j][1].replace(/connections?\s*:|node assignments/i, "").replace(/^\s*\*[\s|]*/, "").trim(); if (m && !/^\|*$/.test(m)) t.push(m); } if (t.length === s.pins.length) names = t; }
  return names.map((n, i) => n || s.pins[i]);
}
const ROLE_OPTS = [["inp", "+IN"], ["inm", "−IN"], ["out", "OUT"], ["outp", "+OUT"], ["outn", "−OUT"], ["fbp", "+FB"], ["fbn", "−FB"], ["vocm", "VOCM"], ["vp", "V+"], ["vn", "V−"], ["x", "other"]];
function drawParse() {
  const s = parsed.subs[parsed.cur], names = pinNamesFor(s), roles = names.map(guessRole), has = r => roles.includes(r);
  const kind = s.pins.length === 2 ? "bead" : has("outp") && has("outn") ? "fda" : has("inp") && has("inm") && has("out") ? "opamp" : "block";
  const two = parsed.subs.filter(x => x.pins.length === 2);
  let h = `<fieldset class="fs"><legend>Subcircuit</legend>`;
  if (parsed.subs.length > 1) h += srow("Subcircuit", "u.sub", parsed.cur, parsed.subs.map((x, i) => [i, `${x.name} (${x.pins.length} pins)`])).replace('data-k="u.sub"', 'data-k="u.sub" id="upSub"');
  h += row("Part name", "u.name", s.name) + srow("Symbol", "u.kind", kind, [["opamp", "Op-amp triangle"], ["fda", "Fully differential amp"], ["cap", "Capacitor (manufacturer model)"], ["ind", "Inductor (manufacturer model)"], ["bead", "Two-terminal (ferrite bead / passive model)"], ["block", "Rectangular block"]]) + row("Manufacturer", "u.maker", /murata/i.test(parsed.raw) ? "Murata" : "") + row("Description", "u.desc", "", "e.g. IC OPAMP VFB 1 CIRCUIT · 1 GHz low noise");
  if (two.length > 1) h += `<label class="note" style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" data-k="u.all" checked> Add all ${two.length} two-terminal subcircuits in this file as separate parts (e.g. a Murata ferrite bead library). Each part's Z@100MHz is read from its header.</label>`;
  h += `<div class="note">Pin order: <b>${esc(s.pins.join(" "))}</b> — check the names and roles.</div><div class="pinmap">`;
  s.pins.forEach((p, i) => { h += `<div>pin ${i + 1} · <b>${esc(p)}</b><input data-pn="${i}" value="${esc(names[i])}"><select data-pr="${i}">${ROLE_OPTS.map(([v, t]) => `<option value="${v}"${roles[i] === v ? " selected" : ""}>${t}</option>`).join("")}</select></div>`; });
  h += `</div>${libGet(s.name) ? `<div class="note wrn">A part with this name exists; saving adds a user copy.</div>` : ""}</fieldset>`;
  $("#upParse", dlg).innerHTML = h; setSave(true);
}
function saveUpload() {
  if (!parsed) return false;
  if (parsed.kind === "models") {
    parsed.list.forEach(e => { ULIB = ULIB.filter(u => u.name.toLowerCase() !== e.n.toLowerCase()); ULIB.push({ name: e.n, kind: "model", dev: e.d, vd: e.v, model: e.m, source: "user upload" }); });
    saveULib(); render(); const f = parsed.list[0];
    setTimeout(() => { setTool("place:" + devType(f.d), { v: { model: f.n } }); toast(parsed.list.length === 1 ? `${f.n} added. Click on the schematic to place it.` : `${parsed.list.length} models added; ${f.n} is ready to place.`); }, 0);
    return;
  }
  const s = parsed.subs[parsed.cur], k = readK();
  if (k["u.kind"] === "bead" && k["u.all"]) {   // bulk: every 2-pin subcircuit becomes its own part, with its own model text
    const lines = joinLines(parsed.raw).split("\n"); let n = 0, first = "";
    parsed.subs.filter(x => x.pins.length === 2).forEach(x => {
      const end = lines.findIndex((l, i) => i > x.line && /^\s*\.ends/i.test(l)); if (end < 0) return;
      let st = x.line; while (st > 0 && /^\s*\*/.test(lines[st - 1])) st--;
      const text = lines.slice(st, end + 1).join("\n"), z = /Z@100MHz\s*=\s*([\d.]+)/i.exec(text), pk = /(\d{4}|0[24]0[0-9]|\d{3})\s*(?:size|case)/i.exec(text);
      const e = { name: x.name, kind: "bead", cat: "bead", subckt: x.name, maker: k["u.maker"].trim(), desc: z ? `FERRITE BEAD ${+z[1]} Ω @100MHz${pk ? " " + pk[1] : ""} (uploaded model)` : (k["u.desc"].trim() || "two-terminal model (uploaded)"), pins: x.pins, pinNames: ["1", "2"], roles: {}, model: text, source: "user upload" };
      ULIB = ULIB.filter(u => u.name.toLowerCase() !== e.name.toLowerCase()); ULIB.push(e); n++; first ||= e.name;
    });
    saveULib(); render();
    setTimeout(() => { if (first) setTool("place:lib:" + first); toast(`${n} two-terminal parts added (Parts → Ferrite beads). ${first} is ready to place.`); }, 0);
    return;
  }
  const names = $$("[data-pn]", dlg).map(i => i.value.trim() || s.pins[+i.dataset.pn]);
  const roleSel = $$("[data-pr]", dlg).map(x => x.value), roles = {};
  roleSel.forEach((r, i) => { if (r !== "x" && roles[r] === undefined) roles[r] = i; });
  if (k["u.kind"] === "opamp" && (roles.inp === undefined || roles.inm === undefined || roles.out === undefined)) { toast("An op-amp symbol needs +IN, −IN and OUT.", true); return false; }
  if (k["u.kind"] === "fda" && (roles.inp === undefined || roles.inm === undefined || roles.outp === undefined || roles.outn === undefined)) { toast("A fully differential symbol needs +IN, −IN, +OUT and −OUT.", true); return false; }
  const entry = { name: (k["u.name"].trim() || s.name).replace(/\s+/g, "_"), kind: k["u.kind"], subckt: s.name, maker: k["u.maker"].trim(), desc: k["u.desc"].trim(), pins: s.pins, pinNames: names, roles: k["u.kind"] === "block" || k["u.kind"] === "bead" ? {} : roles, model: parsed.raw.replace(/\r/g, ""), source: "user upload", ...(k["u.kind"] === "bead" ? { cat: "bead", pinNames: ["1", "2"] } : {}) };
  ULIB = ULIB.filter(u => u.name.toLowerCase() !== entry.name.toLowerCase()); ULIB.push(entry); saveULib(); render();
  setTimeout(() => { setTool("place:lib:" + entry.name); toast(`${entry.name} added to the library. Click on the schematic to place it.`); }, 0);
}

// ================================================================ file, edit, netlist, log, window
function fileMenu(anchor) {
  openMenu(anchor, [
    { label: "New empty schematic", act: () => useDoc(emptyDoc()) }, { label: "Example: LMH6629 gain-of-10 amplifier", act: () => useDoc(demoDoc()) }, { sep: 1 },
    { label: "Open (JSON file)…", act: openFile }, { label: "Save project as… (JSON)", sub: "Ctrl S", act: exportDlg }, { label: "Export PDF (schematic + graphs)", sub: "Ctrl P", act: exportPDF }, { label: "Import (paste)…", act: importDlg }, { sep: 1 },
    { label: "Parts library pack…", act: packDialog }, { label: "Upload a model file…", act: () => uploadDialog("") }, { label: "Show netlist", act: showNetlist }, { label: "Simulation log", act: showLog }, { sep: 1 },
    { label: "About TunaSimLab…", act: showAbout }
  ]);
}
function editMenu(anchor) {
  const has = sel.size > 0;
  openMenu(anchor, [
    { label: "Undo", sub: "Ctrl Z", act: undo, dis: !undoS.length }, { label: "Redo", sub: "Ctrl Y", act: redo, dis: !redoS.length }, { sep: 1 },
    { label: "Cut", sub: "Ctrl X", act: () => copySel(true), dis: !has }, { label: "Copy", sub: "Ctrl C", act: () => copySel(false), dis: !has }, { label: "Paste", sub: "Ctrl V", act: startPaste, dis: !clip },
    { label: "Duplicate", sub: "Ctrl D", act: duplicate, dis: !has }, { label: "Delete", sub: "Del", act: delSel, dis: !has }, { sep: 1 },
    { label: "Select all", sub: "Ctrl A", act: () => { if (!isShown("sch")) showTab("sch"); selectAll(); } }, { label: "Rotate", sub: "Space", act: rotateSel, dis: !has }, { label: "Mirror", sub: "X", act: mirrorSel, dis: !has }
  ]);
}
function useDoc(d) { doc = d; setTimeout(showProjName); fixLayout(); sel.clear(); segSel = null; tidy(); undoS = []; redoS = []; for (const k in RES) delete RES[k]; for (const k in VS) delete VS[k]; opRes = null; [...views.keys()].forEach(k => { if (k !== "sch") { views.get(k).remove(); views.delete(k); } }); netCache = null; fitted = false; persist(); renderWork(); updUndo(); }
function openFile() { const i = document.createElement("input"); i.type = "file"; i.accept = ".json,.txt"; i.onchange = async () => { const f = i.files[0]; if (f && loadJSON(await f.text()) && !doc.name) { doc.name = cleanName(f.name); persist(); showProjName(); } }; i.click(); }
function loadJSON(s) {
  try { const o = JSON.parse(s); const d = migrate(o.doc || o); if (!d) throw 0; (o.userLib || []).forEach(u => { if (!libGet(u.name) && !devGet(u.name)) ULIB.push(u); }); saveULib(); useDoc(d); toast("Schematic loaded."); return true; }
  catch { toast("That isn't a TunaSimLab JSON file.", true); return false; }
}
// project name: asked for when saving, kept in the file, used for the JSON / PDF file names and the page title
const projName = () => (doc && doc.name) || "";
const cleanName = t => String(t || "").replace(/\.json$/i, "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 120);
function showProjName() { document.title = projName() ? `${projName()} — TunaSimLab` : "TunaSimLab"; }
function exportDlg() {
  const json = () => JSON.stringify({ app: "TunaSimLab", v: 4, doc, userLib: ULIB.filter(u => doc.parts.some(p => p.lib === u.name || p.v.model === u.name)) }, null, 1);
  openDlg({ title: "Save project", body: `<div class="row"><label for="saveN">File name</label><div style="display:flex;align-items:center;gap:6px"><input id="saveN" value="${esc(projName() || "Untitled")}" spellcheck="false" autocomplete="off" style="flex:1"><span style="color:var(--mut)">.json</span></div></div>
    <p class="note">Saves the schematic, probes, graph settings and markers. Bring it back with File → Open.</p>
    <details class="more"><summary>Show the JSON (to copy or paste elsewhere)</summary><textarea class="code" readonly style="min-height:200px;margin-top:8px">${esc(json())}</textarea></details>`,
    buttons: [{ label: "Cancel" }, { label: "Copy JSON", act: () => { copyText(json(), "Schematic JSON copied."); return false; } },
      { label: "Save", cls: "pri", act: () => { const inp = $("#saveN", dlg), n = cleanName(inp.value);
        if (!n) { toast("Enter a file name.", true); inp.focus(); return false; }
        doc.name = n; persist(); showProjName(); saveFile(n + ".json", new Blob([json()], { type: "application/json" })).then(ok => ok && toast(`Saved as ${n}.json`)); } }] });
  setTimeout(() => { const i = $("#saveN", dlg); if (i) { i.focus(); i.select(); } }, 40);
}
function importDlg() { openDlg({ title: "Import", body: `<textarea class="code" id="impT" placeholder="Paste TunaSimLab JSON here" style="min-height:220px"></textarea>`, buttons: [{ label: "Cancel" }, { label: "Load", cls: "pri", act: () => loadJSON($("#impT", dlg).value) }] }); }
const focusedGraph = () => gById(focusedId()) || doc.graphs[0] || newGraph("op");
function showNetlist() {
  if (docNeedsModels()) { ensureModels().then(showNetlist).catch(() => toast("The model library could not be loaded.", true)); return; }
  const g = focusedGraph(); let txt; try { const v = variants(g); txt = buildNetlist(g, v[0].mod).txt + (v.length > 1 ? `\n* + ${v.length - 1} more variants` : ""); } catch (e) { txt = e.message; }
  openDlg({ title: `Netlist — ${g.name}`, wide: true, body: `<pre style="max-height:60vh;overflow:auto">${esc(txt)}</pre>`, buttons: [{ label: "Close" }, { label: "Copy", cls: "pri", act: () => { copyText(txt, "Netlist copied."); } }] });
}
let logLines = [["", "No simulation has run yet."]];
const LEGAL = "© 2026 TunaBoy. All rights reserved. Free to use; copying, modifying or redistributing the code is not permitted. Simulation results are for reference only and come with no warranty.";
function showAbout() {
  openDlg({ title: "About TunaSimLab", body: `<p style="margin:0 0 8px"><b>TunaSimLab</b> — browser circuit simulator. Designed by <b>TunaBoy</b>.</p><p style="margin:0 0 8px">${esc(LEGAL)}</p><p class="note" style="margin:0">Simulation engine: ngspice (BSD licence), compiled to WebAssembly. Manufacturer SPICE models remain the property of their manufacturers.</p>`, buttons: [{ label: "Close", cls: "pri" }] });
}
function showLog() { openDlg({ title: "Simulation log", wide: true, body: `<pre style="max-height:60vh;overflow:auto">${logLines.map(([c, s]) => `<span class="${c}">${esc(s)}</span>`).join("\n")}</pre>`, buttons: [{ label: "Close", cls: "pri" }] }); }
const LAYICON = {
  l1: '<rect x="2" y="3" width="28" height="20" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  l2h: '<rect x="2" y="3" width="28" height="20" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 3v20" stroke="currentColor" stroke-width="1.6"/>',
  l2v: '<rect x="2" y="3" width="28" height="20" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M2 13h28" stroke="currentColor" stroke-width="1.6"/>',
  l3: '<rect x="2" y="3" width="28" height="20" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M17 3v20M17 13h13" stroke="currentColor" stroke-width="1.6"/>',
  l4: '<rect x="2" y="3" width="28" height="20" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 3v20M2 13h28" stroke="currentColor" stroke-width="1.6"/>'
};
const LAYNAME = { l1: "Single window", l2h: "Two side by side", l2v: "Two stacked", l3: "One + two", l4: "2 × 2 grid" };
function winMenu(anchor) {
  openMenu(anchor, [{ head: "How many documents on screen?" }, ...Object.keys(LAYOUTS).map(k => ({ label: LAYNAME[k], icon: `<svg width="22" height="18" viewBox="0 0 32 26">${LAYICON[k]}</svg>`, on: doc.layout.mode === k, act: () => { doc.layout.mode = k; persist(); renderWork(); } })),
    { sep: 1 }, { head: "Each window has a list at its top to choose what it shows; clicking a tab brings it into the selected window." }]);
}

// ================================================================ engine
let worker = null, ready = false, running = null, runId = 0, standalone = null, pending = null;
const testWait = new Map();
const RES = {}, VS = {};
const engEl = $("#eng");
async function gunzipB64(id, asText) {
  const b64 = document.getElementById(id).textContent.trim(), bin = atob(b64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const r = new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip")));
  return asText ? r.text() : new Uint8Array(await r.arrayBuffer());
}
function engState(cls, txt) { engEl.className = cls; engEl.querySelector("span").textContent = txt; }
async function startWorker() {
  ready = false; engState("", "Loading engine…");
  try {
    if (document.getElementById("eng-gz")) {
      if (!standalone) { const [src, wasm] = await Promise.all([gunzipB64("eng-gz", true), gunzipB64("wasm-gz", false)]); standalone = { url: URL.createObjectURL(new Blob([src], { type: "text/javascript" })), wasm }; }
      worker = new Worker(standalone.url);  // classic worker: module workers from blob: fail on file:// pages
      const w = standalone.wasm.slice(); worker.postMessage({ type: "init", wasm: w.buffer }, [w.buffer]);
    } else worker = new Worker(new URL("./sim-worker.js", import.meta.url), { type: "module" });
  } catch (e) { engState("bad", "Engine failed to start"); logLines = [["err", String(e && e.message || e)]]; return; }
  worker.onmessage = ev => {
    const m = ev.data;
    if (m.type === "ready") { ready = true; engState("ok", "ngspice ready"); if (running && running.resume) { const f = running.resume; running.resume = null; f(); return; } if (pending) { const p = pending; pending = null; runGraphs(p); } }
    if (m.type === "fatal") { engState("bad", "Engine error"); logLines = [["err", m.message]]; }
    if (m.type === "result" && testWait.has(m.id)) { const w = testWait.get(m.id); testWait.delete(m.id); if (m.fatal) { w.bad(new Error("ngspice fatal error")); restartWorker(); } else w.ok(m); return; }
    if (m.type === "result" && running && m.id === running.sub) onPart(m);
  };
  worker.onerror = e => { engState("bad", "Engine error"); logLines = [["err", e.message || "Worker error"]]; };
}
function restartWorker() { try { worker && worker.terminate(); } catch {} startWorker(); }
function runGraphs(list) {
  list = list.filter(Boolean);
  if (docNeedsModels()) { toast("Loading the part models…"); ensureModels().then(() => runGraphs(list)).catch(() => toast("The model library could not be loaded.", true)); return; }
  if (running) { toast("A simulation is already running."); return; }
  if (!list.length) { toast("No graphs yet. Add an analysis from the Simulate menu."); simMenu($("#bSim")); return; }
  if (!ready) { pending = list; toast("The engine is loading; the run starts when it's ready…"); return; }
  const jobs = [], errs = [];
  list.forEach(g => {
    let vars; try { vars = variants(g); } catch (e) { errs.push(e.message); return; }
    const tm = traceMap(g);
    if (g.ana !== "op" && g.ana !== "noise" && !tm.map.length) { errs.push(`${g.name}: no probe or S-parameter selected. Choose them in the graph's settings.`); return; }
    if ((g.ana === "ls" || g.ana === "noise") && tm.warn.length && !tm.map.length) { errs.push(`${g.name}: ${tm.warn[0]}`); return; }
    let lsP = null; if (g.ana === "ls") { try { lsP = lsPoints(g); } catch (e) { errs.push(e.message); return; } if (!srcPart(g.set.src) || srcPart(g.set.src).t !== "VAC") { errs.push(`${g.name}: choose the AC / signal source that drives the circuit.`); return; } if (lsP.length * vars.length > 1500) { errs.push(`${g.name}: ${lsP.length * vars.length} transient runs — too many (sweep fewer points or steps).`); return; } }
    const { drives, d0 } = g.ana === "ls" ? { drives: [null], d0: null } : drivesFor(g, tm);
    const q = lsP ? vars.flatMap((v, vi) => lsP.map((pt, pi) => ({ ...v, vi, dr: null, pi, pt, nl: buildNetlist({ ...g, _ls: pt }, v.mod) })))
      : vars.flatMap((v, vi) => drives.map(dr => ({ ...v, vi, dr, nl: buildNetlist(dr == null ? g : { ...g, _drive: dr }, v.mod) })));
    if (q[0].nl.errs.length) { q[0].nl.errs.forEach(e => errs.push(`${g.name}: ${e}`)); return; }
    const q0 = q.find(x => x.vi === 0 && x.dr === d0) || q[0];
    jobs.push({ g, q, tm, d0, nl0: q0.nl.txt, runs: [], errs: new Map(), ms: 0 });
  });
  if (errs.length) { logLines = errs.map(e => ["err", e]); toast(errs[0], true); }
  if (!jobs.length) return;
  const uc = unconnected();
  if (uc.length && !errs.length) toast(`Not connected: ${uc.slice(0, 8).join(", ")}${uc.length > 8 ? ` and ${uc.length - 8} more` : ""}. The simulation runs anyway.`, "warn");
  running = { jobs, ji: 0, vi: 0, aborted: false, warn: uc };
  setRunBtn(); nextRun();
}
function nextRun(relax) {
  const r = running, j = r.jobs[r.ji], v = j.q[r.vi]; r.sub = ++runId; r.relax = relax || 0;
  const lsPt = j.g.ana === "ls", spec = j.g.ana === "spec", lvl = +r.relax;
  r.timer = setTimeout(() => {
    if (running !== r || !r.sub) return;
    if (lsPt) {   // one stuck sweep point: restart the engine, retry it once with standard tolerances, then skip it — the sweep goes on
      r.sub = 0; const msg = relax ? `skipped a point that did not converge (${fmtX(v.pt.x, j.g.set.mode === "freq" ? "lsf" : j.g.set.unit === "dBm" ? "lspd" : "lspv")})` : "a point needed standard tolerances (slower convergence with the tight ones)";
      j.errs.set(msg, (j.errs.get(msg) || 0) + 1);
      r.resume = () => { if (running !== r) return; if (relax) { r.vi++; if (r.vi < j.q.length) nextRun(); else { finishJob(j); r.ji++; r.vi = 0; if (r.ji < r.jobs.length) nextRun(); else finishAll(); } } else nextRun(true); };
      restartWorker(); return;
    }
    if (spec && lvl < SPEC_OPT.length - 1) { r.sub = 0; r.resume = () => { if (running === r) nextRun(lvl + 1); }; restartWorker(); return; }   // stuck: next solver settings
    j.errs.set(j.g.ana === "spec" ? "Timed out (240 s): engine restarted. Use a coarser resolution or a shorter settling time." : "Timed out (90 s): engine restarted.", 1); r.aborted = true; finishAll(); restartWorker();
  }, lsPt ? (relax ? 40000 : 25000) : spec ? (lvl < SPEC_OPT.length - 1 ? Math.max(45000, Math.min(180000, (v.nl.plan ? v.nl.plan.steps : 0) * 1.5)) : 240000) : 90000);
  $("#simstat").textContent = `${j.g.name}: running${j.q.length > 1 ? ` ${r.vi + 1}/${j.q.length}` : ""}${v.pt ? ` · ${fmtX(v.pt.x, j.g.set.mode === "freq" ? "lsf" : j.g.set.unit === "dBm" ? "lspd" : "lspv")}` : ""}…`;
  setGraphBusy(j.g.id, true);
  worker.postMessage({ type: "run", id: r.sub, netlist: spec ? v.nl.txt.replace(SPEC_OPT[0], SPEC_OPT[lvl]) : relax ? v.nl.txt.replace(/^\.options reltol=1e-6 vntol=1e-9$/m, +relax > 1 ? ".options reltol=1e-3" : ".options reltol=1e-4") : v.nl.txt });
}
function stopSim() { if (!running) return; clearTimeout(running.timer); running.jobs[running.ji].errs.set("Stopped by user.", 1); running.aborted = true; finishAll(); restartWorker(); toast("Simulation stopped."); }
function onPart(m) {
  const r = running, j = r.jobs[r.ji]; clearTimeout(r.timer); r.sub = 0; j.ms += m.ms || 0;
  { // a transient that stopped early ("Timestep too small") is no basis for a spectrum or a compression point: retry with easier settings, never use the partial data
    const q = j.q[r.vi], a = j.g.ana, end = a === "spec" ? q.nl.plan.Ts + q.nl.plan.Tm : a === "ls" ? lsEnd(j.g, q.pt) : 0, t = m.result && m.result.cols[0].re, short = end > 0 && !(t && t.length > 8 && t[t.length - 1] >= end * (1 - 1e-6));
    if (short && !m.fatal) {
      if (+r.relax < 2) { nextRun(+r.relax + 1); return; }
      m = { ...m, result: null };
    } else if (a === "spec" && r.relax && !m.fatal) { const w = "solved with standard tolerances (the tight ones did not converge) — very weak lines, below about −80 dBc, may be less exact"; j.errs.set(w, (j.errs.get(w) || 0) + 1); }
  }
  (m.errors || []).forEach(e => j.errs.set(e, (j.errs.get(e) || 0) + 1));
  if (m.fatal) { j.errs.set("ngspice hit a fatal error and was restarted — usually a malformed or incompatible model line.", 1); r.aborted = true; finishAll(); restartWorker(); return; }
  if (m.result && j.g.ana === "ls") {   // keep only the harmonics of this sweep point
    const q = j.q[r.vi], ls = j.tm.ls, cols = m.result.cols, t = cols[0].re, col0 = n => cols.find(c => c.name.toLowerCase() === n), col = n => col0(n) || diffCol(col0, n), vo = col(ls.out), vi = ls.inp ? col(ls.inp) : null;
    const nM = Math.max(1, parseInt(j.g.set.meas) || 4), ppp = Math.max(16, Math.min(1000, parseInt(j.g.set.ppp) || 100));
    if (vo && t.length > 4 && (!ls.inp || vi)) { const ho = lsHarm(t, vo.re, q.pt.f, nM, ppp), hi = vi ? lsHarm(t, vi.re, q.pt.f, nM, ppp) : null;
      j.runs.push({ label: q.label, nominal: !!q.nominal, vi: q.vi, pi: q.pi, met: { x: q.pt.x, amp: q.pt.amp, o1: ho[0], o2: Math.hypot(...ho[1]), o3: Math.hypot(...ho[2]), i1: hi ? hi[0] : [0, -q.pt.amp] } }); }
    else j.errs.set(`no data for ${!vo ? ls.out : ls.inp}`, (j.errs.get(`no data for ${!vo ? ls.out : ls.inp}`) || 0) + 1);
  } else if (m.result && j.g.ana === "spec") {   // keep only the spectra
    const q = j.q[r.vi], sc = specCols(m.result.cols, j.tm.map, q.nl.plan), P = q.nl.plan;
    if (sc.drift > .1 && !String(j.g.set.settle || "").trim()) {   // automatic settling time was too short for this circuit: wait 4× longer and measure again
      const P2 = { ...P, Tb: P.Tb * 4, Ts: P.Tb * 4 + P.dl }; P2.steps = Math.ceil((P2.Ts + P2.Tm) / P2.dt);
      if (P2.steps <= 1.5 * SPEC_MAX && (m.ms || 0) * 4 < 120000) { q.nl = { ...q.nl, plan: P2, txt: q.nl.txt.replace(specTran(P), specTran(P2)) }; nextRun(r.relax); return; }
    }
    if (sc.x.length) { j.runs.push({ label: q.label, nominal: !!q.nominal, vi: q.vi, dr: null, plan: q.nl.plan, drift: sc.drift, r: { cols: sc.cols, numPoints: sc.x.length } });
      if (sc.drift > .1) { const w = `the circuit had not settled (lines still move by ${sc.drift < 20 ? sc.drift.toFixed(1) + " dB" : "more than 20 dB"}) — ${String(j.g.set.settle || "").trim() ? "increase the settling time in the settings, or leave it on auto" : "even after a longer wait; set a longer settling time or a coarser resolution"}`; j.errs.set(w, (j.errs.get(w) || 0) + 1); } }
    else j.errs.set("error: no data for the probes", 1);
  } else if (m.result) j.runs.push({ label: j.q[r.vi].label, nominal: !!j.q[r.vi].nominal, vi: j.q[r.vi].vi, dr: j.q[r.vi].dr, r: m.result });
  r.vi++;
  if (r.vi < j.q.length) return nextRun();
  finishJob(j); r.ji++; r.vi = 0;
  if (r.ji < r.jobs.length) nextRun(); else finishAll();
}
function finishJob(j) {
  setGraphBusy(j.g.id, false);
  const g = j.g, lines = [];
  j.q[0].nl.warns.forEach(w => lines.push(["wrn", `${g.name}: ${w}`])); j.tm.warn.forEach(w => lines.push(["wrn", `${g.name}: ${w}`]));
  j.errs.forEach((n, e) => lines.push([/error|singular|failed|unknown|interrupted|can't find|fatal|timed out/i.test(e) ? "err" : "wrn", `${g.name}: ${e}${n > 1 ? `  (×${n})` : ""}`]));
  j.lines = lines;
  if (!j.runs.length) { if (g.ana === "op") { opRes = null; render(); } RES[g.id] = { failed: true, msg: (k => k.some(e => /timestep too small|singular|no convergence|iteration limit/i.test(e)) ? `The simulation did not converge. ${k.find(e => /timestep too small|singular|no convergence|iteration limit/i.test(e)).replace(/^doAnalyses:\s*/, "")}` : k.find(e => /error|fatal|timed|stopped|aborted/i.test(e)))([...j.errs.keys()]) || "The simulation produced no data." }; drawGraph(g.id); return; }
  if (g.ana === "ls") { finishLS(j); return; }
  const kind = g.ana;
  const byV = new Map(); j.runs.forEach(x => { if (!byV.has(x.vi)) byV.set(x.vi, []); byV.get(x.vi).push(x); });
  const merged = [...byV.values()].map(rs => { const prim = rs.find(x => x.dr === j.d0) || rs[0], cols = new Map(prim.r.cols.slice(kind === "op" ? 0 : 1).map(c => [c.name.toLowerCase(), c]));
    rs.forEach(x => { if (x.dr != null) x.r.cols.slice(1).forEach(c => cols.set(c.name.toLowerCase() + "@" + x.dr, c)); });
    [...j.tm.map.map(m => m.v), j.tm.refV].forEach(v => { if (v && v.startsWith("vd(") && !cols.has(v)) { const c = diffCol(k => cols.get(k), v); if (c) cols.set(v, c); } });
    return { label: prim.label, nominal: prim.nominal, x: prim.r.cols[0].re, n: prim.r.numPoints, cols, ...(prim.plan ? { coh: prim.plan.coh, plan: prim.plan, drift: prim.drift } : {}) }; });
  RES[g.id] = { kind, multi: merged.length > 1 ? g.multi.mode : null, map: j.tm.map, refV: j.tm.refV, refLabel: j.tm.refLabel, ms: j.ms, at: new Date(), nl0: j.nl0, dr0: j.d0, rev: circuitRev, stale: false, runs: merged };
  if (kind === "op") { opRes = new Map(j.runs[0].r.cols.map(c => [c.name.toLowerCase(), c.re[0]])); render(); }
  VS[g.id] = { pview: null };
  drawGraph(g.id);
}
function finishLS(j) {
  const g = j.g, s = g.set, ls = j.tm.ls, kind = s.mode === "freq" ? "lsf" : s.unit === "dBm" ? "lspd" : "lspv";
  const byV = new Map(); j.runs.forEach(x => { if (!byV.has(x.vi)) byV.set(x.vi, []); byV.get(x.vi).push(x); });
  const db = v => 20 * Math.log10(Math.max(v, 1e-30)), dbm = (v, rl) => 10 * Math.log10(Math.max(v * v / (2 * rl), 1e-40) / 1e-3);
  const runs = [...byV.values()].map(rs => {
    rs.sort((a, b) => a.pi - b.pi); const n = rs.length, A = () => new Float64Array(n);
    const x = A(), gain = A(), pout = A(), vout = A(), h2 = A(), h3 = A(), ph = A();
    let prev = null;
    rs.forEach((r, i) => { const m = r.met, o = Math.hypot(...m.o1), vin = Math.hypot(...m.i1);
      x[i] = m.x; vout[i] = o; pout[i] = ls.rl > 0 ? dbm(o, ls.rl) : NaN;
      gain[i] = ls.inp ? db(o / vin) : ls.rs > 0 && ls.rl > 0 ? pout[i] - 10 * Math.log10(m.amp * m.amp / (8 * ls.rs) / 1e-3) : db(o / m.amp);
      h2[i] = db(m.o2 / o); h3[i] = db(m.o3 / o);
      let p = (Math.atan2(m.o1[1], m.o1[0]) - Math.atan2(m.i1[1], m.i1[0])) * 180 / Math.PI; if (prev !== null) { while (p - prev > 180) p -= 360; while (p - prev < -180) p += 360; } else { while (p > 180) p -= 360; while (p <= -180) p += 360; } ph[i] = prev = p; });
    const cols = new Map([["ls:gain", { re: gain }], ["ls:pout", { re: pout }], ["ls:vout", { re: vout }], ["ls:vrms", { re: vout.map(v => v / Math.SQRT2) }], ["ls:h2", { re: h2 }], ["ls:h3", { re: h3 }], ["ls:ph", { re: ph }]]);
    if (!(ls.rl > 0)) cols.delete("ls:pout");
    let p1 = null;   // input / output 1 dB compression point, against the gain of the lowest level
    if (kind !== "lsf" && n > 1) { const g0 = gain[0]; for (let i = 1; i < n; i++) if (gain[i] <= g0 - 1 && gain[i - 1] > g0 - 1) { const t = (g0 - 1 - gain[i - 1]) / (gain[i] - gain[i - 1]), lin = kind === "lspv"; const xi = lin ? x[i - 1] * (x[i] / x[i - 1]) ** t : x[i - 1] + t * (x[i] - x[i - 1]); p1 = { x: xi, gain: g0 - 1, pout: ls.rl > 0 ? pout[i - 1] + t * (pout[i] - pout[i - 1]) : null, vout: vout[i - 1] + t * (vout[i] - vout[i - 1]), g0 }; if (p1.pout !== null) p1.vout = Math.sqrt(2 * ls.rl * 1e-3 * 10 ** (p1.pout / 10)); break; } }
    return { label: rs[0].label, nominal: rs[0].nominal, x, n, cols, p1, g0: gain[0], show: ls.show };
  });
  if (!runs.length || !runs[0].n) { RES[g.id] = { failed: true, msg: [...j.errs.keys()][0] || "The simulation produced no data." }; drawGraph(g.id); return; }
  RES[g.id] = { kind, multi: runs.length > 1 ? g.multi.mode : null, map: j.tm.map.filter(m => runs[0].cols.has(m.v)), refV: null, ms: j.ms, at: new Date(), nl0: j.nl0, dr0: null, rev: circuitRev, stale: false, runs, lsShow: ls.show };
  const r0 = runs.find(r => r.nominal) || runs[0];
  g.cur = g.cur.filter(c => c.id !== "P1dB"); if (r0.p1) g.cur.push({ id: "P1dB", t: "pt", pid: "gain", key: "y", x: r0.p1.x, att: true, to: [-190, 22] });
  VS[g.id] = { pview: null };
  drawGraph(g.id);
}
function finishAll() {
  const r = running; running = null; setRunBtn(); renderTabs(); setTimeout(refreshStale, 0);
  if (r.aborted) { const j = r.jobs[r.ji]; if (j && !j.lines) finishJob(j); r.jobs.slice(r.ji + 1).forEach(j2 => setGraphBusy(j2.g.id, false)); }
  logLines = [...(r.warn || []).map(w => ["wrn", `Not connected: ${w}`]), ...r.jobs.flatMap(j => j.lines || [])]; if (!logLines.length) logLines = [["", "No warnings."]];
  const done = r.jobs.filter(j => RES[j.g.id] && !RES[j.g.id].failed), errN = logLines.filter(l => l[0] === "err").length;
  $("#simstat").textContent = r.aborted && r.jobs[r.ji]?.errs.has("Stopped by user.") ? "Stopped" : `${done.length}/${r.jobs.length} analyses done · ${r.jobs.reduce((a, j) => a + j.ms, 0).toFixed(0)} ms${errN ? ` · ${errN} error${errN === 1 ? "" : "s"} (Log)` : ""}`;
  if (errN && !done.length) toast(logLines.find(l => l[0] === "err")[1], true);
  const last = r.jobs[r.jobs.length - 1]; if (r.jobs.length === 1 && last && !isShown(last.g.id)) showTab(last.g.id);
}
function setRunBtn() {
  const b = $("#bRun");
  b.innerHTML = running ? `<svg width="13" height="13" viewBox="0 0 14 14"><rect x="2.5" y="2.5" width="9" height="9" rx="1.5" fill="currentColor"/></svg>Stop` : `<svg width="13" height="13" viewBox="0 0 14 14"><path d="M3 1.5v11l9-5.5z" fill="currentColor"/></svg>Run`;
  b.classList.toggle("stop", !!running); b.title = running ? "Stop the simulation" : "Run all graphs (F5)";
}

// ================================================================ graph views: plot, legend, markers, readout windows
let frzSeq = 0;
const dropFrozenMarkers = (g, keep) => { const n = g.cur.length; g.cur = g.cur.filter(c => !c.fid || (keep || []).some(f => f.id === c.fid)); return n - g.cur.length; };
const FROZEN = {}, DSTY = { solid: [], dash: [8, 4], dot: [2, 3], dashdot: [10, 3, 2, 3] };
const COLORS = ["#2f6bff", "#e5484d", "#12a150", "#d97706", "#8b5cf6", "#0891b2", "#db2777", "#65a30d"], DASH = [[], [7, 4], [2, 3], [10, 3, 2, 3]];
const probeEl = document.createElement("span"); probeEl.style.display = "none"; document.body.appendChild(probeEl);
function cssColor(v) { probeEl.style.color = `var(${v})`; return getComputedStyle(probeEl).color; }
const isLogX = k => k === "ac" || k === "noise" || k === "lsf" || k === "lspv";
const FONT = "12.5px 'IBM Plex Sans', system-ui, sans-serif", FONTB = "600 12.5px 'IBM Plex Sans', system-ui, sans-serif";
function viewFor(id) {
  if (views.has(id)) return views.get(id);
  const el = document.createElement("section"); el.className = "view gview"; el.dataset.g = id;
  el.innerHTML = `<div class="gbar"><span class="ic"></span><b></b><span class="meta"></span><span class="sp"></span><button class="gb" data-a="mk" title="Add or remove markers and cursors">Markers ▾</button><button class="gb" data-a="ro" title="Cursor readout window">Readout</button><button class="gb" data-a="ms" title="Measurements window">Measure</button><button class="gb" data-a="lg" title="Legend">Legend</button><button class="gb" data-a="split" title="Split the traces into separate stacked plots">Split</button><button class="gb" data-a="frz" title="Freeze: keep the current curves in the background to compare with the next run">Freeze</button><button class="gb" data-a="clr" title="Clear the frozen curves">Clear</button><button class="gb" data-a="xs" title="X axis scale: logarithmic or linear">X: Log</button><button class="gb" data-a="fit" title="Fit (double-click the graph)">Fit</button><button class="gb" data-a="set" title="Analysis settings">Settings</button><button class="gb pri" data-a="run">▶ Run</button></div><div class="pbox"><canvas></canvas><div class="empty"></div><div class="floats"></div><div class="stale" hidden><span>The schematic changed since this result was computed.</span><button class="btn pri" data-a="run">▶ Run again</button></div></div>`;
  el.querySelector(".gbar").addEventListener("click", e => {
    const a = e.target.closest("[data-a]"); if (!a) return; const g = gById(id);
    if (a.dataset.a === "run") runGraphs([g]);
    if (a.dataset.a === "set") simDialog(g, false);
    if (a.dataset.a === "fit") fitGraph(id);
    if (a.dataset.a === "xs") { g.ui ||= {}; g.ui.xlin = !g.ui.xlin; if (VS[id]) { VS[id].pview = null; VS[id].yv = null; } persist(); drawGraph(id); }
    if (a.dataset.a === "mk") markerMenu(a, g);
    if (a.dataset.a === "split") { g.split = !g.split; persist(); drawGraph(id); }
    if (a.dataset.a === "frz") { const r = RES[id]; if (!r || r.failed) { toast("Run the graph first, then freeze its curves."); return; } const f = FROZEN[id] ||= []; if (f.length >= 8) { f.shift(); dropFrozenMarkers(gById(id), f); } f.push({ res: r, at: new Date(), id: "F" + (++frzSeq) }); toast(`Frozen (${f.length}). Change the circuit and run again to compare.`); drawGraph(id); }
    if (a.dataset.a === "clr") { const g = gById(id), n = dropFrozenMarkers(g, []); delete FROZEN[id]; if (VS[id] && g.cur.every(c => c.id !== VS[id].selCur)) VS[id].selCur = null; persist(); drawGraph(id); toast(`Frozen traces cleared${n ? ` with ${n} marker${n > 1 ? "s" : ""} on them` : ""}.`); }
    if (["ro", "ms", "lg"].includes(a.dataset.a)) { const w = uiOf(g, a.dataset.a); w.open = !w.open; persist(); drawGraph(id); }
  });
  el.querySelector(".stale").addEventListener("click", e => { if (e.target.closest("[data-a=run]")) runGraphs([gById(id)]); });
  el.querySelector(".empty").addEventListener("click", e => { if (e.target.closest("[data-a=run]")) runGraphs([gById(id)]); if (e.target.closest("[data-a=set]")) simDialog(gById(id), false); });
  bindPlot(el, id); bindFloats(el, id);
  new ResizeObserver(() => drawGraph(id)).observe(el.querySelector(".pbox"));
  views.set(id, el); return el;
}
function traceStyleDialog(g, pid) {
  const res = RES[g.id], m = res && res.map.find(x => x.pid === pid); if (!m) return;
  const i = res.map.indexOf(m), o = (g.tstyle || {})[pid] || {};
  openDlg({ title: `Trace style — ${m.label}`, body: `<div class="cols2"><div class="row"><label for="tsC">Colour</label><input id="tsC" type="color" value="${o.color || COLORS[i % COLORS.length]}" style="height:34px;padding:2px"></div>${srow("Line width", "w", o.w || "1.8", [["1", "thin (1)"], ["1.8", "normal (1.8)"], ["2.5", "thick (2.5)"], ["3.5", "heavy (3.5)"]])}${srow("Line style", "dash", o.dash || "solid", [["solid", "solid"], ["dash", "dashed"], ["dot", "dotted"], ["dashdot", "dash-dot"]])}</div><div class="note">Applies to this trace in this graph${res.multi === "step" ? " (in a parameter sweep the steps keep their own colours; width and style apply)" : ""}.</div>`,
    buttons: [{ label: "Reset", act: () => { if (g.tstyle) delete g.tstyle[pid]; persist(); drawGraph(g.id); } }, { label: "Cancel" }, { label: "Apply", cls: "pri", act: () => { const k = readK(); (g.tstyle ||= {})[pid] = { color: $("#tsC", dlg).value, w: k.w, dash: k.dash }; persist(); drawGraph(g.id); } }] });
}
function uiOf(g, k) { g.ui ||= {}; const d = { lg: { open: true }, ro: { open: false }, ms: { open: false } }; return g.ui[k] ||= d[k]; }
function setGraphBusy(id, on) { const el = views.get(id); if (!el) return; const b = el.querySelector("[data-a=run]"); if (b) { b.disabled = on; b.textContent = on ? "Running…" : "▶ Run"; } }
function graphMeta(g) {
  const s = g.set, F = (v, u) => fmtEng(E(v), u, 4);
  const m = { ls: s.mode === "freq" ? `${F(s.fstart, "Hz")} → ${F(s.fstop, "Hz")} at ${s.lvl}${s.unit === "dBm" ? " dBm" : " V"}` : `${s.start} → ${s.stop}${s.unit === "dBm" ? " dBm" : " V"} at ${F(s.f0, "Hz")}`, op: "all nodes", dc: `${s.src}: ${s.start} → ${s.stop} · step ${s.step}`, tran: `0 → ${F(s.tstop, "s")}`, ac: `${F(s.fstart, "Hz")} → ${F(s.fstop, "Hz")} · ${s.ppd} pts/dec`, noise: `${F(s.fstart, "Hz")} → ${F(s.fstop, "Hz")}`, spec: (r => r && r.kind === "spec" && r.runs[0].plan ? `0 → ${fmtEng(r.runs[0].plan.fstop, "Hz", 4)} · Δf ${fmtEng(r.runs[0].plan.df, "Hz", 4)}${(p => (p.N ? ` · ${p.N} points at ${fmtEng(p.Fs, "Hz", 4)} = ${fmtEng(p.Tm, "s", 4)} from ${fmtEng(p.Ts, "s", 5)}` : "") + (p.win === "rect" ? "" : ` · ${(SPEC_W.find(w => w[0] === p.win) || ["", ""])[1]} window`))(r.runs[0].plan)}` : "FFT of a transient")(RES[g.id]) }[g.ana];
  return m + (g.multi && g.multi.mode === "step" ? " · sweep" : g.multi && g.multi.mode === "mc" ? ` · MC ×${g.multi.mc.n}` : "");
}
function styleOf(res, ti, ri, run) {
  if (!res.multi) return { color: COLORS[ti % COLORS.length], dash: [], w: 1.8, a: 1 };
  if (res.multi === "step") return { color: COLORS[ri % COLORS.length], dash: DASH[ti % DASH.length], w: 1.7, a: 1 };
  return { color: COLORS[ti % COLORS.length], dash: [], w: run.nominal ? 2.4 : 1, a: run.nominal ? 1 : 0.32 };
}
function sCol(run, v) {   // S_ij = V_i·√(Zj/Zi) − δij, from the run where port j is driven by a 2 V source behind Zj
  const [, i, j, ni, zi, zj] = v.split(":"), c = ni === "0" ? null : run.cols.get(`v(${ni})@${j}`) || null;
  if (ni !== "0" && !c) return null;
  const k = Math.sqrt(+zj / +zi), n = run.n, re = new Float64Array(n), im = new Float64Array(n);
  for (let t = 0; t < n; t++) { re[t] = (c ? c.re[t] : 0) * k - (i === j ? 1 : 0); im[t] = (c ? c.im[t] : 0) * k; }
  return { re, im };
}
function series(res, g, run, v) {
  if (v.startsWith("ls:")) { const c = run.cols.get(v); return c ? { y: c.re } : {}; }
  if (v.startsWith("nf:")) { const y = nfCol(run, v); return y ? { y } : {}; }
  const col = v.startsWith("s:") ? sCol(run, v) : run.cols.get(v); if (!col) return {};
  if (res.kind === "spec") return { y: specY(g, col.re, v.startsWith("i(")) };
  if (res.kind === "ac") {
    const r = res.refV && res.refV !== v && !v.startsWith("s:") ? run.cols.get(res.refV) : null, n = run.n, mag = new Float64Array(n), ph = new Float64Array(n), lin = g.disp === "mag";
    let prev = 0, off = 0;
    for (let i = 0; i < n; i++) {
      let re = col.re[i], im = col.im[i];
      if (r) { const d = r.re[i] ** 2 + r.im[i] ** 2 || 1e-300; const a = (re * r.re[i] + im * r.im[i]) / d, b = (im * r.re[i] - re * r.im[i]) / d; re = a; im = b; }
      mag[i] = lin ? Math.hypot(re, im) : 20 * Math.log10(Math.hypot(re, im) || 1e-30);
      let p = Math.atan2(im, re) * 180 / Math.PI;
      if (i) { while (p + off - prev > 180) off -= 360; while (p + off - prev < -180) off += 360; }
      ph[i] = p + off; prev = ph[i];
    }
    return { y: mag, y2: ph };
  }
  return { y: col.re };
}
function niceTicks(a, b, n = 6) { const span = b - a || Math.abs(a) || 1, raw = span / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p; const st = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p, t = []; for (let v = Math.ceil(a / st) * st; v <= b + st * 1e-9; v += st) t.push(Math.abs(v) < st * 1e-9 ? 0 : v); return t; }
function interp(xs, ys, x, logx) {
  const n = xs.length; if (!n) return NaN; if (xs.snap && n > 1) { const i = Math.round(x / (xs[1] - xs[0])); return i < 0 || i >= n ? NaN : ys[i]; } if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
  const t = logx ? (Math.log(x) - Math.log(xs[lo])) / (Math.log(xs[hi]) - Math.log(xs[lo])) : (x - xs[lo]) / (xs[hi] - xs[lo] || 1);
  return ys[lo] + (ys[hi] - ys[lo]) * t;
}
function idxRange(xs, pv) { const n = xs.length; let i0 = 0, i1 = n - 1; while (i0 < n - 1 && xs[i0 + 1] < pv.x0) i0++; while (i1 > 0 && xs[i1 - 1] > pv.x1) i1--; return [i0, i1]; }
function crossX(xs, ys, y, pv, logx) { if (xs.snap) return null; const [i0, i1] = idxRange(xs, pv); for (let i = Math.max(1, i0); i <= i1; i++) { const a = ys[i - 1], b = ys[i]; if ((a - y) * (b - y) <= 0 && a !== b) { const t = (y - a) / (b - a); return logx ? 10 ** (Math.log10(xs[i - 1]) + t * (Math.log10(xs[i]) - Math.log10(xs[i - 1]))) : xs[i - 1] + t * (xs[i] - xs[i - 1]); } } return null; }
const paneUnit = (pn, k, g, gm) => pn.key === "y2" ? "°" : k === "ac" ? (g.disp === "mag" ? "" : "dB") : /\((dB|dBm|dBc|dBV|dBA)\)/.test(pn.lab) ? /\((dB|dBm|dBc|dBV|dBA)\)/.exec(pn.lab)[1] : k === "noise" ? "V/√Hz" : ((gm.flat.find(s => inPane(pn, s.pid)) || gm.flat[0] || {}).u || "");
const yUnit = (res, g, s, key) => key === "y2" ? "°" : res.kind === "ac" ? (g.disp === "mag" ? (res.refV ? "" : "V") : "dB") : s.u;
const fmtY = (v, u) => /^dB/.test(u) ? `${v.toFixed(2)} ${u}` : u === "°" ? `${v.toFixed(1)}°` : fmtEng(v, u, 4);

function drawGraph(id) {
  const g = gById(id), el = views.get(id); if (!g || !el || !el.isConnected) return;
  g.cur ||= []; g.hidden ||= [];
  if (g.cur.some(c => c.fid)) dropFrozenMarkers(g, FROZEN[id]);
  el.querySelector(".gbar b").textContent = g.name; el.querySelector(".gbar .meta").textContent = graphMeta(g); el.querySelector(".gbar .ic").innerHTML = tabIcon(id);
  ["ro", "ms", "lg"].forEach(k => { const b = el.querySelector(`[data-a=${k}]`); b.setAttribute("aria-pressed", uiOf(g, k).open ? "true" : "false"); b.hidden = g.ana === "op"; });
  el.querySelector("[data-a=mk]").hidden = el.querySelector("[data-a=fit]").hidden = g.ana === "op";
  { const xb = el.querySelector("[data-a=xs]"), r0 = RES[id], kk = r0 && !r0.failed ? r0.kind : g.ana === "ls" ? (g.set.mode === "freq" ? "lsf" : g.set.unit === "dBm" ? "lspd" : "lspv") : g.ana;
    xb.hidden = !isLogX(kk); xb.textContent = g.ui && g.ui.xlin ? "X: Lin" : "X: Log"; xb.setAttribute("aria-pressed", g.ui && g.ui.xlin ? "true" : "false"); }
  const res = RES[id];
  if (g.ana === "op") return drawOp(g, el, res);
  el.querySelector(".pbox").style.display = ""; el.querySelector(".opwrap")?.remove();
  const cv = el.querySelector("canvas"), box = el.querySelector(".pbox"), empty = el.querySelector(".empty"), floats = el.querySelector(".floats");
  const W = box.clientWidth, H = box.clientHeight, dpr = window.devicePixelRatio || 1;
  const st = VS[id] || (VS[id] = { pview: null });
  el.querySelector(".stale").hidden = true;
  if (!res || res.failed) {
    const pr = g.ana === "noise" ? "" : traceMap(g).map.length ? "" : `<div>No probes chosen for this graph.</div>`;
    empty.style.display = "grid"; empty.innerHTML = res && res.failed ? `<div class="err">${esc(res.msg)}</div><div><button class="btn" data-a="set">Settings</button> <button class="btn pri" data-a="run">▶ Try again</button></div>` : `<div>${esc(ANA[g.ana])} · ${esc(graphMeta(g))}</div>${pr}<div><button class="btn" data-a="set">Settings</button> <button class="btn pri" data-a="run">▶ Run</button></div>`;
    cv.getContext("2d").clearRect(0, 0, cv.width, cv.height); floats.innerHTML = ""; st.geom = null; return;
  }
  empty.style.display = "none";
  checkStale(g);
  el.querySelector(".stale").hidden = !res.stale;
  const sb = el.querySelector("[data-a=split]"); sb.classList.toggle("on", !!g.split); el.querySelector("[data-a=clr]").disabled = !(FROZEN[id] || []).length; el.querySelector("[data-a=frz]").classList.toggle("on", !!(FROZEN[id] || []).length);
  if (!W || !H) return;
  plotCanvas(cv, W, H, dpr, g, res, st, livePal());
  drawFloats(g, res, st, floats, W, H);
}
const livePal = () => ({ ink: cssColor("--ink"), mut: cssColor("--mut"), grid: cssColor("--line"), panel: cssColor("--panel"), acc: cssColor("--acc") });
const PRINTPAL = { ink: "#14171c", mut: "#5d6573", grid: "#dfe3e9", panel: "#ffffff", acc: "#2459e0" };
function plotCanvas(cv, W, H, dpr, g, res, st, pal) {
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  if (pal === PRINTPAL) { c.fillStyle = "#fff"; c.fillRect(0, 0, W, H); }
  const ink = pal.ink, mut = pal.mut, gridC = pal.grid, panel = pal.panel, acc = pal.acc;
  const k = res.kind, logx = isLogX(k) && !(g.ui && g.ui.xlin), runs = res.runs;
  const X1 = Math.max(...runs.map(r => r.x[r.x.length - 1])), X0 = k === "spec" ? -0.012 * X1 : Math.min(...runs.map(r => r.x[0]));   // spectrum: a little room so the DC line is not hidden by the axis
  if (!st.pview) st.pview = { x0: X0, x1: X1 };
  const pv = st.pview;
  const has = (rs, m) => m.v.startsWith("s:") ? !!sCol(rs.runs[0], m.v) : m.v.startsWith("nf:") ? rs.runs[0].cols.has("inoise_spectrum") : rs.runs[0].cols.has(m.v);
  const maps = res.map.filter(m => has(res, m) && !g.hidden.includes(m.pid));
  const sty = (m, base) => { const o = (g.tstyle || {})[m.pid]; if (!o) return base; return { ...base, color: o.color && res.multi !== "step" ? o.color : base.color, w: o.w ? +o.w * (base.w / 1.8) : base.w, dash: o.dash ? DSTY[o.dash] : base.dash }; };
  const S = runs.map((run, ri) => maps.map(m => ({ ...m, ti: res.map.indexOf(m), ri, run, ...sty(m, styleOf(res, res.map.indexOf(m), ri, run)), ...series(res, g, run, m.v) })));
  const flat = S.flat(), disp = k === "ac" ? g.disp || "dbphase" : "";
  const ranges = runs.map(r => idxRange(r.x, pv)); flat.forEach(s => { s.rg = ranges[s.ri]; });
  const froz = [];
  (FROZEN[g.id] || []).forEach((fr, fi) => fr.res.runs.forEach(run => { if (fr.res.multi === "mc" && !run.nominal) return; fr.res.map.forEach(m => { if (g.hidden.includes(m.pid) || !has({ runs: [run] }, m)) return; const ti = res.map.findIndex(x => x.pid === m.pid), base = sty(m, styleOf(res, ti < 0 ? fi : ti, 0, { nominal: true }));
    froz.push({ ...m, label: `${m.label} (frozen ${fr.id})`, fid: fr.id, fri: fr.res.runs.indexOf(run), run, frozen: true, color: base.color, w: 1.3, a: 0.42, dash: [5, 4], rg: idxRange(run.x, pv), ...series(fr.res, g, run, m.v) }); }); }));
  const L = 74, R = 16, T = 12, B = 30;
  const pids = [...new Set(maps.map(m => m.pid))];
  const panes = g.split && pids.length > 1 ? (() => { const keys = k === "ac" && disp === "dbphase" ? ["y", "y2"] : ["y"], n = pids.length * keys.length, gap = 14, h = (H - T - B - gap * (n - 1)) / n, out = [];
      pids.forEach(pid => keys.forEach(key => { const m = maps.find(x => x.pid === pid), y0 = T + out.length * (h + gap); out.push({ y0, y1: y0 + h, key, pid, logy: k === "noise" && pid !== "nf", lab: key === "y2" ? `${m.label} phase (°)` : `${m.label}${k === "ac" ? (disp === "mag" ? "" : " (dB)") : m.u ? ` (${m.u})` : ""}` }); }));
      return out; })()
    : k === "ac" ? (disp === "dbphase" ? [{ y0: T, y1: T + (H - T - B) * 0.62 - 9, key: "y", lab: "Magnitude (dB)" }, { y0: T + (H - T - B) * 0.62 + 9, y1: H - B, key: "y2", lab: "Phase (°)" }] : [{ y0: T, y1: H - B, key: "y", lab: disp === "mag" ? (res.refV ? "Magnitude (V/V)" : "Magnitude (V)") : "Magnitude (dB)" }])
    : k.startsWith("ls") ? (() => {   // one pane per unit: gain dB · power dBm (or V) · harmonics dBc · phase °
      const grp = []; pids.forEach(pid => { const m = maps.find(x => x.pid === pid), u = m.u; let gg = grp.find(q => q.u === u); if (!gg) grp.push(gg = { u, pids: [] }); gg.pids.push(pid); });
      const LAB = { dB: "Gain (dB)", dBm: "Output power (dBm)", V: "Output voltage (V)", dBc: "Harmonics (dBc)", "°": "Phase (°)" }, gap = 14, wt = q => q.u === "dB" ? 1.4 : 1, tot = grp.reduce((a, q) => a + wt(q), 0), hh = H - T - B - gap * (grp.length - 1);
      let y = T; return grp.map(q => { const h = hh * wt(q) / tot, pn = { y0: y, y1: y + h, key: "y", pids: q.pids, lab: LAB[q.u] || q.u, logy: false }; y += h + gap; return pn; });
    })()
    : k === "noise" && pids.includes("nf") ? (pids.length === 1 ? [{ y0: T, y1: H - B, key: "y", pid: "nf", lab: "Noise figure (dB)", logy: false }]
      : [{ y0: T, y1: T + (H - T - B) * 0.45 - 9, key: "y", pid: "nf", lab: "Noise figure (dB)", logy: false }, { y0: T + (H - T - B) * 0.45 + 9, y1: H - B, key: "y", pids: pids.filter(p => p !== "nf"), lab: "Noise density (V/√Hz)", logy: true }])
    : k === "spec" ? [{ y0: T, y1: H - B, key: "y", lab: specDb(g) ? `Level (${[...new Set(maps.map(m => m.u))].join(" / ") || "dBm"})${(g.set.unit || "dBm") === "dBm" ? ` in ${fmtEng(E(g.set.rl) || 50, "Ω", 3)}` : ""}` : unitLab(maps).replace(")", g.set.unit === "Vrms" ? " rms)" : " peak)"), logy: false }]
    : [{ y0: T, y1: H - B, key: "y", lab: k === "noise" ? "Noise density (V/√Hz)" : unitLab(maps), logy: k === "noise" }];
  const fx = logx ? v => L + (Math.log10(v) - Math.log10(pv.x0)) / (Math.log10(pv.x1) - Math.log10(pv.x0)) * (W - L - R) : v => L + (v - pv.x0) / (pv.x1 - pv.x0 || 1) * (W - L - R);
  const ix = px => logx ? 10 ** (Math.log10(pv.x0) + (px - L) / (W - L - R) * (Math.log10(pv.x1) - Math.log10(pv.x0))) : pv.x0 + (px - L) / (W - L - R) * (pv.x1 - pv.x0);
  c.lineWidth = 1;
  const xt = logx ? (() => { const t = [], minor = []; for (let d = Math.floor(Math.log10(pv.x0)); d <= Math.ceil(Math.log10(pv.x1)); d++) for (let m = 1; m < 10; m++) { const v = m * 10 ** d; if (v >= pv.x0 * 0.999 && v <= pv.x1 * 1.001) (m === 1 ? t : minor).push(v); } return { t, minor }; })() : { t: niceTicks(pv.x0, pv.x1, Math.max(3, Math.floor((W - L) / 100))), minor: [] };
  panes.forEach(pn => {
    let lo = Infinity, hi = -Infinity;
    const fl = flat.filter(s => inPane(pn, s.pid)), fz = froz.filter(s => inPane(pn, s.pid));
    [...fl, ...fz].forEach(s => { const ys = s[pn.key]; if (!ys) return; const [i0, i1] = s.rg; for (let i = i0; i <= i1; i++) { let v = ys[i]; if (pn.logy) { if (!(v > 0)) continue; v = Math.log10(v); } if (isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } } });
    if (!isFinite(lo)) { lo = 0; hi = 1; }
    if (k === "spec") { if (specDb(g)) lo = Math.max(lo, hi - specDyn(g)); else lo = 0; if (hi - lo < 1e-15) hi = lo + 1; if (g.set.lab !== "") hi += (hi - lo) * .07; }
    if (hi - lo < 1e-12) { const d = pn.logy ? 0.5 : Math.abs(hi) * 0.1 || 1; lo -= d; hi += d; }
    const pad = (hi - lo) * 0.08; if (k !== "spec" || specDb(g)) lo -= pad; hi += pad;
    if (pn.logy) { lo = Math.floor(lo * 4) / 4; hi = Math.ceil(hi * 4) / 4; }
    pn.pk = paneKey(pn); const yz = st.yv && st.yv[pn.pk]; if (yz) { lo = yz[0]; hi = yz[1]; }   // box zoom
    pn.lo = lo; pn.hi = hi;
    pn.fy = v => { if (pn.logy) v = Math.log10(v); return pn.y1 - (v - lo) / (hi - lo) * (pn.y1 - pn.y0); };
    pn.iy = py => { const v = lo + (pn.y1 - py) / (pn.y1 - pn.y0) * (hi - lo); return pn.logy ? 10 ** v : v; };
    c.strokeStyle = gridC; c.beginPath(); xt.t.forEach(v => { const x = Math.round(fx(v)) + .5; c.moveTo(x, pn.y0); c.lineTo(x, pn.y1); }); c.stroke();
    c.globalAlpha = .45; c.beginPath(); xt.minor.forEach(v => { const x = Math.round(fx(v)) + .5; c.moveTo(x, pn.y0); c.lineTo(x, pn.y1); }); c.stroke(); c.globalAlpha = 1;
    const yt = pn.logy ? (() => { const t = []; for (let d = Math.ceil(lo); d <= Math.floor(hi); d++) t.push(10 ** d); if (t.length < 2) for (let d = Math.floor(lo); d <= Math.ceil(hi); d++) [2, 5].forEach(m => { const v = m * 10 ** d, l = Math.log10(v); if (l > lo && l < hi) t.push(v); }); return t.sort((a, b) => a - b); })() : niceTicks(lo, hi, Math.max(2, Math.floor((pn.y1 - pn.y0) / 36)));
    c.font = FONT; c.fillStyle = ink; c.globalAlpha = .85; c.textAlign = "right"; c.textBaseline = "middle";
    c.beginPath(); yt.forEach(v => { const y = Math.round(pn.fy(v)) + .5; if (y < pn.y0 - 1 || y > pn.y1 + 1) return; c.moveTo(L, y); c.lineTo(W - R, y); c.fillText(pn.key === "y2" || /dB/.test(pn.lab) ? (+v.toFixed(2)) + "" : fmtEng(v, "", 3), L - 8, y); }); c.strokeStyle = gridC; c.globalAlpha = 1; c.stroke();
    c.strokeStyle = mut; c.globalAlpha = .7; c.strokeRect(L + .5, pn.y0 + .5, W - L - R - 1, pn.y1 - pn.y0 - 1); c.globalAlpha = 1;
    c.save(); c.translate(16, (pn.y0 + pn.y1) / 2); c.rotate(-Math.PI / 2); c.textAlign = "center"; c.font = FONTB; c.fillStyle = ink; c.fillText(pn.lab, 0, 0); c.restore();
    c.save(); c.beginPath(); c.rect(L, pn.y0, W - L - R, pn.y1 - pn.y0); c.clip();
    const order = [...fz, ...(res.multi === "mc" ? [...fl].sort((a, b) => (a.run.nominal ? 1 : 0) - (b.run.nominal ? 1 : 0)) : fl)];
    if (k === "spec") drawSpec(c, order, pn, { fx, pv, g, L, R, W, ink, panel, flat: fl, res });
    else order.forEach(s => { const ys = s[pn.key]; if (!ys) return; const xs = s.run.x, [i0, i1] = s.rg; c.strokeStyle = s.color; c.lineWidth = s.w; c.globalAlpha = s.a; c.setLineDash(s.dash); c.beginPath(); let started = false; for (let i = Math.max(0, i0 - 1); i <= Math.min(xs.length - 1, i1 + 1); i++) { const v = ys[i]; if (pn.logy && !(v > 0)) continue; const X = fx(xs[i]), Y = pn.fy(v); if (!started) { c.moveTo(X, Y); started = true; } else c.lineTo(X, Y); } c.stroke(); });
    c.globalAlpha = 1; c.setLineDash([]); c.restore();
  });
  c.font = FONT; c.fillStyle = ink; c.globalAlpha = .85; c.textAlign = "center"; c.textBaseline = "top";
  const xl = logx && xt.t.length < 3 ? [...xt.t, ...xt.minor].sort((a, b) => a - b) : xt.t;   // zoomed inside a decade: label the minor ticks too
  let lastX = -1e9; xl.forEach(v => { let x = fx(v); const t = fmtX(v, k).replace(" ", " "), hw = c.measureText(t).width / 2; x = Math.min(Math.max(x, L + hw - 8), W - hw - 2); if (x - lastX < Math.max(62, hw * 2 + 14)) return; lastX = x; c.fillText(t, x, H - B + 7); });
  c.globalAlpha = 1;
  if (st.sel2) { const z = st.sel2, pn = panes[z.pi] || panes[0], x0 = Math.max(L, Math.min(z.a, z.b)), x1 = Math.min(W - R, Math.max(z.a, z.b)), y0 = Math.max(pn.y0, Math.min(z.ya, z.yb)), y1 = Math.min(pn.y1, Math.max(z.ya, z.yb));
    c.fillStyle = acc; c.globalAlpha = .1; c.fillRect(x0, y0, x1 - x0, y1 - y0); c.globalAlpha = .9; c.strokeStyle = acc; c.lineWidth = 1; c.setLineDash([4, 3]); c.strokeRect(Math.round(x0) + .5, Math.round(y0) + .5, Math.round(x1 - x0), Math.round(y1 - y0)); c.setLineDash([]); c.globalAlpha = 1; }
  st.geom = { fx, ix, L, R, W, H, T, B, X0, X1, logx, panes, S, flat, froz, k };
  drawCursors(c, g, res, st, { ink, panel, acc });
  drawPeek(c, g, res, st, { ink, panel, acc });
}
// spectral lines as stems (several traces side by side), a windowed spectrum as a curve; the strongest lines get their value written on them
function drawSpec(c, order, pn, o) {
  const { fx, pv, g } = o, live = order.filter(s => !s.frozen), nT = live.length; let k = 0;
  order.forEach(s => { const y = s.y, xs = s.run.x; if (!y) return; const off = s.frozen || s.run.coh === false ? 0 : (k++ - (nT - 1) / 2) * Math.min(4, 24 / nT), [i0, i1] = s.rg; s.xoff = off;
    c.strokeStyle = c.fillStyle = s.color; c.globalAlpha = s.a; c.setLineDash(s.frozen ? s.dash : []);
    if (s.run.coh === false) { c.lineWidth = s.w; c.beginPath(); let on = false; for (let i = i0; i <= i1; i++) { if (!isFinite(y[i])) continue; const X = fx(xs[i]), Y = Math.min(pn.fy(y[i]), pn.y1 + 50); if (on) c.lineTo(X, Y); else c.moveTo(X, Y); on = true; } c.stroke(); return; }
    c.lineWidth = s.frozen ? 1.4 : Math.max(1.6, s.w + .4); c.beginPath(); const tops = [];
    for (let i = i0; i <= i1; i++) { if (!isFinite(y[i]) || y[i] < pn.lo || (pn.lo === 0 && y[i] < pn.hi * 1e-4)) continue; const X = fx(xs[i]) + off; if (xs[i] < pv.x0 || xs[i] > pv.x1) continue; const Y = pn.fy(y[i]); c.moveTo(X, pn.y1); c.lineTo(X, Y); if (tops.length < 400) tops.push([X, Y]); }
    c.stroke(); c.setLineDash([]); tops.forEach(([X, Y]) => { c.beginPath(); c.arc(X, Y, s.frozen ? 2 : 3, 0, 7); c.fill(); }); });
  c.globalAlpha = 1; c.setLineDash([]);
  if (g.set.lab === "") return;
  const boxes = [], cand = o.flat.filter(s => !(o.res.multi === "mc" && !s.run.nominal)).flatMap(s => specPeaks(s, pv, g, 14).map(q => ({ ...q, s }))).sort((a, b) => b.y - a.y);
  c.font = "600 11.5px 'IBM Plex Sans', system-ui, sans-serif"; c.textAlign = "center"; c.textBaseline = "bottom";
  const hit = b => boxes.some(z => b[0] < z[2] && b[2] > z[0] && b[1] < z[3] && b[3] > z[1]);
  cand.forEach(q => { if (boxes.length >= 24) return; const l1 = fmtEng(q.x, "Hz", 4), l2 = fmtY(q.y, q.s.u), w = Math.max(c.measureText(l1).width, c.measureText(l2).width) + 6, x0 = fx(q.x) + (q.s.xoff || 0), top = pn.fy(q.y); if (top < pn.y0 || top > pn.y1) return;
    const cl = x => Math.max(o.L + w / 2 + 2, Math.min(o.W - o.R - w / 2 - 2, x));
    for (const [X, Y] of [[cl(x0), top - 6], [x0 + w / 2 + 7, top + 24], [x0 - w / 2 - 7, top + 24]]) {   // above the line, else to its right or left
      const b = [X - w / 2, Y - 27, X + w / 2, Y]; if (b[0] < o.L || b[2] > o.W - o.R || b[1] < pn.y0 || b[3] > pn.y1 || hit(b)) continue; boxes.push(b);
      c.globalAlpha = .82; c.fillStyle = o.panel; c.fillRect(b[0], b[1], w, 27); c.globalAlpha = 1; c.fillStyle = o.ink; c.fillText(l1, X, Y - 13); c.fillStyle = q.s.color; c.fillText(l2, X, Y); return; } });
}
const unitLab = maps => { const us = [...new Set(maps.map(m => m.u))]; return us.length === 1 ? (us[0] === "V" ? "Voltage (V)" : "Current (A)") : "Voltage / current"; };

// ---------------- markers & cursors
const curNext = (g, t) => { const pre = { pt: "m", v: "c", h: "h" }[t]; let i = 1; while (g.cur.some(c => c.id === pre + i)) i++; return pre + i; };
function markerMenu(anchor, g) {
  const st = VS[g.id];
  openMenu(anchor, [
    { label: "Point marker on a trace", sub: "click the trace", act: () => setPlacing(g, "pt") },
    { label: "Vertical cursor (X)", sub: "click the graph", act: () => setPlacing(g, "v") },
    { label: "Horizontal cursor (Y)", sub: "click the graph", act: () => setPlacing(g, "h") },
    { sep: 1 },
    { label: "Point marker at a value…", act: () => addExact(g, "pt") }, { label: "Vertical cursor at a value…", act: () => addExact(g, "v") }, { label: "Horizontal cursor at a value…", act: () => addExact(g, "h") },
    { sep: 1 },
    { label: "Delete selected", sub: "Del", act: () => delCursor(g, st && st.selCur), dis: !(st && st.selCur) },
    { label: "Delete all markers & cursors", act: () => { g.cur = []; persist(); drawGraph(g.id); }, dis: !g.cur.length },
    { sep: 1 },
    { head: "Drag a marker or cursor to move it · right-click it for options · the Readout window lists every value." }
  ]);
}
function addExact(g, t) {
  const st = VS[g.id], res = RES[g.id]; if (!res || res.failed || !st || !st.geom) { toast("Run the graph first, then add markers."); return; }
  const gm = st.geom, s = gm.flat.find(x => x.ri === 0), pn = gm.panes[0];
  const cur = { id: curNext(g, t), t, x: t === "h" ? 0 : (gm.logx ? Math.sqrt(st.pview.x0 * st.pview.x1) : (st.pview.x0 + st.pview.x1) / 2) };
  if (t === "pt") { if (!s) { toast("No trace to put a marker on."); return; } cur.pid = s.pid; cur.key = paneFor(gm, "y", s.pid).key; cur.att = true; }
  if (t === "v") cur.att = false;
  if (t === "h") { cur.key = pn.key; if (pn.pid || pn.pids) cur.pp = pn.pid || pn.pids[0]; cur.y = pn.iy((pn.y0 + pn.y1) / 2); }
  g.cur.push(cur); if (t !== "pt" && !uiOf(g, "ro").open) uiOf(g, "ro").open = true; st.selCur = cur.id; persist(); drawGraph(g.id);
  cursorPosDialog(g, cur);
}
function setPlacing(g, t) {
  if (!RES[g.id] || RES[g.id].failed) { toast("Run the graph first, then add markers."); return; }
  const st = VS[g.id] || (VS[g.id] = {}); st.placing = t;
  const el = views.get(g.id); el && el.querySelector(".pbox").classList.add("placing");
  hintEl.textContent = { pt: "Click on a trace to drop a point marker · Esc: cancel", v: "Click on the graph to drop a vertical cursor · Esc: cancel", h: "Click on the graph to drop a horizontal cursor · Esc: cancel" }[t];
}
function endPlacing(g) { const st = VS[g.id]; if (st) st.placing = null; const el = views.get(g.id); el && el.querySelector(".pbox").classList.remove("placing"); setHint(); }
function delCursor(g, cid) { if (!cid) return; g.cur = g.cur.filter(c => c.id !== cid); if (VS[g.id]) VS[g.id].selCur = null; persist(); drawGraph(g.id); }
function paneOfY(gm, y) { return gm.panes.find(p => y >= p.y0 - 4 && y <= p.y1 + 4) || gm.panes[0]; }
function nearestTrace(gm, x, y, pn) {
  let best = null, bd = Infinity;
  [...gm.flat, ...(gm.froz || []).filter(s => !s.fri).map(s => ({ ...s, ri: 0 }))].forEach(s => { if (!inPane(pn, s.pid)) return; if (s.ri !== 0 && !(gm.S.length > 1 && s.run.nominal)) { if (s.ri !== 0) return; } const ys = s[pn.key]; if (!ys) return; const sX = gm.k === "spec" ? specSnap(gm, gm.ix(x), [s]) : gm.ix(x), v = interp(s.run.x, ys, sX, gm.logx); if (!isFinite(v) || (pn.logy && !(v > 0))) return; const d = Math.abs(Math.min(pn.fy(v), pn.y1) - y) + (gm.k === "spec" ? Math.abs(gm.fx(sX) + (s.xoff || 0) - x) : 0); if (d < bd) { bd = d; best = s; } });
  return best;
}
function traceFor(gm, cur) { return cur.fid ? (gm.froz || []).find(s => s.fid === cur.fid && s.pid === cur.pid && !s.fri) || null : gm.flat.find(s => s.pid === cur.pid && s.ri === 0) || null; }
// every trace a point marker can sit on: live traces, then frozen ones; value "fid|pid"
function markerTraces(gm) { const out = [], seen = new Set(); [...gm.flat.filter(s => !s.ri), ...(gm.froz || []).filter(s => !s.fri)].forEach(s => { const k = (s.fid || "") + "|" + s.pid; if (seen.has(k)) return; seen.add(k); out.push([k, s.label, s]); }); return out; }
const setMarkerTrace = (cur, key) => { const [fid, pid] = key.split("|"); cur.pid = pid; if (fid) cur.fid = fid; else delete cur.fid; };
const inPane = (pn, pid) => pn.pids ? pn.pids.includes(pid) : !pn.pid || pn.pid === pid;
function paneFor(gm, key, pid) { key = key || "y"; return gm.panes.find(p => p.key === key && inPane(p, pid)) || gm.panes.find(p => p.key === key) || gm.panes[0]; }
function ptPos(gm, cur) {
  const s = traceFor(gm, cur); if (!s) return null;
  const pn = paneFor(gm, cur.key, cur.pid); const ys = s[pn.key]; if (!ys) return null;
  const v = interp(s.run.x, ys, cur.x, gm.logx); if (!isFinite(v)) return null;
  return { X: gm.fx(cur.x) + (s.xoff || 0), Y: pn.fy(v), v, s, pn };
}
function rrect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
// value box of a marker; off = [dx, dy] (pixels from the marker point) when the user has dragged it — then a leader line follows it
function tagBox(c, x, y, lines, col, panel, W, H, ink, off) {
  c.font = FONT; const w = Math.max(...lines.map(l => c.measureText(l).width)) + 14, h = lines.length * 16 + 8;
  let bx = x + 10, by = y - h - 10; if (bx + w > W - 4) bx = x - w - 10; if (by < 4) by = y + 10; if (by + h > H - 4) by = H - h - 4;
  if (off) {
    bx = Math.max(2, Math.min(W - w - 2, x + off[0])); by = Math.max(2, Math.min(H - h - 2, y + off[1]));
    const px = Math.max(bx, Math.min(bx + w, x)), py = Math.max(by, Math.min(by + h, y));
    if (Math.hypot(px - x, py - y) > 4) { c.strokeStyle = col; c.lineWidth = 1.1; c.setLineDash([]); c.beginPath(); c.moveTo(x, y); c.lineTo(px, py); c.stroke(); c.fillStyle = col; c.beginPath(); c.arc(px, py, 2, 0, 7); c.fill(); }
  }
  c.fillStyle = panel; c.globalAlpha = .94; rrect(c, bx, by, w, h, 5); c.fill(); c.globalAlpha = 1; c.strokeStyle = col; c.lineWidth = 1.2; rrect(c, bx, by, w, h, 5); c.stroke();
  c.textAlign = "left"; c.textBaseline = "top"; lines.forEach((l, i) => { c.fillStyle = i === 0 ? col : ink; c.font = i === 0 ? FONTB : FONT; c.fillText(l, bx + 7, by + 5 + i * 16); });
  return { x: bx, y: by, w, h, ax: x, ay: y };
}
function drawPeek(c, g, res, st, col) {
  const gm = st.geom, pk = st.peek; if (!pk || !gm) return;
  const pn = gm.panes[pk.pi] || gm.panes[0];  let X = gm.ix(pk.x), pkx = pk.x;
  const s = pk.fid ? (gm.froz || []).find(q => q.fid === pk.fid && q.pid === pk.pid && !q.fri) : gm.flat.find(q => q.pid === pk.pid && (q.ri === 0 || (gm.S.length > 1 && q.run.nominal))) || gm.flat.find(q => q.pid === pk.pid);
  c.save(); c.strokeStyle = col.ink; c.globalAlpha = .45; c.lineWidth = 1; c.setLineDash([3, 3]);
  c.beginPath(); c.moveTo(Math.round(pk.x) + .5, gm.panes[0].y0); c.lineTo(Math.round(pk.x) + .5, gm.panes[gm.panes.length - 1].y1); c.stroke(); c.restore();
  if (!s || !s[pn.key]) return;
  if (gm.k === "spec") { X = specSnap(gm, X, [s]); pkx = gm.fx(X) + (s.xoff || 0); }
  const v = interp(s.run.x, s[pn.key], X, gm.logx); if (!isFinite(v)) return;
  const Y = Math.min(pn.fy(v), pn.y1);
  c.save(); c.setLineDash([]); c.fillStyle = s.color; c.strokeStyle = col.panel; c.lineWidth = 2; c.beginPath(); c.arc(pkx, Y, 4.5, 0, 7); c.fill(); c.stroke();
  c.globalAlpha = .45; c.strokeStyle = s.color; c.lineWidth = 1; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(gm.L, Math.round(Y) + .5); c.lineTo(gm.W - gm.R, Math.round(Y) + .5); c.stroke(); c.restore();
  tagBox(c, pkx, Y, [`${s.label}${s.run.label && gm.S.length > 1 ? " · " + s.run.label : ""}`, fmtX(X, res.kind), fmtY(v, yUnit(res, g, s, pn.key))], s.color, col.panel, gm.W, gm.H, col.ink);
}
function drawCursors(c, g, res, st, col) {
  const gm = st.geom, k = res.kind; st.tags = {};
  g.cur.forEach(cur => {
    const selc = st.selCur === cur.id, colr = selc ? col.acc : col.ink;
    if (cur.t === "v") {
      if (cur.x < st.pview.x0 || cur.x > st.pview.x1) return; const X = Math.round(gm.fx(cur.x)) + .5;
      c.strokeStyle = colr; c.lineWidth = selc ? 1.6 : 1.1; c.setLineDash([5, 4]); c.beginPath(); c.moveTo(X, gm.panes[0].y0); c.lineTo(X, gm.panes[gm.panes.length - 1].y1); c.stroke(); c.setLineDash([]);
      c.font = FONTB; const lbl = `${cur.id}  ${fmtX(cur.x, k)}`, w = c.measureText(lbl).width + 10;
      c.fillStyle = colr; rrect(c, Math.min(X - w / 2, gm.W - gm.R - w), gm.H - gm.B + 4, w, 18, 4); c.fill(); c.fillStyle = col.panel; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(lbl, Math.min(X, gm.W - gm.R - w / 2), gm.H - gm.B + 13);
      gm.flat.forEach(s => { if (res.multi === "mc" && !s.run.nominal) return; gm.panes.forEach(pn => { if (!inPane(pn, s.pid)) return; const ys = s[pn.key]; if (!ys) return; const v = interp(s.run.x, ys, cur.x, gm.logx); if (!isFinite(v) || (pn.logy && !(v > 0))) return; c.fillStyle = s.color; c.beginPath(); c.arc(X, pn.fy(v), 3.2, 0, 7); c.fill(); }); });
      if (cur.att) { const lines = [cur.id, ...gm.flat.filter(s => !(res.multi === "mc" && !s.run.nominal)).slice(0, 8).map(s => `${res.multi === "step" ? s.run.label + " · " : ""}${s.label}: ${fmtY(interp(s.run.x, s.y, cur.x, gm.logx), yUnit(res, g, s, "y"))}`)]; st.tags[cur.id] = tagBox(c, X, gm.panes[0].y0 + 24 + lines.length * 16, lines, colr, col.panel, gm.W, gm.H, col.ink, cur.to); }
    }
    if (cur.t === "h") {
      const pn = paneFor(gm, cur.key, cur.pp); if (pn.logy && !(cur.y > 0)) return; const Y = Math.round(pn.fy(cur.y)) + .5; if (Y < pn.y0 || Y > pn.y1) return;
      c.strokeStyle = colr; c.lineWidth = selc ? 1.6 : 1.1; c.setLineDash([5, 4]); c.beginPath(); c.moveTo(gm.L, Y); c.lineTo(gm.W - gm.R, Y); c.stroke(); c.setLineDash([]);
      const u = paneUnit(pn, k, g, gm);
      c.font = FONTB; const lbl = `${cur.id}  ${fmtY(cur.y, u)}`, w = c.measureText(lbl).width + 10;
      c.fillStyle = colr; rrect(c, gm.W - gm.R - w - 2, Y - 20, w, 17, 4); c.fill(); c.fillStyle = col.panel; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(lbl, gm.W - gm.R - w / 2 - 2, Y - 11.5);
      if (cur.att !== false) gm.flat.forEach(s => { if (res.multi === "mc" && !s.run.nominal) return; if (!inPane(pn, s.pid)) return; const ys = s[pn.key]; if (!ys) return; const x = crossX(s.run.x, ys, cur.y, st.pview, gm.logx); if (x === null) return; const X = gm.fx(x); c.strokeStyle = s.color; c.lineWidth = 1.5; c.beginPath(); c.moveTo(X - 5, Y - 5); c.lineTo(X + 5, Y + 5); c.moveTo(X - 5, Y + 5); c.lineTo(X + 5, Y - 5); c.stroke(); });
    }
    if (cur.t === "pt") {
      const p = ptPos(gm, cur); if (!p || cur.x < st.pview.x0 || cur.x > st.pview.x1) return;
      c.fillStyle = p.s.color; c.strokeStyle = colr; c.lineWidth = 1.4; c.beginPath(); c.moveTo(p.X, p.Y - 7); c.lineTo(p.X + 6, p.Y); c.lineTo(p.X, p.Y + 7); c.lineTo(p.X - 6, p.Y); c.closePath(); c.fill(); c.stroke();
      if (cur.att !== false) st.tags[cur.id] = tagBox(c, p.X, p.Y, [`${cur.id} · ${p.s.label}`, fmtX(cur.x, k), fmtY(p.v, yUnit(res, g, p.s, p.pn.key))], selc ? col.acc : p.s.color, col.panel, gm.W, gm.H, col.ink, cur.to);
    }
  });
}
function hitTag(g, st, x, y) {
  if (!st.tags) return null;
  for (const cur of [...g.cur].reverse()) { const b = st.tags[cur.id]; if (b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return { cur, b }; }
  return null;
}
function hitCursor(g, st, x, y) {
  const gm = st.geom; if (!gm) return null;
  for (const cur of [...g.cur].reverse()) {
    if (cur.t === "pt") { const p = ptPos(gm, cur); if (p && Math.hypot(p.X - x, p.Y - y) < 9) return cur; }
    if (cur.t === "v" && Math.abs(gm.fx(cur.x) - x) < 6 && y >= gm.panes[0].y0 && y <= gm.H - gm.B + 22) return cur;
    if (cur.t === "h") { const pn = paneFor(gm, cur.key, cur.pp); if (Math.abs(pn.fy(cur.y) - y) < 6 && x >= gm.L && x <= gm.W) return cur; }
  }
  return null;
}
// fit: full X range and automatic Y in every pane
function fitGraph(id) { const st = VS[id] ||= {}; st.pview = null; st.yv = null; st.sel2 = null; drawGraph(id); }
const paneKey = pn => pn.key + "|" + (pn.pid || (pn.pids || []).join(","));
function bindPlot(el, id) {
  const cv = el.querySelector("canvas"); let pd = null;
  cv.addEventListener("contextmenu", e => e.preventDefault());
  cv.title = "Left: hold to read the trace value · Middle-drag: pan · Right-drag: zoom box · Right-click: fit · Wheel: zoom X · Shift+wheel: pan X · Double-click: fit";
  cv.addEventListener("mousedown", e => { if (e.button === 1) e.preventDefault(); });   // no browser autoscroll on the middle button
  cv.addEventListener("auxclick", e => { if (e.button === 1) e.preventDefault(); });
  cv.addEventListener("pointercancel", () => { const st = VS[id]; pd = null; if (st && (st.peek || st.sel2)) { st.peek = null; st.sel2 = null; drawGraph(id); } });
  cv.addEventListener("pointerdown", e => {
    const g = gById(id), st = VS[id]; if (!st || !st.geom) return;
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, gm = st.geom;
    if (e.button === 1) {   // middle: drag to pan — X for all panes, Y for the pane under the mouse
      e.preventDefault(); if (!st.pview) return; const pn = paneOfY(gm, y);
      cv.setPointerCapture(e.pointerId); cv.style.cursor = "grabbing";
      pd = { pan: true, x, y, pv: { ...st.pview }, pn: pn ? { pk: pn.pk, lo: pn.lo, hi: pn.hi, h: pn.y1 - pn.y0 } : null }; return;
    }
    if (e.button === 2) {   // right: marker menu on a marker; elsewhere drag a box to zoom, or click to fit
      const ht = hitTag(g, st, x, y), cur = ht ? ht.cur : hitCursor(g, st, x, y);
      if (cur) { st.selCur = cur.id; drawGraph(id); cursorMenu(g, cur, e.clientX, e.clientY); return; }
      if (st.placing) endPlacing(g);
      cv.setPointerCapture(e.pointerId); pd = { x, y, zoom: true, pi: gm.panes.indexOf(paneOfY(gm, y)) }; return;
    }
    if (st.placing) {
      if (x < gm.L || x > gm.W - gm.R) return;
      const pn = paneOfY(gm, y), t = st.placing, cur = { id: curNext(g, t), t, x: gm.ix(x) };
      if (t === "h") { cur.y = pn.iy(y); cur.key = pn.key; if (pn.pid || pn.pids) cur.pp = pn.pid || pn.pids[0]; }
      if (t === "pt") { const s = nearestTrace(gm, x, y, pn); if (!s) { toast("No trace here."); return; } cur.pid = s.pid; if (s.fid) cur.fid = s.fid; cur.key = pn.key; cur.att = true; }
      if (t === "v") cur.att = false;
      if (t !== "h") cur.x = specSnap(gm, cur.x, t === "pt" ? [traceFor(gm, cur)].filter(Boolean) : gm.flat);
      g.cur.push(cur); st.selCur = cur.id; endPlacing(g);
      if (g.cur.length === 1 && !uiOf(g, "ro").open && t !== "pt") uiOf(g, "ro").open = true;
      persist(); drawGraph(id); return;
    }
    cv.setPointerCapture(e.pointerId);
    const ht = hitTag(g, st, x, y);
    if (ht) { st.selCur = ht.cur.id; pd = { tag: ht.cur, x, y, ox: ht.b.x - ht.b.ax, oy: ht.b.y - ht.b.ay }; drawGraph(id); return; }
    const cur = hitCursor(g, st, x, y);
    if (cur) { st.selCur = cur.id; pd = { cur, x, y }; drawGraph(id); return; }
    // left on the plot: read the value of the trace under the mouse while the button is held (AWR style)
    if (st.selCur) st.selCur = null;
    const pn = paneOfY(gm, y), s = x >= gm.L && x <= gm.W - gm.R ? nearestTrace(gm, x, y, pn) : null;
    st.peek = s ? { x, pi: gm.panes.indexOf(pn), pid: s.pid, fid: s.fid || null } : null; pd = { peek: true }; drawGraph(id);
  });
  cv.addEventListener("pointermove", e => {
    const st = VS[id]; if (!st || !st.geom) return; const g = gById(id);
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, gm = st.geom;
    if (pd && pd.tag) { pd.tag.to = [Math.round(pd.ox + x - pd.x), Math.round(pd.oy + y - pd.y)]; pd.moved = true; drawGraph(id); return; }
    if (!pd) { const cur = hitCursor(g, st, x, y); cv.style.cursor = st.placing ? "copy" : hitTag(g, st, x, y) ? "move" : cur ? (cur.t === "h" ? "ns-resize" : "ew-resize") : "crosshair"; return; }
    if (pd.pan) {
      const w = gm.W - gm.R - gm.L, fx = (x - pd.x) / w, a = pd.pv.x0, b = pd.pv.x1;
      if (gm.logx) { const la = Math.log10(a), lb = Math.log10(b); let d = -fx * (lb - la); d = Math.max(Math.log10(gm.X0) - la, Math.min(Math.log10(gm.X1) - lb, d)); st.pview = { x0: 10 ** (la + d), x1: 10 ** (lb + d) }; }
      else { let d = -fx * (b - a); d = Math.max(gm.X0 - a, Math.min(gm.X1 - b, d)); st.pview = { x0: a + d, x1: b + d }; }
      if (pd.pn && pd.pn.pk) { const dy = (y - pd.y) / pd.pn.h * (pd.pn.hi - pd.pn.lo); (st.yv ||= {})[pd.pn.pk] = [pd.pn.lo + dy, pd.pn.hi + dy]; }
      drawGraph(id); return;
    }
    if (pd.cur) { const cu = pd.cur; if (cu.t === "h") { const pn = paneFor(gm, cu.key, cu.pp); cu.y = pn.iy(Math.max(pn.y0, Math.min(pn.y1, y))); } else cu.x = specSnap(gm, gm.ix(Math.max(gm.L, Math.min(gm.W - gm.R, x))), cu.t === "pt" ? [traceFor(gm, cu)].filter(Boolean) : gm.flat); pd.moved = true; drawGraph(id); return; }
    if (pd.peek) { if (st.peek) { st.peek.x = Math.max(gm.L, Math.min(gm.W - gm.R, x)); drawGraph(id); } return; }
    if (pd.zoom && (Math.abs(x - pd.x) > 4 || Math.abs(y - pd.y) > 4 || st.sel2)) { st.sel2 = { a: pd.x, b: x, ya: pd.y, yb: y, pi: pd.pi }; drawGraph(id); }
  });
  cv.addEventListener("pointerup", () => {
    const st = VS[id]; if (!pd || !st || !st.geom) { pd = null; return; } const gm = st.geom, d = pd; pd = null;
    if (d.pan) { cv.style.cursor = "crosshair"; return; }
    if (d.cur || d.tag) { if (d.moved) persist(); return; }
    if (d.peek) { st.peek = null; drawGraph(id); return; }
    if (d.zoom && !st.sel2) { fitGraph(id); return; }   // right click without dragging: fit
    if (st.sel2) {   // box zoom: X for every pane, Y for the pane the box was drawn in
      const z = st.sel2, pn = gm.panes[z.pi] || gm.panes[0], a = Math.max(gm.L, Math.min(z.a, z.b)), b = Math.min(gm.W - gm.R, Math.max(z.a, z.b)), ya = Math.max(pn.y0, Math.min(z.ya, z.yb)), yb = Math.min(pn.y1, Math.max(z.ya, z.yb)); st.sel2 = null;
      const inv = py => pn.lo + (pn.y1 - py) / (pn.y1 - pn.y0) * (pn.hi - pn.lo);
      if (b - a > 6) st.pview = { x0: gm.ix(a), x1: gm.ix(b) };
      if (yb - ya > 6) { (st.yv ||= {})[pn.pk] = [inv(yb), inv(ya)]; }
      drawGraph(id);
    }
  });
  cv.addEventListener("dblclick", e => { const st = VS[id]; if (!st) return; const g = gById(id), r = cv.getBoundingClientRect(), ht = st.geom && hitTag(g, st, e.clientX - r.left, e.clientY - r.top), cur = ht ? ht.cur : st.geom && hitCursor(g, st, e.clientX - r.left, e.clientY - r.top); if (cur) { cursorPosDialog(g, cur); return; } fitGraph(id); });
  cv.addEventListener("wheel", e => {
    const st = VS[id]; if (!st || !st.geom) return; e.preventDefault();
    if (e.shiftKey) {   // Shift + wheel: pan X by 10 % of the visible span per notch
      const gm = st.geom, a = st.pview.x0, b = st.pview.x1, d = wheelPx(e, e.deltaX || e.deltaY), fx = Math.sign(d) * Math.min(Math.abs(d) / 100, 3) * 0.1;
      if (gm.logx) { const la = Math.log10(a), lb = Math.log10(b); let s = fx * (lb - la); s = Math.max(Math.log10(gm.X0) - la, Math.min(Math.log10(gm.X1) - lb, s)); st.pview = { x0: 10 ** (la + s), x1: 10 ** (lb + s) }; }
      else { let s = fx * (b - a); s = Math.max(gm.X0 - a, Math.min(gm.X1 - b, s)); st.pview = { x0: a + s, x1: b + s }; }
      drawGraph(id); return;
    }
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, f = e.deltaY < 0 ? 0.8 : 1.25, gm = st.geom, pv = st.pview, cx = gm.ix(x);
    if (gm.logx) { const lc = Math.log10(cx); st.pview = { x0: 10 ** (lc - (lc - Math.log10(pv.x0)) * f), x1: 10 ** (lc + (Math.log10(pv.x1) - lc) * f) }; }
    else st.pview = { x0: cx - (cx - pv.x0) * f, x1: cx + (pv.x1 - cx) * f };
    st.pview.x0 = Math.max(st.pview.x0, gm.X0); st.pview.x1 = Math.min(st.pview.x1, gm.X1); drawGraph(id);
  }, { passive: false });
}
// exact positions (AWR style): type “1MHz”, “2.4G”, “10u”, “-3” — units after the number are ignored
function parseAxis(str) {
  let t = String(str ?? "").trim().replace(/−/g, "-").replace(/\s+/g, "");
  t = t.replace(/(hz|sec|s|v|a|dbm|dbc|db|°|deg|ω|ohm|ohms)$/i, "");
  const v = E(t); return isFinite(v) ? v : NaN;
}
function cursorPosDialog(g, cur) {   // two boxes: which axis, and the value (AWR style)
  const st = VS[g.id], res = RES[g.id]; if (!st || !st.geom || !res) return;
  const gm = st.geom, k = res.kind;
  const trace = () => cur.t === "pt" ? traceFor(gm, cur) : (cur.t === "h" ? gm.flat.filter(s => !s.ri && inPane(paneFor(gm, cur.key, cur.pp), s.pid)) : gm.flat.filter(s => !s.ri))[0] || null;
  const tkey = () => cur.t === "h" ? paneFor(gm, cur.key, cur.pp).key : cur.t === "pt" ? paneFor(gm, cur.key, cur.pid).key : "y";
  const yNow = () => { if (cur.t === "h") return cur.y; const s = trace(); return s && s[tkey()] ? interp(s.run.x, s[tkey()], cur.x, gm.logx) : NaN; };
  const yU = () => { const s = trace(); return cur.t === "h" ? paneUnit(paneFor(gm, cur.key, cur.pp), k, g, gm) : s ? yUnit(res, g, s, tkey()) : ""; };
  const shown = ax => ax === "x" ? (cur.t === "h" ? "" : fmtX(cur.x, k).replace(/\s+/g, "")) : (isFinite(yNow()) ? fmtY(yNow(), yU()).replace(/\s+/g, "") : "");
  const ax0 = cur.t === "h" ? "y" : "x";
  const body = `<div class="cols2">${srow("Axis", "c.ax", ax0, [["x", `X (${k === "tran" ? "time" : k === "dc" ? "sweep" : k === "lspd" || k === "lspv" ? "input level" : "frequency"})`], ["y", "Y (value)"]])}${row("Value", "c.v", shown(ax0), "e.g. 1MHz, -3dB")}</div><div class="note" id="cposN"></div>`;
  const note = ax => ax === "x" ? (cur.t === "h" ? "The cursor moves to the trace value at this X." : "Units are optional: 1MHz = 1M = 1e6 · 1m = milli · 2.4G · 10n.")
    : cur.t === "h" ? "The cursor moves to this Y value." : "Jumps to where the trace reaches this value — first to the right of the marker, then from the start.";
  openDlg({ title: `Move ${cur.id}`, body, buttons: [{ label: "Cancel" }, { label: "Move", cls: "pri", act: () => {
    const kk = readK(), ax = kk["c.ax"], v = parseAxis(String(kk["c.v"]).replace(/db$/i, "")); if (!isFinite(v)) { toast("Enter a number.", true); return false; }
    if (ax === "x") {
      if (v < gm.X0 * (1 - 1e-9) - 1e-30 || v > gm.X1 * (1 + 1e-9) + 1e-30) { toast(`X must be between ${fmtX(gm.X0, k)} and ${fmtX(gm.X1, k)} (the simulated range).`, true); return false; }
      if (cur.t === "h") { const s = trace(), y = s && s[tkey()] ? interp(s.run.x, s[tkey()], v, gm.logx) : NaN; if (!isFinite(y)) { toast("No trace in this pane.", true); return false; } cur.y = y; }
      else cur.x = v;
    } else {
      if (cur.t === "h") cur.y = v;
      else {
        const s = trace(), ys = s && s[tkey()]; if (!ys) { toast("No trace to search.", true); return false; }
        const xs = s.run.x, hits = [];
        for (let i = 1; i < xs.length; i++) { const a = ys[i - 1], b = ys[i]; if ((a - v) * (b - v) > 0 || a === b) continue; const t = (v - a) / (b - a); hits.push(gm.logx ? 10 ** (Math.log10(xs[i - 1]) + t * (Math.log10(xs[i]) - Math.log10(xs[i - 1]))) : xs[i - 1] + t * (xs[i] - xs[i - 1])); }
        if (!hits.length) { toast(`${s.label} never reaches ${kk["c.v"]}.`, true); return false; }
        cur.x = hits.find(x => x > cur.x * (gm.logx ? 1.000001 : 1) + (gm.logx ? 0 : Math.abs(gm.X1 - gm.X0) * 1e-9)) ?? hits[0];
      }
    }
    if (cur.t !== "h" && (cur.x < st.pview.x0 || cur.x > st.pview.x1)) st.pview = null;   // off screen: zoom out so it is visible
    st.selCur = cur.id; persist(); drawGraph(g.id);
  } }] });
  const axSel = dlg.querySelector("[data-k='c.ax']"), inp = dlg.querySelector("[data-k='c.v']"), nt = $("#cposN", dlg);
  nt.textContent = note(ax0);
  axSel.addEventListener("change", () => { inp.value = shown(axSel.value); nt.textContent = note(axSel.value); inp.focus(); inp.select(); });
  setTimeout(() => { inp.focus(); inp.select(); }, 30);
}
function cursorMenu(g, cur, x, y) {
  const st = VS[g.id], gm = st.geom, items = [{ head: `${cur.id} — ${{ pt: "point marker", v: "vertical cursor", h: "horizontal cursor" }[cur.t]}` }, { label: "Move to X / Y value…", sub: "double-click", act: () => cursorPosDialog(g, cur) }];
  items.push({ label: cur.t === "v" ? "Show values box next to the cursor" : cur.t === "h" ? "Mark trace crossings" : "Show value tag", on: cur.t === "v" ? !!cur.att : cur.att !== false, act: () => { cur.att = cur.t === "v" ? !cur.att : cur.att === false; persist(); drawGraph(g.id); } });
  if (cur.t === "pt" && gm) markerTraces(gm).forEach(([k, lab]) => items.push({ label: `Move to trace: ${lab}`, on: k === (cur.fid || "") + "|" + cur.pid, act: () => { setMarkerTrace(cur, k); persist(); drawGraph(g.id); } }));
  if (cur.to) items.push({ label: "Reset value box position", act: () => { delete cur.to; persist(); drawGraph(g.id); } });
  items.push({ sep: 1 }, { label: "Delete", sub: "Del", act: () => delCursor(g, cur.id) });
  openMenu({ x, y }, items);
}

// ---------------- floating windows: legend, readout, measurements
// rows shared by the floating windows and the PDF export: { c: [cells], color, cls }
function legendRows(g, res) {
  const rows = res.map.map((m, i) => { const o = (g.tstyle || {})[m.pid] || {}; return { pid: m.pid, color: o.color || COLORS[i % COLORS.length], dash: o.dash ? DSTY[o.dash] : DASH[i % DASH.length], off: g.hidden.includes(m.pid), c: [m.label + (res.refLabel && g.ana === "ac" && g.ref !== m.pid && !m.v.startsWith("s:") ? ` / ${res.refLabel}` : "")] }; });
  const extra = [];
  if ((FROZEN[g.id] || []).length) extra.push({ head: `Frozen: ${FROZEN[g.id].length} earlier run${FROZEN[g.id].length > 1 ? "s" : ""} (dashed, lighter)` });
  if (res.multi === "step") { extra.push({ head: "Steps" }); res.runs.forEach((r, i) => extra.push({ color: COLORS[i % COLORS.length], c: [r.label] })); }
  if (res.multi === "mc") extra.push({ head: `Monte Carlo: nominal (thick) + ${res.runs.length - 1} runs` });
  if (res.kind === "spec" && res.runs.some(r => r.drift > .1)) extra.push({ head: "⚠ not settled — increase the settling time" });
  if (res.kind === "lspd" || res.kind === "lspv") res.runs.filter(r => !(res.multi === "mc" && !r.nominal)).forEach(r => extra.push({ head: `${r.label ? r.label + ": " : ""}${r.p1 ? `P1dB in ${fmtX(r.p1.x, res.kind)} · out ${p1OutTxt(r.p1, res.lsShow)}` : `no 1 dB compression up to ${fmtX(r.x[r.n - 1], res.kind)}`}` }));
  return { rows, extra };
}
function readoutRows(g, res, st) {
  const gm = st.geom, k = res.kind, rows = [], vis = s => !(res.multi === "mc" && !s.run.nominal), nm = s => `${res.multi === "step" ? s.run.label + " · " : ""}${s.label}`;
  g.cur.forEach(cur => {
    if (cur.t === "pt") { const p = ptPos(gm, cur); rows.push({ cls: "hd", c: [`${cur.id} · ${p ? p.s.label : "?"}`, fmtX(cur.x, k), p ? fmtY(p.v, yUnit(res, g, p.s, p.pn.key)) : "—"] }); }
    if (cur.t === "v") { rows.push({ cls: "hd", c: [cur.id, `@ ${fmtX(cur.x, k)}`] }); gm.flat.filter(vis).slice(0, 40).forEach(s => { const v = interp(s.run.x, s.y, cur.x, gm.logx), ph = s.y2 ? interp(s.run.x, s.y2, cur.x, gm.logx) : null; rows.push({ color: s.color, c: [nm(s), fmtY(v, yUnit(res, g, s, "y")), ph !== null ? fmtY(ph, "°") : ""] }); }); (gm.froz || []).filter(s => !s.fri).slice(0, 20).forEach(s => { const v = interp(s.run.x, s.y, cur.x, gm.logx), ph = s.y2 ? interp(s.run.x, s.y2, cur.x, gm.logx) : null; rows.push({ color: s.color, c: [s.label, fmtY(v, yUnit(res, g, s, "y")), ph !== null ? fmtY(ph, "°") : ""] }); }); }
    if (cur.t === "h") {
      const pn = paneFor(gm, cur.key, cur.pp), u = paneUnit(pn, k, g, gm);
      rows.push({ cls: "hd", c: [cur.id, `= ${fmtY(cur.y, u)} · first crossing`] });
      gm.flat.filter(vis).filter(s => inPane(pn, s.pid)).slice(0, 40).forEach(s => { const ys = s[pn.key]; const x = ys ? crossX(s.run.x, ys, cur.y, st.pview, gm.logx) : null; rows.push({ color: s.color, c: [nm(s), x === null ? "—" : fmtX(x, k), ""] }); });
    }
  });
  const vc = g.cur.filter(c => c.t === "v");
  for (let i = 1; i < vc.length; i++) {
    const a = vc[i - 1], b = vc[i], dx = b.x - a.x;
    rows.push({ cls: "hd dl", c: [`Δ ${b.id} − ${a.id}`, `Δx ${fmtX(dx, k)}${k === "tran" ? ` · 1/Δx ${fmtEng(1 / Math.abs(dx || 1e-30), "Hz", 4)}` : logx(k) ? ` · ratio ${(b.x / a.x).toPrecision(4)}` : ""}`] });
    gm.flat.filter(vis).slice(0, 20).forEach(s => { const d = interp(s.run.x, s.y, b.x, gm.logx) - interp(s.run.x, s.y, a.x, gm.logx); rows.push({ cls: "dl", c: [nm(s), fmtY(d, yUnit(res, g, s, "y")), ""] }); });
  }
  const pc = g.cur.filter(c => c.t === "pt");
  if (pc.length >= 2) { const a = ptPos(gm, pc[0]), b = ptPos(gm, pc[1]); if (a && b) rows.push({ cls: "hd dl", c: [`Δ ${pc[1].id} − ${pc[0].id}`, fmtX(pc[1].x - pc[0].x, k), fmtY(b.v - a.v, yUnit(res, g, b.s, b.pn.key))] }); }
  return rows;
}
function measRows(g, res, st) {
  const gm = st.geom, k = res.kind, rows = [], vis = res.multi === "mc" ? gm.flat.filter(s => s.run.nominal) : gm.flat;
  if (k === "spec") { vis.slice(0, 12).forEach(s => { const pk = specPeaks(s, st.pview, g, 12), db = specDb(g); rows.push({ cls: "hd", color: s.color, c: [`${res.multi === "step" ? s.run.label + " · " : res.multi === "mc" ? "nominal · " : ""}${s.label} — strongest lines`, ""] });
      pk.forEach(q => rows.push({ c: [fmtEng(q.x, "Hz", 6), `${fmtY(q.y, s.u)}${q === pk[0] ? "" : `  (${(db ? q.y - pk[0].y : 20 * Math.log10(q.y / pk[0].y)).toFixed(1)} dBc)`}`] })); if (!pk.length) rows.push({ c: ["no lines in view", ""] }); }); }
  else vis.slice(0, 40).forEach(s => rows.push({ color: s.color, c: [(res.multi === "step" ? s.run.label + " · " : res.multi === "mc" ? "nominal · " : "") + s.label, meas(s, k, st.pview, g.disp).txt] }));
  if (res.multi) [...new Set(gm.flat.map(s => s.v))].forEach(v => {
    const ms = gm.flat.filter(s => s.v === v && !(res.multi === "mc" && s.run.nominal)).map(s => meas(s, k, st.pview, g.disp)), vals = ms.map(m => m.val).filter(isFinite); if (!vals.length) return;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length, sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, vals.length - 1)), f = ms[0].fmt;
    rows.push({ cls: "hd dl", c: [`${gm.flat.find(s => s.v === v).label} · ${ms[0].lab}`, `min ${f(Math.min(...vals))} · mean ${f(mean)} · max ${f(Math.max(...vals))} · σ ${f(sd)} (${vals.length} runs)`] });
  });
  return rows;
}
const rowsHTML = (rows, ncol, left) => rows.map(r => `<tr class="${r.cls || ""}">${r.c.map((x, i) => `<td${i === 0 && r.color ? ` style="color:${r.color}"` : ""}${i === r.c.length - 1 && r.c.length < ncol ? ` colspan="${ncol - r.c.length + 1}"` : ""}${left && i ? ` style="text-align:left"` : ""}>${esc(x)}</td>`).join("")}</tr>`).join("");
function drawFloats(g, res, st, floats, W, H) {
  const gm = st.geom;
  const pos = (key, def) => { const u = uiOf(g, key), sz = u.w ? `;width:${u.w}px;height:${u.h}px;max-width:none;max-height:none` : ""; if (u.fx == null) return def + sz; return `left:${Math.max(0, Math.min(W - 120, u.fx * W))}px;top:${Math.max(0, Math.min(H - 40, u.fy * H))}px` + sz; };
  let h = "";
  if (uiOf(g, "lg").open) {
    const L = legendRows(g, res), step = res.multi === "step";
    let b = L.rows.map(r => `<div class="lgi${r.off ? " off" : ""}" data-pid="${esc(r.pid)}" title="Click: show / hide · Double-click or right-click: colour, width, line style">${step ? `<svg width="20" height="6" style="flex:none"><line x1="0" y1="3" x2="20" y2="3" stroke="currentColor" stroke-width="2" stroke-dasharray="${r.dash.join(" ")}"/></svg>` : `<i style="background:${r.color}"></i>`}<span>${esc(r.c[0])}</span></div>`).join("");
    b += L.extra.map(r => r.head ? `<div class="lgh">${esc(r.head)}</div>` : `<div class="lgi" style="cursor:default"><i style="background:${r.color}"></i><span>${esc(r.c[0])}</span></div>`).join("");
    h += `<div class="fp" data-w="lg" style="${pos("lg", `right:${gm.R + 14}px;top:${gm.T + 10}px`)}"><div class="fph">Legend<span class="sp"></span><button data-close="lg" title="Hide">×</button></div><div class="fpb">${b}</div></div>`;
  }
  if (uiOf(g, "ro").open) {
    const rows = readoutRows(g, res, st);
    const body = rows.length ? rowsHTML(rows, 3) : `<tr><td colspan="3" style="color:var(--mut);white-space:normal">No markers yet. Use <b>Markers ▾</b> to add a point marker, a vertical or a horizontal cursor.</td></tr>`;
    h += `<div class="fp" data-w="ro" style="${pos("ro", `right:${gm.R + 14}px;bottom:${gm.B + 14}px`)}"><div class="fph">Readout<span class="sp"></span><button data-close="ro" title="Close">×</button></div><div class="fpb"><table>${body}</table></div></div>`;
  }
  if (uiOf(g, "ms").open) h += `<div class="fp" data-w="ms" style="${pos("ms", `left:${gm.L + 14}px;bottom:${gm.B + 14}px`)}"><div class="fph">Measurements (visible range)<span class="sp"></span><button data-close="ms" title="Close">×</button></div><div class="fpb"><table>${rowsHTML(measRows(g, res, st), 2, true)}</table></div></div>`;
  (g.notes || []).forEach(n => { h += `<div class="fp gnote${n.frame ? " frame" : ""}" data-note="${n.id}" title="Drag to move · double-click to edit" style="left:${(n.fx ?? .3) * W}px;top:${(n.fy ?? .3) * H}px;color:${n.color || "var(--ink)"};font-size:${+n.size || 13}px;font-weight:${n.bold ? 600 : 400};${n.italic ? "font-style:italic;" : ""}${n.fill ? `background:${n.fill};` : ""}${n.w ? `width:${n.w}px;height:${n.h}px;` : ""}">${esc(n.text)}</div>`; });
  floats.innerHTML = h;
}
const logx = k => k === "ac" || k === "noise";
function bindFloats(el, id) {
  const floats = el.querySelector(".floats"); let fd = null;
  floats.addEventListener("click", e => {
    const g = gById(id);
    const cl = e.target.closest("[data-close]"); if (cl) { uiOf(g, cl.dataset.close).open = false; persist(); drawGraph(id); return; }
    const it = e.target.closest("[data-pid]"); if (it) {
      const pid = it.dataset.pid, tg = () => { const i = g.hidden.indexOf(pid); if (i >= 0) g.hidden.splice(i, 1); else g.hidden.push(pid); };
      const now = performance.now(), dbl = lgClick && lgClick.pid === pid && now - lgClick.t < 450;
      lgClick = dbl ? null : { pid, t: now };
      if (dbl) { tg(); persist(); drawGraph(id); traceStyleDialog(g, pid); return; }   // double-click: undo the first toggle, open the style dialog
      tg(); persist(); drawGraph(id);
    }
  });
  let lgClick = null;
  floats.addEventListener("dblclick", e => { const g = gById(id); if (e.target.closest("[data-pid]")) return; const nt = e.target.closest("[data-note]"); if (nt) noteDialog((g.notes || []).find(n => n.id === nt.dataset.note), g); });
  floats.addEventListener("contextmenu", e => { const it = e.target.closest("[data-pid]"); if (it) { e.preventDefault(); traceStyleDialog(gById(id), it.dataset.pid); } });
  floats.addEventListener("mouseup", () => {   // a window was resized from its corner: remember the size
    const g = gById(id); let ch = false;
    $$(".fp", floats).forEach(fp => { const w = fp.offsetWidth, h = fp.offsetHeight; if (fp.dataset.note) { const n = (g.notes || []).find(x => x.id === fp.dataset.note); if (n && fp.style.width && (n.w !== w || n.h !== h)) { n.w = w; n.h = h; ch = true; } return; } const u = uiOf(g, fp.dataset.w); if (fp.dataset.sz !== undefined || (u.w !== w || u.h !== h) && fp.style.width) { u.w = w; u.h = h; ch = true; } });
    if (ch) persist();
  });
  floats.addEventListener("pointerdown", e => {
    const gn = e.target.closest(".gnote");
    if (gn && !(e.offsetX > gn.clientWidth - 14 && e.offsetY > gn.clientHeight - 14)) { const box = el.querySelector(".pbox").getBoundingClientRect(); fd = { fp: gn, note: gn.dataset.note, dx: e.clientX - gn.offsetLeft - box.left, dy: e.clientY - gn.offsetTop - box.top, box }; gn.setPointerCapture(e.pointerId); e.preventDefault(); return; }
    const h = e.target.closest(".fph"); if (!h || e.target.closest("button")) return;
    const fp = h.parentElement, box = el.querySelector(".pbox").getBoundingClientRect();
    fp.style.left = fp.offsetLeft + "px"; fp.style.top = fp.offsetTop + "px"; fp.style.right = fp.style.bottom = "auto";
    fd = { fp, key: fp.dataset.w, dx: e.clientX - fp.offsetLeft - box.left, dy: e.clientY - fp.offsetTop - box.top, box };
    h.setPointerCapture(e.pointerId); e.preventDefault();
  });
  floats.addEventListener("pointermove", e => { if (!fd) return; const x = Math.max(0, Math.min(fd.box.width - 60, e.clientX - fd.box.left - fd.dx)), y = Math.max(0, Math.min(fd.box.height - 30, e.clientY - fd.box.top - fd.dy)); fd.fp.style.left = x + "px"; fd.fp.style.top = y + "px"; fd.x = x; fd.y = y; });
  floats.addEventListener("pointerup", () => { if (!fd) return; if (fd.x !== undefined) { const g = gById(id); if (fd.note) { const n = (g.notes || []).find(x => x.id === fd.note); if (n) { n.fx = fd.x / fd.box.width; n.fy = fd.y / fd.box.height; } } else { const u = uiOf(g, fd.key); u.fx = fd.x / fd.box.width; u.fy = fd.y / fd.box.height; } persist(); } fd = null; });
}
function meas(s, k, pv, disp) {
  const xs = s.run.x, y = s.y; let i0 = 0, i1 = xs.length - 1; while (i0 < i1 && xs[i0] < pv.x0) i0++; while (i1 > i0 && xs[i1] > pv.x1) i1--;
  if (k === "ac") {
    const db = disp === "mag" ? i => 20 * Math.log10(Math.abs(y[i]) || 1e-30) : i => y[i];
    let mx = -Infinity, fm = 0; for (let i = i0; i <= i1; i++) if (db(i) > mx) { mx = db(i); fm = xs[i]; }
    const ref = db(i0); let f3 = null; for (let i = i0 + 1; i <= i1; i++) if (db(i) < ref - 3 && db(i - 1) >= ref - 3) { const t = (ref - 3 - db(i - 1)) / (db(i) - db(i - 1)); f3 = 10 ** (Math.log10(xs[i - 1]) + t * (Math.log10(xs[i]) - Math.log10(xs[i - 1]))); break; }
    return { txt: `start ${ref.toFixed(2)} dB · peak ${mx.toFixed(2)} dB @ ${fmtX(fm, k)}${f3 ? ` · −3 dB @ ${fmtX(f3, k)}` : ""}`, val: f3 ?? NaN, lab: "−3 dB frequency", fmt: v => fmtX(v, k) };
  }
  if (k === "noise" && s.u === "dB") { let mx = -Infinity, mn = Infinity, fm = 0; for (let i = i0; i <= i1; i++) { if (y[i] < mn) { mn = y[i]; fm = xs[i]; } mx = Math.max(mx, y[i]); } return { txt: `min ${mn.toFixed(2)} dB @ ${fmtX(fm, k)} · max ${mx.toFixed(2)} dB`, val: mn, lab: "minimum NF", fmt: v => `${v.toFixed(2)} dB` }; }
  if (k === "noise") { let acc = 0; for (let i = i0 + 1; i <= i1; i++) acc += (y[i] ** 2 + y[i - 1] ** 2) / 2 * (xs[i] - xs[i - 1]); return { txt: `integrated ${fmtEng(Math.sqrt(acc), "Vrms", 4)} (${fmtX(xs[i0], k)}–${fmtX(xs[i1], k)})`, val: Math.sqrt(acc), lab: "integrated noise", fmt: v => fmtEng(v, "Vrms", 4) }; }
  if (k === "spec") { let m = -Infinity, f = 0; for (let i = i0; i <= i1; i++) if (y[i] > m) { m = y[i]; f = xs[i]; } return { txt: `strongest ${fmtY(m, s.u)} @ ${fmtX(f, k)}`, val: m, lab: "strongest line", fmt: v => fmtY(v, s.u) }; }
  let mx = -Infinity, mn = Infinity; for (let i = i0; i <= i1; i++) { mx = Math.max(mx, y[i]); mn = Math.min(mn, y[i]); }
  if (k.startsWith("ls")) {
    if (s.pid === "gain" && k !== "lsf") { const p1 = s.run.p1; return { txt: `small-signal ${s.run.g0.toFixed(2)} dB · ${p1 ? `P1dB in ${fmtX(p1.x, k)} · out ${p1OutTxt(p1, s.run.show)}` : "no 1 dB compression"}`, val: p1 ? p1.x : NaN, lab: "input P1dB", fmt: v => fmtX(v, k) }; }
    return { txt: `max ${fmtY(mx, s.u)} · min ${fmtY(mn, s.u)}`, val: mx, lab: "maximum", fmt: v => fmtY(v, s.u) };
  }
  return k === "dc" ? { txt: `max ${fmtEng(mx, s.u, 4)} · min ${fmtEng(mn, s.u, 4)}`, val: mx, lab: "maximum", fmt: v => fmtEng(v, s.u, 4) }
    : { txt: `max ${fmtEng(mx, s.u, 4)} · min ${fmtEng(mn, s.u, 4)} · p-p ${fmtEng(mx - mn, s.u, 4)}`, val: mx - mn, lab: "peak-to-peak", fmt: v => fmtEng(v, s.u, 4) };
}
function drawOp(g, el, res) {
  el.querySelector(".pbox").style.display = "none";
  let w = el.querySelector(".opwrap"); if (!w) { w = document.createElement("div"); w.className = "opwrap"; el.appendChild(w); w.addEventListener("change", e => { if (e.target.id) { opShow = e.target.checked; render(); } }); w.addEventListener("click", e => { if (e.target.closest("[data-a=run]")) runGraphs([gById(g.id)]); }); }
  if (!res || res.failed) { w.innerHTML = `<div class="empty" style="position:static;padding:40px">${res && res.failed ? `<div class="err">${esc(res.msg)}</div>` : "<div>The DC operating point hasn't been computed yet.</div>"}<div><button class="btn pri" data-a="run">▶ Run</button></div></div>`; return; }
  const vals = new Map([...res.runs[0].cols].map(([k, c]) => [k, c.re[0]])), nt = nets();
  const probeRows = doc.parts.filter(isProbe).map(p => { const v = probeV(p, nt); return [p.ref, v.replace(/^vd\(([^,]+),([^)]+)\)$/, "v($1) − v($2)"), probeVal(vals, v), isVProbe(p) ? "V" : "A"]; });
  const rows = [...vals].filter(([k]) => !k.includes(".") && !k.includes("#") && !k.startsWith("i(viprb"));
  w.innerHTML = `<label class="chk" style="display:inline-flex;margin-bottom:10px"><input type="checkbox" id="opShowCb"${opShow ? " checked" : ""}>Show voltages on the schematic</label>` +
    (probeRows.length ? `<table><tr><th>Probe</th><th>Variable</th><th>Value</th></tr>${probeRows.map(r => `<tr class="pr"><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(fmtEng(r[2], r[3], 5))}</td></tr>`).join("")}</table>` : "") +
    `<table><tr><th>Node</th><th>Voltage</th></tr>${rows.filter(([k]) => k.startsWith("v(")).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(fmtEng(v, "V", 5))}</td></tr>`).join("")}</table><table><tr><th>Source current</th><th>Current</th></tr>${rows.filter(([k]) => k.startsWith("i(")).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(fmtEng(v, "A", 5))}</td></tr>`).join("")}</table>`;
}


// ================================================================ PDF export
let dlCap = null;
try { if (window.claude && typeof window.claude.use === "function") dlCap = window.claude.use("downloads").catch(() => null); } catch {}
async function saveFile(name, blob) {
  const d = dlCap ? await dlCap : null;
  if (d) { try { await d.save({ filename: name, data: blob }); return true; } catch (e) { if (e && e.code === "declined") { toast("Save cancelled."); return false; } toast(`Couldn't save the file (${(e && e.code) || "error"}).`, true); return false; } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
function lightVars() {
  const vars = {};
  for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; }
    for (const r of rules) if (r.selectorText === ":root") for (const p of r.style) if (p.startsWith("--")) { let v = r.style.getPropertyValue(p).trim(); const m = v.match(/^light-dark\((.*)\)$/); if (m) { let depth = 0, cut = -1; for (let i = 0; i < m[1].length; i++) { const ch = m[1][i]; if (ch === "(") depth++; else if (ch === ")") depth--; else if (ch === "," && !depth) { cut = i; break; } } v = (cut >= 0 ? m[1].slice(0, cut) : m[1]).trim(); } vars[p] = v; } }
  return vars;
}
function schCSS() {
  const vars = lightVars(); let css = "";
  for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; } for (const r of rules) if (r.selectorText && r.selectorText.includes("#sch")) css += r.cssText + "\n"; }
  for (let i = 0; i < 4; i++) css = css.replace(/var\((--[\w-]+)\)/g, (m, v) => vars[v] ?? "#000");
  return css + "#sch .pinhot,#sch .band{display:none}";
}
async function svgToRGB(svgText, W, H) {
  const url = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" }));
  try {
    const img = new Image(); img.decoding = "sync";
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error("Schematic image failed")); img.src = url; });
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, W, H); c.drawImage(img, 0, 0, W, H);
    return canvasRGB(cv);
  } finally { URL.revokeObjectURL(url); }
}
async function canvasRGB(cv) {
  const W = cv.width, H = cv.height, d = cv.getContext("2d").getImageData(0, 0, W, H).data, rgb = new Uint8Array(W * H * 3);
  for (let i = 0, j = 0; i < d.length; i += 4) { rgb[j++] = d[i]; rgb[j++] = d[i + 1]; rgb[j++] = d[i + 2]; }
  const z = new Uint8Array(await new Response(new Blob([rgb]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  return { w: W, h: H, z };
}
async function schematicImage() {
  const html = schMarkup(true); world.innerHTML = html;
  let bb; try { bb = world.getBBox(); } finally { render(); }
  if (!bb || !bb.width) return null;
  const pad = 14, x = bb.x - pad, y = bb.y - pad, w = bb.width + 2 * pad, h = bb.height + 2 * pad;
  const sc = Math.max(1.5, Math.min(4, Math.sqrt(14e6 / (w * h))));
  const W = Math.round(w * sc), H = Math.round(h * sc);
  const svgText = `<svg xmlns="http://www.w3.org/2000/svg" id="sch" width="${W}" height="${H}" viewBox="${x} ${y} ${w} ${h}"><style>${schCSS()}</style><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/>${html}</svg>`;
  return svgToRGB(svgText, W, H);
}
async function graphImage(g) {
  const res = RES[g.id]; if (!res || res.failed || g.ana === "op") return null;
  const W = 1100, H = 560, cv = document.createElement("canvas"), live = VS[g.id] || {};
  const st = { pview: live.pview ? { ...live.pview } : null, selCur: null };
  plotCanvas(cv, W, H, 2.5, g, res, st, PRINTPAL);
  const c2 = cv.getContext("2d"); (g.notes || []).forEach(n => { const sz = +n.size || 13; c2.font = `${n.italic ? "italic " : ""}${n.bold ? 600 : 400} ${sz}px 'IBM Plex Sans', sans-serif`; c2.fillStyle = n.color || "#14171c"; c2.textBaseline = "top"; c2.textAlign = "left"; String(n.text).split("\n").forEach((l, i) => c2.fillText(l, (n.fx ?? .3) * W + 4, (n.fy ?? .3) * H + 3 + i * sz * 1.3)); });
  const lg = legendRows(g, res);
  return { img: await canvasRGB(cv), legend: [...lg.rows.filter(r => !r.off), ...lg.extra], readout: readoutRows(g, res, st), meas: measRows(g, res, st) };
}
function opRowsFor(g) {
  const res = RES[g.id]; if (!res || res.failed) return [];
  const vals = new Map([...res.runs[0].cols].map(([k, c]) => [k, c.re[0]])), nt = nets(), rows = [];
  doc.parts.filter(isProbe).forEach(p => { const v = probeV(p, nt); rows.push({ color: "#c2410c", c: [`${p.ref}  ${v.replace(/^vd\(([^,]+),([^)]+)\)$/, "v($1) − v($2)")}`, fmtEng(probeVal(vals, v), isVProbe(p) ? "V" : "A", 5)] }); });
  [...vals].filter(([k]) => !k.includes(".") && !k.includes("#") && !k.startsWith("i(viprb")).forEach(([k, v]) => rows.push({ c: [k, fmtEng(v, k.startsWith("v(") ? "V" : "A", 5)] }));
  return rows;
}
// ---- minimal PDF writer: Helvetica text + Flate RGB images, A4 landscape
const PDFMAP = { "−": "-", "–": "-", "—": "-", "Δ": "d", "√": "sqrt", "→": "->", "Ω": "Ohm", "…": "...", "σ": "s", "▾": "", "≈": "~", "’": "'", "“": '"', "”": '"' };
function pdfText(str) {
  let o = "";
  for (const ch0 of String(str)) { const rep = PDFMAP[ch0] ?? ch0;
    for (const ch of rep) { const c = ch.codePointAt(0);
      if (c === 40 || c === 41 || c === 92) o += "\\" + ch; else if (c < 32) o += " "; else if (c < 127) o += ch;
      else if (c >= 160 && c < 256) o += "\\" + c.toString(8).padStart(3, "0"); else o += "?"; } }
  return "(" + o + ")";
}
const HELV = { w: 0.52, wb: 0.56 };
const fitText = (str, size, maxW, bold) => { str = String(str); const cw = size * (bold ? HELV.wb : HELV.w); if (str.length * cw <= maxW) return str; return str.slice(0, Math.max(1, Math.floor(maxW / cw) - 1)) + "…"; };
const rgbOf = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); if (!m) return "0.08 0.09 0.11"; const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => (v / 255).toFixed(3)).join(" "); };
function buildPDF(pages) {
  const enc = new TextEncoder(), chunks = [], offs = []; let len = 0;
  const put = b => { if (typeof b === "string") b = enc.encode(b); chunks.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; put(`${n} 0 obj\n`); body(); put("\nendobj\n"); };
  put("%PDF-1.4\n"); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
  const nP = pages.length, first = 5, kids = [];
  for (let i = 0; i < nP; i++) kids.push(`${first + i * 3} 0 R`);
  obj(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => put(`<< /Type /Pages /Count ${nP} /Kids [${kids.join(" ")}] >>`));
  obj(3, () => put("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"));
  obj(4, () => put("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"));
  pages.forEach((pg, i) => {
    const pn = first + i * 3, cn = pn + 1, im = pn + 2, ops = enc.encode(pg.ops);
    obj(pn, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${pg.img ? ` /XObject << /Im1 ${im} 0 R >>` : ""} >> /Contents ${cn} 0 R >>`));
    obj(cn, () => { put(`<< /Length ${ops.length} >>\nstream\n`); put(ops); put("\nendstream"); });
    obj(im, () => { if (!pg.img) { put("null"); return; } put(`<< /Type /XObject /Subtype /Image /Width ${pg.img.w} /Height ${pg.img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${pg.img.z.length} >>\nstream\n`); put(pg.img.z); put("\nendstream"); });
  });
  const nObj = first + nP * 3, xref = len;
  put(`xref\n0 ${nObj}\n0000000000 65535 f \n`);
  for (let n = 1; n < nObj; n++) put(`${String(offs[n] || 0).padStart(10, "0")} 00000 n \n`);
  put(`trailer\n<< /Size ${nObj} /Root 1 0 R /Info << /Producer ${pdfText("TunaSimLab")} /Title ${pdfText("TunaSimLab export")} >> >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: "application/pdf" });
}
function pdfPage(title, sub, img, sections, pageNo, total) {
  const M = 34, PW = 842, PH = 595; let o = "";
  const text = (x, y, str, size, bold, col) => { o += `BT /${bold ? "F2" : "F1"} ${size} Tf ${rgbOf(col)} rg ${x.toFixed(1)} ${y.toFixed(1)} Td ${pdfText(str)} Tj ET\n`; };
  text(M, PH - M - 6, title, 15, true, "#14171c");
  if (sub) text(M, PH - M - 21, fitText(sub, 9, PW - 2 * M), 9, false, "#5d6573");
  o += `0.85 0.87 0.9 RG 0.6 w ${M} ${PH - M - 29} m ${PW - M} ${PH - M - 29} l S\n`;
  const hasSec = sections.some(s => s.rows.length);
  const top = PH - M - 38, bottomImg = hasSec ? 205 : M + 20;
  if (img) {
    const bw = PW - 2 * M, bh = top - bottomImg, sc = Math.min(bw / img.w, bh / img.h), w = img.w * sc, h = img.h * sc, x = M + (bw - w) / 2, y = top - h;
    o += `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im1 Do Q\n`;
    o += `0.8 0.82 0.86 RG 0.5 w ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S\n`;
    var secTop = y - 22;
  } else var secTop = top - 6;
  // sections side by side
  const live = sections.filter(s => s.rows.length), gap = 18, totalW = PW - 2 * M;
  const weights = live.map(s => s.weight || 1), wsum = weights.reduce((a, b) => a + b, 0) || 1;
  let x = M;
  live.forEach((sec, si) => {
    const w = (totalW - gap * (live.length - 1)) * weights[si] / wsum; let y = secTop;
    text(x, y, sec.title, 10, true, "#14171c"); y -= 14;
    const ncol = Math.max(...sec.rows.map(r => (r.c || []).length), 1), cw = sec.cols || Array(ncol).fill(1 / ncol);
    for (const r of sec.rows) {
      if (y < M + 16) { text(x, y, "…", 8.5, false, "#5d6573"); break; }
      if (r.head) { text(x, y, fitText(r.head, 8.5, w), 8.5, true, "#5d6573"); y -= 12; continue; }
      let cx = x; const bold = /hd/.test(r.cls || ""), dl = /dl/.test(r.cls || "");
      (r.c || []).forEach((cell, ci) => {
        const span = ci === r.c.length - 1 ? cw.slice(ci).reduce((a, b) => a + b, 0) : cw[ci], cwid = w * span - 6;
        if (cell !== "") text(cx, y, fitText(cell, 8.5, cwid, bold), 8.5, bold, ci === 0 && r.color ? r.color : dl ? "#2459e0" : "#14171c");
        cx += w * cw[ci];
      });
      y -= 12;
    }
    x += w + gap;
  });
  text(M, M - 14, `TunaSimLab · ${new Date().toLocaleString("en-GB")}`, 7.5, false, "#8b93a1");
  text(PW - M - 200, M - 14, `© 2026 TunaBoy. All rights reserved. · page ${pageNo}/${total}`, 7.5, false, "#8b93a1");
  return o;
}
async function exportPDF() {
  if (!doc.parts.length && !doc.graphs.length) { toast("Nothing to export yet."); return; }
  if (typeof CompressionStream === "undefined") { toast("This browser can't build PDFs (no CompressionStream).", true); return; }
  const missing = doc.graphs.filter(g => !RES[g.id]);
  if (missing.length && ready && !running) {
    toast(`Running ${missing.length} graph${missing.length === 1 ? "" : "s"} without results first…`);
    runGraphs(missing);
    await new Promise(ok => { const t = setInterval(() => { if (!running) { clearInterval(t); ok(); } }, 150); });
  }
  toast("Building PDF…");
  try {
    const raw = [];
    const sch = await schematicImage();
    const nt = nets(), bom = doc.parts.filter(p => !NOEL.has(p.t) && p.t !== "iprobe").map(p => ({ c: [p.ref, PDEF[p.t].val ? String(PDEF[p.t].val(p)) : "", p.t === "lib" ? ((libGet(p.lib) || {}).maker || "") : (devGet(p.v.model) || {}).f || ""] }));
    raw.push({ title: "Schematic", sub: `${doc.parts.filter(p => !NOEL.has(p.t)).length} parts · ${doc.graphs.length} analyses`, img: sch, sections: [{ title: "Parts", rows: bom.slice(0, 60), cols: [.2, .55, .25] }] });
    for (const g of doc.graphs) {
      const sub = `${ANA[g.ana]} · ${graphMeta(g)}`;
      if (g.ana === "op") { raw.push({ title: g.name, sub, img: null, sections: [{ title: "Operating point", rows: opRowsFor(g), cols: [.5, .5] }] }); continue; }
      const gi = await graphImage(g);
      if (!gi) { raw.push({ title: g.name, sub: sub + " · not simulated", img: null, sections: [{ title: "No results", rows: [{ c: ["Run this graph before exporting to include its plot."] }] }] }); continue; }
      raw.push({ title: g.name, sub, img: gi.img, sections: [{ title: "Legend", rows: gi.legend, weight: .7 }, { title: "Markers & cursors", rows: gi.readout, weight: 1.3, cols: [.42, .32, .26] }, { title: "Measurements", rows: gi.meas, weight: 1.6, cols: [.25, .75] }] });
    }
    const pages = raw.map((r, i) => ({ img: r.img, ops: pdfPage(`${r.title}`, r.sub, r.img, r.sections, i + 1, raw.length) }));
    const blob = buildPDF(pages);
    if (await saveFile(`${projName() || "TunaSimLab"}.pdf`, blob)) toast(`PDF ready: ${pages.length} page${pages.length === 1 ? "" : "s"} (${(blob.size / 1024).toFixed(0)} kB).`);
  } catch (e) { console.error(e); toast("PDF export failed: " + (e && e.message || e), true); }
}

// ================================================================ verification suite
// Benchmark circuits with closed-form answers, run through the same path as a user schematic:
// parts + net labels → connectivity → netlist → ngspice (worker) → result parsing → measurement code.
const KB = 1.380649e-23, QE = 1.602176634e-19, TK = 300.15, VT = KB * TK / QE;
function tdoc() { return { v: 4, parts: [], wires: [], graphs: [], layout: { mode: "l1", panes: ["sch"], focus: 0 } }; }
let tpn = 0;
function tp(d, t, nets, v = {}, extra = {}) {
  const x = 200 * (++tpn % 400), y = 200 * Math.floor(tpn / 400);
  const p = { id: "vt" + tpn, t, x, y, rot: 0, mir: false, ref: "", ...extra, v: { ...(PDEF[t].def || {}), ...v } };
  if (!p.ref && PDEF[t].pre) p.ref = PDEF[t].pre + "T" + tpn;
  d.parts.push(p);
  pinsW(p).forEach((q, i) => { const n = nets[i]; if (n == null || t === "vprobe" || t === "label" || t === "gnd") return; d.parts.push({ id: "vl" + (++tpn), t: n === "0" ? "gnd" : "label", x: q.x, y: q.y, rot: 0, mir: false, ref: "", v: n === "0" ? {} : { name: n } }); });
  if (t === "vprobe") d.parts.push({ id: "vl" + (++tpn), t: "label", x: p.x, y: p.y, rot: 0, mir: false, ref: "", v: { name: nets[0] } });
  return p;
}
const tgraph = (ana, set, extra = {}) => ({ id: "vg", name: "verify", ana, set, probes: [], ref: "", disp: "dbphase", hidden: [], cur: [], ui: {}, multi: { mode: "off", step: { pid: "", key: "value", vals: "" }, mc: { n: "30", dist: "gauss" } }, ...extra });
function engineRun(txt) {
  return new Promise((ok, bad) => {
    const id = ++runId; testWait.set(id, { ok, bad });
    worker.postMessage({ type: "run", id, netlist: txt });
    setTimeout(() => { if (testWait.has(id)) { testWait.delete(id); bad(new Error("timed out")); restartWorker(); } }, 60000);
  });
}
async function runDoc(d, g) {
  const save = doc, sc = netCache; let jobs;
  doc = d; netCache = null;
  try { jobs = variants(g).map(v => ({ label: v.label, nominal: v.nominal, nl: buildNetlist(g, v.mod) })); }
  finally { doc = save; netCache = sc; }
  if (jobs[0].nl.errs.length) throw new Error(jobs[0].nl.errs[0]);
  const out = [];
  for (const j of jobs) {
    const m = await engineRun(j.nl.txt);
    if (!m.result) throw new Error((m.errors || [])[0] || "no result");
    const cols = new Map(m.result.cols.map(c => [c.name.toLowerCase(), c]));
    out.push({ label: j.label, x: m.result.cols[0].re, cols, plan: j.nl.plan, raw: m.result.cols, get: n => cols.get(n.toLowerCase()) });
  }
  return out;
}
const cabs = (c, i) => Math.hypot(c.re[i], c.im ? c.im[i] : 0);
const cph = (c, i) => Math.atan2(c.im ? c.im[i] : 0, c.re[i]) * 180 / Math.PI;
function crossLog(f, y, level) { for (let i = 1; i < f.length; i++) if ((y[i - 1] - level) * (y[i] - level) <= 0 && y[i] !== y[i - 1]) { const t = (level - y[i - 1]) / (y[i] - y[i - 1]); return 10 ** (Math.log10(f[i - 1]) + t * (Math.log10(f[i]) - Math.log10(f[i - 1]))); } return NaN; }
function crossLin(x, y, level, from = 0) { for (let i = Math.max(1, from); i < x.length; i++) if ((y[i - 1] - level) * (y[i] - level) <= 0 && y[i] !== y[i - 1]) return x[i - 1] + (level - y[i - 1]) / (y[i] - y[i - 1]) * (x[i] - x[i - 1]); return NaN; }
function interpX(x, y, at) { for (let i = 1; i < x.length; i++) if (x[i] >= at) { const t = (at - x[i - 1]) / (x[i] - x[i - 1]); return y[i - 1] + t * (y[i] - y[i - 1]); } return NaN; }
function peakLog(f, y) { let k = 0; y.forEach((v, i) => { if (v > y[k]) k = i; }); if (k < 1 || k >= y.length - 1) return f[k]; const a = Math.log10(f[k - 1]), b = Math.log10(f[k]), c = Math.log10(f[k + 1]); const den = (y[k - 1] - 2 * y[k] + y[k + 1]); const off = den ? 0.5 * (y[k - 1] - y[k + 1]) / den : 0; return 10 ** (b + off * (c - a) / 2); }
const R = (exp, got, tol, unit, note) => ({ exp, got, err: exp === 0 ? Math.abs(got) : Math.abs(got - exp) / Math.abs(exp), tol, unit, note, pass: isFinite(got) && (exp === 0 ? Math.abs(got) <= tol : Math.abs(got - exp) / Math.abs(exp) <= tol) });
const db = x => 20 * Math.log10(x);
const VTESTS = [
  { g: "Parser", name: "Value notation: 1M = mega, 1m = milli, 4k7 / 4K7, 2R2, 100n", exp: "1e6 · 4700 · 2.2 · 1e-7", run: async () => { const got = [E("1M"), E("4k7"), E("2R2"), E("100n"), E("1m"), E("4K7"), E("1MEG")]; const ok = got[0] === 1e6 && Math.abs(got[4] - 1e-3) < 1e-15 && Math.abs(got[5] - 4700) < 1e-9 && got[6] === 1e6 && Math.abs(got[1] - 4700) < 1e-9 && Math.abs(got[2] - 2.2) < 1e-12 && Math.abs(got[3] - 1e-7) < 1e-20; return { exp: 1, got: ok ? 1 : 0, err: ok ? 0 : 1, tol: 0, unit: "", pass: ok, show: got.map(v => fmtEng(v, "", 4)).join(" · ") }; } },
  { g: "DC", name: "Resistive divider 10 V · 1 kΩ / 3 kΩ", exp: "7.5 V", run: async () => {
    const d = tdoc(); tp(d, "VDC", ["in", "0"], { dc: "10" }); tp(d, "R", ["in", "out"], { value: "1k" }); tp(d, "R", ["out", "0"], { value: "3k" });
    const r = await runDoc(d, tgraph("op", {})); return R(7.5, r[0].get("v(out)").re[0], 1e-6, "V"); } },
  { g: "DC", name: "Current probe: 10 V across 1 kΩ", exp: "10 mA", run: async () => {
    const d = tdoc(); tp(d, "VDC", ["a", "0"], { dc: "10" }); tp(d, "iprobe", ["a", "b"], {}, { ref: "A1" }); tp(d, "R", ["b", "0"], { value: "1k" });
    const r = await runDoc(d, tgraph("op", {})); return R(0.01, r[0].get("i(viprb_a1)").re[0], 1e-6, "A"); } },
  { g: "DC", name: "DC sweep linearity: divider slope over 0…10 V", exp: "0.75 V/V", run: async () => {
    const d = tdoc(); tp(d, "VDC", ["in", "0"], { dc: "0" }, { ref: "VS" }); tp(d, "R", ["in", "out"], { value: "1k" }); tp(d, "R", ["out", "0"], { value: "3k" });
    const r = await runDoc(d, tgraph("dc", { src: "VS", start: "0", stop: "10", step: "0.5" })); const x = r[0].x, y = r[0].get("v(out)").re;
    let worst = 0; x.forEach((v, i) => { if (v) worst = Math.max(worst, Math.abs(y[i] / v - 0.75)); }); return R(0.75, 0.75 + worst, 1e-6, "V/V"); } },
  { g: "DC", name: "Ideal diode law: IS = 10 fA, N = 1 at 1 mA (27 °C)", exp: "Vt·ln(I/IS+1)", run: async () => {
    const d = tdoc(); tp(d, "I", ["0", "a"], { dc: "1m", acm: "0" }); tp(d, "D", ["a", "0"], { model: "DIDEAL" });
    const r = await runDoc(d, tgraph("op", {})); return R(VT * Math.log(1e-3 / 1e-14 + 1), r[0].get("v(a)").re[0], 1e-4, "V"); } },
  { g: "AC", name: "RC low-pass 1 kΩ / 159.155 nF: −3 dB frequency", exp: "1 kHz", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "none", off: "0", acm: "1" }); tp(d, "R", ["in", "out"], { value: "1k" }); tp(d, "C", ["out", "0"], { value: "159.155n" });
    const r = await runDoc(d, tgraph("ac", { fstart: "10", fstop: "100k", ppd: "200" })); const f = r[0].x, y = f.map((_, i) => db(cabs(r[0].get("v(out)"), i)));
    return R(1000, crossLog(f, y, y[0] - 3.0103), 0.002, "Hz"); } },
  { g: "AC", name: "RC low-pass: phase at the corner frequency", exp: "−45°", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "none", off: "0", acm: "1" }); tp(d, "R", ["in", "out"], { value: "1k" }); tp(d, "C", ["out", "0"], { value: "159.155n" });
    const r = await runDoc(d, tgraph("ac", { fstart: "100", fstop: "10k", ppd: "400" })); const f = r[0].x, ph = f.map((_, i) => cph(r[0].get("v(out)"), i));
    const p = interpX(f.map(Math.log10), ph, 3); return R(-45, p, 0.005, "°"); } },
  { g: "AC", name: "Series RLC 10 Ω · 10 µH · 1 nF: resonance", exp: "1.5915 MHz", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "none", off: "0", acm: "1" }); tp(d, "L", ["in", "a"], { value: "10u" }); tp(d, "C", ["a", "out"], { value: "1n" }); tp(d, "R", ["out", "0"], { value: "10" });
    const r = await runDoc(d, tgraph("ac", { fstart: "100k", fstop: "20meg", ppd: "500" })); const f = r[0].x, y = f.map((_, i) => db(cabs(r[0].get("v(out)"), i)));
    return R(1 / (2 * Math.PI * Math.sqrt(10e-6 * 1e-9)), peakLog(f, y), 0.002, "Hz"); } },
  { g: "AC", name: "Series RLC: −3 dB bandwidth (Q = 10)", exp: "159.15 kHz", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "none", off: "0", acm: "1" }); tp(d, "L", ["in", "a"], { value: "10u" }); tp(d, "C", ["a", "out"], { value: "1n" }); tp(d, "R", ["out", "0"], { value: "10" });
    const r = await runDoc(d, tgraph("ac", { fstart: "1meg", fstop: "3meg", ppd: "4000" })); const f = r[0].x, y = f.map((_, i) => db(cabs(r[0].get("v(out)"), i)));
    const lo = crossLog(f, y, -3.0103), hi = crossLog(f.slice(f.findIndex(v => v > lo) + 2), y.slice(f.findIndex(v => v > lo) + 2), -3.0103);
    return R(10 / (2 * Math.PI * 10e-6), hi - lo, 0.003, "Hz"); } },
  { g: "AC", name: "3rd-order Butterworth LPF, 50 Ω, fc = 100 MHz: |S21| at fc", exp: "−3.01 dB", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["src", "0"], { sig: "none", off: "0", acm: "1" }); tp(d, "R", ["src", "in"], { value: "50" });
    tp(d, "C", ["in", "0"], { value: "31.831p" }); tp(d, "L", ["in", "out"], { value: "159.155n" }); tp(d, "C", ["out", "0"], { value: "31.831p" }); tp(d, "R", ["out", "0"], { value: "50" });
    const r = await runDoc(d, tgraph("ac", { fstart: "99meg", fstop: "101meg", ppd: "2000" })); const f = r[0].x, y = f.map((_, i) => db(2 * cabs(r[0].get("v(out)"), i)));
    return { ...R(-3.0103, interpX(f, y, 100e6), 0.003, "dB") }; } },
  { g: "AC", name: "Capacitor current 1 V · 1 nF at 1 MHz (current probe)", exp: "2π·f·C·V = 6.283 mA", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["a", "0"], { sig: "none", off: "0", acm: "1" }); tp(d, "iprobe", ["a", "b"], {}, { ref: "A1" }); tp(d, "C", ["b", "0"], { value: "1n" });
    const r = await runDoc(d, tgraph("ac", { fstart: "1meg", fstop: "1meg", ppd: "1" })); return R(2 * Math.PI * 1e6 * 1e-9, cabs(r[0].get("i(viprb_a1)"), 0), 1e-4, "A"); } },
  { g: "Transient", name: "RC step response at t = τ (1 kΩ · 1 µF)", exp: "1 − e⁻¹ = 0.63212 V", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "pulse", v1: "0", v2: "1", td: "0", tr: "1n", tf: "1n", pw: "1", per: "2", acm: "0" }); tp(d, "R", ["in", "out"], { value: "1k" }); tp(d, "C", ["out", "0"], { value: "1u" });
    const r = await runDoc(d, tgraph("tran", { tstop: "3m", tmax: "1u" })); return R(1 - Math.exp(-1), interpX(r[0].x, r[0].get("v(out)").re, 1e-3), 0.002, "V"); } },
  { g: "Transient", name: "RL current at t = τ (1 kΩ · 1 mH, 1 V step)", exp: "0.6321 mA", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "pulse", v1: "0", v2: "1", td: "0", tr: "1p", tf: "1p", pw: "1", per: "2", acm: "0" }); tp(d, "R", ["in", "a"], { value: "1k" }); tp(d, "iprobe", ["a", "b"], {}, { ref: "A1" }); tp(d, "L", ["b", "0"], { value: "1m" });
    const r = await runDoc(d, tgraph("tran", { tstop: "3u", tmax: "1n" })); return R(1e-3 * (1 - Math.exp(-1)), interpX(r[0].x, r[0].get("i(viprb_a1)").re, 1e-6), 0.003, "A"); } },
  { g: "Transient", name: "Sine source 1 V / 1 kHz: period from zero crossings", exp: "1 ms", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "sine", amp: "1", off: "0", freq: "1k", phase: "0", td: "0", damp: "0", acm: "0" }); tp(d, "R", ["in", "0"], { value: "1k" });
    const r = await runDoc(d, tgraph("tran", { tstop: "5m", tmax: "1u" })); const x = r[0].x, y = r[0].get("v(in)").re;
    const t1 = crossLin(x, y, 0, x.findIndex(v => v > 1.2e-3)), t2 = crossLin(x, y, 0, x.findIndex(v => v > 3.2e-3)); return R(1e-3, (t2 - t1) / 2, 1e-4, "s"); } },
  { g: "Transient", name: "Sine source: peak amplitude", exp: "1 V", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "sine", amp: "1", off: "0", freq: "1k", phase: "0", td: "0", damp: "0", acm: "0" }); tp(d, "R", ["in", "0"], { value: "1k" });
    const r = await runDoc(d, tgraph("tran", { tstop: "2m", tmax: "0.5u" })); return R(1, Math.max(...r[0].get("v(in)").re), 1e-3, "V"); } },
  { g: "Noise", name: "Thermal noise of 1 kΩ at 27 °C", exp: "√(4kTR) = 4.0709 nV/√Hz", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "none", off: "0", acm: "1" }, { ref: "VN" }); tp(d, "R", ["in", "out"], { value: "1k" }); const pr = tp(d, "vprobe", ["out"], {}, { ref: "OUT" });
    const r = await runDoc(d, tgraph("noise", { src: "VN", out: pr.id, fstart: "1k", fstop: "1meg", ppd: "5" })); return R(Math.sqrt(4 * KB * TK * 1e3), r[0].get("onoise_spectrum").re[0], 0.002, "V/√Hz"); } },
  { g: "Noise", name: "kT/C: integrated RC noise (1 kΩ · 1 nF) via the app's integrator", exp: "√(kT/C) = 2.0356 µV", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "none", off: "0", acm: "1" }, { ref: "VN" }); tp(d, "R", ["in", "out"], { value: "1k" }); tp(d, "C", ["out", "0"], { value: "1n" }); const pr = tp(d, "vprobe", ["out"], {}, { ref: "OUT" });
    const r = await runDoc(d, tgraph("noise", { src: "VN", out: pr.id, fstart: "1", fstop: "100g", ppd: "100" }));
    const m = meas({ run: { x: r[0].x }, y: r[0].get("onoise_spectrum").re, u: "V/√Hz" }, "noise", { x0: 0, x1: Infinity }); return R(Math.sqrt(KB * TK / 1e-9), m.val, 0.01, "Vrms"); } },
  { g: "Op-amp", name: "Ideal op-amp, inverting −10 (A0 = 100 k): closed-loop gain", exp: "−10/(1+11/A0) = −9.99890", run: async () => {
    const d = tdoc(); tp(d, "VDC", ["in", "0"], { dc: "0.1" }); tp(d, "R", ["in", "n"], { value: "1k" }); tp(d, "R", ["n", "out"], { value: "10k" }); tp(d, "opamp", ["n", "0", "out"], { a0: "100k", gbw: "100M" });
    const r = await runDoc(d, tgraph("op", {})); return R(-10 / (1 + 11 / 1e5), r[0].get("v(out)").re[0] / 0.1, 1e-5, "V/V"); } },
  { g: "Op-amp", name: "Ideal op-amp G = +10, GBW 100 MHz: closed-loop −3 dB", exp: "fp·(1+A0/10) = 10.001 MHz", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "none", off: "0", acm: "1" }); tp(d, "R", ["n", "0"], { value: "1k" }); tp(d, "R", ["n", "out"], { value: "9k" }); tp(d, "opamp", ["n", "in", "out"], { a0: "100k", gbw: "100M" });
    const r = await runDoc(d, tgraph("ac", { fstart: "100k", fstop: "1g", ppd: "400" })); const f = r[0].x, y = f.map((_, i) => db(cabs(r[0].get("v(out)"), i)));
    return R(1e3 * (1 + 1e5 / 10), crossLog(f, y, y[0] - 3.0103), 0.003, "Hz"); } },
  { g: "BJT", name: "2N3904 CE stage (Rc 3.3 kΩ, Re 1 kΩ): gain vs. hand analysis α·Rc/(re+Re)", exp: "from simulated Ic", run: async () => {
    const d = tdoc(); tp(d, "VDC", ["vcc", "0"], { dc: "12" }); tp(d, "VAC", ["sig", "0"], { sig: "none", off: "0", acm: "1" }); tp(d, "C", ["sig", "b"], { value: "10u" });
    tp(d, "R", ["vcc", "b"], { value: "47k" }); tp(d, "R", ["b", "0"], { value: "10k" }); tp(d, "R", ["vcc", "c"], { value: "3.3k" }); tp(d, "Q", ["c", "b", "e"], { model: "2N3904" }); tp(d, "R", ["e", "0"], { value: "1k" });
    const op = await runDoc(d, tgraph("op", {})); const ve = op[0].get("v(e)").re[0], ie = ve / 1000, vce = op[0].get("v(c)").re[0] - ve;
    const e = devGet("2N3904"), bf = parseFloat((e.m.match(/\bbf=([\d.eE+-]+)/i) || [])[1] || 100), rb = parseFloat((e.m.match(/\brb=([\d.eE+-]+)/i) || [])[1] || 0);
    const alpha = bf / (bf + 1), re = VT / ie + rb / (bf + 1);
    const r = await runDoc(d, tgraph("ac", { fstart: "1k", fstop: "1k", ppd: "1" })); return R(alpha * 3300 / (re + 1000), cabs(r[0].get("v(c)"), 0), 0.02, "V/V", `Ie = ${fmtEng(ie, "A", 3)}, Vce = ${fmtEng(vce, "V", 3)}`); } },
  { g: "Sweeps", name: "Parameter sweep: RC corner scales as 1/R (1 kΩ → 2 kΩ)", exp: "ratio 0.5", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "none", off: "0", acm: "1" }); const rr = tp(d, "R", ["in", "out"], { value: "1k" }); tp(d, "C", ["out", "0"], { value: "159.155n" });
    const g = tgraph("ac", { fstart: "10", fstop: "100k", ppd: "200" }); g.multi = { mode: "step", step: { pid: rr.id, key: "value", vals: "1k 2k" }, mc: {} };
    const r = await runDoc(d, g); const f3 = r.map(x => { const y = x.x.map((_, i) => db(cabs(x.get("v(out)"), i))); return crossLog(x.x, y, y[0] - 3.0103); });
    return R(0.5, f3[1] / f3[0], 0.002, ""); } },
  { g: "Sweeps", name: "Monte Carlo, 1 % resistors (3σ): divider output σ (100 runs)", exp: "0.25·√2·(1%/3) ≈ 1.16 mV", run: async () => {
    const d = tdoc(); tp(d, "VDC", ["in", "0"], { dc: "1" }); tp(d, "R", ["in", "out"], { value: "1k", tol: "1" }); tp(d, "R", ["out", "0"], { value: "1k", tol: "1" });
    const g = tgraph("op", {}); g.ana = "dc"; g.set = { src: "VT0", start: "1", stop: "1", step: "1" }; g.multi = { mode: "mc", step: {}, mc: { n: "100", dist: "gauss" } };
    d.parts.find(p => p.t === "VDC").ref = "VT0";
    const r = await runDoc(d, g); const v = r.slice(1).map(x => x.get("v(out)").re[0]), mu = v.reduce((a, b) => a + b, 0) / v.length, sd = Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / (v.length - 1));
    return R(0.25 * Math.SQRT2 * 0.01 / 3 * 0.987, sd, 0.25, "V", `mean ${fmtEng(mu, "V", 5)}`); } }
];
// RF ports and source impedance
VTESTS.splice(VTESTS.findIndex(t => t.g === "Transient"), 0,
  { g: "AC", name: "50 Ω ports, series 50 Ω between them: |S21| and |S11|", exp: "−3.52 dB · −9.54 dB", run: async () => {
    const d = tdoc(); tp(d, "port", ["p1"], { num: "1", z: "50" }); tp(d, "port", ["p2"], { num: "2", z: "50" }); tp(d, "R", ["p1", "p2"], { value: "50" });
    const r = await runDoc(d, tgraph("ac", { fstart: "1meg", fstop: "1meg", ppd: "1", drive: 1 })); const s21 = db(cabs(r[0].get("v(p2)"), 0)), v1 = r[0].get("v(p1)"), s11 = db(Math.hypot(v1.re[0] - 1, v1.im[0]));
    const ok = Math.abs(s21 - 20 * Math.log10(2 / 3)) < 1e-3 && Math.abs(s11 - 20 * Math.log10(1 / 3)) < 1e-3;
    return { exp: 20 * Math.log10(2 / 3), got: s21, err: Math.abs(s21 - 20 * Math.log10(2 / 3)), tol: 1e-3, unit: "dB", pass: ok, show: `S21 ${s21.toFixed(4)} dB · S11 ${s11.toFixed(4)} dB` }; } },
  { g: "AC", name: "Port impedance 50 Ω → 75 Ω through: S11 = 0.2, |S11|² + |S21|² = 1", exp: "0.2 · 1.0000", run: async () => {
    const d = tdoc(); tp(d, "port", ["a"], { num: "1", z: "50" }); tp(d, "port", ["a"], { num: "2", z: "75" });
    const r = await runDoc(d, tgraph("ac", { fstart: "1meg", fstop: "1meg", ppd: "1", drive: 1 })); const v = r[0].get("v(a)"), s11 = Math.hypot(v.re[0] - 1, v.im[0]), s21 = cabs(v, 0) * Math.sqrt(50 / 75), pw = s11 * s11 + s21 * s21;
    return { exp: 0.2, got: s11, err: Math.abs(s11 - 0.2) + Math.abs(pw - 1), tol: 1e-4, unit: "", pass: Math.abs(s11 - 0.2) < 1e-4 && Math.abs(pw - 1) < 1e-4, show: `S11 ${s11.toFixed(5)} · ΣP ${pw.toFixed(5)}` }; } },
  { g: "AC", name: "AC source with Rs = 50 Ω into a 50 Ω load", exp: "0.5 V", run: async () => {
    const d = tdoc(); tp(d, "VAC", ["a", "0"], { sig: "none", off: "0", acm: "1", rs: "50" }); tp(d, "R", ["a", "0"], { value: "50" });
    const r = await runDoc(d, tgraph("ac", { fstart: "1k", fstop: "1k", ppd: "1" })); return R(0.5, cabs(r[0].get("v(a)"), 0), 1e-6, "V"); } },
  { g: "DC", name: "DC source with Rs = 1 kΩ into 1 kΩ", exp: "5 V", run: async () => {
    const d = tdoc(); tp(d, "VDC", ["a", "0"], { dc: "10", rs: "1k" }); tp(d, "R", ["a", "0"], { value: "1k" });
    const r = await runDoc(d, tgraph("op", {})); return R(5, r[0].get("v(a)").re[0], 1e-6, "V"); } });
[["BLM18AG601SN1", 600], ["BLM18HG471SN1", 470], ["BLM21PG221BH1", 220]].forEach(([pn, z]) => VTESTS.push({ g: "Models vs datasheet", name: `Murata ${pn} ferrite bead: |Z| at 100 MHz`, exp: `${z} Ω ±25 %`, run: async () => {
  const e = libGet(pn); if (!e) return { skip: true, note: "not in library" };
  if (e.mk) await ensureModels();
  const d = tdoc(); tp(d, "VAC", ["a", "0"], { sig: "none", off: "0", acm: "1" }); tp(d, "iprobe", ["a", "b"], {}, { ref: "A1" }); tp(d, "lib", ["b", "0"], {}, { lib: e.name });
  const r = await runDoc(d, tgraph("ac", { fstart: "100meg", fstop: "100meg", ppd: "1" })); return R(z, 1 / cabs(r[0].get("i(viprb_a1)"), 0), 0.25, "Ω"); } }));
// noise figure
[["50", 16.85, 10 * Math.log10(2), "1"], ["200", 16.85, 10 * Math.log10(1.25), "1"], ["50", 27, 10 * Math.log10(1 + 300.15 / 290), "1"], ["50", 16.85, 10 * Math.log10(2), "0.25"]].forEach(([rt, tc, nf, am]) => VTESTS.splice(VTESTS.findIndex(t => t.g === "Op-amp"), 0, { g: "Noise", name: `Noise figure of a resistive termination: Rs 50 Ω, shunt ${rt} Ω, ${tc} °C${am !== "1" ? `, source amplitude ${am} V` : ""}`, exp: `${nf.toFixed(4)} dB`, run: async () => {
  const d = tdoc(); tp(d, "VAC", ["a", "0"], { sig: "none", off: "0", acm: am, rs: "50" }, { ref: "VN" }); tp(d, "R", ["a", "0"], { value: rt }); const pr = tp(d, "vprobe", ["a"], {}, { ref: "OUT" });
  const r = await runDoc(d, tgraph("noise", { src: "VN", out: pr.id, fstart: "1meg", fstop: "1meg", ppd: "1", temp: String(tc) })); const y = nfCol(r[0], `nf:50:${tc + 273.15}`);
  return { ...R(nf, y[0], 2e-4, "dB"), exp: nf, show: `${y[0].toFixed(4)} dB` }; } }));
[["50", 8.06], ["200", 4.74]].forEach(([rt, nf]) => VTESTS.push({ g: "Models vs datasheet", name: `LMH6629 G = +10, Rs 50 Ω, shunt ${rt} Ω: noise figure vs. hand analysis (en 0.69 nV/√Hz, in 2.6 pA/√Hz)`, exp: `${nf} dB`, run: async () => {
  const e = libGet("LMH6629"); if (!e) return { skip: true, note: "not in library" };
  if (e.mk) await ensureModels();
  const d = tdoc(); tp(d, "VDC", ["vp", "0"], { dc: "2.5" }); tp(d, "VDC", ["vn", "0"], { dc: "-2.5" }); tp(d, "VAC", ["inp", "0"], { sig: "none", off: "0", acm: "1", rs: "50" }, { ref: "VN" });
  tp(d, "R", ["inp", "0"], { value: rt }); tp(d, "R", ["n", "0"], { value: "27.4" }); tp(d, "R", ["n", "out"], { value: "249" }); tp(d, "R", ["out", "0"], { value: "500" }); const pr = tp(d, "vprobe", ["out"], {}, { ref: "OUT" });
  tp(d, "lib", libPins(e).map(q => ({ inp: "inp", inm: "n", out: "out", vp: "vp", vn: "vn" }[q.role] || (/comp/i.test(q.name) ? "vp" : "nc_" + q.name.replace(/\W/g, "")))), {}, { lib: e.name });
  const r = await runDoc(d, tgraph("noise", { src: "VN", out: pr.id, fstart: "10meg", fstop: "10meg", ppd: "1", temp: "16.85" })); const y = nfCol(r[0], "nf:50:290");
  return { ...R(nf, y[0], 0.03, "dB"), exp: nf, show: `${y[0].toFixed(2)} dB` }; } }));
// large signal: an analytic non-linearity y = x + 0.2·x² − 0.1·x³ (behavioural source) — fundamental, H2, H3 and the 1 dB point are known exactly
const LSPOLY = { name: "TSL_POLY3", kind: "bead", cat: "bead", subckt: "TSL_POLY3", pins: ["in", "out"], pinNames: ["in", "out"], roles: {}, model: ".subckt TSL_POLY3 in out\nRIN in 0 1meg\nB1 out 0 V=v(in)+0.2*v(in)*v(in)-0.1*v(in)*v(in)*v(in)\n.ends", source: "test" };
async function lsPolyRun(A, f = 1e6) {
  ULIB.push(LSPOLY); reindexLib();
  try {
    const d = tdoc(); tp(d, "VAC", ["in", "0"], { sig: "sine", off: "0", amp: "1", freq: "1k", rs: "0" }, { ref: "VS" }); tp(d, "lib", ["in", "out"], {}, { lib: "TSL_POLY3" }); tp(d, "R", ["out", "0"], { value: "1k" });
    const g = { ...newGraph("ls"), set: { ...lsDefaults([], []), src: "VS", unit: "V" } }, pt = { x: A, amp: A, f }; g._ls = pt;
    const r = await runDoc(d, g), t = r[0].x, h = lsHarm(t, r[0].get("v(out)").re, f, 4, 100), hi = lsHarm(t, r[0].get("v(in)").re, f, 4, 100);
    return { o1: Math.hypot(...h[0]), h2: Math.hypot(...h[1]), h3: Math.hypot(...h[2]), dc: h[3], i1: Math.hypot(...hi[0]) };
  } finally { ULIB = ULIB.filter(e => e !== LSPOLY); reindexLib(); }
}
async function specRun(rows, set, parts = d => tp(d, "R", ["in", "0"], { value: "1k" }), out = "v(in)", o = {}) {
  const v = { ...PDEF.VAC.def, sig: "multi", off: "0", acm: "1", tunit: "V", rs: "0", ...o }; mtSet(v, rows);
  const d = tdoc(); tp(d, "VAC", ["in", "0"], v); parts(d); const r = (await runDoc(d, tgraph("spec", { ppp: "50", ...set })))[0], c = specCols(r.raw, [{ v: out }], r.plan);
  return f => c.cols[1].re[Math.round(f / r.plan.df)];
}
VTESTS.push(
  { g: "Spectrum", name: "Multi-tone source: 10 MHz 1 V + 13 MHz 0.1 V + 3 MHz square 0.5 V, 3rd harmonic of the square", exp: "4·0.5/(3π) = 0.21221 V", run: async () => { const a = await specRun([{ f: "10M", a: "1" }, { f: "13M", a: "0.1" }, { t: "square", f: "3M", a: "0.5", d: "50" }], { fstop: "50M" }); const w = 2 / (3 * Math.PI), e = [[a(10e6), 1], [a(13e6), .1], [a(9e6), w]].map(([g, x]) => Math.abs(g / x - 1)); const r = R(w, a(9e6), 0.003, "V"); r.pass = r.pass && Math.max(...e) < 0.003; return r; } },
  { g: "Spectrum", name: "FM tone, index 2: second sideband", exp: "J₂(2) = 0.35283 V", run: async () => { const a = await specRun([{ t: "fm", f: "100M", a: "1", m: "2M", d: "4M" }], {}); return R(0.3528340, a(104e6), 0.003, "V"); } },
  { g: "Spectrum", name: "Two tones through an RC low-pass (fc = 100 MHz): level at 1 GHz", exp: "0.5/√101 = 49.75 mV", run: async () => { const a = await specRun([{ f: "100M", a: "0.5" }, { f: "1G", a: "0.5" }], {}, d => { tp(d, "R", ["in", "out"], { value: "1k" }); tp(d, "C", ["out", "0"], { value: "1.5915494p" }); }, "v(out)"); return R(0.5 / Math.sqrt(101), a(1e9), 0.005, "V"); } },
  { g: "Large signal", name: "y = x + 0.2x² − 0.1x³ at 1 V: fundamental, H2, H3, DC (exact: 0.925, 0.1, 0.025, 0.1 V)", exp: "−0.677 dB · −19.32 · −31.36 dBc", run: async () => {
    const m = await lsPolyRun(1), g = 20 * Math.log10(m.o1 / m.i1), h2 = 20 * Math.log10(m.h2 / m.o1), h3 = 20 * Math.log10(m.h3 / m.o1);
    const eg = 20 * Math.log10(0.925), e2 = 20 * Math.log10(0.1 / 0.925), e3 = 20 * Math.log10(0.025 / 0.925), err = Math.max(Math.abs(g - eg), Math.abs(h2 - e2), Math.abs(h3 - e3), Math.abs(m.dc - 0.1) * 100);
    return { exp: eg, got: g, err, tol: 0.01, unit: "dB", pass: err < 0.01, show: `${g.toFixed(4)} dB · H2 ${h2.toFixed(3)} · H3 ${h3.toFixed(3)} dBc · DC ${m.dc.toFixed(5)} V` }; } },
  { g: "Large signal", name: "Same non-linearity: input 1 dB compression point (exact: A = 1.20416 V)", exp: "−1.000 dB at 1.20416 V", run: async () => {
    const A = Math.sqrt((1 - 10 ** (-1 / 20)) / 0.075), m = await lsPolyRun(A), g = 20 * Math.log10(m.o1 / m.i1);
    return { ...R(-1, g, 0.005, "dB"), exp: -1, show: `${g.toFixed(4)} dB at ${A.toFixed(5)} V` }; } },
  { g: "Large signal", name: "Small signal: same circuit at 1 mV — gain 0 dB, H3 = 0.1·A³/4 → −152.0 dBc", exp: "0.000 dB · −152.04 dBc", run: async () => {
    const m = await lsPolyRun(1e-3), g = 20 * Math.log10(m.o1 / m.i1), h3 = 20 * Math.log10(m.h3 / m.o1), e3 = 20 * Math.log10(0.025e-9 / (1e-3 - 0.075e-9));
    return { exp: e3, got: h3, err: Math.max(Math.abs(g), Math.abs(h3 - e3)), tol: 0.3, unit: "dB", pass: Math.abs(g) < 0.001 && Math.abs(h3 - e3) < 0.3, show: `gain ${g.toFixed(5)} dB · H3 ${h3.toFixed(2)} dBc` }; } });
// models checked against their datasheets (typical values) — looser tolerance, model fidelity rather than engine accuracy
const DSTESTS = [
  ["LMH6629", "G = +10 (RF 249 Ω, RG 27.4 Ω, COMP high), ±2.5 V: −3 dB", 900e6, 0.2, { rf: "249", rg: "27.4", vs: 2.5 }],
  ["OPA627", "G = +2, ±15 V: −3 dB ≈ GBW/2 (GBW 16 MHz)", 8e6, 0.3, { rf: "1k", rg: "1k", vs: 15 }],
  ["OP27", "G = +2, ±15 V: −3 dB ≈ GBW/2 (GBW 8 MHz)", 4e6, 0.3, { rf: "1k", rg: "1k", vs: 15 }],
  ["LM741", "G = +2, ±15 V: −3 dB ≈ GBW/2 (GBW ≈ 1 MHz)", 0.5e6, 0.3, { rf: "1k", rg: "1k", vs: 15 }]
];
// RF transistors: transition frequency from the short-circuit current gain h21 (Ie = 10 mA, Vce ≈ 3 V)
[["BFP405", 25e9, 0.2], ["BFR92A", 5e9, 0.3], ["NE85633", 7e9, 0.3]].forEach(([pn, ft, tol]) => VTESTS.push({ g: "Models vs datasheet", name: `${pn}: transition frequency fT (h21 = 1, extrapolated −20 dB/dec)`, exp: fmtEng(ft, "Hz", 3), run: async () => {
  const e = libGet(pn); if (!e) return { skip: true, note: "not in library" };
  if (e.mk) await ensureModels();
  const d = tdoc(); tp(d, "VDC", ["vcc", "0"], { dc: "3" }); tp(d, "iprobe", ["vcc", "c"], {}, { ref: "A1" });
  tp(d, "L", ["b", "0"], { value: "1" }); tp(d, "I", ["0", "b"], { dc: "0", acm: "1" }); tp(d, "I", ["e", "vee"], { dc: "10m", acm: "0" }); tp(d, "VDC", ["vee", "0"], { dc: "-10" }); tp(d, "C", ["e", "0"], { value: "1" });
  tp(d, "lib", libPins(e).map(q => ({ c: "c", b: "b", e: "e" }[q.role] || "0")), {}, { lib: e.name });
  const r = await runDoc(d, tgraph("ac", { fstart: "10meg", fstop: "200g", ppd: "40" })); const f = r[0].x, h = f.map((_, i) => cabs(r[0].get("i(viprb_a1)"), i));
  const lvl = Math.max(2, Math.min(10, h[0] / 5)), fx = crossLog(f, h.map(Math.log10), Math.log10(lvl));
  return R(ft, fx * lvl, tol, "Hz", `hFE ${h[0].toFixed(0)}`); } }));
VTESTS.push({ g: "Models vs datasheet", name: "J310 JFET: IDSS at Vds = 10 V, Vgs = 0", exp: "24 … 60 mA", run: async () => {
  const d = tdoc(); tp(d, "VDC", ["vd", "0"], { dc: "10" }); tp(d, "iprobe", ["vd", "dr"], {}, { ref: "A1" }); tp(d, "J", ["dr", "0", "0"], { model: "J310" });
  const r = await runDoc(d, tgraph("op", {})); const id = r[0].get("i(viprb_a1)").re[0];
  return { ...R(42e-3, id, 18 / 42, "A"), note: "datasheet range" }; } });
VTESTS.push({ g: "Models vs datasheet", name: "MSA-0686 MMIC, Vcc 12 V / 531 Ω / choke: |S21| at 0.5 GHz (50 Ω)", exp: "≈ 20 dB", run: async () => {
  const e = libGet("MSA0686"); if (!e) return { skip: true, note: "not in library" };
  if (e.mk) await ensureModels();
  const d = tdoc(); tp(d, "VDC", ["vcc", "0"], { dc: "12" }); tp(d, "R", ["vcc", "bt"], { value: "531" }); tp(d, "L", ["bt", "out"], { value: "10u" });
  tp(d, "VAC", ["src", "0"], { sig: "none", off: "0", acm: "1" }); tp(d, "R", ["src", "a"], { value: "50" }); tp(d, "C", ["a", "in"], { value: "10n" }); tp(d, "C", ["out", "o2"], { value: "10n" }); tp(d, "R", ["o2", "0"], { value: "50" });
  tp(d, "lib", libPins(e).map(q => ({ out: "out", inp: "in", gnd: "0" }[q.role] || "0")), {}, { lib: e.name });
  const r = await runDoc(d, tgraph("ac", { fstart: "400meg", fstop: "600meg", ppd: "200" })); const f = r[0].x, y = f.map((_, i) => db(2 * cabs(r[0].get("v(o2)"), i)));
  return R(20, interpX(f, y, 0.5e9), 0.075, "dB"); } });
DSTESTS.forEach(([pn, what, exp, tol, o]) => VTESTS.push({ g: "Models vs datasheet", name: `${pn}: ${what}`, exp: fmtEng(exp, "Hz", 3), lib: pn, run: async () => {
  const e = libGet(pn); if (!e) return { skip: true, note: "not in library" };
  if (e.mk) await ensureModels();
  const d = tdoc(); tp(d, "VDC", ["vp", "0"], { dc: String(o.vs) }); tp(d, "VDC", ["vn", "0"], { dc: String(-o.vs) }); tp(d, "VAC", ["in", "0"], { sig: "none", off: "0", acm: "1" });
  tp(d, "R", ["n", "0"], { value: o.rg }); tp(d, "R", ["n", "out"], { value: o.rf }); tp(d, "R", ["out", "0"], { value: "1k" });
  const nets = libPins(e).map(q => ({ inp: "in", inm: "n", out: "out", vp: "vp", vn: "vn" }[q.role] || (/comp/i.test(q.name) ? "vp" : "nc_" + q.name.replace(/\W/g, ""))));
  tp(d, "lib", nets, {}, { lib: e.name });
  const r = await runDoc(d, tgraph("ac", { fstart: "1k", fstop: "10g", ppd: "100" })); const f = r[0].x, y = f.map((_, i) => db(cabs(r[0].get("v(out)"), i)));
  return R(exp, crossLog(f, y, y[0] - 3.0103), tol, "Hz"); } }));
let vtRun = null;
function verifyDialog() {
  const rows = VTESTS.map((t, i) => `<tr data-i="${i}"><td>${esc(t.g)}</td><td>${esc(t.name)}</td><td>${esc(t.exp)}</td><td class="vg">—</td><td class="ve">—</td><td class="vs">·</td></tr>`).join("");
  openDlg({ title: "Verification tests", wide: true, body: `<p class="note">Each test builds a small circuit with a closed-form answer and runs it through the same path as your schematics — connectivity, netlist, ngspice, result parsing and the measurement code — then compares the result with the hand-calculated value. The last group compares library models with typical datasheet values (looser tolerance, because a macro-model is an approximation of the part).</p><div id="vtSum" class="note"></div><div style="overflow:auto;max-height:58vh"><table class="vt"><tr><th>Area</th><th>Test</th><th>Expected</th><th>Simulated</th><th>Error / tol.</th><th></th></tr>${rows}</table></div>`,
    buttons: [{ label: "Close" }, { label: "Run all tests", cls: "pri", act: () => { runVerify(); return false; } }] });
}
async function runVerify() {
  if (vtRun) return; if (running) { toast("Wait for the running simulation to finish."); return; }
  if (!ready) { toast("The engine is still loading."); return; }
  vtRun = true; let pass = 0, fail = 0, skip = 0; const t0 = performance.now();
  for (let i = 0; i < VTESTS.length; i++) {
    const t = VTESTS[i], tr = dlg.querySelector(`tr[data-i="${i}"]`); if (!tr) break;
    tr.querySelector(".vs").textContent = "…";
    let r; try { r = await t.run(); } catch (e) { r = { pass: false, error: e.message || String(e) }; }
    const cell = (c, v) => { const el = tr.querySelector(c); if (el) el.textContent = v; };
    if (r.skip) { skip++; cell(".vg", r.note || "skipped"); cell(".vs", "–"); continue; }
    if (r.error) { fail++; cell(".vg", r.error); cell(".vs", "✗"); tr.className = "bad"; continue; }
    cell(".vg", (r.show || fmtEng(r.got, r.unit, 6)) + (r.note ? `  (${r.note})` : ""));
    cell(".ve", r.exp === 0 ? fmtEng(r.err, r.unit, 2) : `${(r.err * 100).toPrecision(2)} % / ${(r.tol * 100).toPrecision(2)} %`);
    cell(".vs", r.pass ? "✓" : "✗"); tr.className = r.pass ? "ok" : "bad"; r.pass ? pass++ : fail++;
    const sum = $("#vtSum", dlg); if (sum) sum.textContent = `${pass} passed · ${fail} failed${skip ? ` · ${skip} skipped` : ""} · ${((performance.now() - t0) / 1000).toFixed(1)} s`;
  }
  vtRun = null;
}
window.__verify = { VTESTS, runVerify, verifyDialog };

// ================================================================ theme
let userTheme = LS.get("spicelab.theme") || "auto", viewerTheme = document.documentElement.getAttribute("data-theme"), lastSet;
const THEMES = { auto: ["Auto", '<path d="M10 3a7 7 0 1 0 0 14z" fill="currentColor"/><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.6"/>'], light: ["Light", '<circle cx="10" cy="10" r="3.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 1.8v2.4M10 15.8v2.4M1.8 10h2.4M15.8 10h2.4M4.2 4.2l1.7 1.7M14.1 14.1l1.7 1.7M4.2 15.8l1.7-1.7M14.1 5.9l1.7-1.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>'], dark: ["Dark", '<path d="M16.5 12.3A7 7 0 0 1 7.7 3.5a7 7 0 1 0 8.8 8.8z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'] };
function applyTheme() {
  const v = userTheme === "auto" ? viewerTheme : userTheme; lastSet = v || null;
  if (v) document.documentElement.setAttribute("data-theme", v); else document.documentElement.removeAttribute("data-theme");
  const b = $("#bTheme"), [nm, ic] = THEMES[userTheme];
  b.innerHTML = `<svg width="18" height="18" viewBox="0 0 20 20">${ic}</svg>`; b.title = `Theme: ${nm} (click to change)`;
  requestAnimationFrame(() => { if (doc) doc.layout.panes.forEach(id => id && id !== "sch" && drawGraph(id)); });
}
new MutationObserver(() => { const v = document.documentElement.getAttribute("data-theme"); if (v !== lastSet) { viewerTheme = v; if (userTheme === "auto") applyTheme(); else { lastSet = userTheme; document.documentElement.setAttribute("data-theme", userTheme); } } }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme()); } catch {}
$("#bTheme").addEventListener("click", () => { userTheme = { auto: "light", light: "dark", dark: "auto" }[userTheme]; LS.set("spicelab.theme", userTheme); applyTheme(); toast(`Theme: ${THEMES[userTheme][0]}`); });

// ================================================================ toolbar & keyboard
$$("[data-tool]").forEach(b => b.addEventListener("click", () => { setTool(b.dataset.tool); b.blur(); }));
$("#bUndo").onclick = undo; $("#bRedo").onclick = redo;
$("#bParts").onclick = () => partsBrowser("");
$("#bNote").onclick = addNote;
$("#bFit").onclick = () => { const g = gById(focusedId()); if (g) { fitGraph(g.id); return; } if (!isShown("sch")) showTab("sch"); fit(); render(); };
$("#bSim").onclick = e => simMenu(e.currentTarget);
$("#bRun").onclick = () => running ? stopSim() : runGraphs(doc.graphs);
$("#bWin").onclick = e => winMenu(e.currentTarget);
$("#bFile").onclick = e => fileMenu(e.currentTarget);
$("#bEdit").onclick = e => editMenu(e.currentTarget);
$("#bNet").onclick = showNetlist; $("#bLog").onclick = showLog;
$("#sig").onclick = showAbout; $("#sig").onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showAbout(); } };
const typing = () => { const a = document.activeElement; return a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT"); };
document.addEventListener("keyup", e => { if (e.key === "Control" && drag && drag.brk) { drag.brk = false; applyDrag(drag); render(); } });
document.addEventListener("keydown", e => {
  if (e.key === "Control" && drag && !drag.brk) { drag.brk = true; applyDrag(drag); render(); }
  const mod = e.ctrlKey || e.metaKey, k = e.key, kl = k.toLowerCase();
  if ((mod && k === "Enter") || k === "F5") { e.preventDefault(); if (!running) runGraphs(doc.graphs); return; }
  if (modal.classList.contains("on")) { if (k === "Escape") closeDlg(); return; }
  if (menuEl.classList.contains("on")) { if (k === "Escape") closeMenu(); return; }
  if (mod && kl === "k") { e.preventDefault(); partsBrowser(""); return; }
  if (mod && kl === "p") { e.preventDefault(); exportPDF(); return; }
  if (mod && kl === "s") { e.preventDefault(); exportDlg(); return; }
  if (typing()) return;
  if (mod && kl === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && kl === "y") { e.preventDefault(); redo(); return; }
  const fg = gById(focusedId());
  if (fg) {   // graph focused: marker keys
    const st = VS[fg.id];
    if (k === "Escape" && st && st.placing) { endPlacing(fg); return; }
    if ((k === "Delete" || k === "Backspace") && st && st.selCur) { e.preventDefault(); delCursor(fg, st.selCur); return; }
    if (k === "Escape" && st && st.selCur) { st.selCur = null; drawGraph(fg.id); return; }
  }
  if (focusedId() !== "sch") return;
  if (mod && kl === "c") { e.preventDefault(); copySel(false); return; }
  if (mod && kl === "x") { e.preventDefault(); copySel(true); return; }
  if (mod && kl === "v") { if (clip) { e.preventDefault(); startPaste(); } return; }
  if (mod && kl === "d") { e.preventDefault(); duplicate(); return; }
  if (mod && !e.altKey && k.startsWith("Arrow")) { const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k]; if (v && nudgeSel(v[0], v[1], e.shiftKey)) e.preventDefault(); return; }
  if (mod && kl === "a") { e.preventDefault(); selectAll(); return; }
  if (mod || e.altKey) return;
  if (k === "Escape") { if (cancelOp()) return; if (draft) finishWire(false); setTool("select"); sel.clear(); segSel = null; render(); return; }
  if (k === " ") { e.preventDefault(); if (drag) { drag.rot = (drag.rot + 1) & 3; applyDrag(drag); render(); } else if (draft) { draft.hv = !draft.hv; render(); } else if (ghost) { ghost.rot = (ghost.rot + 1) & 3; render(); } else if (tool === "paste") rotatePaste(); else rotateSel(); return; }
  if (k === "Tab") { if (selectNet()) e.preventDefault(); return; }
  if (kl === "x") { if (ghost) { ghost.mir = !ghost.mir; render(); } else if (drag) { drag.mir = !drag.mir; applyDrag(drag); render(); } else mirrorSel(); return; }
  if (k === "Delete" || k === "Backspace") { e.preventDefault(); delSel(); return; }
  if (k === "Enter") { const ps = doc.parts.filter(p => sel.has(p.id)); if (ps.length === 1) { e.preventDefault(); propsDialog(ps[0]); } return; }
  if (kl === "w") { setTool("wire"); return; }
  if (kl === "e") { if (toggleOff()) e.preventDefault(); return; }
  if (kl === "f") { fit(); render(); }
});

// ================================================================ boot
async function loadData(id, file, gz) {
  const el = document.getElementById(id);
  if (el) return JSON.parse(gz ? await gunzipB64(id, true) : el.textContent);
  const r = await fetch(new URL(file, import.meta.url)); return r.json();
}
async function boot() {
  applyTheme(); setRunBtn();
  // a library pack in this browser wins (it can be newer); else the library built into this copy; else generic parts only
  const pk = await kvGet("pack");
  if (pk && pk.lib) { libSrc = "pack"; packInfo = pk.info || null; LIB = pk.lib; MODELS = pk.mod; modelsP = Promise.resolve(pk.mod); }
  else { try { LIB = await loadData(document.getElementById("lib-gz") ? "lib-gz" : "lib-json", "./library.json", !!document.getElementById("lib-gz")); libSrc = "bundled"; } catch (e) { LIB = []; libSrc = "none"; } }
  reindexLib();
  doc = loadDoc();
  setTool("select"); renderWork(); updUndo();
  if (libSrc === "pack") { DEV = addGen(new Map(pk.dev.map(e => [e.n.toLowerCase(), e]))); netCache = null; render(); }
  else if (libSrc === "bundled") await loadData("dev-gz", "./devices.json", true).then(d => { DEV = addGen(new Map(d.map(e => [e.n.toLowerCase(), e]))); netCache = null; render(); }).catch(e => console.warn("devices.json", e));
  startWorker();
  if (libSrc === "bundled") setTimeout(() => ensureModels().catch(e => console.warn("models.json", e)), 1500);
  if (libSrc === "none") { DEV = addGen(new Map()); render(); MODELS = {}; modelsP = Promise.resolve(MODELS); setTimeout(() => toast("Manufacturer parts are not loaded. File → Parts library pack… to load yours."), 1200); }
  window.addEventListener("resize", () => { if (isShown("sch")) render(); });
}
boot();
window.__spicelab = { pinsW, propsDialog, libCount, partsBrowser, packDialog, get DEV() { return DEV; }, get doc() { return doc; }, get view() { return view; }, RES, VS, toS: (x, y) => { const r = svg.getBoundingClientRect(); return [r.left + view.tx + view.s * x, r.top + view.ty + view.s * y]; }, buildNetlist, runGraphs, showTab, gById, traceMap, nets, fixPoly, changed, setTool, get sel() { return sel; }, get segSel() { return segSel; }, useDoc, newGraph, unconnected, parseEng, FROZEN, get circuitRev() { return circuitRev; }, textLayout, uploadDialog, fixLayout, renderWork, get tool() { return tool; }, get ghost() { return ghost; } };
}
