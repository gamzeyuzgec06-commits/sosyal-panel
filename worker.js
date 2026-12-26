const ALLOWED_ORIGINS = [
  "https://gamzeyuzgec06-commits.github.io",
  "http://localhost:8788",
  "http://127.0.0.1:8788"
];

function resolveOrigin(request) {
  const origin = request.headers.get("Origin") || "";
  if (!origin) return "*";
  return ALLOWED_ORIGINS.includes(origin) ? origin : null;
}

function json(data, status = 200, corsOrigin = "*") {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  };
  if (corsOrigin) {
    headers["Access-Control-Allow-Origin"] = corsOrigin;
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function validLink(value, domains) {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "https:" &&
      domains.some(
        (domain) => parsed.hostname === domain || parsed.hostname.endsWith("." + domain)
      )
    );
  } catch {
    return false;
  }
}

function parseYouTubeInput(raw) {
  const value = (raw || "").trim();
  if (!value) return { id: "", handle: "", query: "" };

  try {
    const u = new URL(value.startsWith("http") ? value : `https://${value}`);
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts[0] === "channel" && parts[1]) {
      return { id: parts[1], handle: "", query: parts[1] };
    }
    if (parts[0] && parts[0].startsWith("@")) {
      const h = parts[0].slice(1);
      return { id: "", handle: h, query: h };
    }
    if ((parts[0] === "c" || parts[0] === "user") && parts[1]) {
      return { id: "", handle: "", query: parts[1] };
    }
  } catch {
    // URL değilse düz metin olarak devam et
  }

  if (/^UC[\w-]{10,}$/.test(value)) {
    return { id: value, handle: "", query: value };
  }
  const handle = value.replace(/^@/, "");
  return { id: "", handle, query: handle };
}

async function fetchChannelById(id, ytKey) {
  const api = new URL("https://www.googleapis.com/youtube/v3/channels");
  api.searchParams.set("part", "snippet,statistics");
  api.searchParams.set("key", ytKey);
  api.searchParams.set("id", id);
  const res = await fetch(api.toString());
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error?.message || "YouTube API hatası.");
  }
  return data.items?.[0] || null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsOrigin = resolveOrigin(request);

    if (request.method === "OPTIONS") {
      if (!corsOrigin) return new Response(null, { status: 403 });
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": corsOrigin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400"
        }
      });
    }

    if (!corsOrigin) {
      return json({ success: false, error: "Erişim izni yok." }, 403, null);
    }

    const ytKey = env.YOUTUBE_API_KEY || env.API_KEY_1;

    if (url.pathname === "/" || url.pathname === "/api/health") {
      return json(
        {
          success: true,
          service: "BoostPanel",
          status: "online",
          youtube: ytKey ? "API anahtarı tanımlı" : "API anahtarı bekleniyor",
          spotify: "oEmbed hazır"
        },
        200,
        corsOrigin
      );
    }

    if (url.pathname === "/api/validate-links" && request.method === "POST") {
      try {
        const body = await request.json();
        return json(
          {
            success: true,
            youtube: validLink(body.youtube, ["youtube.com", "youtu.be"]),
            spotify: validLink(body.spotify, ["spotify.com", "open.spotify.com"]),
            message: "Bağlantı kontrol edildi. Bu işlem hesap sahipliğini doğrulamaz."
          },
          200,
          corsOrigin
        );
      } catch {
        return json({ success: false, error: "Geçersiz istek." }, 400, corsOrigin);
      }
    }

    if (url.pathname === "/api/youtube/channel" && request.method === "GET") {
      if (!ytKey) {
        return json({ success: false, error: "YouTube API anahtarı tanımlanmamış." }, 503, corsOrigin);
      }

      const rawInput =
        url.searchParams.get("id") ||
        url.searchParams.get("handle") ||
        url.searchParams.get("q") ||
        "";
      const parsed = parseYouTubeInput(rawInput);

      if (!parsed.id && !parsed.handle && !parsed.query) {
        return json({ success: false, error: "Kanal ID, @handle veya isim gerekli." }, 400, corsOrigin);
      }

      try {
        let channel = null;

        if (parsed.id) {
          channel = await fetchChannelById(parsed.id, ytKey);
        }

        if (!channel && parsed.handle) {
          const api = new URL("https://www.googleapis.com/youtube/v3/channels");
          api.searchParams.set("part", "snippet,statistics");
          api.searchParams.set("key", ytKey);
          api.searchParams.set("forHandle", parsed.handle);
          const res = await fetch(api.toString());
          const data = await res.json();
          if (!res.ok) {
            return json({ success: false, error: data.error?.message || "YouTube API hatası." }, 502, corsOrigin);
          }
          channel = data.items?.[0] || null;
        }

        if (!channel && parsed.query) {
          const searchApi = new URL("https://www.googleapis.com/youtube/v3/search");
          searchApi.searchParams.set("part", "snippet");
          searchApi.searchParams.set("type", "channel");
          searchApi.searchParams.set("maxResults", "1");
          searchApi.searchParams.set("q", parsed.query);
          searchApi.searchParams.set("key", ytKey);
          const sRes = await fetch(searchApi.toString());
          const sData = await sRes.json();
          if (!sRes.ok) {
            return json({ success: false, error: sData.error?.message || "YouTube arama hatası." }, 502, corsOrigin);
          }
          const foundId = sData.items?.[0]?.snippet?.channelId || sData.items?.[0]?.id?.channelId;
          if (foundId) {
            channel = await fetchChannelById(foundId, ytKey);
          }
        }

        if (!channel) {
          return json({ success: false, error: "YouTube kanalı bulunamadı." }, 404, corsOrigin);
        }

        const stats = channel.statistics || {};
        const views = Number(stats.viewCount || 0);
        const videos = Number(stats.videoCount || 0);
        return json(
          {
            success: true,
            channel: {
              id: channel.id,
              title: channel.snippet?.title || "",
              handle: channel.snippet?.customUrl || "",
              thumbnail: channel.snippet?.thumbnails?.high?.url || "",
              subscribers: stats.subscriberCount ?? null,
              views: stats.viewCount ?? null,
              videos: stats.videoCount ?? null,
              avgViewsPerVideo: videos > 0 ? Math.round(views / videos) : 0,
              hiddenSubscribers: stats.hiddenSubscriberCount ?? false
            }
          },
          200,
          corsOrigin
        );
      } catch (err) {
        return json({ success: false, error: err?.message || "YouTube bağlantısı kurulmadı." }, 502, corsOrigin);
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
        return json(
          {
            success: true,
            track: {
              title: meta.title || "",
              thumbnail: meta.thumbnail_url || "",
              provider: meta.provider_name || "Spotify"
            }
          },
          200,
          corsOrigin
        );
      } catch {
        return json({ success: false, error: "Spotify bağlantısı kurulmadı." }, 500, corsOrigin);
      }
    }

    return json({ success: false, error: "İstenen adres bulunamadı." }, 404, corsOrigin);
  }
};
