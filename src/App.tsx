import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  Alert,
  ActivityIndicator,
  Easing,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PermissionsAndroid,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { ViewToken } from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar as ExpoStatusBar } from "expo-status-bar";
import * as SecureStore from "expo-secure-store";
import * as Google from "expo-auth-session/providers/google";
import * as WebBrowser from "expo-web-browser";
import * as Device from "expo-device";
import {
  getInitialNotification,
  getMessaging,
  getToken,
  onMessage,
  onNotificationOpenedApp,
  onTokenRefresh,
} from "@react-native-firebase/messaging";
import notifee, { AndroidImportance, EventType } from "@notifee/react-native";
import { Ionicons } from "@expo/vector-icons";
import { api, API_URL, formatBytes, Post, PostDetails, PostKind, resolveMediaUrl, SearchUser, User } from "./api";
import { c } from "./theme";
import { VideoPlayer } from "./components/VideoPlayer";
import { CommentsModal } from "./components/CommentsModal";
import { ChatScreen } from "./components/ChatScreen";
import { CreateScreen } from "./components/CreateScreen";
import { UserProfileScreen } from "./components/UserProfileScreen";
import { ProfileEditorScreen } from "./components/ProfileEditorScreen";
import { MediaImage } from "./components/MediaImage";

WebBrowser.maybeCompleteAuthSession();
const APP_ICON = require("../assets/icon.png");

const tabs = ["For you", "Following", "Popular", "Reels", "Jobs", "Files"] as const;
const nav = [
  { id: "home", label: "Home", icon: "home-outline" as const },
  { id: "explore", label: "Explore", icon: "compass-outline" as const },
  { id: "create", label: "Create", icon: "add" as const },
  { id: "chat", label: "Chat", icon: "chatbubbles-outline" as const },
  { id: "profile", label: "Profile", icon: "person-outline" as const },
];
const tabParam: Record<(typeof tabs)[number], string> = {
  "For you": "home",
  Following: "following",
  Popular: "popular",
  Reels: "reels",
  Jobs: "jobs",
  Files: "files",
};

type FeedPayload = { items: Post[]; nextCursor: string | null };
type StoryPayload = { items: Post[] };
type StoryGroup = { id: string; author: Post["author"]; stories: Post[] };
type NotificationItem = { id: string; type: string; entityId?: string | null; createdAt: string; readAt: string | null; actor?: SearchUser | null };

function initials(value?: string | null) {
  return value?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "P";
}

function renderMentions(text: string, onViewProfile: (person: SearchUser) => void): ReactNode[] {
  const parts: ReactNode[] = [];
  const mention = /@([a-zA-Z0-9_]{3,24})/g;
  let cursor = 0;
  for (const match of text.matchAll(mention)) {
    const index = match.index ?? cursor;
    const username = match[1];
    if (!username) continue;
    if (index > cursor) parts.push(text.slice(cursor, index));
    parts.push(
      <Text
        key={`mention-${index}`}
        style={{ color: c.mint }}
        onPress={() => onViewProfile({ id: username, name: null, username, image: null })}
      >
        {match[0]}
      </Text>,
    );
    cursor = index + match[0].length;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

function Avatar({ user, size = 42, ring = false }: { user: { name?: string | null; username?: string | null; image?: string | null }; size?: number; ring?: boolean }) {
  const uri = resolveMediaUrl(user.image);
  return (
    <View style={[styles.avatarRing, ring && styles.storyRing, { width: size + (ring ? 5 : 0), height: size + (ring ? 5 : 0), borderRadius: size }]}>
      {uri ? (
        <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} />
      ) : (
        <View style={[styles.avatarFallback, { width: size, height: size, borderRadius: size / 2 }]}>
          <Text style={styles.avatarLetters}>{initials(user.name || user.username)}</Text>
        </View>
      )}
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

function useVisibleVideoId() {
  const [visibleVideoId, setVisibleVideoId] = useState<string | null>(null);
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 35, minimumViewTime: 120 }).current;
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const visibleVideo = viewableItems.find(({ item, isViewable }) =>
      isViewable && item && typeof item === "object" && "mediaType" in item && item.mediaType === "VIDEO",
    );
    const id = visibleVideo?.item && typeof visibleVideo.item === "object" && "id" in visibleVideo.item
      ? String(visibleVideo.item.id)
      : null;
    setVisibleVideoId(id);
  }).current;
  return { visibleVideoId, viewabilityConfig, onViewableItemsChanged };
}

