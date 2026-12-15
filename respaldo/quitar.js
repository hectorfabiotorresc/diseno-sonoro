// Solo si la pagina no tiene WebAssembly: el AudioWorklet debe usar la misma copia en JavaScript que la pagina.
try { delete globalThis.WebAssembly; } catch (e) { /* ya no existe */ }
