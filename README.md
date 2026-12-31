# Bingo Musical

Bingo en el que, en lugar de números, se cantan canciones. La persona que dirige la partida pulsa «Siguiente», suena un fragmento en YouTube y los jugadores tachan la canción en su cartón.

## Cómo se juega

1. Elige la temática (Películas, Actual o Antiguo) y pulsa **Jugar**.
2. Pulsa **Siguiente** para sacar una canción al azar. **Repetir** vuelve a cargar el vídeo y **Deshacer** quita la última canción si se pulsó por error.
3. Cuando alguien cante bingo, escribe su número de cartón y pulsa **Comprobar**: verás sus 10 canciones y cuáles han salido ya.

La partida se guarda en el navegador, así que recargar la página no la pierde. **Terminar partida** vuelve al inicio.

## Cartones

Cada cartón tiene 10 canciones. Su número es la posición de esa combinación en orden lexicográfico (empezando en 0), así que hay tantos cartones como combinaciones de 10 canciones: 646.646 con 22 canciones o 1.961.256 con 24. El cálculo está en `src/lib/combinations.js`.

Los números se reparten en dos mitades que no se pisan: la primera mitad para los cartones impresos y la segunda para los del móvil, así que un cartón del móvil nunca coincide con uno impreso desde la app.

## Jugar desde el móvil

Durante la partida, el botón **📱 Cartones en el móvil** muestra un código QR y un enlace (`…/#jugar/<temática>/<partida>`). Al abrirlo, cada móvil recibe un cartón al azar de la mitad reservada al móvil y ya se puede jugar: se toca una canción para marcarla o desmarcarla. El cartón y las marcas se guardan en el propio móvil, así que recargar o cerrar el navegador no los pierde. Cada partida nueva tiene su propio enlace y reparte cartones nuevos. El presentador comprueba un cartón del móvil igual que uno impreso, escribiendo su número en **Comprobar** (aparece con 📱).

## Apuestas y deudas

Al empezar una partida se indica la **apuesta por jugador** (se recuerda la última). Durante la partida, **👥 Jugadores** (también en el modo tele) muestra quién juega y el bote:

- Quien abre el QR en el móvil escribe su nombre y queda apuntado con su número de cartón.
- A quien juega con cartón de papel se le añade a mano (el nº de cartón es opcional).
- Se marcan uno o varios ganadores con 🏆. Si al comprobar un cartón ganador ese número es de un jugador apuntado, se marca solo.
- **Cerrar y repartir el bote** calcula las deudas: cada perdedor debe su apuesta repartida a partes iguales entre los ganadores. Cada deuda se marca como pagada por separado.

**💰 Apuestas y deudas** en la pantalla de inicio (`…/#apuestas`) calcula, con las deudas sin saldar de todas las partidas, los mínimos pagos para que todos queden en paz (a partir del saldo neto de cada persona). Cada pago se marca con «✓ Pagado» y se guarda en la colección `liquidaciones`; cuando todos los que se deben entre sí quedan a cero, sus deudas se marcan como pagadas en cada partida y muestra el histórico, filtrable por *sin saldar*, *saldadas* y *sin cerrar*. Desde ahí se puede abrir cualquier partida para corregirla, marcar pagos o borrarla.

Los datos se guardan en Cloud Firestore del proyecto `bingo-musical-premo` (colección `partidas`, API REST en `src/lib/ledger.js`). Las reglas de seguridad están en `firestore.rules`: se publican desde la consola de Firebase (Firestore → Reglas) o con `firebase deploy --only firestore:rules`.

## Crear una temática nueva (automático)

1. Crea `temas/<id>.json` con el nombre, un emoji y las canciones en formato `Artista - Título` (mínimo 10):

   ```json
   {
     "name": "Bingo Años 90",
     "emoji": "💿",
     "fragmento": 20,
     "canciones": ["Spice Girls - Wannabe", "Oasis - Wonderwall"]
   }
   ```

