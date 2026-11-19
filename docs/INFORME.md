# Sherlog: un Clue con IAs que razonan con restricciones

Proyecto final de Programación Declarativa. SWI-Prolog 10 (el CI usa `swipl:stable`). Repositorio: https://github.com/heilyrodriguez225/prolog-clue

> Estado del borrador: completo salvo la sección 8.4 (pruebas con otras personas, issue #26), que se rellena cuando terminen las pruebas.

## 1. Introducción y reglas del juego

Sherlog es un juego de deducción al estilo Clue. Hay 21 cartas (6 sospechosos, 6 armas, 9 lugares). Una de cada tipo está en un sobre; las otras 18 se reparten entre los jugadores. Gana quien descubra el sobre.

- **No hay tablero ni dados.** En su turno, cada jugador sugiere "fue X con Y en Z".
- Se pregunta en orden a los siguientes jugadores. El primero que tenga alguna de las tres cartas enseña **una** solo a quien sugirió. Los demás ven quién refutó y quién no pudo, pero no la carta.
- Una acusación acertada gana; una fallida elimina al jugador (sigue refutando). Si el eliminado es el humano, la partida termina.
- Juega una persona contra 2 a 4 IAs, cada una de un nivel (azar, fácil, media o difícil) a elección.

Lo importante del proyecto no es el juego sino **cómo piensan las IAs**: cada cosa que ven en la mesa se convierte en una restricción lógica y un motor CLP(FD) deduce qué cartas pueden estar en el sobre. Después, un metaintérprete explica la deducción en español.

Se puede jugar por consola (`swipl src/jugar.pl`) o en el navegador (`swipl src/servir.pl`), con una libreta asistida por el motor, un modo demo (IAs jugando solas) y una pantalla final que explica por qué acusó la IA ganadora.

## 2. Cómo se representa el conocimiento: restricciones, no estado

### 2.1 El modelo

Cada IA tiene su propio conocimiento. Cada carta tiene un **dueño desconocido**, una variable de dominio finito: `0` es el sobre y `1..N` son los jugadores. Las reglas del juego son restricciones sobre esas variables (`src/deduccion.pl`):

```prolog
modelo(Reparto, P) :-
    maplist(cartas_de_tipo, [sospechoso, arma, lugar], [S, A, L]),
    append([S, A, L], Cartas),
    length(Reparto, NJ),
    same_length(Cartas, Ds),
    Ds ins 0..NJ,                                  % dueño: sobre o un jugador
    pairs_keys_values(P, Cartas, Ds),
    maplist(uno_en_sobre(P), [S, A, L]),           % una carta de cada tipo en el sobre
    numlist(1, NJ, Js),
    pairs_keys_values(Cuentas, Js, Reparto),
    global_cardinality(Ds, [0-3|Cuentas]).         % 3 en el sobre; N_j cartas al jugador j
```

`global_cardinality/2` dice de golpe cuántas cartas tiene cada dueño. La restricción `uno_en_sobre` usa reificación (`B #<==> (D #= 0)` y `sum(Bs, #=, 1)`).

### 2.2 Cada observación es una restricción

| Lo que ocurre | Restricción (`src/deduccion.pl`) |
|---|---|
| Tengo estas cartas / me enseñaron la carta C | `D #= J` |
| J no pudo refutar | `D #\= J` para las tres cartas |
| J refutó (no se sabe con cuál) | `(DA #= J) #\/ (DB #= J) #\/ (DC #= J)` |
| Una acusación falló | `(DA #\= 0) #\/ (DB #\= 0) #\/ (DC #\= 0)` |

```prolog
refuto(conocimiento(_, P), J, [A, B, C]) :-
    dueno(P, A, DA), dueno(P, B, DB), dueno(P, C, DC),
    (DA #= J) #\/ (DB #= J) #\/ (DC #= J).
```

Con esto la IA **no escribe reglas de deducción a mano**: la propagación de restricciones descarta cartas sola. Para saber qué cartas *pueden* estar en el sobre se comprueba, carta por carta, si existe al menos un mundo coherente; la IA acusa cuando de cada tipo queda una sola:

```prolog
solucion_segura(K, sobre(S, A, L)) :-
    posibles_de_tipo(K, sospechoso, [S]),
    posibles_de_tipo(K, arma, [A]),
    posibles_de_tipo(K, lugar, [L]).
```

### 2.3 Por qué no se copia ni se guarda con `assert`

El estado de la partida es un **término que se pasa de turno en turno** (`partida(Sobre, Manos, Turno, Eliminados, Historial)`), sin `assert`. Hay una razón técnica concreta: **`assert` copia el término y la copia pierde las restricciones CLP(FD)**, que viven en los atributos de las variables. Lo mismo pasa con `findall`, `forall` y las lambdas de `yall`, que copian o deshacen. Por eso las observaciones se añaden con `maplist` y predicados auxiliares, nunca con `forall` ni lambdas, y el conocimiento `K` es un único término mutado por sus restricciones. (El servidor web sí guarda la partida en curso, pero publica una *foto* en JSON; las restricciones no pasan por ahí.)

## 3. Relación con el temario

| Concepto | Dónde se ve en el proyecto |
|---|---|
| **Hechos y reglas, unificación** (Conf. 1–2) | `juego.pl` (el mazo como hechos `carta(Tipo, Nombre)`); las reglas del metaintérprete son datos `regla(Nombre, Cabeza, Cuerpo)` |
| **Backtracking** (Conf. 3) | Búsqueda de mundos posibles con `labeling`; el metaintérprete busca la prueba más corta por profundidad creciente |
| **Corte y negación** (Conf. 4) | "No pudo refutar" (`\+ memberchk`, `D #\= J`); `->` para evitar puntos de elección; `once/1` para no duplicar pruebas |
| **Aritmética** (Conf. 5) | Probabilidades por muestreo y entropía de la ganancia de información |
| **Metaprogramación** (Conf. 6) | `explicacion.pl`: un metaintérprete que devuelve el árbol de la prueba; `findall`/`aggregate_all`; la IA mira el término `K` desde fuera |
| **CLP(FD)** (extra) | Todo `deduccion.pl`: `ins`, `global_cardinality`, reificación, `#\/` |

### 3.1 Aritmética: entropía como criterio de la IA difícil

Para cada sugerencia candidata y cada mundo posible se calcula quién refutaría y con qué carta; se agrupan los mundos por respuesta y se mide cuánta incertidumbre sobre el sobre queda en cada grupo. Se elige la sugerencia con menos entropía esperada:

```prolog
suma_de_entropia(Total, _-Pesos, H0, H) :-
    sum_list(Pesos, W),
    Pr is W / Total,
    H is H0 - Pr * log(Pr) / log(2).
```

### 3.2 Metaprogramación: el metaintérprete

El motor CLP(FD) deduce pero no sabe explicar: las restricciones no guardan el porqué. Por eso la explicación va aparte (`src/explicacion.pl`). Las reglas son datos:

```prolog
regla(me_la_enseno, tiene(J, C),
      [ visto(enseno(_, J, C)) ]).
regla(no_pudo_refutar, no_tiene(J, C),
      [ visto(no_pudo(_, _, J, Cs)), member(C, Cs) ]).
regla(otro_la_tiene, no_tiene(J, C),
      [ tiene(J2, C), J2 \== J ]).
```

y el metaintérprete `prueba(Registro, Meta, Arbol)` las recorre con profundidad creciente (hasta 6), de modo que sale la prueba más corta y las reglas que se llaman unas a otras (`tiene`/`no_tiene`) no se quedan dando vueltas. El árbol (`hecho(Obs)` / `por(Regla, Meta, Hijos)`) se pasa a texto citando turnos y nombres: *"La carta X está en el sobre, porque ninguno de los N jugadores tiene esa carta: …"*.

Se contrastó con el motor (`tests/cobertura_explicacion.pl`): **corrección** (lo que prueba nunca contradice al motor ni al sobre real: 0 contradicciones) y **cobertura** (con 30 partidas, semilla 2026 y 45 738 cartas miradas, la explicación cubre el 88,0 % de las cartas descartadas que el motor sabe y el 94,0 % de las que están en el sobre, y explica las tres cartas en 24 de 30 acusaciones, el 80 %. Cada búsqueda tiene un límite de 2 s, igual que en el juego; 127 lo superaron y cuentan como no explicadas). Lo que no explica son razonamientos que combinan varias refutaciones a la vez o que exigen buscar; el motor sí los deduce. Esa diferencia, motor que deduce y metaintérprete que explica, es en sí un resultado del proyecto.

## 4. Los niveles de IA y sus resultados

| Nivel | Comportamiento |
|---|---|
| Azar | Sugiere y acusa casi al azar (acusa mal a menudo) |
| Fácil | Sugiere entre las cartas que no ha visto; solo recuerda las que le enseñan; acusa cuando le queda una de cada tipo |
| Media | Convierte todo lo que ve en restricciones, sugiere entre las cartas que aún pueden estar en el sobre y acusa solo cuando `solucion_segura/2` lo demuestra, así que **nunca acusa mal** |
| Difícil | Como la media, pero elige la sugerencia que más reduce la entropía |

**Torneo** (`tests/torneo.pl`): las 20 combinaciones de 3 niveles, 100 partidas cada una (2000 partidas), con los asientos rotando y semilla fija. Si todos jugaran igual cada uno ganaría 1 de cada 3.

| Nivel | Victorias | Esperadas | Ventaja | Eliminado por acusar mal |
|---|---:|---:|---:|---:|
| azar | 103 | 500 | 0,21x | 58,8 % |
| fácil | 300 | 500 | 0,60x | 0 % |
| media | 778 | 500 | 1,56x | 0 % |
| difícil | 819 | 500 | 1,64x | 0 % |

La mayor diferencia está entre "deducir con restricciones" (media y difícil) y no hacerlo (fácil y azar). La difícil casi no mejora a la media (1,64x frente a 1,56x), y la causa es clara: **ambas acusan en el mismo momento**, cuando el motor demuestra la solución; la difícil solo se diferencia en qué sugiere mientras tanto.

### 4.1 Intentos de mejorar la difícil (issue #32)

Con 300 partidas de `media+media+dificil` por celda (error típico de ±3 puntos):

| Cambio | Difícil gana | Eliminada |
|---|---:|---:|
| Línea base | 48,0 % (semilla 2026), 44,0 % (semilla 7) | 0 % |
| Minimizar el nº de sobres distintos que quedan | 38,7 % | 0 % |
| Minimizar la probabilidad de fallar si hubiera que acusar | 49,0 % | 0 % |
| 600 muestras (4x más tiempo) / 60 muestras | 49,3 % / 50,7 % | 0 % |
| **Acusar con riesgo, umbral 0,4** | **58,0 % / 55,3 %** | 9,3 % / 10,7 % |
| Umbral 0,3 | 58,0 % / 54,3 % | 18,0 % / 20,3 % |
| Umbral 0,2 | 48,7 % | 42,0 % |

Cambiar *qué sugiere* (otro objetivo, más o menos muestras) no mejora. Lo que sí mejora es *cuándo acusa*: con un umbral de 0,4 gana entre 8 y 11 puntos más, a costa de quedar eliminada en un 10 % de las partidas. Con 0,2 acusa tan mal que no compensa. Por eso la difícil sigue acusando solo con certeza por defecto y el umbral es una opción explícita (`dificil_accion(K, [umbral(0.4)], A)`). Detalle en `resultados/dificil_umbral.md`.

## 5. Resultados negativos y lo que se aprendió

Esta sección es tan importante como las anteriores: son cosas razonables que se probaron y no funcionaron.

1. **El etiquetado aleatorio de CLP(FD) es un muestreador sesgado.** Para estimar probabilidades hacen falta mundos posibles al azar. `labeling([random_variable(S), random_value(S)], …)` genera mundos válidos pero favorece unos sobre otros: más del 27 % de las mediciones se desviaba más de 5 puntos. **Descartado.**
2. **Gibbs por bloques** (liberar 5 cartas, resolver el bloque, elegir una solución al azar) mezclaba mal y era lentísimo: 4 s con 5 jugadores. **Descartado.**
3. **Repetir la carta que ya enseñó** (para dar menos información al refutar) es razonable pero no se nota. Se comparó con una copia idéntica que elige al azar: 70 victorias contra 70. La IA media deduce tanto que regalar una carta apenas importa. Se quedó como resultado negativo en vez de afirmarlo sin comprobarlo.
4. **Cambiar lo que optimiza la difícil, o mirar más mundos, no la mejora** (sección 4.1).
5. **Las restricciones se pierden en silencio.** `forall`, lambdas, `findall` y `assert` copian o deshacen las restricciones CLP(FD) sin dar error; la IA "olvidaba" lo observado. Solución: `maplist` con predicados auxiliares y un `K` que se pasa por referencia.
6. **Una carrera real en la autocarga.** `include/3` fallaba de forma intermitente ("procedure does not exist") porque varios hilos cargaban a la vez la misma biblioteca. Se arregló importando `library(apply)` explícitamente en todos los módulos.
7. **plunit comparte espacio de nombres.** Al cargar todos los tests juntos, dos ayudantes o unidades con el mismo nombre dan solo un *aviso* y **los tests no corren**. El CI avisó de que 9 tests no se ejecutaban; ahora el CI falla si aparece ese aviso.
8. **Medir con poca muestra engaña.** Con 100 partidas el error es de ±5 puntos; la difícil pasó de parecer 60 % a 46 % solo por azar de muestra. Para ver diferencias pequeñas hicieron falta 300 partidas, y por eso `tests/torneo.pl` acepta una sola combinación.
9. **Las búsquedas fallidas son caras.** Antes de poner un límite y una memoria en el metaintérprete, una carta sin prueba podía tardar 425 s en agotar la búsqueda. Ahora hay profundidad máxima, memoria de `conocidas_de/5` y límite de 2 s por carta.
10. **Duplicados que parecían contradicciones.** 199 "contradicciones" de la cobertura eran pruebas duplicadas por `findall`; `once/1` por carta lo resolvió.
11. **La caché del navegador servía CSS viejo**, y CSS grid con `1fr` no baja del contenido (`minmax(0,1fr)` sí).

## 6. Cómo se probó y cómo se trabajó

- **617 tests de unidad** con plunit (juego, deducción, consola, IAs, explicación, jugadores, bucle de turnos, API web y servidor), que corren en unos tres minutos con `swipl -q -g run_tests -t halt tests/todos.pl`. El código tiene unas 3 600 líneas en `src/` y 4 800 en `tests/`.
- **Pruebas de mutación manuales:** se rompe el código a propósito y se comprueba que algún test falla. Para el metaintérprete se hicieron 13 mutaciones (quitar una condición de una regla, mezclar la memoria entre jugadores, saltar al jugador 1…) y los tests detectaron las 13; en la explicación de la web, 4 de 4. Varias mutaciones sobrevivieron a la primera versión de los tests y obligaron a mejorarlos. Un ejemplo: con jugadores al azar casi nadie acierta la acusación (2 de 300 partidas), así que las pruebas del final por acierto no probaban nada hasta que se añadió una prueba por propiedad.
- **100 partidas largas** entre IAs (`tests/partidas_largas.pl`) con 3, 4 y 5 jugadores y mezclas de niveles: ninguna con error ni con una deducción incorrecta (la media nunca descarta el sobre real).
- **Hilos:** cada partida web corre en su propio hilo, con una cola de mensajes y una foto publicada bajo `mutex`. El torneo juega partidas en paralelo con `concurrent/3` y la misma semilla da la misma tabla en serie y en paralelo.
- **Integración continua** en GitHub Actions con `swipl:stable`, que además falla si un grupo de tests no se carga.
- **Organización:** Scrumban en GitHub Projects (Backlog → Listo → En curso, máximo 2 → Probando → Hecho), un issue por tarea con tamaño S/M/L, un milestone por fase semanal y commits Conventional Commits con `Closes #N`. Una nota por issue con lo aprendido, que es la fuente de este informe.

## 7. Limitaciones y trabajo futuro

- La explicación no cubre razonamientos que combinan varias refutaciones o exigen buscar. Además, buscar una prueba que no existe puede no terminar nunca: por eso cada carta tiene un límite de 2 s (en la medición, 127 de 45 738 cartas lo pasaron). Sin ese límite, la medición de cobertura se quedó más de una hora sin terminar.
- La difícil no tiene en cuenta qué aprenden los rivales con cada sugerencia (la idea "dar menos información" quedó sin probar).
- No hay modelo del jugador humano ni aprendizaje: las IAs juegan igual contra cualquiera.
- Con más de 5 jugadores la difícil sería más lenta.
- La libreta no explica por qué una carta está descartada al pulsarla.
- El servidor está pensado para pruebas en red local, sin cuentas ni persistencia entre reinicios.

## 8. Anexos

### 8.1 Cómo ejecutar

```
swipl src/jugar.pl              consola
swipl src/servir.pl             web en http://localhost:8080
swipl src/demo.pl               demo: IAs jugando solas
swipl -q -g run_tests -t halt tests/todos.pl
swipl tests/torneo.pl           torneo (resultados/)
```

### 8.2 Estructura

`src/juego.pl` (mazo y reparto) → `deduccion.pl` (CLP(FD)) → `ia.pl` (los niveles) → `jugador.pl`/`turnos.pl` (protocolo y bucle) → `puente.pl`/`servidor.pl` (web) y `explicacion.pl` (metaintérprete). `web/` es la interfaz. Detalle en `PLAN.md`.

### 8.3 Datos

`resultados/torneo.md`, `resultados/torneo.csv`, `resultados/dificil_umbral.md`.

### 8.4 Pruebas con otras personas (pendiente, issue #26)

_Se rellena con: cuántas personas, qué dispositivos, dónde dudaron, qué falló, qué se corrigió y qué queda como limitación._
