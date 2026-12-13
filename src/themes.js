// Temáticas disponibles. Para añadir una nueva basta con crear su CSV en
// /public (columnas ID,NOMBRE,URL) y añadir una entrada aquí.
export const THEMES = [
  {
    id: "peliculas",
    name: "Bingo Películas",
    emoji: "🎬",
    songs: "/songsPeliculas.csv",
    cardTemplate: "/bingoPeliculas.png",
  },
  {
    id: "actual",
    name: "Bingo Actual",
    emoji: "🎧",
    songs: "/songsActual.csv",
    cardTemplate: "/bingoActual.png",
  },
  {
    id: "antiguo",
    name: "Bingo Antiguo",
    emoji: "📻",
    songs: "/songsAntiguo.csv",
    cardTemplate: "/bingoAntiguo.png",
  },
];

export const themeById = (id) => THEMES.find((t) => t.id === id);
