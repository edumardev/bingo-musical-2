# Bingo Musical

Bingo en el que, en lugar de números, se cantan canciones. La persona que dirige la partida pulsa «Siguiente», suena un fragmento en YouTube y los jugadores tachan la canción en su cartón.

## Cómo se juega

1. Elige la temática (Películas, Actual o Antiguo) y pulsa **Jugar**.
2. Pulsa **Siguiente** para sacar una canción al azar. **Repetir** vuelve a cargar el vídeo y **Deshacer** quita la última canción si se pulsó por error.
3. Cuando alguien cante bingo, escribe su número de cartón y pulsa **Comprobar**: verás sus 10 canciones y cuáles han salido ya.

La partida se guarda en el navegador, así que recargar la página no la pierde. **Terminar partida** vuelve al inicio.

## Cartones

Cada cartón tiene 10 canciones. Su número es la posición de esa combinación en orden lexicográfico (empezando en 0), así que hay tantos cartones como combinaciones de 10 canciones: 646.646 con 22 canciones o 1.961.256 con 24. El cálculo está en `src/lib/combinations.js`.

## Añadir una temática

1. Crea un CSV en `public/` con las columnas `ID,NOMBRE,URL` (la URL es el enlace de inserción de YouTube, puede ser un clip). Los ID deben ser 1, 2, 3… sin huecos.
2. Añade la temática en `src/themes.js`.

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
