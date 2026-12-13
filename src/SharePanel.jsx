import { useEffect, useState } from "react";
import QRCode from "qrcode";

// Enlace y QR para que los jugadores abran su cartón en el móvil.
function mobileLink(themeId, gameCode) {
  return `${window.location.origin}${window.location.pathname}#jugar/${themeId}/${gameCode}`;
}

export default function SharePanel({ theme, gameCode, onClose }) {
  const link = mobileLink(theme.id, gameCode);
  const [qr, setQr] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    QRCode.toDataURL(link, { width: 640, margin: 2 }).then(setQr);
  }, [link]);

  const share = async () => {
    const text = `¡Juega al ${theme.name} desde el móvil! Abre este enlace y ya tienes tu cartón:`;
    if (navigator.share) {
      try {
        await navigator.share({ title: theme.name, text, url: link });
        return;
      } catch {
        // Cancelado: se copia el enlace en su lugar.
      }
    }
    await navigator.clipboard.writeText(link);
    setCopied(true);
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="panel share-panel" onClick={(e) => e.stopPropagation()}>
        <h2>📱 Juega desde el móvil</h2>
        <p className="muted">Escanea el código con la cámara o abre el enlace: cada móvil recibe su propio cartón.</p>
        {qr ? <img className="qr" src={qr} alt="Código QR del enlace" /> : <div className="qr" />}
        <a className="share-link" href={link} target="_blank" rel="noreferrer">
          {link}
        </a>
        <div className="actions">
          <button className="primary" onClick={share}>
            {copied ? "✓ Enlace copiado" : "Compartir enlace"}
          </button>
          <button onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}