function StartupScreen() {
  const scale = useRef(new Animated.Value(0.88)).current;
  const opacity = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    const animation = Animated.loop(Animated.sequence([
      Animated.parallel([
        Animated.timing(scale, { toValue: 1, duration: 700, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 700, easing: Easing.out(Easing.ease), useNativeDriver: true }),
      ]),
      Animated.parallel([
        Animated.timing(scale, { toValue: 0.88, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.62, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    ]));
    animation.start();
    return () => animation.stop();
  }, [opacity, scale]);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.safe, styles.center]}>
        <StatusBar barStyle="light-content" />
        <LinearGradient colors={["#1b1014", c.bg, "#0d1720"]} style={StyleSheet.absoluteFill} />
        <Animated.View style={[styles.startupBrand, { opacity, transform: [{ scale }] }]}>
          <Image source={APP_ICON} style={styles.startupLogo} />
          <Text style={styles.startupName}>Postrr<Text style={{ color: c.orange }}>.</Text></Text>
          <Text style={styles.startupTagline}>Your people. Your point of view.</Text>
        </Animated.View>
        <ActivityIndicator color={c.orange} style={styles.startupSpinner} />
      </SafeAreaView>
    </SafeAreaProvider>
  );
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
  const reverseClientScheme = (Platform.OS === "android" ? androidClientId : Platform.OS === "ios" ? iosClientId : undefined)?.replace(/\.apps\.googleusercontent\.com$/i, "");
  const redirectUri = reverseClientScheme ? `com.googleusercontent.apps.${reverseClientScheme}:/oauthredirect` : undefined;
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    clientId: safeClientId,
    webClientId: webClientId || safeClientId,
    iosClientId: iosClientId || safeClientId,
    androidClientId: androidClientId || safeClientId,
    ...(redirectUri ? { redirectUri } : {}),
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
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || `Sign in failed (${r.status})`);
        await SecureStore.setItemAsync("postrr.session", data.token);
        onToken(data.token, data.user);
      })
      .catch((e: Error) => setError(e.message || "Could not reach the Postrr server"))
      .finally(() => setBusy(false));
  }, [response, onToken]);

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <LinearGradient colors={["#1b1014", c.bg, "#0d1720"]} style={StyleSheet.absoluteFill} />
      <View style={styles.loginWrap}>
        <Image source={APP_ICON} style={styles.loginLogo} />
        <Text style={styles.brand}>Postrr<Text style={{ color: c.orange }}>.</Text></Text>
        <Text style={styles.loginTitle}>Your people.{"\n"}Your point of view.</Text>
        <Text style={styles.loginCopy}>A little more signal in your social.</Text>
        <View style={styles.loginSpacer} />
        {!!(error || !googleConfigured) && (
          <Text style={styles.errorText}>
            {error || `Google ${Platform.OS} client ID is missing. Set EXPO_PUBLIC_GOOGLE_${Platform.OS.toUpperCase()}_CLIENT_ID in mobile/.env.`}
          </Text>
        )}
        <Pressable
          disabled={!request || busy || !googleConfigured}
          onPress={() => { setError(""); setBusy(true); void promptAsync().finally(() => setBusy(false)); }}
          style={({ pressed }) => [styles.googleButton, (pressed || !googleConfigured) && { opacity: 0.72 }]}
        >
          {busy ? (
            <ActivityIndicator color="#101116" />
          ) : (
            <>
              <Ionicons name="logo-google" size={19} color="#14151b" />
              <Text style={styles.googleText}>{googleConfigured ? "Continue with Google" : "Google sign-in setup needed"}</Text>
            </>
          )}
        </Pressable>
        <Text style={styles.legal}>By continuing, you agree to the Postrr community guidelines.</Text>
        <Text style={styles.apiHint}>{API_URL}</Text>
      </View>
    </SafeAreaView>
  );
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState("home");
  const [createKind, setCreateKind] = useState<PostKind>("POST");
  const [selectedTab, setSelectedTab] = useState<(typeof tabs)[number]>("For you");
  const [posts, setPosts] = useState<Post[]>([]);
  const [stories, setStories] = useState<Post[]>([]);
  const [activeStory, setActiveStory] = useState<Post | null>(null);
  const [editingPost, setEditingPost] = useState<Post | null>(null);
  const [hideReasonPost, setHideReasonPost] = useState<Post | null>(null);
  const [commentPostId, setCommentPostId] = useState<string | null>(null);
  const [chatPeer, setChatPeer] = useState<SearchUser | null>(null);
  const [pendingConversationId, setPendingConversationId] = useState<string | null>(null);
  const [profileUsername, setProfileUsername] = useState<string | null>(null);
  const [profileReturnScreen, setProfileReturnScreen] = useState("explore");
  const [focusedPost, setFocusedPost] = useState<Post | null>(null);
  const [focusedPostLoading, setFocusedPostLoading] = useState(false);
  const [focusedPostError, setFocusedPostError] = useState("");
  const [pushToken, setPushToken] = useState<string | null>(null);
  const [pushSetupError, setPushSetupError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchUsers, setSearchUsers] = useState<SearchUser[]>([]);
  const [searchPosts, setSearchPosts] = useState<Post[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationRefresh, setNotificationRefresh] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [savedPosts, setSavedPosts] = useState<Post[]>([]);
  const [savedLoading, setSavedLoading] = useState(false);
  const [scheduledPosts, setScheduledPosts] = useState<Post[]>([]);
  const [scheduledLoading, setScheduledLoading] = useState(false);
  const tab = tabParam[selectedTab];
  const feedVideos = useVisibleVideoId();
  const closeStory = useCallback(() => setActiveStory(null), []);
  const storyGroups = useMemo(() => {
    const grouped = new Map<string, Post[]>();
    for (const story of stories) {
      const id = story.author.id || story.author.username || story.id;
      grouped.set(id, [...(grouped.get(id) ?? []), story]);
    }
    return [...grouped.entries()]
      .map(([id, items]) => ({
        id,
        author: items[0].author,
        stories: items.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
      }))
      .sort((a, b) => new Date(b.stories[b.stories.length - 1].createdAt).getTime() - new Date(a.stories[a.stories.length - 1].createdAt).getTime());
  }, [stories]);
  const activeStoryGroupIndex = storyGroups.findIndex((group) => group.stories.some((item) => item.id === activeStory?.id));
  const activeStoryGroup = activeStoryGroupIndex >= 0 ? storyGroups[activeStoryGroupIndex] : null;
  const nextStoryGroup = useCallback(() => {
    const nextGroup = storyGroups[activeStoryGroupIndex + 1];
    if (nextGroup) setActiveStory(nextGroup.stories[0]);
    else setActiveStory(null);
  }, [activeStoryGroupIndex, storyGroups]);
  const previousStoryGroup = useCallback(() => {
    const previousGroup = storyGroups[activeStoryGroupIndex - 1];
    if (previousGroup) setActiveStory(previousGroup.stories[previousGroup.stories.length - 1]);
  }, [activeStoryGroupIndex, storyGroups]);

  const registerPushToken = useCallback(async (isCurrent?: () => boolean) => {
    if (!token || !user?.onboardingComplete || Platform.OS !== "android") return;
    if (isCurrent && !isCurrent()) return;
    if (!Device.isDevice) {
      setPushSetupError("Push notifications require a physical device.");
      return;
    }
    await notifee.createChannel({
      id: "postrr-alerts",
      name: "Messages and updates",
      importance: AndroidImportance.HIGH,
      vibration: true,
      sound: "default",
    });
    if (isCurrent && !isCurrent()) return;
    if (Number(Platform.Version) >= 33) {
      const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
        setPushSetupError("Allow Postrr notifications in your phone settings to receive alerts.");
        return;
      }
    }
    if (isCurrent && !isCurrent()) return;
    const fcmToken = await getToken(getMessaging());
    if (isCurrent && !isCurrent()) return;
    await api("/api/me/push-token", token, {
      method: "POST",
      body: JSON.stringify({ token: fcmToken }),
    });
    if (isCurrent && !isCurrent()) {
      await api("/api/me/push-token", token, {
        method: "DELETE",
        body: JSON.stringify({ token: fcmToken }),
      });
      return;
    }
    setPushToken(fcmToken);
    setPushSetupError(null);
  }, [token, user?.onboardingComplete]);
  const openPushDestination = useCallback((type?: string, entityId?: string) => {
    if (type === "MESSAGE") {
      setPendingConversationId(entityId || null);
      setScreen("chat");
      return;
    }
    if (token && entityId && ["LIKE", "COMMENT", "MENTION", "POST"].includes(type || "")) {
      setFocusedPost(null);
      setFocusedPostLoading(true);
      setFocusedPostError("");
      setScreen("post-detail");
      void api<Post>(`/api/posts/${encodeURIComponent(entityId)}`, token)
        .then((post) => {
          if (post.kind === "STORY") {
            setActiveStory(post);
            setScreen("home");
          } else {
            setFocusedPost(post);
          }
        })
        .catch((e: unknown) => setFocusedPostError(e instanceof Error ? e.message : "Could not open this post"))
        .finally(() => setFocusedPostLoading(false));
      return;
    }
    setScreen("alerts");
  }, [token]);

  const openUserProfile = useCallback((person: SearchUser) => {
    if (!person.username) return;
    setProfileUsername(person.username);
    setProfileReturnScreen(screen);
    setScreen("user-profile");
  }, [screen]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    SecureStore.getItemAsync("postrr.session")
      .then(async (saved) => {
        if (!saved) return;
        try {
          const me = await api<User>("/api/me", saved);
          setToken(saved);
          setUser(me);
        } catch {
          await SecureStore.deleteItemAsync("postrr.session");
        }
      })
      .finally(() => setReady(true));
  }, []);

  const load = useCallback(async (refresh = false) => {
    if (!token) return;
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [feed, storyData] = await Promise.all([
        api<FeedPayload>(`/api/posts?tab=${tab}`, token),
        api<StoryPayload>("/api/posts?tab=stories", token),
      ]);
      setPosts(feed.items || []);
      setStories(storyData.items || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your feed");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [tab, token]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!token || !user?.onboardingComplete || Platform.OS !== "android") return;
    let mounted = true;
    const unsubscribeMessage = onMessage(getMessaging(), async (remoteMessage) => {
      if (!mounted) return;
      setUnreadCount((count) => count + 1);
      setNotificationRefresh((version) => version + 1);
      const title = remoteMessage.notification?.title ?? "Postrr";
      const body = remoteMessage.notification?.body;
      if (body) {
        try {
          await notifee.displayNotification({
            title,
            body,
            data: remoteMessage.data,
            android: { channelId: "postrr-alerts", pressAction: { id: "default" } },
          });
        } catch (e) {
          console.error("Could not display foreground notification", e);
        }
      }
    });
    const unsubscribeOpened = onNotificationOpenedApp(getMessaging(), (remoteMessage) => {
      const { type, entityId } = remoteMessage.data || {};
      openPushDestination(
        typeof type === "string" ? type : undefined,
        typeof entityId === "string" ? entityId : undefined,
      );
    });
    const unsubscribeNotifee = notifee.onForegroundEvent(({ type, detail }) => {
      if (type === EventType.PRESS) {
        const data = detail.notification?.data;
        openPushDestination(
          typeof data?.type === "string" ? data.type : undefined,
          typeof data?.entityId === "string" ? data.entityId : undefined,
        );
      }
    });
    const unsubscribeTokenRefresh = onTokenRefresh(getMessaging(), (fcmToken) => {
      if (!mounted) return;
      void (async () => {
        try {
          await api("/api/me/push-token", token, {
            method: "POST",
            body: JSON.stringify({ token: fcmToken }),
          });
          if (!mounted) {
            await api("/api/me/push-token", token, {
              method: "DELETE",
              body: JSON.stringify({ token: fcmToken }),
            });
            return;
          }
          setPushToken(fcmToken);
        } catch (e) {
          console.error("Could not update refreshed FCM token", e);
          if (mounted) setPushSetupError(e instanceof Error ? e.message : "Could not update notification token");
        }
      })();
    });
    void getInitialNotification(getMessaging())
      .then((remoteMessage) => {
        if (remoteMessage) {
          const data = remoteMessage.data;
          openPushDestination(
            typeof data?.type === "string" ? data.type : undefined,
            typeof data?.entityId === "string" ? data.entityId : undefined,
          );
        }
      })
      .catch((e: unknown) => console.error("Could not read the FCM notification that opened Postrr", e));
    void notifee.getInitialNotification()
      .then((localNotification) => {
        const data = localNotification?.notification.data;
        if (data) {
          openPushDestination(
            typeof data.type === "string" ? data.type : undefined,
            typeof data.entityId === "string" ? data.entityId : undefined,
          );
        }
      })
      .catch((e: unknown) => console.error("Could not read the local notification that opened Postrr", e));
    void registerPushToken(() => mounted).catch((e: unknown) => {
      if (!mounted) return;
      console.warn("Push notification registration failed", e);
      setPushSetupError(e instanceof Error ? e.message : "Push notification setup failed");
      setToast(e instanceof Error ? e.message : "Push notification setup failed");
    });
    return () => {
      mounted = false;
      unsubscribeMessage();
      unsubscribeOpened();
      unsubscribeNotifee();
      unsubscribeTokenRefresh();
    };
  }, [token, user?.onboardingComplete, openPushDestination, registerPushToken]);

  useEffect(() => {
    if (!token || screen !== "alerts") return;
    setNotificationsLoading(true);
    api<{ items: NotificationItem[]; unread?: number }>("/api/notifications", token)
      .then((data) => { setNotifications(data.items || []); setUnreadCount(0); })
      .catch((e) => setToast(e instanceof Error ? e.message : "Could not load alerts"))
      .finally(() => setNotificationsLoading(false));
    api("/api/notifications", token, { method: "POST" }).catch(() => {});
  }, [notificationRefresh, screen, token]);

  useEffect(() => {
    if (!token) return;
    api<{ unread?: number }>("/api/notifications", token).then((data) => setUnreadCount(data.unread || 0)).catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!token || screen !== "saved") return;
    setSavedLoading(true);
    api<{ items: Post[] }>("/api/bookmarks", token)
      .then((data) => setSavedPosts(data.items || []))
      .catch((e) => setToast(e instanceof Error ? e.message : "Could not load saved posts"))
      .finally(() => setSavedLoading(false));
  }, [screen, token]);

  useEffect(() => {
    if (!token || screen !== "scheduled") return;
    setScheduledLoading(true);
    api<{ items: Post[] }>("/api/me/scheduled-posts", token)
      .then((data) => setScheduledPosts(data.items || []))
      .catch((e: unknown) => setToast(e instanceof Error ? e.message : "Could not load scheduled posts"))
      .finally(() => setScheduledLoading(false));
  }, [screen, token]);

  useEffect(() => {
    if (!token || screen !== "explore") return;
    const timer = setTimeout(() => {
      if (!searchQuery.trim()) { setSearchUsers([]); setSearchPosts([]); setSearchLoading(false); return; }
      setSearchLoading(true);
      api<{ users: SearchUser[]; posts: Post[] }>(`/api/search?q=${encodeURIComponent(searchQuery.trim())}`, token)
        .then((data) => { setSearchUsers(data.users || []); setSearchPosts(data.posts || []); })
        .catch((e) => setToast(e instanceof Error ? e.message : "Search failed"))
        .finally(() => setSearchLoading(false));
    }, 280);
    return () => clearTimeout(timer);
  }, [screen, searchQuery, token]);

  const signInComplete = useCallback((nextToken: string, nextUser: User) => {
    setToken(nextToken);
    setUser(nextUser);
  }, []);

  const act = async (post: Post, action: "like" | "bookmark") => {
    if (!token) return undefined;
    try {
      const result = await api<{ liked?: boolean; bookmarked?: boolean }>(`/api/posts/${post.id}/${action}`, token, { method: "POST" });
      const patch = (item: Post) =>
        item.id === post.id
          ? {
              ...item,
              ...(action === "like"
                ? { liked: !!result.liked, likeCount: Math.max(0, item.likeCount + (result.liked ? 1 : -1)) }
                : { bookmarked: !!result.bookmarked }),
            }
          : item;
      setPosts((items) => items.map(patch));
      setStories((items) => items.map(patch));
      setSearchPosts((items) => items.map(patch));
      setSavedPosts((items) =>
        action === "bookmark" && !result.bookmarked ? items.filter((item) => item.id !== post.id) : items.map(patch),
      );
      setActiveStory((item) => item?.id === post.id ? patch(item) : item);
      return result;
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Action failed");
      return undefined;
    }
  };

  const onCommentAdded = (postId: string) => {
    const bump = (item: Post) => (item.id === postId ? { ...item, commentCount: item.commentCount + 1 } : item);
    setPosts((items) => items.map(bump));
    setSearchPosts((items) => items.map(bump));
    setSavedPosts((items) => items.map(bump));
    setStories((items) => items.map(bump));
    setActiveStory((item) => item?.id === postId ? bump(item) : item);
  };

  const onSharePost = (post: Post) => {
    const link = `${API_URL}/p/${post.id}`;
    void Share.share({ message: `${post.caption}\n\n${link}` }).catch((e) => {
      setToast(e instanceof Error ? e.message : "Could not share post");
    });
  };

  const updatePostInLists = (updated: Post) => {
    const replace = (item: Post) => item.id === updated.id ? updated : item;
    setPosts((items) => items.map(replace));
    setStories((items) => items.map(replace));
    setSearchPosts((items) => items.map(replace));
    setSavedPosts((items) => items.map(replace));
    setScheduledPosts((items) => items.map(replace));
    setActiveStory((item) => item?.id === updated.id ? updated : item);
  };

  const deletePost = async (post: Post) => {
    if (!token) return;
    try {
      await api(`/api/posts/${post.id}`, token, { method: "DELETE" });
      setPosts((items) => items.filter((item) => item.id !== post.id));
      setStories((items) => items.filter((item) => item.id !== post.id));
      setSearchPosts((items) => items.filter((item) => item.id !== post.id));
      setSavedPosts((items) => items.filter((item) => item.id !== post.id));
      setScheduledPosts((items) => items.filter((item) => item.id !== post.id));
      setActiveStory((item) => item?.id === post.id ? null : item);
      setToast("Post deleted");
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Could not delete post");
    }
  };

  const hidePost = async (post: Post, reason: string) => {
    if (!token) return;
    try {
      await api(`/api/posts/${post.id}/hide`, token, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      setPosts((items) => items.filter((item) => item.id !== post.id));
      setStories((items) => items.filter((item) => item.id !== post.id));
      setSearchPosts((items) => items.filter((item) => item.id !== post.id));
      setSavedPosts((items) => items.filter((item) => item.id !== post.id));
      setFocusedPost((item) => item?.id === post.id ? null : item);
      setToast("Post hidden from your feed");
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Could not hide post");
    }
  };

  const managePost = (post: Post) => {
    if (!user || post.author.id !== user.id) {
      Alert.alert("Post options", undefined, [
        { text: "Cancel", style: "cancel" },
        { text: "Hide post", onPress: () => setHideReasonPost(post) },
      ]);
      return;
    }
    Alert.alert("Manage post", undefined, [
      { text: "Cancel", style: "cancel" },
      { text: "Edit", onPress: () => setEditingPost(post) },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => Alert.alert("Delete post?", "This post will be removed from Postrr.", [
          { text: "Cancel", style: "cancel" },
          { text: "Delete", style: "destructive", onPress: () => { void deletePost(post); } },
        ]),
      },
    ]);
  };

  const onPublished = (created: Post) => {
    if (created.status === "SCHEDULED") {
      setScheduledPosts((items) => [created, ...items.filter((item) => item.id !== created.id)]);
      setToast("Post scheduled");
      setScreen("scheduled");
      return;
    }
    if (created.kind === "STORY") {
      setStories((items) => [created, ...items]);
      setToast("Story published (24h) ✨");
    } else {
      setPosts((items) => [created, ...items]);
      setSelectedTab(
        created.kind === "REEL" ? "Reels" : created.kind === "JOB" ? "Jobs" : created.kind === "FILE" ? "Files" : "For you",
      );
      setToast("Published on Postrr ✨");
    }
    setScreen("home");
  };

  const openCreate = (kind: PostKind = "POST") => {
    setCreateKind(kind);
    setScreen("create");
  };

  const logout = async () => {
    if (token && pushToken) {
      try {
        await api("/api/me/push-token", token, {
          method: "DELETE",
          body: JSON.stringify({ token: pushToken }),
        });
      } catch (e) {
        console.warn("Could not unregister this device's push token", e);
      }
    }
    await SecureStore.deleteItemAsync("postrr.session");
    setToken(null);
    setUser(null);
    setPushToken(null);
    setPosts([]);
    setStories([]);
  };
  const confirmLogout = () => Alert.alert("Log out?", "Are you sure you want to log out of Postrr?", [
    { text: "Cancel", style: "cancel" },
    {
      text: "Log out",
      style: "destructive",
      onPress: () => { void logout().catch((e: unknown) => setToast(e instanceof Error ? e.message : "Could not log out")); },
    },
  ]);

  const header = useMemo(
    () => (
      <View style={styles.topbar}>
        <Pressable onPress={() => setScreen("home")} style={styles.brandInline}>
          <Image source={APP_ICON} style={styles.tinyIcon} />
          <Text style={styles.topBrand}>Postrr</Text>
          <View style={styles.liveDot} />
        </Pressable>
        <View style={styles.topActions}>
          <Pressable onPress={() => setScreen("explore")} style={styles.iconButton}>
            <Ionicons name="search-outline" size={19} color={c.ink} />
          </Pressable>
          <Pressable onPress={() => setScreen("alerts")} style={styles.iconButton}>
            <Ionicons name="notifications-outline" size={19} color={c.ink} />
            {unreadCount > 0 && <View style={styles.notificationDot} />}
          </Pressable>
          <Pressable onPress={() => setScreen("profile")}>
            <Avatar user={{ name: user?.name, username: user?.username, image: user?.image }} size={31} />
          </Pressable>
        </View>
      </View>
    ),
    [user, unreadCount],
  );

  if (!ready) {
    return <StartupScreen />;
  }
  if (!token || !user) {
    return (
      <SafeAreaProvider>
        <Login onToken={signInComplete} />
      </SafeAreaProvider>
    );
  }
  if (!user.onboardingComplete) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.safe}>
          <StatusBar barStyle="light-content" />
          <LinearGradient colors={["#1b1014", c.bg, "#0d1720"]} style={StyleSheet.absoluteFill} />
          <ProfileEditorScreen token={token} user={user} mode="onboarding" onComplete={(updated) => setUser(updated)} />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
        <ExpoStatusBar style="light" />
        <LinearGradient colors={["rgba(255,100,46,.085)", "transparent", "rgba(71,221,176,.035)"]} locations={[0, 0.36, 1]} style={StyleSheet.absoluteFill} />
        {header}

        {screen === "home" ? (
          <FlatList
            data={posts}
            keyExtractor={(item) => item.id}
            viewabilityConfig={feedVideos.viewabilityConfig}
            onViewableItemsChanged={feedVideos.onViewableItemsChanged}
            renderItem={({ item }) => (
              <PostCard
                post={item}
                currentUserId={user.id}
                isVideoActive={feedVideos.visibleVideoId === item.id}
                onAction={act}
                onComment={(id) => setCommentPostId(id)}
                onShare={onSharePost}
                onManage={managePost}
                onViewProfile={openUserProfile}
              />
            )}
            ListHeaderComponent={
              <>
                <View style={styles.hero}>
                  <View>
                    <Text style={styles.eyebrow}>YOUR DAILY CURRENT</Text>
                    <Text style={styles.heroTitle}>Today on<Text style={{ color: c.orange }}> Postrr</Text></Text>
                  </View>
                  <Pressable onPress={() => openCreate("POST")} style={styles.createPill}>
                    <Ionicons name="add" size={18} color="white" />
                    <Text style={styles.createPillText}>Create</Text>
                  </Pressable>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storyRail}>
                  <Pressable onPress={() => openCreate("STORY")} style={styles.storyItem}>
                    <View style={styles.yourStory}><Ionicons name="add" color={c.orange} size={23} /></View>
                    <Text style={styles.storyName}>Your story</Text>
                  </Pressable>
                  {storyGroups.map((group) => (
                    <View key={group.id} style={styles.storyItem}>
                      <Pressable onPress={() => setActiveStory(group.stories[0])}>
                      <Avatar user={{ name: group.author.name, username: group.author.username, image: group.author.image }} size={55} ring />
                      </Pressable>
                      <Pressable
                        disabled={!group.author.username}
                        onPress={() => openUserProfile({
                          id: group.author.id || group.id,
                          name: group.author.name,
                          username: group.author.username,
                          image: group.author.image,
                        })}
                      >
                        <Text numberOfLines={1} style={styles.storyName}>@{group.author.username || "story"}</Text>
                      </Pressable>
                    </View>
                  ))}
                  {storyGroups.length === 0 && (
                    <View style={styles.storyHint}>
                      <Ionicons name="sparkles-outline" size={15} color={c.muted} />
                      <Text style={styles.storyHintText}>Your circle’s stories show up here</Text>
                    </View>
                  )}
                </ScrollView>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRail}>
                  {tabs.map((item) => (
                    <Pressable key={item} onPress={() => setSelectedTab(item)} style={[styles.filterChip, selectedTab === item && styles.filterChipActive]}>
                      <Text style={[styles.filterText, selectedTab === item && styles.filterTextActive]}>{item}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <View style={styles.feedLabel}>
                  <View style={styles.feedLabelLine} />
                  <Text style={styles.feedLabelText}>{selectedTab.toUpperCase()}</Text>
                  <View style={styles.feedLabelLine} />
                  <Pressable onPress={() => void load(true)}><Ionicons name="refresh-outline" color={c.muted} size={16} /></Pressable>
                </View>
                {!!error && (
                  <Pressable style={styles.errorCard} onPress={() => void load()}>
                    <Ionicons name="cloud-offline-outline" color="#ff796c" size={19} />
                    <Text style={styles.errorCardText}>{error} · Tap to retry</Text>
                  </Pressable>
                )}
                {loading && posts.length === 0 && (
                  <View style={styles.loading}>
                    <ActivityIndicator color={c.orange} />
                    <Text style={styles.muted}>Finding your people…</Text>
                  </View>
                )}
              </>
            }
            ListEmptyComponent={
              !loading && !error ? (
                <View style={styles.emptyCard}>
                  <View style={styles.emptyIcon}><Ionicons name="planet-outline" color={c.orange} size={25} /></View>
                  <Text style={styles.emptyTitle}>A fresh page</Text>
                  <Text style={styles.emptyCopy}>No posts in this feed yet. Put the first little spark out there.</Text>
                  <Pressable onPress={() => openCreate(selectedTab === "Reels" ? "REEL" : selectedTab === "Jobs" ? "JOB" : selectedTab === "Files" ? "FILE" : "POST")} style={styles.emptyButton}>
                    <Text style={styles.emptyButtonText}>Create a post</Text>
                  </Pressable>
                </View>
              ) : null
            }
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={c.orange} colors={[c.orange]} />}
            contentContainerStyle={styles.feedContent}
            showsVerticalScrollIndicator={false}
          />
        ) : screen === "create" ? (
          <CreateScreen token={token} user={user} initialKind={createKind} onPublished={onPublished} />
        ) : screen === "chat" ? (
          <ChatScreen
            token={token}
            user={user}
            initialPeer={chatPeer}
            onClearInitialPeer={() => setChatPeer(null)}
            initialConversationId={pendingConversationId}
            onClearInitialConversation={() => setPendingConversationId(null)}
            onViewProfile={openUserProfile}
          />
        ) : screen === "profile" ? (
          <ScrollView
            style={styles.profileScroll}
            contentContainerStyle={styles.screenContent}
            showsVerticalScrollIndicator
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.eyebrow}>YOUR CORNER</Text>
            <View style={styles.profileCard}>
              <Avatar user={{ name: user.name, username: user.username, image: user.image }} size={76} ring />
              <Text style={styles.profileName}>{user.name || "Postrr member"}</Text>
              <Text style={styles.profileHandle}>@{user.username || "member"}</Text>
              {!!user.designation && <Text style={styles.profileCopy}>{user.designation}</Text>}
              {!!user.bio && <Text style={styles.profileBio}>{user.bio}</Text>}
              {!!user.location && <Text style={styles.profileCopy}>{user.location}</Text>}
              {!!user.hobbies?.length && (
                <View style={styles.profileHobbies}>
                  {user.hobbies.map((hobby) => <Text key={hobby} style={styles.profileHobby}>{hobby}</Text>)}
                </View>
              )}
              {Object.entries(user.socialLinks || {}).map(([label, url]) => (
                <Pressable key={label} onPress={() => void Linking.openURL(url).catch((e) => setToast(e instanceof Error ? e.message : "Could not open profile link"))}>
                  <Text style={styles.profileLink}>{label} · {url}</Text>
                </Pressable>
              ))}
              <View style={styles.profileDivider} />
              <Text style={styles.profileCopy}>Your posts, chats, and saved items live here.</Text>
            </View>
            <Pressable onPress={() => setScreen("profile-settings")} style={styles.savedLink}>
              <Ionicons name="create-outline" color={c.orange} size={18} />
              <Text style={styles.savedLinkText}>Edit profile & settings</Text>
              <Ionicons name="chevron-forward" color={c.muted} size={16} />
            </Pressable>
            <Pressable
              onPress={() => {
                if (!user.username) return;
                setProfileUsername(user.username);
                setProfileReturnScreen("profile");
                setScreen("user-profile");
              }}
              style={styles.savedLink}
            >
              <Ionicons name="people-outline" color={c.mint} size={18} />
              <Text style={styles.savedLinkText}>Followers & following</Text>
              <Ionicons name="chevron-forward" color={c.muted} size={16} />
            </Pressable>
            <Pressable onPress={() => setScreen("saved")} style={styles.savedLink}>
              <Ionicons name="bookmark-outline" color={c.mint} size={18} />
              <Text style={styles.savedLinkText}>Saved posts</Text>
              <Ionicons name="chevron-forward" color={c.muted} size={16} />
            </Pressable>
            <Pressable onPress={() => setScreen("scheduled")} style={styles.savedLink}>
              <Ionicons name="time-outline" color={c.orange} size={18} />
              <Text style={styles.savedLinkText}>Scheduled posts</Text>
              <Ionicons name="chevron-forward" color={c.muted} size={16} />
            </Pressable>
            <Pressable onPress={() => setScreen("alerts")} style={styles.savedLink}>
              <Ionicons name="notifications-outline" color={c.orange} size={18} />
              <Text style={styles.savedLinkText}>Notifications</Text>
              <Ionicons name="chevron-forward" color={c.muted} size={16} />
            </Pressable>
            <Pressable onPress={confirmLogout} style={styles.logout}>
              <Ionicons name="log-out-outline" color="#ff847a" size={19} />
              <Text style={styles.logoutText}>Sign out</Text>
            </Pressable>
          </ScrollView>
        ) : screen === "explore" ? (
          <ExploreScreen
            query={searchQuery}
            onQuery={setSearchQuery}
            users={searchUsers}
            posts={searchPosts}
            currentUserId={user.id}
            loading={searchLoading}
            onAction={act}
            onComment={(id) => setCommentPostId(id)}
            onShare={onSharePost}
            onManage={managePost}
            onMessageUser={(person) => { setChatPeer(person); setScreen("chat"); }}
            onViewProfile={openUserProfile}
          />
        ) : screen === "alerts" ? (
          <AlertsScreen
            items={notifications}
            loading={notificationsLoading}
            onOpen={(item) => {
              if (item.entityId) openPushDestination(item.type, item.entityId);
              else if (item.actor) openUserProfile(item.actor);
            }}
          />
        ) : screen === "profile-settings" ? (
          <ProfileEditorScreen
            token={token}
            user={user}
            mode="settings"
            pushSetupError={pushSetupError}
            onRetryPush={() => void registerPushToken().catch((e: unknown) => {
              setPushSetupError(e instanceof Error ? e.message : "Push notification setup failed");
            })}
            onCancel={() => setScreen("profile")}
            onComplete={(updated) => {
              setUser(updated);
              setScreen("profile");
              setToast("Profile updated");
            }}
          />
        ) : screen === "user-profile" && profileUsername ? (
          <UserProfileScreen
            token={token}
            username={profileUsername}
            onBack={() => setScreen(profileReturnScreen)}
            onMessage={(person) => { setChatPeer(person); setScreen("chat"); }}
            currentUserId={user.id}
            onPostAction={act}
            onSharePost={onSharePost}
            onComment={(id) => setCommentPostId(id)}
            onManagePost={managePost}
            onViewProfile={openUserProfile}
          />
        ) : screen === "saved" ? (
          <SavedScreen
            posts={savedPosts}
            loading={savedLoading}
            currentUserId={user.id}
            onAction={act}
            onComment={(id) => setCommentPostId(id)}
            onShare={onSharePost}
            onManage={managePost}
            onViewProfile={openUserProfile}
          />
        ) : screen === "scheduled" ? (
          <ScheduledPostsScreen
            posts={scheduledPosts}
            loading={scheduledLoading}
            currentUserId={user.id}
            onManage={managePost}
            onViewProfile={openUserProfile}
          />
        ) : screen === "post-detail" ? (
          <ScrollView style={styles.secondaryScreen} contentContainerStyle={styles.secondaryContent}>
            <Pressable onPress={() => setScreen("home")} style={styles.detailBack}>
              <Ionicons name="chevron-back" size={20} color={c.ink} />
              <Text style={styles.detailBackText}>Back</Text>
            </Pressable>
            {focusedPostLoading && <ActivityIndicator color={c.orange} style={{ margin: 24 }} />}
            {!!focusedPostError && <Text style={styles.detailError}>{focusedPostError}</Text>}
            {focusedPost && (
              <PostCard
                post={focusedPost}
                currentUserId={user.id}
                onAction={act}
                onComment={(id) => setCommentPostId(id)}
                onShare={onSharePost}
                onManage={managePost}
                onViewProfile={openUserProfile}
              />
            )}
          </ScrollView>
        ) : null}

        <BottomNavigation screen={screen} onScreen={setScreen} onCreate={() => openCreate("POST")} />

        {!!toast && (
          <ToastMessage message={toast} onDismiss={() => setToast("")} />
        )}

        <StoryViewerModal
          story={activeStory}
          stories={activeStoryGroup?.stories ?? []}
          currentUserId={user.id}
          onClose={closeStory}
          onStoryChange={setActiveStory}
          onNextGroup={nextStoryGroup}
          onPreviousGroup={previousStoryGroup}
          onAction={act}
          onShare={onSharePost}
          onComment={setCommentPostId}
          onManage={managePost}
          onViewProfile={openUserProfile}
        />
        <CommentsModal
          visible={Boolean(commentPostId)}
          postId={commentPostId}
          token={token}
          onClose={() => setCommentPostId(null)}
          onCommentAdded={onCommentAdded}
        />
        <EditPostModal
          post={editingPost}
          token={token}
          onClose={() => setEditingPost(null)}
          onSaved={(updated) => {
            updatePostInLists(updated);
            setEditingPost(null);
            setToast("Post updated");
          }}
        />
        <Modal
          visible={Boolean(hideReasonPost)}
          transparent
          animationType="fade"
          onRequestClose={() => setHideReasonPost(null)}
        >
          <View style={styles.reasonBackdrop}>
            <View style={styles.reasonSheet}>
              <Text style={styles.reasonTitle}>Why hide this post?</Text>
              <Text style={styles.reasonHint}>Choose what best describes it.</Text>
              {[
                ["NOT_INTERESTED", "Not interested"],
                ["INAPPROPRIATE", "Inappropriate"],
                ["SPAM", "Spam"],
                ["REPEATED", "Repeated content"],
                ["OTHER", "Other"],
              ].map(([reason, label]) => (
                <Pressable
                  key={reason}
                  onPress={() => {
                    const post = hideReasonPost;
                    setHideReasonPost(null);
                    if (post) void hidePost(post, reason);
                  }}
                  style={styles.reasonOption}
                >
                  <Text style={styles.reasonOptionText}>{label}</Text>
                  <Ionicons name="chevron-forward" size={17} color={c.muted} />
                </Pressable>
              ))}
              <Pressable onPress={() => setHideReasonPost(null)} style={styles.reasonCancel}>
                <Text style={styles.reasonCancelText}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function StoryViewerModal({
  story,
  stories,
  currentUserId,
  onClose,
  onStoryChange,
  onNextGroup,
  onPreviousGroup,
  onAction,
  onShare,
  onComment,
  onManage,
  onViewProfile,
}: {
  story: Post | null;
  stories: Post[];
  currentUserId: string;
  onClose: () => void;
  onStoryChange: (story: Post) => void;
  onNextGroup: () => void;
  onPreviousGroup: () => void;
  onAction: (post: Post, action: "like" | "bookmark") => void;
  onShare: (post: Post) => void;
  onComment: (postId: string) => void;
  onManage: (post: Post) => void;
  onViewProfile: (person: SearchUser) => void;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  const storyList = stories.length ? stories : story ? [story] : [];
  const storyIndex = story ? Math.max(0, storyList.findIndex((item) => item.id === story.id)) : 0;
  const storyListRef = useRef(storyList);
  const storyIndexRef = useRef(storyIndex);
  const onStoryChangeRef = useRef(onStoryChange);
  const onNextGroupRef = useRef(onNextGroup);
  const onPreviousGroupRef = useRef(onPreviousGroup);
  storyListRef.current = storyList;
  storyIndexRef.current = storyIndex;
  onStoryChangeRef.current = onStoryChange;
  onNextGroupRef.current = onNextGroup;
  onPreviousGroupRef.current = onPreviousGroup;
  const nextStory = useCallback(() => {
    const next = storyListRef.current[storyIndexRef.current + 1];
    if (next) onStoryChangeRef.current(next);
    else onNextGroupRef.current();
  }, []);
  const previousStory = useCallback(() => {
    const previous = storyListRef.current[storyIndexRef.current - 1];
    if (previous) onStoryChangeRef.current(previous);
    else onPreviousGroupRef.current();
  }, []);

  const storyId = story?.id;
  const storyDuration = story?.mediaType === "VIDEO" ? 15_000 : 6_000;
  useEffect(() => {
    if (!storyId) return;
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: storyDuration,
      useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (finished) nextStory();
    });
    return () => animation.stop();
  }, [nextStory, progress, storyId, storyDuration]);

  if (!story) return null;
  const mediaUri = resolveMediaUrl(story.mediaUrl);
  const progressWidth = progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] });
  return (
    <Modal visible animationType="fade" transparent onRequestClose={onClose}>
      <SafeAreaView style={styles.storyOverlay}>
        <View style={styles.storyProgressRail}>
          {storyList.map((item, index) => (
            <View key={item.id} style={styles.storyProgressTrack}>
              <Animated.View style={[styles.storyProgressFill, { width: index < storyIndex ? "100%" : index === storyIndex ? progressWidth : "0%" }]} />
            </View>
          ))}
        </View>
        <View style={styles.storyHeader}>
          <Pressable
            disabled={!story.author.username}
            onPress={() => onViewProfile({
              id: story.author.id || story.id,
              name: story.author.name,
              username: story.author.username,
              image: story.author.image,
            })}
          >
            <Avatar user={{ name: story.author.name, username: story.author.username, image: story.author.image }} size={36} ring />
          </Pressable>
          <Pressable
            disabled={!story.author.username}
            onPress={() => onViewProfile({
              id: story.author.id || story.id,
              name: story.author.name,
              username: story.author.username,
              image: story.author.image,
            })}
            style={{ flex: 1 }}
          >
            <Text style={styles.authorName}>{story.author.name || story.author.username}</Text>
            <Text style={styles.handle}>@{story.author.username} · {relative(story.createdAt)}</Text>
          </Pressable>
          {story.author.id === currentUserId && (
            <Pressable onPress={() => onManage(story)} style={styles.iconButton} accessibilityLabel="Manage story">
              <Ionicons name="ellipsis-horizontal" size={19} color="#fff" />
            </Pressable>
          )}
          <Pressable onPress={onClose} style={styles.iconButton}>
            <Ionicons name="close" size={20} color="#fff" />
          </Pressable>
        </View>
        <View style={styles.storyStage}>
          {mediaUri && story.mediaType === "IMAGE" && <MediaImage uri={mediaUri} resizeMode="contain" style={styles.storyMedia} />}
          {mediaUri && story.mediaType === "VIDEO" && <VideoPlayer uri={mediaUri} height={460} autoPlay loop />}
          {!!story.caption && <Text style={styles.storyCaption}>{renderMentions(story.caption, onViewProfile)}</Text>}
          <Pressable
            accessibilityLabel="Previous story"
            onPress={previousStory}
            style={[styles.storyTapZone, styles.storyTapLeft]}
          />
          <Pressable accessibilityLabel="Next story" onPress={nextStory} style={[styles.storyTapZone, styles.storyTapRight]} />
        </View>
        <View style={styles.storyActions}>
          <Pressable onPress={() => onAction(story, "like")} style={styles.storyAction}>
            <Ionicons name={story.liked ? "heart" : "heart-outline"} size={22} color={story.liked ? c.orange : "#fff"} />
            <Text style={styles.storyActionText}>{story.likeCount}</Text>
          </Pressable>
          <Pressable onPress={() => onComment(story.id)} style={styles.storyAction}>
            <Ionicons name="chatbubble-ellipses-outline" size={21} color="#fff" />
            <Text style={styles.storyActionText}>{story.commentCount}</Text>
          </Pressable>
          <View style={{ flex: 1 }} />
          <Pressable onPress={() => onShare(story)} style={styles.storyAction}>
            <Ionicons name="paper-plane-outline" size={21} color="#fff" />
            <Text style={styles.storyActionText}>Share</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function EditPostModal({
  post,
  token,
  onClose,
  onSaved,
}: {
  post: Post | null;
  token: string;
  onClose: () => void;
  onSaved: (post: Post) => void;
}) {
  const [caption, setCaption] = useState("");
  const [details, setDetails] = useState<PostDetails>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setCaption(post?.caption ?? "");
    setDetails(post?.details ?? {});
    setError("");
  }, [post?.id]);

  const save = async () => {
    if (!post || busy) return;
    const cleanCaption = caption.trim();
    if (!cleanCaption) {
      setError("Caption cannot be empty.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const updated = await api<Post>(`/api/posts/${post.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          caption: cleanCaption,
          details,
        }),
      });
      onSaved(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update post");
    } finally {
      setBusy(false);
    }
  };

  const setJobDetail = (key: keyof PostDetails, value: string) => {
    setDetails((current) => ({ ...current, [key]: value }));
  };

  return (
    <Modal visible={Boolean(post)} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.editBackdrop}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.editSheet}>
          <View style={styles.editHeader}>
            <Text style={styles.editTitle}>Edit {post?.kind === "STORY" ? "story" : "post"}</Text>
            <Pressable onPress={onClose} accessibilityLabel="Close post editor">
              <Ionicons name="close" size={22} color={c.ink} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <TextInput
              value={caption}
              onChangeText={setCaption}
              placeholder="Write a caption…"
              placeholderTextColor="#737b8a"
              multiline
              maxLength={4000}
              textAlignVertical="top"
              style={styles.editCaption}
            />
            {post?.kind === "JOB" && (
              <View style={styles.editJobFields}>
                <TextInput value={details.company ?? ""} onChangeText={(value) => setJobDetail("company", value)} placeholder="Company" placeholderTextColor="#737b8a" style={styles.editInput} maxLength={100} />
                <TextInput value={details.jobLocation ?? ""} onChangeText={(value) => setJobDetail("jobLocation", value)} placeholder="Location" placeholderTextColor="#737b8a" style={styles.editInput} maxLength={100} />
                <TextInput value={details.jobType ?? ""} onChangeText={(value) => setJobDetail("jobType", value)} placeholder="Job type" placeholderTextColor="#737b8a" style={styles.editInput} maxLength={40} />
                <TextInput value={details.salary ?? ""} onChangeText={(value) => setJobDetail("salary", value)} placeholder="Salary" placeholderTextColor="#737b8a" style={styles.editInput} maxLength={60} />
                <TextInput value={details.applyUrl ?? ""} onChangeText={(value) => setJobDetail("applyUrl", value)} placeholder="Application URL" placeholderTextColor="#737b8a" style={styles.editInput} autoCapitalize="none" keyboardType="url" maxLength={240} />
              </View>
            )}
            <View style={styles.editJobFields}>
              <TextInput
                value={details.occasion ?? ""}
                onChangeText={(value) => setJobDetail("occasion", value)}
                placeholder="Celebration or occasion"
                placeholderTextColor="#737b8a"
                style={styles.editInput}
                maxLength={80}
              />
              <TextInput
                value={details.occasionDate ?? ""}
                onChangeText={(value) => setJobDetail("occasionDate", value)}
                placeholder="Occasion date (YYYY-MM-DD)"
                placeholderTextColor="#737b8a"
                style={styles.editInput}
                maxLength={10}
                keyboardType="numbers-and-punctuation"
              />
            </View>
            {!!error && <Text style={styles.errorText}>{error}</Text>}
            <Pressable onPress={() => void save()} disabled={busy} style={[styles.editSave, busy && { opacity: 0.6 }]}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.editSaveText}>Save changes</Text>}
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function BottomNavigation({
  screen,
  onScreen,
  onCreate,
}: {
  screen: string;
  onScreen: (screen: string) => void;
  onCreate: () => void;
}) {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, Platform.OS === "android" ? 6 : 0);
  return (
    <View style={[styles.bottomBar, { height: 58 + bottomInset, paddingBottom: bottomInset }]}>
      {nav.map((item) => (
        <Pressable
          key={item.id}
          onPress={() => (item.id === "create" ? onCreate() : onScreen(item.id))}
          style={styles.navItem}
        >
          <View style={[styles.navIconWrap, (screen === item.id || (screen === "profile-settings" && item.id === "profile")) && styles.navIconActive, item.id === "create" && styles.navCreate]}>
            <Ionicons name={item.icon} size={item.id === "create" ? 25 : 20} color={item.id === "create" ? "#fff" : (screen === item.id || (screen === "profile-settings" && item.id === "profile")) ? c.orange : c.muted} />
          </View>
          <Text style={[styles.navLabel, (screen === item.id || (screen === "profile-settings" && item.id === "profile")) && styles.navLabelActive]}>{item.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function ToastMessage({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  const insets = useSafeAreaInsets();
  const isError = /could not|failed|required|allow/i.test(message);
  return (
    <Pressable onPress={onDismiss} style={[styles.toast, { bottom: 66 + insets.bottom }]}>
      <Ionicons name={isError ? "alert-circle" : "checkmark-circle"} color={isError ? "#ff9388" : c.mint} size={17} />
      <Text style={styles.toastText}>{message}</Text>
    </Pressable>
  );
}

function PostCard({
  post,
  currentUserId,
  isVideoActive = false,
  onAction,
  onComment,
  onShare,
  onManage,
  onViewProfile,
}: {
  post: Post;
  currentUserId: string;
  isVideoActive?: boolean;
  onAction: (post: Post, action: "like" | "bookmark") => void;
  onComment: (postId: string) => void;
  onShare: (post: Post) => void;
  onManage: (post: Post) => void;
  onViewProfile: (person: SearchUser) => void;
}) {
  const badge = post.kind && post.kind !== "POST" ? post.kind.toLowerCase() : null;
  const mediaUri = resolveMediaUrl(post.mediaUrl);
  const openExternal = (url?: string | null) => {
    if (!url) return;
    void WebBrowser.openBrowserAsync(url).catch(() => void Linking.openURL(url).catch(() => {}));
  };
  const author = { id: post.author.id || "", name: post.author.name, username: post.author.username, image: post.author.image };
  return (
    <View style={styles.postCard}>
      <View style={styles.postHeader}>
        <Pressable disabled={!post.author.username} onPress={() => onViewProfile(author)}>
          <Avatar user={author} size={42} />
        </Pressable>
        <Pressable disabled={!post.author.username} onPress={() => onViewProfile(author)} style={styles.postIdentity}>
          <View style={styles.nameRow}>
            <Text numberOfLines={1} style={styles.authorName}>{post.author.name || post.author.username || "Postrr member"}</Text>
            {badge && <View style={styles.kindBadge}><Text style={styles.kindText}>{badge}</Text></View>}
          </View>
          <Text style={styles.handle}>@{post.author.username || "member"} <Text style={styles.dotSep}>·</Text> {relative(post.createdAt)}</Text>
        </Pressable>
        {post.edited && <Text style={styles.postEdited}>Edited</Text>}
        <Pressable
          onPress={() => onManage(post)}
          style={styles.iconButton}
          accessibilityLabel={post.author.id === currentUserId ? "Manage post" : "Post options"}
        >
          <Ionicons name="ellipsis-horizontal" size={18} color={c.muted} />
        </Pressable>
      </View>

      {!!post.caption && <Text style={styles.postCaption}>{renderMentions(post.caption, onViewProfile)}</Text>}

      {post.kind === "JOB" && (post.details?.company || post.details?.jobLocation || post.details?.salary || post.details?.applyUrl) && (
        <View style={styles.jobCard}>
          <View style={styles.jobRow}>
            <Ionicons name="briefcase-outline" size={16} color={c.mint} />
            <Text style={styles.jobTitle}>{post.details?.company || "Opportunity"}</Text>
            {!!post.details?.jobType && <View style={styles.kindBadge}><Text style={styles.kindText}>{post.details.jobType}</Text></View>}
          </View>
          {(post.details?.jobLocation || post.details?.salary) && (
            <Text style={styles.jobMeta}>
              {[post.details?.jobLocation, post.details?.salary].filter(Boolean).join(" · ")}
            </Text>
          )}
          {!!post.details?.applyUrl && (
            <Pressable onPress={() => openExternal(post.details?.applyUrl)} style={styles.applyBtn}>
              <Text style={styles.applyBtnText}>Apply now</Text>
              <Ionicons name="open-outline" size={14} color="#fff" />
            </Pressable>
          )}
        </View>
      )}

      {!!post.details?.occasion && (
      <View style={styles.occasionBadge}>
        <Ionicons name="calendar-outline" size={14} color={c.mint} />
        <Text style={styles.occasionText}>
          {post.details.occasion}{post.details.occasionDate ? ` · ${post.details.occasionDate}` : ""}
        </Text>
      </View>
      )}
      {post.status === "SCHEDULED" && post.scheduledAt && (
        <View style={styles.scheduledBadge}>
          <Ionicons name="time-outline" size={14} color={c.orange} />
          <Text style={styles.scheduledText}>
            Scheduled for {new Date(post.scheduledAt).toLocaleString()}
          </Text>
        </View>
      )}

      {mediaUri && post.mediaType === "IMAGE" && <MediaImage uri={mediaUri} style={styles.postImage} />}
      {mediaUri && post.mediaType === "VIDEO" && <VideoPlayer uri={mediaUri} height={290} lazy isActive={isVideoActive} />}
      {mediaUri && post.mediaType === "DOCUMENT" && (
        <Pressable onPress={() => openExternal(`${mediaUri}?download=1`)} style={styles.docCard}>
          <View style={styles.docIcon}><Ionicons name="document-text-outline" size={22} color={c.mint} /></View>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={styles.docTitle}>{post.fileName || "Attached document"}</Text>
            <Text style={styles.docSub}>{post.mediaSize ? formatBytes(post.mediaSize) : "Tap to open or download"}</Text>
          </View>
          <Ionicons name="download-outline" size={20} color={c.orange} />
        </Pressable>
      )}

      {!!post.details?.tags?.length && (
        <View style={styles.tags}>
          {post.details.tags.slice(0, 3).map((tag) => <Text key={tag} style={styles.tag}>#{tag.replace(/^#/, "")}</Text>)}
        </View>
      )}

      {post.status !== "SCHEDULED" && (
        <View style={styles.postActions}>
          <Pressable onPress={() => onAction(post, "like")} style={styles.action}>
            <Ionicons name={post.liked ? "heart" : "heart-outline"} size={20} color={post.liked ? c.orange : c.muted} />
            <Text style={[styles.actionCount, post.liked && { color: c.orange }]}>{post.likeCount}</Text>
          </Pressable>
          <Pressable onPress={() => onComment(post.id)} style={styles.action}>
            <Ionicons name="chatbubble-ellipses-outline" size={19} color={c.muted} />
            <Text style={styles.actionCount}>{post.commentCount}</Text>
          </Pressable>
          <Pressable onPress={() => onShare(post)} style={styles.action}>
            <Ionicons name="paper-plane-outline" size={19} color={c.muted} />
          </Pressable>
          <View style={{ flex: 1 }} />
          <Pressable onPress={() => onAction(post, "bookmark")} style={styles.action}>
            <Ionicons name={post.bookmarked ? "bookmark" : "bookmark-outline"} size={19} color={post.bookmarked ? c.mint : c.muted} />
          </Pressable>
        </View>
      )}
    </View>
  );
}

function ExploreScreen({
  query,
  onQuery,
  users,
  posts,
  currentUserId,
  loading,
  onAction,
  onComment,
  onShare,
  onManage,
  onMessageUser,
  onViewProfile,
}: {
  query: string;
  onQuery: (value: string) => void;
  users: SearchUser[];
  posts: Post[];
  currentUserId: string;
  loading: boolean;
  onAction: (post: Post, action: "like" | "bookmark") => void;
  onComment: (postId: string) => void;
  onShare: (post: Post) => void;
  onManage: (post: Post) => void;
  onMessageUser: (person: SearchUser) => void;
  onViewProfile: (person: SearchUser) => void;
}) {
  const videos = useVisibleVideoId();
  return (
    <FlatList
      style={styles.secondaryScreen}
      contentContainerStyle={styles.secondaryContent}
      keyboardShouldPersistTaps="handled"
      data={query.trim() ? posts : []}
      keyExtractor={(item) => item.id}
      viewabilityConfig={videos.viewabilityConfig}
      onViewableItemsChanged={videos.onViewableItemsChanged}
      renderItem={({ item }) => (
        <PostCard
          post={item}
          currentUserId={currentUserId}
          isVideoActive={videos.visibleVideoId === item.id}
          onAction={onAction}
          onComment={onComment}
          onShare={onShare}
          onManage={onManage}
          onViewProfile={onViewProfile}
        />
      )}
      ListHeaderComponent={
        <>
          <Text style={styles.eyebrow}>FIND YOUR PEOPLE</Text>
          <Text style={styles.screenTitle}>Explore Postrr</Text>
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={18} color={c.muted} />
            <TextInput value={query} onChangeText={onQuery} placeholder="People, ideas, jobs, topics…" placeholderTextColor="#737b8a" style={styles.searchInput} returnKeyType="search" />
          </View>
          {query.trim().length < 1 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIcon}><Ionicons name="compass-outline" color={c.orange} size={25} /></View>
              <Text style={styles.emptyTitle}>Curiosity looks good on you</Text>
              <Text style={styles.emptyCopy}>Search names, posts, jobs, or files — and message anyone directly.</Text>
            </View>
          ) : (
            <>
              {loading && <ActivityIndicator color={c.orange} style={{ marginVertical: 12 }} />}
              {users.length > 0 && (
                <>
                  <Text style={styles.sectionEyebrow}>PEOPLE</Text>
                  {users.map((person) => (
                    <View key={person.id} style={styles.personRow}>
                      <Pressable onPress={() => onViewProfile(person)}>
                        <Avatar user={{ name: person.name, username: person.username, image: person.image }} size={41} />
                      </Pressable>
                      <Pressable onPress={() => onViewProfile(person)} style={{ flex: 1 }}>
                        <Text style={styles.authorName}>{person.name || person.username}</Text>
                        <Text style={styles.handle}>@{person.username}</Text>
                      </Pressable>
                      <Pressable onPress={() => onViewProfile(person)} style={styles.profileChip}>
                        <Ionicons name="person-circle-outline" size={14} color={c.ink} />
                        <Text style={styles.profileChipText}>Profile</Text>
                      </Pressable>
                      <Pressable onPress={() => onMessageUser(person)} style={styles.msgChip}>
                        <Ionicons name="chatbubble-outline" size={14} color="#fff" />
                        <Text style={styles.msgChipText}>Chat</Text>
                      </Pressable>
                    </View>
                  ))}
                </>
              )}
            </>
          )}
        </>
      }
      ListEmptyComponent={
        query.trim().length > 0 && !loading && users.length === 0 && posts.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Nothing here yet</Text>
            <Text style={styles.emptyCopy}>Try another name or phrase.</Text>
          </View>
        ) : null
      }
      showsVerticalScrollIndicator={false}
    />
  );
}

function AlertsScreen({
  items,
  loading,
  onOpen,
}: {
  items: NotificationItem[];
  loading: boolean;
  onOpen: (item: NotificationItem) => void;
}) {
  return (
    <ScrollView style={styles.secondaryScreen} contentContainerStyle={styles.secondaryContent}>
      <Text style={styles.eyebrow}>STAY IN THE LOOP</Text>
      <Text style={styles.screenTitle}>Your notifications</Text>
      {loading ? (
        <View style={styles.dataLoading}><ActivityIndicator color={c.orange} /><Text style={styles.muted}>Loading notifications…</Text></View>
      ) : items.length === 0 ? (
        <View style={styles.emptyCard}>
          <View style={styles.emptyIcon}><Ionicons name="notifications-outline" color={c.orange} size={25} /></View>
          <Text style={styles.emptyTitle}>All caught up</Text>
          <Text style={styles.emptyCopy}>New likes, replies, messages, and follows will appear here.</Text>
        </View>
      ) : (
        items.map((item) => (
          <Pressable key={item.id} onPress={() => onOpen(item)} style={styles.alertRow}>
            <Avatar user={{ name: item.actor?.name, username: item.actor?.username, image: item.actor?.image }} size={40} />
            <View style={{ flex: 1 }}>
              <Text style={styles.alertTitle}>
                <Text style={{ fontWeight: "800" }}>{item.actor?.name || `@${item.actor?.username || "Someone"}`}</Text>
                {` ${item.type.toLowerCase().replaceAll("_", " ")} `}
                <Text style={{ color: c.orange }}>on Postrr</Text>
              </Text>
              <Text style={styles.handle}>{relative(item.createdAt)} ago</Text>
            </View>
            {!item.readAt && <View style={styles.alertUnread} />}
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}

function SavedScreen({
  posts,
  loading,
  currentUserId,
  onAction,
  onComment,
  onShare,
  onManage,
  onViewProfile,
}: {
  posts: Post[];
  loading: boolean;
  currentUserId: string;
  onAction: (post: Post, action: "like" | "bookmark") => void;
  onComment: (postId: string) => void;
  onShare: (post: Post) => void;
  onManage: (post: Post) => void;
  onViewProfile: (person: SearchUser) => void;
}) {
  const videos = useVisibleVideoId();
  return (
    <FlatList
      data={posts}
      keyExtractor={(item) => item.id}
      viewabilityConfig={videos.viewabilityConfig}
      onViewableItemsChanged={videos.onViewableItemsChanged}
      renderItem={({ item }) => (
        <PostCard
          post={item}
          currentUserId={currentUserId}
          isVideoActive={videos.visibleVideoId === item.id}
          onAction={onAction}
          onComment={onComment}
          onShare={onShare}
          onManage={onManage}
          onViewProfile={onViewProfile}
        />
      )}
      contentContainerStyle={styles.secondaryContent}
      ListHeaderComponent={
        <>
          <Text style={styles.eyebrow}>KEEP THE GOOD ONES</Text>
          <Text style={styles.screenTitle}>Saved posts</Text>
        </>
      }
      ListEmptyComponent={
        loading
          ? <View style={styles.dataLoading}><ActivityIndicator color={c.orange} /><Text style={styles.muted}>Loading saved posts…</Text></View>
          : <View style={styles.emptyCard}>
              <View style={styles.emptyIcon}><Ionicons name="bookmark-outline" color={c.orange} size={25} /></View>
              <Text style={styles.emptyTitle}>Your reading list starts here</Text>
              <Text style={styles.emptyCopy}>Save posts from your feed and come back when you have a minute.</Text>
            </View>
      }
      showsVerticalScrollIndicator={false}
    />
  );
}

function ScheduledPostsScreen({
  posts,
  loading,
  currentUserId,
  onManage,
  onViewProfile,
}: {
  posts: Post[];
  loading: boolean;
  currentUserId: string;
  onManage: (post: Post) => void;
  onViewProfile: (person: SearchUser) => void;
}) {
  return (
    <FlatList
      data={posts}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => (
        <PostCard
          post={item}
          currentUserId={currentUserId}
          onAction={() => {}}
          onComment={() => {}}
          onShare={() => {}}
          onManage={onManage}
          onViewProfile={onViewProfile}
        />
      )}
      contentContainerStyle={styles.secondaryContent}
      ListHeaderComponent={
        <>
          <Text style={styles.eyebrow}>COMING UP</Text>
          <Text style={styles.screenTitle}>Scheduled posts</Text>
        </>
      }
      ListEmptyComponent={
        loading
          ? <View style={styles.dataLoading}><ActivityIndicator color={c.orange} /><Text style={styles.muted}>Loading scheduled posts…</Text></View>
          : <View style={styles.emptyCard}>
              <View style={styles.emptyIcon}><Ionicons name="time-outline" color={c.orange} size={25} /></View>
              <Text style={styles.emptyTitle}>Nothing scheduled</Text>
              <Text style={styles.emptyCopy}>Choose a future date and time while creating a post.</Text>
            </View>
      }
      showsVerticalScrollIndicator={false}
    />
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg },
  center: { alignItems: "center", justifyContent: "center" },
  topbar: { height: 58, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: c.line },
  brandInline: { flexDirection: "row", alignItems: "center", gap: 8 },
  tinyIcon: { width: 26, height: 26, borderRadius: 8 },
  topBrand: { color: c.ink, fontSize: 21, fontWeight: "800", letterSpacing: -1 },
  liveDot: { marginLeft: 2, width: 6, height: 6, borderRadius: 3, backgroundColor: c.mint },
  topActions: { flexDirection: "row", alignItems: "center", gap: 13 },
  iconButton: { height: 34, width: 34, borderRadius: 12, borderWidth: 1, borderColor: c.line, backgroundColor: "rgba(255,255,255,.035)", alignItems: "center", justifyContent: "center" },
  notificationDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.orange, position: "absolute", top: 6, right: 6 },
  feedContent: { paddingHorizontal: 16, paddingBottom: 18 },
  hero: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingTop: 22, paddingBottom: 18 },
  eyebrow: { color: c.mint, fontSize: 9, letterSpacing: 2.2, fontWeight: "800", marginBottom: 7 },
  heroTitle: { color: c.ink, fontSize: 28, fontWeight: "800", letterSpacing: -0.9 },
  createPill: { flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: c.orange, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 1 },
  createPillText: { color: "white", fontSize: 12, fontWeight: "700" },
  storyRail: { alignItems: "flex-start", gap: 13, paddingBottom: 18 },
  storyItem: { alignItems: "center", width: 64, gap: 6 },
  storyRing: { padding: 2.5, borderWidth: 2, borderColor: c.orange },
  avatarRing: { alignItems: "center", justifyContent: "center", backgroundColor: c.surface2 },
  avatarFallback: { alignItems: "center", justifyContent: "center", backgroundColor: "#292533" },
  avatarLetters: { color: "#f8d6c9", fontSize: 14, fontWeight: "700" },
  storyName: { color: c.muted, fontSize: 9, maxWidth: 64 },
  yourStory: { width: 60, height: 60, borderRadius: 30, backgroundColor: c.surface2, borderWidth: 1, borderStyle: "dashed", borderColor: c.orange, alignItems: "center", justifyContent: "center" },
  storyHint: { height: 60, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 13, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: "rgba(255,255,255,.025)" },
  storyHintText: { color: c.muted, fontSize: 11 },
  filterRail: { gap: 7, paddingBottom: 15 },
  filterChip: { borderRadius: 99, borderWidth: 1, borderColor: c.line, backgroundColor: "rgba(255,255,255,.025)", paddingVertical: 8, paddingHorizontal: 14 },
  filterChipActive: { borderColor: "rgba(255,100,46,.46)", backgroundColor: "rgba(255,100,46,.14)" },
  filterText: { color: c.muted, fontSize: 11, fontWeight: "600" },
  filterTextActive: { color: c.ink },
  feedLabel: { flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 11 },
  feedLabelLine: { height: 1, flex: 1, backgroundColor: c.line },
  feedLabelText: { color: "#7f8796", fontSize: 9, letterSpacing: 1.6, fontWeight: "700" },
  postCard: { backgroundColor: "rgba(20,21,30,.94)", borderRadius: 21, borderWidth: 1, borderColor: c.line, marginBottom: 12, overflow: "hidden", padding: 15 },
  postHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  postIdentity: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  authorName: { color: c.ink, fontWeight: "700", fontSize: 13, maxWidth: 170 },
  handle: { color: c.muted, fontSize: 10, marginTop: 3 },
  postEdited: { color: c.muted, fontSize: 9, marginRight: 2 },
  dotSep: { color: "#596171" },
  kindBadge: { backgroundColor: "rgba(155,119,245,.13)", paddingHorizontal: 7, paddingVertical: 3, borderRadius: 99 },
  kindText: { color: "#c3aaff", fontSize: 8, textTransform: "capitalize", fontWeight: "700" },
  postCaption: { color: "#e8e7e5", fontSize: 13, lineHeight: 20, marginTop: 13, marginBottom: 4 },
  occasionBadge: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, marginTop: 9, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 99, backgroundColor: "rgba(71,221,176,.1)" },
  occasionText: { color: c.mint, fontSize: 10, fontWeight: "600" },
  scheduledBadge: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, marginTop: 8, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 99, backgroundColor: "rgba(255,100,46,.12)" },
  scheduledText: { color: c.orange, fontSize: 10, fontWeight: "600" },
  postImage: { width: "100%", height: 240, borderRadius: 15, marginTop: 11, backgroundColor: c.surface2 },
  jobCard: { marginTop: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: "rgba(71,221,176,0.22)", backgroundColor: "rgba(71,221,176,0.06)", gap: 6 },
  jobRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  jobTitle: { color: c.ink, fontSize: 13, fontWeight: "800", flex: 1 },
  jobMeta: { color: c.muted, fontSize: 11 },
  applyBtn: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: c.orange, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7, marginTop: 4 },
  applyBtnText: { color: "#fff", fontSize: 11, fontWeight: "700" },
  docCard: { marginTop: 11, flexDirection: "row", alignItems: "center", gap: 11, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface2 },
  docIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: "rgba(71,221,176,0.12)", alignItems: "center", justifyContent: "center" },
  docTitle: { color: c.ink, fontSize: 13, fontWeight: "700" },
  docSub: { color: c.muted, fontSize: 10, marginTop: 2 },
  tags: { flexDirection: "row", gap: 8, marginTop: 8 },
  tag: { color: c.mint, fontSize: 11 },
  postActions: { flexDirection: "row", alignItems: "center", gap: 19, marginTop: 12, paddingTop: 11, borderTopColor: "rgba(255,255,255,.055)", borderTopWidth: 1 },
  action: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 25 },
  actionCount: { color: c.muted, fontSize: 10, fontWeight: "600" },
  loading: { alignItems: "center", gap: 11, paddingVertical: 42 },
  dataLoading: { minHeight: 150, alignItems: "center", justifyContent: "center", gap: 12, padding: 20 },
  startupBrand: { alignItems: "center" },
  startupLogo: { width: 92, height: 92, borderRadius: 25 },
  startupName: { color: c.ink, fontSize: 32, fontWeight: "900", letterSpacing: -1.5, marginTop: 15 },
  startupTagline: { color: c.muted, fontSize: 12, marginTop: 6 },
  startupSpinner: { position: "absolute", bottom: 52 },
  muted: { color: c.muted, fontSize: 12 },
  emptyCard: { marginTop: 15, backgroundColor: c.surface, borderRadius: 22, borderWidth: 1, borderColor: c.line, padding: 25, alignItems: "center" },
  emptyIcon: { width: 52, height: 52, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,100,46,.12)", marginBottom: 13 },
  emptyTitle: { color: c.ink, fontSize: 17, fontWeight: "700" },
  emptyCopy: { color: c.muted, fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 7, maxWidth: 250 },
  emptyButton: { backgroundColor: c.orange, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10, marginTop: 16 },
  emptyButtonText: { color: "white", fontWeight: "700", fontSize: 11 },
  errorCard: { flexDirection: "row", alignItems: "center", gap: 9, padding: 13, backgroundColor: "rgba(255,100,46,.08)", borderColor: "rgba(255,100,46,.2)", borderWidth: 1, borderRadius: 14, marginBottom: 12 },
  errorCardText: { color: "#ffc1b7", fontSize: 11, flex: 1 },
  bottomBar: { height: 58, borderTopWidth: 1, borderColor: c.line, backgroundColor: "rgba(14,15,22,.98)", flexDirection: "row", justifyContent: "space-around", alignItems: "center" },
  navItem: { width: 62, height: 54, alignItems: "center", justifyContent: "center", gap: 2 },
  navIconWrap: { width: 37, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 11 },
  navIconActive: { backgroundColor: "rgba(255,100,46,.12)" },
  navCreate: { width: 39, height: 36, borderRadius: 13, backgroundColor: c.orange, marginTop: -14, shadowColor: c.orange, shadowOpacity: 0.28, shadowRadius: 11, elevation: 6 },
  navLabel: { color: "#747c8d", fontSize: 9, fontWeight: "600" },
  navLabelActive: { color: c.orange },
  screenContent: { flexGrow: 1, padding: 21, paddingTop: 27, paddingBottom: 110 },
  profileScroll: { flex: 1 },
  screenTitle: { color: c.ink, fontSize: 27, lineHeight: 34, fontWeight: "800", letterSpacing: -0.6, marginBottom: 18 },
  composer: { padding: 16, backgroundColor: c.surface, borderRadius: 21, borderColor: c.line, borderWidth: 1 },
  profileCard: { marginTop: 8, alignItems: "center", padding: 24, backgroundColor: c.surface, borderRadius: 22, borderWidth: 1, borderColor: c.line },
  profileName: { color: c.ink, fontWeight: "800", fontSize: 20, marginTop: 13 },
  profileHandle: { color: c.muted, fontSize: 12, marginTop: 3 },
  profileDivider: { width: "100%", height: 1, backgroundColor: c.line, marginVertical: 17 },
  profileCopy: { color: c.muted, fontSize: 12 },
  profileBio: { color: c.ink, fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 10 },
  profileHobbies: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 10 },
  profileHobby: { color: c.mint, fontSize: 9, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 99, backgroundColor: "rgba(71,221,176,.1)" },
  profileLink: { color: c.orange, fontSize: 10, marginTop: 8 },
  logout: { flexDirection: "row", gap: 8, alignItems: "center", alignSelf: "center", padding: 15, marginTop: 10 },
  logoutText: { color: "#ff847a", fontWeight: "600", fontSize: 12 },
  savedLink: { width: "100%", flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 13, paddingHorizontal: 13, marginTop: 11, borderWidth: 1, borderColor: c.line, borderRadius: 13, backgroundColor: c.surface },
  savedLinkText: { color: c.ink, fontWeight: "600", fontSize: 12, flex: 1 },
  detailBack: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 4, marginBottom: 14 },
  detailBackText: { color: c.ink, fontSize: 13, fontWeight: "600" },
  detailError: { color: "#ff9388", fontSize: 12, textAlign: "center", margin: 14 },
  reasonBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,.65)" },
  reasonSheet: { padding: 20, paddingBottom: 30, backgroundColor: c.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, borderColor: c.line },
  reasonTitle: { color: c.ink, fontSize: 17, fontWeight: "800" },
  reasonHint: { color: c.muted, fontSize: 11, marginTop: 4, marginBottom: 12 },
  reasonOption: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: c.line },
  reasonOptionText: { color: c.ink, fontSize: 13 },
  reasonCancel: { alignItems: "center", paddingVertical: 13, marginTop: 7, backgroundColor: c.surface, borderRadius: 12 },
  reasonCancelText: { color: c.ink, fontSize: 13, fontWeight: "700" },
  secondaryScreen: { flex: 1 },
  secondaryContent: { padding: 19, paddingTop: 25, paddingBottom: 20 },
  searchBox: { minHeight: 48, borderRadius: 15, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 15 },
  searchInput: { color: c.ink, fontSize: 13, flex: 1, paddingVertical: 10 },
  sectionEyebrow: { color: c.muted, fontSize: 9, letterSpacing: 1.7, fontWeight: "800", marginTop: 9, marginBottom: 9 },
  personRow: { minHeight: 62, backgroundColor: c.surface, borderRadius: 15, borderWidth: 1, borderColor: c.line, padding: 10, flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 },
  profileChip: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 10, borderWidth: 1, borderColor: c.line, paddingHorizontal: 8, paddingVertical: 7 },
  profileChipText: { color: c.ink, fontSize: 10, fontWeight: "600" },
  msgChip: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: c.orange, borderRadius: 10, paddingHorizontal: 11, paddingVertical: 7 },
  msgChipText: { color: "#fff", fontSize: 11, fontWeight: "700" },
  alertRow: { minHeight: 70, backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.line, padding: 12, flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 },
  alertTitle: { color: c.ink, fontSize: 11, lineHeight: 17 },
  alertUnread: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.orange },
  toast: { position: "absolute", bottom: 90, left: 17, right: 17, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#20232b", borderColor: c.line, borderWidth: 1, borderRadius: 14, padding: 13 },
  toastText: { color: c.ink, fontSize: 12, flex: 1 },
  storyOverlay: { flex: 1, backgroundColor: "#06060b", paddingHorizontal: 16 },
  storyProgressRail: { flexDirection: "row", gap: 4, paddingTop: 7 },
  storyProgressTrack: { flex: 1, height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,.24)", overflow: "hidden" },
  storyProgressFill: { height: 3, borderRadius: 2, backgroundColor: "#fff" },
  storyHeader: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12 },
  storyStage: { flex: 1, justifyContent: "center", alignItems: "center", gap: 16 },
  storyMedia: { width: "100%", height: "72%", borderRadius: 18 },
  storyCaption: { color: c.ink, fontSize: 15, textAlign: "center", paddingHorizontal: 12 },
  storyTapZone: { position: "absolute", top: 0, bottom: 0, width: "22%" },
  storyTapLeft: { left: 0 },
  storyTapRight: { right: 0 },
  storyActions: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 22, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,.12)", paddingHorizontal: 5 },
  storyAction: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 6 },
  storyActionText: { color: "#fff", fontSize: 11, fontWeight: "700" },
  editBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,.72)" },
  editSheet: { maxHeight: "88%", paddingHorizontal: 20, paddingTop: 18, paddingBottom: 24, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: c.bg },
  editHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  editTitle: { color: c.ink, fontSize: 18, fontWeight: "800" },
  editCaption: { minHeight: 130, padding: 13, borderRadius: 14, borderWidth: 1, borderColor: c.line, color: c.ink, backgroundColor: c.surface, fontSize: 14, lineHeight: 20, textAlignVertical: "top" },
  editJobFields: { gap: 9, marginTop: 12 },
  editInput: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: c.line, color: c.ink, backgroundColor: c.surface, fontSize: 13 },
  editSave: { minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: c.orange, marginTop: 16 },
  editSaveText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  loginWrap: { flex: 1, paddingHorizontal: 28, paddingTop: 68, paddingBottom: 24 },
  loginLogo: { width: 72, height: 72, borderRadius: 20 },
  brand: { color: c.ink, fontSize: 31, fontWeight: "900", letterSpacing: -1.5, marginTop: 14 },
  loginTitle: { color: c.ink, fontSize: 39, lineHeight: 45, fontWeight: "800", letterSpacing: -1.4, marginTop: 52 },
  loginCopy: { color: c.muted, fontSize: 14, marginTop: 13 },
  loginSpacer: { flex: 1 },
  googleButton: { height: 53, borderRadius: 15, backgroundColor: "#f5f3ee", alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 10 },
  googleText: { color: "#14151b", fontSize: 13, fontWeight: "700" },
  legal: { color: "#707888", fontSize: 10, textAlign: "center", lineHeight: 16, marginTop: 14 },
  apiHint: { color: "#424957", fontSize: 9, textAlign: "center", marginTop: 15 },
  errorText: { color: "#ff9388", fontSize: 11, textAlign: "center", marginBottom: 12 },
});
