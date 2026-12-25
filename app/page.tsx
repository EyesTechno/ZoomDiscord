import {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type LookupResult = {
  data?: {
    id?: string;
    username: string;
    global_name?: string | null;
    avatar?: string | null;
    avatarURL?: string | null;
    defaultAvatarURL?: string | null;
    // Cuando Discord rechaza la consulta, su código de error llega aquí dentro.
    code?: number;
  };
  message?: string;
  error?: string;
};

type Profile = {
  id: string;
  username: string;
  globalName?: string | null;
  avatarUrl: string;
};

type Pan = { x: number; y: number };

const LOOKUP_ENDPOINT = "https://japi.rest/discord/v1/user";
const ID_PATTERN = /^\d{17,20}$/;
// Códigos de Discord: usuario desconocido e ID fuera del rango posible.
const UNKNOWN_USER_CODES = [10013, 50035];
const RECENT_KEY = "zoomdiscord:recent";
const RECENT_LIMIT = 10;
const NO_PAN: Pan = { x: 0, y: 0 };

function readRecent(): Profile[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Profile => {
        if (!item || typeof item !== "object") return false;
        const candidate = item as Partial<Profile>;
        return (
          typeof candidate.id === "string" &&
          typeof candidate.username === "string" &&
          typeof candidate.avatarUrl === "string"
        );
      })
      .slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

// En el historial la imagen mide 38 px: no hace falta bajar la de 4096.
function thumbnailUrl(avatarUrl: string): string {
  return avatarUrl.replace("?size=4096", "?size=128");
}

function readIdFromUrl(): string {
  try {
    const id = new URLSearchParams(window.location.search).get("id") ?? "";
    return ID_PATTERN.test(id) ? id : "";
  } catch {
    return "";
  }
}

// Mantiene ?id= en la barra de direcciones para poder compartir el enlace, con
// replaceState para no llenar el historial de navegación.
function writeIdToUrl(id: string) {
  try {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("id", id);
    else url.searchParams.delete("id");
    window.history.replaceState(null, "", url);
  } catch {
    // Si el navegador bloquea la API de historial, la app sigue funcionando.
  }
}

// Una rueda de ratón da saltos grandes y un trackpad, muchos pequeños: el paso
// sigue al desplazamiento, con el tope de un salto de rueda.
function wheelZoomStep(event: WheelEvent): number {
  const inPixels = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL;
  // El gesto de pellizcar llega como rueda con ctrlKey y valores muy bajos.
  const perPixel = event.ctrlKey ? 0.01 : 0.004;
  const amount = inPixels ? Math.min(0.15, Math.abs(event.deltaY) * perPixel) : 0.15;
  return event.deltaY < 0 ? amount : -amount;
}

function clampZoom(value: number): number {
  return Math.min(4, Math.max(1, value));
}

function writeRecent(list: Profile[]) {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // Navegación privada o almacenamiento lleno: la sesión sigue funcionando sin historial.
  }
}

