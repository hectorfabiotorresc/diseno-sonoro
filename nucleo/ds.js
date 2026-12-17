// Cargador del núcleo ds:: (módulo ES; sin dependencias). Sirve en la página, en un Worker, en Node y, recibiendo el
// módulo ya compilado, dentro de un AudioWorklet. Documentación: LEEME_API.md
export const TIPOS = { umbral: 0, niebla: 1, punto: 2, espectral: 3, golpe: 4, ambiente: 5, paso: 6 };

const imitarWasi = () => new Proxy({}, { get: (_, n) => (n === "proc_exit" ? () => { throw new Error("ds: proc_exit"); } : () => 0) });

/** fuente: URL/Request/string, ArrayBuffer, Uint8Array o WebAssembly.Module. */
export async function cargarModulo(fuente) {
  if (fuente instanceof WebAssembly.Module) return fuente;
  if (fuente instanceof ArrayBuffer || ArrayBuffer.isView(fuente)) return WebAssembly.compile(fuente);
  const r = await fetch(fuente);
  if (!r.ok) throw new Error(`ds.wasm: HTTP ${r.status}`);
  return WebAssembly.compile(await r.arrayBuffer());      // no exige el tipo MIME application/wasm
}

/** Síncrono: es lo que necesita el constructor de un AudioWorkletProcessor. */
export function instanciar(modulo) {
  const importes = {};
  for (const i of WebAssembly.Module.imports(modulo)) importes[i.module] ??= imitarWasi();
  const e = new WebAssembly.Instance(modulo, importes).exports;
  e._initialize?.();
  return e;
}

function leerTexto(e, p) {                                  // AudioWorkletGlobalScope no siempre tiene TextDecoder
  const b = new Uint8Array(e.memory.buffer);
  let s = "";
  while (b[p]) {
    const c = b[p++];
    if (c < 0x80) s += String.fromCharCode(c);
    else if (c < 0xe0) s += String.fromCharCode(((c & 31) << 6) | (b[p++] & 63));
    else { const d = b[p++]; s += String.fromCharCode(((c & 15) << 12) | ((d & 63) << 6) | (b[p++] & 63)); }
  }
  return s;
}

export function tabla(e, tipo) { return JSON.parse(leerTexto(e, e.ds_tabla(TIPOS[tipo] ?? tipo))); }

