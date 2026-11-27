# Sherlog: un Clue con IAs que razonan con restricciones

Proyecto final de Programación Declarativa. SWI-Prolog 10 (el CI usa `swipl:stable`). Repositorio: https://github.com/heilyrodriguez225/prolog-clue

## 1. Introducción y reglas del juego

Sherlog es un juego de deducción al estilo Clue. Hay 21 cartas (6 sospechosos, 6 armas y 9 lugares). Una de cada tipo va a un sobre y las otras 18 se reparten entre los jugadores. Gana quien descubra el contenido del sobre.

- No hay tablero ni dados. En su turno, cada jugador sugiere "fue X con Y en Z".
- Se pregunta en orden a los siguientes jugadores. El primero que tenga alguna de las tres cartas enseña **una**, solo a quien sugirió. Los demás ven quién refutó y quién no pudo, pero no la carta.
- Una acusación acertada gana. Una fallida elimina al jugador, que sigue refutando. Si el eliminado es el humano, la partida termina.
- Juega una persona contra 2 a 4 IAs, cada una con su nivel: azar, fácil, media o difícil.

El objetivo del proyecto es **cómo razonan las IAs**: cada observación se convierte en una restricción y un motor CLP(FD) deduce qué cartas pueden estar en el sobre. Un metaintérprete explica después esas deducciones en español.

Se juega por consola (`swipl src/jugar.pl`) o en el navegador (`swipl src/servir.pl`). La versión web tiene una libreta asistida por el motor, un modo demo con IAs jugando solas y una pantalla final que explica la acusación de la IA ganadora.

## 2. Representación del conocimiento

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

`global_cardinality/2` fija cuántas cartas tiene cada dueño. `uno_en_sobre` usa reificación: `B #<==> (D #= 0)` y `sum(Bs, #=, 1)`.

### 2.2 Cada observación es una restricción

| Observación | Restricción |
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

No hay reglas de deducción escritas a mano: la propagación de restricciones descarta las cartas. Para saber qué cartas *pueden* estar en el sobre se comprueba, carta por carta, si existe al menos un mundo coherente. La IA acusa cuando de cada tipo queda una sola:

```prolog
solucion_segura(K, sobre(S, A, L)) :-
    posibles_de_tipo(K, sospechoso, [S]),
    posibles_de_tipo(K, arma, [A]),
    posibles_de_tipo(K, lugar, [L]).
```

### 2.3 Por qué no se usa `assert`

El estado de la partida es un término que se pasa de turno en turno: `partida(Sobre, Manos, Turno, Eliminados, Historial)`. No se guarda con `assert` porque **`assert` copia el término y la copia pierde las restricciones CLP(FD)**, que viven en los atributos de las variables. Lo mismo ocurre con `findall`, `forall` y las lambdas de `yall`, que copian o deshacen los enlaces. Por eso las observaciones se añaden con `maplist` y predicados auxiliares, y el conocimiento `K` es un único término cuyas variables acumulan las restricciones. El servidor web guarda la partida en curso, pero lo que publica es una foto en JSON; las restricciones no pasan por ahí.

## 3. Relación con el temario

| Concepto | Dónde se usa |
|---|---|
| Hechos, reglas y unificación | `juego.pl` (el mazo como hechos `carta(Tipo, Nombre)`); las reglas del metaintérprete son datos `regla(Nombre, Cabeza, Cuerpo)` |
| Backtracking | Búsqueda de mundos posibles con `labeling`; búsqueda de la prueba más corta por profundidad creciente |
| Corte y negación | "No pudo refutar" (`\+ memberchk`, `D #\= J`); `->` para no dejar puntos de elección; `once/1` para no duplicar pruebas |
| Aritmética | Probabilidades por muestreo y entropía en la IA difícil |
| Metaprogramación | `explicacion.pl`, un metaintérprete que devuelve el árbol de la prueba; `findall`/`aggregate_all` |
| CLP(FD) | Todo `deduccion.pl`: `ins`, `global_cardinality`, reificación, `#\/` |

### 3.1 Aritmética: la entropía de la IA difícil

Para cada sugerencia candidata y cada mundo posible se calcula quién refutaría y con qué carta. Los mundos se agrupan por respuesta y se mide la incertidumbre sobre el sobre que queda en cada grupo. Se elige la sugerencia con menor entropía esperada:

```prolog
suma_de_entropia(Total, _-Pesos, H0, H) :-
    sum_list(Pesos, W),
    Pr is W / Total,
    H is H0 - Pr * log(Pr) / log(2).
```

