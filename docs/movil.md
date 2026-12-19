# Llevar Sherlog a Android: mapa de lo que hay que cambiar

Resultado de la tarea M0·02 (#34). Lista cada uso de hilos, colas, reloj y estado global en `src/`, qué hace y con qué se sustituye en `swipl-wasm`, el SWI-Prolog compilado a WebAssembly con el que irá la app.

## 1. Qué hay y qué no hay en swipl-wasm

Probado con `swipl-wasm` (npm), que lleva **SWI-Prolog 10.1.21 sin hilos** (`threads = false`). El proyecto se ha probado con la 10, así que la versión no es un problema.

| Cosa | En WASM | Nota |
|---|---|---|
| `library(clpfd)`, `assoc`, `pairs`, `aggregate`, `apply`, `dicts` | ✅ | |
| `juego.pl`, `deduccion.pl`, `ia.pl` | ✅ cargan sin errores | |
| `thread_create/3`, `thread_send_message`, `thread_get_message`, `thread_signal`, `thread_property` | ❌ | `thread_create/2` sí existe, pero no sirve para esto |
| `message_queue_create/1` y demás colas | ❌ | |
| `call_with_time_limit/2` y `library(time)` | ❌ | `library(time)` ni siquiera existe: el `use_module` de `explicacion.pl` falla |
| `call_with_inference_limit/3` | ✅ | Sustituto del reloj |
| **Motores** (`engine_create`, `engine_next`, `engine_yield`, `engine_post`, `engine_fetch`) | ✅ | Corutinas sin hilos: **sustituyen a hilo + cola** |
| `with_mutex/2` | ✅ (no hace nada útil sin hilos) | Se puede quitar |
| `nb_setval/nb_getval`, `assert/retract`, flags, `get_time`, `sleep`, `random_*` | ✅ | |
| `library(http/*)` | ❌ | Toda la capa HTTP de `servidor.pl` se queda fuera de la app |
| `library(http/json)` | ❌, pero `library(json)` ✅ | Y los diccionarios Prolog llegan a JS como objetos, sin pasar por JSON |

## 2. Inventario

### 2.1 Hilos, colas y señales

| Dónde | Qué hace hoy | Qué pasa en WASM | Sustituto |
|---|---|---|---|
| `servidor.pl:129` `message_queue_create` | Una cola por partida | ❌ | Un **motor** por partida (`engine_create`) |
| `servidor.pl:132` `thread_create(correr(...))` | Un hilo por partida con el bucle `jugar/4` | ❌ | El mismo bucle corre dentro del motor |
| `puente.pl:164` `thread_get_message` (`esperar/2`) | El hilo se queda bloqueado esperando la jugada del humano | ❌ | `engine_yield(pendiente(...))` y `engine_fetch(Mensaje)`. Es el **único** punto que bloquea |
| `servidor.pl:343` `thread_send_message` (`enviar_jugada/3`) | La petición HTTP deja la jugada en la cola | ❌ | `engine_post(Motor, Jugada, Respuesta)` |
| `servidor.pl:388` `thread_signal(.., throw(partida_abandonada))` | Aborta el hilo al abandonar | ❌ | `engine_destroy(Motor)` |
| `servidor.pl:382` `message_queue_destroy` | Borra la cola | ❌ | Sobra: lo hace `engine_destroy` |
| `servidor.pl:387` `thread_property(.., status(running))` | Mira si el hilo sigue vivo | ❌ | Sobra |
| `servidor.pl:497` `terminar_con_error(.., existence_error(message_queue,..))` | Trata como normal la cola borrada | ❌ | Sobra |
| `servir.pl:30` `thread_get_message(_)` | Mantiene vivo el proceso principal | ❌ | Sobra (solo es del servidor HTTP) |

### 2.2 Reloj y pausas

| Dónde | Qué hace hoy | Sustituto |
|---|---|---|
| `explicacion.pl:314` `call_with_time_limit(2.0, ...)` y `use_module(library(time))` | Corta una explicación que tarda más de 2 s | `call_with_inference_limit/3` con un tope de inferencias equivalente (se calibra en #39). Quitar el `use_module` |
| `explicacion.pl:309` flag `sherlog_limite_explicacion` | Límite en segundos | Pasa a ser un límite en inferencias |
| `puente.pl:301` y `:310` `sleep(Ritmo)` | Pausa tras cada jugada para que la página la siga | El motor hace `engine_yield(pausa(Segundos))` y **la página espera** con `setTimeout`. Así no se bloquea nada |
| `puente.pl:esperar_siguiente` (paso a paso) | Espera el botón «Siguiente» | Igual que el turno humano: `engine_yield(pendiente(siguiente))` |
| `servidor.pl:253` `sleep(0.025)` en `esperar_primera_foto` | Sondea hasta que el hilo publica la primera foto | Sobra: crear la partida devuelve ya el primer estado |
| `servidor.pl:133, 362, 398` `get_time` y `limpiar_partidas` | Caduca partidas inactivas | Sobra: la app tiene una sola partida |

### 2.3 Estado global compartido entre hilos

| Dónde | Qué guarda | Decisión |
|---|---|---|
| `puente.pl:46` `foto_/3` | La «foto» del estado con número de versión, que leen las peticiones HTTP | La foto se puede **devolver** en cada llamada. El número de versión y el sondeo ya no hacen falta |
| `puente.pl:46` `cola_/2` | La cola de cada partida | Sobra |
| `puente.pl:46` `ritmo_/2`, `retardo_/1` | Ritmo de la partida y el global | Pasan al estado de la partida (los lee la página) |
| `puente.pl:46` `registro_/2` | Lo que ha visto el humano (para explicar) | Pasa al estado de la partida. **Hay que conservarlo**: lo necesita #67 |
| `servidor.pl:68` `partida_/4`, `:73` `maximo_de_partidas_/1` | Lista de partidas y tope de 20 | Sobran: una partida a la vez |
| `puente.pl` y `servidor.pl`: todos los `with_mutex` | Evitan carreras entre hilos | Se pueden quitar: no hay hilos |
| `explicacion.pl:196, 244` `nb_setval(explicacion_memoria, ..)` | Memoria de una sola búsqueda | **Sin cambios**: es local a la ejecución y funciona dentro de un motor |

### 2.4 Lo que no se toca

- `deduccion.pl`, `ia.pl`, `juego.pl`: sin hilos ni reloj. Usan `random_*`, que funciona. Los flags `sherlog_muestras`, `sherlog_umbral`, `sherlog_objetivo` y `sherlog_profundidad` también.
- `turnos.pl`: el bucle `jugar/4`. Se queda igual; cada vez que le toca al humano, el motor cede el control.
- `explicacion.pl`: solo cambia el reloj.

### 2.5 Lo que se queda fuera de la app

- `servidor.pl` carga `library(http/*)` al principio, así que **no se puede cargar tal cual en WASM**. Hay que separar las funciones `api_*` (sin HTTP, ya son puras según su cabecera) del resto (manejadores HTTP y arranque). Es la tarea #40 (M1·05).
- `servir.pl`, `jugar.pl`, `consola.pl`, `demo.pl`: solo para PC.
- `jugador.pl:51` carga `consola.pl`, que lee de la terminal. Hay que comprobar que se pueda cargar `jugador.pl` sin ella en WASM (o separar el jugador de consola).

## 3. El turno humano: hoy y después

**Hoy** (hilo y cola):

```
página ──POST accion──▶ servidor ──thread_send_message──▶ cola
                                                           │
hilo de la partida: jugar/4 ... web_preguntar_accion ─▶ thread_get_message  (bloqueado)
                                                           ▼
                              sigue jugando hasta el siguiente turno humano
página ──GET estado (sondeo)──▶ foto_actual
```

**Después** (motor):

```
página ──api_accion(Motor, Jugada)──▶ engine_post(Motor, Jugada)
                                          │
              motor: jugar/4 ... web_preguntar_accion ─▶ engine_yield(pendiente)
                                          ▼
              devuelve el nuevo estado (con lo que pasó desde la última jugada)
```

El bucle `jugar/4` no cambia: solo cambian `esperar/2` (bloquear → ceder) y la forma de enviarle la jugada.

## 4. Decisión de diseño: motor o estado serializable

El issue #36 proponía que el estado de la partida sea **un valor** que se pasa y se devuelve. La prueba con motores abre una alternativa más barata. Se comparan:

| | A. Motor (recomendado) | B. Estado como valor |
|---|---|---|
| Cambios en `turnos.pl` / `jugador.pl` / `ia.pl` | Casi ninguno: solo `esperar/2` | Reescribir el bucle para que devuelva «continuación» |
| Riesgo de romper la IA | Bajo | Medio-alto |
| Conocimiento CLP(FD) de cada IA | Vive en el motor, como hoy en el hilo | Habría que hacerlo serializable (las restricciones no se guardan fácilmente) |
| Guardar y retomar la partida (#51) | **No directo**: el motor no se puede guardar | Directo |
| Mismas decisiones con la misma semilla | Sí | Sí |

**Cómo se guarda la partida con la opción A:** se guardan la **semilla** y la **lista de jugadas del humano** (y de la IA, si hiciera falta). Al retomar se crea un motor nuevo con la misma semilla y se reproducen las jugadas hasta el mismo punto. Es determinista porque el único azar es `random_*`, y se puede fijar con `set_random(seed(S))`. Hay que comprobar en #41 que es cierto: misma semilla, mismas decisiones.

**Decisión (aprobada): A.** Es mucho menos trabajo, la IA no se toca y el guardado se resuelve con repetición de jugadas. La idea de B (#36) se reduce a definir **qué se guarda** (semilla y jugadas) en lugar de un estado serializable completo.

Aplicada en los issues: #36 (semilla, jugadas y registro), #37 (el turno humano cede el control), #38 (API sobre motores), #41 (comprueba la reproducción) y #51 (guardar y retomar).

## 5. Preguntas abiertas (se resuelven en #35 y M1)

1. **Rendimiento de los motores con CLP(FD) en un móvil:** la IA difícil usa muestreo (`sherlog_muestras = 200`). Se mide en #35.
2. **Motor y restricciones:** comprobar que los conocimientos CLP(FD) de cada IA se mantienen bien dentro de un solo motor durante toda la partida (hoy viven en un hilo).
3. **`jugador.pl` sin `consola.pl`** (ver 2.5).
4. **Reproducibilidad por semilla** con `set_random` dentro del motor (ver 4).
5. **Cómo llega el estado a JS:** los diccionarios de Prolog salen como objetos JS, así que no hace falta JSON en el camino de la app. Falta decidir si el motor cede el estado ya completo o solo los cambios.

## 6. Qué cambia en los issues

| Issue | Efecto del mapa |
|---|---|
| #36 M1·01 | Reescrito: «partida reproducible: semilla, jugadas y registro del humano» (ver 4) |
| #37 M1·02 | Reescrito: `esperar/2` pasa a `engine_yield`/`engine_fetch` |
| #38 M1·03 | Reescrito: `api_*` crean un motor y lo avanzan con `engine_post` |
| #39 M1·04 (límite de inferencias) | Confirmado: `call_with_inference_limit/3` existe. Hay que quitar también `library(time)` |
| #40 M1·05 | Hay que **separar** `api_*` del HTTP de `servidor.pl` (2.5) |
| #51 M3·04 | Reescrito: se guarda con semilla y jugadas (4) |
| #43 M2·02 (`prolog.js`) | Los diccionarios ya llegan como objetos JS |
