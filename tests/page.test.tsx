import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import Home from "../app/page";

const ANA = "111111111111111111";
const LUIS = "222222222222222222";
const RECENT_KEY = "zoomdiscord:recent";

const avatarUrl = (id: string, hash = "hash", extension = "png") =>
  `https://cdn.discordapp.com/avatars/${id}/${hash}.${extension}?size=4096`;

const profile = (id: string, name: string) => ({
  id,
  username: name.toLowerCase(),
  globalName: name,
  avatarUrl: avatarUrl(id),
});

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

const userReply = (id: string, name: string, avatar: string | null = "hash") =>
  reply({
    data: {
      id,
      username: name.toLowerCase(),
      global_name: name,
      avatar,
      defaultAvatarURL: "https://cdn.discordapp.com/embed/avatars/1.png",
    },
  });

const fetchMock = vi.fn<typeof fetch>();

function search(id: string) {
  fireEvent.change(screen.getByLabelText("ID de usuario"), { target: { value: id } });
  fireEvent.click(screen.getByRole("button", { name: /ver avatar/i }));
}

const savedIds = () =>
  (JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "[]") as { id: string }[]).map((entry) => entry.id);

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("busca un ID, muestra el avatar y lo guarda en el historial y en la URL", async () => {
  fetchMock.mockResolvedValue(userReply(ANA, "Ana"));
  render(<Home />);
  search(ANA);

  const image = await screen.findByAltText("Avatar ampliado de Ana");
  expect(image.getAttribute("src")).toBe(avatarUrl(ANA));
  expect(fetchMock.mock.calls[0][0]).toBe(`https://japi.rest/discord/v1/user/${ANA}`);
  expect(window.location.search).toBe(`?id=${ANA}`);
  expect(savedIds()).toEqual([ANA]);

  fireEvent.load(image);
  expect(screen.queryByText("Cargando máxima resolución")).toBeNull();
});

test("pide en GIF los avatares animados y usa el predeterminado si no hay ninguno", async () => {
  fetchMock.mockResolvedValueOnce(userReply(ANA, "Ana", "a_hash"));
  render(<Home />);
  search(ANA);
  const animated = await screen.findByAltText("Avatar ampliado de Ana");
  expect(animated.getAttribute("src")).toBe(avatarUrl(ANA, "a_hash", "gif"));
  fireEvent.load(animated);

  fetchMock.mockResolvedValueOnce(userReply(LUIS, "Luis", null));
  search(LUIS);
  const fallback = await screen.findByAltText("Avatar ampliado de Luis");
  expect(fallback.getAttribute("src")).toBe("https://cdn.discordapp.com/embed/avatars/1.png");
});

test("no consulta el servicio si el ID no es válido", () => {
  render(<Home />);
  search("123");
  expect(screen.getByRole("alert").textContent).toMatch(/ID válido/);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("explica los fallos del servicio en español", async () => {
  render(<Home />);

  fetchMock.mockResolvedValueOnce(reply({}, 429));
  search(ANA);
  await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Demasiadas consultas/));

  fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  search(ANA);
  await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/No se pudo conectar/));

  fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 502 }));
  search(ANA);
  await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/no responde bien/));
});

test.each([
  ["usuario desconocido", { message: "Unknown User", code: 10013 }],
  ["ID fuera de rango", { message: "Invalid Form Body", code: 50035 }],
])("avisa de que el usuario no existe: %s", async (_case, data) => {
  // El servicio responde 400 y mete el error de Discord dentro de `data`.
  fetchMock.mockResolvedValue(reply({ data }, 400));
  render(<Home />);
  search(ANA);
  await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/No existe ningún usuario/));
  expect(savedIds()).toEqual([]);
});

test("busca automáticamente el ID del enlace directo", async () => {
  window.history.replaceState(null, "", `/?id=${ANA}`);
  fetchMock.mockResolvedValue(userReply(ANA, "Ana"));
  render(<Home />);
  await screen.findByAltText("Avatar ampliado de Ana");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("no se queda cargando al pulsar en el historial el avatar que ya está abierto", () => {
  window.localStorage.setItem(RECENT_KEY, JSON.stringify([profile(ANA, "Ana")]));
  render(<Home />);
  const entry = within(screen.getByRole("complementary")).getByText("Ana");
  fireEvent.click(entry);
  fireEvent.load(screen.getByAltText("Avatar ampliado de Ana"));

  fireEvent.click(entry);
  expect(screen.queryByText("Cargando máxima resolución")).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /ver avatar/i }).disabled).toBe(false);
});

test("abrir una búsqueda reciente descarta la consulta que estaba en marcha", async () => {
  window.localStorage.setItem(RECENT_KEY, JSON.stringify([profile(LUIS, "Luis")]));
  let answer: (response: Response) => void = () => {};
  fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  render(<Home />);
  search(ANA);
  fireEvent.click(within(screen.getByRole("complementary")).getByText("Luis"));
  fireEvent.load(screen.getByAltText("Avatar ampliado de Luis"));

  await act(async () => answer(userReply(ANA, "Ana")));
  expect(screen.getByAltText("Avatar ampliado de Luis")).toBeTruthy();
  expect(screen.queryByAltText("Avatar ampliado de Ana")).toBeNull();
  expect(window.location.search).toBe(`?id=${LUIS}`);
  expect(savedIds()).toEqual([LUIS]);
});

test("el historial pide miniaturas y no la imagen a tamaño completo", () => {
  const byDefault = { ...profile(LUIS, "Luis"), avatarUrl: "https://cdn.discordapp.com/embed/avatars/1.png" };
  window.localStorage.setItem(RECENT_KEY, JSON.stringify([profile(ANA, "Ana"), byDefault]));
  const { container } = render(<Home />);
  const sources = [...container.querySelectorAll(".recentItem img")].map((image) => image.getAttribute("src"));
  expect(sources).toEqual([`https://cdn.discordapp.com/avatars/${ANA}/hash.png?size=128`, byDefault.avatarUrl]);
});

