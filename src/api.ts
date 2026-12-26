export const API_URL = (process.env.EXPO_PUBLIC_API_URL || "http://localhost:3000").replace(/\/$/, "");

export function resolveMediaUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (/^(https?:|data:|file:)/i.test(trimmed)) return trimmed;
  return `${API_URL}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
}

export async function api<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
      ...init.headers,
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
  return payload as T;
}

export type Post = {
  id: string;
  kind?: "POST" | "PHOTO" | "REEL" | "STORY" | "JOB" | "FILE";
  caption: string;
  mediaUrl?: string | null;
  mediaType: "NONE" | "IMAGE" | "VIDEO" | "DOCUMENT";
  createdAt: string;
  author: { name: string | null; username: string | null; image: string | null };
  likeCount: number;
  commentCount: number;
  liked: boolean;
  bookmarked: boolean;
  details?: { mood?: string; tags?: string[] } | null;
};

export type User = { id: string; name: string | null; username: string | null; image: string | null; onboardingComplete: boolean };
