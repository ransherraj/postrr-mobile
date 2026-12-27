import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  PermissionsAndroid,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  mediaDevices,
  RTCIceCandidate,
  RTCPeerConnection,
  RTCSessionDescription,
  RTCView,
  type MediaStream,
} from "react-native-webrtc";
import { api, SearchUser } from "../api";
import { c } from "../theme";

export type CallView = {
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

type Signal = {
  id: string;
  type: "OFFER" | "ANSWER" | "ICE";
  payload: Record<string, unknown>;
};

type IceCandidatePayload = {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
};

export function CallRoom({
  call,
  token,
  userId,
  peerName,
  onClose,
}: {
  call: CallView;
  token: string;
  userId: string;
  peerName: string;
  onClose: () => void;
}) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [connectionState, setConnectionState] = useState("Connecting");
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [error, setError] = useState("");
  const [locallyAccepted, setLocallyAccepted] = useState(false);
  const peerConnection = useRef<RTCPeerConnection | null>(null);
  const localMedia = useRef<MediaStream | null>(null);
  const remoteCandidates = useRef<IceCandidatePayload[]>([]);
  const seenSignals = useRef(new Set<string>());
  const initialOfferSent = useRef(false);
  const remoteDescriptionReady = useRef(false);
  const peerId = call.participants.find((participant) => participant.userId !== userId)?.userId;
  const isCaller = call.initiatorId === userId;
  const isAccepted = locallyAccepted
    || isCaller
    || call.participants.find((participant) => participant.userId === userId)?.status === "ACCEPTED";
  const videoCall = call.type === "VIDEO";

  const sendSignal = useCallback(async (type: Signal["type"], payload: Record<string, unknown>) => {
    if (!peerId) throw new Error("This call has no other participant.");
    await api(`/api/calls/${call.id}/signals`, token, {
      method: "POST",
      body: JSON.stringify({ recipientId: peerId, type, payload }),
    });
  }, [call.id, peerId, token]);

  const flushCandidates = useCallback(async (connection: RTCPeerConnection) => {
    const pending = remoteCandidates.current.splice(0);
    for (const candidate of pending) {
      await connection.addIceCandidate(new RTCIceCandidate(candidate));
    }
  }, []);

  const ensurePermission = useCallback(async () => {
    if (Platform.OS !== "android") return;
    const requested = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
    if (videoCall) requested.push(PermissionsAndroid.PERMISSIONS.CAMERA);
    const results = await PermissionsAndroid.requestMultiple(requested);
    if (requested.some((permission) => results[permission] !== PermissionsAndroid.RESULTS.GRANTED)) {
      throw new Error("Allow microphone permission to make calls and camera permission for video.");
    }
  }, [videoCall]);

  const startPeerConnection = useCallback(async (makeOffer: boolean) => {
    if (peerConnection.current || !peerId) return;
    await ensurePermission();
    const stream = await mediaDevices.getUserMedia({
      audio: true,
      video: videoCall ? { facingMode: "user" } : false,
    });
    const connection = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    localMedia.current = stream;
    peerConnection.current = connection;
    setLocalStream(stream);
    stream.getTracks().forEach((track) => connection.addTrack(track, stream));
    connection.addEventListener("track", (event) => {
      if (event.streams[0]) setRemoteStream(event.streams[0]);
    });
    connection.addEventListener("icecandidate", (event) => {
      if (event.candidate) {
        void sendSignal("ICE", event.candidate.toJSON()).catch((cause: unknown) => {
          setError(cause instanceof Error ? cause.message : "Could not send network candidate");
        });
      }
    });
    connection.onconnectionstatechange = () => {
      const state = connection.connectionState;
      setConnectionState(state === "connected" ? "Connected" : state === "failed" ? "Connection failed" : state);
    };
    if (makeOffer && !initialOfferSent.current) {
      initialOfferSent.current = true;
      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      await sendSignal("OFFER", {
        type: connection.localDescription?.type,
        sdp: connection.localDescription?.sdp,
      });
    }
  }, [ensurePermission, peerId, sendSignal, videoCall]);

  const processSignal = useCallback(async (signal: Signal) => {
    const connection = peerConnection.current;
    if (!connection || !peerId) return;
    if (signal.type === "OFFER" && !isCaller) {
      if (connection.remoteDescription) return;
      const description = {
        type: "offer" as const,
        sdp: typeof signal.payload.sdp === "string" ? signal.payload.sdp : "",
      };
      if (!description.sdp) throw new Error("Received an invalid call offer.");
      await connection.setRemoteDescription(new RTCSessionDescription(description));
      remoteDescriptionReady.current = true;
      await flushCandidates(connection);
      const answer = await connection.createAnswer();
      await connection.setLocalDescription(answer);
      await sendSignal("ANSWER", {
        type: connection.localDescription?.type,
        sdp: connection.localDescription?.sdp,
      });
      return;
    }
    if (signal.type === "ANSWER" && isCaller && !connection.remoteDescription) {
      const description = {
        type: "answer" as const,
        sdp: typeof signal.payload.sdp === "string" ? signal.payload.sdp : "",
      };
      if (!description.sdp) throw new Error("Received an invalid call answer.");
      await connection.setRemoteDescription(new RTCSessionDescription(description));
      remoteDescriptionReady.current = true;
      await flushCandidates(connection);
      return;
    }
    if (signal.type === "ICE") {
      const candidate = signal.payload as IceCandidatePayload;
      if (typeof candidate.candidate !== "string" || !candidate.candidate) return;
      if (!remoteDescriptionReady.current) remoteCandidates.current.push(candidate);
      else await connection.addIceCandidate(new RTCIceCandidate(candidate));
    }
  }, [flushCandidates, isCaller, peerId, sendSignal]);

  useEffect(() => {
    if (!isCaller) return;
    setConnectionState("Requesting microphone");
    void startPeerConnection(true).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Could not start audio");
      setConnectionState("Call setup failed");
    });
  }, [isCaller, startPeerConnection]);

  useEffect(() => {
    if (!locallyAccepted || isCaller) return;
    setConnectionState("Requesting microphone");
    void startPeerConnection(false).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Could not start audio");
      setConnectionState("Call setup failed");
    });
  }, [isCaller, locallyAccepted, startPeerConnection]);

  useEffect(() => {
    if (!isAccepted || !peerId) return;
    let active = true;
    const poll = async () => {
      try {
        const result = await api<{ signals: Signal[] }>(`/api/calls/${call.id}/signals`, token);
        for (const signal of result.signals || []) {
          if (!active || seenSignals.current.has(signal.id)) continue;
          if (!peerConnection.current) break;
          await processSignal(signal);
          seenSignals.current.add(signal.id);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not receive call signals");
      }
    };
    void poll();
    const timer = setInterval(() => { void poll(); }, 1200);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [call.id, isAccepted, peerId, processSignal, token]);

  useEffect(() => () => {
    peerConnection.current?.close();
    localMedia.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const respond = async (action: "accept" | "decline" | "end") => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/calls/${call.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      if (action === "accept") {
        setLocallyAccepted(true);
        return;
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update call");
    } finally {
      setBusy(false);
    }
  };

  const toggleMicrophone = () => {
    const next = !muted;
    localMedia.current?.getAudioTracks().forEach((track) => { track.enabled = !next; });
    setMuted(next);
  };

  const toggleCamera = () => {
    const next = !cameraOff;
    localMedia.current?.getVideoTracks().forEach((track) => { track.enabled = !next; });
    setCameraOff(next);
  };

  return (
    <Modal visible animationType="slide" onRequestClose={() => void respond("end")}>
      <View style={styles.container}>
        {videoCall && remoteStream ? (
          <RTCView streamURL={remoteStream.toURL()} style={styles.remoteVideo} objectFit="cover" />
        ) : (
          <View style={styles.avatarStage}>
            <View style={styles.avatarCircle}>
              <Ionicons name={videoCall ? "videocam" : "person"} size={43} color={c.mint} />
            </View>
            <Text style={styles.peerName}>{peerName}</Text>
            <Text style={styles.status}>
              {call.status === "RINGING" && !locallyAccepted ? isCaller ? "Calling…" : "Incoming call" : connectionState}
            </Text>
          </View>
        )}
        {videoCall && localStream && (
          <RTCView streamURL={localStream.toURL()} style={styles.localVideo} mirror objectFit="cover" />
        )}
        <View style={styles.header}>
          <Text style={styles.callType}>{videoCall ? "VIDEO CALL" : "VOICE CALL"}</Text>
          <Text style={styles.connection}>{connectionState}</Text>
        </View>
        {!!error && <Text style={styles.error}>{error}</Text>}
        {!peerId && <Text style={styles.error}>Live calls are currently available in one-to-one chats.</Text>}
        {!remoteStream && videoCall && (
          <View style={styles.videoWaiting}>
            <ActivityIndicator color={c.mint} />
            <Text style={styles.connection}>Waiting for the other camera…</Text>
          </View>
        )}
        <View style={styles.controls}>
          {isAccepted && (
            <>
              <Pressable onPress={toggleMicrophone} style={styles.control}>
                <Ionicons name={muted ? "mic-off" : "mic"} size={22} color="#fff" />
                <Text style={styles.controlLabel}>{muted ? "Unmute" : "Mute"}</Text>
              </Pressable>
              {videoCall && (
                <Pressable onPress={toggleCamera} style={styles.control}>
                  <Ionicons name={cameraOff ? "videocam-off" : "videocam"} size={22} color="#fff" />
                  <Text style={styles.controlLabel}>{cameraOff ? "Camera on" : "Camera off"}</Text>
                </Pressable>
              )}
            </>
          )}
          {!isCaller && call.status === "RINGING" && !locallyAccepted && (
            <>
              <Pressable disabled={busy} onPress={() => void respond("decline")} style={styles.endButton}>
                <Ionicons name="close" size={23} color="#fff" />
                <Text style={styles.controlLabel}>Decline</Text>
              </Pressable>
              <Pressable disabled={busy} onPress={() => void respond("accept")} style={styles.acceptButton}>
                <Ionicons name="call" size={23} color="#fff" />
                <Text style={styles.controlLabel}>Accept</Text>
              </Pressable>
            </>
          )}
          {(isCaller || call.status === "ACTIVE") && (
            <Pressable disabled={busy} onPress={() => void respond("end")} style={styles.endButton}>
              <Ionicons name="call" size={23} color="#fff" />
              <Text style={styles.controlLabel}>End</Text>
            </Pressable>
          )}
          {busy && <ActivityIndicator color={c.ink} />}
        </View>
        <Text style={styles.networkNote}>Free STUN connection. Some mobile networks require a TURN relay and may not connect directly.</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#090b12", alignItems: "center", justifyContent: "center", padding: 22 },
  header: { position: "absolute", top: 60, alignItems: "center" },
  callType: { color: c.mint, fontSize: 10, fontWeight: "800", letterSpacing: 2 },
  connection: { color: "#c0c7d4", fontSize: 13, marginTop: 8 },
  avatarStage: { alignItems: "center", justifyContent: "center", flex: 1 },
  avatarCircle: { width: 138, height: 138, borderRadius: 69, backgroundColor: "rgba(71,221,176,.12)", borderWidth: 1, borderColor: "rgba(71,221,176,.42)", alignItems: "center", justifyContent: "center" },
  peerName: { color: "#fff", fontSize: 24, fontWeight: "800", marginTop: 20 },
  status: { color: c.mint, fontSize: 14, marginTop: 8 },
  remoteVideo: { ...StyleSheet.absoluteFill, backgroundColor: "#151722" },
  localVideo: { position: "absolute", top: 100, right: 18, width: 92, height: 135, borderRadius: 15, overflow: "hidden", zIndex: 2 },
  videoWaiting: { position: "absolute", bottom: 150, alignItems: "center" },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 18, marginBottom: 30 },
  control: { width: 64, height: 64, borderRadius: 32, backgroundColor: "#292d3a", alignItems: "center", justifyContent: "center" },
  endButton: { width: 66, height: 66, borderRadius: 33, backgroundColor: "#e33d4b", alignItems: "center", justifyContent: "center" },
  acceptButton: { width: 66, height: 66, borderRadius: 33, backgroundColor: "#1f9f70", alignItems: "center", justifyContent: "center" },
  controlLabel: { color: "#fff", fontSize: 10, fontWeight: "700", marginTop: 4 },
  error: { color: "#ff928a", textAlign: "center", fontSize: 12, marginBottom: 12 },
  networkNote: { position: "absolute", bottom: 18, color: "#818a9c", textAlign: "center", fontSize: 10, paddingHorizontal: 26 },
});