test("el zoom sigue al desplazamiento: salto con la rueda, suave con el trackpad", () => {
  window.localStorage.setItem(RECENT_KEY, JSON.stringify([profile(ANA, "Ana")]));
  const { container } = render(<Home />);
  fireEvent.click(within(screen.getByRole("complementary")).getByText("Ana"));
  fireEvent.load(screen.getByAltText("Avatar ampliado de Ana"));
  const canvas = container.querySelector(".canvas")!;

  fireEvent.wheel(canvas, { deltaY: -100 });
  expect(screen.getByText("115%")).toBeTruthy();
  fireEvent.wheel(canvas, { deltaY: 100 });
  expect(screen.getByText("100%")).toBeTruthy();

  for (let index = 0; index < 10; index += 1) fireEvent.wheel(canvas, { deltaY: -4 });
  expect(screen.getByText("116%")).toBeTruthy();
});

test("no guarda como imagen una respuesta de error del CDN", async () => {
  window.localStorage.setItem(RECENT_KEY, JSON.stringify([profile(ANA, "Ana")]));
  const openWindow = vi.spyOn(window, "open").mockReturnValue(null);
  const clickLink = vi.spyOn(HTMLAnchorElement.prototype, "click").mockReturnValue();
  URL.createObjectURL = () => "blob:avatar";
  URL.revokeObjectURL = () => {};
  render(<Home />);
  fireEvent.click(within(screen.getByRole("complementary")).getByText("Ana"));

  fetchMock.mockResolvedValueOnce(new Response("Not found", { status: 404 }));
  fireEvent.click(screen.getByRole("button", { name: "Descargar" }));
  await waitFor(() => expect(openWindow).toHaveBeenCalledWith(avatarUrl(ANA), "_blank", "noopener,noreferrer"));
  expect(clickLink).not.toHaveBeenCalled();

  fetchMock.mockResolvedValueOnce(new Response("imagen", { headers: { "Content-Type": "image/png" } }));
  fireEvent.click(screen.getByRole("button", { name: "Descargar" }));
  await waitFor(() => expect(clickLink).toHaveBeenCalledTimes(1));
});

test("muestra la resolución real de la imagen, no la que se pidió", () => {
  window.localStorage.setItem(RECENT_KEY, JSON.stringify([profile(ANA, "Ana")]));
  render(<Home />);
  fireEvent.click(within(screen.getByRole("complementary")).getByText("Ana"));
  const image = screen.getByAltText("Avatar ampliado de Ana");
  Object.defineProperties(image, { naturalWidth: { value: 338 }, naturalHeight: { value: 338 } });
  expect(screen.queryByText(/tamaño original/)).toBeNull();
  fireEvent.load(image);
  expect(screen.getByText("338 × 338 px · tamaño original")).toBeTruthy();
});

test("anuncia la carga y las copias a lectores de pantalla, pero no cada paso del zoom", async () => {
  vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  fetchMock.mockResolvedValue(userReply(ANA, "Ana"));
  const { container } = render(<Home />);
  // Las regiones existen antes de que haya nada que anunciar.
  const [viewer, clipboard] = screen.getAllByRole("status");
  expect(viewer.textContent).toBe("");

  search(ANA);
  expect(viewer.textContent).toBe("Buscando perfil público");
  const image = await screen.findByAltText("Avatar ampliado de Ana");
  expect(viewer.textContent).toBe("Cargando la imagen");
  fireEvent.load(image);
  expect(viewer.textContent).toBe("Avatar de Ana cargado");

  fireEvent.change(screen.getByLabelText("Nivel de zoom"), { target: { value: "2" } });
  expect(screen.getByLabelText("Nivel de zoom").getAttribute("aria-valuetext")).toBe("200%");
  expect(viewer.textContent).toBe("Avatar de Ana cargado");
  expect(container.querySelector("[aria-live]")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Copiar el ID de Ana" }));
  await waitFor(() => expect(clipboard.textContent).toBe("Copiado al portapapeles"));
});

test("un fallo al cargar imágenes no borra el historial", () => {
  window.localStorage.setItem(RECENT_KEY, JSON.stringify([profile(ANA, "Ana"), profile(LUIS, "Luis")]));
  const { container } = render(<Home />);
  container.querySelectorAll(".recentItem img").forEach((image) => fireEvent.error(image));
  expect(savedIds()).toEqual([ANA, LUIS]);

  fireEvent.click(within(screen.getByRole("complementary")).getByText("Ana"));
  fireEvent.error(screen.getByAltText("Avatar ampliado de Ana"));
  expect(savedIds()).toEqual([ANA, LUIS]);
  // El ID queda escrito para poder repetir la consulta con un clic.
  expect(screen.getByRole("alert").textContent).toMatch(/Ver avatar/);
  expect(screen.getByLabelText<HTMLInputElement>("ID de usuario").value).toBe(ANA);
});

test("reabre una búsqueda reciente sin volver a consultar y permite borrar el historial", () => {
  window.localStorage.setItem(RECENT_KEY, JSON.stringify([profile(ANA, "Ana"), profile(LUIS, "Luis")]));
  render(<Home />);
  const panel = within(screen.getByRole("complementary"));

  fireEvent.click(panel.getByText("Luis"));
  expect(screen.getByAltText("Avatar ampliado de Luis")).toBeTruthy();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(savedIds()).toEqual([LUIS, ANA]);

  fireEvent.click(panel.getByRole("button", { name: "Borrar" }));
  expect(savedIds()).toEqual([]);
});
