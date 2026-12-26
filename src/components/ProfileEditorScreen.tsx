import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { api, resolveMediaUrl, User } from "../api";
import { c } from "../theme";

const HOBBY_OPTIONS = [
  "Art", "Cooking", "Fitness", "Gaming", "Movies", "Music", "Photography",
  "Reading", "Sports", "Technology", "Travel", "Writing",
];

const SOCIAL_LINKS = [
  { key: "instagram", label: "Instagram" },
  { key: "linkedin", label: "LinkedIn" },
  { key: "x", label: "X" },
  { key: "youtube", label: "YouTube" },
  { key: "github", label: "GitHub" },
  { key: "tiktok", label: "TikTok" },
] as const;

const NOTIFICATION_OPTIONS = [
  { key: "notifyMessages", label: "Direct messages" },
  { key: "notifyFollows", label: "New followers and follow requests" },
  { key: "notifyPosts", label: "Posts from people I follow" },
  { key: "notifyLikes", label: "Likes" },
  { key: "notifyComments", label: "Comments" },
] as const;

type NotificationKey = (typeof NOTIFICATION_OPTIONS)[number]["key"];
type NotificationPreferences = Record<NotificationKey, boolean>;
type MessagePolicy = "EVERYONE" | "FOLLOWERS" | "NOBODY";
type ProfileSettings = User & NotificationPreferences & {
  bio: string | null;
  location: string | null;
  website: string | null;
  designation: string | null;
  socialLinks: Record<string, string> | null;
  hobbies: string[];
  isPrivate: boolean;
  allowMessagesFrom: MessagePolicy;
};

const DEFAULT_NOTIFICATIONS: NotificationPreferences = {
  notifyMessages: true,
  notifyFollows: true,
  notifyPosts: true,
  notifyLikes: true,
  notifyComments: true,
};

