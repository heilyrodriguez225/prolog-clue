# Prueba de viabilidad: la IA de Sherlog en swipl-wasm (M0·03, #35)

Una página con un botón que arranca SWI-Prolog compilado a WebAssembly, carga `juego.pl`, `deduccion.pl` e `ia.pl` y mide cuánto tarda cada IA en decidir en **este dispositivo**. Sirve para saber si la IA difícil llega al tope de 2 s en un móvil.

Mide siempre la misma partida (la de `tests/test_ia.pl`), en dos momentos: al empezar y a mitad de partida. Cada caso se repite 3 veces: la primera es la más lenta.

## Preparar (en el PC)

Hace falta Node.js y npm.

```bash
cd prototipos/wasm-viabilidad
./construir.sh        # instala swipl-wasm y deja todo en dist/
python3 -m http.server 8000 --directory dist
```

El servidor escucha en toda la red local. Páralo con Ctrl-C al terminar.

## Probar en el móvil Android

### Opción A: por Wi-Fi

1. El móvil y el PC en la **misma red Wi-Fi**.
2. Averigua la IP del PC (`ip -4 addr` en Linux; busca la de `wlan`/`wlo1`, algo como `192.168.1.23`).
3. En Chrome del móvil abre `http://IP-DEL-PC:8000`.
4. Pulsa **Ejecutar la prueba** y espera a que ponga «Terminado.».
5. Repite 2 o 3 veces (cierra y vuelve a abrir la página entre ejecuciones para medir también el arranque).
6. Pulsa **Copiar el informe** y pégalo donde puedas enviarlo (o haz una captura).

Si no abre, suele ser el cortafuegos del PC (puerto 8000) o una red Wi-Fi que aísla los dispositivos (redes de invitados, universidades).

### Opción B: por cable USB (no depende de la red)

1. En el móvil: Ajustes → Acerca del teléfono → pulsa 7 veces «Número de compilación» → Opciones de desarrollador → activa **Depuración por USB**.
2. Conecta el móvil y acepta la huella en la pantalla.
3. En el PC: `adb reverse tcp:8000 tcp:8000`
4. En Chrome del móvil abre `http://localhost:8000`.

## Para que la medida sea justa

- Batería con más del 30 % y **sin ahorro de energía**: el modo ahorro baja la velocidad del procesador.
- Cierra otras apps. Deja el móvil enfriarse si está caliente.
- Mantén la pantalla encendida mientras mide.

## Cómo leer los resultados

- **Arranque** = WASM + descarga + carga de la IA. Es lo que espera el jugador al abrir la app.
- **LENTO** = alguna repetición de ese caso pasó de 2000 ms, el tope de decisión del proyecto.
- **ERROR** = la IA falló o lanzó una excepción en ese caso.

## Notas

- Corre en el hilo principal de la página, así que la pantalla se queda quieta mientras mide. La app final lo hará en un Web Worker (#45).
- Aquí no se prueba aún el WebView de Capacitor, solo el navegador. Eso es parte de #48.
- Resultados en `resultados/wasm_viabilidad.md` cuando se anoten.
