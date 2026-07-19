import { NextRequest, NextResponse } from "next/server";

type UpstreamResponse = {
  user?: {
    id: string;
    username: string;
    globalName?: string | null;
    avatar?: string | null;
    avatarUrl?: string | null;
  };
  error?: string;
};

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id")?.trim() || "";
  if (!/^\d{17,20}$/.test(id)) {
    return NextResponse.json({ error: "El ID debe contener entre 17 y 20 números." }, { status: 400 });
  }

  try {
    const response = await fetch(`https://discordlookup.org/api/discord-lookup?id=${encodeURIComponent(id)}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    const data = (await response.json()) as UpstreamResponse;
    if (!response.ok || !data.user) {
      return NextResponse.json({ error: data.error || "No se encontró una cuenta pública con ese ID." }, { status: 404 });
    }

    const avatarHash = data.user.avatar;
    const animated = avatarHash?.startsWith("a_");
    let avatarUrl: string;

    if (avatarHash) {
      avatarUrl = `https://cdn.discordapp.com/avatars/${id}/${avatarHash}.${animated ? "gif" : "png"}?size=4096`;
    } else {
      const index = Number((BigInt(id) >> 22n) % 6n);
      avatarUrl = `https://cdn.discordapp.com/embed/avatars/${index}.png?size=4096`;
    }

    return NextResponse.json({
      user: {
        id: data.user.id,
        username: data.user.username,
        globalName: data.user.globalName,
        avatarUrl,
      },
    });
  } catch {
    return NextResponse.json({ error: "El servicio de consulta no está disponible ahora mismo. Inténtalo de nuevo." }, { status: 502 });
  }
}