export class Motor {
  /** @param e lo que devuelve instanciar() @param tipo "umbral" | "niebla" | "punto" | "espectral" | "golpe" | "ambiente" | "paso" */
  constructor(e, tipo, fs = 48000, bloque = 128) {
    this.e = e; this.tipo = tipo;
    this.h = e.ds_crear(TIPOS[tipo] ?? -1);
    if (!this.h) throw new Error(`ds: tipo desconocido «${tipo}»`);
    this.tabla = tabla(e, tipo);
    this.indice = Object.fromEntries(this.tabla.parametros.map((p, i) => [p.id, i]));
    this.indiceMedida = Object.fromEntries(this.tabla.medidas.map((m, i) => [m, i]));
    this.preparar(fs, bloque);
  }
  preparar(fs, bloque) { this.fs = fs; this.bloque = bloque; this.e.ds_preparar(this.h, fs, bloque); this.pl = this.e.ds_canal(this.h, 0); this.pr = this.e.ds_canal(this.h, 1); this.vistas(true); }
  vistas(forzar) {                                          // si la memoria crece, las vistas viejas quedan vacias
    const m = this.e.memory.buffer;
    if (forzar || this.L.buffer !== m) { this.L = new Float32Array(m, this.pl, this.bloque); this.R = new Float32Array(m, this.pr, this.bloque); }
  }
  fijar(id, v) { const i = typeof id === "number" ? id : this.indice[id]; if (i === undefined) throw new Error(`ds: parametro «${id}»`); this.e.ds_parametro(this.h, i, Number(v)); }
  valor(id) { return this.e.ds_valor(this.h, this.indice[id]); }
  medida(id) { return this.e.ds_medida(this.h, this.indiceMedida[id]); }
  medidas() { const o = {}; for (const m of this.tabla.medidas) o[m] = this.medida(m); return o; }
  latencia() { return this.e.ds_latencia(this.h); }
  /** Didáctico: opción "suavizado" o "limpieza"; si = false la apaga. */
  opcion(nombre, si) { this.e.ds_opcion(this.h, nombre === "suavizado" ? 0 : 1, si ? 1 : 0); }
  respuesta(f) { return this.e.ds_respuesta(this.h, f, this.fs); }
  reiniciar() { this.e.ds_reiniciar(this.h); }
  /** Golpe: en la próxima muestra. fuerza 0-1; nota MIDI (60 = el objeto tal como está). */
  golpear(fuerza, nota = 60) { this.e.ds_golpear(this.h, fuerza, nota); }
  /** Paso: segundo de la línea de tiempo en la próxima muestra. */
  tiempo(segundos, corre = true) { this.e.ds_tiempo(this.h, segundos, corre ? 1 : 0); }
  /** Paso con guia = 2: x 0-1 a lo ancho del cuadro; y 0 cerca, 1 lejos. */
  lugar(x, y = 0) { this.e.ds_lugar(this.h, x, y); }
  /** Procesa n <= bloque muestras. sl/sr pueden ser el mismo arreglo que el/er. er/sr nulos = mono. */
  procesar(el, er, sl, sr, n = el.length) {
    this.vistas(false);
    this.L.set(n === el.length ? el : el.subarray(0, n));
    if (er) this.R.set(n === er.length ? er : er.subarray(0, n));
    this.e.ds_procesar(this.h, n, er ? 2 : 1);
    this.vistas(false);
    sl.set(n === this.bloque ? this.L : this.L.subarray(0, n));
    if (sr) sr.set(er ? (n === this.bloque ? this.R : this.R.subarray(0, n)) : (n === this.bloque ? this.L : this.L.subarray(0, n)));
  }
  /** Niebla: [{retrasoMs, pan, duracionMs, tono, amplitud}] de los granos nacidos desde la última llamada. */
  granos() {
    const n = this.e.ds_granos(this.h), v = new Float32Array(this.e.memory.buffer, this.e.ds_lote(this.h), n * 5), s = [];
    for (let i = 0; i < n; i++) s.push({ retrasoMs: v[5 * i], pan: v[5 * i + 1], duracionMs: v[5 * i + 2], tono: v[5 * i + 3], amplitud: v[5 * i + 4] });
    return s;
  }
  destruir() { if (this.h) this.e.ds_destruir(this.h); this.h = 0; }
}

/** Fuera de línea: pasa un audio entero. automatizar(tSegundos, motor) se llama antes de cada bloque (opcional). */
export function procesarEntero(e, tipo, { fs, izquierda, derecha = null, parametros = {}, bloque = 256, colaSeg = 0, automatizar = null }) {
  const m = new Motor(e, tipo, fs, bloque);
  for (const [k, v] of Object.entries(parametros)) m.fijar(k, v);
  m.reiniciar();                                            // arranca ya en los valores pedidos, sin deslizarse
  const n = izquierda.length + Math.round(colaSeg * fs), L = new Float32Array(n), R = new Float32Array(n);
  L.set(izquierda); R.set(derecha ?? izquierda);
  for (let p = 0; p < n; p += bloque) {
    automatizar?.(p / fs, m);
    const k = Math.min(bloque, n - p), a = L.subarray(p, p + k), b = R.subarray(p, p + k);
    m.procesar(a, b, a, b, k);
  }
  const medidas = m.medidas();
  m.destruir();
  return { izquierda: L, derecha: R, medidas };
}

/** Crea el AudioWorkletNode ya listo. urlWorklet = URL de ds-worklet.js (al lado de ds.js). */
export async function crearNodo(contexto, tipo, { urlWasm, urlWorklet, parametros = {} }) {
  const modulo = await cargarModulo(urlWasm);
  await contexto.audioWorklet.addModule(urlWorklet);
  const nodo = new AudioWorkletNode(contexto, "ds-motor", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { modulo, tipo, parametros } });
  nodo.fijar = (id, v) => nodo.port.postMessage({ que: "parametro", id, v });
  nodo.opcion = (id, si) => nodo.port.postMessage({ que: "opcion", id, si });
  nodo.reiniciar = () => nodo.port.postMessage({ que: "reiniciar" });
  await new Promise((ok, mal) => { nodo.port.addEventListener("message", (m) => { if (m.data.que === "listo") { nodo.tabla = m.data.tabla; ok(); } else if (m.data.que === "error") mal(new Error(m.data.texto)); }); nodo.port.start(); });
  return nodo;                                              // mensajes: {que:"medidas", medidas, granos}
}