2. Haz commit en una rama. GitHub Actions ejecuta `scripts/generar-tematicas.mjs`, que para cada canción:
   - busca el vídeo en YouTube (prefiere el audio oficial y descarta los que no se pueden insertar),
   - busca su letra sincronizada en [LRCLIB](https://lrclib.net) con la misma duración que el vídeo,
   - elige un tramo de `fragmento` segundos que no diga el título ni el artista, priorizando las frases que se repiten (el estribillo).
3. El resultado se guarda en la rama (`public/songs-<id>.csv`, `src/themes.json` y `temas/<id>.informe.md` con la letra de cada tramo para revisarlo) y se despliega en la URL de vista previa.

Para corregir una canción, cambia su entrada por un objeto:

```json
{ "cancion": "Oasis - Wonderwall", "inicio": "1:05", "video": "ID_DEL_VIDEO", "claves": ["anyway"] }
```

El cartón muestra `TÍTULO - ARTISTA`. Para que salga otro texto, añade `"nombre": "Lo que quieras"` a la entrada (es lo que hace el área de administración al editar un título): el vídeo y el fragmento no cambian. `cancion` tampoco tiene que llevar guion; si no lo lleva, se busca tal cual.

`inicio` fija el segundo de inicio, `video` fuerza un vídeo concreto y `claves` añade palabras prohibidas. Todos son opcionales.

Para temáticas en las que importa la versión (por ejemplo, el doblaje de España de las canciones Disney), el JSON del tema admite dos campos más:

```json
{ "busqueda": "castellano", "preferir": "castellano|españa|spain" }
```

`busqueda` sustituye a «audio» al final de la búsqueda en YouTube y `preferir` es una expresión regular que debe aparecer en el título o el canal del vídeo; si ningún vídeo la cumple se usa el mejor que haya y el informe lo marca con un aviso. Cada canción también admite `busqueda` con la consulta completa, su propio `preferir` y `evitar`, una expresión regular que descarta vídeos por su título. Las entradas «Serie - Sintonía» se tratan como cabeceras en cualquier temática: suenan desde el principio y en el cartón sale solo la serie.

Cambiar las canciones de una temática cambia qué canciones tiene cada número de cartón, así que hay que volver a imprimir los cartones.

## Desarrollo

```bash
npm install
npm run dev      # servidor local
npm run lint
npm run build    # genera dist/
firebase deploy  # publica a mano (normalmente lo hace GitHub Actions)
```

## Despliegue automático

El workflow `.github/workflows/deploy.yml` despliega en Firebase Hosting sin necesidad de ningún ordenador:

- Cada commit en `main` va a producción: https://bingo-musical-premo.web.app
- Cada commit en cualquier otra rama va a un canal de vista previa con el nombre de la rama (caduca a los 30 días). La URL aparece en el resumen de la ejecución en la pestaña **Actions**.
- Para desplegar una rama a mano: **Actions → Desplegar en Firebase → Run workflow** y elige la rama.

Necesita el secreto de repositorio `FIREBASE_SERVICE_ACCOUNT_BINGO_MUSICAL_PREMO` con el JSON de una cuenta de servicio de Google Cloud con el rol *Firebase Hosting Admin* (y *API Keys Viewer*), del proyecto `bingo-musical-premo`.

## Imprimir cartones

En la pantalla de inicio, **Imprimir cartones** genera un PDF A4 con 4 cartones por hoja. Eliges la temática, cuántos cartones y si los números van al azar o seguidos. Cada cartón lleva impreso su número, que es el que se escribe en **Comprobar** durante la partida.

Las temáticas con plantilla (`cardTemplate` + `cardLayout` en `src/themes.json`) escriben las canciones en las casillas vacías de la imagen. Las demás usan un diseño genérico.

## Editar canciones (área de administración)

En la pantalla de inicio, **⚙️ Canciones** (o la dirección `…/#admin`) muestra las canciones de cada temática. Al tocar una se puede cambiar su nombre, el vídeo de YouTube y el fragmento (inicio y fin, con botón para probarlo), quitarla o añadir canciones nuevas.

- **Seguro:** cambiar el fragmento o el vídeo. Los cartones impresos siguen valiendo.
- **Con cuidado:** cambiar el nombre. Corregir una errata no pasa nada; poner otra canción hace que los cartones impresos muestren la anterior.
- **Rompe los cartones impresos:** añadir o quitar canciones, porque cambia qué canciones tiene cada número de cartón. La web lo avisa y pide confirmación.

Para guardar hace falta, una vez por navegador, un token de GitHub de grano fino con acceso solo a este repositorio y el permiso *Contents: Read and write* (la propia pantalla da el enlace ya rellenado). Cada guardado es un commit en la rama desde la que se desplegó la web (`main` en producción), y GitHub Actions la vuelve a desplegar en 2 o 3 minutos. En las temáticas generadas se actualizan a la vez `temas/<id>.json`, el `.lock.json` y el CSV, para que el generador no deshaga los cambios; si una canción nueva se deja sin vídeo, la busca el generador.

## Temática de frases célebres

`temas/frases.json` lleva `"tipo": "frases"` y cada entrada es `Autor (Obra) - Frase`. En el cartón solo sale quién la dice (`AUTOR` y debajo `OBRA`), nunca la frase. El fragmento es el momento en que se dice. Como YouTube no deja leer subtítulos desde GitHub Actions, el vídeo y los segundos se buscan a mano con la transcripción de YouTube y se fijan con `video`, `inicio` y `fin`. Con menos de 10 frases, la temática sale como «Próximamente» y no se puede jugar ni imprimir.

## Temática de series de TV

`temas/series.json` lleva `"tipo": "series"` y cada entrada es `Serie - Sintonía` (si la canción de la cabecera no tiene nombre conocido, vale `Sintonía`). El generador busca la cabecera en YouTube, prefiere vídeos cortos y la hace sonar desde el principio, sin buscar letra. En el cartón sale solo el nombre de la serie. Si un vídeo no es el bueno, fija `video`, `inicio` y `fin` en la entrada.