### 3.2 Metaprogramación: el metaintérprete

El motor CLP(FD) deduce, pero no explica: las restricciones no guardan el porqué. La explicación va aparte, en `src/explicacion.pl`, con las reglas escritas como datos:

```prolog
regla(me_la_enseno, tiene(J, C),
      [ visto(enseno(_, J, C)) ]).
regla(no_pudo_refutar, no_tiene(J, C),
      [ visto(no_pudo(_, _, J, Cs)), member(C, Cs) ]).
regla(otro_la_tiene, no_tiene(J, C),
      [ tiene(J2, C), J2 \== J ]).
```

`prueba(Registro, Meta, Arbol)` las recorre por profundidad creciente (hasta 6). Así sale la prueba más corta y las reglas que se llaman entre sí (`tiene`/`no_tiene`) no entran en bucle. El árbol (`hecho(Obs)` / `por(Regla, Meta, Hijos)`) se convierte en texto con turnos y nombres: *"La carta X está en el sobre, porque ninguno de los N jugadores tiene esa carta: …"*.

Se contrastó con el motor en `tests/cobertura_explicacion.pl`, con 30 partidas y 45 738 cartas evaluadas:

| Medida | Resultado |
|---|---|
| Contradicciones con el motor o con el sobre real | 0 |
| Cartas descartadas que el motor sabe y se explican | 88,0 % |
| Cartas del sobre que el motor sabe y se explican | 94,0 % |
| Acusaciones con las tres cartas explicadas | 24 de 30 (80 %) |

Cada búsqueda tiene un límite de 2 s, igual que en el juego; 127 lo superaron y cuentan como no explicadas. Lo que no se explica son razonamientos que combinan varias refutaciones o que exigen buscar, y que el motor sí deduce.

## 4. Niveles de IA y resultados

| Nivel | Comportamiento |
|---|---|
| Azar | Sugiere y acusa casi al azar |
| Fácil | Sugiere entre las cartas que no ha visto; solo recuerda las que le enseñan |
| Media | Convierte todo lo que ve en restricciones y acusa solo cuando `solucion_segura/2` lo demuestra (nunca acusa mal) |
| Difícil | Como la media, pero elige la sugerencia que más reduce la entropía |

**Torneo** (`tests/torneo.pl`): las 20 combinaciones de 3 niveles, con 100 partidas cada una (2000 en total), asientos rotando y semilla fija. Si todos jugaran igual, cada nivel ganaría 1 de cada 3.

| Nivel | Victorias | Esperadas | Ventaja | Eliminado por acusar mal |
|---|---:|---:|---:|---:|
| azar | 103 | 500 | 0,21x | 58,8 % |
| fácil | 300 | 500 | 0,60x | 0 % |
| media | 778 | 500 | 1,56x | 0 % |
| difícil | 819 | 500 | 1,64x | 0 % |

La diferencia principal está entre deducir con restricciones (media y difícil) y no hacerlo (fácil y azar). La difícil apenas supera a la media porque **las dos acusan en el mismo momento**, cuando el motor demuestra la solución. La difícil solo se diferencia en qué sugiere mientras tanto.

### 4.1 Intentos de mejorar la IA difícil

300 partidas de `media+media+dificil` por prueba (error típico de ±3 puntos), con las semillas 2026 y 7:

| Cambio | La difícil gana | Eliminada |
|---|---:|---:|
| Línea base | 48,0 % / 44,0 % | 0 % |
| Minimizar el número de sobres distintos | 38,7 % | 0 % |
| Minimizar la probabilidad de fallar | 49,0 % | 0 % |
| 600 muestras / 60 muestras | 49,3 % / 50,7 % | 0 % |
| **Acusar con riesgo, umbral 0,4** | **58,0 % / 55,3 %** | 9,3 % / 10,7 % |
| Umbral 0,2 | 48,7 % | 42,0 % |

Cambiar qué sugiere no mejora. Cambiar cuándo acusa sí: con umbral 0,4 gana entre 8 y 11 puntos más, a costa de quedar eliminada en un 10 % de las partidas. Por defecto sigue acusando solo con certeza; el umbral es una opción (`dificil_accion(K, [umbral(0.4)], A)`). Detalle en `resultados/dificil_umbral.md`.

## 5. Resultados negativos y lo aprendido

