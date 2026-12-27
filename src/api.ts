import { File, UploadType } from "expo-file-system";

export const API_URL = (process.env.EXPO_PUBLIC_API_URL || "http://localhost:3000").replace(/\/$/, "");
export const MAX_MEDIA_BYTES = 100 * 1024 * 1024;

export function resolveMediaUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (/^(https?:|data:|file:)/i.test(trimmed)) return trimmed;
  return `${API_URL}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
}

export function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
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

export type PostKind = "POST" | "PHOTO" | "REEL" | "STORY" | "JOB" | "FILE";

export type PostDetails = {
  mood?: string;
  tags?: string[];
  location?: string;
  link?: string;
  company?: string;
  jobLocation?: string;
  jobType?: string;
  salary?: string;
  applyUrl?: string;
  occasion?: string;
  occasionDate?: string;
};

export type Post = {
  id: string;
  kind?: PostKind;
  caption: string;
  mediaUrl?: string | null;
  mediaType: "NONE" | "IMAGE" | "VIDEO" | "DOCUMENT";
  mimeType?: string | null;
  mediaSize?: number | null;
  fileName?: string | null;
  createdAt: string;
  scheduledAt?: string | null;
  status?: "PUBLISHED" | "SCHEDULED" | "HIDDEN" | "DELETED";
  author: { id?: string; name: string | null; username: string | null; image: string | null };
  likeCount: number;
  commentCount: number;
  liked: boolean;
  bookmarked: boolean;
  edited?: boolean;
  views?: number;
  details?: PostDetails | null;
};

export type User = {
  id: string;
  name: string | null;
  username: string | null;
  image: string | null;
  onboardingComplete: boolean;
  bio?: string | null;
  location?: string | null;
  website?: string | null;
  designation?: string | null;
  socialLinks?: Record<string, string> | null;
  hobbies?: string[];
  isPrivate?: boolean;
  allowMessagesFrom?: "EVERYONE" | "FOLLOWERS" | "NOBODY";
  notifyLikes?: boolean;
  notifyComments?: boolean;
  notifyFollows?: boolean;
  notifyMessages?: boolean;
  notifyPosts?: boolean;
};

export type SearchUser = {
  id: string;
  name: string | null;
  username: string | null;
  image: string | null;
};

export type CommentItem = {
  id: string;
  body: string;
  deleted?: boolean;
  createdAt: string;
  author: SearchUser;
  replies?: CommentItem[];
};

export type ConversationSummary = {
  id: string;
  type: "DIRECT" | "GROUP";
  title: string | null;
  members: SearchUser[];
  lastMessage: { id: string; createdAt: string; body: string } | null;
  unread: number;
  updatedAt: string;
  isArchived?: boolean;
};

export type ChatMessage = {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string;
  sender?: SearchUser | null;
  readBy?: string[];
  liked?: boolean;
  likeCount?: number;
};

export type PickedFile = {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
  kind: "IMAGE" | "VIDEO" | "DOCUMENT";
};

export type UploadCompleteResult = {
  uploadId: string;
  key: string;
  fileName: string;
  url: string;
  mediaType: "IMAGE" | "VIDEO" | "DOCUMENT";
  mimeType: string;
  size: number;
};

export async function uploadMedia(
  token: string,
  file: PickedFile,
  allowAnyFile: boolean,
  onProgress?: (fraction: number) => void,
): Promise<UploadCompleteResult> {
  const localFile = new File(file.uri);
  const actualSize = localFile.size > 0 ? localFile.size : file.size;
  if (!Number.isSafeInteger(actualSize) || actualSize <= 0 || actualSize > MAX_MEDIA_BYTES) {
    throw new Error("File must be between 1 byte and 100 MB");
  }
  const presign = await api<{
    uploadId: string;
    key: string;
    uploadUrl: string;
    method: "PUT" | "POST";
    driver: "s3" | "mongodb" | "local";
    headers?: Record<string, string>;
  }>("/api/uploads/presign", token, {
    method: "POST",
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.mimeType || "application/octet-stream",
      size: actualSize,
      allowAnyFile,
    }),
  });

  if (presign.driver === "s3") {
    const task = localFile.createUploadTask(presign.uploadUrl, {
      httpMethod: "PUT",
      uploadType: UploadType.BINARY_CONTENT,
      headers: presign.headers || { "Content-Type": file.mimeType || "application/octet-stream" },
      onProgress: ({ bytesSent, totalBytes }) => {
        if (onProgress && totalBytes > 0) onProgress(Math.min(0.95, bytesSent / totalBytes));
      },
    });
    const res = await task.uploadAsync();
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Upload failed (${res.status})`);
    }
  } else {
    const targetUrl = resolveMediaUrl(presign.uploadUrl)!;
    const task = localFile.createUploadTask(targetUrl, {
      httpMethod: "POST",
      uploadType: UploadType.MULTIPART,
      fieldName: "file",
      mimeType: file.mimeType || "application/octet-stream",
      headers: { Authorization: `Bearer ${token}` },
      parameters: { key: presign.key },
      onProgress: ({ bytesSent, totalBytes }) => {
        if (onProgress && totalBytes > 0) onProgress(Math.min(0.95, bytesSent / totalBytes));
      },
    });
    const res = await task.uploadAsync();
    if (res.status < 200 || res.status >= 300) {
      let msg = `Upload failed (${res.status})`;
      try {
        const parsed = JSON.parse(res.body) as { error?: string };
        if (parsed.error) msg = parsed.error;
      } catch { /* ignore */ }
      throw new Error(msg);
    }
  }

  onProgress?.(0.97);
  const completed = await api<UploadCompleteResult>("/api/uploads/complete", token, {
    method: "POST",
    body: JSON.stringify({ uploadId: presign.uploadId }),
  });
  onProgress?.(1);
  return completed;
}

export function parseChatText(raw: string): { text: string; encrypted: boolean } {
  try {
    const parsed = JSON.parse(raw) as { v?: number; text?: string };
    if (parsed.v === 2 && typeof parsed.text === "string") {
      return { text: parsed.text, encrypted: false };
    }
    if (parsed.v === 1) {
      return { text: "🔒 Encrypted message (view on web)", encrypted: true };
    }
  } catch { /* ignore */ }
  return { text: raw, encrypted: false };
}
