// AudioWorkletProcessor del nucleo ds::. Se carga con audioWorklet.addModule (modulo ES: puede importar ds.js).
import { instanciar, Motor } from "./ds.js";

class DsMotor extends AudioWorkletProcessor {
  constructor(o) {
    super();
    try {
      const { modulo, tipo, parametros = {} } = o.processorOptions;
      this.m = new Motor(instanciar(modulo), tipo, sampleRate, 128);
      for (const [k, v] of Object.entries(parametros)) this.m.fijar(k, v);
      this.m.reiniciar();
      this.port.postMessage({ que: "listo", tabla: this.m.tabla, latencia: this.m.latencia() });
    } catch (e) { this.port.postMessage({ que: "error", texto: String(e) }); }
    this.cuenta = 0; this.cero = new Float32Array(128);
    this.port.onmessage = ({ data }) => {
      if (!this.m) return;
      if (data.que === "parametro") this.m.fijar(data.id, data.v);
      else if (data.que === "opcion") this.m.opcion(data.id, data.si);
      else if (data.que === "reiniciar") this.m.reiniciar();
      else if (data.que === "cerrar") { this.m.destruir(); this.m = null; }
    };
  }
  process([ent], [sal]) {
    if (!this.m) return false;
    const n = sal[0].length, el = ent[0] ?? this.cero, er = ent[1] ?? el;
    this.m.procesar(el, er, sal[0], sal[1] ?? null, n);
    if (++this.cuenta >= 12) {                              // unas 31 veces por segundo a 48 kHz
      this.cuenta = 0;
      this.port.postMessage({ que: "medidas", medidas: this.m.medidas(), granos: this.m.tipo === "niebla" ? this.m.granos() : undefined });
    }
    return true;
  }
}
registerProcessor("ds-motor", DsMotor);
