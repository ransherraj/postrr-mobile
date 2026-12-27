import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  Share,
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

type CallView = {
  id: string;
  type: "VOICE" | "VIDEO";
  status: "RINGING" | "ACTIVE" | "ENDED";
  initiatorId: string;
  participants: Array<{
    userId: string;
    status: "RINGING" | "ACCEPTED" | "DECLINED" | "LEFT";
    user: SearchUser;
  }>;
};

export function ChatScreen({
  token,
  user,
  initialPeer,
  onClearInitialPeer,
  initialConversationId,
  onClearInitialConversation,
  onViewProfile,
}: {
  token: string;
  user: User;
  initialPeer?: SearchUser | null;
  onClearInitialPeer?: () => void;
  initialConversationId?: string | null;
  onClearInitialConversation?: () => void;
  onViewProfile: (person: SearchUser) => void;
}) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversationsLoaded, setConversationsLoaded] = useState(false);
  const [archiveMode, setArchiveMode] = useState(false);
  const [active, setActive] = useState<ConversationSummary | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [groupMode, setGroupMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchUsers, setSearchUsers] = useState<SearchUser[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<SearchUser[]>([]);
  const [groupTitle, setGroupTitle] = useState("");
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [groupInvites, setGroupInvites] = useState<Array<{ id: string; title: string | null; members: SearchUser[] }>>([]);
  const [inviteActionId, setInviteActionId] = useState<string | null>(null);
  const [memberSheetVisible, setMemberSheetVisible] = useState(false);
  const [groupMembers, setGroupMembers] = useState<Array<SearchUser & { role: string; status: string; isBlockedByViewer: boolean }>>([]);
  const [groupIsAdmin, setGroupIsAdmin] = useState(false);
  const [addMemberMode, setAddMemberMode] = useState(false);
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [memberSearchUsers, setMemberSearchUsers] = useState<SearchUser[]>([]);
  const [memberSearchLoading, setMemberSearchLoading] = useState(false);
  const [callView, setCallView] = useState<CallView | null>(null);
  const [callSheetVisible, setCallSheetVisible] = useState(false);
  const [callBusy, setCallBusy] = useState(false);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const activeConversationId = useRef<string | null>(null);
  const lastMessageId = useRef<string | undefined>(undefined);

  const loadConversations = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await api<{ items: ConversationSummary[] }>(`/api/conversations${archiveMode ? "?archived=1" : ""}`, token);
      setConversations(data.items || []);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load chats");
    } finally {
      setLoading(false);
      setRefreshing(false);
      setConversationsLoaded(true);
    }
  }, [archiveMode, token]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (!initialConversationId || !conversationsLoaded) return;
    const conversation = conversations.find((item) => item.id === initialConversationId);
    if (conversation) setActive(conversation);
    onClearInitialConversation?.();
  }, [initialConversationId, conversations, conversationsLoaded, onClearInitialConversation]);

  const loadGroupInvites = useCallback(async () => {
    try {
      const data = await api<{ items: Array<{ id: string; title: string | null; members: SearchUser[] }> }>("/api/me/group-invites", token);
      setGroupInvites(data.items || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load group invitations");
    }
  }, [token]);

  useEffect(() => {
    void loadGroupInvites();
  }, [loadGroupInvites]);

  const loadMessages = useCallback(async (convoId: string, initial = false) => {
    if (initial) setLoadingMessages(true);
    try {
      const data = await api<{ items: ChatMessage[] }>(`/api/conversations/${convoId}/messages`, token);
      if (activeConversationId.current !== convoId) return;
      setMessages(data.items || []);
      const newestId = data.items?.at(-1)?.id;
      if (initial || newestId !== lastMessageId.current) {
        lastMessageId.current = newestId;
        void api(`/api/conversations/${convoId}/read`, token, { method: "POST" })
          .catch((e: unknown) => console.warn("Could not mark conversation read", e));
      }
      setError("");
    } catch (e) {
      if (activeConversationId.current === convoId) setError(e instanceof Error ? e.message : "Could not load messages");
    } finally {
      if (initial && activeConversationId.current === convoId) setLoadingMessages(false);
    }
  }, [token]);

  useEffect(() => {
    activeConversationId.current = active?.id ?? null;
    if (!active) return;
    lastMessageId.current = undefined;
    void loadMessages(active.id, true);
    const timer = setInterval(() => {
      void loadMessages(active.id);
    }, 3000);
    return () => clearInterval(timer);
  }, [active, loadMessages]);

  const toggleGroupMember = (person: SearchUser) => {
    setSelectedMembers((current) =>
      current.some((member) => member.id === person.id)
        ? current.filter((member) => member.id !== person.id)
        : current.length < 39 ? [...current, person] : current,
    );
  };

  const createGroup = async () => {
    if (selectedMembers.length < 2 || creatingGroup) return;
    setCreatingGroup(true);
    setError("");
    try {
      const created = await api<{ id: string }>("/api/conversations", token, {
        method: "POST",
        body: JSON.stringify({
          type: "GROUP",
          memberIds: selectedMembers.map((member) => member.id),
          ...(groupTitle.trim() ? { title: groupTitle.trim() } : {}),
        }),
      });
      setActive({
        id: created.id,
        type: "GROUP",
        title: groupTitle.trim() || "Group chat",
        members: [{ id: user.id, name: user.name, username: user.username, image: user.image }, ...selectedMembers],
        lastMessage: null,
        unread: 0,
        updatedAt: new Date().toISOString(),
      });
      setMessages([]);
      setSearchOpen(false);
      setGroupMode(false);
      setGroupTitle("");
      setSelectedMembers([]);
      setSearchQuery("");
      setSearchUsers([]);
      await loadGroupInvites();
      void loadConversations();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create group");
    } finally {
      setCreatingGroup(false);
    }
  };

  const respondToInvite = async (id: string, action: "accept" | "decline") => {
    setInviteActionId(id);
    setError("");
    try {
      await api(`/api/group-invites/${id}`, token, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      await Promise.all([loadGroupInvites(), loadConversations()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update group invitation");
    } finally {
      setInviteActionId(null);
    }
  };

  const toggleArchive = async (conversation: ConversationSummary) => {
    try {
      await api(`/api/conversations/${conversation.id}/archive`, token, {
        method: "POST",
        body: JSON.stringify({ archived: !archiveMode }),
      });
      await loadConversations();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update archived chat");
    }
  };

  const loadGroupMembers = useCallback(async (conversationId: string) => {
    try {
      const data = await api<{
        isAdmin: boolean;
        members: Array<SearchUser & { role: string; status: string; isBlockedByViewer: boolean }>;
      }>(`/api/conversations/${conversationId}/members`, token);
      setGroupMembers(data.members || []);
      setGroupIsAdmin(data.isAdmin);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load group members");
    }
  }, [token]);

  useEffect(() => {
    if (!memberSheetVisible || !addMemberMode) return;
    const timer = setTimeout(() => {
      const query = memberSearchQuery.trim();
      if (query.length < 2) {
        setMemberSearchUsers([]);
        setMemberSearchLoading(false);
        return;
      }
      setMemberSearchLoading(true);
      api<{ users: SearchUser[] }>(`/api/search?q=${encodeURIComponent(query)}`, token)
        .then((data) => {
          const existingIds = new Set(groupMembers.map((member) => member.id));
          setMemberSearchUsers((data.users || []).filter((person) =>
            person.id !== user.id && !existingIds.has(person.id),
          ));
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not search people"))
        .finally(() => setMemberSearchLoading(false));
    }, 250);
    return () => clearTimeout(timer);
  }, [addMemberMode, groupMembers, memberSearchQuery, memberSheetVisible, token, user.id]);

  const inviteGroupMember = async (person: SearchUser) => {
    if (!active) return;
    try {
      await api(`/api/conversations/${active.id}/members`, token, {
        method: "POST",
        body: JSON.stringify({ memberIds: [person.id] }),
      });
      setMemberSearchUsers((current) => current.filter((member) => member.id !== person.id));
      setMemberSearchQuery("");
      await loadGroupMembers(active.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not invite group member");
    }
  };

  const removeGroupMember = async (memberId: string) => {
    if (!active) return;
    try {
      await api(`/api/conversations/${active.id}/members`, token, {
        method: "DELETE",
        body: JSON.stringify({ memberId }),
      });
      if (memberId === user.id) {
        setMemberSheetVisible(false);
        setActive(null);
        setMessages([]);
        await loadConversations();
      } else {
        await loadGroupMembers(active.id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove group member");
    }
  };

  const blockGroupMember = async (member: SearchUser & { role: string; status: string; isBlockedByViewer: boolean }) => {
    if (!member.username || !active) return;
    try {
      await api(`/api/users/${encodeURIComponent(member.username)}/block`, token, { method: "POST" });
      if (!member.isBlockedByViewer && groupIsAdmin && member.status === "ACCEPTED") {
        await removeGroupMember(member.id);
      } else {
        await loadGroupMembers(active.id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not block group member");
    }
  };

  const refreshCall = useCallback(async (conversationId: string) => {
    try {
      const data = await api<{ call: CallView | null }>(`/api/conversations/${conversationId}/calls`, token);
      setCallView(data.call);
      setCallSheetVisible(Boolean(data.call));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not check call status");
    }
  }, [token]);

  useEffect(() => {
    if (!active) {
      setCallView(null);
      setCallSheetVisible(false);
      return;
    }
    void refreshCall(active.id);
    const timer = setInterval(() => { void refreshCall(active.id); }, 3000);
    return () => clearInterval(timer);
  }, [active?.id, refreshCall]);

  const startCall = async (type: "VOICE" | "VIDEO") => {
    if (!active || callBusy) return;
    setCallBusy(true);
    setError("");
    try {
      const result = await api<{ call: CallView }>(`/api/conversations/${active.id}/calls`, token, {
        method: "POST",
        body: JSON.stringify({ type }),
      });
      setCallView(result.call);
      setCallSheetVisible(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start call");
    } finally {
      setCallBusy(false);
    }
  };

  const respondToCall = async (action: "accept" | "decline" | "end") => {
    if (!callView || callBusy) return;
    setCallBusy(true);
    try {
      await api(`/api/calls/${callView.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      await refreshCall(active!.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update call");
    } finally {
      setCallBusy(false);
    }
  };

  const startChatWith = useCallback(async (peer: SearchUser) => {
    setError("");
    try {
      const created = await api<{ id: string }>("/api/conversations", token, {
        method: "POST",
        body: JSON.stringify({ type: "DIRECT", memberIds: [peer.id] }),
      });
      setSearchOpen(false);
      setGroupMode(false);
      setSelectedMembers([]);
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
        setSearchLoading(false);
        return;
      }
      setSearchLoading(true);
      api<{ users: SearchUser[] }>(`/api/search?q=${encodeURIComponent(searchQuery.trim())}`, token)
        .then((d) => setSearchUsers((d.users || []).filter((u) => u.id !== user.id)))
        .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not search people"))
        .finally(() => setSearchLoading(false));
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

  const toggleMessageLike = async (message: ChatMessage) => {
    if (!active || message.id.startsWith("m_")) return;
    try {
      const result = await api<{ liked: boolean; likeCount: number }>(
        `/api/conversations/${active.id}/messages/${message.id}/like`,
        token,
        { method: "POST" },
      );
      setMessages((current) => current.map((item) =>
        item.id === message.id ? { ...item, liked: result.liked, likeCount: result.likeCount } : item,
      ));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not react to message");
    }
  };

  if (active) {
    const peer = active.type === "DIRECT" ? active.members.find((m) => m.id !== user.id) : null;
    const title = active.type === "GROUP" ? active.title || "Group chat" : peer?.name || peer?.username || "Chat";
    return (
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}>
        <View style={styles.threadHeader}>
          <Pressable onPress={() => { setActive(null); setMessages([]); void loadConversations(); void loadGroupInvites(); }} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={22} color={c.ink} />
          </Pressable>
          {active.type === "GROUP" ? (
            <View style={styles.groupAvatar}><Ionicons name="people" size={18} color={c.mint} /></View>
          ) : (
            <Pressable disabled={!peer?.username} onPress={() => peer && onViewProfile(peer)}>
              <ChatAvatar user={peer} size={36} />
            </Pressable>
          )}
          <Pressable
            disabled={active.type === "DIRECT" && !peer?.username}
            onPress={() => {
              if (active.type === "GROUP") {
                setMemberSheetVisible(true);
                setAddMemberMode(false);
                setError("");
                void loadGroupMembers(active.id);
              } else if (peer) {
                onViewProfile(peer);
              }
            }}
            style={styles.flex}
          >
            <Text numberOfLines={1} style={styles.threadTitle}>{title}</Text>
            <Text style={styles.threadSub}>{active.type === "GROUP" ? "View members" : peer?.username ? `@${peer.username}` : "Direct message"}</Text>
          </Pressable>
          <View style={styles.callActions}>
            <Pressable accessibilityLabel="Start voice call" disabled={callBusy} onPress={() => void startCall("VOICE")} style={styles.callButton}>
              <Ionicons name="call-outline" size={18} color={c.ink} />
            </Pressable>
            <Pressable accessibilityLabel="Start video call" disabled={callBusy} onPress={() => void startCall("VIDEO")} style={styles.callButton}>
              <Ionicons name="videocam-outline" size={19} color={c.ink} />
            </Pressable>
          </View>
        </View>
        <Modal
          visible={callSheetVisible && Boolean(callView)}
          transparent
          animationType="fade"
          onRequestClose={() => setCallSheetVisible(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.callSheet}>
              <View style={styles.callIcon}>
                <Ionicons name={callView?.type === "VIDEO" ? "videocam" : "call"} size={25} color={c.mint} />
              </View>
              <Text style={styles.callTitle}>{callView?.type === "VIDEO" ? "Video call" : "Voice call"}</Text>
              <Text style={styles.callStatus}>
                {callView?.status === "ACTIVE"
                  ? "Connected · signaling only"
                  : callView?.initiatorId === user.id ? "Calling…" : "Incoming call"}
              </Text>
              <Text style={styles.callParticipants}>
                {callView?.participants
                  .filter((participant) => participant.status === "ACCEPTED")
                  .map((participant) => participant.user?.name || participant.user?.username || "Member")
                  .join(", ")}
              </Text>
              <Text style={styles.callNotice}>Call controls and secure signaling are ready. Live audio/video requires a WebRTC media connection.</Text>
              <View style={styles.callControls}>
                {callView?.status === "RINGING" && callView.initiatorId !== user.id && (
                  <>
                    <Pressable disabled={callBusy} onPress={() => void respondToCall("decline")} style={styles.declineCallButton}>
                      <Ionicons name="close" size={19} color="#fff" />
                      <Text style={styles.callControlText}>Decline</Text>
                    </Pressable>
                    <Pressable disabled={callBusy} onPress={() => void respondToCall("accept")} style={styles.acceptCallButton}>
                      <Ionicons name="call" size={17} color="#fff" />
                      <Text style={styles.callControlText}>Accept</Text>
                    </Pressable>
                  </>
                )}
                {(callView?.status === "ACTIVE" || callView?.initiatorId === user.id) && (
                  <Pressable disabled={callBusy} onPress={() => void respondToCall("end")} style={styles.declineCallButton}>
                    <Ionicons name="call" size={17} color="#fff" />
                    <Text style={styles.callControlText}>End call</Text>
                  </Pressable>
                )}
              </View>
            </View>
          </View>
        </Modal>
        <Modal
          visible={memberSheetVisible}
          transparent
          animationType="slide"
          onRequestClose={() => setMemberSheetVisible(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.membersSheet}>
              <View style={styles.membersHeader}>
                <View>
                  <Text style={styles.membersTitle}>Group members</Text>
                  <Text style={styles.rowSub}>{groupMembers.length} members</Text>
                </View>
                <Pressable onPress={() => setMemberSheetVisible(false)} style={styles.backBtn}>
                  <Ionicons name="close" size={20} color={c.ink} />
                </Pressable>
              </View>
              {groupIsAdmin && (
                <Pressable
                  style={styles.addMembersButton}
                  onPress={() => {
                    setAddMemberMode((value) => !value);
                    setMemberSearchQuery("");
                    setMemberSearchUsers([]);
                  }}
                >
                  <Ionicons name={addMemberMode ? "close" : "person-add-outline"} size={16} color={c.mint} />
                  <Text style={styles.addMembersText}>{addMemberMode ? "Cancel adding members" : "Add members"}</Text>
                </Pressable>
              )}
              {addMemberMode && (
                <View>
                  <TextInput
                    value={memberSearchQuery}
                    onChangeText={setMemberSearchQuery}
                    placeholder="Search people to invite"
                    placeholderTextColor="#737b8a"
                    style={styles.groupTitleInput}
                    autoFocus
                  />
                  {memberSearchLoading && <ActivityIndicator color={c.orange} style={{ marginVertical: 7 }} />}
                  {memberSearchUsers.map((person) => (
                    <Pressable key={person.id} onPress={() => void inviteGroupMember(person)} style={styles.userRow}>
                      <ChatAvatar user={person} size={36} />
                      <View style={styles.flex}>
                        <Text style={styles.rowTitle}>{person.name || person.username}</Text>
                        <Text style={styles.rowSub}>@{person.username}</Text>
                      </View>
                      <Ionicons name="add-circle-outline" size={20} color={c.mint} />
                    </Pressable>
                  ))}
                </View>
              )}
              <FlatList
                data={groupMembers}
                keyExtractor={(member) => member.id}
                renderItem={({ item }) => (
                  <View style={styles.memberRow}>
                    <Pressable
                      disabled={!item.username}
                      onPress={() => onViewProfile(item)}
                      style={styles.memberIdentity}
                    >
                      <ChatAvatar user={item} size={38} />
                      <View style={styles.flex}>
                        <Text style={styles.rowTitle}>{item.name || item.username || "Member"}{item.id === user.id ? " (you)" : ""}</Text>
                        <Text style={styles.rowSub}>
                          {item.status === "PENDING" ? "Invitation pending" : `@${item.username || "unknown"} · ${item.role.toLowerCase()}`}
                        </Text>
                      </View>
                    </Pressable>
                    {(groupIsAdmin && item.id !== user.id && item.status === "ACCEPTED") && (
                      <Pressable
                        accessibilityLabel={`Remove ${item.name || item.username}`}
                        onPress={() => Alert.alert("Remove member?", `${item.name || item.username} will leave this group.`, [
                          { text: "Cancel", style: "cancel" },
                          { text: "Remove", style: "destructive", onPress: () => { void removeGroupMember(item.id); } },
                        ])}
                        style={styles.memberAction}
                      >
                        <Ionicons name="person-remove-outline" size={17} color={c.orange} />
                      </Pressable>
                    )}
                    {item.id !== user.id && item.status === "ACCEPTED" && (
                      <Pressable
                        accessibilityLabel={`${item.isBlockedByViewer ? "Unblock" : "Block"} ${item.name || item.username}`}
                        onPress={() => Alert.alert(item.isBlockedByViewer ? "Unblock this user?" : "Block this user?", groupIsAdmin && !item.isBlockedByViewer
                          ? "They will be blocked and removed from this group."
                          : item.isBlockedByViewer ? "They will be able to interact with you again." : "They will be blocked from interacting with you.",
                        [
                          { text: "Cancel", style: "cancel" },
                          { text: item.isBlockedByViewer ? "Unblock" : "Block", style: item.isBlockedByViewer ? "default" : "destructive", onPress: () => { void blockGroupMember(item); } },
                        ])}
                        style={styles.memberAction}
                      >
                        <Ionicons name={item.isBlockedByViewer ? "checkmark-circle-outline" : "ban-outline"} size={17} color={c.muted} />
                      </Pressable>
                    )}
                    {item.id === user.id && (
                      <Pressable
                        accessibilityLabel="Leave group"
                        onPress={() => Alert.alert("Leave group?", "You will no longer see this group in your inbox.", [
                          { text: "Cancel", style: "cancel" },
                          { text: "Leave", style: "destructive", onPress: () => { void removeGroupMember(user.id); } },
                        ])}
                        style={styles.memberAction}
                      >
                        <Ionicons name="exit-outline" size={17} color={c.muted} />
                      </Pressable>
                    )}
                  </View>
                )}
                ListEmptyComponent={<Text style={styles.emptyText}>No members found.</Text>}
              />
            </View>
          </View>
        </Modal>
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
                  {!mine && active.type === "GROUP" && (
                    <Pressable
                      disabled={!item.sender?.username}
                      onPress={() => item.sender && onViewProfile(item.sender)}
                    >
                      <Text style={styles.senderName}>{item.sender?.name || item.sender?.username || "Group member"}</Text>
                    </Pressable>
                  )}
                  <Text style={[styles.bubbleText, mine && styles.bubbleTextMine, encrypted && { fontStyle: "italic", opacity: 0.75 }]}>{text}</Text>
                  <View style={styles.bubbleFooter}>
                    <Text style={[styles.bubbleTime, mine && { color: "rgba(255,255,255,0.75)" }]}>{relative(item.createdAt)}</Text>
                    <View style={styles.messageActions}>
                      <Pressable
                        accessibilityLabel={item.liked ? "Unlike message" : "Like message"}
                        disabled={item.id.startsWith("m_")}
                        onPress={() => void toggleMessageLike(item)}
                        style={styles.messageAction}
                      >
                        <Ionicons name={item.liked ? "heart" : "heart-outline"} size={14} color={item.liked ? c.orange : mine ? "#fff" : c.muted} />
                        {!!item.likeCount && <Text style={[styles.messageLikeCount, mine && styles.messageLikeCountMine]}>{item.likeCount}</Text>}
                      </Pressable>
                      <Pressable
                        accessibilityLabel="Share message"
                        disabled={encrypted}
                        onPress={() => void Share.share({ message: text }).catch((e) => setError(e instanceof Error ? e.message : "Could not share message"))}
                        style={[styles.messageAction, encrypted && { opacity: 0.4 }]}
                      >
                        <Ionicons name="paper-plane-outline" size={13} color={mine ? "#fff" : c.muted} />
                      </Pressable>
                    </View>
                  </View>
                </View>
              </View>
            );
          }}
          ListEmptyComponent={
            loadingMessages
              ? <ActivityIndicator color={c.orange} style={{ marginTop: 32 }} />
              : <Text style={styles.emptyText}>Say hi to start the conversation 👋</Text>
          }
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
          <Text style={styles.eyebrow}>{archiveMode ? "OUT OF SIGHT" : "MESSAGES"}</Text>
          <Text style={styles.screenTitle}>{archiveMode ? "Archived chats" : "Inbox"}</Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            accessibilityLabel={archiveMode ? "Show inbox" : "Show archived chats"}
            onPress={() => setArchiveMode((value) => !value)}
            style={styles.groupBtn}
          >
            <Ionicons name={archiveMode ? "chatbubbles-outline" : "archive-outline"} size={18} color={c.ink} />
          </Pressable>
          <Pressable
            accessibilityLabel="Start a group chat"
            onPress={() => {
              setSearchOpen(true);
              setGroupMode(true);
              setSelectedMembers([]);
              setError("");
            }}
            style={styles.groupBtn}
          >
            <Ionicons name="people-outline" size={18} color={c.ink} />
          </Pressable>
          <Pressable
            accessibilityLabel="Start a direct chat"
            onPress={() => {
              if (searchOpen && !groupMode) setSearchOpen(false);
              else {
                setSearchOpen(true);
                setGroupMode(false);
                setSelectedMembers([]);
              }
            }}
            style={styles.newChatBtn}
          >
            <Ionicons name={searchOpen && !groupMode ? "close" : "create-outline"} size={18} color="#fff" />
          </Pressable>
        </View>
      </View>

      {groupInvites.length > 0 && (
        <View style={styles.invitesWrap}>
          <Text style={styles.sectionLabel}>GROUP INVITATIONS</Text>
          {groupInvites.map((invite) => {
            const inviter = invite.members.find((member) => member.id !== user.id);
            return (
              <View key={invite.id} style={styles.inviteCard}>
                <View style={styles.groupAvatarSmall}><Ionicons name="people" size={16} color={c.mint} /></View>
                <View style={styles.flex}>
                  <Text style={styles.rowTitle}>{invite.title || "Group chat"}</Text>
                  <Text style={styles.rowSub}>Invited by {inviter?.name || `@${inviter?.username || "a member"}`}</Text>
                </View>
                <Pressable
                  onPress={() => void respondToInvite(invite.id, "decline")}
                  disabled={inviteActionId === invite.id}
                  style={styles.declineBtn}
                >
                  <Text style={styles.declineText}>Skip</Text>
                </Pressable>
                <Pressable
                  onPress={() => void respondToInvite(invite.id, "accept")}
                  disabled={inviteActionId === invite.id}
                  style={styles.acceptBtn}
                >
                  {inviteActionId === invite.id ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.acceptText}>Join</Text>}
                </Pressable>
              </View>
            );
          })}
        </View>
      )}

      {searchOpen && (
        <View style={styles.searchWrap}>
          <Text style={styles.sectionLabel}>{groupMode ? "NEW GROUP" : "NEW MESSAGE"}</Text>
          {groupMode && (
            <>
              <TextInput
                value={groupTitle}
                onChangeText={setGroupTitle}
                placeholder="Group name (optional)"
                placeholderTextColor="#737b8a"
                style={styles.groupTitleInput}
                maxLength={80}
              />
              <Text style={styles.selectionHint}>{selectedMembers.length} selected · choose at least 2 people</Text>
            </>
          )}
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
          {searchLoading && <ActivityIndicator color={c.orange} style={{ marginVertical: 10 }} />}
          {searchUsers.map((person) => {
            const selected = selectedMembers.some((member) => member.id === person.id);
            return <Pressable
              key={person.id}
              onPress={() => groupMode ? toggleGroupMember(person) : void startChatWith(person)}
              style={styles.userRow}
            >
              <ChatAvatar user={person} size={38} />
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{person.name || person.username}</Text>
                <Text style={styles.rowSub}>@{person.username}</Text>
              </View>
              {groupMode
                ? <Ionicons name={selected ? "checkmark-circle" : "ellipse-outline"} size={20} color={selected ? c.mint : c.muted} />
                : <Ionicons name="chatbubble-outline" size={17} color={c.orange} />}
            </Pressable>;
          })}
          {groupMode && (
            <Pressable
              onPress={() => void createGroup()}
              disabled={selectedMembers.length < 2 || creatingGroup}
              style={[styles.createGroupBtn, (selectedMembers.length < 2 || creatingGroup) && styles.disabled]}
            >
              {creatingGroup ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.createGroupText}>Create group</Text>}
            </Pressable>
          )}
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
            <View style={styles.convoRow}>
              <Pressable onPress={() => setActive(item)} style={styles.convoBody}>
                {item.type === "GROUP" ? (
                  <View style={styles.groupAvatar}><Ionicons name="people" size={19} color={c.mint} /></View>
                ) : <ChatAvatar user={peer} size={46} />}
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
              <Pressable
                accessibilityLabel={archiveMode ? "Unarchive chat" : "Archive chat"}
                onPress={() => Alert.alert(
                  archiveMode ? "Unarchive chat?" : "Archive chat?",
                  archiveMode ? "This chat will return to your inbox." : "You can find this chat in Archived chats.",
                  [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: archiveMode ? "Unarchive" : "Archive",
                      onPress: () => { void toggleArchive(item); },
                    },
                  ],
                )}
                style={styles.archiveAction}
              >
                <Ionicons name={archiveMode ? "archive" : "archive-outline"} size={17} color={c.muted} />
              </Pressable>
            </View>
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
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  newChatBtn: { width: 40, height: 40, borderRadius: 14, backgroundColor: c.orange, alignItems: "center", justifyContent: "center" },
  groupBtn: { width: 40, height: 40, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" },
  searchWrap: { paddingHorizontal: 19, paddingBottom: 10 },
  sectionLabel: { color: c.mint, fontSize: 9, letterSpacing: 1.6, fontWeight: "800", marginBottom: 8, marginTop: 2 },
  groupTitleInput: { minHeight: 43, borderRadius: 12, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, paddingHorizontal: 13, color: c.ink, fontSize: 13, marginBottom: 7 },
  selectionHint: { color: c.muted, fontSize: 10, marginBottom: 8 },
  invitesWrap: { paddingHorizontal: 16, paddingBottom: 5 },
  inviteCard: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.surface, borderRadius: 15, borderWidth: 1, borderColor: c.line, padding: 10, marginBottom: 7 },
  groupAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(71,221,176,.12)", alignItems: "center", justifyContent: "center" },
  groupAvatarSmall: { width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(71,221,176,.12)", alignItems: "center", justifyContent: "center" },
  acceptBtn: { minWidth: 46, height: 32, borderRadius: 10, backgroundColor: c.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 9 },
  acceptText: { color: "#fff", fontSize: 10, fontWeight: "700" },
  declineBtn: { paddingHorizontal: 4, paddingVertical: 7 },
  declineText: { color: c.muted, fontSize: 10 },
  createGroupBtn: { minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: c.orange, marginTop: 5 },
  createGroupText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  disabled: { opacity: 0.5 },
  searchBox: { minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  searchInput: { color: c.ink, fontSize: 13, flex: 1, paddingVertical: 8 },
  userRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: c.surface, borderRadius: 13, borderWidth: 1, borderColor: c.line, padding: 10, marginBottom: 6 },
  convoList: { paddingHorizontal: 16, paddingBottom: 18 },
  convoRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.surface, borderRadius: 17, borderWidth: 1, borderColor: c.line, padding: 12, marginBottom: 9 },
  convoBody: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  archiveAction: { width: 34, height: 38, alignItems: "center", justifyContent: "center" },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,.6)", justifyContent: "flex-end" },
  membersSheet: { backgroundColor: c.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 26, maxHeight: "88%" },
  membersHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  membersTitle: { color: c.ink, fontSize: 20, fontWeight: "800" },
  addMembersButton: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10 },
  addMembersText: { color: c.mint, fontSize: 13, fontWeight: "700" },
  memberRow: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: c.surface, borderRadius: 14, borderWidth: 1, borderColor: c.line, padding: 9, marginBottom: 7 },
  memberIdentity: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  memberAction: { width: 34, height: 38, alignItems: "center", justifyContent: "center" },
  callActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  callButton: { width: 36, height: 36, borderRadius: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" },
  callSheet: { margin: 22, borderRadius: 24, padding: 22, alignItems: "center", backgroundColor: c.bg, borderWidth: 1, borderColor: c.line },
  callIcon: { width: 58, height: 58, borderRadius: 29, backgroundColor: "rgba(71,221,176,.12)", alignItems: "center", justifyContent: "center", marginBottom: 12 },
  callTitle: { color: c.ink, fontSize: 21, fontWeight: "800" },
  callStatus: { color: c.mint, fontSize: 13, fontWeight: "700", marginTop: 6 },
  callParticipants: { color: c.ink, fontSize: 13, textAlign: "center", marginTop: 12 },
  callNotice: { color: c.muted, fontSize: 11, textAlign: "center", lineHeight: 17, marginTop: 12 },
  callControls: { flexDirection: "row", gap: 10, marginTop: 20 },
  declineCallButton: { minWidth: 105, height: 43, borderRadius: 22, backgroundColor: "#d74852", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 12 },
  acceptCallButton: { minWidth: 105, height: 43, borderRadius: 22, backgroundColor: "#259b72", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 12 },
  callControlText: { color: "#fff", fontSize: 12, fontWeight: "700" },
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
  msgList: { padding: 14, gap: 8, flexGrow: 1, justifyContent: "flex-end" },
  bubbleRow: { flexDirection: "row", justifyContent: "flex-start" },
  bubbleRowMine: { justifyContent: "flex-end" },
  bubble: { maxWidth: "80%", borderRadius: 16, paddingHorizontal: 13, paddingVertical: 9 },
  bubbleMine: { backgroundColor: c.orange, borderBottomRightRadius: 4 },
  bubbleOther: { backgroundColor: c.surface2, borderWidth: 1, borderColor: c.line, borderBottomLeftRadius: 4 },
  bubbleText: { color: c.ink, fontSize: 14, lineHeight: 19 },
  senderName: { color: c.mint, fontSize: 9, fontWeight: "700", marginBottom: 4 },
  bubbleTextMine: { color: "#fff" },
  bubbleTime: { color: c.muted, fontSize: 9, marginTop: 3, alignSelf: "flex-end" },
  bubbleFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 14, marginTop: 4 },
  messageActions: { flexDirection: "row", alignItems: "center", gap: 12 },
  messageAction: { minWidth: 20, minHeight: 22, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3 },
  messageLikeCount: { color: c.muted, fontSize: 9, fontWeight: "700" },
  messageLikeCountMine: { color: "rgba(255,255,255,0.8)" },
  composerBar: { flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 14, marginBottom: 5, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.surface },
  msgInput: { flex: 1, maxHeight: 110, backgroundColor: c.surface2, borderRadius: 20, borderWidth: 1, borderColor: c.line, color: c.ink, paddingHorizontal: 15, paddingVertical: 10, fontSize: 14 },
  sendBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.orange, alignItems: "center", justifyContent: "center" },
});