export function ProfileEditorScreen({
  token,
  user,
  mode,
  onComplete,
  onCancel,
  pushSetupError,
  onRetryPush,
}: {
  token: string;
  user: User;
  mode: "onboarding" | "settings";
  onComplete: (updated: User) => void;
  onCancel?: () => void;
  pushSetupError?: string | null;
  onRetryPush?: () => void;
}) {
  const [name, setName] = useState(user.name || "");
  const [username, setUsername] = useState(user.username || "");
  const [bio, setBio] = useState(user.bio || "");
  const [location, setLocation] = useState(user.location || "");
  const [website, setWebsite] = useState(user.website || "");
  const [designation, setDesignation] = useState(user.designation || "");
  const [socialLinks, setSocialLinks] = useState<Record<string, string>>(user.socialLinks || {});
  const [hobbies, setHobbies] = useState<string[]>(user.hobbies || []);
  const [hobbyDraft, setHobbyDraft] = useState("");
  const [notifications, setNotifications] = useState<NotificationPreferences>(DEFAULT_NOTIFICATIONS);
  const [isPrivate, setIsPrivate] = useState(false);
  const [allowMessagesFrom, setAllowMessagesFrom] = useState<MessagePolicy>("EVERYONE");
  const [imageUri, setImageUri] = useState<string | undefined>(resolveMediaUrl(user.image));
  const [imageData, setImageData] = useState<string | null>(null);
  const [loading, setLoading] = useState(mode === "settings");
  const [settingsLoaded, setSettingsLoaded] = useState(mode === "onboarding");
  const [reloadSettings, setReloadSettings] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (mode !== "settings") return;
    let mounted = true;
    api<ProfileSettings>("/api/me", token)
      .then((profile) => {
        if (!mounted) return;
        setName(profile.name || "");
        setUsername(profile.username || "");
        setBio(profile.bio || "");
        setLocation(profile.location || "");
        setWebsite(profile.website || "");
        setDesignation(profile.designation || "");
        setSocialLinks(profile.socialLinks || {});
        setHobbies(profile.hobbies || []);
        setIsPrivate(profile.isPrivate);
        setAllowMessagesFrom(profile.allowMessagesFrom);
        setNotifications({
          notifyMessages: profile.notifyMessages ?? true,
          notifyFollows: profile.notifyFollows ?? true,
          notifyPosts: profile.notifyPosts ?? true,
          notifyLikes: profile.notifyLikes ?? true,
          notifyComments: profile.notifyComments ?? true,
        });
        setImageUri(resolveMediaUrl(profile.image));
        setSettingsLoaded(true);
      })
      .catch((e: unknown) => {
        if (mounted) setError(e instanceof Error ? e.message : "Could not load profile settings");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [mode, reloadSettings, token]);

  const choosePhoto = async () => {
    setError("");
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError("Allow photo library access to choose a profile picture.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.75,
        base64: true,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      if (!asset.base64) throw new Error("Could not read the selected image. Please choose another photo.");
      const mimeType = asset.mimeType || "image/jpeg";
      if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
        throw new Error("Choose a JPEG, PNG, or WebP image.");
      }
      const data = `data:${mimeType};base64,${asset.base64}`;
      setImageData(data);
      setImageUri(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not choose a profile picture");
    }
  };

  const toggleHobby = (hobby: string) => {
    setHobbies((current) => current.includes(hobby)
      ? current.filter((item) => item !== hobby)
      : current.length < 20 ? [...current, hobby] : current);
  };

  const addCustomHobby = () => {
    const clean = hobbyDraft.trim().slice(0, 30);
    if (!clean || hobbies.some((hobby) => hobby.toLowerCase() === clean.toLowerCase())) return;
    if (hobbies.length >= 20) {
      setError("Choose up to 20 hobbies.");
      return;
    }
    setHobbies((current) => [...current, clean]);
    setHobbyDraft("");
  };

  const save = async () => {
    const cleanName = name.trim();
    const cleanUsername = username.trim().toLowerCase().replace(/^@/, "");
    const cleanWebsite = website.trim();
    if (!cleanName) {
      setError("Enter your display name.");
      return;
    }
    if (!/^[a-z0-9_]{3,24}$/.test(cleanUsername)) {
      setError("Username must be 3–24 lowercase letters, numbers, or underscores.");
      return;
    }
    const links = Object.fromEntries(
      SOCIAL_LINKS.map(({ key }) => [key, (socialLinks[key] || "").trim()]).filter(([, value]) => value),
    ) as Record<string, string>;
    const allUrls = [cleanWebsite, ...Object.values(links)].filter(Boolean);
    if (allUrls.some((url) => !/^https?:\/\/\S+$/i.test(url))) {
      setError("Website and profile links must start with http:// or https://.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      if (mode === "onboarding") {
        await api("/api/me/onboarding", token, {
          method: "POST",
          body: JSON.stringify({
            name: cleanName,
            username: cleanUsername,
            ...(bio.trim() ? { bio: bio.trim() } : {}),
            ...(location.trim() ? { location: location.trim() } : {}),
            ...(cleanWebsite ? { website: cleanWebsite } : {}),
            ...(designation.trim() ? { designation: designation.trim() } : {}),
            ...(Object.keys(links).length ? { socialLinks: links } : {}),
            ...(hobbies.length ? { hobbies } : {}),
          }),
        });
        let savedImage = user.image;
        if (imageData) {
          const result = await api<{ image: string }>("/api/me/avatar", token, {
            method: "POST",
            body: JSON.stringify({ image: imageData }),
          });
          savedImage = result.image;
        }
        onComplete({
          ...user,
          name: cleanName,
          username: cleanUsername,
          bio: bio.trim() || null,
          location: location.trim() || null,
          website: cleanWebsite || null,
          designation: designation.trim() || null,
          socialLinks: links,
          hobbies,
          image: savedImage,
          onboardingComplete: true,
        });
      } else {
        await api("/api/me", token, {
          method: "PATCH",
          body: JSON.stringify({
            name: cleanName,
            username: cleanUsername,
            bio: bio.trim(),
            location: location.trim(),
            website: cleanWebsite,
            designation: designation.trim(),
            socialLinks: links,
            hobbies,
            isPrivate,
            allowMessagesFrom,
            ...notifications,
          }),
        });
        let updatedImage = user.image;
        if (imageData) {
          const result = await api<{ image: string }>("/api/me/avatar", token, {
            method: "POST",
            body: JSON.stringify({ image: imageData }),
          });
          updatedImage = result.image;
          setImageData(null);
          setImageUri(resolveMediaUrl(result.image));
        }
        onComplete({
          ...user,
          name: cleanName,
          username: cleanUsername,
          bio: bio.trim() || null,
          location: location.trim() || null,
          website: cleanWebsite || null,
          designation: designation.trim() || null,
          socialLinks: links,
          hobbies,
          isPrivate,
          allowMessagesFrom,
          ...notifications,
          image: updatedImage,
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save profile");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <View style={styles.loading}><ActivityIndicator size="large" color={c.orange} /><Text style={styles.loadingText}>Loading profile settings…</Text></View>;
  }
  if (mode === "settings" && !settingsLoaded) {
    return (
      <View style={styles.loading}>
        <Ionicons name="cloud-offline-outline" size={25} color="#ff9388" />
        <Text style={styles.loadError}>{error || "Could not load profile settings."}</Text>
        <Pressable onPress={() => { setError(""); setLoading(true); setReloadSettings((value) => value + 1); }} style={styles.retryPushButton}>
          <Text style={styles.retryPushText}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {mode === "settings" && (
          <Pressable onPress={onCancel} style={styles.backButton}>
            <Ionicons name="chevron-back" size={21} color={c.ink} />
            <Text style={styles.backText}>Profile</Text>
          </Pressable>
        )}
        <Text style={styles.eyebrow}>{mode === "onboarding" ? "MAKE IT YOURS" : "YOUR ACCOUNT"}</Text>
        <Text style={styles.title}>{mode === "onboarding" ? "Set up your profile" : "Edit profile"}</Text>
        <Text style={styles.subtitle}>
          {mode === "onboarding" ? "The details below are optional. You can change them any time." : "Choose what people see and how Postrr keeps you updated."}
        </Text>

        <View style={styles.photoCard}>
          {imageUri
            ? <Image source={{ uri: imageUri }} style={styles.avatar} />
            : <View style={styles.avatarFallback}><Ionicons name="person" size={34} color={c.muted} /></View>}
          <View style={styles.photoCopy}>
            <Text style={styles.photoTitle}>Profile photo</Text>
            <Text style={styles.hint}>Square JPEG, PNG, or WebP</Text>
            <Pressable onPress={() => void choosePhoto()} style={styles.photoButton}>
              <Ionicons name="image-outline" size={15} color={c.orange} />
              <Text style={styles.photoButtonText}>{imageUri ? "Change photo" : "Add a photo"}</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>About you</Text>
          <Text style={styles.label}>DISPLAY NAME *</Text>
          <TextInput value={name} onChangeText={setName} placeholder="Your name" placeholderTextColor="#737b8a" style={styles.input} maxLength={80} />
          <Text style={styles.label}>USERNAME *</Text>
          <View style={styles.usernameInput}><Text style={styles.atSign}>@</Text><TextInput value={username} onChangeText={(value) => setUsername(value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} autoCapitalize="none" placeholder="your_handle" placeholderTextColor="#737b8a" style={styles.usernameText} maxLength={24} /></View>
          <Text style={styles.label}>BIO</Text>
          <TextInput value={bio} onChangeText={setBio} placeholder="A little about you" placeholderTextColor="#737b8a" style={[styles.input, styles.multiline]} multiline maxLength={280} />
          <Text style={styles.label}>WHAT YOU DO</Text>
          <TextInput value={designation} onChangeText={setDesignation} placeholder="Designer, student, founder…" placeholderTextColor="#737b8a" style={styles.input} maxLength={120} />
          <Text style={styles.label}>LOCATION</Text>
          <TextInput value={location} onChangeText={setLocation} placeholder="City or region" placeholderTextColor="#737b8a" style={styles.input} maxLength={120} />
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Hobbies & interests</Text>
          <Text style={styles.hint}>Pick a few so people know what you’re into.</Text>
          <View style={styles.hobbyGrid}>
            {HOBBY_OPTIONS.map((hobby) => {
              const selected = hobbies.includes(hobby);
              return (
                <Pressable key={hobby} onPress={() => toggleHobby(hobby)} style={[styles.hobbyChip, selected && styles.hobbyChipSelected]}>
                  <Text style={[styles.hobbyText, selected && styles.hobbyTextSelected]}>{hobby}</Text>
                </Pressable>
              );
            })}
            {hobbies.filter((hobby) => !HOBBY_OPTIONS.includes(hobby)).map((hobby) => (
              <Pressable key={hobby} onPress={() => toggleHobby(hobby)} style={[styles.hobbyChip, styles.hobbyChipSelected]}>
                <Text style={styles.hobbyTextSelected}>{hobby} ×</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.addHobbyRow}>
            <TextInput value={hobbyDraft} onChangeText={setHobbyDraft} placeholder="Add another interest" placeholderTextColor="#737b8a" style={[styles.input, styles.addHobbyInput]} maxLength={30} returnKeyType="done" onSubmitEditing={addCustomHobby} />
            <Pressable onPress={addCustomHobby} style={styles.addHobbyButton}><Ionicons name="add" size={20} color="#fff" /></Pressable>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Links</Text>
          <Text style={styles.label}>WEBSITE</Text>
          <TextInput value={website} onChangeText={setWebsite} placeholder="https://your-site.com" placeholderTextColor="#737b8a" style={styles.input} autoCapitalize="none" keyboardType="url" maxLength={200} />
          {SOCIAL_LINKS.map(({ key, label }) => (
            <View key={key}>
              <Text style={styles.label}>{label.toUpperCase()}</Text>
              <TextInput
                value={socialLinks[key] || ""}
                onChangeText={(value) => setSocialLinks((current) => ({ ...current, [key]: value }))}
                placeholder={`https://${label.toLowerCase()}.com/yourname`}
                placeholderTextColor="#737b8a"
                style={styles.input}
                autoCapitalize="none"
                keyboardType="url"
                maxLength={200}
              />
            </View>
          ))}
        </View>

        {mode === "settings" && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Privacy & messages</Text>
            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Private account</Text>
              <Switch
                value={isPrivate}
                onValueChange={setIsPrivate}
                trackColor={{ false: "#383946", true: c.orange }}
                thumbColor="#fff"
              />
            </View>
            <Text style={styles.label}>WHO CAN MESSAGE YOU?</Text>
            <View style={styles.policyOptions}>
              {([
                ["EVERYONE", "Everyone"],
                ["FOLLOWERS", "Followers"],
                ["NOBODY", "Nobody"],
              ] as const).map(([policy, label]) => (
                <Pressable key={policy} onPress={() => setAllowMessagesFrom(policy)} style={[styles.policyChip, allowMessagesFrom === policy && styles.policyChipSelected]}>
                  <Text style={[styles.policyText, allowMessagesFrom === policy && styles.policyTextSelected]}>{label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {mode === "settings" && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Notifications</Text>
            <Text style={styles.hint}>Push alerts also depend on your phone’s notification permissions.</Text>
            {!!pushSetupError && (
              <View style={styles.pushWarning}>
                <Ionicons name="warning-outline" size={17} color="#ff9388" />
                <Text style={styles.pushWarningText}>{pushSetupError}</Text>
              </View>
            )}
            {!!pushSetupError && (
              <Pressable onPress={onRetryPush} style={styles.retryPushButton}>
                <Text style={styles.retryPushText}>Retry notification setup</Text>
              </Pressable>
            )}
            {NOTIFICATION_OPTIONS.map(({ key, label }) => (
              <View key={key} style={styles.switchRow}>
                <Text style={styles.switchLabel}>{label}</Text>
                <Switch
                  value={notifications[key]}
                  onValueChange={(value) => setNotifications((current) => ({ ...current, [key]: value }))}
                  trackColor={{ false: "#383946", true: c.orange }}
                  thumbColor="#fff"
                />
              </View>
            ))}
          </View>
        )}

        {!!error && <Text style={styles.error}>{error}</Text>}
        <Pressable onPress={() => void save()} disabled={busy} style={[styles.saveButton, busy && styles.disabled]}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>{mode === "onboarding" ? "Finish setup" : "Save changes"}</Text>}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, backgroundColor: c.bg },
  loadingText: { color: c.muted, fontSize: 12 },
  loadError: { color: "#ff9388", fontSize: 12, lineHeight: 18, textAlign: "center", maxWidth: 280 },
  content: { padding: 19, paddingTop: 22, paddingBottom: 35 },
  backButton: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", paddingVertical: 6, marginBottom: 12 },
  backText: { color: c.ink, fontSize: 12, fontWeight: "600" },
  eyebrow: { color: c.mint, fontSize: 9, letterSpacing: 2, fontWeight: "800", marginBottom: 6 },
  title: { color: c.ink, fontSize: 27, fontWeight: "800", letterSpacing: -0.6 },
  subtitle: { color: c.muted, fontSize: 12, lineHeight: 18, marginTop: 5, marginBottom: 17 },
  photoCard: { flexDirection: "row", alignItems: "center", gap: 15, padding: 15, backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.line, marginBottom: 11 },
  avatar: { width: 70, height: 70, borderRadius: 35, backgroundColor: c.surface2 },
  avatarFallback: { width: 70, height: 70, borderRadius: 35, alignItems: "center", justifyContent: "center", backgroundColor: c.surface2 },
  photoCopy: { flex: 1 },
  photoTitle: { color: c.ink, fontSize: 13, fontWeight: "700" },
  hint: { color: c.muted, fontSize: 10, lineHeight: 15, marginTop: 3 },
  pushWarning: { flexDirection: "row", alignItems: "center", gap: 7, padding: 10, marginTop: 10, borderRadius: 11, backgroundColor: "rgba(255,100,46,.1)" },
  pushWarningText: { flex: 1, color: "#ffb3a7", fontSize: 10, lineHeight: 15 },
  retryPushButton: { alignSelf: "flex-start", paddingVertical: 6, marginTop: 4 },
  retryPushText: { color: c.orange, fontSize: 10, fontWeight: "700" },
  photoButton: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start", marginTop: 8 },
  photoButtonText: { color: c.orange, fontSize: 11, fontWeight: "700" },
  card: { padding: 15, marginBottom: 11, backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.line },
  sectionTitle: { color: c.ink, fontSize: 15, fontWeight: "800", marginBottom: 9 },
  label: { color: c.muted, fontSize: 9, letterSpacing: 1.2, fontWeight: "800", marginTop: 12, marginBottom: 6 },
  input: { minHeight: 43, borderRadius: 12, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface2, paddingHorizontal: 12, color: c.ink, fontSize: 12 },
  multiline: { minHeight: 80, paddingTop: 11, textAlignVertical: "top" },
  usernameInput: { minHeight: 43, flexDirection: "row", alignItems: "center", borderRadius: 12, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface2, paddingHorizontal: 12 },
  atSign: { color: c.muted, fontSize: 13, marginRight: 5 },
  usernameText: { flex: 1, color: c.ink, fontSize: 12, paddingVertical: 9 },
  hobbyGrid: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 12 },
  hobbyChip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 99, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface2 },
  hobbyChipSelected: { borderColor: "rgba(71,221,176,.45)", backgroundColor: "rgba(71,221,176,.12)" },
  hobbyText: { color: c.muted, fontSize: 10, fontWeight: "600" },
  hobbyTextSelected: { color: c.mint, fontSize: 10, fontWeight: "700" },
  addHobbyRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  addHobbyInput: { flex: 1 },
  addHobbyButton: { width: 42, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: c.orange },
  switchRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, borderBottomWidth: 1, borderBottomColor: c.line },
  switchLabel: { color: c.ink, flex: 1, fontSize: 11 },
  policyOptions: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 8 },
  policyChip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 99, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface2 },
  policyChipSelected: { borderColor: "rgba(255,100,46,.5)", backgroundColor: "rgba(255,100,46,.13)" },
  policyText: { color: c.muted, fontSize: 10, fontWeight: "600" },
  policyTextSelected: { color: c.orange },
  error: { color: "#ff9388", fontSize: 11, lineHeight: 16, marginVertical: 9 },
  saveButton: { minHeight: 49, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: c.orange, marginTop: 2 },
  saveText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  disabled: { opacity: 0.6 },
});
