import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api, ChatMessage, ConversationSummary, parseChatText, resolveMediaUrl, SearchUser, User } from "../api";
import { c } from "../theme";

function relative(date: string) {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h`;
  return `${Math.floor(mins / 1440)}d`;
}

function ChatAvatar({ user, size = 44 }: { user?: { name?: string | null; username?: string | null; image?: string | null } | null; size?: number }) {
  const uri = resolveMediaUrl(user?.image);
  const label = (user?.name || user?.username || "P").trim()[0]?.toUpperCase() || "P";
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.surface2 }} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: "#292533", alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#f8d6c9", fontSize: size * 0.36, fontWeight: "700" }}>{label}</Text>
    </View>
  );
}

export function ChatScreen({
  token,
  user,
  initialPeer,
  onClearInitialPeer,
}: {
  token: string;
  user: User;
  initialPeer?: SearchUser | null;
  onClearInitialPeer?: () => void;
}) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [active, setActive] = useState<ConversationSummary | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchUsers, setSearchUsers] = useState<SearchUser[]>([]);
  const listRef = useRef<FlatList<ChatMessage>>(null);

  const loadConversations = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await api<{ items: ConversationSummary[] }>("/api/conversations", token);
      setConversations(data.items || []);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load chats");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  const loadMessages = useCallback(async (convoId: string) => {
    try {
      const data = await api<{ items: ChatMessage[] }>(`/api/conversations/${convoId}/messages`, token);
      setMessages((data.items || []).slice().reverse());
      api(`/api/conversations/${convoId}/read`, token, { method: "POST" }).catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load messages");
    }
  }, [token]);

  useEffect(() => {
    if (!active) return;
    void loadMessages(active.id);
    const timer = setInterval(() => {
      void loadMessages(active.id);
    }, 3000);
    return () => clearInterval(timer);
  }, [active, loadMessages]);

  const startChatWith = useCallback(async (peer: SearchUser) => {
    setError("");
    try {
      const created = await api<{ id: string }>("/api/conversations", token, {
        method: "POST",
        body: JSON.stringify({ type: "DIRECT", memberIds: [peer.id] }),
      });
      setSearchOpen(false);
      setSearchQuery("");
      setSearchUsers([]);
      const convo: ConversationSummary = {
        id: created.id,
        type: "DIRECT",
        title: null,
        members: [{ id: user.id, name: user.name, username: user.username, image: user.image }, peer],
        lastMessage: null,
        unread: 0,
        updatedAt: new Date().toISOString(),
      };
      setActive(convo);
      void loadConversations();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start chat");
    }
  }, [token, user, loadConversations]);

  useEffect(() => {
    if (!initialPeer) return;
    void startChatWith(initialPeer);
    onClearInitialPeer?.();
  }, [initialPeer, startChatWith, onClearInitialPeer]);

  useEffect(() => {
    if (!searchOpen) return;
    const t = setTimeout(() => {
      if (!searchQuery.trim()) {
        setSearchUsers([]);
        return;
      }
      api<{ users: SearchUser[] }>(`/api/search?q=${encodeURIComponent(searchQuery.trim())}`, token)
        .then((d) => setSearchUsers((d.users || []).filter((u) => u.id !== user.id)))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [searchOpen, searchQuery, token, user.id]);

  const send = async () => {
    if (!active || !draft.trim() || sending) return;
    const text = draft.trim();
    const clientId = `m_${Date.now()}`;
    const envelope = JSON.stringify({ v: 2, text, clientId });
    const optimistic: ChatMessage = {
      id: clientId,
      conversationId: active.id,
      senderId: user.id,
      body: envelope,
      createdAt: new Date().toISOString(),
    };
    setDraft("");
    setMessages((prev) => [...prev, optimistic]);
    setSending(true);
    try {
      const saved = await api<ChatMessage>(`/api/conversations/${active.id}/messages`, token, {
        method: "POST",
        body: JSON.stringify({ body: envelope }),
      });
      setMessages((prev) => prev.map((m) => (m.id === clientId ? saved : m)));
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
    } catch (e) {
      setMessages((prev) => prev.filter((m) => m.id !== clientId));
      setDraft(text);
      setError(e instanceof Error ? e.message : "Could not send message");
    } finally {
      setSending(false);
    }
  };

  if (active) {
    const peer = active.type === "DIRECT" ? active.members.find((m) => m.id !== user.id) : null;
    const title = active.type === "GROUP" ? active.title || "Group chat" : peer?.name || peer?.username || "Chat";
    return (
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}>
        <View style={styles.threadHeader}>
          <Pressable onPress={() => { setActive(null); setMessages([]); void loadConversations(); }} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={22} color={c.ink} />
          </Pressable>
          <ChatAvatar user={peer} size={36} />
          <View style={styles.flex}>
            <Text numberOfLines={1} style={styles.threadTitle}>{title}</Text>
            <Text style={styles.threadSub}>{peer?.username ? `@${peer.username}` : `${active.members.length} members`}</Text>
          </View>
        </View>
        {!!error && <Text style={styles.errorBanner}>{error}</Text>}
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.msgList}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          renderItem={({ item }) => {
            const mine = item.senderId === user.id;
            const { text, encrypted } = parseChatText(item.body);
            return (
              <View style={[styles.bubbleRow, mine && styles.bubbleRowMine]}>
                <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleOther]}>
                  <Text style={[styles.bubbleText, mine && styles.bubbleTextMine, encrypted && { fontStyle: "italic", opacity: 0.75 }]}>{text}</Text>
                  <Text style={[styles.bubbleTime, mine && { color: "rgba(255,255,255,0.75)" }]}>{relative(item.createdAt)}</Text>
                </View>
              </View>
            );
          }}
          ListEmptyComponent={<Text style={styles.emptyText}>Say hi to start the conversation 👋</Text>}
        />
        <View style={styles.composerBar}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Message…"
            placeholderTextColor="#737b8a"
            style={styles.msgInput}
            multiline
            maxLength={4000}
          />
          <Pressable onPress={() => void send()} disabled={!draft.trim() || sending} style={[styles.sendBtn, (!draft.trim() || sending) && { opacity: 0.45 }]}>
            {sending ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="send" size={16} color="#fff" />}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    );
  }

  return (
    <View style={styles.flex}>
      <View style={styles.listHeader}>
        <View>
          <Text style={styles.eyebrow}>MESSAGES</Text>
          <Text style={styles.screenTitle}>Your chats</Text>
        </View>
        <Pressable onPress={() => setSearchOpen((v) => !v)} style={styles.newChatBtn}>
          <Ionicons name={searchOpen ? "close" : "create-outline"} size={18} color="#fff" />
        </Pressable>
      </View>

      {searchOpen && (
        <View style={styles.searchWrap}>
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={17} color={c.muted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Find someone to message…"
              placeholderTextColor="#737b8a"
              style={styles.searchInput}
              autoFocus
            />
          </View>
          {searchUsers.map((person) => (
            <Pressable key={person.id} onPress={() => void startChatWith(person)} style={styles.userRow}>
              <ChatAvatar user={person} size={38} />
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{person.name || person.username}</Text>
                <Text style={styles.rowSub}>@{person.username}</Text>
              </View>
              <Ionicons name="chatbubble-outline" size={17} color={c.orange} />
            </Pressable>
          ))}
        </View>
      )}

      {!!error && <Text style={styles.errorBanner}>{error}</Text>}

      <FlatList
        data={conversations}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadConversations(true)} tintColor={c.orange} />}
        contentContainerStyle={styles.convoList}
        renderItem={({ item }) => {
          const peer = item.type === "DIRECT" ? item.members.find((m) => m.id !== user.id) : null;
          const title = item.type === "GROUP" ? item.title || "Group chat" : peer?.name || peer?.username || "Chat";
          return (
            <Pressable onPress={() => setActive(item)} style={styles.convoRow}>
              <ChatAvatar user={peer} size={46} />
              <View style={styles.flex}>
                <View style={styles.convoTop}>
                  <Text numberOfLines={1} style={styles.rowTitle}>{title}</Text>
                  <Text style={styles.convoTime}>{relative(item.lastMessage?.createdAt || item.updatedAt)}</Text>
                </View>
                <View style={styles.convoTop}>
                  <Text numberOfLines={1} style={[styles.rowSub, item.unread > 0 && { color: c.ink, fontWeight: "600" }]}>
                    {item.lastMessage?.body || "Tap to start chatting"}
                  </Text>
                  {item.unread > 0 && (
                    <View style={styles.unreadBadge}>
                      <Text style={styles.unreadText}>{item.unread > 99 ? "99+" : item.unread}</Text>
                    </View>
                  )}
                </View>
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={c.orange} style={{ marginTop: 40 }} />
          ) : (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIcon}>
                <Ionicons name="chatbubbles-outline" color={c.orange} size={26} />
              </View>
              <Text style={styles.emptyTitle}>No chats yet</Text>
              <Text style={styles.emptyCopy}>Tap the compose button above to message anyone on Postrr.</Text>
            </View>
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  eyebrow: { color: c.mint, fontSize: 9, letterSpacing: 2.2, fontWeight: "800", marginBottom: 5 },
  screenTitle: { color: c.ink, fontSize: 27, fontWeight: "800", letterSpacing: -0.6 },
  listHeader: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingHorizontal: 19, paddingTop: 22, paddingBottom: 14 },
  newChatBtn: { width: 40, height: 40, borderRadius: 14, backgroundColor: c.orange, alignItems: "center", justifyContent: "center" },
  searchWrap: { paddingHorizontal: 19, paddingBottom: 10 },
  searchBox: { minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  searchInput: { color: c.ink, fontSize: 13, flex: 1, paddingVertical: 8 },
  userRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: c.surface, borderRadius: 13, borderWidth: 1, borderColor: c.line, padding: 10, marginBottom: 6 },
  convoList: { paddingHorizontal: 16, paddingBottom: 18 },
  convoRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.surface, borderRadius: 17, borderWidth: 1, borderColor: c.line, padding: 12, marginBottom: 9 },
  convoTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  rowTitle: { color: c.ink, fontSize: 14, fontWeight: "700", flexShrink: 1 },
  rowSub: { color: c.muted, fontSize: 12, marginTop: 3, flex: 1 },
  convoTime: { color: c.muted, fontSize: 10 },
  unreadBadge: { backgroundColor: c.orange, borderRadius: 10, minWidth: 20, height: 20, paddingHorizontal: 5, alignItems: "center", justifyContent: "center" },
  unreadText: { color: "#fff", fontSize: 10, fontWeight: "800" },
  errorBanner: { color: "#ff9388", fontSize: 11, paddingHorizontal: 19, paddingBottom: 8 },
  emptyCard: { marginTop: 24, marginHorizontal: 4, backgroundColor: c.surface, borderRadius: 22, borderWidth: 1, borderColor: c.line, padding: 28, alignItems: "center" },
  emptyIcon: { width: 54, height: 54, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,100,46,.12)", marginBottom: 13 },
  emptyTitle: { color: c.ink, fontSize: 17, fontWeight: "700" },
  emptyCopy: { color: c.muted, fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 7, maxWidth: 240 },
  emptyText: { color: c.muted, fontSize: 12, textAlign: "center", marginTop: 40 },
  threadHeader: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.line, backgroundColor: c.surface },
  backBtn: { padding: 4 },
  threadTitle: { color: c.ink, fontSize: 15, fontWeight: "800" },
  threadSub: { color: c.muted, fontSize: 11 },
  msgList: { padding: 14, gap: 8, flexGrow: 1 },
  bubbleRow: { flexDirection: "row", justifyContent: "flex-start" },
  bubbleRowMine: { justifyContent: "flex-end" },
  bubble: { maxWidth: "80%", borderRadius: 16, paddingHorizontal: 13, paddingVertical: 9 },
  bubbleMine: { backgroundColor: c.orange, borderBottomRightRadius: 4 },
  bubbleOther: { backgroundColor: c.surface2, borderWidth: 1, borderColor: c.line, borderBottomLeftRadius: 4 },
  bubbleText: { color: c.ink, fontSize: 14, lineHeight: 19 },
  bubbleTextMine: { color: "#fff" },
  bubbleTime: { color: c.muted, fontSize: 9, marginTop: 3, alignSelf: "flex-end" },
  composerBar: { flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.surface },
  msgInput: { flex: 1, maxHeight: 110, backgroundColor: c.surface2, borderRadius: 20, borderWidth: 1, borderColor: c.line, color: c.ink, paddingHorizontal: 15, paddingVertical: 10, fontSize: 14 },
  sendBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.orange, alignItems: "center", justifyContent: "center" },
});
