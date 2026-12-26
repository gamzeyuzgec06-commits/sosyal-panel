const ALLOWED_ORIGINS = [
  "https://gamezeyuzgec06-commits.github.io",
  "http://localhost:8788"
];

function json(data, status = 200, origin = "*") {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}

function validLink(value, domains) {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" &&
      domains.some(domain =>
        parsed.hostname === domain ||
        parsed.hostname.endsWith("." + domain)
      );
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const corsOrigin = allowed ? origin : "null";

    if (request.method === "OPTIONS") {
      if (!allowed) return new Response(null, { status: 403 });
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": corsOrigin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400"
        }
      });
    }

    if (origin && !allowed) {
      return json({ success: false, error: "Erişim izni yok." }, 403, corsOrigin);
    }

    const ytKey = env.YOUTUBE_API_KEY || env.API_KEY_1;

    if (url.pathname === "/" || url.pathname === "/api/health") {
      return json({
        success: true,
        service: "BoostPanel",
        status: "online",
        youtube: ytKey ? "API anahtarı tanımlı" : "API anahtarı bekleniyor",
        spotify: "oEmbed hazır"
      }, 200, corsOrigin);
    }

    if (url.pathname === "/api/validate-links" && request.method === "POST") {
      try {
        const body = await request.json();
        return json({
          success: true,
          youtube: validLink(body.youtube, ["youtube.com", "youtu.be"]),
          spotify: validLink(body.spotify, ["spotify.com", "open.spotify.com"]),
          message: "Bağlantı kontrol edildi. Bu işlem hesap sahipliğini doğrulamaz."
        }, 200, corsOrigin);
      } catch {
        return json({ success: false, error: "Geçersiz istek." }, 400, corsOrigin);
      }
    }

    if (url.pathname === "/api/youtube/channel" && request.method === "GET") {
      if (!ytKey) {
        return json({ success: false, error: "YouTube API anahtarı tanımlanmamış." }, 503, corsOrigin);
      }

      const id = url.searchParams.get("id");
      const handle = url.searchParams.get("handle");
      if (!id && !handle) {
        return json({ success: false, error: "Kanal ID veya handle gerekli." }, 400, corsOrigin);
      }

      const api = new URL("https://www.googleapis.com/youtube/v3/channels");
      api.searchParams.set("part", "snippet,statistics");
      api.searchParams.set("key", ytKey);

      if (id) api.searchParams.set("id", id);
      else api.searchParams.set("forHandle", handle.replace(/^@/, ""));

      try {
        const response = await fetch(api.toString());
        const data = await response.json();

        if (!response.ok) {
          return json({ success: false, error: data.error?.message || "YouTube API hatası." }, 502, corsOrigin);
        }

        const channel = data.items?.[0];
        if (!channel) {
          return json({ success: false, error: "YouTube kanalı bulunamadı." }, 404, corsOrigin);
        }

        const stats = channel.statistics || {};
        return json({
          success: true,
          channel: {
            id: channel.id,
            title: channel.snippet?.title || "",
            thumbnail: channel.snippet?.thumbnails?.high?.url || "",
            subscribers: stats.subscriberCount ?? null,
            views: stats.viewCount ?? null,
            videos: stats.videoCount ?? null,
            hiddenSubscribers: stats.hiddenSubscriberCount ?? false
          }
        }, 200, corsOrigin);
      } catch {
        return json({ success: false, error: "YouTube bağlantısı kurulamadı." }, 500, corsOrigin);
      }
    }

    if (url.pathname === "/api/spotify/oembed" && request.method === "GET") {
      const targetUrl = url.searchParams.get("url");
      if (!validLink(targetUrl, ["open.spotify.com", "spotify.com"])) {
        return json({ success: false, error: "Geçerli bir Spotify bağlantısı gerekli." }, 400, corsOrigin);
      }

      try {
        const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(targetUrl)}`;
        const res = await fetch(oembedUrl);
        if (!res.ok) {
          return json({ success: false, error: "Spotify bilgisi alınamadı." }, 502, corsOrigin);
        }
        const meta = await res.json();
        return json({
          success: true,
          track: {
            title: meta.title || "",
            thumbnail: meta.thumbnail_url || "",
            provider: meta.provider_name || "Spotify"
          }
        }, 200, corsOrigin);
      } catch {
        return json({ success: false, error: "Spotify bağlantısı kurulamadı." }, 500, corsOrigin);
      }
    }

    return json({ success: false, error: "İstenen adres bulunamadı." }, 404, corsOrigin);
  }
};
