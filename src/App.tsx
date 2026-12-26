import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar as ExpoStatusBar } from "expo-status-bar";
import * as SecureStore from "expo-secure-store";
import * as Google from "expo-auth-session/providers/google";
import * as WebBrowser from "expo-web-browser";
import { Ionicons } from "@expo/vector-icons";
import { api, API_URL, Post, resolveMediaUrl, User } from "./api";
import { c } from "./theme";

WebBrowser.maybeCompleteAuthSession();
const tabs = ["For you", "Following", "Popular", "Reels", "Jobs", "Files"] as const;
const nav = [
  { id: "home", label: "Home", icon: "home-outline" as const },
  { id: "explore", label: "Explore", icon: "compass-outline" as const },
  { id: "create", label: "Create", icon: "add" as const },
  { id: "alerts", label: "Alerts", icon: "notifications-outline" as const },
  { id: "profile", label: "Profile", icon: "person-outline" as const },
];
const tabParam: Record<(typeof tabs)[number], string> = { "For you": "home", Following: "following", Popular: "popular", Reels: "reels", Jobs: "jobs", Files: "files" };
type FeedPayload = { items: Post[]; nextCursor: string | null };
type StoryPayload = { items: Post[] };
type SearchUser = { id: string; name: string | null; username: string | null; image: string | null };
type NotificationItem = { id: string; type: string; createdAt: string; readAt: string | null; actor?: SearchUser | null };

