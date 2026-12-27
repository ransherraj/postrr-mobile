import { useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { Ionicons } from "@expo/vector-icons";
import {
  api,
  formatBytes,
  MAX_MEDIA_BYTES,
  PickedFile,
  Post,
  PostDetails,
  PostKind,
  uploadMedia,
  User,
} from "../api";
import { c } from "../theme";
import { VideoPlayer } from "./VideoPlayer";

const KINDS: { id: PostKind; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: "POST", label: "Post", icon: "document-text-outline" },
  { id: "PHOTO", label: "Photo", icon: "image-outline" },
  { id: "REEL", label: "Reel", icon: "film-outline" },
  { id: "STORY", label: "Story", icon: "sparkles-outline" },
  { id: "JOB", label: "Job", icon: "briefcase-outline" },
  { id: "FILE", label: "File", icon: "attach-outline" },
];

export function CreateScreen({
  token,
  user,
  initialKind = "POST",
  onPublished,
}: {
  token: string;
  user: User;
  initialKind?: PostKind;
  onPublished: (post: Post) => void;
}) {
  const [kind, setKind] = useState<PostKind>(initialKind);
  const [caption, setCaption] = useState("");
  const [file, setFile] = useState<PickedFile | null>(null);
  const [imageFilter, setImageFilter] = useState<"none" | "warm" | "mono" | "cool" | "vintage">("none");
  const [company, setCompany] = useState("");
  const [jobLocation, setJobLocation] = useState("");
  const [jobType, setJobType] = useState("");
  const [salary, setSalary] = useState("");
  const [applyUrl, setApplyUrl] = useState("");
  const [occasion, setOccasion] = useState("");
  const [occasionDate, setOccasionDate] = useState("");
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleDate, setScheduleDate] = useState("");
  const [scheduleTime, setScheduleTime] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pickImageOrVideo = async (mode: "image" | "video" | "any", fromCamera = false) => {
    setError("");
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError(`Allow ${fromCamera ? "camera" : "media library"} permission to continue.`);
      return;
    }
    const mediaTypes: ImagePicker.MediaType[] =
      mode === "image" ? ["images"] : mode === "video" ? ["videos"] : ["images", "videos"];
    const result = fromCamera
      ? await ImagePicker.launchCameraAsync({ mediaTypes, quality: 0.85, videoMaxDuration: 180 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes, quality: 0.85 });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const isVideo = asset.type === "video" || (asset.mimeType?.startsWith("video/") ?? false);
    const localSize = new File(asset.uri).size;
    const size = localSize > 0 ? localSize : asset.fileSize || 0;
    if (size > MAX_MEDIA_BYTES) {
      setError("Selected file exceeds 100 MB limit.");
      return;
    }
    const ext = isVideo ? "mp4" : "jpg";
    setFile({
      uri: asset.uri,
      name: asset.fileName || `postrr-${Date.now()}.${ext}`,
      mimeType: asset.mimeType || (isVideo ? "video/mp4" : "image/jpeg"),
      size,
      kind: isVideo ? "VIDEO" : "IMAGE",
    });
    setImageFilter("none");
  };

  const pickDocument = async () => {
    setError("");
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
      type: [
        "application/pdf",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-powerpoint",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "text/plain",
        "text/csv",
        "application/zip",
        "*/*",
      ],
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const size = asset.size || 0;
    if (size > MAX_MEDIA_BYTES) {
      setError("Selected file exceeds 100 MB limit.");
      return;
    }
    setFile({
      uri: asset.uri,
      name: asset.name || `document-${Date.now()}`,
      mimeType: asset.mimeType || "application/octet-stream",
      size,
      kind: "DOCUMENT",
    });
  };

  const publish = async () => {
    const cleanCaption = caption.trim() || (kind === "STORY" ? "New story" : kind === "FILE" && file ? file.name : "");
    if (!cleanCaption) {
      setError("Write a caption first.");
      return;
    }
    if (kind === "REEL" && (!file || file.kind !== "VIDEO")) {
      setError("Pick a video (up to 100 MB) for your Reel.");
      return;
    }
    if (kind === "PHOTO" && (!file || file.kind !== "IMAGE")) {
      setError("Pick a photo to publish.");
      return;
    }
    if (kind === "FILE" && !file) {
      setError("Pick a document (PDF, Word, Excel, etc.) to share.");
      return;
    }
    if (applyUrl.trim() && !/^https?:\/\//i.test(applyUrl.trim())) {
      setError("Apply URL must start with http:// or https://");
      return;
    }
    if (occasionDate.trim()) {
      const date = new Date(`${occasionDate.trim()}T00:00:00.000Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(occasionDate.trim()) ||
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== occasionDate.trim()
      ) {
        setError("Enter the occasion date as YYYY-MM-DD.");
        return;
      }
    }
    let scheduledAt: string | undefined;
    if (scheduleEnabled) {
      const localDateTime = new Date(`${scheduleDate.trim()}T${scheduleTime.trim()}:00`);
      const [year, month, day] = scheduleDate.trim().split("-").map(Number);
      const [hour, minute] = scheduleTime.trim().split(":").map(Number);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(scheduleDate.trim()) ||
        !/^\d{2}:\d{2}$/.test(scheduleTime.trim()) ||
        Number.isNaN(localDateTime.getTime()) ||
        localDateTime.getFullYear() !== year ||
        localDateTime.getMonth() !== month - 1 ||
        localDateTime.getDate() !== day ||
        localDateTime.getHours() !== hour ||
        localDateTime.getMinutes() !== minute ||
        localDateTime.getTime() <= Date.now()
      ) {
        setError("Choose a future date and time in your device’s local timezone.");
        return;
      }
      scheduledAt = localDateTime.toISOString();
    }

    setBusy(true);
    setError("");
    try {
      let uploadId: string | undefined;
      if (file) {
        setProgress(0.05);
        const uploaded = await uploadMedia(token, file, kind === "FILE" || file.kind === "DOCUMENT", setProgress);
        if (file.kind === "IMAGE" && imageFilter !== "none") {
          await api("/api/uploads/filter", token, {
            method: "POST",
            body: JSON.stringify({ uploadId: uploaded.uploadId, filter: imageFilter }),
          });
        }
        uploadId = uploaded.uploadId;
      }
      const details: PostDetails = {
        ...(kind === "JOB"
          ? {
              ...(company.trim() ? { company: company.trim() } : {}),
              ...(jobLocation.trim() ? { jobLocation: jobLocation.trim() } : {}),
              ...(jobType.trim() ? { jobType: jobType.trim() } : {}),
              ...(salary.trim() ? { salary: salary.trim() } : {}),
              ...(applyUrl.trim() ? { applyUrl: applyUrl.trim() } : {}),
            }
          : {}),
        ...(occasion.trim() ? { occasion: occasion.trim() } : {}),
        ...(occasionDate.trim() ? { occasionDate: occasionDate.trim() } : {}),
      };
      const created = await api<Post>("/api/posts", token, {
        method: "POST",
        body: JSON.stringify({
          kind,
          caption: cleanCaption,
          ...(uploadId ? { uploadId } : {}),
          ...(Object.keys(details).length ? { details } : {}),
          ...(scheduledAt ? { scheduledAt } : {}),
        }),
      });
      setCaption("");
      setFile(null);
      setImageFilter("none");
      setCompany("");
      setJobLocation("");
      setJobType("");
      setSalary("");
      setApplyUrl("");
      setOccasion("");
      setOccasionDate("");
      setScheduleEnabled(false);
      setScheduleDate("");
      setScheduleTime("");
      setProgress(null);
      onPublished(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not publish");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text style={styles.eyebrow}>MAKE SOMETHING</Text>
        <Text style={styles.screenTitle}>Share on Postrr.</Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.kindRail}>
          {KINDS.map((item) => (
            <Pressable
              key={item.id}
              onPress={() => { setKind(item.id); setError(""); }}
              style={[styles.kindChip, kind === item.id && styles.kindChipActive]}
            >
              <Ionicons name={item.icon} size={15} color={kind === item.id ? "#fff" : c.muted} />
              <Text style={[styles.kindLabel, kind === item.id && { color: "#fff" }]}>{item.label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={styles.card}>
          <TextInput
            value={caption}
            onChangeText={setCaption}
            multiline
            placeholder={
              kind === "JOB"
                ? "Describe the role, stack, and how to apply…"
                : kind === "STORY"
                  ? "Add a short note to your 24h story…"
                  : kind === "FILE"
                    ? "Describe this document…"
                    : "What’s on your mind?"
            }
            placeholderTextColor="#777f90"
            style={styles.input}
            maxLength={4000}
            textAlignVertical="top"
          />

          {kind === "JOB" && (
            <View style={styles.jobFields}>
              <TextInput value={company} onChangeText={setCompany} placeholder="Company name" placeholderTextColor="#737b8a" style={styles.fieldInput} />
              <TextInput value={jobLocation} onChangeText={setJobLocation} placeholder="Location (e.g. Remote, Delhi)" placeholderTextColor="#737b8a" style={styles.fieldInput} />
              <TextInput value={jobType} onChangeText={setJobType} placeholder="Type (Full-time, Internship…)" placeholderTextColor="#737b8a" style={styles.fieldInput} />
              <TextInput value={salary} onChangeText={setSalary} placeholder="Salary / stipend (optional)" placeholderTextColor="#737b8a" style={styles.fieldInput} />
              <TextInput value={applyUrl} onChangeText={setApplyUrl} placeholder="Apply URL (https://…)" placeholderTextColor="#737b8a" autoCapitalize="none" style={styles.fieldInput} />
            </View>
          )}
          <View style={styles.occasionFields}>
            <TextInput
              value={occasion}
              onChangeText={setOccasion}
              placeholder="Celebration or occasion (optional)"
              placeholderTextColor="#737b8a"
              style={styles.fieldInput}
              maxLength={80}
            />
            <TextInput
              value={occasionDate}
              onChangeText={setOccasionDate}
              placeholder="Occasion date (YYYY-MM-DD)"
              placeholderTextColor="#737b8a"
              style={styles.fieldInput}
              maxLength={10}
              keyboardType="numbers-and-punctuation"
            />
          </View>

          {file && (
            <View style={styles.previewWrap}>
              <View style={styles.previewHead}>
                <Text numberOfLines={1} style={styles.previewName}>{file.name}</Text>
                <Text style={styles.previewSize}>{formatBytes(file.size)}</Text>
                <Pressable onPress={() => { setFile(null); setImageFilter("none"); }}>
                  <Ionicons name="close-circle" size={20} color="#ff847a" />
                </Pressable>
              </View>
              {file.kind === "IMAGE" && (
                <View>
                  <Image source={{ uri: file.uri }} style={styles.previewImg} resizeMode="cover" />
                  {imageFilter !== "none" && (
                    <View
                      pointerEvents="none"
                      style={[
                        styles.filterOverlay,
                        imageFilter === "warm" ? styles.warmOverlay
                          : imageFilter === "cool" ? styles.coolOverlay
                          : imageFilter === "vintage" ? styles.vintageOverlay
                          : styles.monoOverlay,
                      ]}
                    />
                  )}
                </View>
              )}
              {file.kind === "VIDEO" && <VideoPlayer uri={file.uri} height={220} />}
              {file.kind === "DOCUMENT" && (
                <View style={styles.docPreview}>
                  <Ionicons name="document-outline" size={26} color={c.mint} />
                  <View style={styles.flex}>
                    <Text numberOfLines={1} style={styles.docName}>{file.name}</Text>
                    <Text style={styles.docMeta}>{file.mimeType} · {formatBytes(file.size)}</Text>
                  </View>
                </View>
              )}
            </View>
          )}
          {file?.kind === "IMAGE" && (
            <View style={styles.filtersWrap}>
              <Text style={styles.filtersLabel}>PHOTO FILTER</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChoices}>
                {([
                  ["none", "Original"],
                  ["warm", "Warm"],
                  ["mono", "Mono"],
                  ["cool", "Cool"],
                  ["vintage", "Vintage"],
                ] as const).map(([value, label]) => (
                  <Pressable
                    key={value}
                    onPress={() => setImageFilter(value)}
                    style={[styles.filterChoice, imageFilter === value && styles.filterChoiceSelected]}
                  >
                    <Text style={[styles.filterChoiceText, imageFilter === value && styles.filterChoiceTextSelected]}>{label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}

          <View style={styles.pickRow}>
            {(kind === "POST" || kind === "PHOTO" || kind === "STORY") && (
              <>
                <Pressable onPress={() => void pickImageOrVideo("image")} style={styles.pickBtn}>
                  <Ionicons name="image-outline" size={16} color={c.ink} />
                  <Text style={styles.pickText}>Photo</Text>
                </Pressable>
                <Pressable onPress={() => void pickImageOrVideo("image", true)} style={styles.pickBtn}>
                  <Ionicons name="camera-outline" size={16} color={c.ink} />
                  <Text style={styles.pickText}>Camera</Text>
                </Pressable>
              </>
            )}
            {(kind === "POST" || kind === "REEL" || kind === "STORY") && (
              <Pressable onPress={() => void pickImageOrVideo("video")} style={styles.pickBtn}>
                <Ionicons name="videocam-outline" size={16} color={c.ink} />
                <Text style={styles.pickText}>Video (≤100 MB)</Text>
              </Pressable>
            )}
            {(kind === "FILE" || kind === "JOB" || kind === "POST") && (
              <Pressable onPress={() => void pickDocument()} style={styles.pickBtn}>
                <Ionicons name="document-attach-outline" size={16} color={c.mint} />
                <Text style={[styles.pickText, { color: c.mint }]}>PDF / Doc</Text>
              </Pressable>
            )}
          </View>

          <View style={styles.scheduleWrap}>
            <Pressable onPress={() => setScheduleEnabled((value) => !value)} style={styles.scheduleToggle}>
              <Ionicons name={scheduleEnabled ? "checkbox" : "square-outline"} size={18} color={scheduleEnabled ? c.mint : c.muted} />
              <Text style={styles.scheduleToggleText}>Schedule publication</Text>
            </Pressable>
            {scheduleEnabled && (
              <>
                <TextInput
                  value={scheduleDate}
                  onChangeText={setScheduleDate}
                  placeholder="Publish date (YYYY-MM-DD)"
                  placeholderTextColor="#737b8a"
                  style={styles.fieldInput}
                  maxLength={10}
                  keyboardType="numbers-and-punctuation"
                />
                <TextInput
                  value={scheduleTime}
                  onChangeText={setScheduleTime}
                  placeholder="Publish time (HH:MM, 24-hour)"
                  placeholderTextColor="#737b8a"
                  style={styles.fieldInput}
                  maxLength={5}
                  keyboardType="numbers-and-punctuation"
                />
                <Text style={styles.scheduleHint}>Uses your device’s local timezone.</Text>
              </>
            )}
          </View>

          {progress !== null && (
            <View style={styles.progressWrap}>
              <View style={[styles.progressBar, { width: `${Math.round(progress * 100)}%` }]} />
              <Text style={styles.progressText}>Uploading {Math.round(progress * 100)}%…</Text>
            </View>
          )}

          {!!error && <Text style={styles.errorText}>{error}</Text>}

          <View style={styles.footer}>
            <Text style={styles.charCount}>{caption.length} / 4000 · {user.username ? `@${user.username}` : ""}</Text>
            <Pressable onPress={() => void publish()} disabled={busy} style={[styles.publishBtn, busy && { opacity: 0.55 }]}>
              {busy ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <>
                  <Text style={styles.publishText}>{scheduleEnabled ? "Schedule" : "Publish"} {kind === "POST" ? "" : kind.toLowerCase()}</Text>
                  <Ionicons name="arrow-up" size={16} color="#fff" />
                </>
              )}
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 19, paddingTop: 22, paddingBottom: 30 },
  eyebrow: { color: c.mint, fontSize: 9, letterSpacing: 2.2, fontWeight: "800", marginBottom: 6 },
  screenTitle: { color: c.ink, fontSize: 27, fontWeight: "800", letterSpacing: -0.6, marginBottom: 14 },
  kindRail: { gap: 8, paddingBottom: 14 },
  kindChip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 99, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface },
  kindChipActive: { backgroundColor: c.orange, borderColor: c.orange },
  kindLabel: { color: c.muted, fontSize: 12, fontWeight: "700" },
  card: { backgroundColor: c.surface, borderRadius: 21, borderWidth: 1, borderColor: c.line, padding: 16 },
  input: { minHeight: 110, color: c.ink, fontSize: 15, lineHeight: 22 },
  jobFields: { gap: 8, marginTop: 10 },
  occasionFields: { gap: 8, marginTop: 10 },
  scheduleWrap: { gap: 8, marginTop: 13, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.line },
  scheduleToggle: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 8 },
  scheduleToggleText: { color: c.ink, fontSize: 12, fontWeight: "600" },
  scheduleHint: { color: c.muted, fontSize: 10 },
  fieldInput: { backgroundColor: c.surface2, borderRadius: 12, borderWidth: 1, borderColor: c.line, color: c.ink, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13 },
  previewWrap: { marginTop: 12, backgroundColor: c.surface2, borderRadius: 14, padding: 10, borderWidth: 1, borderColor: c.line },
  previewHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  previewName: { flex: 1, color: c.ink, fontSize: 12, fontWeight: "600" },
  previewSize: { color: c.muted, fontSize: 10 },
  previewImg: { width: "100%", height: 220, borderRadius: 12, marginTop: 9, backgroundColor: "#111" },
  filterOverlay: { ...StyleSheet.absoluteFill, marginTop: 9, borderRadius: 12 },
  warmOverlay: { backgroundColor: "rgba(255,164,83,.20)" },
  monoOverlay: { backgroundColor: "rgba(80,80,80,.35)" },
  coolOverlay: { backgroundColor: "rgba(95,168,255,.20)" },
  vintageOverlay: { backgroundColor: "rgba(171,124,61,.27)" },
  filtersWrap: { marginTop: 11, marginBottom: 4 },
  filtersLabel: { color: c.mint, fontSize: 9, letterSpacing: 1.6, fontWeight: "800", marginBottom: 8 },
  filterChoices: { gap: 8, paddingBottom: 3 },
  filterChoice: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface },
  filterChoiceSelected: { borderColor: c.mint, backgroundColor: "rgba(71,221,176,.12)" },
  filterChoiceText: { color: c.muted, fontSize: 11, fontWeight: "600" },
  filterChoiceTextSelected: { color: c.mint },
  docPreview: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: c.surface },
  docName: { color: c.ink, fontSize: 13, fontWeight: "700" },
  docMeta: { color: c.muted, fontSize: 10, marginTop: 2 },
  pickRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  pickBtn: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.surface2, borderWidth: 1, borderColor: c.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
  pickText: { color: c.ink, fontSize: 11, fontWeight: "600" },
  progressWrap: { marginTop: 14, height: 24, borderRadius: 12, backgroundColor: c.surface2, overflow: "hidden", justifyContent: "center" },
  progressBar: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: "rgba(255,100,46,0.45)" },
  progressText: { color: c.ink, fontSize: 11, fontWeight: "700", textAlign: "center" },
  errorText: { color: "#ff9388", fontSize: 11, marginTop: 10 },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.line },
  charCount: { color: c.muted, fontSize: 10 },
  publishBtn: { backgroundColor: c.orange, borderRadius: 12, paddingHorizontal: 15, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 6 },
  publishText: { color: "#fff", fontSize: 12, fontWeight: "700" },
});
