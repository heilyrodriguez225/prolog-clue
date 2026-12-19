// Prueba de viabilidad: arranca swipl-wasm, carga la IA y mide las decisiones.
// swipl-bundle.js es un script clásico (se carga en index.html) que define SWIPL.
const SWIPL = window.SWIPL;

const $ = (id) => document.getElementById(id);
const pausa = () => new Promise((r) => setTimeout(r, 30));  // deja pintar la pantalla
const LIMITE_MS = 2000;                                      // el tope de decisión del proyecto
const ARCHIVOS = ['juego', 'deduccion', 'ia', 'bench'];

function dispositivo() {
  return {
    navegador: navigator.userAgent,
    nucleos: navigator.hardwareConcurrency ?? '?',
    memoria_gb: navigator.deviceMemory ?? '?',
    pantalla: `${screen.width}x${screen.height} @${window.devicePixelRatio}`,
  };
}

const medir = async (f) => { const t = performance.now(); const r = await f(); return [Math.round(performance.now() - t), r]; };

async function ejecutar() {
  $('ir').disabled = true;
  $('salida').innerHTML = '';
  const estado = (t) => { $('estado').textContent = t; return pausa(); };
  const arranque = {};
  try {
    await estado('Arrancando Prolog (WASM)…');
    let P;
    [arranque.wasm_ms, P] = await medir(() => SWIPL({ arguments: ['-q'] }));

    await estado('Descargando y cargando la IA…');
    P.FS.mkdir('/g');
    [arranque.descarga_ms] = await medir(async () => {
      for (const f of ARCHIVOS) {
        const txt = await (await fetch(`prolog/${f}.pl`)).text();
        P.FS.writeFile(`/g/${f}.pl`, txt);
      }
    });
    [arranque.carga_ms] = await medir(async () => {
      for (const f of ARCHIVOS) {
        const r = P.prolog.query(`consult('/g/${f}.pl')`).once();
        if (!r || r.error) throw new Error(`no cargó ${f}.pl: ${r && r.message}`);
      }
    });

    await estado('Midiendo las decisiones (puede tardar)…');
    const resultados = [];
    // Un caso por llamada, para poder pintar el avance entre medidas.
    const nombres = P.prolog.query('findall(C, bench:caso(C, _, _), L)').once().L;
    for (const nombre of nombres) {
      await estado(`Midiendo ${nombre}…`);
      const r = P.prolog.query(
        `bench:caso(${nombre}, Nivel, Meta), findall(Ms, (between(1,3,_), bench:tiempo(Meta, Ms)), Ts)`).once();
      resultados.push({ caso: nombre, nivel: r.Nivel, ms: r.Ts });
      pintar(arranque, resultados);
    }
    await estado('Terminado.');
    informe(arranque, resultados);
  } catch (e) {
    await estado('Error: ' + e.message);
    $('informe').hidden = false;
    $('informe').textContent = String(e.stack || e);
  } finally {
    $('ir').disabled = false;
  }
}

function pintar(arranque, resultados) {
  const filas = resultados.map((r) => {
    const fallo = r.ms.some((m) => m < 0);
    const peor = Math.max(...r.ms);
    const [clase, texto] = fallo ? ['lento', 'ERROR'] : peor >= LIMITE_MS ? ['lento', 'LENTO'] : ['ok', 'ok'];
    return `<tr><td>${r.caso}</td>${r.ms.map((m) => `<td>${m < 0 ? 'error' : m + ' ms'}</td>`).join('')}<td class="${clase}">${texto}</td></tr>`;
  }).join('');
  $('salida').innerHTML = `
    <p>Arranque: WASM ${arranque.wasm_ms} ms · descarga ${arranque.descarga_ms} ms · carga de la IA ${arranque.carga_ms} ms</p>
    <table><tr><th>Caso</th><th>1.ª</th><th>2.ª</th><th>3.ª</th><th>&lt; ${LIMITE_MS} ms</th></tr>${filas}</table>`;
}

function informe(arranque, resultados) {
  const d = dispositivo();
  const lineas = [
    '# Sherlog · prueba WASM',
    `fecha: ${new Date().toISOString()}`,
    `navegador: ${d.navegador}`,
    `núcleos: ${d.nucleos} · memoria: ${d.memoria_gb} GB · pantalla: ${d.pantalla}`,
    `arranque: wasm ${arranque.wasm_ms} ms, descarga ${arranque.descarga_ms} ms, carga IA ${arranque.carga_ms} ms`,
    '',
    'caso | nivel | ms (3 repeticiones)',
    ...resultados.map((r) => `${r.caso} | ${r.nivel} | ${r.ms.join(', ')}`),
  ];
  $('informe').hidden = false;
  $('informe').textContent = lineas.join('\n');
  $('copiar').hidden = false;
  $('copiar').onclick = async () => {
    try { await navigator.clipboard.writeText(lineas.join('\n')); $('copiar').textContent = 'Copiado'; }
    catch { $('copiar').textContent = 'Selecciona el texto y cópialo a mano'; }
  };
}

$('ir').onclick = ejecutar;