function initials(value?: string | null) {
  return value?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "P";
}
function Avatar({ user, size = 42, ring = false }: { user: { name?: string | null; username?: string | null; image?: string | null }; size?: number; ring?: boolean }) {
  const uri = resolveMediaUrl(user.image);
  return <View style={[styles.avatarRing, ring && styles.storyRing, { width: size + (ring ? 5 : 0), height: size + (ring ? 5 : 0), borderRadius: size }]}>
    {uri ? <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} /> : <View style={[styles.avatarFallback, { width: size, height: size, borderRadius: size / 2 }]}><Text style={styles.avatarLetters}>{initials(user.name || user.username)}</Text></View>}
  </View>;
}
function relative(date: string) {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h`;
  return `${Math.floor(mins / 1440)}d`;
}

function Login({ onToken }: { onToken: (token: string, user: User) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  const androidClientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID;
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  const nativeClientId = Platform.OS === "android" ? androidClientId : Platform.OS === "ios" ? iosClientId : webClientId;
  const googleConfigured = Boolean(nativeClientId);
  const safeClientId = nativeClientId || webClientId || "google-oauth-client-not-configured";
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    clientId: safeClientId,
    webClientId: webClientId || safeClientId,
    iosClientId: iosClientId || safeClientId,
    androidClientId: androidClientId || safeClientId,
    scopes: ["openid", "profile", "email"],
  });
  useEffect(() => {
    if (!response) return;
    if (response.type === "error") {
      setError(response.error?.description || response.error?.params?.error || "Google sign-in failed. Check OAuth configuration.");
      return;
    }
    if (response.type !== "success") return;
    const idToken = response.authentication?.idToken || response.params?.id_token;
    if (!idToken) { setError("Google did not return an identity token. Check OAuth setup."); return; }
    setBusy(true);
    fetch(`${API_URL}/api/mobile/auth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken }) })
      .then(async (r) => { const data = await r.json().catch(() => ({})); if (!r.ok) throw new Error(data.error || `Sign in failed (${r.status})`); await SecureStore.setItemAsync("postrr.session", data.token); onToken(data.token, data.user); })
      .catch((e: Error) => setError(e.message || "Could not reach the Postrr server"))
      .finally(() => setBusy(false));
  }, [response, onToken]);
  return <SafeAreaView style={styles.safe}>
    <StatusBar barStyle="light-content" />
    <LinearGradient colors={["#1b1014", c.bg, "#0d1720"]} style={StyleSheet.absoluteFill} />
    <View style={styles.loginWrap}>
      <View style={styles.brandMark}><LinearGradient colors={["#ff9a59", c.orange, "#e83c50"]} style={styles.markGradient}><Ionicons name="sparkles" size={29} color="white" /></LinearGradient></View>
      <Text style={styles.brand}>Postrr<Text style={{ color: c.orange }}>.</Text></Text>
      <Text style={styles.loginTitle}>Your people.{"\n"}Your point of view.</Text>
      <Text style={styles.loginCopy}>A little more signal in your social.</Text>
      <View style={styles.loginSpacer} />
      {!!(error || !googleConfigured) && <Text style={styles.errorText}>{error || `Google ${Platform.OS} client ID is missing. Set EXPO_PUBLIC_GOOGLE_${Platform.OS.toUpperCase()}_CLIENT_ID in mobile/.env.`}</Text>}
      <Pressable disabled={!request || busy || !googleConfigured} onPress={() => { setError(""); setBusy(true); void promptAsync().finally(() => setBusy(false)); }} style={({ pressed }) => [styles.googleButton, (pressed || !googleConfigured) && { opacity: 0.72 }]}>
        {busy ? <ActivityIndicator color="#101116" /> : <><Ionicons name="logo-google" size={19} color="#14151b" /><Text style={styles.googleText}>{googleConfigured ? "Continue with Google" : "Google sign-in setup needed"}</Text></>}
      </Pressable>
      <Text style={styles.legal}>By continuing, you agree to the Postrr community guidelines.</Text>
      <Text style={styles.apiHint}>{API_URL}</Text>
    </View>
  </SafeAreaView>;
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState("home");
  const [selectedTab, setSelectedTab] = useState<(typeof tabs)[number]>("For you");
  const [posts, setPosts] = useState<Post[]>([]);
  const [stories, setStories] = useState<Post[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [caption, setCaption] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [toast, setToast] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchUsers, setSearchUsers] = useState<SearchUser[]>([]);
  const [searchPosts, setSearchPosts] = useState<Post[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [savedPosts, setSavedPosts] = useState<Post[]>([]);
  const tab = tabParam[selectedTab];

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    SecureStore.getItemAsync("postrr.session").then(async (saved) => {
      if (!saved) return;
      try { const me = await api<User>("/api/me", saved); setToken(saved); setUser(me); }
      catch { await SecureStore.deleteItemAsync("postrr.session"); }
    }).finally(() => setReady(true));
  }, []);

  const load = useCallback(async (refresh = false) => {
    if (!token) return;
    if (refresh) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const [feed, storyData] = await Promise.all([
        api<FeedPayload>(`/api/posts?tab=${tab}`, token),
        api<StoryPayload>("/api/posts?tab=stories", token),
      ]);
      setPosts(feed.items || []); setStories(storyData.items || []);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load your feed"); }
    finally { setLoading(false); setRefreshing(false); }
  }, [tab, token]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!token || screen !== "alerts") return;
    api<{ items: NotificationItem[]; unread?: number }>("/api/notifications", token).then((data) => {
      setNotifications(data.items || []);
      setUnreadCount(0);
    }).catch((e) => setToast(e instanceof Error ? e.message : "Could not load alerts"));
    api("/api/notifications", token, { method: "POST" }).catch(() => {});
  }, [screen, token]);
  useEffect(() => {
    if (!token) return;
    api<{ unread?: number }>("/api/notifications", token).then((data) => setUnreadCount(data.unread || 0)).catch(() => {});
  }, [token]);
  useEffect(() => {
    if (!token || screen !== "saved") return;
    api<{ items: Post[] }>("/api/bookmarks", token).then((data) => setSavedPosts(data.items || [])).catch((e) => setToast(e instanceof Error ? e.message : "Could not load saved posts"));
  }, [screen, token]);
  useEffect(() => {
    if (!token || screen !== "explore") return;
    const timer = setTimeout(() => {
      if (!searchQuery.trim()) { setSearchUsers([]); setSearchPosts([]); return; }
      api<{ users: SearchUser[]; posts: Post[] }>(`/api/search?q=${encodeURIComponent(searchQuery.trim())}`, token).then((data) => { setSearchUsers(data.users || []); setSearchPosts(data.posts || []); }).catch((e) => setToast(e instanceof Error ? e.message : "Search failed"));
    }, 280);
    return () => clearTimeout(timer);
  }, [screen, searchQuery, token]);

  const signInComplete = useCallback((nextToken: string, nextUser: User) => { setToken(nextToken); setUser(nextUser); }, []);
  const act = async (post: Post, action: "like" | "bookmark") => {
    if (!token) return;
    try {
      const result = await api<{ liked?: boolean; bookmarked?: boolean }>(`/api/posts/${post.id}/${action}`, token, { method: "POST" });
      const patch = (item: Post) => item.id === post.id ? {
        ...item,
        ...(action === "like" ? { liked: !!result.liked, likeCount: Math.max(0, item.likeCount + (result.liked ? 1 : -1)) } : { bookmarked: !!result.bookmarked }),
      } : item;
      setPosts((items) => items.map(patch));
      setSearchPosts((items) => items.map(patch));
      setSavedPosts((items) => action === "bookmark" && !result.bookmarked ? items.filter((item) => item.id !== post.id) : items.map(patch));
    } catch (e) { setToast(e instanceof Error ? e.message : "Action failed"); }
  };
  const publish = async () => {
    if (!token || !caption.trim()) return;
    setPublishing(true);
    try { const created = await api<Post>("/api/posts", token, { method: "POST", body: JSON.stringify({ caption: caption.trim() }) }); setPosts((items) => [created, ...items]); setCaption(""); setSelectedTab("For you"); setScreen("home"); setToast("Your post is live ✨"); }
    catch (e) { setToast(e instanceof Error ? e.message : "Could not publish"); }
    finally { setPublishing(false); }
  };
  const logout = async () => { await SecureStore.deleteItemAsync("postrr.session"); setToken(null); setUser(null); setPosts([]); };

  const header = useMemo(() => <View style={styles.topbar}>
    <View style={styles.brandInline}><View style={styles.tinyMark}><Ionicons name="sparkles" color="white" size={11} /></View><Text style={styles.topBrand}>Postrr</Text><View style={styles.liveDot} /></View>
    <View style={styles.topActions}>
      <Pressable onPress={() => setScreen("explore")} style={styles.iconButton}><Ionicons name="search-outline" size={19} color={c.ink} /></Pressable>
      <Pressable onPress={() => setScreen("alerts")} style={styles.iconButton}><Ionicons name="notifications-outline" size={19} color={c.ink} />{unreadCount > 0 && <View style={styles.notificationDot} />}</Pressable>
      <Pressable onPress={() => setScreen("profile")}><Avatar user={{ name: user?.name, username: user?.username, image: user?.image }} size={31} /></Pressable>
    </View>
  </View>, [user, unreadCount]);

  if (!ready) return <SafeAreaProvider><SafeAreaView style={[styles.safe, styles.center]}><ActivityIndicator color={c.orange} size="large" /></SafeAreaView></SafeAreaProvider>;
  if (!token || !user) return <SafeAreaProvider><Login onToken={signInComplete} /></SafeAreaProvider>;

  return <SafeAreaProvider><SafeAreaView style={styles.safe} edges={["top", "left", "right"]}><ExpoStatusBar style="light" />
    <LinearGradient colors={["rgba(255,100,46,.085)", "transparent", "rgba(71,221,176,.035)"]} locations={[0, .36, 1]} style={StyleSheet.absoluteFill} />
    {header}
    {screen === "home" ? <FlatList
      data={posts}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => <PostCard post={item} onAction={act} />}
      ListHeaderComponent={<>
        <View style={styles.hero}><View><Text style={styles.eyebrow}>YOUR DAILY CURRENT</Text><Text style={styles.heroTitle}>Today on<Text style={{ color: c.orange }}> Postrr</Text></Text></View><Pressable onPress={() => setScreen("create")} style={styles.createPill}><Ionicons name="add" size={18} color="white" /><Text style={styles.createPillText}>Write</Text></Pressable></View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storyRail}>
          <Pressable onPress={() => setScreen("create")} style={styles.storyItem}><View style={styles.yourStory}><Ionicons name="add" color={c.orange} size={23} /></View><Text style={styles.storyName}>Your story</Text></Pressable>
          {stories.map((story) => <Pressable key={story.id} style={styles.storyItem} onPress={() => setToast(`Story by @${story.author.username}`)}><Avatar user={{ name: story.author.name, image: story.author.image }} size={55} ring /><Text numberOfLines={1} style={styles.storyName}>@{story.author.username}</Text></Pressable>)}
          {stories.length === 0 && <View style={styles.storyHint}><Ionicons name="sparkles-outline" size={15} color={c.muted} /><Text style={styles.storyHintText}>Your circle’s stories show up here</Text></View>}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRail}>{tabs.map((item) => <Pressable key={item} onPress={() => setSelectedTab(item)} style={[styles.filterChip, selectedTab === item && styles.filterChipActive]}><Text style={[styles.filterText, selectedTab === item && styles.filterTextActive]}>{item}</Text></Pressable>)}</ScrollView>
        <View style={styles.feedLabel}><View style={styles.feedLabelLine} /><Text style={styles.feedLabelText}>{selectedTab.toUpperCase()}</Text><View style={styles.feedLabelLine} /><Pressable onPress={() => void load(true)}><Ionicons name="options-outline" color={c.muted} size={16} /></Pressable></View>
        {!!error && <Pressable style={styles.errorCard} onPress={() => void load()}><Ionicons name="cloud-offline-outline" color="#ff796c" size={19} /><Text style={styles.errorCardText}>{error} · Tap to retry</Text></Pressable>}
        {loading && posts.length === 0 && <View style={styles.loading}><ActivityIndicator color={c.orange} /><Text style={styles.muted}>Finding your people…</Text></View>}
      </>}
      ListEmptyComponent={!loading && !error ? <View style={styles.emptyCard}><View style={styles.emptyIcon}><Ionicons name="planet-outline" color={c.orange} size={25} /></View><Text style={styles.emptyTitle}>A fresh page</Text><Text style={styles.emptyCopy}>No posts in this feed yet. Put the first little spark out there.</Text><Pressable onPress={() => setScreen("create")} style={styles.emptyButton}><Text style={styles.emptyButtonText}>Create a post</Text></Pressable></View> : null}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={c.orange} colors={[c.orange]} />}
      contentContainerStyle={styles.feedContent}
      showsVerticalScrollIndicator={false}
    /> : screen === "create" ? <KeyboardAvoidingView style={styles.screenContent} behavior={Platform.OS === "ios" ? "padding" : undefined}><Text style={styles.eyebrow}>MAKE SOMETHING</Text><Text style={styles.screenTitle}>A thought worth sharing.</Text><View style={styles.composer}><View style={styles.composerHead}><Avatar user={{ name: user.name, image: user.image }} size={39} /><View><Text style={styles.composerName}>{user.name || user.username}</Text><Text style={styles.composerSub}>Sharing with your community</Text></View></View><TextInput value={caption} onChangeText={setCaption} multiline placeholder="What’s on your mind?" placeholderTextColor="#777f90" style={styles.composeInput} maxLength={4000} textAlignVertical="top" /><View style={styles.composerFoot}><Text style={styles.charCount}>{caption.length} / 4000</Text><Pressable onPress={() => void publish()} disabled={!caption.trim() || publishing} style={[styles.publishButton, (!caption.trim() || publishing) && { opacity: .5 }]}>{publishing ? <ActivityIndicator color="white" size="small" /> : <><Text style={styles.publishText}>Publish</Text><Ionicons name="arrow-up" size={16} color="white" /></>}</Pressable></View></View><View style={styles.composerTip}><Ionicons name="sparkles" color={c.mint} size={17} /><Text style={styles.composerTipText}>Good conversations start with a real thought.</Text></View></KeyboardAvoidingView> : screen === "profile" ? <View style={styles.screenContent}><Text style={styles.eyebrow}>YOUR CORNER</Text><View style={styles.profileCard}><Avatar user={{ name: user.name, image: user.image }} size={76} ring /><Text style={styles.profileName}>{user.name || "Postrr member"}</Text><Text style={styles.profileHandle}>@{user.username || "member"}</Text><View style={styles.profileDivider} /><Text style={styles.profileCopy}>Your posts, people, and profile live here.</Text><Pressable onPress={() => setToast("Profile editing is coming next")} style={styles.outlineButton}><Ionicons name="create-outline" color={c.ink} size={17} /><Text style={styles.outlineButtonText}>Edit profile</Text></Pressable></View><Pressable onPress={() => setScreen("saved")} style={styles.savedLink}><Ionicons name="bookmark-outline" color={c.mint} size={18} /><Text style={styles.savedLinkText}>Saved posts</Text><Ionicons name="chevron-forward" color={c.muted} size={16} /></Pressable><Pressable onPress={() => void logout()} style={styles.logout}><Ionicons name="log-out-outline" color="#ff847a" size={19} /><Text style={styles.logoutText}>Sign out</Text></Pressable></View> : screen === "explore" ? <ExploreScreen query={searchQuery} onQuery={setSearchQuery} users={searchUsers} posts={searchPosts} onAction={act} /> : screen === "alerts" ? <AlertsScreen items={notifications} /> : screen === "saved" ? <SavedScreen posts={savedPosts} onAction={act} /> : null}
    <View style={styles.bottomBar}>{nav.map((item) => <Pressable key={item.id} onPress={() => item.id === "create" ? (setCaption(""), setScreen("create")) : setScreen(item.id)} style={styles.navItem}><View style={[styles.navIconWrap, screen === item.id && styles.navIconActive, item.id === "create" && styles.navCreate]}><Ionicons name={item.icon} size={item.id === "create" ? 25 : 20} color={item.id === "create" ? "#fff" : screen === item.id ? c.orange : c.muted} /></View><Text style={[styles.navLabel, screen === item.id && styles.navLabelActive]}>{item.label}</Text></Pressable>)}</View>
    {!!toast && <Pressable onPress={() => setToast("")} style={styles.toast}><Ionicons name="checkmark-circle" color={c.mint} size={17} /><Text style={styles.toastText}>{toast}</Text></Pressable>}
  </SafeAreaView></SafeAreaProvider>;
}

