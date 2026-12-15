// Completa nucleo/sin_wasm.js para este nucleo, que si importa funciones WASI: declara sus importes y acepta un modulo sin
// funciones dentro (un AudioWorklet no puede recibirlas por mensaje). Guion clasico: pagina y AudioWorkletGlobalScope.
(function () {
  var W = globalThis.WebAssembly, F = (globalThis.__nucleosSinWasm || [])[0];
  if (!W || !W.__respaldo || !F || W.__ajustado) return;
  var I = W.Instance;
  W.Module.imports = function () { return (F.importes || []).map(function (m) { return { module: m, name: "", kind: "function" }; }); };
  W.Instance = function (m, imp) { return new I(m && m.__fabrica ? m : { __fabrica: F }, imp); };
  W.__ajustado = true;
})();
