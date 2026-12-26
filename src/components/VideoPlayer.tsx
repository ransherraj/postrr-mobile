import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { Ionicons } from "@expo/vector-icons";
import { c } from "../theme";
import { MediaLoadingOverlay } from "./MediaImage";

function ActiveVideo({ uri, height, isActive, loop }: { uri: string; height: number; isActive: boolean; loop: boolean }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = loop;
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
  }, [uri]);

  useEffect(() => {
    if (isActive) player.play();
    else player.pause();
  }, [isActive, player]);

  return (
    <View style={[styles.wrap, { height }]}>
      <VideoView
        player={player}
        style={styles.video}
        contentFit="contain"
        nativeControls
        fullscreenOptions={{ enable: true }}
        allowsPictureInPicture
        onFirstFrameRender={() => setLoading(false)}
      />
      {loading && <MediaLoadingOverlay />}
    </View>
  );
}

export function VideoPlayer({
  uri,
  height = 280,
  autoPlay = false,
  loop = false,
  lazy = false,
  isActive = false,
}: {
  uri: string;
  height?: number;
  autoPlay?: boolean;
  loop?: boolean;
  lazy?: boolean;
  isActive?: boolean;
}) {
  const [activated, setActivated] = useState(!lazy || autoPlay);
  useEffect(() => {
    if (isActive || autoPlay) setActivated(true);
  }, [autoPlay, isActive]);

  if (!activated) {
    return (
      <Pressable onPress={() => setActivated(true)} style={[styles.wrap, styles.poster, { height }]}>
        <View style={styles.playCircle}>
          <Ionicons name="play" size={28} color="#fff" style={{ marginLeft: 3 }} />
        </View>
        <Text style={styles.playLabel}>Tap to play video</Text>
      </Pressable>
    );
  }

  return <ActiveVideo uri={uri} height={height} isActive={isActive || autoPlay} loop={loop} />;
}

const styles = StyleSheet.create({
  wrap: {
    width: "100%",
    borderRadius: 15,
    overflow: "hidden",
    backgroundColor: "#0d0e16",
    marginTop: 11,
  },
  video: {
    width: "100%",
    height: "100%",
  },
  poster: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: "#141522",
    gap: 10,
  },
  playCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "rgba(255,100,46,0.9)",
    alignItems: "center",
    justifyContent: "center",
  },
  playLabel: {
    color: c.muted,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
});