1. **El etiquetado aleatorio de CLP(FD) es un muestreador sesgado.** `labeling([random_variable(S), random_value(S)], …)` genera mundos válidos, pero favorece unos sobre otros: más del 27 % de las medidas se desviaba más de 5 puntos. Descartado.
2. **Gibbs por bloques** (liberar 5 cartas, resolver el bloque y elegir una solución al azar) mezclaba mal y tardaba 4 s con 5 jugadores. Descartado.
3. **Repetir la carta ya enseñada** para dar menos información no produce mejora medible: 70 victorias contra 70 frente a una copia que elige al azar.
4. **Cambiar el objetivo de la difícil o el número de muestras** no la mejora (sección 4.1).
5. **Las restricciones se pierden en silencio** con `forall`, lambdas, `findall` y `assert`, sin ningún error. Solución: `maplist` con predicados auxiliares.
6. **Carrera en la autocarga.** `include/3` fallaba de forma intermitente ("procedure does not exist") porque varios hilos cargaban la misma biblioteca a la vez. Se resolvió importando `library(apply)` explícitamente en todos los módulos.
7. **plunit comparte espacio de nombres.** Dos unidades o ayudantes con el mismo nombre solo dan un aviso y los tests no se ejecutan. El CI lo detectó (9 tests no corrían) y ahora falla si aparece ese aviso.
8. **Pocas partidas engañan.** Con 100 partidas el error es de ±5 puntos; la difícil pasó de parecer un 60 % a un 46 % solo por la muestra. Para diferencias pequeñas hacen falta 300 partidas.
9. **Las búsquedas fallidas del metaintérprete son caras.** Una carta sin prueba llegó a tardar 425 s. Se añadieron profundidad máxima, memoria de `conocidas_de/5` y el límite de 2 s por carta.

## 6. Pruebas y organización

- **617 tests de unidad** con plunit (juego, deducción, consola, IAs, explicación, jugadores, turnos, API web y servidor), que corren en unos tres minutos. El código tiene unas 3 600 líneas en `src/` y 4 800 en `tests/`.
- **Pruebas de mutación manuales:** se rompe el código a propósito y se comprueba que algún test falla. En el metaintérprete, 13 de 13 mutaciones detectadas; en la explicación de la web, 4 de 4. Varias sobrevivieron a la primera versión de los tests y obligaron a mejorarlos. Por ejemplo, como un jugador al azar casi nunca acierta (2 de 300 partidas), las pruebas del final por acierto no probaban nada hasta que se añadió una prueba por propiedad.
- **100 partidas largas** entre IAs (`tests/partidas_largas.pl`) con 3, 4 y 5 jugadores: ninguna con error ni con una deducción incorrecta.
- **Hilos:** cada partida web corre en su propio hilo, con una cola de mensajes y una foto publicada bajo `mutex`. El torneo juega en paralelo con `concurrent/3` y da la misma tabla en serie y en paralelo.
- **Integración continua** en GitHub Actions con `swipl:stable`.
- **Pruebas con personas:** varios compañeros jugaron partidas completas y no encontraron fallos.
- **Organización:** Scrumban en GitHub Projects (Backlog → Listo → En curso, máximo 2 → Probando → Hecho), un issue por tarea con tamaño S/M/L, un milestone por fase y commits Conventional Commits. Cada issue tiene una nota con lo aprendido, que sirvió de base para este informe.

## 7. Limitaciones y trabajo futuro

- La explicación no cubre razonamientos que combinan varias refutaciones, y necesita un límite de tiempo porque buscar una prueba que no existe puede no terminar.
- La IA difícil no tiene en cuenta qué aprenden los rivales de sus sugerencias.
- Las IAs no modelan al jugador humano ni aprenden de él.
- Con más de 5 jugadores la IA difícil sería más lenta.
- La libreta no explica por qué una carta está descartada.
- El servidor está pensado para una red local, sin cuentas ni persistencia entre reinicios.

## 8. Anexo

```
swipl src/jugar.pl                               consola
swipl src/servir.pl                              web en http://localhost:8080
swipl src/demo.pl                                demo: IAs jugando solas
swipl -q -g run_tests -t halt tests/todos.pl     tests
swipl tests/torneo.pl                            torneo (resultados/)
```

Estructura: `juego.pl` (mazo y reparto) → `deduccion.pl` (CLP(FD)) → `ia.pl` (niveles) → `jugador.pl` / `turnos.pl` (protocolo y bucle) → `puente.pl` / `servidor.pl` (web), más `explicacion.pl` (metaintérprete). La interfaz está en `web/`, el diseño en `PLAN.md` y los datos en `resultados/`.
