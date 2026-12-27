import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api, Post, resolveMediaUrl, SearchUser } from "../api";
import { c } from "../theme";

type ConnectionType = "followers" | "following";

type ProfilePayload = {
  user: {
    id: string;
    name: string | null;
    username: string | null;
    bio: string | null;
    location: string | null;
    website: string | null;
    designation: string | null;
    socialLinks: Record<string, string> | null;
    hobbies: string[];
    image: string | null;
    isPrivate: boolean;
    counts: { followers: number; following: number; posts: number };
  };
  viewer: {
    following: boolean;
    followRequested: boolean;
    restricted: boolean;
    blocked: boolean;
    isSelf: boolean;
    privateLocked?: boolean;
  };
  posts: Post[];
};

function ProfileAvatar({ person, size = 76 }: { person: SearchUser; size?: number }) {
  const uri = resolveMediaUrl(person.image);
  if (uri) {
    return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.surface2 }} />;
  }
  const initial = (person.name || person.username || "P").trim()[0]?.toUpperCase() || "P";
  return (
    <View style={[styles.avatarFallback, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={{ color: "#f8d6c9", fontSize: size * 0.36, fontWeight: "700" }}>{initial}</Text>
    </View>
  );
}

function relative(date: string) {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h`;
  return `${Math.floor(mins / 1440)}d`;
}

export function UserProfileScreen({
  token,
  username,
  onBack,
  onMessage,
  currentUserId,
  onPostAction,
  onSharePost,
  onComment,
  onManagePost,
  onViewProfile,
}: {
  token: string;
  username: string;
  onBack: () => void;
  onMessage: (person: SearchUser) => void;
  currentUserId: string;
  onSharePost: (post: Post) => void;
  onComment: (postId: string) => void;
  onManagePost: (post: Post) => void;
  onViewProfile: (person: SearchUser) => void;
  onPostAction: (post: Post, action: "like" | "bookmark") => Promise<{ liked?: boolean; bookmarked?: boolean } | undefined>;
}) {
  const [profile, setProfile] = useState<ProfilePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [connectionType, setConnectionType] = useState<ConnectionType | null>(null);
  const [connections, setConnections] = useState<SearchUser[]>([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);
  const [connectionsError, setConnectionsError] = useState("");

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await api<ProfilePayload>(`/api/users/${encodeURIComponent(username)}`, token);
      setProfile(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load profile");
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [token, username]);

  const togglePostLike = async (post: Post) => {
    const result = await onPostAction(post, "like");
    const liked = result?.liked;
    if (typeof liked !== "boolean") return;
    setProfile((current) => current ? {
      ...current,
      posts: current.posts.map((item) => item.id === post.id
        ? { ...item, liked, likeCount: Math.max(0, item.likeCount + (liked ? 1 : -1)) }
        : item),
    } : current);
  };

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const openConnections = async (type: ConnectionType) => {
    setConnectionType(type);
    setConnections([]);
    setConnectionsError("");
    setConnectionsLoading(true);
    try {
      const result = await api<{ items: SearchUser[] }>(
        `/api/users/${encodeURIComponent(username)}/connections?type=${type}`,
        token,
      );
      setConnections(result.items || []);
    } catch (e) {
      setConnectionsError(e instanceof Error ? e.message : `Could not load ${type}`);
    } finally {
      setConnectionsLoading(false);
    }
  };

  const performAction = async (action: "follow" | "restrict") => {
    if (!profile || busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/users/${encodeURIComponent(username)}/${action}`, token, { method: "POST" });
      await loadProfile();
    } catch (e) {
      setError(e instanceof Error ? e.message : `Could not ${action} this account`);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !profile) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={c.orange} />
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={styles.screen}>
        <Pressable onPress={onBack} style={styles.backButton}>
          <Ionicons name="chevron-back" size={21} color={c.ink} />
          <Text style={styles.backLabel}>Back</Text>
        </Pressable>
        {!!error && <Text style={styles.error}>{error}</Text>}
        <Pressable onPress={() => void loadProfile()} style={styles.retryButton}>
          <Text style={styles.buttonLabel}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  const person: SearchUser = {
    id: profile.user.id,
    name: profile.user.name,
    username: profile.user.username,
    image: profile.user.image,
  };
  const website = profile.user.website;
  const followLabel = profile.viewer.following
    ? "Following"
    : profile.viewer.followRequested
      ? "Requested"
      : "Follow";

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Pressable onPress={onBack} style={styles.backButton}>
        <Ionicons name="chevron-back" size={21} color={c.ink} />
        <Text style={styles.backLabel}>Back</Text>
      </Pressable>

      <View style={styles.profileCard}>
        <ProfileAvatar person={person} />
        <Text style={styles.name}>{person.name || "Postrr member"}</Text>
        <Text style={styles.handle}>@{person.username || "member"}{profile.user.isPrivate ? " · Private" : ""}</Text>
        {!!profile.user.designation && <Text style={styles.detail}>{profile.user.designation}</Text>}
        {!!profile.user.bio && <Text style={styles.bio}>{profile.user.bio}</Text>}
        {!!profile.user.location && <Text style={styles.detail}>{profile.user.location}</Text>}
        {!!profile.user.website && (
          <Pressable onPress={() => void Linking.openURL(website || "").catch((e) => setError(e instanceof Error ? e.message : "Could not open website"))}>
            <Text style={styles.link}>{website}</Text>
          </Pressable>
        )}
        {!!profile.user.hobbies.length && (
          <View style={styles.hobbies}>
            {profile.user.hobbies.map((hobby) => <Text key={hobby} style={styles.hobby}>{hobby}</Text>)}
          </View>
        )}
        {!!Object.keys(profile.user.socialLinks || {}).length && (
          <View style={styles.links}>
            {Object.entries(profile.user.socialLinks || {}).map(([label, url]) => (
              <Pressable key={label} onPress={() => void Linking.openURL(url).catch((e) => setError(e instanceof Error ? e.message : "Could not open profile link"))} style={styles.linkChip}>
                <Text style={styles.link}>{label}</Text>
              </Pressable>
            ))}
          </View>
        )}

        <View style={styles.counts}>
          <View style={styles.countItem}>
            <Text style={styles.countValue}>{profile.user.counts.posts}</Text>
            <Text style={styles.countLabel}>Posts</Text>
          </View>
          <Pressable onPress={() => void openConnections("followers")} style={styles.countItem}>
            <Text style={styles.countValue}>{profile.user.counts.followers}</Text>
            <Text style={styles.countLabel}>Followers</Text>
          </Pressable>
          <Pressable onPress={() => void openConnections("following")} style={styles.countItem}>
            <Text style={styles.countValue}>{profile.user.counts.following}</Text>
            <Text style={styles.countLabel}>Following</Text>
          </Pressable>
        </View>

        {!profile.viewer.isSelf && !profile.viewer.blocked && (
          <View style={styles.actions}>
            <Pressable
              disabled={busy}
              onPress={() => void performAction("follow")}
              style={[styles.primaryButton, busy && styles.disabled]}
            >
              {busy ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.buttonLabel}>{followLabel}</Text>}
            </Pressable>
            <Pressable
              disabled={busy}
              onPress={() => void onMessage(person)}
              style={styles.secondaryButton}
            >
              <Ionicons name="chatbubble-outline" size={15} color={c.ink} />
              <Text style={styles.secondaryLabel}>Message</Text>
            </Pressable>
            <Pressable
              disabled={busy}
              onPress={() => void performAction("restrict")}
              style={styles.secondaryButton}
            >
              <Ionicons name={profile.viewer.restricted ? "checkmark-circle-outline" : "remove-circle-outline"} size={15} color={c.ink} />
              <Text style={styles.secondaryLabel}>{profile.viewer.restricted ? "Unrestrict" : "Restrict"}</Text>
            </Pressable>
          </View>
        )}
      </View>

      {!!error && <Text style={styles.error}>{error}</Text>}
      {profile.viewer.privateLocked ? (
        <View style={styles.emptyCard}>
          <Ionicons name="lock-closed-outline" color={c.muted} size={22} />
          <Text style={styles.emptyText}>Follow this private account to see its posts.</Text>
        </View>
      ) : (
        <>
          <Text style={styles.sectionTitle}>Posts</Text>
          {profile.posts.length === 0 ? (
            <View style={styles.emptyCard}><Text style={styles.emptyText}>No posts yet.</Text></View>
          ) : profile.posts.map((post) => (
            <View key={post.id} style={styles.postCard}>
              {!!post.caption && <Text style={styles.postCaption}>{post.caption}</Text>}
              <Text style={styles.postMeta}>{relative(post.createdAt)} · {post.likeCount} likes · {post.commentCount} comments</Text>
              <View style={styles.postActions}>
                <Pressable onPress={() => void togglePostLike(post)} style={styles.postAction}>
                  <Ionicons name={post.liked ? "heart" : "heart-outline"} color={post.liked ? c.orange : c.muted} size={18} />
                  <Text style={styles.postActionText}>{post.likeCount}</Text>
                </Pressable>
                <Pressable onPress={() => onComment(post.id)} style={styles.postAction}>
                  <Ionicons name="chatbubble-ellipses-outline" color={c.muted} size={17} />
                  <Text style={styles.postActionText}>{post.commentCount}</Text>
                </Pressable>
                <Pressable onPress={() => onSharePost(post)} style={styles.postAction}>
                  <Ionicons name="paper-plane-outline" color={c.muted} size={17} />
                </Pressable>
                <Pressable
                  onPress={() => onManagePost(post)}
                  style={styles.postAction}
                  accessibilityLabel={post.author.id === currentUserId ? "Manage post" : "Post options"}
                >
                  <Ionicons name="ellipsis-horizontal" color={c.muted} size={18} />
                </Pressable>
              </View>
            </View>
          ))}
        </>
      )}

      <Modal visible={connectionType !== null} transparent animationType="slide" onRequestClose={() => setConnectionType(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.connectionSheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sectionTitle}>{connectionType === "followers" ? "Followers" : "Following"}</Text>
              <Pressable onPress={() => setConnectionType(null)} accessibilityLabel="Close connections">
                <Ionicons name="close" size={23} color={c.ink} />
              </Pressable>
            </View>
            {connectionsLoading ? <ActivityIndicator color={c.orange} style={{ margin: 24 }} /> : null}
            {!!connectionsError && <Text style={styles.error}>{connectionsError}</Text>}
            {!connectionsLoading && !connectionsError && connections.length === 0 && (
              <Text style={styles.emptyText}>No {connectionType} yet.</Text>
            )}
            <ScrollView>
              {connections.map((connection) => (
                <Pressable
                  key={connection.id}
                  onPress={() => {
                    setConnectionType(null);
                    onViewProfile(connection);
                  }}
                  style={styles.connectionRow}
                  disabled={!connection.username}
                >
                  <ProfileAvatar person={connection} size={40} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.connectionName}>{connection.name || connection.username}</Text>
                    <Text style={styles.handle}>@{connection.username || "member"}</Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  content: { padding: 19, paddingBottom: 24 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  backButton: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", paddingVertical: 7, paddingRight: 12, marginBottom: 10 },
  backLabel: { color: c.ink, fontSize: 13, fontWeight: "600" },
  profileCard: { alignItems: "center", padding: 21, backgroundColor: c.surface, borderRadius: 22, borderWidth: 1, borderColor: c.line },
  avatarFallback: { alignItems: "center", justifyContent: "center", backgroundColor: "#292533" },
  name: { color: c.ink, fontSize: 21, fontWeight: "800", marginTop: 12 },
  handle: { color: c.muted, fontSize: 11, marginTop: 4 },
  detail: { color: c.muted, fontSize: 11, marginTop: 7 },
  bio: { color: c.ink, fontSize: 13, lineHeight: 19, textAlign: "center", marginTop: 12 },
  link: { color: c.orange, fontSize: 11, marginTop: 8 },
  hobbies: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 11 },
  hobby: { color: c.mint, fontSize: 9, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 99, backgroundColor: "rgba(71,221,176,.1)" },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 7, marginTop: 5 },
  linkChip: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 99, borderWidth: 1, borderColor: c.line },
  counts: { width: "100%", flexDirection: "row", justifyContent: "space-around", borderTopWidth: 1, borderTopColor: c.line, marginTop: 18, paddingTop: 15 },
  countItem: { minWidth: 70, alignItems: "center", paddingHorizontal: 5 },
  countValue: { color: c.ink, fontSize: 16, fontWeight: "800" },
  countLabel: { color: c.muted, fontSize: 10, marginTop: 3 },
  actions: { width: "100%", flexDirection: "row", gap: 8, marginTop: 18 },
  primaryButton: { flex: 1, minHeight: 41, alignItems: "center", justifyContent: "center", backgroundColor: c.orange, borderRadius: 12 },
  buttonLabel: { color: "#fff", fontSize: 12, fontWeight: "700" },
  secondaryButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 41, paddingHorizontal: 13, borderRadius: 12, borderWidth: 1, borderColor: c.line },
  secondaryLabel: { color: c.ink, fontSize: 11, fontWeight: "600" },
  disabled: { opacity: 0.65 },
  sectionTitle: { color: c.ink, fontSize: 16, fontWeight: "800" },
  emptyCard: { alignItems: "center", gap: 8, padding: 20, marginTop: 12, backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.line },
  emptyText: { color: c.muted, fontSize: 12, textAlign: "center" },
  postCard: { padding: 14, marginTop: 9, backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.line },
  postCaption: { color: c.ink, fontSize: 13, lineHeight: 19 },
  postMeta: { color: c.muted, fontSize: 10, marginTop: 9 },
  postActions: { flexDirection: "row", alignItems: "center", gap: 18, marginTop: 12, paddingTop: 10, borderTopColor: c.line, borderTopWidth: 1 },
  postAction: { minHeight: 32, flexDirection: "row", alignItems: "center", gap: 5 },
  postActionText: { color: c.muted, fontSize: 10, fontWeight: "600" },
  error: { color: "#ff9388", fontSize: 11, marginTop: 10 },
  retryButton: { alignSelf: "center", padding: 12, marginTop: 10, borderRadius: 12, backgroundColor: c.orange },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,.6)" },
  connectionSheet: { maxHeight: "75%", paddingHorizontal: 19, paddingTop: 20, paddingBottom: 24, backgroundColor: c.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  connectionRow: { minHeight: 59, flexDirection: "row", alignItems: "center", gap: 10, borderBottomWidth: 1, borderBottomColor: c.line },
  connectionName: { color: c.ink, fontSize: 12, fontWeight: "700" },
});
