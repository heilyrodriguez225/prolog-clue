/*  Prueba de viabilidad (M0·03): cuánto tarda la IA en swipl-wasm.

    Usa la partida fija de la demo (tests/test_ia.pl) para que todas las
    medidas sean comparables entre dispositivos. Cada caso se repite
    3 veces; la primera es la más lenta (compila y calienta).

    bench(-Resultados): lista de _{caso: Atomo, nivel: Atomo, ms: [M1,M2,M3]}
*/

:- module(bench, [bench/1, caso/3]).

:- use_module(juego).
:- use_module(deduccion).
:- use_module(ia).

partida_demo(partida(sobre(senora_coral, cuerda, gimnasio),
                     [ 1-[chef_canela, daga, biblioteca, cocina, piscina],
                       2-[entrenador_cobalto, trofeo, sala_de_video, comedor, jardin],
                       3-[doctora_violeta, veneno, estudio, bodega],
                       4-[jardinero_verde, senorita_perla, revolver, tijeras]
                     ],
                     1, [], [])).

% Conocimiento de la IA 1 al empezar.
k_inicio(K) :-
    partida_demo(P),
    conocimiento_inicial(1, P, K).

% Y a mitad de partida: ha visto varias sugerencias y una carta. Son
% coherentes con las manos de partida_demo/1.
k_mitad(K) :-
    k_inicio(K),
    media_observar(1, sugerencia(2, [senora_coral, revolver, comedor], [no_pudo(3), refuto(4)]), K),
    media_observar(1, sugerencia(3, [entrenador_cobalto, trofeo, jardin], [no_pudo(4), no_pudo(1), refuto(2)]), K),
    media_observar(1, sugerencia(1, [doctora_violeta, trofeo, gimnasio], [refuto(2)]), K),
    media_observar(1, carta_vista(2, trofeo), K),
    media_observar(1, sugerencia(4, [chef_canela, veneno, estudio], [refuto(1)]), K).

% caso(Nombre, Nivel, Meta)
caso(preparar_conocimiento, deduccion, k_inicio(_)).
caso(facil_inicio,   facil,   facil_accion([], _)).
caso(media_inicio,   media,   ( k_inicio(K),  media_accion(K, _) )).
caso(media_mitad,    media,   ( k_mitad(K),   media_accion(K, _) )).
caso(dificil_inicio, dificil, ( k_inicio(K),  dificil_accion(K, _) )).
caso(dificil_mitad,  dificil, ( k_mitad(K),   dificil_accion(K, _) )).

tiempo(Meta, Ms) :-
    get_time(T0),
    (   catch(once(Meta), _, fail)
    ->  get_time(T1),
        Ms is round((T1 - T0) * 1000)
    ;   Ms = -1                            % falló o lanzó un error
    ).

bench(Resultados) :-
    findall(_{caso: Caso, nivel: Nivel, ms: Tiempos},
            ( caso(Caso, Nivel, Meta),
              findall(Ms, ( between(1, 3, _), tiempo(Meta, Ms) ), Tiempos) ),
            Resultados).
