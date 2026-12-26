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

async function youtubeChannel(env, params) {
  if (!env.YOUTUBE_API_KEY) {
    return {
      error: "YouTube API anahtarı henüz Cloudflare Secret olarak eklenmedi."
    };
  }

  const id = params.get("id");
  const handle = params.get("handle");

  if (!id && !handle) {
    return { error: "Kanal ID veya handle gerekli." };
  }

  const api = new URL(
    "https://www.googleapis.com/youtube/v3/channels"
  );

  api.searchParams.set("part", "snippet,statistics");
  api.searchParams.set("key", env.YOUTUBE_API_KEY);

  if (id) {
    api.searchParams.set("id", id);
  } else {
    api.searchParams.set(
      "forHandle",
      handle.replace(/^@/, "")
    );
  }

  const response = await fetch(api.toString());
  const result = await response.json();

  if (!response.ok) {
    return {
      error: "YouTube API isteği başarısız.",
      details: result.error?.message || "Bilinmeyen API hatası."
    };
  }

  if (!result.items || result.items.length === 0) {
    return { error: "YouTube kanalı bulunamadı." };
  }

  const channel = result.items[0];
  const stats = channel.statistics || {};

  return {
    success: true,
    channel: {
      id: channel.id,
      title: channel.snippet?.title || "",
      description: channel.snippet?.description || "",
      thumbnail: channel.snippet?.thumbnails?.high?.url ||
        channel.snippet?.thumbnails?.default?.url || "",
      subscribers: stats.subscriberCount ?? null,
      views: stats.viewCount ?? null,
      videos: stats.videoCount ?? null,
      hiddenSubscribers: stats.hiddenSubscriberCount ?? false
    }
  };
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

    if (url.pathname === "/" || url.pathname === "/api/health") {
      return json({
        success: true,
        service: "BoostPanel",
        status: "online",
        youtube: env.YOUTUBE_API_KEY ? "API anahtarı tanımlı" : "API anahtarı bekleniyor",
        spotify: "API bağlantısı bekleniyor"
      }, 200, corsOrigin);
    }

    if (url.pathname === "/api/youtube/channel" && request.method === "GET") {
      try {
        const result = await youtubeChannel(env, url.searchParams);
        return json(result, result.error ? 400 : 200, corsOrigin);
      } catch {
        return json({
          success: false,
          error: "YouTube kanal bilgileri alınamadı."
        }, 500, corsOrigin);
      }
    }

    if (url.pathname === "/api/validate-links" && request.method === "POST") {
      try {
        const body = await request.json();

        const youtube = validLink(body.youtube, [
          "youtube.com", "youtu.be"
        ]);

        const spotify = validLink(body.spotify, [
          "spotify.com"
        ]);

        return json({
          success: true,
          youtube,
          spotify,
          message: "Bağlantı kontrolü tamamlandı. Bu işlem hesap sahipliğini doğrulamaz."
        }, 200, corsOrigin);
      } catch {
        return json({
          success: false,
          error: "Geçersiz istek."
        }, 400, corsOrigin);
      }
    }

    return json({
      success: false,
      error: "İstenen adres bulunamadı."
    }, 404, corsOrigin);
  }
};
