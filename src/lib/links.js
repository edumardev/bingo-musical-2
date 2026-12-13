// Enlace que abre el cartón del móvil para una partida.
export function mobileLink(themeId, gameCode) {
  return `${window.location.origin}${window.location.pathname}#jugar/${themeId}/${gameCode}`;
}