export default function Home() {
  const canvasRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  // Punteros apoyados en el visor y estado de la imagen al empezar el gesto.
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{ x: number; y: number; distance: number; zoom: number; pan: Pan } | null>(null);
  // El listener de la rueda no se recrea en cada cambio de zoom: lee el valor de aquí.
  const zoomRef = useRef(1);
  const panRef = useRef(NO_PAN);
  const autoLookupRef = useRef(false);
  const lookupRef = useRef<AbortController | null>(null);
  const [userId, setUserId] = useState(readIdFromUrl);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [recent, setRecent] = useState<Profile[]>(readRecent);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [imageReady, setImageReady] = useState(false);
  const [imageSize, setImageSize] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Pan>(NO_PAN);
  const [panning, setPanning] = useState(false);
  // Guarda qué se acabó de copiar ("link", "id" o "recent:<id>") para el aviso.
  const [copied, setCopied] = useState("");

  const validId = ID_PATTERN.test(userId.trim());
  const displayName = profile?.globalName || profile?.username || "Avatar de Discord";
  const zoomLabel = useMemo(() => `${Math.round(zoom * 100)}%`, [zoom]);
  const busy = loading || (!!profile && !imageReady);
  const viewerStatus = loading
    ? "Buscando perfil público"
    : busy
      ? "Cargando la imagen"
      : profile
        ? `Avatar de ${displayName} cargado`
        : "";
  const canPinch = !!profile && imageReady;
  const canPan = canPinch && zoom > 1;
  const canvasClass = ["canvas", canPinch ? "canPinch" : "", canPan ? "canPan" : "", panning ? "isPanning" : ""].filter(Boolean).join(" ");

  const clampPan = useCallback((next: Pan, scale: number): Pan => {
    const canvas = canvasRef.current;
    const image = imageRef.current;
    if (!canvas || !image) return NO_PAN;
    const maxX = Math.max(0, (image.offsetWidth * scale - canvas.clientWidth) / 2);
    const maxY = Math.max(0, (image.offsetHeight * scale - canvas.clientHeight) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, next.x)),
      y: Math.min(maxY, Math.max(-maxY, next.y)),
    };
  }, []);

  const remember = useCallback((entry: Profile) => {
    setRecent((current) => {
      const next = [entry, ...current.filter((item) => item.id !== entry.id)].slice(0, RECENT_LIMIT);
      writeRecent(next);
      return next;
    });
  }, []);

  function clearRecent() {
    setRecent([]);
    writeRecent([]);
  }

  const movePanTo = useCallback(
    (next: Pan, scale: number) => {
      panRef.current = clampPan(next, scale);
      setPan(panRef.current);
    },
    [clampPan],
  );

  // Rueda, botones, teclado y control deslizante pasan por aquí: al cambiar la escala la imagen puede dejar de
  // desbordar, así que el desplazamiento se reencaja en el mismo paso.
  const applyZoom = useCallback(
    (next: number) => {
      const scale = clampZoom(next);
      zoomRef.current = scale;
      setZoom(scale);
      movePanTo(panRef.current, scale);
    },
    [movePanTo],
  );

  const resetView = useCallback(() => {
    zoomRef.current = 1;
    setZoom(1);
    panRef.current = NO_PAN;
    setPan(NO_PAN);
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(""), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copyText = useCallback(async (text: string, token: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(token);
    } catch {
      setError("Este navegador no permite copiar automáticamente. Selecciona el texto a mano.");
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (event: WheelEvent) => {
      if (!profile || event.deltaY === 0) return;
      event.preventDefault();
      applyZoom(zoomRef.current + wheelZoomStep(event));
    };

    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, [profile, applyZoom]);

  // Con dos dedos en el visor, el navegador no debe desplazar la página: si lo
  // hiciera, cancelaría los punteros a mitad del gesto. Con uno no se toca.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const keepPinch = (event: TouchEvent) => {
      if (pointersRef.current.size > 1 && event.cancelable) event.preventDefault();
    };
    canvas.addEventListener("touchstart", keepPinch, { passive: false });
    canvas.addEventListener("touchmove", keepPinch, { passive: false });
    return () => {
      canvas.removeEventListener("touchstart", keepPinch);
      canvas.removeEventListener("touchmove", keepPinch);
    };
  }, []);

  // Punto medio y separación de los dos primeros punteros; con uno solo, su
  // posición y separación cero.
  function readPointers() {
    const [first, second = first] = [...pointersRef.current.values()];
    return {
      x: (first.x + second.x) / 2,
      y: (first.y + second.y) / 2,
      distance: Math.hypot(first.x - second.x, first.y - second.y),
    };
  }

  // Al apoyar o levantar un dedo, el gesto sigue desde lo que se ve en ese
  // momento: así la imagen no salta al pasar de dos dedos a uno.
  function restartGesture() {
    const count = pointersRef.current.size;
    gestureRef.current = count > 0 ? { ...readPointers(), zoom: zoomRef.current, pan: panRef.current } : null;
    setPanning(count > 1 || (count === 1 && zoomRef.current > 1));
  }

  function startPan(event: ReactPointerEvent<HTMLDivElement>) {
    // Sin ampliar, un dedo desplaza la página, pero hay que seguirlo por si llega el segundo.
    const allowed = event.pointerType === "touch" ? canPinch : canPan;
    if (!allowed || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    restartGesture();
  }

  function movePan(event: ReactPointerEvent<HTMLDivElement>) {
    const start = gestureRef.current;
    if (!start || !pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const now = readPointers();

    if (start.distance === 0 || now.distance === 0) {
      movePanTo({ x: start.pan.x + now.x - start.x, y: start.pan.y + now.y - start.y }, zoomRef.current);
      return;
    }

    // El punto de la imagen que estaba entre los dedos sigue entre los dedos.
    const scale = clampZoom(start.zoom * (now.distance / start.distance));
    const ratio = scale / start.zoom;
    const box = event.currentTarget.getBoundingClientRect();
    const centerX = box.left + box.width / 2;
    const centerY = box.top + box.height / 2;
    zoomRef.current = scale;
    setZoom(scale);
    movePanTo(
      {
        x: now.x - centerX - (start.x - centerX - start.pan.x) * ratio,
        y: now.y - centerY - (start.y - centerY - start.pan.y) * ratio,
      },
      scale,
    );
  }

  function endPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointersRef.current.delete(event.pointerId)) return;
    restartGesture();
    const canvas = event.currentTarget;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  }

  function keyboardPan(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!canPan || event.ctrlKey || event.metaKey || event.altKey) return;
    // Equivalente con teclado del doble clic y de los botones de zoom.
    const shortcuts: Record<string, () => void> = {
      "0": resetView,
      "+": () => applyZoom(zoomRef.current + 0.25),
      "-": () => applyZoom(zoomRef.current - 0.25),
    };
    const shortcut = shortcuts[event.key];
    if (shortcut) {
      event.preventDefault();
      shortcut();
      return;
    }
    const step = event.shiftKey ? 60 : 20;
    const offsets: Record<string, Pan> = {
      ArrowLeft: { x: step, y: 0 },
      ArrowRight: { x: -step, y: 0 },
      ArrowUp: { x: 0, y: step },
      ArrowDown: { x: 0, y: -step },
    };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    movePanTo({ x: panRef.current.x + offset.x, y: panRef.current.y + offset.y }, zoomRef.current);
  }

  function openRecent(entry: Profile) {
    // Una consulta a medias no debe sustituir después al avatar elegido.
    lookupRef.current?.abort();
    setLoading(false);
    setError("");
    setUserId(entry.id);
    // Si ya es la imagen en pantalla, el navegador no vuelve a emitir `load`.
    if (entry.avatarUrl !== profile?.avatarUrl) setImageReady(false);
    resetView();
    setProfile(entry);
    remember(entry);
    writeIdToUrl(entry.id);
  }

  const runLookup = useCallback(
    async (id: string) => {
      if (!ID_PATTERN.test(id)) {
        setError("Introduce un ID válido de Discord (17–20 números).");
        return;
      }

      lookupRef.current?.abort();
      const controller = new AbortController();
      lookupRef.current = controller;

      setLoading(true);
      setError("");
      setProfile(null);
      setImageReady(false);
      resetView();

      try {
        const response = await fetch(`${LOOKUP_ENDPOINT}/${encodeURIComponent(id)}`, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        }).catch(() => {
          throw new Error("No se pudo conectar con el servicio de consulta. Revisa tu conexión e inténtalo de nuevo.");
        });
        if (response.status === 429) {
          throw new Error("Demasiadas consultas seguidas. Espera un momento y vuelve a intentarlo.");
        }
        // Si el servicio está caído puede devolver HTML en lugar de JSON.
        const result = (await response.json().catch(() => null)) as LookupResult | null;
        if (controller.signal.aborted) return;
        // El servicio responde 400, no 404, cuando el usuario no existe.
        if (response.status === 404 || UNKNOWN_USER_CODES.includes(result?.data?.code ?? 0)) {
          throw new Error("No existe ningún usuario con ese ID. Comprueba que lo has copiado entero.");
        }
        if (!response.ok || !result?.data?.id) {
          throw new Error(result?.message || result?.error || "El servicio de consulta no responde bien. Inténtalo más tarde.");
        }

        const user = result.data;
        const animated = user.avatar?.startsWith("a_");
        const avatarUrl = user.avatar
          ? `https://cdn.discordapp.com/avatars/${id}/${user.avatar}.${animated ? "gif" : "png"}?size=4096`
          : user.defaultAvatarURL || user.avatarURL;

        if (!avatarUrl) throw new Error("Esta cuenta no tiene un avatar público disponible.");
        const found: Profile = {
          id,
          username: user.username,
          globalName: user.global_name,
          avatarUrl,
        };
        setProfile(found);
        remember(found);
        writeIdToUrl(found.id);
      } catch (lookupError) {
        if (controller.signal.aborted) return;
        setError(lookupError instanceof Error ? lookupError.message : "Ha ocurrido un error.");
        writeIdToUrl("");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [remember, resetView],
  );

  // Enlace directo: /?id=123… busca ese perfil solo en la primera carga. La
  // búsqueda arranca fuera del cuerpo del efecto para que la primera pintura no
  // espere a la petición. Sin cleanup a propósito: en StrictMode (desarrollo)
  // el efecto se ejecuta, se limpia y se vuelve a ejecutar antes de que el
  // timeout llegue a dispararse, así que si cancelásemos el timer en el
  // cleanup la segunda pasada lo encontraría con `autoLookupRef` ya en `true`
  // y la búsqueda automática nunca llegaría a lanzarse.
  useEffect(() => {
    if (autoLookupRef.current) return;
    autoLookupRef.current = true;
    const initial = readIdFromUrl();
    if (!initial) return;
    window.setTimeout(() => void runLookup(initial), 0);
  }, [runLookup]);

  function lookup(event: FormEvent) {
    event.preventDefault();
    void runLookup(userId.trim());
  }

  async function downloadAvatar() {
    if (!profile) return;
    try {
      const response = await fetch(profile.avatarUrl);
      if (!response.ok) throw new Error(`El CDN respondió ${response.status}`);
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
        <p className="intro">Pega un ID y descubre cada detalle de cualquier avatar de Discord.</p>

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

      {/* Únicos avisos para lectores de pantalla: están siempre en la página para
          que se anuncien, y no repiten cada cambio del zoom. */}
      <p className="srOnly" role="status">{viewerStatus}</p>
      <p className="srOnly" role="status">{copied ? "Copiado al portapapeles" : ""}</p>

      <div className="workspace">
        <section className={`viewerCard ${profile ? "hasProfile" : ""} ${busy ? "isBusy" : ""}`} aria-busy={busy}>
          <div className="viewerTop">
            <div>
              <span className="statusDot" />
              <strong>{busy ? "Preparando avatar" : profile ? displayName : "Vista previa"}</strong>
              {profile && <small>@{profile.username}</small>}
            </div>
            {profile && imageReady && <span className="resolution">{imageSize} · tamaño original</span>}
          </div>

          <div
            className={canvasClass}
            ref={canvasRef}
            onPointerDown={startPan}
            onPointerMove={movePan}
            onPointerUp={endPan}
            onPointerCancel={endPan}
            onDoubleClick={resetView}
            onKeyDown={keyboardPan}
            tabIndex={canPan ? 0 : -1}
            role={canPan ? "application" : undefined}
            aria-label={canPan ? "Lienzo del avatar: arrastra con el ratón o usa las flechas para moverte; más y menos cambian el zoom y cero centra la imagen" : undefined}
          >
            {profile && (
              <img
                ref={imageRef}
                src={profile.avatarUrl}
                alt={`Avatar ampliado de ${displayName}`}
                className={imageReady ? "avatarImage isReady" : "avatarImage"}
                style={{ transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` }}
                onLoad={({ currentTarget }) => {
                  setImageSize(`${currentTarget.naturalWidth} × ${currentTarget.naturalHeight} px`);
                  setImageReady(true);
                }}
                onError={() => {
                  setProfile(null);
                  setImageReady(false);
                  resetView();
                  setError("No se pudo cargar la imagen. Si ha cambiado de avatar, pulsa “Ver avatar” para actualizarla.");
                }}
                draggable={false}
              />
            )}
            {busy ? (
              <div className="loadingState" aria-hidden="true">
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
            {canPan && <span className="panHint" aria-hidden="true">Arrastra para moverte · doble clic para centrar</span>}
          </div>

          <div className="viewerBottom">
            <div className="zoomControls">
              <button onClick={() => applyZoom(zoom - 0.25)} disabled={!profile || zoom <= 1} aria-label="Alejar">−</button>
              <input aria-label="Nivel de zoom" type="range" min="1" max="4" step="0.05" value={zoom} aria-valuetext={zoomLabel} disabled={!profile} onChange={(e) => applyZoom(Number(e.target.value))} />
              <button onClick={() => applyZoom(zoom + 0.25)} disabled={!profile || zoom >= 4} aria-label="Acercar">+</button>
              <span>{zoomLabel}</span>
            </div>
            <div className="actions">
              {profile && <a href={profile.avatarUrl} target="_blank" rel="noreferrer">Abrir original ↗</a>}
              <button className="copyLink" onClick={() => profile && copyText(profile.avatarUrl, "link")} disabled={!profile}>
                {copied === "link" ? "¡Copiado!" : "Copiar enlace"}
              </button>
              <button className="copyLink" onClick={() => profile && copyText(profile.id, "id")} disabled={!profile}>
                {copied === "id" ? "¡Copiado!" : "Copiar ID"}
              </button>
              <button className="download" onClick={downloadAvatar} disabled={!profile}>Descargar</button>
            </div>
          </div>
        </section>

        <aside className="recentPanel" aria-labelledby="recent-title">
          <div className="recentHead">
            <h2 id="recent-title">Búsquedas recientes</h2>
            {recent.length > 0 && (
              <button type="button" className="clearRecent" onClick={clearRecent}>Borrar</button>
            )}
          </div>
          {recent.length === 0 ? (
            <p className="recentEmpty">Tus últimas {RECENT_LIMIT} consultas aparecerán aquí, guardadas solo en este navegador.</p>
          ) : (
            <ul className="recentList">
              {recent.map((entry) => (
                <li key={entry.id} className={entry.id === profile?.id ? "recentRow isActive" : "recentRow"}>
                  <button type="button" className="recentItem" aria-current={entry.id === profile?.id || undefined} onClick={() => openRecent(entry)}>
                    <img src={thumbnailUrl(entry.avatarUrl)} alt="" loading="lazy" draggable={false} />
                    <span className="recentMeta">
                      <strong>{entry.globalName || entry.username}</strong>
                      <small>{entry.id}</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="recentCopy"
                    onClick={() => copyText(entry.id, `recent:${entry.id}`)}
                    title={`Copiar el ID ${entry.id}`}
                    aria-label={`Copiar el ID de ${entry.globalName || entry.username}`}
                  >
                    {copied === `recent:${entry.id}` ? "✓" : "ID"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      <article className="seoContent">
        <h2>Cómo ampliar una imagen de perfil de Discord</h2>
        <p>
          Discord muestra las fotos de perfil en un círculo diminuto de 128 × 128 píxeles, pero guarda en
          su CDN una versión bastante más grande de la misma imagen. Esta herramienta pide esa versión
          grande y te la muestra a pantalla completa, con zoom hasta el 400 % y arrastre con el botón
          izquierdo para recorrerla. Son tres pasos:
        </p>
        <ol>
          <li>Activa el <strong>Modo desarrollador</strong> en Discord: <code>Ajustes → Avanzado → Modo desarrollador</code>.</li>
          <li>Haz clic derecho sobre el usuario y elige <strong>Copiar ID</strong> (en móvil, mantén pulsado su nombre).</li>
          <li>Pega el ID arriba y pulsa <strong>Ver avatar</strong>. Ya puedes ampliarla, copiar el enlace o descargarla.</li>
        </ol>

        <h2>Qué resolución obtienes realmente</h2>
        <p>
          El CDN de Discord sirve la imagen en potencias de dos mediante el parámetro <code>?size=</code>.
          ZoomDiscord pide siempre el tamaño máximo, pero la resolución real nunca supera la del archivo
          que el usuario subió: si subió una imagen de 256 px, pedirla a 4096 no añade detalle que no
          existía.
        </p>
        <table className="seoTable">
          <thead>
            <tr><th>Tamaño solicitado</th><th>Qué esperar</th></tr>
          </thead>
          <tbody>
            <tr><td>128 px</td><td>Lo que ves dentro de Discord</td></tr>
            <tr><td>512 px</td><td>Suficiente para redes sociales</td></tr>
            <tr><td>1024 px</td><td>El máximo real de la mayoría de avatares</td></tr>
            <tr><td>4096 px</td><td>El máximo que admite el CDN</td></tr>
          </tbody>
        </table>

        <h2>Preguntas frecuentes</h2>

        <h3>¿Por qué no funciona con el nombre de usuario?</h3>
        <p>
          Porque la API pública de Discord no permite buscar personas por nombre de usuario, solo por ID
          numérico: es una decisión de privacidad, para que nadie pueda rastrear a alguien sabiendo
          únicamente cómo se llama. El ID, además, es estable y no cambia aunque la persona se cambie el
          nombre. Cualquier web que prometa lo contrario está adivinando o te está pidiendo datos que no
          debería.
        </p>

        <h3>¿Cómo copio el ID de un usuario?</h3>
        <p>
          Entra en <code>Ajustes → Avanzado</code> y activa el <strong>Modo desarrollador</strong>. A partir
          de ahí, clic derecho sobre cualquier persona añade la opción <strong>Copiar ID de usuario</strong>
          al final del menú. En Android e iPhone es igual, pero abriendo su perfil y usando el menú de tres
          puntos. Cuidado con no confundirlo con el ID del servidor o el del mensaje: son números
          parecidos, pero solo el de usuario identifica a una persona.
        </p>

        <h3>¿Es gratis? ¿Tengo que iniciar sesión?</h3>
        <p>
          Es gratis y no hay registro, ni cuenta, ni conexión con tu perfil de Discord. Desconfía de
          cualquier herramienta que te pida la contraseña o el token: eso es un robo de cuenta, no un
          visor de avatares.
        </p>

        <h3>¿Y los avatares animados?</h3>
        <p>
          Se detectan de forma automática. Cuando el usuario tiene Nitro y su avatar es un GIF, la descarga
          conserva la animación en lugar de convertirla en una imagen fija.
        </p>

        <h3>¿Guardáis los IDs que consulto?</h3>
        <p>
          No hay servidores ni base de datos: la aplicación funciona entera en tu navegador y tu historial
          de búsquedas se guarda solo en este dispositivo, con un botón para borrarlo cuando quieras. La
          consulta del perfil sí viaja a una API pública de terceros (<code>japi.rest</code>), que es quien
          responde con los datos que Discord publica.
        </p>

        <h3>¿Es legal ver el avatar de alguien?</h3>
        <p>
          Los avatares de Discord son información pública: cualquiera que comparta un servidor contigo ya
          los ve. Ampliar una imagen pública no es distinto de verla dentro de la aplicación. Otra cosa es
          redistribuirla o hacerla pasar por tuya, y eso no lo cubre ni la ley ni el sentido común.
        </p>
      </article>

      <footer>
        <p>Sin registro. Sin base de datos. Tu historial se queda en este navegador.</p>
        <p>Herramienta independiente, no afiliada a Discord Inc.</p>
      </footer>
    </main>
  );
}
