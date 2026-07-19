"use client";
/* eslint-disable @next/next/no-img-element -- Discord CDN images stay browser-direct to avoid server-side processing. */

import { FormEvent, useMemo, useState } from "react";

type LookupResult = {
  user: {
    id: string;
    username: string;
    globalName?: string | null;
    avatarUrl: string;
  };
};

export default function Home() {
  const [userId, setUserId] = useState("");
  const [profile, setProfile] = useState<LookupResult["user"] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [imageReady, setImageReady] = useState(false);
  const [zoom, setZoom] = useState(1);

  const validId = /^\d{17,20}$/.test(userId.trim());
  const displayName = profile?.globalName || profile?.username || "Avatar de Discord";
  const zoomLabel = useMemo(() => `${Math.round(zoom * 100)}%`, [zoom]);
  const busy = loading || (!!profile && !imageReady);

  async function lookup(event: FormEvent) {
    event.preventDefault();
    if (!validId) {
      setError("Introduce un ID válido de Discord (17–20 números).");
      return;
    }

    setLoading(true);
    setError("");
    setProfile(null);
    setImageReady(false);
    setZoom(1);

    try {
      const response = await fetch(`/api/lookup?id=${encodeURIComponent(userId.trim())}`);
      const data = (await response.json()) as LookupResult & { error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo encontrar el usuario.");
      setProfile(data.user);
    } catch (lookupError) {
      setError(lookupError instanceof Error ? lookupError.message : "Ha ocurrido un error.");
    } finally {
      setLoading(false);
    }
  }

  function onWheel(event: React.WheelEvent<HTMLDivElement>) {
    if (!profile) return;
    event.preventDefault();
    setZoom((current) => Math.min(4, Math.max(1, current + (event.deltaY < 0 ? 0.15 : -0.15))));
  }

  async function downloadAvatar() {
    if (!profile) return;
    try {
      const response = await fetch(profile.avatarUrl);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `avatar-${profile.id}.${blob.type.includes("gif") ? "gif" : "png"}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      window.open(profile.avatarUrl, "_blank", "noopener,noreferrer");
    }
  }

  return (
    <main>
      <nav className="nav" aria-label="Navegación principal">
        <a className="brand" href="#top" aria-label="ZoomDiscord, inicio">
          <span className="brandMark">Z</span>
          <span>ZoomDiscord</span>
        </a>
        <span className="privacyPill"><i /> Solo datos públicos</span>
      </nav>

      <section className="hero" id="top">
        <div className="eyebrow">VISOR DE AVATARES</div>
        <h1>Tu avatar de Discord,<br /><em>sin perder detalle.</em></h1>
        <p className="intro">Pega un ID de usuario y visualiza su foto de perfil en la máxima resolución disponible.</p>

        <form className="lookup" onSubmit={lookup} noValidate>
          <label htmlFor="discord-id">ID de usuario</label>
          <div className="inputRow">
            <span className="hash" aria-hidden="true">#</span>
            <input
              id="discord-id"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Ej. 123456789012345678"
              value={userId}
              onChange={(event) => setUserId(event.target.value.replace(/\D/g, "").slice(0, 20))}
              aria-describedby="id-help"
            />
            <button type="submit" disabled={busy} className={busy ? "isLoading" : ""}>
              {busy && <span className="buttonSpinner" aria-hidden="true" />}
              <span>{busy ? (loading ? "Buscando…" : "Cargando…") : "Ver avatar"}</span>
              {!busy && <span aria-hidden="true">→</span>}
            </button>
          </div>
          <div className="formMeta">
            <span id="id-help">Activa el Modo desarrollador en Discord y usa “Copiar ID”.</span>
            <span className={validId ? "valid" : ""}>{userId.length || 0}/20</span>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
        </form>
      </section>

      <section className={`viewerCard ${profile ? "hasProfile" : ""} ${busy ? "isBusy" : ""}`} aria-live="polite" aria-busy={busy}>
        <div className="viewerTop">
          <div>
            <span className="statusDot" />
            <strong>{busy ? "Preparando avatar" : profile ? displayName : "Vista previa"}</strong>
            {profile && <small>@{profile.username}</small>}
          </div>
          {profile && <span className="resolution">4096 px · máxima calidad</span>}
        </div>

        <div className="canvas" onWheel={onWheel}>
          {profile && (
            <img
              src={profile.avatarUrl}
              alt={`Avatar ampliado de ${displayName}`}
              className={imageReady ? "avatarImage isReady" : "avatarImage"}
              style={{ transform: `scale(${zoom})` }}
              onLoad={() => setImageReady(true)}
              onError={() => {
                setProfile(null);
                setImageReady(false);
                setError("No se pudo cargar la imagen del avatar.");
              }}
              draggable={false}
            />
          )}
          {busy ? (
            <div className="loadingState" role="status">
              <div className="loaderVisual" aria-hidden="true">
                <span className="loaderRing" />
                <span className="loaderCore">Z</span>
                <span className="loaderScan" />
              </div>
              <p>{loading ? "Buscando perfil público" : "Cargando máxima resolución"}</p>
              <span>{loading ? "Conectando con Discord…" : "Preparando imagen de hasta 4096 px…"}</span>
              <div className="loadingTrack" aria-hidden="true"><i /></div>
            </div>
          ) : !profile ? (
            <div className="emptyState">
              <div className="avatarPlaceholder"><span>?</span></div>
              <p>Tu imagen aparecerá aquí</p>
              <span>Lista para verla a máxima resolución</span>
            </div>
          ) : null}
        </div>

        <div className="viewerBottom">
          <div className="zoomControls">
            <button onClick={() => setZoom((z) => Math.max(1, z - 0.25))} disabled={!profile || zoom <= 1} aria-label="Alejar">−</button>
            <input aria-label="Nivel de zoom" type="range" min="1" max="4" step="0.05" value={zoom} disabled={!profile} onChange={(e) => setZoom(Number(e.target.value))} />
            <button onClick={() => setZoom((z) => Math.min(4, z + 0.25))} disabled={!profile || zoom >= 4} aria-label="Acercar">+</button>
            <span>{zoomLabel}</span>
          </div>
          <div className="actions">
            {profile && <a href={profile.avatarUrl} target="_blank" rel="noreferrer">Abrir original ↗</a>}
            <button className="download" onClick={downloadAvatar} disabled={!profile}>Descargar</button>
          </div>
        </div>
      </section>

      <footer>
        <p>No necesitas iniciar sesión. No guardamos los IDs que consultas.</p>
        <p>Herramienta independiente, no afiliada a Discord Inc.</p>
      </footer>
    </main>
  );
}