function PostCard({ post, onAction }: { post: Post; onAction: (post: Post, action: "like" | "bookmark") => void }) {
  const badge = post.kind && post.kind !== "POST" ? post.kind.toLowerCase() : null;
  const mediaUri = resolveMediaUrl(post.mediaUrl);
  return <View style={styles.postCard}>
    <View style={styles.postHeader}><Avatar user={{ name: post.author.name, username: post.author.username, image: post.author.image }} size={42} /><View style={styles.postIdentity}><View style={styles.nameRow}><Text numberOfLines={1} style={styles.authorName}>{post.author.name || post.author.username || "Postrr member"}</Text>{badge && <View style={styles.kindBadge}><Text style={styles.kindText}>{badge}</Text></View>}</View><Text style={styles.handle}>@{post.author.username || "member"} <Text style={styles.dotSep}>·</Text> {relative(post.createdAt)}</Text></View><Pressable style={styles.moreButton}><Ionicons name="ellipsis-horizontal" color={c.muted} size={20} /></Pressable></View>
    {!!post.caption && <Text style={styles.postCaption}>{post.caption}</Text>}
    {mediaUri && post.mediaType === "IMAGE" && <Image source={{ uri: mediaUri }} resizeMode="cover" style={styles.postImage} />}
    {mediaUri && post.mediaType === "VIDEO" && <View style={[styles.postImage, styles.mediaPlaceholder]}><Ionicons name="play-circle" size={42} color="white" /><Text style={styles.mediaLabel}>VIDEO</Text></View>}
    {!!post.details?.tags?.length && <View style={styles.tags}>{post.details.tags.slice(0, 3).map((tag) => <Text key={tag} style={styles.tag}>#{tag.replace(/^#/, "")}</Text>)}</View>}
    <View style={styles.postActions}><Pressable onPress={() => onAction(post, "like")} style={styles.action}><Ionicons name={post.liked ? "heart" : "heart-outline"} size={20} color={post.liked ? c.orange : c.muted} /><Text style={[styles.actionCount, post.liked && { color: c.orange }]}>{post.likeCount}</Text></Pressable><Pressable style={styles.action}><Ionicons name="chatbubble-ellipses-outline" size={19} color={c.muted} /><Text style={styles.actionCount}>{post.commentCount}</Text></Pressable><Pressable style={styles.action}><Ionicons name="paper-plane-outline" size={19} color={c.muted} /></Pressable><View style={{ flex: 1 }} /><Pressable onPress={() => onAction(post, "bookmark")} style={styles.action}><Ionicons name={post.bookmarked ? "bookmark" : "bookmark-outline"} size={19} color={post.bookmarked ? c.mint : c.muted} /></Pressable></View>
  </View>;
}

function ExploreScreen({ query, onQuery, users, posts, onAction }: { query: string; onQuery: (value: string) => void; users: SearchUser[]; posts: Post[]; onAction: (post: Post, action: "like" | "bookmark") => void }) {
  return <ScrollView style={styles.secondaryScreen} contentContainerStyle={styles.secondaryContent} keyboardShouldPersistTaps="handled">
    <Text style={styles.eyebrow}>FIND YOUR PEOPLE</Text><Text style={styles.screenTitle}>Explore Postrr</Text>
    <View style={styles.searchBox}><Ionicons name="search-outline" size={18} color={c.muted} /><TextInput value={query} onChangeText={onQuery} placeholder="People, ideas, topics…" placeholderTextColor="#737b8a" style={styles.searchInput} returnKeyType="search" /></View>
    {query.trim().length < 1 ? <View style={styles.emptyCard}><View style={styles.emptyIcon}><Ionicons name="compass-outline" color={c.orange} size={25} /></View><Text style={styles.emptyTitle}>Curiosity looks good on you</Text><Text style={styles.emptyCopy}>Search names, posts, and topics to find your next follow.</Text></View> : <>
      {users.length > 0 && <><Text style={styles.sectionEyebrow}>PEOPLE</Text>{users.map((person) => <View key={person.id} style={styles.personRow}><Avatar user={{ name: person.name, image: person.image }} size={41} /><View style={{ flex: 1 }}><Text style={styles.authorName}>{person.name || person.username}</Text><Text style={styles.handle}>@{person.username}</Text></View><Ionicons name="open-outline" size={17} color={c.muted} /></View>)}</>}
      {posts.map((post) => <PostCard key={post.id} post={post} onAction={onAction} />)}
      {users.length === 0 && posts.length === 0 && <View style={styles.emptyCard}><Text style={styles.emptyTitle}>Nothing here yet</Text><Text style={styles.emptyCopy}>Try another name or phrase.</Text></View>}
    </>}
  </ScrollView>;
}
function AlertsScreen({ items }: { items: NotificationItem[] }) {
  return <ScrollView style={styles.secondaryScreen} contentContainerStyle={styles.secondaryContent}>
    <Text style={styles.eyebrow}>STAY IN THE LOOP</Text><Text style={styles.screenTitle}>Your notifications</Text>
    {items.length === 0 ? <View style={styles.emptyCard}><View style={styles.emptyIcon}><Ionicons name="notifications-outline" color={c.orange} size={25} /></View><Text style={styles.emptyTitle}>All caught up</Text><Text style={styles.emptyCopy}>New likes, replies, and follows will appear here.</Text></View> : items.map((item) => <View key={item.id} style={styles.alertRow}><Avatar user={{ name: item.actor?.name, image: item.actor?.image }} size={40} /><View style={{ flex: 1 }}><Text style={styles.alertTitle}><Text style={{ fontWeight: "800" }}>{item.actor?.name || `@${item.actor?.username || "Someone"}`}</Text>{` ${item.type.toLowerCase().replaceAll("_", " ")} `}<Text style={{ color: c.orange }}>your Postrr</Text></Text><Text style={styles.handle}>{relative(item.createdAt)} ago</Text></View>{!item.readAt && <View style={styles.alertUnread} />}</View>)}
  </ScrollView>;
}
function SavedScreen({ posts, onAction }: { posts: Post[]; onAction: (post: Post, action: "like" | "bookmark") => void }) {
  return <FlatList data={posts} keyExtractor={(item) => item.id} renderItem={({ item }) => <PostCard post={item} onAction={onAction} />} contentContainerStyle={styles.secondaryContent} ListHeaderComponent={<><Text style={styles.eyebrow}>KEEP THE GOOD ONES</Text><Text style={styles.screenTitle}>Saved posts</Text></>} ListEmptyComponent={<View style={styles.emptyCard}><View style={styles.emptyIcon}><Ionicons name="bookmark-outline" color={c.orange} size={25} /></View><Text style={styles.emptyTitle}>Your reading list starts here</Text><Text style={styles.emptyCopy}>Save posts from your feed and come back when you have a minute.</Text></View>} showsVerticalScrollIndicator={false} />;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg }, center: { alignItems: "center", justifyContent: "center" },
  topbar: { height: 58, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: c.line },
  brandInline: { flexDirection: "row", alignItems: "center", gap: 8 }, tinyMark: { width: 22, height: 22, borderRadius: 8, backgroundColor: c.orange, alignItems: "center", justifyContent: "center" }, topBrand: { color: c.ink, fontSize: 21, fontWeight: "800", letterSpacing: -1 }, liveDot: { marginLeft: 2, width: 6, height: 6, borderRadius: 3, backgroundColor: c.mint }, topActions: { flexDirection: "row", alignItems: "center", gap: 13 }, iconButton: { height: 34, width: 34, borderRadius: 12, borderWidth: 1, borderColor: c.line, backgroundColor: "rgba(255,255,255,.035)", alignItems: "center", justifyContent: "center" }, notificationDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.orange, position: "absolute", top: 6, right: 6 },
  feedContent: { paddingHorizontal: 16, paddingBottom: 18 }, hero: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingTop: 22, paddingBottom: 18 }, eyebrow: { color: c.mint, fontSize: 9, letterSpacing: 2.2, fontWeight: "800", marginBottom: 7 }, heroTitle: { color: c.ink, fontSize: 28, fontWeight: "800", letterSpacing: -.9 }, createPill: { flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: c.orange, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 1 }, createPillText: { color: "white", fontSize: 12, fontWeight: "700" }, storyRail: { alignItems: "flex-start", gap: 13, paddingBottom: 18 }, storyItem: { alignItems: "center", width: 64, gap: 6 }, storyRing: { padding: 2.5, borderWidth: 2, borderColor: c.orange }, avatarRing: { alignItems: "center", justifyContent: "center", backgroundColor: c.surface2 }, avatarFallback: { alignItems: "center", justifyContent: "center", backgroundColor: "#292533" }, avatarLetters: { color: "#f8d6c9", fontSize: 14, fontWeight: "700" }, storyName: { color: c.muted, fontSize: 9, maxWidth: 64 }, yourStory: { width: 60, height: 60, borderRadius: 30, backgroundColor: c.surface2, borderWidth: 1, borderStyle: "dashed", borderColor: c.orange, alignItems: "center", justifyContent: "center" }, storyHint: { height: 60, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 13, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: "rgba(255,255,255,.025)" }, storyHintText: { color: c.muted, fontSize: 11 },
  filterRail: { gap: 7, paddingBottom: 15 }, filterChip: { borderRadius: 99, borderWidth: 1, borderColor: c.line, backgroundColor: "rgba(255,255,255,.025)", paddingVertical: 8, paddingHorizontal: 14 }, filterChipActive: { borderColor: "rgba(255,100,46,.46)", backgroundColor: "rgba(255,100,46,.14)" }, filterText: { color: c.muted, fontSize: 11, fontWeight: "600" }, filterTextActive: { color: c.ink }, feedLabel: { flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 11 }, feedLabelLine: { height: 1, flex: 1, backgroundColor: c.line }, feedLabelText: { color: "#7f8796", fontSize: 9, letterSpacing: 1.6, fontWeight: "700" },
  postCard: { backgroundColor: "rgba(20,21,30,.94)", borderRadius: 21, borderWidth: 1, borderColor: c.line, marginBottom: 12, overflow: "hidden", padding: 15 }, postHeader: { flexDirection: "row", alignItems: "center", gap: 10 }, postIdentity: { flex: 1, minWidth: 0 }, nameRow: { flexDirection: "row", alignItems: "center", gap: 7 }, authorName: { color: c.ink, fontWeight: "700", fontSize: 13, maxWidth: 170 }, handle: { color: c.muted, fontSize: 10, marginTop: 3 }, dotSep: { color: "#596171" }, kindBadge: { backgroundColor: "rgba(155,119,245,.13)", paddingHorizontal: 7, paddingVertical: 3, borderRadius: 99 }, kindText: { color: "#c3aaff", fontSize: 8, textTransform: "capitalize", fontWeight: "700" }, moreButton: { padding: 4 }, postCaption: { color: "#e8e7e5", fontSize: 13, lineHeight: 20, marginTop: 13, marginBottom: 4 }, postImage: { width: "100%", height: 230, borderRadius: 15, marginTop: 11, backgroundColor: c.surface2 }, mediaPlaceholder: { alignItems: "center", justifyContent: "center", backgroundColor: "#252032" }, mediaLabel: { color: "rgba(255,255,255,.65)", fontSize: 9, letterSpacing: 2, marginTop: 7 }, tags: { flexDirection: "row", gap: 8, marginTop: 8 }, tag: { color: c.mint, fontSize: 11 }, postActions: { flexDirection: "row", alignItems: "center", gap: 19, marginTop: 12, paddingTop: 11, borderTopColor: "rgba(255,255,255,.055)", borderTopWidth: 1 }, action: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 25 }, actionCount: { color: c.muted, fontSize: 10, fontWeight: "600" },
  loading: { alignItems: "center", gap: 11, paddingVertical: 42 }, muted: { color: c.muted, fontSize: 12 }, emptyCard: { marginTop: 15, backgroundColor: c.surface, borderRadius: 22, borderWidth: 1, borderColor: c.line, padding: 25, alignItems: "center" }, emptyIcon: { width: 52, height: 52, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,100,46,.12)", marginBottom: 13 }, emptyTitle: { color: c.ink, fontSize: 17, fontWeight: "700" }, emptyCopy: { color: c.muted, fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 7, maxWidth: 250 }, emptyButton: { backgroundColor: c.orange, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10, marginTop: 16 }, emptyButtonText: { color: "white", fontWeight: "700", fontSize: 11 }, errorCard: { flexDirection: "row", alignItems: "center", gap: 9, padding: 13, backgroundColor: "rgba(255,100,46,.08)", borderColor: "rgba(255,100,46,.2)", borderWidth: 1, borderRadius: 14, marginBottom: 12 }, errorCardText: { color: "#ffc1b7", fontSize: 11, flex: 1 },
  bottomBar: { height: 67, borderTopWidth: 1, borderColor: c.line, backgroundColor: "rgba(14,15,22,.98)", flexDirection: "row", justifyContent: "space-around", alignItems: "center", paddingBottom: Platform.OS === "ios" ? 3 : 2 }, navItem: { width: 62, alignItems: "center", gap: 2 }, navIconWrap: { width: 37, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 11 }, navIconActive: { backgroundColor: "rgba(255,100,46,.12)" }, navCreate: { width: 39, height: 36, borderRadius: 13, backgroundColor: c.orange, marginTop: -14, shadowColor: c.orange, shadowOpacity: .28, shadowRadius: 11, elevation: 6 }, navLabel: { color: "#747c8d", fontSize: 9, fontWeight: "600" }, navLabelActive: { color: c.orange },
  screenContent: { flex: 1, padding: 21, paddingTop: 27 }, screenTitle: { color: c.ink, fontSize: 27, lineHeight: 34, fontWeight: "800", letterSpacing: -.6, marginBottom: 18 }, composer: { padding: 16, backgroundColor: c.surface, borderRadius: 21, borderColor: c.line, borderWidth: 1 }, composerHead: { flexDirection: "row", alignItems: "center", gap: 10 }, composerName: { color: c.ink, fontSize: 12, fontWeight: "700" }, composerSub: { color: c.muted, fontSize: 10, marginTop: 3 }, composeInput: { minHeight: 180, color: c.ink, fontSize: 16, lineHeight: 24, marginTop: 20 }, composerFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 11, borderTopWidth: 1, borderTopColor: c.line }, charCount: { color: c.muted, fontSize: 10 }, publishButton: { backgroundColor: c.orange, borderRadius: 12, paddingHorizontal: 15, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 6 }, publishText: { color: "white", fontSize: 11, fontWeight: "700" }, composerTip: { flexDirection: "row", alignItems: "center", gap: 9, marginTop: 15, padding: 14, borderRadius: 14, backgroundColor: "rgba(71,221,176,.055)" }, composerTipText: { color: c.muted, fontSize: 11 }, profileCard: { marginTop: 8, alignItems: "center", padding: 24, backgroundColor: c.surface, borderRadius: 22, borderWidth: 1, borderColor: c.line }, profileName: { color: c.ink, fontWeight: "800", fontSize: 20, marginTop: 13 }, profileHandle: { color: c.muted, fontSize: 12, marginTop: 3 }, profileDivider: { width: "100%", height: 1, backgroundColor: c.line, marginVertical: 17 }, profileCopy: { color: c.muted, fontSize: 12 }, outlineButton: { flexDirection: "row", gap: 7, alignItems: "center", paddingHorizontal: 15, paddingVertical: 10, borderWidth: 1, borderColor: c.line, borderRadius: 12, marginTop: 18 }, outlineButtonText: { color: c.ink, fontWeight: "600", fontSize: 11 }, logout: { flexDirection: "row", gap: 8, alignItems: "center", alignSelf: "center", padding: 15, marginTop: 10 }, logoutText: { color: "#ff847a", fontWeight: "600", fontSize: 12 },
  savedLink: { width: "100%", flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12, paddingHorizontal: 13, marginTop: 13, borderWidth: 1, borderColor: c.line, borderRadius: 13 }, savedLinkText: { color: c.ink, fontWeight: "600", fontSize: 11, flex: 1 }, secondaryScreen: { flex: 1 }, secondaryContent: { padding: 19, paddingTop: 25, paddingBottom: 20 }, searchBox: { minHeight: 48, borderRadius: 15, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 15 }, searchInput: { color: c.ink, fontSize: 13, flex: 1, paddingVertical: 10 }, sectionEyebrow: { color: c.muted, fontSize: 9, letterSpacing: 1.7, fontWeight: "800", marginTop: 9, marginBottom: 9 }, personRow: { minHeight: 62, backgroundColor: c.surface, borderRadius: 15, borderWidth: 1, borderColor: c.line, padding: 10, flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 }, alertRow: { minHeight: 70, backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.line, padding: 12, flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 }, alertTitle: { color: c.ink, fontSize: 11, lineHeight: 17 }, alertUnread: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.orange },
  toast: { position: "absolute", bottom: 77, left: 17, right: 17, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#20232b", borderColor: c.line, borderWidth: 1, borderRadius: 14, padding: 13 }, toastText: { color: c.ink, fontSize: 12, flex: 1 },
  loginWrap: { flex: 1, paddingHorizontal: 28, paddingTop: 68, paddingBottom: 24 }, brandMark: { width: 60, height: 60, borderRadius: 21, overflow: "hidden", shadowColor: c.orange, shadowOpacity: .3, shadowRadius: 17, elevation: 8 }, markGradient: { flex: 1, alignItems: "center", justifyContent: "center" }, brand: { color: c.ink, fontSize: 31, fontWeight: "900", letterSpacing: -1.5, marginTop: 14 }, loginTitle: { color: c.ink, fontSize: 39, lineHeight: 45, fontWeight: "800", letterSpacing: -1.4, marginTop: 58 }, loginCopy: { color: c.muted, fontSize: 14, marginTop: 13 }, loginSpacer: { flex: 1 }, googleButton: { height: 53, borderRadius: 15, backgroundColor: "#f5f3ee", alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 10 }, googleText: { color: "#14151b", fontSize: 13, fontWeight: "700" }, legal: { color: "#707888", fontSize: 10, textAlign: "center", lineHeight: 16, marginTop: 14 }, apiHint: { color: "#424957", fontSize: 9, textAlign: "center", marginTop: 15 }, errorText: { color: "#ff9388", fontSize: 11, textAlign: "center", marginBottom: 12 },
});
