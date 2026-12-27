import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { api, CommentItem, resolveMediaUrl } from "../api";
import { c } from "../theme";

function relative(date: string) {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h`;
  return `${Math.floor(mins / 1440)}d`;
}

export function CommentsModal({
  visible,
  postId,
  token,
  onClose,
  onCommentAdded,
}: {
  visible: boolean;
  postId: string | null;
  token: string;
  onClose: () => void;
  onCommentAdded: (postId: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<CommentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!postId) return;
    setLoading(true);
    setError("");
    try {
      const data = await api<{ items: CommentItem[] }>(`/api/posts/${postId}/comments`, token);
      setItems(data.items || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load comments");
    } finally {
      setLoading(false);
    }
  }, [postId, token]);

  useEffect(() => {
    if (visible && postId) void load();
    else {
      setItems([]);
      setBody("");
      setError("");
    }
  }, [visible, postId, load]);

  const send = async () => {
    if (!postId || !body.trim() || sending) return;
    setSending(true);
    setError("");
    try {
      const created = await api<CommentItem>(`/api/posts/${postId}/comments`, token, {
        method: "POST",
        body: JSON.stringify({ body: body.trim() }),
      });
      setItems((prev) => [...prev, { ...created, replies: [] }]);
      setBody("");
      onCommentAdded(postId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send comment");
    } finally {
      setSending(false);
    }
  };

  const renderComment = (item: CommentItem, depth = 0) => {
    const uri = resolveMediaUrl(item.author?.image);
    return (
      <View key={item.id} style={[styles.commentWrap, depth > 0 && { marginLeft: 28 }]}>
        <View style={styles.commentRow}>
          {uri ? (
            <Image source={{ uri }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback]}>
              <Text style={styles.avatarText}>{(item.author?.name || item.author?.username || "P")[0]?.toUpperCase()}</Text>
            </View>
          )}
          <View style={styles.commentBubble}>
            <View style={styles.commentMeta}>
              <Text style={styles.author}>{item.author?.name || item.author?.username || "Member"}</Text>
              <Text style={styles.time}>{relative(item.createdAt)}</Text>
            </View>
            <Text style={styles.commentBody}>{item.body}</Text>
          </View>
        </View>
        {item.replies?.map((reply) => renderComment(reply, depth + 1))}
      </View>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={0}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom + 8, 16) }]}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>Comments</Text>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={c.ink} />
            </Pressable>
          </View>
          {!!error && <Text style={styles.errorText}>{error}</Text>}
          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator color={c.orange} />
            </View>
          ) : (
            <FlatList
              style={styles.commentList}
              data={items}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => renderComment(item)}
              contentContainerStyle={styles.list}
              keyboardShouldPersistTaps="always"
              keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
              ListEmptyComponent={<Text style={styles.empty}>No comments yet. Start the conversation.</Text>}
            />
          )}
          <View style={styles.inputRow}>
            <TextInput
              value={body}
              onChangeText={setBody}
              placeholder="Write a comment…"
              placeholderTextColor="#737b8a"
              style={styles.input}
              maxLength={2000}
              returnKeyType="send"
              onSubmitEditing={() => { void send(); }}
              editable={!sending}
            />
            <Pressable onPress={() => void send()} disabled={!body.trim() || sending} style={[styles.sendBtn, (!body.trim() || sending) && { opacity: 0.45 }]}>
              {sending ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="arrow-up" size={18} color="#fff" />}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)" },
  sheet: {
    backgroundColor: c.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: c.line,
    height: "78%",
    maxHeight: "85%",
    minHeight: 260,
  },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.2)", alignSelf: "center", marginTop: 10 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.line },
  title: { color: c.ink, fontSize: 16, fontWeight: "800" },
  closeBtn: { padding: 4 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 40 },
  list: { padding: 16, gap: 12 },
  commentList: { flex: 1 },
  empty: { color: c.muted, fontSize: 12, textAlign: "center", paddingVertical: 32 },
  errorText: { color: "#ff9388", fontSize: 11, paddingHorizontal: 18, paddingTop: 8 },
  commentWrap: { gap: 8 },
  commentRow: { flexDirection: "row", gap: 9, alignItems: "flex-start" },
  avatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: c.surface2 },
  avatarFallback: { alignItems: "center", justifyContent: "center", backgroundColor: "#292533" },
  avatarText: { color: "#f8d6c9", fontSize: 12, fontWeight: "700" },
  commentBubble: { flex: 1, backgroundColor: c.surface2, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 },
  commentMeta: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 3 },
  author: { color: c.ink, fontSize: 12, fontWeight: "700" },
  time: { color: c.muted, fontSize: 10 },
  commentBody: { color: "#e8e7e5", fontSize: 13, lineHeight: 18 },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 14, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.line },
  input: { flex: 1, minHeight: 42, backgroundColor: "#202331", borderRadius: 21, borderWidth: 1, borderColor: "rgba(71,221,176,.32)", color: c.ink, paddingHorizontal: 15, paddingVertical: 10, fontSize: 14 },
  sendBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.orange, alignItems: "center", justifyContent: "center", shadowColor: c.orange, shadowOpacity: 0.22, shadowRadius: 7, elevation: 3 },
});
